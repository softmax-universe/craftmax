package com.softmax.craftmax.custody;

import java.lang.instrument.Instrumentation;
import java.lang.reflect.*;
import java.util.*;

/** Exact bootstrap collection storage only. No collection/view/entry callbacks.
 * Opening the module permits this reader, not an instrumentation coverage claim. */
final class JdkStorageGraph implements NativeGraph.Reader {
    private final Map<Class<?>, List<Field>> fields = new IdentityHashMap<>();
    private final Map<Class<?>, Field> owners = new IdentityHashMap<>();
    private final Set<Class<?>> arrays;
    private final int maxChildren;

    static void open(Instrumentation instrumentation) {
        instrumentation.redefineModule(HashMap.class.getModule(), Set.of(), Map.of(),
            Map.of("java.util", Set.of(JdkStorageGraph.class.getModule()),
                   "java.util.concurrent", Set.of(JdkStorageGraph.class.getModule()),
                   "java.lang", Set.of(JdkStorageGraph.class.getModule())), Set.of(), Map.of());
    }
    JdkStorageGraph(int maxChildren) throws ReflectiveOperationException {
        if (maxChildren <= 0) throw new IllegalArgumentException("positive child bound required");
        this.maxChildren = maxChildren;
        Class<?> node = Class.forName("java.util.HashMap$Node", false, null);
        Class<?> treeNode = Class.forName("java.util.HashMap$TreeNode", false, null);
        if (node.getClassLoader() != null || treeNode.getClassLoader() != null)
            throw new IllegalArgumentException("non-bootstrap collection storage");
        arrays = Set.of(Object[].class, node.arrayType());
        fields.put(HashMap.class, List.of(field(HashMap.class, "table", node.arrayType())));
        fields.put(ArrayList.class, List.of(field(ArrayList.class, "elementData", Object[].class)));
        List<Field> links = List.of(field(node, "key", Object.class), field(node, "value", Object.class), field(node, "next", node));
        fields.put(node, links);
        List<Field> treeLinks = new ArrayList<>(links);
        for (String name : List.of("parent", "left", "right", "prev")) treeLinks.add(field(treeNode, name, treeNode));
        fields.put(treeNode, List.copyOf(treeLinks));
        for (String suffix : List.of("EntrySet", "KeySet", "Values")) {
            Class<?> view = Class.forName("java.util.HashMap$" + suffix, false, null);
            Field owner = field(view, "this$0", HashMap.class);
            owners.put(view, owner); fields.put(view, List.of(owner));
        }
        Class<?> iterator = Class.forName("java.util.HashMap$HashIterator", false, null);
        Field mapOwner = field(iterator, "this$0", HashMap.class);
        for (String suffix : List.of("EntryIterator", "KeyIterator", "ValueIterator")) {
            Class<?> view = Class.forName("java.util.HashMap$" + suffix, false, null);
            owners.put(view, mapOwner);
            fields.put(view, List.of(mapOwner, field(iterator, "next", node), field(iterator, "current", node)));
        }
        Class<?> itr = Class.forName("java.util.ArrayList$Itr", false, null);
        Field listOwner = field(itr, "this$0", ArrayList.class);
        owners.put(itr, listOwner); fields.put(itr, List.of(listOwner));
        Class<?> listItr = Class.forName("java.util.ArrayList$ListItr", false, null);
        owners.put(listItr, listOwner); fields.put(listItr, List.of(listOwner));
        Class<?> subList = Class.forName("java.util.ArrayList$SubList", false, null);
        Field root = field(subList, "root", ArrayList.class);
        owners.put(subList, root); fields.put(subList, List.of(root, field(subList, "parent", subList)));
    }
    @Override public Object owner(Object value) {
        Field field = owners.get(value.getClass());
        if (field == null) return null;
        try { return field.get(value); }
        catch (IllegalAccessException e) { throw new IllegalStateException("native JDK owner inaccessible", e); }
    }
    boolean accepts(Object value) { return fields.containsKey(value.getClass()) || arrays.contains(value.getClass()); }
    @Override public List<Object> children(Object value) {
        if (arrays.contains(value.getClass())) {
            Object[] array = (Object[]) value;
            if (array.length > maxChildren) throw new IllegalStateException("native JDK backing array child bound exceeded");
            return Arrays.asList(array);
        }
        List<Field> storage = fields.get(value.getClass());
        if (storage == null) throw new IllegalArgumentException("unsupported JDK storage: " + value.getClass().getName());
        List<Object> result = new ArrayList<>();
        try { for (Field field : storage) result.add(field.get(value)); }
        catch (IllegalAccessException e) { throw new IllegalStateException("native JDK field inaccessible", e); }
        return result;
    }
    private static Field field(Class<?> owner, String name, Class<?> expected) throws ReflectiveOperationException {
        Field field = owner.getDeclaredField(name);
        if (field.getType() != expected || Modifier.isStatic(field.getModifiers()) || !field.trySetAccessible())
            throw new IllegalArgumentException("unsupported JDK storage layout (startup module opening required): " + field);
        return field;
    }
}
