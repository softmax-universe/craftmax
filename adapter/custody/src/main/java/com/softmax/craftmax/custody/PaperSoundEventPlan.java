package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Pinned per-value sound interpretation ONLY. Not Holder/registry admission.
 * Original SoundEvent, Optional/range and location/String storage are fixed.
 * BREAK_SOUND must remain refused until its complete original owner, tags and
 * key interpretation can join the same atomic projection. No supplied reader
 * or codec is invoked here. */
final class PaperSoundEventPlan {
    private final Class<?> sound;
    private final Field location, range, optionalValue;
    private final PaperResourceLocationPlan locations;
    private final int maxValues;

    PaperSoundEventPlan(ClassLoader loader,int maxValues,int maxBytes) throws ReflectiveOperationException {
        if(maxValues<=0) throw new IllegalArgumentException("positive sound bound required");
        this.maxValues=maxValues;
        sound=Class.forName("net.minecraft.sounds.SoundEvent",false,loader);
        NativeInputs.verify(sound,"0e0adcaf6d5fe9ffff4a401f1b338ab38328da72212600f36832fc109f1ccb0c");
        locations=new PaperResourceLocationPlan(loader,maxValues,maxBytes);
        location=field(sound,"location",locations.locationType());
        range=field(sound,"fixedRange",Optional.class);
        optionalValue=field(Optional.class,"value",Object.class);
    }
    BindingPlan read(Collection<?> values,Set<Resource> consumers) {
        Set<Resource> resources=Set.copyOf(consumers);
        if(resources.isEmpty()) throw new IllegalArgumentException("sound needs consumers");
        List<BindingPlan.FixedStorage> fixed=new ArrayList<>();
        List<Object> roots=new ArrayList<>();
        Set<Object> seen=Collections.newSetFromMap(new IdentityHashMap<>());
        int count=0;
        for(Object value:values) {
            if(++count>maxValues) throw new IllegalArgumentException("sound input bound exceeded");
            if(value==null || value.getClass()!=sound) throw new IllegalArgumentException("exact pinned sound required");
            if(!seen.add(value)) continue;
            fixed.add(new BindingPlan.FixedStorage(value,resources));
            Object loc=get(location,value), optional=get(range,value);
            if(!locations.accepts(loc) || optional==null || optional.getClass()!=Optional.class)
                throw new IllegalArgumentException("original sound location/Optional required");
            roots.add(loc);
            if(seen.add(optional)) fixed.add(new BindingPlan.FixedStorage(optional,resources));
            Object number=get(optionalValue,optional);
            if(number!=null) {
                if(number.getClass()!=Float.class || !Float.isFinite((Float)number) || (Float)number<0)
                    throw new IllegalArgumentException("finite nonnegative sound range required");
                if(seen.add(number)) fixed.add(new BindingPlan.FixedStorage(number,resources));
            }
        }
        if(roots.isEmpty()) throw new IllegalArgumentException("sound plan needs roots");
        BindingPlan interpretation=locations.read(roots,resources);
        fixed.addAll(interpretation.fixedStorage());
        return new BindingPlan(List.of(),interpretation.edges(),fixed);
    }
    private static Field field(Class<?> owner,String name,Class<?> type) throws ReflectiveOperationException {
        Field f=owner.getDeclaredField(name);
        if(f.getType()!=type || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported sound field: "+f);
        return f;
    }
    private static Object get(Field f,Object owner) {
        try { return f.get(owner); }
        catch(IllegalAccessException e) { throw new IllegalStateException("sound storage inaccessible",e); }
    }
}
