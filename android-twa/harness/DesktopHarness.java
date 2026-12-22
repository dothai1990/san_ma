import java.io.File;
import java.io.IOException;
import java.nio.file.Files;

import vn.sanma.game.server.FileSource;
import vn.sanma.game.server.MiniHttpServer;

/**
 * PC test harness for MiniHttpServer: serves "game/..." from a local folder instead of APK assets.
 * Usage: java -cp out DesktopHarness <rootFolder containing game/> <firstPort> [seconds]
 */
public class DesktopHarness {
    public static void main(String[] args) throws Exception {
        final File root = new File(args[0]).getCanonicalFile();
        int port = Integer.parseInt(args[1]);
        int seconds = args.length > 2 ? Integer.parseInt(args[2]) : 60;

        FileSource src = path -> {
            File f = new File(root, path).getCanonicalFile();
            // second line of defence in the harness: never leave the root
            if (!f.getPath().startsWith(root.getPath() + File.separator) || !f.isFile()) return null;
            return Files.readAllBytes(f.toPath());
        };
        MiniHttpServer server = new MiniHttpServer(src, port);
        int actual = server.start();
        System.out.println("PORT " + actual);
        System.out.flush();
        Thread.sleep(seconds * 1000L);
        server.stop();
        System.out.println("STOPPED");
    }
}
