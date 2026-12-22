package vn.sanma.game;

import android.content.res.AssetManager;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;

import vn.sanma.game.server.FileSource;

/** Serves files packed in the APK's assets folder (the game is copied to assets/game/ at build time). */
final class AssetFileSource implements FileSource {
    private final AssetManager assets;

    AssetFileSource(AssetManager assets) {
        this.assets = assets;
    }

    @Override
    public byte[] read(String path) throws IOException {
        // AssetManager.open throws for missing files and for directories: treat both as 404.
        try (InputStream in = assets.open(path, AssetManager.ACCESS_STREAMING)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream(Math.max(in.available(), 1024));
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        } catch (IOException e) {
            return null;
        }
    }
}
