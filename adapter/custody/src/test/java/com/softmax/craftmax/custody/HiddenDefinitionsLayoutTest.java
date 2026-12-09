package com.softmax.craftmax.custody;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.objectweb.asm.*;
import org.objectweb.asm.tree.*;

class HiddenDefinitionsLayoutTest {
    private static byte[] input() throws Exception {
        try (var stream = Object.class.getResourceAsStream("/java/lang/invoke/MethodHandles$Lookup$ClassDefiner.class")) {
            return stream.readAllBytes();
        }
    }
    private static ClassNode parse(byte[] bytes) {
        ClassNode node = new ClassNode(); new ClassReader(bytes).accept(node, 0); return node;
    }
    private static byte[] encode(ClassNode node) {
        ClassWriter writer = new ClassWriter(0); node.accept(writer); return writer.toByteArray();
    }
    private static MethodNode method(ClassNode node) {
        return node.methods.stream().filter(m -> m.name.equals("defineClass")
            && m.desc.equals("(ZLjava/lang/Object;)Ljava/lang/Class;")).findFirst().orElseThrow();
    }
    @Test void instrumentsExactlyOneNativeByteOperandNotDiagnosticReadsAndDoesNotChangeInput() throws Exception {
        byte[] raw = input(), copy = raw.clone();
        ClassNode node = parse(HiddenDefinitions.transform(raw));
        assertArrayEquals(copy, raw);
        int hooks = 0, reads = 0;
        for (var m : node.methods) for (var insn : m.instructions) {
            if (insn instanceof MethodInsnNode call && call.owner.equals("com/softmax/craftmax/custody/BoundaryHooks")
                    && call.name.equals("hiddenDefinitionBytes")) {
                hooks++;
                assertEquals("defineClass", m.name);
                assertEquals("(ZLjava/lang/Object;)Ljava/lang/Class;", m.desc);
                assertEquals("([BLjava/lang/invoke/MethodHandles$Lookup;I)[B", call.desc);
            }
            if (insn instanceof FieldInsnNode field && field.owner.equals(HiddenDefinitions.DEFINER)
                    && field.name.equals("bytes") && field.getOpcode() == Opcodes.GETFIELD) reads++;
        }
        assertEquals(1, hooks); assertTrue(reads > 1, "diagnostic reads must not become definitions");
    }
    @Test void refusesMissingDuplicateWrongSignatureAndChangedOperandBoundaries() throws Exception {
        for (String mutation : List.of("missing", "duplicate", "signature", "operand", "owner")) {
            ClassNode node = parse(input()); MethodNode target = method(node);
            if (mutation.equals("owner")) node.name = "application/Impostor";
            else if (mutation.equals("missing")) node.methods.remove(target);
            else if (mutation.equals("duplicate")) {
                MethodNode duplicate = new MethodNode(target.access, target.name, target.desc, null, null);
                target.accept(duplicate); node.methods.add(duplicate);
            } else for (var insn : target.instructions) {
                if (insn instanceof MethodInsnNode call && call.owner.equals("jdk/internal/access/JavaLangAccess") && call.name.equals("defineClass")) {
                    if (mutation.equals("signature")) call.desc = "()Ljava/lang/Class;";
                    else {
                        var previous = call.getPrevious();
                        while (previous.getOpcode() < 0) previous = previous.getPrevious();
                        ((VarInsnNode)previous).var = 1;
                    }
                }
            }
            assertThrows(IllegalArgumentException.class, () -> HiddenDefinitions.transform(encode(node)), mutation);
        }
    }
    @Test void onlyHiddenApplicationDefinitionsAreTransformed() {
        byte[] sentinel = {1,2,3};
        assertSame(sentinel, BoundaryHooks.hiddenDefinitionBytes(sentinel, java.lang.invoke.MethodHandles.publicLookup(), 2));
        assertSame(sentinel, BoundaryHooks.hiddenDefinitionBytes(sentinel, java.lang.invoke.MethodHandles.lookup(), 0));
        assertThrows(RuntimeException.class, () -> BoundaryHooks.hiddenDefinitionBytes(sentinel, java.lang.invoke.MethodHandles.lookup(), 2));
    }
}
