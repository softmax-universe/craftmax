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
    private final Map<Class<?>, List<Field>> referenceStorage = new IdentityHashMap<>();
    private final Map<Class<?>, List<Field>> referenceViews = new IdentityHashMap<>();

    /** Opt-in reference maps: old PDC readers need not admit new layouts. */
    PinnedFastutilGraph(ClassLoader loader, int maxChildren, boolean referenceMaps) throws ReflectiveOperationException, IOException, NoSuchAlgorithmException {
        this(loader, maxChildren);
        if (!referenceMaps) return;
        Class<?> function = Class.forName("it.unimi.dsi.fastutil.objects.AbstractReference2ObjectFunction", false, loader);
        verify(function, "d265ed137096da590066d7ee066b7e34d667ca89b9381c3d93b0fc74e1df21a9");
        for (var entry : Map.of(
                "Reference2ObjectOpenHashMap", "9a931ae7dfd4078b4b78106099758bda48629f2368a8df081cd861510ebc1dbe",
                "Reference2ObjectArrayMap", "46e95dead37884ede10c423823b9226c00072847e34977594251063279fbf1c4").entrySet()) {
            Class<?> type = Class.forName("it.unimi.dsi.fastutil.objects." + entry.getKey(), false, loader);
            verify(type, entry.getValue());
            if (!function.isAssignableFrom(type)) throw new IllegalArgumentException("unsupported reference map ancestry");
            referenceStorage.put(type, List.of(field(type, "key", Object[].class), field(type, "value", Object[].class),
                field(function, "defRetValue", Object.class)));
            List<Field> views = new ArrayList<>();
            for (String name : List.of("entries", "keys", "values")) {
                Field view = type.getDeclaredField(name);
                if (Modifier.isStatic(view.getModifiers()) || !view.trySetAccessible())
                    throw new IllegalArgumentException("unsupported reference view layout");
                views.add(view);
            }
            referenceViews.put(type, List.copyOf(views));
        }
    }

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
    boolean accepts(Object value) { return value.getClass() == mapType || value.getClass() == Object[].class || referenceStorage.containsKey(value.getClass()); }
    @Override public List<Object> children(Object value) {
        if (value.getClass() == Object[].class) {
            Object[] array = (Object[]) value;
            if (array.length > maxChildren) throw new IllegalStateException("native backing array child bound exceeded");
            return Arrays.asList(array);
        }
        List<Field> selected = value.getClass() == mapType ? storage : referenceStorage.get(value.getClass());
        if (selected == null) throw new IllegalArgumentException("unsupported native fastutil node: " + value.getClass().getName());
        List<Object> result = new ArrayList<>();
        try {
            // Cached views have additional mutable state not supported by this
            // opt-in slice. Fail rather than silently pruning their identities.
            for (Field field : referenceViews.getOrDefault(value.getClass(), List.of()))
                if (field.get(value) != null) throw new IllegalArgumentException("unsupported cached reference map view");
            for (Field field : selected) result.add(field.get(value));
        }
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
        NativeInputs.verify(type, expected);
    }
}
