package com.softmax.craftmax.adapter.core;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.*;
import java.util.*;

class StagedOpeningTest {
    @TempDir Path dir;
    private static StagedOpening share(int n) { return new StagedOpening("share", n, Set.of()); }
    @Test void listAllNoneAndImmutableSnapshot() {
        UUID a = new UUID(0, 1), b = new UUID(0, 2);
        Set<UUID> ids = new HashSet<>(Set.of(a));
        StagedOpening list = new StagedOpening("list", 0, ids); ids.add(b);
        assertTrue(list.allows(a)); assertFalse(list.allows(b));
        assertTrue(StagedOpening.all().allows(b));
        assertFalse(new StagedOpening("none", 0, Set.of()).allows(a));
    }
    @Test void sharesAreStableNestedAndCoverEndpoints() {
        for (int i = 0; i < 10000; i++) {
            UUID id = new UUID(0, i);
            int bucket = StagedOpening.bucket(id);
            assertEquals(bucket, StagedOpening.bucket(UUID.fromString(id.toString())));
            assertTrue(bucket >= 0 && bucket < 10000);
            assertFalse(share(0).allows(id)); assertTrue(share(100).allows(id));
            if (share(25).allows(id)) assertTrue(share(50).allows(id));
            if (share(50).allows(id)) assertTrue(share(75).allows(id));
        }
    }
    @Test void eachModeSurvivesRestart() throws Exception {
        Path file = dir.resolve("opening.txt"); assertEquals(StagedOpening.all(), StagedOpening.load(file));
        for (StagedOpening p : List.of(StagedOpening.all(), new StagedOpening("none",0,Set.of()),
            share(37), new StagedOpening("list",0,Set.of(new UUID(0,3),new UUID(0,4))))) {
            p.save(file); assertEquals(p, StagedOpening.load(file));
            assertFalse(Files.exists(dir.resolve("opening.txt.tmp")));
        }
    }
    @Test void invalidSnapshotsFailClosed() throws Exception {
        Path file = dir.resolve("opening.txt");
        for (String bad : List.of("", "all\n", "share\n101\n", "oops\n0\n", "all\n0\nnot-a-uuid\n", "none\n2\n", "all\n0\n00000000-0000-0000-0000-000000000001\n")) {
            Files.writeString(file,bad); assertThrows(java.io.IOException.class, () -> StagedOpening.load(file));
        }
        assertThrows(IllegalArgumentException.class, () -> share(-1));
        assertThrows(IllegalArgumentException.class, () -> share(101));
    }
    @Test void failedSaveKeepsCommittedSnapshot() throws Exception {
        Path file = dir.resolve("opening.txt"); share(25).save(file);
        Files.createDirectory(dir.resolve("opening.txt.tmp"));
        assertThrows(java.io.IOException.class, () -> StagedOpening.all().save(file));
        assertEquals(share(25), StagedOpening.load(file));
    }
}
