package custodyprobe;

import java.lang.instrument.Instrumentation;
import java.lang.invoke.MethodHandles;
import java.nio.file.*;

/** Earlier-agent negative control: hidden classes cannot be retransformed. */
public final class EarlyHiddenAgent {
    private static Object retained;
    public static void premain(String path, Instrumentation instrumentation) throws Exception {
        var lookup = MethodHandles.lookup().defineHiddenClass(Files.readAllBytes(Path.of(path)), true);
        retained = lookup.lookupClass().getConstructor().newInstance();
        System.out.println("EARLY_HIDDEN_RETAINED=" + retained.getClass().isHidden());
    }
}
