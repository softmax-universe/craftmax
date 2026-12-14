package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;

/** Original pinned NonNullList and Java21 list storage/aliases, NOT a complete
 * container, item or native writer qualification. Compose with the SAME item
 * reader for admission and publication; never replace the original list/items.
 * No collection, iterator or plugin accessor is invoked by this projection. */
final class PaperContainerGraph implements NativeGraph.Reader {
    private final Class<?> nonNull, stack, arraysList, arraysIterator;
    private final Field list, defaultValue, array, iteratorArray;
    private final Field arrayListData, arrayListSize;
    private final Map<Class<?>,Field> owners=new IdentityHashMap<>();
    private final int maxChildren;

    PaperContainerGraph(ClassLoader loader,int maxChildren) throws ReflectiveOperationException {
        if(maxChildren<=0) throw new IllegalArgumentException("positive container child bound required");
        this.maxChildren=maxChildren;
        nonNull=Class.forName("net.minecraft.core.NonNullList",false,loader);
        NativeInputs.verify(nonNull,"9dce351ed05f362e98e9dede08612f6cf41cfc985668ce4d7ffa300af96efba3");
        stack=Class.forName("net.minecraft.world.item.ItemStack",false,loader);
        if(nonNull.getSuperclass()!=AbstractList.class)
            throw new IllegalArgumentException("unsupported NonNullList ancestry");
        list=field(nonNull,"list",List.class);defaultValue=field(nonNull,"defaultValue",Object.class);
        arraysList=bootstrap("Arrays$ArrayList"); array=field(arraysList,"a",Object[].class);
        arraysIterator=bootstrap("Arrays$ArrayItr"); iteratorArray=field(arraysIterator,"a",Object[].class);
        arrayListData=field(ArrayList.class,"elementData",Object[].class);
        arrayListSize=field(ArrayList.class,"size",int.class);
        link("AbstractList$Itr","AbstractList$Itr","this$0",AbstractList.class);
        link("AbstractList$ListItr","AbstractList$ListItr","this$0",AbstractList.class);
        link("AbstractList$SubList","AbstractList$SubList","root",AbstractList.class);
        link("AbstractList$RandomAccessSubList","AbstractList$SubList","root",AbstractList.class);
        link("AbstractList$SubList$1","AbstractList$SubList$1","this$0",bootstrap("AbstractList$SubList"));
        link("ArrayList$Itr","ArrayList$Itr","this$0",ArrayList.class);
        link("ArrayList$ListItr","ArrayList$Itr","this$0",ArrayList.class);
        link("ArrayList$SubList","ArrayList$SubList","root",ArrayList.class);
        link("ArrayList$SubList$1","ArrayList$SubList$1","this$0",bootstrap("ArrayList$SubList"));
        for(String prefix:List.of("Synchronized","Checked","Unmodifiable")) {
            for(String suffix:List.of("Collection","List","RandomAccessList"))
                link("Collections$"+prefix+suffix,"Collections$"+prefix+"Collection","c",Collection.class);
        }
        link("Collections$CheckedCollection$1","Collections$CheckedCollection$1","val$it",Iterator.class);
        link("Collections$CheckedList$1","Collections$CheckedList$1","val$i",ListIterator.class);
        link("Collections$UnmodifiableCollection$1","Collections$UnmodifiableCollection$1","i",Iterator.class);
        link("Collections$UnmodifiableList$1","Collections$UnmodifiableList$1","i",ListIterator.class);
        link("ReverseOrderListView","ReverseOrderListView","base",List.class);
        link("ReverseOrderListView$Rand","ReverseOrderListView","base",List.class);
        for(String suffix:List.of("DescendingIterator","DescendingListIterator"))
            link("ReverseOrderListView$"+suffix,"ReverseOrderListView$"+suffix,"this$0",bootstrap("ReverseOrderListView"));
    }
    boolean accepts(Object value) {
        Class<?> type=value.getClass();
        return type==nonNull || type==arraysList || type==arraysIterator || owners.containsKey(type)
            || type.isArray() && type.getComponentType()==stack;
    }
    @Override public Object owner(Object value) {
        Object current=value;
        Set<Object> seen=Collections.newSetFromMap(new IdentityHashMap<>());
        for(int depth=0;depth<64;depth++) {
            Field edge=current.getClass()==arraysIterator?iteratorArray:
                current.getClass()==arraysList?array:owners.get(current.getClass());
            if(edge==null) return current==value?null:current;
            if(!seen.add(current)) throw new IllegalArgumentException("cyclic native list alias");
            current=get(edge,current);
            if(current==null) throw new IllegalArgumentException("null native list alias");
        }
        throw new IllegalArgumentException("native list alias bound exceeded");
    }
    @Override public List<Object> children(Object value) {
        Class<?> type=value.getClass();
        if(type==nonNull) {
            Object delegate=get(list,value), fallback=get(defaultValue,value);
            if(fallback!=null && fallback.getClass()!=stack)
                throw new IllegalArgumentException("unsupported NonNullList default");
            if(delegate==null || delegate.getClass()!=arraysList && delegate.getClass()!=ArrayList.class)
                throw new IllegalArgumentException("unsupported NonNullList delegate");
            Object[] elements=(Object[])get(delegate.getClass()==arraysList?array:arrayListData,delegate);
            checkArray(elements);
            int size=delegate.getClass()==arraysList?elements.length:(Integer)get(arrayListSize,delegate);
            if(size<0 || size>elements.length) throw new IllegalArgumentException("invalid native list size");
            for(int i=0;i<elements.length;i++) {
                Object element=elements[i];
                if(element==null?i<size:element.getClass()!=stack)
                    throw new IllegalArgumentException("unsupported native inventory element");
            }
            // Include the ORIGINAL default as well as every spare backing slot.
            // clear() writes this value; it is not an assumed immutable leaf.
            return Arrays.asList(delegate,fallback);
        }
        if(type==arraysList) {
            Object[] elements=(Object[])get(array,value);checkArray(elements);
            return Collections.singletonList(elements);
        }
        if(type.isArray() && type.getComponentType()==stack) {
            Object[] elements=(Object[])value;checkArray(elements);return Arrays.asList(elements);
        }
        Object root=owner(value);
        if(root!=null) return List.of(root);
        throw new IllegalArgumentException("unsupported native list node");
    }
    @Override public void validatePublication(Object value) {
        if(value.getClass()==nonNull) children(value);
    }
    private void checkArray(Object[] elements) {
        if(elements==null || elements.length>maxChildren || elements.getClass()!=Object[].class
                && elements.getClass().getComponentType()!=stack)
            throw new IllegalArgumentException("unsupported native list backing capacity/type");
    }
    private void link(String exact,String declaring,String name,Class<?> expected) throws ReflectiveOperationException {
        Class<?> type=bootstrap(exact),parent=bootstrap(declaring);
        if(!parent.isAssignableFrom(type)) throw new IllegalArgumentException("unsupported native list alias ancestry");
        owners.put(type,field(parent,name,expected));
    }
    private static Class<?> bootstrap(String name) throws ClassNotFoundException {
        Class<?> type=Class.forName("java.util."+name,false,null);
        if(type.getClassLoader()!=null) throw new IllegalArgumentException("bootstrap list type required");
        return type;
    }
    private static Field field(Class<?> type,String name,Class<?> expected) throws ReflectiveOperationException {
        Field f=type.getDeclaredField(name);
        if(f.getType()!=expected || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported native list layout: "+f);
        return f;
    }
    private static Object get(Field field,Object value) {
        try { return field.get(value); }
        catch(IllegalAccessException e) { throw new IllegalStateException("native list storage inaccessible",e); }
    }
}
