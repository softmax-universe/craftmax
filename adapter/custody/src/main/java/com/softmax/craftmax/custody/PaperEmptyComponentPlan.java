package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Exact empty vanilla attribute/tooltip defaults, not full normal-item support.
 * Original storage is retained. These interpretation objects are FIXED, including
 * the empty ListN's full backing array. Never call a supplied collection method.
 * Read inside the same atomic supplier/publication projection as the item graph.
 * Nonempty attributes/hidden-component sets and unknown implementations refuse.
 * Empty attribute readers cannot reach Entry/Holder/DecimalFormat callbacks;
 * the pinned stateless fastutil set has no membership or comparator storage. */
final class PaperEmptyComponentPlan {
    private final Class<?> attributes, tooltip, listType, emptySet;
    private final Field modifiers, hidden, elements, allowNulls;
    private final int maxNodes;

    PaperEmptyComponentPlan(ClassLoader loader,int maxNodes) throws ReflectiveOperationException {
        if(maxNodes<=0) throw new IllegalArgumentException("positive empty-component bound required");
        this.maxNodes=maxNodes;
        attributes=pin(loader,"net.minecraft.world.item.component.ItemAttributeModifiers","9a0c25c5e8a393456b1a765cdbf5e845bece7d414bee8285528473925b4f713c");
        tooltip=pin(loader,"net.minecraft.world.item.component.TooltipDisplay","3c0be0c9f415d843c2da0b169b871eaf8c6dc68135d81797da29da07e0e1d300");
        modifiers=field(attributes,"modifiers",List.class);
        hidden=field(tooltip,"hiddenComponents",SequencedSet.class);
        field(tooltip,"hideTooltip",boolean.class);
        listType=Class.forName("java.util.ImmutableCollections$ListN",false,null);
        if(Runtime.version().feature()!=21 || listType.getClassLoader()!=null || listType.getModule()!=Object.class.getModule())
            throw new IllegalArgumentException("unsupported empty-list runtime");
        elements=field(listType,"elements",Object[].class); allowNulls=field(listType,"allowNulls",boolean.class);
        emptySet=pin(loader,"it.unimi.dsi.fastutil.objects.ReferenceSortedSets$EmptySet","6bafd55d6f46894c378612d7c4cf80768e600c39251ad1efcf36968aad83395d");
        Class<?> parent=pin(loader,"it.unimi.dsi.fastutil.objects.ReferenceSets$EmptySet","970b3ad4e9d3014006bf0a5e4a2207bb13612cc54d6c4028d8b5c6efed38d31b");
        Class<?> collection=pin(loader,"it.unimi.dsi.fastutil.objects.ReferenceCollections$EmptyCollection","e29cd70b28537242ae9d52961673c6e2f154572e1f25421cb8ce65fc8eff7b8e");
        Class<?> base=pin(loader,"it.unimi.dsi.fastutil.objects.AbstractReferenceCollection","3d8be4f644badb4f636bf003481630f55d76c9b6c18ecb2cb1a5b199aed7d00f");
        if(emptySet.getSuperclass()!=parent || parent.getSuperclass()!=collection || collection.getSuperclass()!=base || base.getSuperclass()!=AbstractCollection.class)
            throw new IllegalArgumentException("unsupported empty-set ancestry");
        for(Class<?> type=emptySet;type!=Object.class;type=type.getSuperclass())
            for(Field f:type.getDeclaredFields()) if(!Modifier.isStatic(f.getModifiers()))
                throw new IllegalArgumentException("stateful empty-set implementation");
    }
    boolean accepts(Object value) { return value!=null && (value.getClass()==attributes || value.getClass()==tooltip); }
    Class<?> attributesType() { return attributes; }
    Class<?> tooltipType() { return tooltip; }
    BindingPlan read(Collection<?> defaults,Set<Resource> consumers) {
        Set<Resource> resources=Set.copyOf(consumers);
        if(resources.isEmpty()) throw new IllegalArgumentException("empty defaults need consumers");
        Set<Object> seen=Collections.newSetFromMap(new IdentityHashMap<>());
        List<BindingPlan.FixedStorage> fixed=new ArrayList<>();
        int count=0;
        for(Object value:defaults) {
            if(++count>maxNodes) throw new IllegalArgumentException("empty-component input bound exceeded");
            for(Object node:nodes(value)) add(node,resources,seen,fixed);
        }
        if(fixed.isEmpty()) throw new IllegalArgumentException("empty-component plan needs defaults");
        return new BindingPlan(List.of(),List.of(),fixed);
    }
    List<Object> nodes(Object value) {
        if(!accepts(value)) throw new IllegalArgumentException("unsupported empty component");
        if(value.getClass()==attributes) {
            Object list=get(modifiers,value); exact(list,listType);
            Object array=get(elements,list); exact(array,Object[].class);
            if(((Object[])array).length!=0 || (Boolean)get(allowNulls,list))
                throw new IllegalArgumentException("nonempty/nullable attribute default");
            return List.of(value,list,array);
        }
        Object set=get(hidden,value); exact(set,emptySet);
        return List.of(value,set);
    }
    private void add(Object node,Set<Resource> resources,Set<Object> seen,List<BindingPlan.FixedStorage> fixed) {
        if(!seen.add(node)) return;
        if(seen.size()>maxNodes) throw new IllegalArgumentException("empty-component storage bound exceeded");
        fixed.add(new BindingPlan.FixedStorage(node,resources));
    }
    private static Class<?> pin(ClassLoader loader,String name,String hash) throws ClassNotFoundException {
        Class<?> type=Class.forName(name,false,loader); NativeInputs.verify(type,hash); return type;
    }
    private static Field field(Class<?> owner,String name,Class<?> type) throws ReflectiveOperationException {
        Field f=owner.getDeclaredField(name);
        if(f.getType()!=type || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported empty-component field: "+f);
        return f;
    }
    private static Object get(Field field,Object owner) {
        try { return field.get(owner); }
        catch(IllegalAccessException e) { throw new IllegalStateException("empty-component storage inaccessible",e); }
    }
    private static void exact(Object value,Class<?> type) {
        if(value==null || value.getClass()!=type) throw new IllegalArgumentException("exact empty-component storage required: "+type.getName());
    }
}
