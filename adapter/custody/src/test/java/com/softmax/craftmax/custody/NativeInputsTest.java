package com.softmax.craftmax.custody;

import java.io.*;
import java.security.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.objectweb.asm.*;
import static org.junit.jupiter.api.Assertions.*;

class NativeInputsTest {
    private static byte[] bytes(Class<?> type) throws IOException {
        try (InputStream in = type.getResourceAsStream("/"+type.getName().replace('.','/')+".class")) { return in.readAllBytes(); }
    }
    private static String hash(byte[] bytes) throws NoSuchAlgorithmException {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    }
    @Test void inheritedParentResourceCannotAuthenticateShadowDefinition() throws Exception {
        byte[] original = bytes(BlockAddressIndexTest.Block.class);
        ClassWriter output = new ClassWriter(0);
        new ClassReader(original).accept(new ClassVisitor(Opcodes.ASM9,output) {
            @Override public void visit(int version,int access,String name,String signature,String parent,String[] interfaces) {
                super.visit(version,access | Opcodes.ACC_SYNTHETIC,name,signature,parent,interfaces);
            }
        },0);
        byte[] changed = output.toByteArray(); assertNotEquals(hash(original),hash(changed));
        Class<?> shadow = new ClassLoader(getClass().getClassLoader()) {
            Class<?> define() { return defineClass(null,changed,0,changed.length); }
        }.define();
        // Reproduce the exact misleading resource check from the review.
        assertEquals(hash(original),hash(bytes(shadow)));
        assertThrows(IllegalArgumentException.class,() -> NativeInputs.verify(shadow,hash(original)));
        NativeInputs.record(shadow.getClassLoader(),shadow.getName().replace('.','/'),changed);
        assertThrows(IllegalArgumentException.class,() -> NativeInputs.verify(shadow,hash(original)));
        NativeInputs.verify(shadow,hash(changed));
        byte[] position = bytes(BlockAddressIndexTest.Position.class), vector = bytes(BlockAddressIndexTest.Vector.class);
        NativeInputs.record(BlockAddressIndexTest.Position.class.getClassLoader(),Type.getInternalName(BlockAddressIndexTest.Position.class),position);
        NativeInputs.record(BlockAddressIndexTest.Vector.class.getClassLoader(),Type.getInternalName(BlockAddressIndexTest.Vector.class),vector);
        assertThrows(IllegalArgumentException.class,() -> new BlockAddressIndex(shadow,BlockAddressIndexTest.Position.class,
            BlockAddressIndexTest.Vector.class,4,hash(original),hash(position),hash(vector)));
    }
    @Test void sameLoaderNameCannotChangeRecordedInput() throws Exception {
        ClassLoader loader = new ClassLoader() {};
        byte[] original = bytes(NativeInputsTest.class);
        String name = Type.getInternalName(NativeInputsTest.class);
        NativeInputs.record(loader,name,original);
        NativeInputs.record(loader,name,original.clone());
        assertThrows(IllegalStateException.class,() -> NativeInputs.record(loader,name,new byte[]{1,2,4}));
    }
}
