package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.security.*;
import java.util.*;

/** Bounded pinned-layout PDC/NBT reader, not a writer-coverage certificate.
 * Deliberately excludes arbitrary collection implementations and plugin types.
 * No graph node's virtual getters, equals, hashCode or iterator are invoked,
 * except the exact bootstrap HashMap/ArrayList implementations below. */
final class PaperPdcGraph implements NativeGraph.Reader {
    private static final Map<String, String> HASHES = Map.ofEntries(
        Map.entry("ByteArrayTag", "68b70036262ac4361ed0dbaa42ee762ead7ea4b77045cb3c75560cc5b9bf337f"),
        Map.entry("IntArrayTag", "f2a305aa20f828d7e6bae552b0b8e42544ff02a7671f12255b3b7f74325e5175"),
        Map.entry("LongArrayTag", "f85aab3cb6cc816c9263c1171b9a144d09b39ace6a7ef5577fd01e59c13ac21c"),
        Map.entry("CompoundTag", "0d927367317cc307f06e441e8129716d44727fc0b0f6363c0846008a2ebc527c"),
        Map.entry("ListTag", "98d4063a31069635688bdf7ac347ad713df954df5cb5705a7e57619aed62de8a"),
        Map.entry("ByteTag", "3aae9c5eeefe1c947205424a37ba382cf22158d71a51369d96323413a2ca5b8a"),
        Map.entry("ShortTag", "b472af5859fbd862eaf7baeff25573abf6aedfd44d4c0ba8caa646205175979f"),
        Map.entry("IntTag", "014e5761cac558c4b2e3932db2c1ac28beff92f2085a4320bfef3b570b88ccd4"),
        Map.entry("LongTag", "0b9687548a5890e373012c6acd5eaf3dc63616443a5c43ce1ad35949173c231c"),
        Map.entry("FloatTag", "509ddc07e18423371a0c12dfadf96eacc5772084f4c69b442a491cea4ab5020e"),
        Map.entry("DoubleTag", "94c5aa5dcb45b123fc0af7573cd35183035dc4c614c0f026242c67296d110314"),
        Map.entry("StringTag", "475dc8e3d3d1df0cbc2f98b105955d7cc3d9fd52f60da056a30341b40386ab4d"),
        Map.entry("EndTag", "24d981d6f26c64172839391fdd0aaa01ff967c9e6a093d5fce098c368759728a"));
    private final Map<Class<?>, List<Field>> fields = new IdentityHashMap<>();
    private final int maxChildren;

    PaperPdcGraph(Class<?> pdcType, int maxChildren) throws ReflectiveOperationException, IOException, NoSuchAlgorithmException {
        if (maxChildren <= 0) throw new IllegalArgumentException("positive child bound required");
        this.maxChildren = maxChildren;
        if (!pdcType.getName().equals("org.bukkit.craftbukkit.persistence.CraftPersistentDataContainer"))
            throw new IllegalArgumentException("unsupported PDC implementation");
        verify(pdcType, "1c91b36e795e59cc7607af2bb3e46595f7f2311573385aba7b38c1398ce91987");
        fields.put(pdcType, List.of(field(pdcType, "customDataTags", Map.class)));
        ClassLoader loader = pdcType.getClassLoader();
        for (var entry : HASHES.entrySet()) {
            Class<?> type = Class.forName("net.minecraft.nbt." + entry.getKey(), true, loader);
            verify(type, entry.getValue());
            List<Field> storage = switch (entry.getKey()) {
                case "ByteArrayTag" -> List.of(field(type, "data", byte[].class));
                case "IntArrayTag" -> List.of(field(type, "data", int[].class));
                case "LongArrayTag" -> List.of(field(type, "data", long[].class));
                case "CompoundTag" -> List.of(field(type, "tags", Map.class));
                case "ListTag" -> List.of(field(type, "list", List.class));
                default -> List.of(); // pinned scalar tag: no mutable reference descendants
            };
            fields.put(type, storage);
        }
    }
    private static Field field(Class<?> owner, String name, Class<?> expected) throws ReflectiveOperationException {
        Field field = owner.getDeclaredField(name);
        if (field.getType() != expected || Modifier.isStatic(field.getModifiers()) || !field.trySetAccessible())
            throw new IllegalArgumentException("unsupported storage layout: " + field);
        return field;
    }
    private static void verify(Class<?> type, String expected) throws IOException, NoSuchAlgorithmException {
        try (InputStream in = type.getResourceAsStream("/" + type.getName().replace('.', '/') + ".class")) {
            if (in == null || !HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(in.readAllBytes())).equals(expected))
                throw new IllegalArgumentException("unsupported pinned PDC bytes: " + type.getName());
        }
    }
    @Override public List<Object> children(Object value) {
        Class<?> type = value.getClass();
        if (type == byte[].class || type == int[].class || type == long[].class || type == String.class)
            return List.of();
        if (type == HashMap.class) {
            Map<?, ?> map = (Map<?, ?>)value;
            if (map.size() > maxChildren / 2) throw new IllegalStateException("native map child bound exceeded");
            List<Object> result = new ArrayList<>();
            // Exact class is bootstrap HashMap, not a subclass with foreign callbacks.
            for (var entry : map.entrySet()) { result.add(entry.getKey()); result.add(entry.getValue()); }
            return result;
        }
        if (type == ArrayList.class) {
            List<?> list = (List<?>)value;
            if (list.size() > maxChildren) throw new IllegalStateException("native list child bound exceeded");
            return new ArrayList<>(list);
        }
        List<Field> storage = fields.get(type);
        if (storage == null) throw new IllegalArgumentException("unsupported PDC graph node: " + type.getName());
        List<Object> result = new ArrayList<>();
        try { for (Field field : storage) result.add(field.get(value)); }
        catch (IllegalAccessException e) { throw new IllegalStateException("native graph field inaccessible", e); }
        return result;
    }
}
