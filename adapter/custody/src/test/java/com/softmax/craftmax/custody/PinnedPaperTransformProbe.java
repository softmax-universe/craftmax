package com.softmax.craftmax.custody;

import java.nio.file.*;
import java.net.*;
import java.security.*;
import java.util.*;
import java.util.jar.*;
import org.objectweb.asm.*;

/** Explicit, pinned real-bytecode probe. Not a native custody qualification. */
public final class PinnedPaperTransformProbe {
    private static final String SHA256 = "c64fb7dbc95cd15aa0b7460a5b1e117eef5ee91c4e6fa7a8f1fe6487b6c31507";
    private static final String API_SHA256 = "aab18363ca5a1aaadd4e2716ee0de50bc26f352901af962177d86484baff7478";
    private static final Map<String, String> METHODS = Map.of(
        "org/bukkit/Sound", "<clinit>()V",
        "net/minecraft/sounds/SoundEvents", "<clinit>()V",
        "net/minecraft/world/level/block/Blocks", "<clinit>()V",
        "org/bukkit/Material", "<clinit>()V",
        "net/minecraft/world/item/Items", "<clinit>()V",
        "net/minecraft/util/datafix/fixes/BlockStateData", "bootstrap3_2()V",
        "ca/spottedleaf/dataconverter/minecraft/converters/helpers/HelperBlockFlatteningV1450", "<clinit>()V");

    public static void main(String[] args) throws Exception {
        if (args.length != 2) throw new IllegalArgumentException("patched-paper.jar libraries-directory");
        Path paper = Path.of(args[0]), libraries = Path.of(args[1]);
        String actual = sha256(paper);
        if (!actual.equals(SHA256)) throw new IllegalArgumentException("unsupported patched Paper SHA256: " + actual);
        Path api = libraries.resolve("io/papermc/paper/paper-api/1.21.8-R0.1-SNAPSHOT/paper-api-1.21.8-R0.1-SNAPSHOT.jar");
        String apiHash = sha256(api);
        if (!apiHash.equals(API_SHA256)) throw new IllegalArgumentException("unsupported Paper API SHA256: " + apiHash);
        List<Path> paths = new ArrayList<>(); paths.add(paper);
        try (var files = Files.walk(libraries)) {
            files.filter(p -> p.toString().endsWith(".jar")).sorted().forEach(paths::add);
        }
        URL[] urls = new URL[paths.size()];
        for (int i = 0; i < paths.size(); i++) urls[i] = paths.get(i).toUri().toURL();
        int checked = 0;
        try (URLClassLoader loader = new URLClassLoader(urls, PinnedPaperTransformProbe.class.getClassLoader());
             JarFile jar = new JarFile(paper.toFile()); JarFile apiJar = new JarFile(api.toFile())) {
            for (String name : new TreeSet<>(METHODS.keySet())) {
                byte[] original;
                JarFile source = name.startsWith("org/bukkit/") ? apiJar : jar;
                try (var in = source.getInputStream(Objects.requireNonNull(source.getJarEntry(name + ".class")))) {
                    original = in.readAllBytes();
                }
                byte[] transformed = new StoreTransformer().transform(original, loader);
                Set<String> opaque = new TreeSet<>();
                new ClassReader(transformed).accept(new ClassVisitor(Opcodes.ASM9) {
                    @Override public MethodVisitor visitMethod(int a, String method, String desc, String signature, String[] e) {
                        return new MethodVisitor(Opcodes.ASM9) {
                            @Override public void visitMethodInsn(int opcode, String owner, String hook, String d, boolean itf) {
                                if (owner.equals(Type.getInternalName(BoundaryHooks.class)) && hook.equals("opaque"))
                                    opaque.add(method + desc);
                            }
                        };
                    }
                }, 0);
                if (!opaque.contains(METHODS.get(name)))
                    throw new AssertionError("missing full-scope hook on " + name + "." + METHODS.get(name));
                checked++;
                System.out.println("TRANSFORMED " + name + " opaque=" + opaque);
            }
        }
        if (checked != METHODS.size()) throw new AssertionError("incomplete probe");
        System.out.println("PASS pinned Paper transform probe: " + checked + " classes, sha256=" + actual);
        System.out.println("NOT a production custody grant, graph-binding or ProtectionFixture acceptance result.");
    }
    private static String sha256(Path path) throws Exception {
        try (var in = Files.newInputStream(path)) {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[65536];
            for (int n; (n = in.read(buffer)) != -1;) digest.update(buffer, 0, n);
            return HexFormat.of().formatHex(digest.digest());
        }
    }
}
