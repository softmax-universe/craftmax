package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;

/** Java21 bootstrap-owned map-view/decorator links. Identity projection only:
 * never invokes a getter or walks map values. Not a general JDK writer census. */
final class JdkMapOwners {
    private final Map<Class<?>,Field> links=new IdentityHashMap<>();
    JdkMapOwners() throws ReflectiveOperationException {
        for (String suffix:List.of("EntrySet","KeySet","Values"))
            link("HashMap$"+suffix,"HashMap$"+suffix,"this$0",HashMap.class);
        for (String suffix:List.of("EntryIterator","KeyIterator","ValueIterator"))
            link("HashMap$"+suffix,"HashMap$HashIterator","this$0",HashMap.class);
        for (String suffix:List.of("LinkedEntrySet","LinkedKeySet","LinkedValues"))
            link("LinkedHashMap$"+suffix,"LinkedHashMap$"+suffix,"this$0",LinkedHashMap.class);
        for (String suffix:List.of("LinkedEntryIterator","LinkedKeyIterator","LinkedValueIterator"))
            link("LinkedHashMap$"+suffix,"LinkedHashMap$LinkedHashIterator","this$0",LinkedHashMap.class);
        link("LinkedHashMap$ReversedLinkedHashMapView","LinkedHashMap$ReversedLinkedHashMapView","base",LinkedHashMap.class);
        for (String prefix:List.of("Synchronized","Checked")) {
            link("Collections$"+prefix+"Map","Collections$"+prefix+"Map","m",Map.class);
            for (String suffix:List.of("Collection","Set","List","RandomAccessList","SortedSet","NavigableSet"))
                link("Collections$"+prefix+suffix,"Collections$"+prefix+"Collection","c",Collection.class);
        }
        link("Collections$CheckedCollection$1","Collections$CheckedCollection$1","val$it",Iterator.class);
        link("Collections$CheckedMap$CheckedEntrySet","Collections$CheckedMap$CheckedEntrySet","s",Set.class);
        link("Collections$CheckedMap$CheckedEntrySet$1","Collections$CheckedMap$CheckedEntrySet$1","val$i",Iterator.class);
        link("Collections$CheckedMap$CheckedEntrySet$CheckedEntry","Collections$CheckedMap$CheckedEntrySet$CheckedEntry","e",Map.Entry.class);
        link("Collections$SetFromMap","Collections$SetFromMap","m",Map.class);
        link("Collections$SequencedSetFromMap","Collections$SetFromMap","m",Map.class);
        // These aliases can predate admission. CHM entries are detached wrappers,
        // not table Nodes: setValue writes through their original map backlink.
        for (String suffix:List.of("KeySetView","ValuesView","EntrySetView"))
            link("concurrent.ConcurrentHashMap$"+suffix,"concurrent.ConcurrentHashMap$CollectionView","map",java.util.concurrent.ConcurrentHashMap.class);
        for (String suffix:List.of("KeyIterator","ValueIterator","EntryIterator"))
            link("concurrent.ConcurrentHashMap$"+suffix,"concurrent.ConcurrentHashMap$BaseIterator","map",java.util.concurrent.ConcurrentHashMap.class);
        link("concurrent.ConcurrentHashMap$MapEntry","concurrent.ConcurrentHashMap$MapEntry","map",java.util.concurrent.ConcurrentHashMap.class);
    }
    private void link(String name,String declaring,String field,Class<?> type) throws ReflectiveOperationException {
        Class<?> exact=Class.forName("java.util."+name,false,null), owner=Class.forName("java.util."+declaring,false,null);
        Field f=owner.getDeclaredField(field);
        if (exact.getClassLoader()!=null || owner.getClassLoader()!=null || !owner.isAssignableFrom(exact)
                || f.getType()!=type || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported bootstrap map alias layout: "+f);
        links.put(exact,f);
    }
    Object owner(Object value) {
        Object current=value;
        Set<Object> seen=Collections.newSetFromMap(new IdentityHashMap<>());
        for (int depth=0;depth<64;depth++) {
            Field f=links.get(current.getClass());
            if (f==null) return current==value?null:current;
            if (!seen.add(current)) throw new IllegalArgumentException("cyclic bootstrap map alias");
            try { current=f.get(current); }
            catch (IllegalAccessException e) { throw new IllegalStateException("bootstrap map alias inaccessible",e); }
            if (current==null) throw new IllegalArgumentException("null bootstrap map alias");
        }
        throw new IllegalArgumentException("bootstrap map alias bound exceeded");
    }
}
