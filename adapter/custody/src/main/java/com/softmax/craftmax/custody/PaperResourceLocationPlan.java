package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Pinned resource-location interpretation, not registry or item qualification.
 * Original namespace/path references, Strings and full backing arrays are fixed
 * dependencies. Compose inside the consumer's atomic admission AND publication
 * projection. A helper permit must never authorize changes to this metadata. */
final class PaperResourceLocationPlan {
    private final Class<?> location;
    private final Field namespace, path;
    private final JdkStringPlan strings;
    private final int maxLocations;

    PaperResourceLocationPlan(ClassLoader loader,int maxLocations,int maxBytes) throws ReflectiveOperationException {
        if(maxLocations<=0 || maxLocations>Integer.MAX_VALUE/2)
            throw new IllegalArgumentException("positive bounded resource-location count required");
        this.maxLocations=maxLocations;
        location=Class.forName("net.minecraft.resources.ResourceLocation",false,loader);
        NativeInputs.verify(location,"73cf0e935169a74cf97ec29864c2888d9475c79199734a882dffb01610a65270");
        namespace=field("namespace"); path=field("path");
        strings=new JdkStringPlan(maxLocations*2,maxBytes);
    }
    boolean accepts(Object value) { return value!=null && value.getClass()==location; }
    Class<?> locationType() { return location; }

    BindingPlan read(Collection<?> locations,Set<Resource> consumers) {
        Set<Resource> resources=Set.copyOf(consumers);
        if(resources.isEmpty()) throw new IllegalArgumentException("resource locations need consumers");
        List<String> text=new ArrayList<>();
        List<BindingPlan.FixedStorage> fixed=new ArrayList<>();
        Set<Object> seen=Collections.newSetFromMap(new IdentityHashMap<>());
        int count=0;
        for(Object value:locations) {
            if(++count>maxLocations) throw new IllegalArgumentException("resource-location input bound exceeded");
            if(!accepts(value)) throw new IllegalArgumentException("exact pinned resource location required");
            if(!seen.add(value)) continue;
            String ns=get(namespace,value), name=get(path,value);
            if(ns==null || name==null) throw new IllegalArgumentException("null resource-location text");
            text.add(ns); text.add(name);
            fixed.add(new BindingPlan.FixedStorage(value,resources));
        }
        if(fixed.isEmpty()) throw new IllegalArgumentException("resource-location plan needs roots");
        // Validate raw String representation, caches and aggregate work BEFORE
        // invoking even bootstrap String readers for the bounded ASCII profile.
        BindingPlan interpretation=strings.read(text.toArray(String[]::new),resources);
        for(int i=0;i<text.size();i++) validate(text.get(i),(i&1)!=0);
        fixed.addAll(interpretation.fixedStorage());
        return new BindingPlan(List.of(),interpretation.edges(),fixed);
    }
    private static void validate(String value,boolean isPath) {
        // A deliberately narrow canonical profile. Empty paths, although some
        // native operations tolerate them, do not represent supported item models.
        if(value.isEmpty()) throw new IllegalArgumentException("empty resource-location text");
        for(int i=0;i<value.length();i++) {
            char c=value.charAt(i);
            if(!((c>='a'&&c<='z') || (c>='0'&&c<='9') || c=='_' || c=='-' || c=='.' || (isPath&&c=='/')))
                throw new IllegalArgumentException("unsupported resource-location text");
        }
    }
    private Field field(String name) throws ReflectiveOperationException {
        Field f=location.getDeclaredField(name);
        if(f.getType()!=String.class || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported resource-location field: "+f);
        return f;
    }
    private static String get(Field field,Object owner) {
        try { return (String)field.get(owner); }
        catch(IllegalAccessException e) { throw new IllegalStateException("resource-location storage inaccessible",e); }
    }
}
