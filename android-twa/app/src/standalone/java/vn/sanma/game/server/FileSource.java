package vn.sanma.game.server;

import java.io.IOException;

/**
 * Where the server reads files from. Kept free of Android classes so the server can be
 * tested on a PC with a plain folder (see android-twa/harness).
 */
public interface FileSource {
    /**
     * @param path relative, already normalized path such as "game/js/main.js" (no leading slash, no "..")
     * @return the whole file, or null if it does not exist or is a directory
     */
    byte[] read(String path) throws IOException;
}
