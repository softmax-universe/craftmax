package com.softmax.craftmax.custody.probe;

import java.lang.instrument.Instrumentation;
import java.nio.file.Path;
import java.util.jar.JarFile;

/** Disposable conformance agent. NEVER included in production monitor artifacts. */
public final class NativeProbeAgent {
    public static void premain(String monitorJar, Instrumentation instrumentation) throws Exception {
        Path self = Path.of(NativeProbeAgent.class.getProtectionDomain().getCodeSource().getLocation().toURI());
        instrumentation.appendToBootstrapClassLoaderSearch(new JarFile(Path.of(monitorJar).toFile()));
        instrumentation.appendToBootstrapClassLoaderSearch(new JarFile(self.toFile()));
        Class.forName("com.softmax.craftmax.custody.NativeProbeSupport", true, null)
            .getMethod("start", Instrumentation.class).invoke(null, instrumentation);
    }
}
