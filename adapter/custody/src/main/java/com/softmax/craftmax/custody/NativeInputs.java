package com.softmax.craftmax.custody;

import java.security.*;
import java.util.*;

/** Exact pre-transform input provenance, indexed by defining-loader identity.
 * Resource lookup is insufficient: a shadow definition can inherit a parent's
 * .class resource. This does NOT certify later transformers or writer coverage. */
final class NativeInputs {
    private static final IdentityHashMap<ClassLoader, Map<String,String>> INPUTS = new IdentityHashMap<>();
    private static final int MAX_INPUTS = 65_536;
    private static int count;
    static boolean watches(String name) {
        return name != null; // called only after eligible bytecode transformed successfully
    }
    static synchronized void record(ClassLoader loader, String internalName, byte[] input) {
        String sha;
        try { sha = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(input)); }
        catch (NoSuchAlgorithmException e) { throw new AssertionError(e); }
        Map<String,String> byName = INPUTS.get(loader);
        String previous = byName == null ? null : byName.get(internalName);
        if (previous != null) {
            if (!previous.equals(sha)) throw new IllegalStateException("native input identity changed: " + internalName);
            return;
        }
        if (count >= MAX_INPUTS) throw new IllegalStateException("native input provenance capacity exhausted");
        if (byName == null) { byName = new HashMap<>(); INPUTS.put(loader,byName); }
        byName.put(internalName,sha); count++;
    }
    static synchronized boolean observed(Class<?> type) {
        Map<String,String> byName = INPUTS.get(type.getClassLoader());
        return byName != null && byName.containsKey(type.getName().replace('.', '/'));
    }
    static synchronized void verify(Class<?> type, String expected) {
        Map<String,String> byName = INPUTS.get(type.getClassLoader());
        String name = type.getName().replace('.','/');
        if (byName == null || !Objects.requireNonNull(expected).equals(byName.get(name)))
            throw new IllegalArgumentException("unobserved or unsupported native definition: " + type.getName());
    }
    private NativeInputs() {}
}
