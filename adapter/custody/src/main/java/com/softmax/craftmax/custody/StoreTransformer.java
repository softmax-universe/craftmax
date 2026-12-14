package com.softmax.craftmax.custody;

import java.util.*;
import org.objectweb.asm.*;
import org.objectweb.asm.commons.AdviceAdapter;
import org.objectweb.asm.commons.AnalyzerAdapter;
import org.objectweb.asm.commons.Method;
import org.objectweb.asm.tree.MethodNode;

/**
 * Value-independent object/array store barriers plus conservative JDK mutation
 * call-site barriers. This is a building block, NOT a Paper coverage certificate.
 * Unknown native/reflection/library mutation paths must prevent runtime grants.
 */
final class StoreTransformer {
    private static final Type HOOK = Type.getType(BoundaryHooks.class);
    private static final Type OBJECT = Type.getType(Object.class);
    private static final Method BEFORE = new Method("before", "(Ljava/lang/Object;Ljava/lang/Object;Ljava/lang/String;)Ljava/lang/Object;");
    private static final Method FIELD = new Method("beforeField", "(Ljava/lang/Object;Ljava/lang/Class;Ljava/lang/String;Ljava/lang/String;Ljava/lang/Object;Ljava/lang/String;)Ljava/lang/Object;");
    private static final Method AFTER = new Method("after", "(Ljava/lang/Object;)V");
    private static final Method FAILED = new Method("failed", "(Ljava/lang/Object;)V");
    private static final Method STATIC = new Method("beforeStatic", "(Ljava/lang/Class;Ljava/lang/String;Ljava/lang/String;Ljava/lang/Object;Ljava/lang/String;)Ljava/lang/Object;");
    private static final Method REFLECTIVE = new Method("beforeReflective", "(Ljava/lang/reflect/Field;Ljava/lang/Object;Ljava/lang/Object;Ljava/lang/String;)Ljava/lang/Object;");
    private static final Set<String> COLLECTION_WRITES = Set.of(
        "add", "addAll", "set", "remove", "removeAll", "removeIf", "retainAll", "clear",
        "put", "putAll", "putIfAbsent", "replace", "replaceAll", "compute", "computeIfAbsent",
        "computeIfPresent", "merge", "sort", "setValue", "poll", "pollFirst", "pollLast",
        "offer", "offerFirst", "offerLast", "push", "pop", "addFirst", "addLast",
        "removeFirst", "removeLast", "removeFirstOccurrence", "removeLastOccurrence",
        "putFirst", "putLast", "pollFirstEntry", "pollLastEntry", "ensureCapacity", "trimToSize");

    byte[] transform(byte[] original) { return transform(original, StoreTransformer.class.getClassLoader()); }

    byte[] transform(byte[] original, ClassLoader loader) {
        original = IndirectWriters.bridge(original);
        try { return transform(original, loader, false, Set.of()); }
        catch (MethodTooLargeException tooLarge) {
            // Array outlining preserves precise resource barriers when possible.
            // If that still exceeds 64KiB, fence the ENTIRE failing method:
            // revoke every lease at entry and forbid admission until unwind.
            Set<String> opaque = new HashSet<>();
            while (true) {
                try { return transform(original, loader, true, opaque); }
                catch (MethodTooLargeException failure) {
                    String key = failure.getMethodName() + failure.getDescriptor();
                    if (failure.getMethodName().equals("<init>") || !opaque.add(key)) throw failure;
                }
            }
        }
    }

    private byte[] transform(byte[] original, ClassLoader loader, boolean outlineArrays, Set<String> opaque) {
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
                int outputVersion = (version & 0xffff) < Opcodes.V1_5 ? Opcodes.V1_5 : version;
                super.visit(outputVersion, access, name, signature, superName, interfaces);
            }
            @Override public MethodVisitor visitMethod(int access, String name, String descriptor,
                                                        String signature, String[] exceptions) {
                MethodVisitor output = super.visitMethod(access, name, descriptor, signature, exceptions);
                if (opaque.contains(name + descriptor))
                    return new OpaqueMethod(output, className, access, name, descriptor, signature, exceptions);
                Set<Label> completions = Collections.newSetFromMap(new IdentityHashMap<>());
                // Completion handlers must precede the application's handlers.
                // Otherwise an existing catch can swallow a failing native store
                // and leave the in-flight admission barrier permanently raised.
                MethodNode target = new MethodNode(Opcodes.ASM9, access, name, descriptor, signature, exceptions) {
                    @Override public void visitEnd() {
                        Set<Object> completionNodes = Collections.newSetFromMap(new IdentityHashMap<>());
                        for (Label label : completions) completionNodes.add(label.info);
                        tryCatchBlocks.sort(Comparator.comparingInt(block ->
                            completionNodes.contains(block.handler) ? 0 : 1));
                        accept(output);
                    }
                };
                AnalyzerAdapter[] analysis = new AnalyzerAdapter[1];
                AdviceAdapter adapter = new AdviceAdapter(Opcodes.ASM9, target, access, name, descriptor) {
                    private int instruction;
                    private final Map<String, Integer> scratch = new HashMap<>();
                    private int local(String purpose, Type type) {
                        return scratch.computeIfAbsent(purpose + type.getDescriptor(), ignored -> newLocal(type));
                    }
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
                    /** Hook result is on the stack; operands remain below it. */
                    private void guarded(Runnable originalInstruction) {
                        int token = local("token", OBJECT); storeLocal(token);
                        Label start = new Label(), end = new Label(), handler = new Label(), done = new Label();
                        completions.add(handler);
                        super.visitTryCatchBlock(start, end, handler, null);
                        super.visitLabel(start);
                        originalInstruction.run();
                        super.visitLabel(end);
                        loadLocal(token); invokeStatic(HOOK, AFTER);
                        goTo(done);
                        super.visitLabel(handler);
                        // Preserve the identical throwable for the original catch.
                        loadLocal(token); invokeStatic(HOOK, FAILED);
                        super.visitInsn(ATHROW);
                        super.visitLabel(done);
                    }
                    private boolean uninitializedReceiver(Type fieldType) {
                        List<Object> stack = analysis[0].stack;
                        return stack != null && stack.get(stack.size() - fieldType.getSize() - 1) == Opcodes.UNINITIALIZED_THIS;
                    }
                    @Override public void visitFieldInsn(int opcode, String owner, String field, String desc) {
                        Type type = Type.getType(desc);
                        if ((opcode == PUTFIELD && !uninitializedReceiver(type)) || opcode == PUTSTATIC) {
                            int local = local("value", type);
                            storeLocal(local, type);
                            boolean reference = type.getSort() == Type.OBJECT || type.getSort() == Type.ARRAY;
                            if (opcode == PUTFIELD) {
                                dup(); push(Type.getObjectType(owner)); push(field); push(desc);
                                if (reference) loadLocal(local, type); else visitInsn(ACONST_NULL);
                                push(site("field:" + owner + "." + field)); invokeStatic(HOOK, FIELD);
                            }
                            else {
                                push(Type.getObjectType(owner)); push(field); push(desc);
                                if (reference) loadLocal(local, type); else visitInsn(ACONST_NULL);
                                push(site("static:" + owner + "." + field));
                                invokeStatic(HOOK, STATIC);
                            }
                            // Keep only the operation token above the original operands.
                            int token = local("token", OBJECT); storeLocal(token);
                            loadLocal(local, type); loadLocal(token);
                            guarded(() -> super.visitFieldInsn(opcode, owner, field, desc));
                        } else super.visitFieldInsn(opcode, owner, field, desc);
                    }
                    @Override public void visitInsn(int opcode) {
                        Type valueType = switch (opcode) {
                            case IASTORE, BASTORE, CASTORE, SASTORE -> Type.INT_TYPE;
                            case LASTORE -> Type.LONG_TYPE;
                            case FASTORE -> Type.FLOAT_TYPE;
                            case DASTORE -> Type.DOUBLE_TYPE;
                            case AASTORE -> OBJECT;
                            default -> null;
                        };
                        if (valueType != null) {
                            if (outlineArrays) {
                                push(site("array"));
                                String arrayType = switch (opcode) {
                                    case IASTORE -> "[I"; case LASTORE -> "[J";
                                    case FASTORE -> "[F"; case DASTORE -> "[D";
                                    case CASTORE -> "[C"; case SASTORE -> "[S";
                                    case AASTORE -> "[Ljava/lang/Object;";
                                    default -> "Ljava/lang/Object;"; // byte[] or boolean[]
                                };
                                invokeStatic(HOOK, new Method("array" + opcode,
                                    "(" + arrayType + "I" + valueType.getDescriptor() + "Ljava/lang/String;)V"));
                                return;
                            }
                            int value = local("value", valueType), index = local("index", Type.INT_TYPE);
                            storeLocal(value, valueType); storeLocal(index, Type.INT_TYPE);
                            hookReceiver(opcode == AASTORE ? value : -1, site("array"));
                            int token = local("token", OBJECT); storeLocal(token);
                            loadLocal(index, Type.INT_TYPE); loadLocal(value, valueType); loadLocal(token);
                            guarded(() -> super.visitInsn(opcode));
                        } else super.visitInsn(opcode);
                    }
                    @Override public void visitMethodInsn(int opcode, String owner, String method,
                                                           String desc, boolean isInterface) {
                        if (opcode == INVOKEVIRTUAL && owner.equals("java/lang/invoke/MethodHandle")
                                && handleAdaptation(method, desc)) {
                            super.visitMethodInsn(INVOKESTATIC, HOOK.getInternalName(), "handle" + method,
                                "(Ljava/lang/invoke/MethodHandle;" + desc.substring(1), false);
                            return;
                        }
                        if (opcode == INVOKEVIRTUAL && hiddenDefinition(owner, method)) {
                            // Hidden definitions never reach ClassFileTransformer.
                            // Keep the actual caller's Lookup (including its full
                            // privilege/package) but transform a private byte copy
                            // in the bootstrap helper before the JVM can define it.
                            super.visitMethodInsn(INVOKESTATIC, HOOK.getInternalName(), method,
                                "(Ljava/lang/invoke/MethodHandles$Lookup;" + desc.substring(1), false);
                            return;
                        }
                        int destination = staticDestination(owner, method);
                        if(opcode!=INVOKESTATIC && owner.startsWith("java/util/") && method.equals("toArray")
                                && desc.equals("([Ljava/lang/Object;)[Ljava/lang/Object;")) destination=0;
                        boolean collection = opcode != INVOKESTATIC && owner.startsWith("java/util/")
                            && COLLECTION_WRITES.contains(method);
                        boolean reflective = opcode != INVOKESTATIC && owner.equals("java/lang/reflect/Field")
                            && method.startsWith("set") && !method.equals("setAccessible");
                        boolean invocation = owner.equals("java/lang/reflect/Method") && method.equals("invoke");
                        boolean varHandle = owner.equals("java/lang/invoke/VarHandle") && opaqueInvocation(owner, method);
                        boolean generatedArray = opcode!=INVOKESTATIC
                            && owner.startsWith("java/util/") && method.equals("toArray")
                            && desc.equals("(Ljava/util/function/IntFunction;)[Ljava/lang/Object;");
                        boolean opaque = opaqueInvocation(owner, method);
                        if (destination >= 0 || collection || reflective || opaque || invocation || generatedArray) {
                            Type[] args = Type.getArgumentTypes(desc);
                            int[] locals = new int[args.length];
                            for (int i = args.length - 1; i >= 0; i--) {
                                locals[i] = local("arg" + i, args[i]); storeLocal(locals[i], args[i]);
                            }
                            String callSite = site("call:" + owner + "." + method + desc);
                            if (generatedArray) {
                                loadLocal(locals[0], args[0]); push(callSite);
                                invokeStatic(HOOK, new Method("generatedArrays", "(Ljava/util/function/IntFunction;Ljava/lang/String;)Ljava/util/function/IntFunction;"));
                                dup(); storeLocal(locals[0], args[0]);
                            } else if (varHandle) {
                                dup();
                                if (args.length == 0) visitInsn(ACONST_NULL);
                                else { loadLocal(locals[0], args[0]); box(args[0]); }
                                if (args.length > 0 && (args[args.length - 1].getSort() == Type.OBJECT
                                        || args[args.length - 1].getSort() == Type.ARRAY))
                                    loadLocal(locals[args.length - 1], args[args.length - 1]);
                                else visitInsn(ACONST_NULL);
                                push(callSite);
                                invokeStatic(HOOK, new Method("beforeVarHandle", "(Ljava/lang/invoke/VarHandle;Ljava/lang/Object;Ljava/lang/Object;Ljava/lang/String;)Ljava/lang/Object;"));
                            } else if (invocation) {
                                dup(); loadLocal(locals[1], args[1]); push(callSite);
                                invokeStatic(HOOK, new Method("invocationArguments", "(Ljava/lang/reflect/Method;[Ljava/lang/Object;Ljava/lang/String;)[Ljava/lang/Object;"));
                                storeLocal(locals[1], args[1]);
                                dup(); loadLocal(locals[0], args[0]); loadLocal(locals[1], args[1]);
                                push(callSite);
                                invokeStatic(HOOK, new Method("beforeInvocation", "(Ljava/lang/reflect/Method;Ljava/lang/Object;[Ljava/lang/Object;Ljava/lang/String;)Ljava/lang/Object;"));
                            } else if (owner.equals("java/lang/invoke/MethodHandle") && method.startsWith("invoke")) {
                                dup(); push(callSite);
                                invokeStatic(HOOK, new Method("beforeHandle", "(Ljava/lang/invoke/MethodHandle;Ljava/lang/String;)Ljava/lang/Object;"));
                            } else if (opaque) {
                                push(callSite);
                                invokeStatic(HOOK, new Method("opaque", "(Ljava/lang/String;)Ljava/lang/Object;"));
                            } else if (collection) hookReceiver(-1, callSite);
                            else if (reflective) {
                                dup(); loadLocal(locals[0], args[0]);
                                if (args[1].getSort() == Type.OBJECT) loadLocal(locals[1], args[1]);
                                else visitInsn(ACONST_NULL);
                                push(callSite); invokeStatic(HOOK, REFLECTIVE);
                            } else {
                                loadLocal(locals[destination], args[destination]); visitInsn(ACONST_NULL);
                                push(callSite); invokeStatic(HOOK, BEFORE);
                            }
                            int token = local("token", OBJECT); storeLocal(token);
                            for (int i = 0; i < args.length; i++) loadLocal(locals[i], args[i]);
                            loadLocal(token);
                            guarded(() -> super.visitMethodInsn(opcode, owner, method, desc, isInterface));
                        } else super.visitMethodInsn(opcode, owner, method, desc, isInterface);
                    }
                };
                analysis[0] = new AnalyzerAdapter(className, access, name, descriptor, adapter);
                return analysis[0];
            }
        }, ClassReader.EXPAND_FRAMES);
        return writer.toByteArray();
    }

    private static boolean handleAdaptation(String name, String descriptor) {
        return switch (name + descriptor) {
            case "asType(Ljava/lang/invoke/MethodType;)Ljava/lang/invoke/MethodHandle;",
                 "bindTo(Ljava/lang/Object;)Ljava/lang/invoke/MethodHandle;",
                 "asFixedArity()Ljava/lang/invoke/MethodHandle;",
                 "asVarargsCollector(Ljava/lang/Class;)Ljava/lang/invoke/MethodHandle;",
                 "asSpreader(Ljava/lang/Class;I)Ljava/lang/invoke/MethodHandle;",
                 "asCollector(Ljava/lang/Class;I)Ljava/lang/invoke/MethodHandle;" -> true;
            default -> false;
        };
    }
    private static boolean hiddenDefinition(String owner, String method) {
        return owner.equals("java/lang/invoke/MethodHandles$Lookup")
            && (method.equals("defineHiddenClass") || method.equals("defineHiddenClassWithClassData"));
    }

    static boolean bootstrapWriter(String owner, String method) {
        // The existing indirect bridge must also cover retained Lookup method
        // references and LDC handles: fencing only the factory's execution is
        // insufficient when its hidden writer is used after a later admission.
        return hiddenDefinition(owner, method) || staticDestination(owner, method) >= 0 || opaqueInvocation(owner, method)
            || (owner.equals("java/lang/reflect/Method") && method.equals("invoke"))
            || (owner.startsWith("java/util/") && COLLECTION_WRITES.contains(method))
            || (owner.startsWith("java/util/") && method.equals("toArray"))
            || (owner.equals("java/lang/reflect/Field") && method.startsWith("set") && !method.equals("setAccessible"));
    }

    private static boolean opaqueInvocation(String owner, String method) {
        if (owner.equals("java/lang/invoke/MethodHandle"))
            return method.startsWith("invoke");
        if (owner.equals("java/lang/invoke/VarHandle"))
            return !(method.equals("get") || method.startsWith("getAcquire") || method.startsWith("getOpaque")
                || method.startsWith("getVolatile") || method.equals("coordinateTypes") || method.equals("varType")
                || method.equals("isAccessModeSupported") || method.equals("accessModeType"));
        if (owner.equals("sun/misc/Unsafe") || owner.equals("jdk/internal/misc/Unsafe")) return true;
        return false;
    }

    private static int staticDestination(String owner, String method) {
        if (owner.equals("java/lang/reflect/Array") && method.startsWith("set")) return 0;
        if (owner.equals("java/lang/System") && method.equals("arraycopy")) return 2;
        if (owner.equals("java/util/Arrays") && Set.of("fill", "sort", "parallelSort", "setAll", "parallelSetAll").contains(method)) return 0;
        if (owner.equals("java/util/Collections") && Set.of("copy", "fill", "sort", "shuffle", "swap", "rotate", "reverse", "replaceAll", "addAll").contains(method)) return 0;
        return -1;
    }
}
