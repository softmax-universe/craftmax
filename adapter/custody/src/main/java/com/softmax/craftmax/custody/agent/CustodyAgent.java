package com.softmax.craftmax.custody.agent;

import java.lang.instrument.Instrumentation;
import java.nio.file.Path;
import java.util.jar.JarFile;

/** Startup only. No agentmain, late attach or plugin-local hook copy. The runtime
 * retransforms only the Java 21 hidden-definition boundary during startup. */
public final class CustodyAgent {
    private CustodyAgent() {}
    public static void premain(String arguments, Instrumentation instrumentation) throws Exception {
        if (arguments != null && !arguments.isEmpty())
            throw new IllegalArgumentException("custody agent has no qualification override arguments");
        Path self = Path.of(CustodyAgent.class.getProtectionDomain().getCodeSource().getLocation().toURI());
        // Keep the JarFile open for the lifetime of bootstrap class loading.
        instrumentation.appendToBootstrapClassLoaderSearch(new JarFile(self.toFile()));
        Class<?> runtime = Class.forName("com.softmax.craftmax.custody.MonitorRuntime", true, null);
        runtime.getMethod("start", Instrumentation.class).invoke(null, instrumentation);
    }
}
