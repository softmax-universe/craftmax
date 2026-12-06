package com.softmax.craftmax.adapter.core;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class SafetyTest {
    final DemoModerator m = new DemoModerator(120, 300, List.of("badword"));
    @Test void passesAndUsesConservativeClass() {
        assertEquals("passed", m.moderate("Hello.", "minor").status());
        assertEquals(120, m.limit("unknown")); assertEquals(300, m.limit("adult"));
        assertEquals("rewritten", m.moderate("a".repeat(121), "minor").status());
        assertEquals("passed", m.moderate("a".repeat(121), "adult").status());
    }
    @Test void rewritesAtSentenceBoundaryAndNeverSplitsSurrogates() {
        assertEquals("Hello.", m.moderate("Hello. " + "x".repeat(150), "minor").text());
        String text = "a".repeat(119) + "\uD83D\uDE00" + "x".repeat(10);
        assertEquals(119, m.moderate(text, "minor").text().length());
    }
    @Test void blocksBeforeTruncating() {
        for (String line : List.of("BADWORD", "x".repeat(130)+"badword", "https://example.com", "WWW.example.net", "discord.gg/invite", "test\nline", "§cRed", "  "))
            assertTrue(m.moderate(line, "adult").dropped(), line);
    }
    @Test void globalAndIndividualLatchesComposeAndRestore() {
        KillSwitch k = new KillSwitch(false, Set.of());
        k.set("h_a", true); k.set("all", true); k.set("all", false);
        assertTrue(k.killed("h_a")); assertFalse(k.killed("h_b"));
        KillSwitch restored = new KillSwitch(k.global(), k.helpers());
        assertTrue(restored.killed("h_a")); restored.set("h_a", false); assertFalse(restored.killed("h_a"));
    }
    @Test void auditFailureDoesNotAbortMultiHelperCancellation() {
        List<Result> delivered = new ArrayList<>(); List<RuntimeException> faults = new ArrayList<>();
        ActionAudit audit = new ActionAudit((a, owner, session, result) -> { throw new IllegalStateException("disk unavailable"); }, faults::add);
        Action a = new Action("a", "mc.goto", "h_a", 10, Map.of("x", 1));
        Result cancelled = new Result("cancelled", "killed", "", Map.of());
        List<TaskRunner> runners = new ArrayList<>();
        for (String helper : List.of("h_a", "h_b")) {
            BodyPort body = new BodyPort() {
                public Vec3 position() { return new Vec3(0, 80, 0); }
                public void move(Vec3 p) { fail("cancelled body moved"); }
                public boolean blocked(Vec3 p) { return false; }
                public String ownerId() { return "p_abc"; }
                public Vec3 ownerPosition() { return position(); }
                public boolean canRoam(Vec3 p) { return true; }
            };
            TaskRunner runner = new TaskRunner(body, () -> 0L, (id, p) -> {});
            Action task = new Action(a.id(), a.op(), helper, 10, Map.of("x", 10, "y", 80, "z", 0));
            runner.submit(task, r -> audit.finish(task, "p_abc", "session", r, delivered::add));
            runners.add(runner);
        }
        for (TaskRunner runner : runners) runner.cancel("killed");
        for (TaskRunner runner : runners) { assertNull(runner.activeId()); runner.tick(); }
        assertFalse(audit.healthy()); assertEquals(2, delivered.size()); assertEquals(1, faults.size());
        assertTrue(delivered.stream().allMatch(r -> r.status().equals("cancelled") && r.code().equals("killed")));
    }
    @Test void auditIsJsonlAndIncludesCancelledActionsAfterClose(@TempDir Path dir) throws Exception {
        Path p = dir.resolve("actions.jsonl"); ActionLog log = new ActionLog(p);
        Action action = new Action("a", "mc.goto", "h_a", 10, Map.of("x", 1));
        Result cancelled = new Result("cancelled", "disconnected", "", Map.of());
        log.record(1, "session-a", action, "p_abc", cancelled);
        log.record(2, "session-b", action, "p_abc", Result.rejected("killed", ""));
        var lines = Files.readAllLines(p); assertEquals(2, lines.size());
        var row = new ObjectMapper().readTree(lines.getFirst());
        assertEquals("disconnected", row.path("result").path("code").asText());
        assertEquals("p_abc", row.path("owner").asText());
        assertEquals("session-a", row.path("session").asText());
    }
}
