package vn.sanma.game.server;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Tiny static-file HTTP/1.1 server (GET/HEAD) bound to 127.0.0.1 only.
 * Why hand-written: no extra dependency, and the game only needs plain static files.
 * Every response is "Connection: close" with a Content-Length, which keeps the code simple.
 */
public final class MiniHttpServer {
    public static final int DEFAULT_PORT = 47651; // uncommon port: less chance to clash with dev servers
    private static final int PORT_TRIES = 3; // 47651..47653 if busy
    private static final int MAX_HEADER_BYTES = 16 * 1024;
    private static final int SOCKET_TIMEOUT_MS = 10_000;
    /** Only files under this folder of the file source are public. */
    private static final String ROOT_DIR = "game";

    private final FileSource files;
    private final int firstPort;
    private volatile ServerSocket serverSocket;
    private volatile boolean running;
    private ExecutorService pool;
    private Thread acceptThread;

    public MiniHttpServer(FileSource files) {
        this(files, DEFAULT_PORT);
    }

    public MiniHttpServer(FileSource files, int firstPort) {
        this.files = files;
        this.firstPort = firstPort;
    }

    /** Binds to the first free port from firstPort (a few tries) and starts serving. Returns the port. */
    public synchronized int start() throws IOException {
        if (running) return serverSocket.getLocalPort();
        IOException last = null;
        ServerSocket bound = null;
        for (int i = 0; i < PORT_TRIES && bound == null; i++) {
            ServerSocket s = new ServerSocket();
            try {
                s.setReuseAddress(true);
                s.bind(new InetSocketAddress(InetAddress.getByAddress(new byte[]{127, 0, 0, 1}), firstPort + i), 50);
                bound = s;
            } catch (IOException e) {
                last = e;
                try { s.close(); } catch (IOException ignored) { }
            }
        }
        if (bound == null) throw last != null ? last : new IOException("no free port");

        serverSocket = bound;
        running = true;
        final AtomicInteger n = new AtomicInteger();
        ThreadFactory tf = r -> {
            Thread t = new Thread(r, "sanma-http-" + n.incrementAndGet());
            t.setDaemon(true);
            return t;
        };
        pool = new ThreadPoolExecutor(6, 6, 30, TimeUnit.SECONDS, new LinkedBlockingQueue<Runnable>(), tf);
        ((ThreadPoolExecutor) pool).allowCoreThreadTimeOut(true);
        acceptThread = new Thread(this::acceptLoop, "sanma-http-accept");
        acceptThread.setDaemon(true);
        acceptThread.start();
        return bound.getLocalPort();
    }

    public synchronized void stop() {
        running = false;
        ServerSocket s = serverSocket;
        serverSocket = null;
        if (s != null) {
            try { s.close(); } catch (IOException ignored) { }
        }
        if (pool != null) pool.shutdownNow();
        pool = null;
    }

    private void acceptLoop() {
        while (running) {
            ServerSocket s = serverSocket;
            if (s == null) return;
            try {
                final Socket c = s.accept();
                ExecutorService p = pool;
                if (p == null) { c.close(); return; }
                p.execute(() -> handle(c));
            } catch (SocketException e) {
                return; // socket closed by stop()
            } catch (IOException e) {
                // keep serving after a transient accept error
            } catch (RuntimeException e) {
                return; // pool already shut down
            }
        }
    }

    private void handle(Socket c) {
        try (Socket sock = c) {
            sock.setSoTimeout(SOCKET_TIMEOUT_MS);
            sock.setTcpNoDelay(true);
            InputStream in = new BufferedInputStream(sock.getInputStream(), 4096);
            OutputStream out = sock.getOutputStream();

            List<String> head = readHead(in);
            if (head == null || head.isEmpty()) return;
            String[] req = head.get(0).split(" ");
            if (req.length < 2) { sendText(out, 400, "Bad Request", false); return; }
            String method = req[0];
            boolean headOnly = method.equals("HEAD");
            if (!method.equals("GET") && !headOnly) { sendText(out, 405, "Method Not Allowed", false); return; }

            String target = req[1];
            int cut = target.indexOf('?');
            if (cut >= 0) target = target.substring(0, cut);
            cut = target.indexOf('#');
            if (cut >= 0) target = target.substring(0, cut);
            route(out, target, headOnly);
        } catch (IOException ignored) {
            // client went away or timed out
        } catch (RuntimeException ignored) {
            // never let one bad request kill a pool thread's loop
        }
    }

    private void route(OutputStream out, String target, boolean headOnly) throws IOException {
        if (!target.startsWith("/")) { sendText(out, 400, "Bad Request", headOnly); return; }
        String path = normalize(target);
        if (path == null) { sendText(out, 400, "Bad Request", headOnly); return; }

        if (path.isEmpty()) { sendRedirect(out, "/" + ROOT_DIR + "/", headOnly); return; }
        if (path.equals(ROOT_DIR) && !target.endsWith("/")) { sendRedirect(out, "/" + ROOT_DIR + "/", headOnly); return; }
        if (path.equals(ROOT_DIR) || target.endsWith("/")) {
            // a directory URL: only the game root has a page, and no listings anywhere
            if (!path.equals(ROOT_DIR)) { sendText(out, 404, "Not Found", headOnly); return; }
            path = ROOT_DIR + "/index.html";
        }
        if (!path.startsWith(ROOT_DIR + "/")) { sendText(out, 404, "Not Found", headOnly); return; }

        byte[] body = files.read(path);
        if (body == null) { sendText(out, 404, "Not Found", headOnly); return; }
        send(out, 200, "OK", mimeOf(path), body, null, headOnly);
    }

    /**
     * Percent-decodes and normalizes a URL path to "a/b/c".
     * Returns null for anything unsafe: "..", backslash, NUL, bad escapes.
     */
    static String normalize(String urlPath) {
        String decoded = percentDecode(urlPath);
        if (decoded == null) return null;
        if (decoded.indexOf('\0') >= 0 || decoded.indexOf('\\') >= 0) return null;
        StringBuilder sb = new StringBuilder();
        for (String seg : decoded.split("/")) {
            if (seg.isEmpty() || seg.equals(".")) continue;
            if (seg.equals("..")) return null;
            if (sb.length() > 0) sb.append('/');
            sb.append(seg);
        }
        return sb.toString();
    }

    private static String percentDecode(String s) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream(s.length());
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch == '%') {
                if (i + 2 >= s.length()) return null; // truncated escape
                int hi = Character.digit(s.charAt(i + 1), 16);
                int lo = Character.digit(s.charAt(i + 2), 16);
                if (hi < 0 || lo < 0) return null;
                bytes.write((hi << 4) | lo);
                i += 2;
            } else {
                byte[] b = String.valueOf(ch).getBytes(StandardCharsets.UTF_8);
                bytes.write(b, 0, b.length);
            }
        }
        return new String(bytes.toByteArray(), StandardCharsets.UTF_8);
    }

    /** Reads the request line + headers (up to the blank line). Returns null on EOF/too large. */
    private static List<String> readHead(InputStream in) throws IOException {
        List<String> lines = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        int total = 0;
        int b;
        while ((b = in.read()) != -1) {
            if (++total > MAX_HEADER_BYTES) return null;
            if (b == '\n') {
                String line = cur.toString();
                if (line.endsWith("\r")) line = line.substring(0, line.length() - 1);
                if (line.isEmpty()) return lines;
                lines.add(line);
                cur.setLength(0);
            } else {
                cur.append((char) b);
            }
        }
        return null;
    }

    static String mimeOf(String path) {
        int dot = path.lastIndexOf('.');
        String ext = dot < 0 ? "" : path.substring(dot + 1).toLowerCase(Locale.ROOT);
        switch (ext) {
            case "html": case "htm": return "text/html; charset=utf-8";
            case "js": case "mjs": return "text/javascript; charset=utf-8";
            case "css": return "text/css; charset=utf-8";
            case "json": case "map": return "application/json; charset=utf-8";
            case "webmanifest": return "application/manifest+json; charset=utf-8";
            case "png": return "image/png";
            case "jpg": case "jpeg": return "image/jpeg";
            case "svg": return "image/svg+xml";
            case "webp": return "image/webp";
            case "gif": return "image/gif";
            case "ico": return "image/x-icon";
            case "wav": return "audio/wav";
            case "mp3": return "audio/mpeg";
            case "ogg": return "audio/ogg";
            case "wasm": return "application/wasm";
            case "glb": return "model/gltf-binary";
            case "gltf": return "model/gltf+json";
            case "txt": return "text/plain; charset=utf-8";
            default: return "application/octet-stream";
        }
    }

    private static void sendText(OutputStream out, int code, String reason, boolean headOnly) throws IOException {
        byte[] body = (code + " " + reason + "\n").getBytes(StandardCharsets.UTF_8);
        send(out, code, reason, "text/plain; charset=utf-8", body, code == 405 ? "Allow: GET, HEAD" : null, headOnly);
    }

    private static void sendRedirect(OutputStream out, String location, boolean headOnly) throws IOException {
        byte[] body = new byte[0];
        send(out, 302, "Found", "text/plain; charset=utf-8", body, "Location: " + location, headOnly);
    }

    private static void send(OutputStream out, int code, String reason, String type, byte[] body,
                             String extraHeader, boolean headOnly) throws IOException {
        StringBuilder h = new StringBuilder(256);
        h.append("HTTP/1.1 ").append(code).append(' ').append(reason).append("\r\n");
        h.append("Content-Type: ").append(type).append("\r\n");
        h.append("Content-Length: ").append(body.length).append("\r\n");
        h.append("Cache-Control: no-cache\r\n");
        h.append("X-Content-Type-Options: nosniff\r\n");
        h.append("Connection: close\r\n");
        if (extraHeader != null) h.append(extraHeader).append("\r\n");
        h.append("\r\n");
        out.write(h.toString().getBytes(StandardCharsets.ISO_8859_1));
        if (!headOnly) out.write(body);
        out.flush();
    }
}
