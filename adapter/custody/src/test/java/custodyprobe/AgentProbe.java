package custodyprobe;

import com.softmax.craftmax.custody.*;
import java.util.List;

/** Separate JVM entry point; class itself is transformed by the startup agent. */
public final class AgentProbe {
    private int value;
    private void exercise(int v) {
        if (v > 0) value = v;
        else value = -v;
        int[] array = {0}; array[0] = value;
        java.util.Arrays.fill(array, value);
        if (array[0] != v) throw new AssertionError("agent changed native execution");
    }
    public static void main(String[] args) {
        new AgentProbe().exercise(2);
        if (MonitorRuntime.class.getClassLoader() != null || BoundaryHooks.class.getClassLoader() != null)
            throw new AssertionError("split bootstrap identity");
        var status = MonitorRuntime.status();
        if (!status.installed() || status.qualified() || status.transformedClasses() < 1)
            throw new AssertionError("unexpected startup coverage: " + status);
        try {
            MonitorRuntime.ledger().acquire("helper", List.of(new CustodyLedger.Resource("cell", "world:0:0:0")));
            throw new AssertionError("incomplete agent granted custody");
        } catch (IllegalStateException expected) {
            if (!"production custody requires atomic native binding".equals(expected.getMessage()))
                throw new AssertionError("startup stores poisoned enforcement instead of denying admission", expected);
            new AgentProbe().exercise(3);
            try {
                MonitorRuntime.ledger().acquire("helper", List.of(new CustodyLedger.Resource("cell", "world:1:0:0")));
                throw new AssertionError("incomplete agent granted a second request");
            } catch (IllegalStateException second) {
                if (!"production custody requires atomic native binding".equals(second.getMessage()))
                    throw new AssertionError("denied request poisoned the epoch", second);
            }
            System.out.println("UNQUALIFIED_GRANT_DENIED " + status);
        }
    }
}
