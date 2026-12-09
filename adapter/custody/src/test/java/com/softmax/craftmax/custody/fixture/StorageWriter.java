package com.softmax.craftmax.custody.fixture;

import java.lang.reflect.Field;
import java.util.*;

/** Loaded ONLY through StoreTransformer by the tests; not a modeled hook caller. */
public class StorageWriter {
    public int integer;
    public long wide;
    public double decimal;
    public Object reference;
    public static int global;
    public StorageWriter() { integer = 4; wide = 9; decimal = 3.5; }
    public void integer(int value) { integer = value; }
    public void wide(long value) { wide = value; }
    public void decimal(double value) { decimal = value; }
    public void reference(Object value) { reference = value; }
    public void global(int value) { global = value; }
    public void array(int[] array, int value) { array[0] = value; }
    public void array(long[] array, long value) { array[0] = value; }
    public void array(float[] array, float value) { array[0] = value; }
    public void array(double[] array, double value) { array[0] = value; }
    public void array(byte[] array, byte value) { array[0] = value; }
    public void array(boolean[] array, boolean value) { array[0] = value; }
    public void array(char[] array, char value) { array[0] = value; }
    public void array(short[] array, short value) { array[0] = value; }
    public void array(Object[] array, Object value) { array[0] = value; }
    public void arraycopy(Object source, Object destination) { System.arraycopy(source, 0, destination, 0, 1); }
    public void fill(int[] array, int value) { Arrays.fill(array, value); }
    public void list(List<Object> list, Object value) { list.set(0, value); }
    public void map(Map<String,Object> map, Object value) { map.put("key", value); }
    public void mapNoOp(Map<String,Object> map) { map.remove("absent"); }
    public void iteratorRemove(Iterator<?> iterator) { iterator.remove(); }
    public void collectionClear(Collection<?> view) { view.clear(); }
    public void ensureCapacity(ArrayList<?> list,int capacity) { list.ensureCapacity(capacity); }
    public void trimToSize(ArrayList<?> list) { list.trimToSize(); }
    public Object[] toArray(Collection<?> source,Object[] destination) { return source.toArray(destination); }
    public Object[] reflectedToArray(Collection<?> source,Object[] destination) throws Exception {
        return (Object[])Collection.class.getMethod("toArray",Object[].class).invoke(source,(Object)destination);
    }
    public java.util.function.Function<Object[],Object[]> toArrayReference(Collection<?> source) { return source::toArray; }
    public Object[] generatedToArray(Collection<?> source,java.util.function.IntFunction<Object[]> generator) { return source.toArray(generator); }
    public Object[] streamToArray(java.util.stream.Stream<?> source,java.util.function.IntFunction<Object[]> generator) { return source.toArray(generator); }
    public Object[] reflectedGeneratedToArray(Collection<?> source,Object[] arguments) throws Exception {
        return (Object[])Collection.class.getMethod("toArray",java.util.function.IntFunction.class).invoke(source,arguments);
    }
    public java.util.function.Function<java.util.function.IntFunction<Object[]>,Object[]> generatedToArrayReference(Collection<?> source) { return source::toArray; }
    public void listIteratorSet(ListIterator<Object> iterator, Object value) { iterator.set(value); }
    public void copy(List<Object> destination, List<Object> source) { Collections.copy(destination, source); }
    public void reflective(Object target, int value) throws Exception {
        Field field = target.getClass().getField("integer"); field.setInt(target, value);
    }
    public void reflectiveStatic(Class<?> owner, int value) throws Exception {
        owner.getField("global").setInt(null, value);
    }
    public int branch(boolean flag, int value) {
        try {
            if (flag) { integer = value; return 1; }
            else { wide = value; return 2; }
        } catch (RuntimeException failure) { decimal = -1; return 3; }
    }
    public void callback(Runnable callback) { callback.run(); }
    public void defaultInteger() { integer = 4; }
    public Runnable referenceCallback() { return this::defaultInteger; }
    public java.util.function.BiFunction<String,Object,Object> mapReference(Map<String,Object> map) { return map::put; }
    public java.util.function.BiConsumer<int[],Integer> fillReference() { return Arrays::fill; }
    public java.util.function.Consumer<Object> listReference(List<Object> list) { return list::add; }
    public java.util.function.BiFunction<String,Object,Object> inheritedReference(NavigableMap<String,Object> map) { return map::put; }
    public void reflectedSort(List<Object> list, Comparator<Object> comparator) throws Exception {
        Collections.class.getMethod("sort", List.class, Comparator.class).invoke(null, list, comparator);
    }
    public void reflectedArraySort(Object[] array, Comparator<Object> comparator) throws Exception {
        Arrays.class.getMethod("sort", Object[].class, Comparator.class).invoke(null, array, comparator);
    }
    public void reflectedMap(Map<String,Object> map) throws Exception { Map.class.getMethod("put", Object.class, Object.class).invoke(map, "key", "same"); }
    public void reflectedFill(int[] array) throws Exception { Arrays.class.getMethod("fill", int[].class, int.class).invoke(null, array, 1); }
    public void reflectedCopy(Object[] array) throws Exception { System.class.getMethod("arraycopy", Object.class, int.class, Object.class, int.class, int.class).invoke(null, new Object[]{"same"}, 0, array, 0, 1); }
    public void handleWrite(java.lang.invoke.MethodHandle handle, Map<String,Object> map) throws Throwable {
        handle.invokeExact(map, "key", (Object)"same");
    }
    public void varHandleWrite(java.lang.invoke.VarHandle handle, Object[] array) { handle.set(array, 0, "same"); }
    public void reflectiveArray(Object array) { java.lang.reflect.Array.set(array, 0, "same"); }
}
