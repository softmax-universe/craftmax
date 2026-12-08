package com.softmax.craftmax.custody;

import java.util.*;
import org.objectweb.asm.*;
import org.objectweb.asm.tree.*;

/** Preserve barriers on lambda/method-handle writers whose generated caller is
 * hidden from ordinary ClassFileTransformers. The bridge is ordinary caller
 * bytecode and subsequently receives the same store/call barriers as direct code.
 * Unknown handle bootstraps are not treated as a writer-coverage certificate. */
final class IndirectWriters {
    static byte[] bridge(byte[] input) {
        ClassNode node = new ClassNode();
        new ClassReader(input).accept(node, 0);
        List<MethodNode> bridges = new ArrayList<>();
        Map<String, Handle> replacements = new HashMap<>();
        Set<String> names = new HashSet<>();
        for (MethodNode method : node.methods) names.add(method.name + method.desc);
        for (MethodNode method : node.methods) {
            for (AbstractInsnNode insn : method.instructions) {
                if (insn instanceof InvokeDynamicInsnNode call) {
                    for (int i = 0; i < call.bsmArgs.length; i++)
                        if (call.bsmArgs[i] instanceof Handle handle) {
                            Type[] captured = Type.getArgumentTypes(call.desc);
                            Type receiver = handle.getTag() != Opcodes.H_INVOKESTATIC && captured.length > 0
                                ? captured[0] : Type.getObjectType(handle.getOwner());
                            Handle replacement = replace(node, handle, receiver, bridges, replacements, names);
                            if (replacement != handle) {
                                if (!call.bsm.getOwner().equals("java/lang/invoke/LambdaMetafactory"))
                                    throw new IllegalStateException("unsupported bootstrap writer reference: " + call.bsm);
                                if (call.bsm.getName().equals("altMetafactory") && call.bsmArgs.length > 3
                                        && call.bsmArgs[3] instanceof Integer flags && (flags & 1) != 0)
                                    throw new IllegalStateException("serializable bootstrap writer reference needs a qualified deserializer");
                                call.bsmArgs[i] = replacement;
                            }
                        }
                } else if (insn instanceof LdcInsnNode constant && constant.cst instanceof Handle handle) {
                    constant.cst = replace(node, handle, Type.getObjectType(handle.getOwner()), bridges, replacements, names);
                }
            }
        }
        if (bridges.isEmpty()) return input;
        node.methods.addAll(bridges);
        ClassWriter out = new ClassWriter(0); node.accept(out); return out.toByteArray();
    }
    private static Handle replace(ClassNode node, Handle handle, Type receiver, List<MethodNode> bridges,
                                  Map<String, Handle> replacements, Set<String> names) {
        int tag = handle.getTag();
        if (tag != Opcodes.H_INVOKEVIRTUAL && tag != Opcodes.H_INVOKEINTERFACE
                && tag != Opcodes.H_INVOKESTATIC && tag != Opcodes.H_INVOKESPECIAL) return handle;
        String owner = handle.getOwner();
        // Native/application methods already carry entry/store barriers. Only
        // bootstrap targets need a visible callsite with the original operands.
        if (!(owner.startsWith("java/") || owner.startsWith("javax/") || owner.startsWith("jdk/")
                || owner.startsWith("sun/") || owner.startsWith("com/sun/"))) return handle;
        if (!StoreTransformer.bootstrapWriter(owner, handle.getName())) return handle;
        String key = handle.toString() + "@" + receiver.getDescriptor();
        Handle prior = replacements.get(key);
        if (prior != null) return prior;
        Type result = Type.getReturnType(handle.getDesc());
        List<Type> args = new ArrayList<>();
        if (tag != Opcodes.H_INVOKESTATIC) args.add(receiver);
        args.addAll(List.of(Type.getArgumentTypes(handle.getDesc())));
        String descriptor = Type.getMethodDescriptor(result, args.toArray(Type[]::new));
        String name = "$craftmax$custody$indirect$" + bridges.size();
        while (!names.add(name + descriptor)) name += "$";
        int access = Opcodes.ACC_STATIC | Opcodes.ACC_SYNTHETIC
            | ((node.access & Opcodes.ACC_INTERFACE) != 0 ? Opcodes.ACC_PUBLIC : Opcodes.ACC_PRIVATE);
        MethodNode bridge = new MethodNode(Opcodes.ASM9, access, name, descriptor, null, null);
        int slot = 0;
        for (Type arg : args) { bridge.visitVarInsn(arg.getOpcode(Opcodes.ILOAD), slot); slot += arg.getSize(); }
        int opcode = switch (tag) {
            case Opcodes.H_INVOKESTATIC -> Opcodes.INVOKESTATIC;
            case Opcodes.H_INVOKEINTERFACE -> Opcodes.INVOKEINTERFACE;
            case Opcodes.H_INVOKESPECIAL -> Opcodes.INVOKESPECIAL;
            default -> Opcodes.INVOKEVIRTUAL;
        };
        bridge.visitMethodInsn(opcode, owner, handle.getName(), handle.getDesc(), handle.isInterface());
        bridge.visitInsn(result.getOpcode(Opcodes.IRETURN));
        bridge.visitMaxs(Math.max(slot, result.getSize()), slot); bridge.visitEnd();
        bridges.add(bridge);
        Handle replacement = new Handle(Opcodes.H_INVOKESTATIC, node.name, name, descriptor,
            (node.access & Opcodes.ACC_INTERFACE) != 0);
        replacements.put(key, replacement); return replacement;
    }
    private IndirectWriters() {}
}
