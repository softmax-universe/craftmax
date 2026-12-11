package com.softmax.craftmax.adapter.wire;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.LinkOption;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Predicate;
import java.util.logging.Logger;

/** Legacy rotating bearer ring, one or two newline-separated tokens.
 * Deprecated ahead of Phase 5B removal: migrate co-located runs to a 0600 Unix domain socket
 * (inside a 0700 directory) or remote connections to TLS with identity.softmax.com RS256 service JWTs.
 * Operator writes atomically; unreadable/malformed snapshots fail closed for new
 * handshakes. Existing sessions finish their receipts; this is not a kill switch.
 */
@Deprecated
public final class TokenFile implements Predicate<String> {
    private static final Logger LOG = Logger.getLogger(TokenFile.class.getName());
    private static final AtomicBoolean DEPRECATION_WARNED = new AtomicBoolean(false);
    private final Path path;
    public TokenFile(Path path) {
        this.path = path;
        warnDeprecatedOnce();
    }
    private static void warnDeprecatedOnce() {
        if (DEPRECATION_WARNED.compareAndSet(false, true)) {
            LOG.warning("[DEPRECATED] TokenFile auth is deprecated and will be removed in Phase 5B. "
                + "Migrate to a co-located Unix domain socket (0600 inside 0700 dir) or remote TLS "
                + "with identity.softmax.com RS256 service JWTs.");
        }
    }
    public static List<String> read(Path path) throws java.io.IOException {
        warnDeprecatedOnce();
        if (!Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS) || Files.size(path) > 8192)
            throw new java.io.IOException("invalid token file");
        if (Files.getFileStore(path).supportsFileAttributeView("posix")) {
            var perms = Files.getPosixFilePermissions(path);
            if (perms.stream().anyMatch(p -> p.name().startsWith("GROUP_") || p.name().startsWith("OTHERS_")))
                throw new java.io.IOException("unsafe token file permissions");
        }
        var tokens = Files.readAllLines(path, StandardCharsets.UTF_8);
        if (tokens.isEmpty() || tokens.size() > 2 || tokens.stream().anyMatch(t ->
                t.isBlank() || t.length() > 4096 || t.chars().anyMatch(Character::isWhitespace)) ||
                tokens.stream().distinct().count() != tokens.size())
            throw new java.io.IOException("invalid token ring");
        return tokens;
    }
    @Override public boolean test(String candidate) {
        try {
            boolean match = false;
            for (String token : read(path))
                match |= MessageDigest.isEqual(candidate.getBytes(StandardCharsets.UTF_8), token.getBytes(StandardCharsets.UTF_8));
            return match;
        } catch (java.io.IOException | RuntimeException e) { return false; }
    }
}
