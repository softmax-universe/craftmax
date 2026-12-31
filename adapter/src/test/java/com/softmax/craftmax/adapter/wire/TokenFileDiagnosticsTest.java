package com.softmax.craftmax.adapter.wire;

import static org.junit.jupiter.api.Assertions.*;
import java.io.IOException;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class TokenFileDiagnosticsTest {
    @TempDir Path dir;
    private static final String SECRET = "fixture-secret-never-echo";

    private Path put(String text) throws IOException {
        Path file = dir.resolve("ring");
        Files.writeString(file, text);
        Files.setPosixFilePermissions(file, PosixFilePermissions.fromString("rw-------"));
        return file;
    }

    private void rejected(Path file, String reason, String... contents) {
        IOException error = assertThrows(IOException.class, () -> TokenFile.read(file));
        assertEquals("token file '" + file.toAbsolutePath().normalize() + "': " + reason, error.getMessage());
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            assertFalse(cause.toString().contains(SECRET));
            for (String text : contents) assertFalse(cause.toString().contains(text));
        }
        assertFalse(new TokenFile(file).test(SECRET), "diagnostic failures must still reject authentication");
    }

    // behavior: feedback.token-file-diagnostics
    @Test void fileFailuresNameResolvedPathAndCauseWithoutTokenContents() throws Exception {
        Path relative = Path.of("").toAbsolutePath().relativize(dir.resolve("missing"));
        rejected(relative, "file does not exist");
        rejected(dir, "not a regular file");
        Path file = put(SECRET);
        Path link = dir.resolve("link");
        Files.createSymbolicLink(link, file);
        rejected(link, "symbolic links are not allowed");
        Path dangling = dir.resolve("dangling");
        Files.createSymbolicLink(dangling, dir.resolve("missing"));
        rejected(dangling, "symbolic links are not allowed");
        file = put(SECRET + "x".repeat(8193));
        rejected(file, "file exceeds 8192 bytes");
        file = put(SECRET);
        for (String permissions : List.of("rw-r--r--", "rw-r-----", "rw-----w-", "rw---x---")) {
            Files.setPosixFilePermissions(file, PosixFilePermissions.fromString(permissions));
            rejected(file, "unsafe permissions (group or others have access); run chmod 600 on this file");
        }
        Files.setPosixFilePermissions(file, PosixFilePermissions.fromString("rw-------"));
        assertEquals(List.of(SECRET), TokenFile.read(file));
    }

    @Test void ringFailuresExplainRulesWithoutEchoingAnyToken() throws Exception {
        rejected(put(""), "token ring is empty");
        rejected(put(SECRET + "\nsecond-secret\nthird-secret\n"), "token ring has more than two lines",
            "second-secret", "third-secret");
        rejected(put(SECRET + "\n\n"), "token ring contains a blank line");
        rejected(put(SECRET + "x".repeat(4097)), "token exceeds 4096 characters");
        rejected(put(SECRET + " with-space"), "token contains whitespace", "with-space");
        rejected(put(SECRET + "\ttab"), "token contains whitespace");
        rejected(put(SECRET + "\n" + SECRET), "token ring contains duplicate tokens");
        Path file = put(SECRET);
        Files.write(file, new byte[]{(byte) 0xc3, (byte) 0x28}, StandardOpenOption.APPEND);
        rejected(file, "file is not valid UTF-8");
    }

    @Test void parentSymlinkAndDotDotKeepConfiguredFileSemantics() throws Exception {
        Path target = Files.createDirectories(dir.resolve("data/subdir"));
        Path link = Files.createSymbolicLink(dir.resolve("link"), target);
        Path configured = link.resolve("../ring");
        Path actual = target.getParent().resolve("ring");
        Path normalized = configured.toAbsolutePath().normalize();
        Files.writeString(actual, SECRET);
        Files.writeString(normalized, "fixture-other-ring");
        for (Path file : List.of(actual, normalized))
            Files.setPosixFilePermissions(file, PosixFilePermissions.fromString("rw-------"));

        assertEquals(List.of(SECRET), TokenFile.read(configured));
        assertTrue(new TokenFile(configured).test(SECRET));
        assertFalse(new TokenFile(configured).test("fixture-other-ring"));
        Files.delete(normalized);
        assertEquals(List.of(SECRET), TokenFile.read(configured));
        Files.writeString(actual, SECRET + " with-space");
        rejected(configured, "token contains whitespace", "with-space");
        Files.delete(actual);
        rejected(configured, "file does not exist");
    }

    @Test void validBoundaryRingsRemainAccepted() throws Exception {
        String token = "a".repeat(4096);
        assertEquals(List.of(token, "b".repeat(4095)), TokenFile.read(put(token + "\n" + "b".repeat(4095))));
        assertEquals(List.of(SECRET, "fixture-next"), TokenFile.read(put(SECRET + "\nfixture-next\n")));
    }
}
