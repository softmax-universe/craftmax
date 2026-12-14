package com.softmax.craftmax.custody;

import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.*;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

class AgentLaunchTest {
    @Test void realStartupAgentUsesBootstrapHooksAndRefusesUnqualifiedGrant() throws Exception {
        Path output = Files.createTempFile(Path.of(System.getenv("TMPDIR")), "custody-agent-", ".log");
        Path classes = Path.of(AgentLaunchTest.class.getProtectionDomain().getCodeSource().getLocation().toURI());
        Process process = new ProcessBuilder(Path.of(System.getProperty("java.home"), "bin", "java").toString(),
            "-XX:-CreateCoredumpOnCrash", "-Xverify:all", "-javaagent:" + System.getProperty("custody.agent"),
            "-cp", classes.toString(), "custodyprobe.AgentProbe").redirectErrorStream(true).redirectOutput(output.toFile()).start();
        try {
            assertTrue(process.waitFor(30, TimeUnit.SECONDS), "agent process timed out");
            String result = Files.readString(output);
            assertEquals(0, process.exitValue(), result);
            assertTrue(result.contains("UNQUALIFIED_GRANT_DENIED"), result);
            assertTrue(result.contains("transformationFailures=0"), result);
        } finally { if (process.isAlive()) process.destroyForcibly().waitFor(); Files.deleteIfExists(output); }
    }
}
