package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;

import com.softmax.craftmax.adapter.core.Provenance.Cell;
import java.util.*;
import org.junit.jupiter.api.Test;

class ProvenanceTest {
    /** In-memory durable store: what a chunk's PersistentDataContainer keeps across unload/reload. */
    static final class MemStore implements Provenance.Store {
        final Map<String, String> data = new HashMap<>();
        int writes;
        public String read(String w, int cx, int cz) { return data.get(w + "/" + cx + "/" + cz); }
        public void write(String w, int cx, int cz, String enc) {
            writes++;
            if (enc == null) data.remove(w + "/" + cx + "/" + cz); else data.put(w + "/" + cx + "/" + cz, enc);
        }
    }

    static Cell c(int x, int y, int z) { return new Cell("w", x, y, z); }

    @Test void referenceModelEquivalenceOver500SeededSteps() {
        for (long seed : new long[] {1, 7, 20261214}) {
            Random r = new Random(seed);
            MemStore store = new MemStore();
            Provenance ledger = new Provenance(store);
            Map<Cell, String> model = new HashMap<>();
            // A 3x3-chunk area with a few layers, so pistons and explosions cross chunk borders.
            int span = 48;
            for (int step = 0; step < 500; step++) {
                Cell cell = c(r.nextInt(span) - 16, r.nextInt(3), r.nextInt(span) - 16);
                switch (r.nextInt(7)) {
                    case 0, 1 -> { // human place
                        String by = Provenance.human("p_" + r.nextInt(3));
                        ledger.place(cell, by); model.put(cell, by);
                    }
                    case 2 -> { // helper place
                        String by = Provenance.helper("h_" + r.nextInt(2), "p_" + r.nextInt(3));
                        ledger.place(cell, by); model.put(cell, by);
                    }
                    case 3 -> { ledger.clear(cell); model.remove(cell); } // break
                    case 4 -> { // explosion: a sphere of cells goes
                        for (int dx = -1; dx <= 1; dx++) for (int dz = -1; dz <= 1; dz++) {
                            Cell e = c(cell.x() + dx, cell.y(), cell.z() + dz);
                            ledger.clear(e); model.remove(e);
                        }
                    }
                    case 5 -> { // fluid / burn on a vertical column
                        for (int y = 0; y < 3; y++) { Cell e = c(cell.x(), y, cell.z()); ledger.clear(e); model.remove(e); }
                    }
                    default -> { // piston: push a row of up to 4 blocks one cell along x
                        List<Cell> from = new ArrayList<>(), to = new ArrayList<>();
                        int n = 1 + r.nextInt(4);
                        for (int i = 0; i < n; i++) { from.add(c(cell.x() + i, cell.y(), cell.z())); to.add(c(cell.x() + i + 1, cell.y(), cell.z())); }
                        String[] vals = new String[n];
                        for (int i = 0; i < n; i++) vals[i] = model.get(from.get(i));
                        for (Cell f : from) model.remove(f);
                        for (int i = 0; i < n; i++) if (vals[i] != null) model.put(to.get(i), vals[i]); else model.remove(to.get(i));
                        ledger.move(from, to);
                    }
                }
                if (step % 37 == 0) { // chunk unload: memory dropped, store keeps everything
                    ledger.evict("w", Math.floorDiv(cell.x(), 16), Math.floorDiv(cell.z(), 16));
                }
                if (step % 101 == 0) ledger = new Provenance(store); // server restart
                assertLedgerEquals(model, ledger, span);
            }
            assertLedgerEquals(model, ledger, span);
            assertLedgerEquals(model, new Provenance(store), span); // survives a full reload
        }
    }

    static void assertLedgerEquals(Map<Cell, String> model, Provenance ledger, int span) {
        for (int x = -16; x < span; x++) for (int z = -16; z < span + 1; z++) for (int y = 0; y < 3; y++)
            assertEquals(model.get(c(x, y, z)), ledger.by(c(x, y, z)), x + "," + y + "," + z);
    }

    @Test void survivesChunkUnloadAndReload() {
        MemStore store = new MemStore();
        Provenance ledger = new Provenance(store);
        ledger.place(c(3, 64, 3), Provenance.human("p_a"));
        ledger.place(c(20, 64, 3), Provenance.helper("h_1", "p_b"));
        ledger.evict("w", 0, 0); ledger.evict("w", 1, 0);
        assertEquals("human:p_a", ledger.by(c(3, 64, 3)));
        assertEquals("helper:h_1/p_b", ledger.by(c(20, 64, 3)));
        assertEquals("human:p_a", new Provenance(store).by(c(3, 64, 3)));
        ledger.clear(c(3, 64, 3));
        assertNull(store.read("w", 0, 0), "an empty chunk drops its record");
    }

    @Test void negativeCoordinatesLiveInTheRightChunk() {
        MemStore store = new MemStore();
        new Provenance(store).place(c(-1, 5, -17), Provenance.human("p_a"));
        assertNotNull(store.read("w", -1, -2));
        assertEquals("human:p_a", new Provenance(store).by(c(-1, 5, -17)));
    }

    @Test void unchangedWritesDoNotRewriteTheChunk() {
        MemStore store = new MemStore();
        Provenance ledger = new Provenance(store);
        ledger.place(c(1, 1, 1), Provenance.human("p_a"));
        ledger.place(c(1, 1, 1), Provenance.human("p_a"));
        ledger.clear(c(9, 9, 9));
        assertEquals(1, store.writes);
    }

    @Test void guardProtectsOnlyOtherHumansBlocks() {
        String owner = "p_owner";
        assertTrue(Provenance.protectedFrom(Provenance.human("p_friend"), owner));
        assertFalse(Provenance.protectedFrom(Provenance.human(owner), owner), "owner-placed stays allowed");
        assertFalse(Provenance.protectedFrom(Provenance.helper("h_1", owner), owner));
        assertFalse(Provenance.protectedFrom(Provenance.helper("h_9", "p_friend"), owner),
            "another player's helper is not a human build; claims already scope it");
        assertFalse(Provenance.protectedFrom(null, owner), "unknown blocks keep today's behaviour");
        assertTrue(Provenance.protectedFrom(Provenance.human("p_friend"), null), "no owner online: fail closed");
    }

    @Test void damagedStoredTextLosesOnlyItsOwnLines() {
        MemStore store = new MemStore();
        store.data.put("w/0/0", "1,2,3=human:p_a\ngarbage\n4,5,x=human:p_b\n99,1,1=human:p_c\n5,5,5=other:zzz\n6,6,6=helper:h/p\n");
        Provenance ledger = new Provenance(store);
        assertEquals("human:p_a", ledger.by(c(1, 2, 3)));
        assertEquals("helper:h/p", ledger.by(c(6, 6, 6)));
        assertNull(ledger.by(c(4, 5, 0)));
        assertNull(ledger.by(c(5, 5, 5)));
        assertNull(ledger.by(c(99, 1, 1)), "a cell outside its chunk's record is ignored");
    }

    @Test void identifiersCannotInjectOrSpoof() {
        assertThrows(IllegalArgumentException.class, () -> Provenance.human("p_a\nhuman:p_b"));
        assertThrows(IllegalArgumentException.class, () -> Provenance.human("p_a/p_b"));
        assertThrows(IllegalArgumentException.class, () -> Provenance.helper("h_1", ""));
        assertThrows(IllegalArgumentException.class, () -> new Provenance(new MemStore()).place(c(0, 0, 0), "robot:x"));
    }

    @Test void pistonDestroysTheBlockItLandsOn() {
        Provenance ledger = new Provenance(new MemStore());
        ledger.place(c(0, 0, 0), Provenance.human("p_a"));
        ledger.place(c(1, 0, 0), Provenance.human("p_b"));
        ledger.move(List.of(c(0, 0, 0)), List.of(c(1, 0, 0)));
        assertNull(ledger.by(c(0, 0, 0)));
        assertEquals("human:p_a", ledger.by(c(1, 0, 0)));
        ledger.move(List.of(c(5, 0, 0)), List.of(c(1, 0, 0))); // untracked block pushed onto a tracked one
        assertNull(ledger.by(c(1, 0, 0)));
    }
}
