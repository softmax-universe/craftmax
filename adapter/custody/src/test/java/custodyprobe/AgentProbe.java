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
            System.out.println("UNQUALIFIED_GRANT_DENIED " + status);
        }
    }
}
