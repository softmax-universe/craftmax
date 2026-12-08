package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.security.*;
import java.util.*;

/** Exact Paper fastutil layout reader. Reads storage directly, never map/view
 * callbacks. This is graph discovery, NOT certification of all writer paths. */
final class PinnedFastutilGraph implements NativeGraph.Reader {
    private final Class<?> mapType;
    private final List<Field> storage;
    private final int maxChildren;

    PinnedFastutilGraph(ClassLoader loader, int maxChildren) throws ReflectiveOperationException, IOException, NoSuchAlgorithmException {
        if (maxChildren <= 0) throw new IllegalArgumentException("positive child bound required");
        this.maxChildren = maxChildren;
        mapType = Class.forName("it.unimi.dsi.fastutil.objects.Object2ObjectOpenHashMap", false, loader);
        verify(mapType, "5d1ac73503f79f76da25fe397ba2d4dfe5033271ecaa9db6ea468922eed06e93");
        // Both arrays themselves are identities: following only occupied entries
        // misses a retained array alias, spare slot publication and old rehash arrays.
        Class<?> function = Class.forName("it.unimi.dsi.fastutil.objects.AbstractObject2ObjectFunction", false, loader);
        verify(function, "5ad32b708c6c89ac422e9092da8699fb12ab56783b77ffba456664604cf97f5a");
        if (!function.isAssignableFrom(mapType)) throw new IllegalArgumentException("unsupported fastutil ancestry");
        storage = List.of(field(mapType, "key", Object[].class), field(mapType, "value", Object[].class),
            field(function, "defRetValue", Object.class));
    }
    boolean accepts(Object value) { return value.getClass() == mapType || value.getClass() == Object[].class; }
    @Override public List<Object> children(Object value) {
        if (value.getClass() == Object[].class) {
            Object[] array = (Object[]) value;
            if (array.length > maxChildren) throw new IllegalStateException("native backing array child bound exceeded");
            return Arrays.asList(array);
        }
        if (value.getClass() != mapType) throw new IllegalArgumentException("unsupported native fastutil node: " + value.getClass().getName());
        List<Object> result = new ArrayList<>();
        try { for (Field field : storage) result.add(field.get(value)); }
        catch (IllegalAccessException e) { throw new IllegalStateException("native fastutil field inaccessible", e); }
        return result;
    }
    private static Field field(Class<?> owner, String name, Class<?> expected) throws ReflectiveOperationException {
        Field field = owner.getDeclaredField(name);
        if (field.getType() != expected || Modifier.isStatic(field.getModifiers()) || !field.trySetAccessible())
            throw new IllegalArgumentException("unsupported native fastutil layout: " + field);
        return field;
    }
    private static void verify(Class<?> type, String expected) throws IOException, NoSuchAlgorithmException {
        try (InputStream in = type.getResourceAsStream("/" + type.getName().replace('.', '/') + ".class")) {
            if (in == null || !HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(in.readAllBytes())).equals(expected))
                throw new IllegalArgumentException("unsupported pinned fastutil bytes: " + type.getName());
        }
    }
}
