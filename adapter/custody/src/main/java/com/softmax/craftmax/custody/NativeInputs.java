package com.softmax.craftmax.custody;

import java.security.*;
import java.util.*;

/** Exact pre-transform input provenance, indexed by defining-loader identity.
 * Resource lookup is insufficient: a shadow definition can inherit a parent's
 * .class resource. This does NOT certify later transformers or writer coverage. */
final class NativeInputs {
    private static final IdentityHashMap<ClassLoader, Map<String,String>> INPUTS = new IdentityHashMap<>();
    private static final IdentityHashMap<ClassLoader, Map<String,Set<String>>> FIELDS = new IdentityHashMap<>();
    private static final int MAX_INPUTS = 65_536;
    private static final int MAX_FIELDS = 524_288;
    private static int count;
    private static int fieldCount;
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
        // Read the observed definition, not inherited resources or reflective
        // getDeclaredFields(): the latter resolves unrelated optional types.
        var reader = new org.objectweb.asm.ClassReader(input);
        if (!reader.getClassName().equals(internalName)) throw new IllegalArgumentException("native input name mismatch");
        Set<String> layout = new HashSet<>();
        reader.accept(new org.objectweb.asm.ClassVisitor(org.objectweb.asm.Opcodes.ASM9) {
            @Override public org.objectweb.asm.FieldVisitor visitField(int access, String name, String descriptor,
                                                                       String signature, Object value) {
                layout.add(name + ":" + descriptor); return null;
            }
        }, org.objectweb.asm.ClassReader.SKIP_CODE | org.objectweb.asm.ClassReader.SKIP_DEBUG | org.objectweb.asm.ClassReader.SKIP_FRAMES);
        if ((long)fieldCount + layout.size() > MAX_FIELDS)
            throw new IllegalStateException("native field metadata capacity exhausted");
        if (byName == null) { byName = new HashMap<>(); INPUTS.put(loader,byName); }
        byName.put(internalName,sha); count++; fieldCount += layout.size();
        FIELDS.computeIfAbsent(loader, ignored -> new HashMap<>()).put(internalName, Set.copyOf(layout));
    }
    /** Null means the class was not observed; false is an authoritative absence. */
    static synchronized Boolean declaresField(Class<?> owner, String name, String descriptor) {
        Map<String,Set<String>> byName = FIELDS.get(owner.getClassLoader());
        Set<String> layout = byName == null ? null : byName.get(owner.getName().replace('.', '/'));
        return layout == null ? null : layout.contains(name + ":" + descriptor);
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
