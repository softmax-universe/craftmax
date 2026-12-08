package com.softmax.craftmax.custody;

import java.io.*;
import java.security.*;
import java.util.*;
import org.objectweb.asm.*;

/** Pinned semantic attempt fences. This partial catalogue alone MUST NOT enable
 * production grants: raw aliases and helper integration are not qualified.
 * Runs BEFORE StoreTransformer, which still guards stores inside these bodies.
 */
final class PaperSemanticTransformer {
    record Entry(String sha256, Set<String> methods) {}
    private final Map<String, Entry> catalogue;
    PaperSemanticTransformer() { this(load()); }
    PaperSemanticTransformer(Map<String, Entry> catalogue) { this.catalogue = Map.copyOf(catalogue); }
    Set<String> owners() { return catalogue.keySet(); }
    private static Map<String, Entry> load() {
        Properties properties = new Properties();
        try (Reader input = new StringReader(PaperSemanticCatalogue.INPUTS)) {
            properties.load(input);
        } catch (IOException e) { throw new UncheckedIOException(e); }
        Map<String, Entry> result = new TreeMap<>();
        for (String key : properties.stringPropertyNames()) if (key.endsWith(".sha256")) {
            String owner = key.substring(0, key.length() - 7);
            result.put(owner, new Entry(properties.getProperty(key),
                Set.of(properties.getProperty(owner + ".methods").split("\\|"))));
        }
        if (result.isEmpty()) throw new IllegalStateException("empty native attempt catalogue");
        return Map.copyOf(result);
    }
    byte[] transform(String owner, byte[] bytes, ClassLoader loader) {
        Entry entry = catalogue.get(owner);
        if (entry == null) return bytes;
        String hash;
        try { hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (NoSuchAlgorithmException e) { throw new AssertionError(e); }
        if (!hash.equals(entry.sha256())) throw new IllegalStateException("unrecognized native bytes: " + owner);
        ClassReader reader = new ClassReader(bytes);
        if (!reader.getClassName().equals(owner)) throw new IllegalStateException("native class identity mismatch");
        BytecodeHierarchy hierarchy = new BytecodeHierarchy(loader, bytes);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_FRAMES) {
            @Override protected String getCommonSuperClass(String a, String b) { return hierarchy.common(a, b); }
        };
        Set<String> remaining = new HashSet<>(entry.methods());
        reader.accept(new ClassVisitor(Opcodes.ASM9, writer) {
            @Override public MethodVisitor visitMethod(int access, String name, String descriptor,
                                                       String signature, String[] exceptions) {
                MethodVisitor output = super.visitMethod(access, name, descriptor, signature, exceptions);
                if (!remaining.remove(name + descriptor)) return output;
                return new OpaqueMethod(output, owner, access, name, descriptor, signature, exceptions, "semantic");
            }
        }, ClassReader.EXPAND_FRAMES);
        if (!remaining.isEmpty()) throw new IllegalStateException("missing native attempt methods: " + owner + remaining);
        return writer.toByteArray();
    }
}
