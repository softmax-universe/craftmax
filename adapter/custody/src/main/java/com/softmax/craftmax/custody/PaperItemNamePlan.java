package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Original cold, no-argument vanilla translatable name only. All storage is
 * FIXED, including spare capacity and empty caches. Translation/rendering may
 * populate caches and therefore LOSE custody; this is not rendering or writer
 * qualification. Never clear a cache or replace a prototype to fit this profile.
 * No component, style, collection or hidden-lambda callback is executed. */
final class PaperItemNamePlan {
    private final Class<?> component, translatable, style, sequence, immutable;
    private final Field contents, siblings, componentStyle, visual, componentLanguage;
    private final Field key, fallback, args, contentLanguage, parts;
    private final Field listSize, listArray, modCount, immutableArray, emptySequence, emptyStyle, defaultFont;
    private final List<Field> styleFields;
    private final PaperLanguagePlan language;
    private final PaperResourceLocationPlan locations;
    private final JdkStringPlan strings;
    private final int maxNodes;

    PaperItemNamePlan(ClassLoader loader,int maxNodes,int maxBytes) throws ReflectiveOperationException {
        if(maxNodes<=0 || Runtime.version().feature()!=21) throw new IllegalArgumentException("bounded Java21 name closure required");
        this.maxNodes=maxNodes;
        component=pin(loader,"net.minecraft.network.chat.MutableComponent","8c831cffe0a13532ed9ea3572ca8749a869438bb2696a52bab3b566acdc80237");
        translatable=pin(loader,"net.minecraft.network.chat.contents.TranslatableContents","6ca332e2c9de85ea6d836a3347e2100b924f4fbc9ee20ae4c211ff87d5a11692");
        style=pin(loader,"net.minecraft.network.chat.Style","431393ee0a0a3494e9115bc46d574291cac57b7647935f568956bbbff39497fb");
        sequence=pin(loader,"net.minecraft.util.FormattedCharSequence","e374d3332eb0cddb22450d3ff99b4bfbbfe5a1ee2bc74fe91d6b3f845d0b87b2");
        immutable=pin(loader,"com.google.common.collect.RegularImmutableList","58e0c033ddea98b55a4ad53fac151f7d2ba118c1709dd0ccffd2f14484ddcccf");
        Class<?> immutableList=pin(loader,"com.google.common.collect.ImmutableList","5212f9275cc8f8900a1aa4545410f91006f4f8dd13a5194ed9a21d59f16fdf7e");
        Class<?> immutableCollection=pin(loader,"com.google.common.collect.ImmutableCollection","e8f06d86cd6ee880490993daa8db3463becd5b8fbd00900911a82e9c02c94d72");
        if(component.getSuperclass()!=Object.class || translatable.getSuperclass()!=Object.class || style.getSuperclass()!=Object.class
            || immutable.getSuperclass()!=immutableList || immutableList.getSuperclass()!=immutableCollection
            || immutableCollection.getSuperclass()!=AbstractCollection.class) throw new IllegalArgumentException("unsupported name ancestry");
        Class<?> lang=Class.forName("net.minecraft.locale.Language",false,loader);
        contents=field(component,"contents",Class.forName("net.minecraft.network.chat.ComponentContents",false,loader));
        siblings=field(component,"siblings",List.class); componentStyle=field(component,"style",style);
        visual=field(component,"visualOrderText",sequence); componentLanguage=field(component,"decomposedWith",lang);
        key=field(translatable,"key",String.class); fallback=field(translatable,"fallback",String.class);
        args=field(translatable,"args",Object[].class); contentLanguage=field(translatable,"decomposedWith",lang);
        parts=field(translatable,"decomposedParts",List.class);
        listSize=field(ArrayList.class,"size",int.class); listArray=field(ArrayList.class,"elementData",Object[].class);
        modCount=field(AbstractList.class,"modCount",int.class); immutableArray=field(immutable,"array",Object[].class);
        emptySequence=staticField(sequence,"EMPTY",sequence); emptyStyle=staticField(style,"EMPTY",style);
        defaultFont=staticField(style,"DEFAULT_FONT",Class.forName("net.minecraft.resources.ResourceLocation",false,loader));
        styleFields=Arrays.stream(style.getDeclaredFields()).filter(f->!Modifier.isStatic(f.getModifiers())).toList();
        inventory(component,Set.of("contents","siblings","style","visualOrderText","decomposedWith"));
        inventory(translatable,Set.of("key","fallback","args","decomposedWith","decomposedParts"));
        inventory(style,Set.of("color","shadowColor","bold","italic","underlined","strikethrough","obfuscated","clickEvent","hoverEvent","insertion","font"));
        for(Field f:styleFields) if(f.getType().isPrimitive() || !f.trySetAccessible()) throw new IllegalArgumentException("unsupported style storage");
        inventory(immutable,Set.of("array")); inventory(immutableList,Set.of()); inventory(immutableCollection,Set.of());
        inventory(AbstractCollection.class,Set.of()); inventory(ArrayList.class,Set.of("elementData","size")); inventory(AbstractList.class,Set.of("modCount"));
        strings=new JdkStringPlan(maxNodes,maxBytes);
        language=new PaperLanguagePlan(loader,131072,1000000,maxBytes);
        locations=new PaperResourceLocationPlan(loader,maxNodes,maxBytes);
    }
    Class<?> componentType() { return component; }
    boolean accepts(Object value) { return value!=null && value.getClass()==component; }
    /** Retained original storage; language/font/String dependencies compose in read. */
    List<Object> nodes(Object value) {
        exact(value,component);
        Object text=get(contents,value); exact(text,translatable);
        Object name=get(key,text); exact(name,String.class);
        if(get(fallback,text)!=null || get(contentLanguage,text)!=null || get(componentLanguage,value)!=null)
            throw new IllegalArgumentException("warm/fallback name interpretation unsupported");
        Object arguments=get(args,text); exact(arguments,Object[].class);
        if(((Object[])arguments).length!=0) throw new IllegalArgumentException("name arguments unsupported");
        Object list=get(siblings,value); exact(list,ArrayList.class);
        Object backing=get(listArray,list); exact(backing,Object[].class);
        if((Integer)get(listSize,list)!=0 || ((Object[])backing).length>maxNodes) throw new IllegalArgumentException("name sibling capacity/content unsupported");
        for(Object slot:(Object[])backing) if(slot!=null) throw new IllegalArgumentException("retained name sibling");
        Object format=get(componentStyle,value); exact(format,style);
        if(format!=get(emptyStyle,null)) throw new IllegalArgumentException("non-original empty style");
        for(Field f:styleFields) if(get(f,format)!=null) throw new IllegalArgumentException("nonempty name style");
        Object decomposed=get(parts,text); exact(decomposed,immutable);
        Object decomposedArray=get(immutableArray,decomposed); exact(decomposedArray,Object[].class);
        if(((Object[])decomposedArray).length!=0) throw new IllegalArgumentException("decomposed name unsupported");
        Object ordered=get(visual,value), sentinel=get(emptySequence,null);
        if(ordered==null || ordered!=sentinel) throw new IllegalArgumentException("rendered name unsupported");
        // This identity is used ONLY as an unexecuted cold-cache sentinel. Its
        // behavior is not authenticated by its shape and is never qualified.
        Class<?> hidden=sentinel.getClass();
        if(!hidden.isHidden() || !hidden.isSynthetic() || hidden.getNestHost()!=sequence
            || hidden.getClassLoader()!=sequence.getClassLoader() || hidden.getModule()!=sequence.getModule()
            || hidden.getSuperclass()!=Object.class || !sequence.isInstance(sentinel)) throw new IllegalArgumentException("unknown cold name sentinel");
        inventory(hidden,Set.of());
        List<Object> result=List.of(value,text,arguments,list,backing,format,decomposed,decomposedArray,sentinel);
        if(result.size()>maxNodes) throw new IllegalArgumentException("name node bound exceeded");
        return result;
    }
    BindingPlan read(Collection<?> roots,Set<Resource> consumers) {
        Set<Resource> resources=Set.copyOf(consumers);
        if(resources.isEmpty()) throw new IllegalArgumentException("name needs consumers");
        List<BindingPlan.FixedStorage> fixed=new ArrayList<>(); List<BindingPlan.Edge> edges=new ArrayList<>();
        Set<Object> seen=Collections.newSetFromMap(new IdentityHashMap<>()); List<String> text=new ArrayList<>(); int count=0;
        for(Object root:roots) {
            if(++count>maxNodes) throw new IllegalArgumentException("name input bound exceeded");
            for(Object node:nodes(root)) if(seen.add(node)) {
                if(seen.size()>maxNodes) throw new IllegalArgumentException("name closure bound exceeded");
                fixed.add(new BindingPlan.FixedStorage(node,resources));
            }
            text.add((String)get(key,get(contents,root)));
        }
        if(count==0) throw new IllegalArgumentException("name needs roots");
        edges.add(new BindingPlan.Edge(sequence,emptySequence,resources,null));
        edges.add(new BindingPlan.Edge(style,emptyStyle,resources,null));
        edges.add(new BindingPlan.Edge(style,defaultFont,resources,null));
        for(BindingPlan dependency:List.of(strings.read(text.toArray(String[]::new),resources),language.read(resources),
                locations.read(List.of(get(defaultFont,null)),resources))) {
            edges.addAll(dependency.edges()); fixed.addAll(dependency.fixedStorage());
        }
        return new BindingPlan(List.of(),edges,fixed);
    }
    private static Class<?> pin(ClassLoader loader,String name,String hash) throws ClassNotFoundException {
        Class<?> type=Class.forName(name,false,loader); NativeInputs.verify(type,hash); return type;
    }
    private static Field field(Class<?> owner,String name,Class<?> type) throws ReflectiveOperationException {
        Field f=owner.getDeclaredField(name);
        if(f.getType()!=type || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible()) throw new IllegalArgumentException("unsupported name field: "+f);
        return f;
    }
    private static Field staticField(Class<?> owner,String name,Class<?> type) throws ReflectiveOperationException {
        Field f=owner.getDeclaredField(name);
        if(f.getType()!=type || !Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible()) throw new IllegalArgumentException("unsupported name static: "+f);
        return f;
    }
    private static Object get(Field f,Object owner) {
        try { return f.get(owner); } catch(IllegalAccessException e) { throw new IllegalStateException(e); }
    }
    private static void inventory(Class<?> type,Set<String> fields) {
        Set<String> actual=new HashSet<>();
        for(Field f:type.getDeclaredFields()) if(!Modifier.isStatic(f.getModifiers())) actual.add(f.getName());
        if(!actual.equals(fields)) throw new IllegalArgumentException("unsupported name field inventory: "+type.getName());
    }
    private static void exact(Object value,Class<?> type) {
        if(value==null || value.getClass()!=type) throw new IllegalArgumentException("exact name storage required: "+type.getName());
    }
}
