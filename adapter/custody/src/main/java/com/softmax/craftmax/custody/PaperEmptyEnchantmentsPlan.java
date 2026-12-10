package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import java.util.function.Function;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Original empty enchantments only. No supplied method/callback is executed.
 * Fix the component, complete empty AVL storage, original path array, cached
 * entry view and narrowly shaped captures. Comparator behavior is NOT qualified:
 * no comparison/extractor is reachable through an empty map's supported scalar
 * readers. Hidden-class shapes are storage checks, not bytecode authentication.
 * Nonempty enchantments, tooltip rendering and production admission stay closed.
 * Read atomically with the consuming item graph, never strip vanilla defaults. */
final class PaperEmptyEnchantmentsPlan {
    private static final String F="it.unimi.dsi.fastutil.objects.";
    private final Class<?> component,map,entries;
    private final Field enchantments,count,defaultValue,path,entryView,stored,actual,entryOwner,entryComparator;
    private final List<Field> nullFields;
    private final int maxNodes;

    PaperEmptyEnchantmentsPlan(ClassLoader loader,int maxNodes) throws ReflectiveOperationException {
        if(maxNodes<=0 || Runtime.version().feature()!=21) throw new IllegalArgumentException("bounded Java 21 closure required");
        this.maxNodes=maxNodes;
        component=pin(loader,"net.minecraft.world.item.enchantment.ItemEnchantments","a9aa12998ab777c0613bbd1e1bd861b996959f4a0e1d156aa05d25f2f713d341");
        map=pin(loader,F+"Object2IntAVLTreeMap","c46a3089e7a29a76c77509bf9fd46049a05a6da2cb1b300e8a3e9596bf0ba714");
        Class<?> sorted=pin(loader,F+"AbstractObject2IntSortedMap","aae68d28f21cbb3f07de81eb46a46a7c4bce5824149ac7749b4323e263cb76a3");
        Class<?> base=pin(loader,F+"AbstractObject2IntMap","57f9769c146a972548cde37ccd70733791a57a845149d05eb32eece573487576");
        Class<?> function=pin(loader,F+"AbstractObject2IntFunction","bc2071284b12b5b442440c2894545e59592008032e59ca0219838f68ea7295fd");
        entries=pin(loader,F+"Object2IntAVLTreeMap$1","17f42fab03324523c2bf2ac5497e2feb2243235d737fc99116f8c9ec4118a87f");
        Class<?> sortedSet=pin(loader,F+"AbstractObjectSortedSet","a968a20124181654ded0fe9adb72b7522b65fe357e2376e5421aec759f1f3ac8");
        Class<?> set=pin(loader,F+"AbstractObjectSet","8643fa98c81adfcbfed02f44a70ad774f8967f44c3655314abc598b958d7791c");
        Class<?> collection=pin(loader,F+"AbstractObjectCollection","97433b357ef041a16bc94abbbbd10d6a0933fdc6af58fde91be0e99985f81ac3");
        if(component.getSuperclass()!=Object.class || map.getSuperclass()!=sorted || sorted.getSuperclass()!=base
            || base.getSuperclass()!=function || function.getSuperclass()!=Object.class
            || entries.getSuperclass()!=sortedSet || sortedSet.getSuperclass()!=set || set.getSuperclass()!=collection
            || collection.getSuperclass()!=AbstractCollection.class) throw new IllegalArgumentException("unsupported enchantment ancestry");
        enchantments=field(component,"enchantments",map);
        count=field(map,"count",int.class); defaultValue=field(function,"defRetValue",int.class);
        path=field(map,"dirPath",boolean[].class); field(map,"modified",boolean.class);
        entryView=field(map,"entries",Class.forName(F+"ObjectSortedSet",false,loader));
        stored=field(map,"storedComparator",Comparator.class); actual=field(map,"actualComparator",Comparator.class);
        entryOwner=field(entries,"this$0",map); entryComparator=field(entries,"comparator",Comparator.class);
        Class<?> entry=Class.forName(F+"Object2IntAVLTreeMap$Entry",false,loader);
        nullFields=List.of(field(map,"tree",entry),field(map,"firstEntry",entry),field(map,"lastEntry",entry),
            field(map,"keys",Class.forName(F+"ObjectSortedSet",false,loader)),
            field(map,"values",Class.forName("it.unimi.dsi.fastutil.ints.IntCollection",false,loader)));
        inventory(component,Set.of("enchantments"));
        inventory(map,Set.of("tree","count","firstEntry","lastEntry","entries","keys","values","modified","storedComparator","actualComparator","dirPath"));
        inventory(function,Set.of("defRetValue")); inventory(sorted,Set.of()); inventory(base,Set.of());
        inventory(entries,Set.of("this$0","comparator"));
        for(Class<?> type:List.of(sortedSet,set,collection,AbstractCollection.class)) inventory(type,Set.of());
    }
    Class<?> componentType() { return component; }
    boolean accepts(Object value) { return value!=null && value.getClass()==component; }
    BindingPlan read(Collection<?> values,Set<Resource> consumers) {
        Set<Resource> resources=Set.copyOf(consumers);
        if(resources.isEmpty()) throw new IllegalArgumentException("enchantments need consumers");
        Set<Object> seen=Collections.newSetFromMap(new IdentityHashMap<>());
        List<BindingPlan.FixedStorage> fixed=new ArrayList<>(); int inputs=0;
        for(Object value:values) {
            if(++inputs>maxNodes) throw new IllegalArgumentException("enchantment input bound exceeded");
            for(Object node:nodes(value)) if(seen.add(node)) {
                if(seen.size()>maxNodes) throw new IllegalArgumentException("enchantment closure bound exceeded");
                fixed.add(new BindingPlan.FixedStorage(node,resources));
            }
        }
        if(fixed.isEmpty()) throw new IllegalArgumentException("empty enchantment inputs");
        return new BindingPlan(List.of(),List.of(),fixed);
    }
    List<Object> nodes(Object value) {
        exact(value,component);
        Object backing=get(enchantments,value); exact(backing,map);
        if((Integer)get(count,backing)!=0 || (Integer)get(defaultValue,backing)!=0)
            throw new IllegalArgumentException("nonempty/nonzero-default enchantments");
        for(Field f:nullFields) if(get(f,backing)!=null) throw new IllegalArgumentException("retained enchantment tree/view");
        Object directions=get(path,backing); exact(directions,boolean[].class);
        if(((boolean[])directions).length!=48) throw new IllegalArgumentException("unsupported AVL path capacity");
        List<Object> nodes=new ArrayList<>(List.of(value,backing,directions));
        Object comparator=get(stored,backing);
        if(comparator==null || comparator!=get(actual,backing)) throw new IllegalArgumentException("unsupported AVL comparators");
        Field capture=hiddenCapture(comparator,Comparator.class,Function.class);
        Object extractor=get(capture,comparator);
        hiddenCapture(extractor,component,null);
        nodes.add(comparator); nodes.add(extractor);
        Object view=get(entryView,backing);
        if(view!=null) {
            exact(view,entries);
            if(get(entryOwner,view)!=backing) throw new IllegalArgumentException("foreign cached entry owner");
            Object cmp=get(entryComparator,view);
            Field owner=hiddenCapture(cmp,entries.getNestHost(),entries);
            if(get(owner,cmp)!=view) throw new IllegalArgumentException("foreign entry comparator capture");
            nodes.add(view); nodes.add(cmp);
        }
        if(nodes.size()>maxNodes) throw new IllegalArgumentException("enchantment closure bound exceeded");
        return nodes;
    }
    private static Field hiddenCapture(Object value,Class<?> host,Class<?> captureType) {
        if(value==null) throw new IllegalArgumentException("missing comparator capture");
        Class<?> type=value.getClass();
        if(!type.isHidden() || !type.isSynthetic() || type.getNestHost()!=host || type.getClassLoader()!=host.getClassLoader()
            || type.getModule()!=host.getModule() || type.getSuperclass()!=Object.class)
            throw new IllegalArgumentException("unsupported hidden comparator storage");
        List<Field> fields=Arrays.stream(type.getDeclaredFields()).filter(f->!Modifier.isStatic(f.getModifiers())).toList();
        if(captureType==null) {
            if(!fields.isEmpty()) throw new IllegalArgumentException("stateful enchantment extractor");
            return null;
        }
        if(fields.size()!=1 || fields.getFirst().getType()!=captureType || !fields.getFirst().trySetAccessible())
            throw new IllegalArgumentException("unsupported comparator capture layout");
        return fields.getFirst();
    }
    private static void inventory(Class<?> type,Set<String> names) {
        Set<String> actual=new HashSet<>();
        for(Field f:type.getDeclaredFields()) if(!Modifier.isStatic(f.getModifiers())) actual.add(f.getName());
        if(!actual.equals(names)) throw new IllegalArgumentException("unsupported enchantment field inventory: "+type.getName());
    }
    private static Class<?> pin(ClassLoader loader,String name,String hash) throws ClassNotFoundException {
        Class<?> type=Class.forName(name,false,loader); NativeInputs.verify(type,hash); return type;
    }
    private static Field field(Class<?> owner,String name,Class<?> type) throws ReflectiveOperationException {
        Field f=owner.getDeclaredField(name);
        if(f.getType()!=type || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible()) throw new IllegalArgumentException("unsupported enchantment field: "+f);
        return f;
    }
    private static Object get(Field f,Object owner) {
        try { return f.get(owner); } catch(IllegalAccessException e) { throw new IllegalStateException(e); }
    }
    private static void exact(Object value,Class<?> type) {
        if(value==null || value.getClass()!=type) throw new IllegalArgumentException("exact enchantment storage required: "+type.getName());
    }
}
