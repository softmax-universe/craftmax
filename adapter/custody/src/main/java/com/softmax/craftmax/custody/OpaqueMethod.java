package com.softmax.craftmax.custody;

import org.objectweb.asm.*;
import org.objectweb.asm.tree.*;

/**
 * A conservative alternative to instruction expansion, never a coverage waiver.
 * Entire original body (including original catches/finally) is inside one fence.
 * Existing leases are lost even for a no-op; new acquisition is impossible until
 * normal return or exceptional unwind. Final stores stay in their JVM initializer.
 */
final class OpaqueMethod extends MethodNode implements Opcodes {
    private static final String HOOK = Type.getInternalName(BoundaryHooks.class);
    private final MethodVisitor output;
    private final String owner;
    private final String entryHook;
    private final int[] targetLocals;

    OpaqueMethod(MethodVisitor output, String owner, int access, String name,
                 String descriptor, String signature, String[] exceptions) {
        this(output, owner, access, name, descriptor, signature, exceptions, "opaque");
    }

    OpaqueMethod(MethodVisitor output, String owner, int access, String name,
                 String descriptor, String signature, String[] exceptions, String entryHook) {
        this(output, owner, access, name, descriptor, signature, exceptions, entryHook, null);
    }

    OpaqueMethod(MethodVisitor output, String owner, int access, String name,
                 String descriptor, String signature, String[] exceptions, String entryHook, int[] targetLocals) {
        super(ASM9, access, name, descriptor, signature, exceptions);
        if (name.equals("<init>")) throw new IllegalArgumentException("opaque constructor not supported");
        this.output = output; this.owner = owner; this.entryHook = entryHook;
        this.targetLocals = targetLocals == null ? null : targetLocals.clone();
    }

    private static MethodInsnNode hook(String name, String descriptor) {
        return new MethodInsnNode(INVOKESTATIC, HOOK, name, descriptor, false);
    }

    @Override public void visitEnd() {
        if ((access & (ACC_ABSTRACT | ACC_NATIVE)) != 0 || instructions.size() == 0)
            throw new IllegalStateException("opaque scope needs an executable body");
        int token = maxLocals++;
        Type result = Type.getReturnType(desc);
        int value = maxLocals;
        maxLocals += result.getSize();
        LabelNode start = new LabelNode(), end = new LabelNode();
        LabelNode handler = new LabelNode(), returned = new LabelNode();
        boolean returns = false;
        // Redirect all original returns to an epilogue outside the outer catch,
        // preserving primitive/category-two/reference return values exactly.
        for (AbstractInsnNode insn : instructions.toArray()) {
            int opcode = insn.getOpcode();
            if (opcode < IRETURN || opcode > RETURN) continue;
            InsnList exit = new InsnList();
            if (opcode != RETURN) exit.add(new VarInsnNode(result.getOpcode(ISTORE), value));
            exit.add(new JumpInsnNode(GOTO, returned));
            instructions.insertBefore(insn, exit);
            instructions.remove(insn);
            returns = true;
        }
        InsnList entry = new InsnList();
        if (targetLocals != null) {
            entry.add(new LdcInsnNode(targetLocals.length));
            entry.add(new TypeInsnNode(ANEWARRAY, "java/lang/Object"));
            for (int i = 0; i < targetLocals.length; i++) {
                entry.add(new InsnNode(DUP));
                entry.add(new LdcInsnNode(i));
                entry.add(new VarInsnNode(ALOAD, targetLocals[i]));
                entry.add(new InsnNode(AASTORE));
            }
        }
        entry.add(new LdcInsnNode(owner + "." + name + desc + ":" + entryHook));
        entry.add(hook(entryHook, targetLocals == null ? "(Ljava/lang/String;)Ljava/lang/Object;"
            : "([Ljava/lang/Object;Ljava/lang/String;)Ljava/lang/Object;"));
        entry.add(new VarInsnNode(ASTORE, token));
        entry.add(start);
        instructions.insert(entry);
        instructions.add(end);
        instructions.add(handler);
        // Throwable remains below the completion argument; rethrow that SAME
        // object, after its in-flight token has been closed.
        instructions.add(new VarInsnNode(ALOAD, token));
        instructions.add(hook("failed", "(Ljava/lang/Object;)V"));
        instructions.add(new InsnNode(ATHROW));
        if (returns) {
            instructions.add(returned);
            instructions.add(new VarInsnNode(ALOAD, token));
            instructions.add(hook("after", "(Ljava/lang/Object;)V"));
            if (result.getSort() != Type.VOID) instructions.add(new VarInsnNode(result.getOpcode(ILOAD), value));
            instructions.add(new InsnNode(result.getOpcode(IRETURN)));
        }
        // Original application handlers get first refusal. We close only after
        // their final return or uncaught unwind, never before a caught exception.
        tryCatchBlocks.add(new TryCatchBlockNode(start, end, handler, null));
        accept(output);
    }
}
