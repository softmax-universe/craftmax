package com.softmax.craftmax.custody;

import java.util.*;
import org.objectweb.asm.*;
import org.objectweb.asm.commons.AdviceAdapter;
import org.objectweb.asm.commons.Method;

/**
 * Value-independent object/array store barriers plus conservative JDK mutation
 * call-site barriers. This is a building block, NOT a Paper coverage certificate.
 * Unknown native/reflection/library mutation paths must prevent runtime grants.
 */
final class StoreTransformer {
    private static final Type HOOK = Type.getType(BoundaryHooks.class);
    private static final Method BEFORE = new Method("before", "(Ljava/lang/Object;Ljava/lang/Object;Ljava/lang/String;)V");
    private static final Set<String> COLLECTION_WRITES = Set.of(
        "add", "addAll", "set", "remove", "removeAll", "removeIf", "retainAll", "clear",
        "put", "putAll", "putIfAbsent", "replace", "replaceAll", "compute", "computeIfAbsent",
        "computeIfPresent", "merge", "sort", "setValue", "poll", "pollFirst", "pollLast",
        "offer", "offerFirst", "offerLast", "push", "pop", "addFirst", "addLast",
        "removeFirst", "removeLast", "removeFirstOccurrence", "removeLastOccurrence");

    byte[] transform(byte[] original) { return transform(original, StoreTransformer.class.getClassLoader()); }

    byte[] transform(byte[] original, ClassLoader loader) {
        ClassReader reader = new ClassReader(original);
        BytecodeHierarchy hierarchy = new BytecodeHierarchy(loader, original);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_FRAMES) {
            @Override protected String getCommonSuperClass(String a, String b) { return hierarchy.common(a, b); }
        };
        reader.accept(new ClassVisitor(Opcodes.ASM9, writer) {
            private String className;
            @Override public void visit(int version, int access, String name, String signature,
                                        String superName, String[] interfaces) {
                className = name;
                // Pre-Java-5 libraries (e.g. Paper's JOML Math) cannot encode
                // ldc Class constants. The static-store barrier introduces one.
                int outputVersion = (version & 0xffff) < Opcodes.V1_5 ? Opcodes.V1_5 : version;
                super.visit(outputVersion, access, name, signature, superName, interfaces);
            }
            @Override public MethodVisitor visitMethod(int access, String name, String descriptor,
                                                        String signature, String[] exceptions) {
                MethodVisitor target = super.visitMethod(access, name, descriptor, signature, exceptions);
                return new AdviceAdapter(Opcodes.ASM9, target, access, name, descriptor) {
                    private boolean initialized = !name.equals("<init>");
                    private int instruction;
                    @Override protected void onMethodEnter() { initialized = true; }
                    private String site(String kind) {
                        return className + "." + name + descriptor + "#" + instruction++ + ":" + kind;
                    }
                    private void hookReceiver(int referenceLocal, String site) {
                        dup();
                        if (referenceLocal < 0) visitInsn(ACONST_NULL);
                        else loadLocal(referenceLocal);
                        push(site);
                        invokeStatic(HOOK, BEFORE);
                    }
                    @Override public void visitFieldInsn(int opcode, String owner, String field, String desc) {
                        if (initialized && (opcode == PUTFIELD || opcode == PUTSTATIC)) {
                            Type type = Type.getType(desc);
                            int local = newLocal(type);
                            storeLocal(local, type);
                            boolean reference = type.getSort() == Type.OBJECT || type.getSort() == Type.ARRAY;
                            if (opcode == PUTFIELD) hookReceiver(reference ? local : -1, site("field:" + owner + "." + field));
                            else {
                                push(Type.getObjectType(owner));
                                if (reference) loadLocal(local, type); else visitInsn(ACONST_NULL);
                                push(site("static:" + owner + "." + field));
                                invokeStatic(HOOK, BEFORE);
                            }
                            loadLocal(local, type);
                        }
                        super.visitFieldInsn(opcode, owner, field, desc);
                    }
                    @Override public void visitInsn(int opcode) {
                        Type valueType = switch (opcode) {
                            case IASTORE, BASTORE, CASTORE, SASTORE -> Type.INT_TYPE;
                            case LASTORE -> Type.LONG_TYPE;
                            case FASTORE -> Type.FLOAT_TYPE;
                            case DASTORE -> Type.DOUBLE_TYPE;
                            case AASTORE -> Type.getType(Object.class);
                            default -> null;
                        };
                        if (initialized && valueType != null) {
                            int value = newLocal(valueType), index = newLocal(Type.INT_TYPE);
                            storeLocal(value, valueType); storeLocal(index, Type.INT_TYPE);
                            hookReceiver(opcode == AASTORE ? value : -1, site("array"));
                            loadLocal(index, Type.INT_TYPE); loadLocal(value, valueType);
                        }
                        super.visitInsn(opcode);
                    }
                    @Override public void visitMethodInsn(int opcode, String owner, String method,
                                                           String desc, boolean isInterface) {
                        // Use super for original instructions. Hook-generated calls
                        // do not match these mutator rules and cannot recurse.
                        int destination = staticDestination(owner, method);
                        boolean collection = opcode != INVOKESTATIC && owner.startsWith("java/util/")
                            && COLLECTION_WRITES.contains(method);
                        boolean reflective = opcode != INVOKESTATIC && owner.equals("java/lang/reflect/Field")
                            && method.startsWith("set") && !method.equals("setAccessible");
                        if (initialized && (destination >= 0 || collection || reflective)) {
                            Type[] args = Type.getArgumentTypes(desc);
                            int[] locals = new int[args.length];
                            for (int i = args.length - 1; i >= 0; i--) {
                                locals[i] = newLocal(args[i]); storeLocal(locals[i], args[i]);
                            }
                            String callSite = site("call:" + owner + "." + method + desc);
                            if (collection) hookReceiver(-1, callSite);
                            else {
                                int argument = reflective ? 0 : destination;
                                loadLocal(locals[argument], args[argument]); visitInsn(ACONST_NULL);
                                push(callSite); invokeStatic(HOOK, BEFORE);
                            }
                            for (int i = 0; i < args.length; i++) loadLocal(locals[i], args[i]);
                        }
                        super.visitMethodInsn(opcode, owner, method, desc, isInterface);
                    }
                };
            }
        }, ClassReader.EXPAND_FRAMES);
        return writer.toByteArray();
    }

    private static int staticDestination(String owner, String method) {
        if (owner.equals("java/lang/System") && method.equals("arraycopy")) return 2;
        if (owner.equals("java/util/Arrays") && Set.of("fill", "sort", "parallelSort", "setAll", "parallelSetAll").contains(method)) return 0;
        if (owner.equals("java/util/Collections") && Set.of("copy", "fill", "sort", "shuffle", "swap", "rotate", "reverse", "replaceAll", "addAll").contains(method)) return 0;
        return -1;
    }
}
