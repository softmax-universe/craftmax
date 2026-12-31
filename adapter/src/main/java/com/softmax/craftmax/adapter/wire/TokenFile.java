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
        Path resolved = path.toAbsolutePath().normalize();
        List<String> tokens;
        try {
            // Normalize only the diagnostic display: resolving symlink/.. components
            // must remain the filesystem's job, or we could read a different ring.
            var attrs = Files.readAttributes(path, java.nio.file.attribute.BasicFileAttributes.class,
                LinkOption.NOFOLLOW_LINKS);
            if (attrs.isSymbolicLink()) throw invalid(resolved, "symbolic links are not allowed");
            if (!attrs.isRegularFile()) throw invalid(resolved, "not a regular file");
            if (attrs.size() > 8192) throw invalid(resolved, "file exceeds 8192 bytes");
            if (Files.getFileStore(path).supportsFileAttributeView("posix")) {
                var perms = Files.getPosixFilePermissions(path);
                if (perms.stream().anyMatch(p -> p.name().startsWith("GROUP_") || p.name().startsWith("OTHERS_")))
                    throw invalid(resolved, "unsafe permissions (group or others have access); run chmod 600 on this file");
            }
            tokens = Files.readAllLines(path, StandardCharsets.UTF_8);
        } catch (java.nio.file.NoSuchFileException e) {
            throw invalid(resolved, "file does not exist");
        } catch (java.nio.file.AccessDeniedException e) {
            throw invalid(resolved, "access denied; check file and parent directory permissions");
        } catch (java.nio.charset.CharacterCodingException e) {
            throw invalid(resolved, "file is not valid UTF-8");
        } catch (java.nio.file.FileSystemException e) {
            // Filesystem reason strings are provider-controlled; do not log their contents.
            throw invalid(resolved, "filesystem could not read the file");
        }
        if (tokens.isEmpty()) throw invalid(resolved, "token ring is empty");
        if (tokens.size() > 2) throw invalid(resolved, "token ring has more than two lines");
        for (String token : tokens) {
            if (token.isBlank()) throw invalid(resolved, "token ring contains a blank line");
            if (token.length() > 4096) throw invalid(resolved, "token exceeds 4096 characters");
            if (token.chars().anyMatch(Character::isWhitespace))
                throw invalid(resolved, "token contains whitespace");
        }
        if (tokens.stream().distinct().count() != tokens.size())
            throw invalid(resolved, "token ring contains duplicate tokens");
        return tokens;
    }
    private static java.io.IOException invalid(Path path, String reason) {
        return new java.io.IOException("token file '" + path + "': " + reason);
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
