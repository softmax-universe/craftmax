package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.security.*;
import java.util.*;

/** Bounded address projection for exact CraftBlock wrappers, not world graph
 * qualification. A fresh wrapper for the same native world/cell has the same
 * monitor identity. No server/plugin equals, hashCode or virtual getter runs. */
final class BlockAddressIndex {
    record Address(Object world, int x, int y, int z) {
        @Override public boolean equals(Object other) {
            return other instanceof Address a && world == a.world && x == a.x && y == a.y && z == a.z;
        }
        @Override public int hashCode() {
            int result = System.identityHashCode(world);
            result = 31 * result + x; result = 31 * result + y;
            return 31 * result + z;
        }
    }
    record Projection(Address address, Object position) {}
    private final Class<?> blockType, positionType;
    private final Field world, position, x, y, z;
    private final Map<Address, Object> identities = new HashMap<>();
    private final Map<Address, Set<CustodyLedger.Resource>> resources = new HashMap<>();
    private final int maximum;

    /** Staged copy: failed admission cannot reserve cells or add resources. */
    BlockAddressIndex(BlockAddressIndex source) {
        blockType = source.blockType; positionType = source.positionType; maximum = source.maximum;
        world = source.world; position = source.position; x = source.x; y = source.y; z = source.z;
        identities.putAll(source.identities); resources.putAll(source.resources);
    }

    BlockAddressIndex(Class<?> blockType, int maximum) throws ReflectiveOperationException, IOException, NoSuchAlgorithmException {
        this(blockType, Class.forName("net.minecraft.core.BlockPos", false, blockType.getClassLoader()),
            Class.forName("net.minecraft.core.Vec3i", false, blockType.getClassLoader()), maximum,
            "1bf7bfb84cfb5c14f7dfdd94d8539ae9e689f863b95effba3186cb3d64d438ef",
            "84d8aef096fe7e4e04d10db4040b57d7325b309c9f7312d310b02b0d4a061c36",
            "471fcf4f8b0668ddf96baf807449270870330e8e8f70bff32e101f4fafebcbc7");
        if (!blockType.getName().equals("org.bukkit.craftbukkit.block.CraftBlock"))
            throw new IllegalArgumentException("unsupported block implementation");
    }

    BlockAddressIndex(Class<?> blockType, Class<?> positionType, Class<?> vectorType, int maximum,
                      String blockHash, String positionHash, String vectorHash)
            throws ReflectiveOperationException, IOException, NoSuchAlgorithmException {
        if (maximum <= 0) throw new IllegalArgumentException("positive address bound required");
        verify(blockType, Objects.requireNonNull(blockHash));
        verify(positionType, Objects.requireNonNull(positionHash));
        verify(vectorType, Objects.requireNonNull(vectorHash));
        if (positionType.getSuperclass() != vectorType) throw new IllegalArgumentException("unsupported position hierarchy");
        this.blockType = blockType; this.positionType = positionType; this.maximum = maximum;
        world = field(blockType, "world", null, true);
        position = field(blockType, "position", positionType, true);
        x = field(vectorType, "x", int.class, false);
        y = field(vectorType, "y", int.class, false);
        z = field(vectorType, "z", int.class, false);
        if (world.getType().isPrimitive()) throw new IllegalArgumentException("world must be a reference");
    }
    private static Field field(Class<?> owner, String name, Class<?> type, boolean immutable) throws ReflectiveOperationException {
        Field field = owner.getDeclaredField(name);
        int modifiers = field.getModifiers();
        if ((type != null && field.getType() != type) || Modifier.isStatic(modifiers)
            || (immutable && !Modifier.isFinal(modifiers)) || !field.trySetAccessible())
            throw new IllegalArgumentException("unsupported block address layout: " + field);
        return field;
    }
    private static void verify(Class<?> type, String expected) throws IOException, NoSuchAlgorithmException {
        NativeInputs.verify(type, expected);
    }
    boolean accepts(Object block) { return block != null && block.getClass() == blockType; }
    Projection project(Object block) {
        if (!accepts(block)) throw new IllegalArgumentException("unsupported block wrapper");
        try {
            Object nativeWorld = Objects.requireNonNull(world.get(block), "missing native world");
            Object pos = position.get(block);
            if (pos == null || pos.getClass() != positionType) throw new IllegalArgumentException("unsupported native position");
            return new Projection(new Address(nativeWorld, x.getInt(pos), y.getInt(pos), z.getInt(pos)), pos);
        } catch (IllegalAccessException e) { throw new IllegalStateException("block address inaccessible", e); }
    }
    Object find(Projection projection) { return identities.get(projection.address()); }
    Set<CustodyLedger.Resource> resources(Projection projection) {
        return resources.getOrDefault(projection.address(), Set.of());
    }
    List<BindingPlan.Edge> stage(Object block, Set<CustodyLedger.Resource> exact) {
        Projection projection = project(block);
        register(projection);
        Set<CustodyLedger.Resource> merged = new HashSet<>(resources(projection));
        merged.addAll(exact); resources.put(projection.address(), Set.copyOf(merged));
        List<BindingPlan.Edge> edges = new ArrayList<>();
        for (Field f : List.of(world, position)) edges.add(new BindingPlan.Edge(block, f, exact, null));
        for (Field f : List.of(x, y, z)) edges.add(new BindingPlan.Edge(projection.position(), f, exact, null));
        return List.copyOf(edges);
    }
    Object register(Projection projection) {
        Object existing = find(projection);
        if (existing != null) return existing;
        if (identities.size() >= maximum) throw new IllegalStateException("block address capacity exhausted");
        Object identity = new Object();
        identities.put(projection.address(), identity);
        return identity;
    }
}
