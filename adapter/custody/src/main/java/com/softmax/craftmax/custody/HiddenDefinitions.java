package com.softmax.craftmax.custody;

import java.lang.instrument.*;
import java.security.ProtectionDomain;
import java.util.*;
import org.objectweb.asm.*;

/** Startup interception of the Java 21 hidden-definition boundary. Public
 * Lookup call sites alone miss reflection, dynamic handles and JDK factories.
 * A hidden writer retained before acquisition must carry barriers too. */
final class HiddenDefinitions {
    static final String DEFINER = "java/lang/invoke/MethodHandles$Lookup$ClassDefiner";
    private static volatile boolean installed;
    private HiddenDefinitions() {}

    static boolean installed() { return installed; }

    static void install(Instrumentation instrumentation, Runnable coverageLost) throws Exception {
        if (installed || Runtime.version().feature() != 21
                || !instrumentation.isRetransformClassesSupported())
            throw new IllegalStateException("Java 21 retransformation required for hidden-definition coverage");
        Class<?> definer = Class.forName(DEFINER.replace('/', '.'), false, null);
        if (!instrumentation.isModifiableClass(definer))
            throw new IllegalStateException("hidden-definition boundary is not modifiable");
        // java.base must be able to call the bootstrap monitor's unnamed module.
        instrumentation.redefineModule(Object.class.getModule(), Set.of(BoundaryHooks.class.getModule()),
            Map.of(), Map.of(), Set.of(), Map.of());
        // Resolve our ASM/runtime path before installing a hook that also sees
        // lambda factories used by the transformer itself.
        try (var input = definer.getResourceAsStream("MethodHandles$Lookup$ClassDefiner.class")) {
            if (input == null) throw new IllegalStateException("missing hidden-definition class input");
            transform(input.readAllBytes());
        }
        Thread installer = Thread.currentThread();
        final boolean[] installing = {true}, applied = {false};
        final Throwable[] failure = {null};
        ClassFileTransformer transformer = new ClassFileTransformer() {
            @Override public byte[] transform(Module module, ClassLoader loader, String name, Class<?> redefining,
                                              ProtectionDomain domain, byte[] bytes) {
                if (loader != null || !DEFINER.equals(name)) return null;
                if (!installing[0] || redefining != definer || Thread.currentThread() != installer) {
                    coverageLost.run();
                    return null; // epoch is fenced before a later agent can replace the hook
                }
                try { byte[] result = HiddenDefinitions.transform(bytes); applied[0] = true; return result; }
                catch (Throwable problem) { failure[0] = problem; coverageLost.run(); return null; }
            }
        };
        instrumentation.addTransformer(transformer, true);
        try {
            instrumentation.retransformClasses(definer);
            if (!applied[0] || failure[0] != null)
                throw new IllegalStateException("hidden-definition boundary was not installed", failure[0]);
            installed = true;
        } finally { installing[0] = false; }
    }

    /** Only the byte operand immediately consumed by the native definition is
     * replaced. Do not mutate a caller's array, ClassDefiner final fields, lookup
     * privileges, class flags, class data or initialization semantics. */
    static byte[] transform(byte[] bytes) {
        ClassReader reader = new ClassReader(bytes);
        if (!DEFINER.equals(reader.getClassName())) throw new IllegalArgumentException("wrong JDK definer input");
        org.objectweb.asm.tree.ClassNode node = new org.objectweb.asm.tree.ClassNode();
        reader.accept(node, 0);
        int methods = 0, calls = 0;
        for (var method : node.methods) {
            if (!method.name.equals("defineClass") || !method.desc.equals("(ZLjava/lang/Object;)Ljava/lang/Class;")) continue;
            if ((method.access & (Opcodes.ACC_STATIC | Opcodes.ACC_NATIVE | Opcodes.ACC_ABSTRACT)) != 0)
                throw new IllegalArgumentException("unsupported hidden definer method");
            methods++;
            for (var insn : method.instructions.toArray()) {
                if (!(insn instanceof org.objectweb.asm.tree.MethodInsnNode call)
                        || !call.owner.equals("jdk/internal/access/JavaLangAccess") || !call.name.equals("defineClass")) continue;
                if (call.getOpcode() != Opcodes.INVOKEINTERFACE || !call.desc.equals(
                        "(Ljava/lang/ClassLoader;Ljava/lang/Class;Ljava/lang/String;[BLjava/security/ProtectionDomain;ZILjava/lang/Object;)Ljava/lang/Class;"))
                    throw new IllegalArgumentException("unsupported native definition call");
                calls++;
                // Exact straight-line operand construction in the Java 21 JDK.
                // Other bytes reads in diagnostic dumping must remain untouched.
                var cursor = previous(call);
                requireVar(cursor, Opcodes.ALOAD, 2); cursor = previous(cursor);
                requireField(cursor, "classFlags", "I"); cursor = previous(cursor);
                requireVar(cursor, Opcodes.ALOAD, 0); cursor = previous(cursor);
                requireVar(cursor, Opcodes.ILOAD, 1); cursor = previous(cursor);
                if (!(cursor instanceof org.objectweb.asm.tree.VarInsnNode pd) || pd.getOpcode() != Opcodes.ALOAD)
                    throw new IllegalArgumentException("unsupported protection-domain operand");
                cursor = previous(cursor); requireField(cursor, "bytes", "[B");
                requireVar(previous(cursor), Opcodes.ALOAD, 0);
                var hook = new org.objectweb.asm.tree.InsnList();
                hook.add(new org.objectweb.asm.tree.VarInsnNode(Opcodes.ALOAD, 0));
                hook.add(new org.objectweb.asm.tree.FieldInsnNode(Opcodes.GETFIELD, DEFINER, "lookup", "Ljava/lang/invoke/MethodHandles$Lookup;"));
                hook.add(new org.objectweb.asm.tree.VarInsnNode(Opcodes.ALOAD, 0));
                hook.add(new org.objectweb.asm.tree.FieldInsnNode(Opcodes.GETFIELD, DEFINER, "classFlags", "I"));
                hook.add(new org.objectweb.asm.tree.MethodInsnNode(Opcodes.INVOKESTATIC,
                    "com/softmax/craftmax/custody/BoundaryHooks", "hiddenDefinitionBytes",
                    "([BLjava/lang/invoke/MethodHandles$Lookup;I)[B", false));
                method.instructions.insert(cursor, hook);
            }
        }
        if (methods != 1 || calls != 1) throw new IllegalArgumentException("unsupported Java 21 hidden-definition layout");
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        node.accept(writer);
        return writer.toByteArray();
    }
    private static org.objectweb.asm.tree.AbstractInsnNode previous(org.objectweb.asm.tree.AbstractInsnNode node) {
        node = node.getPrevious();
        while (node != null && node.getOpcode() < 0) node = node.getPrevious();
        return node;
    }
    private static void requireVar(org.objectweb.asm.tree.AbstractInsnNode node, int opcode, int slot) {
        if (!(node instanceof org.objectweb.asm.tree.VarInsnNode var) || var.getOpcode() != opcode || var.var != slot)
            throw new IllegalArgumentException("unsupported hidden-definition operand");
    }
    private static void requireField(org.objectweb.asm.tree.AbstractInsnNode node, String name, String descriptor) {
        if (!(node instanceof org.objectweb.asm.tree.FieldInsnNode field) || field.getOpcode() != Opcodes.GETFIELD
                || !field.owner.equals(DEFINER) || !field.name.equals(name) || !field.desc.equals(descriptor))
            throw new IllegalArgumentException("unsupported hidden-definition field");
    }
}
