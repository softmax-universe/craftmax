package com.softmax.craftmax.adapter.paper;

/** Child JVM has no boot append, even if a same-named runtime is on its app path. */
public final class CustodyBridgeLoaderProbe {
    public static void main(String[] args) throws Exception {
        if (args.length!=0 && args[0].equals("lookalike")) {
            Class<?> application=Class.forName("com.softmax.craftmax.custody.MonitorRuntime");
            if (application.getClassLoader()==null) throw new AssertionError("test unexpectedly has bootstrap monitor");
        }
        if (CustodyGuard.find(new Object())!=null) throw new AssertionError("application runtime granted custody");
        System.out.println("NO_BOOTSTRAP_AUTHORITY");
    }
}
