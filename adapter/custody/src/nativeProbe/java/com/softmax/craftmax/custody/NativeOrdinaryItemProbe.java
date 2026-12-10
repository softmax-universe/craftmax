package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;

/** TEST-only diagnosis of the complete ORIGINAL ordinary stack. No acquisition,
 * prototype replacement, rendering, grant, or qualification claim. */
public final class NativeOrdinaryItemProbe {
    private NativeOrdinaryItemProbe() {}

    public static String inspect(ClassLoader loader) throws Exception {
        Class<?> stackType=Class.forName("net.minecraft.world.item.ItemStack",true,loader);
        Class<?> itemType=Class.forName("net.minecraft.world.level.ItemLike",true,loader);
        Class<?> items=Class.forName("net.minecraft.world.item.Items",true,loader);
        Object stack=stackType.getConstructor(itemType).newInstance(items.getField("STONE").get(null));
        Field components=field(stackType,"components");
        Field entity=field(stackType,"entityRepresentation"), bukkit=field(stackType,"bukkitStack");
        Object original=components.get(stack);
        Field prototype=field(original.getClass(),"prototype"), patch=field(original.getClass(),"patch");
        Object originalPrototype=prototype.get(original), originalPatch=patch.get(original);
        Object originalEntity=entity.get(stack), originalBukkit=bukkit.get(stack);
        Field mapField=field(originalPrototype.getClass(),"map");
        Object map=mapField.get(originalPrototype);
        Object[] keys=(Object[])field(map.getClass(),"key").get(map);
        Object[] values=(Object[])field(map.getClass(),"value").get(map);
        Object[] savedKeys=keys.clone(), savedValues=values.clone();
        Class<?> types=Class.forName("net.minecraft.core.component.DataComponents",false,loader);
        Map<Object,String> names=new IdentityHashMap<>();
        for(Field f:types.getDeclaredFields()) if(Modifier.isStatic(f.getModifiers()) && f.trySetAccessible())
            names.put(f.get(null),f.getName());
        List<String> census=new ArrayList<>();
        for(int i=0;i<keys.length;i++) if(keys[i]!=null)
            census.add(names.getOrDefault(keys[i],"UNKNOWN")+":"+values[i].getClass().getName());
        Collections.sort(census);
        // Inspect the actual reached holder, not a fabricated SoundEvent leaf.
        // No supplied getters, collection iteration or toString callbacks run.
        List<String> holderCensus=new ArrayList<>();
        List<Retained> retained=new ArrayList<>();
        int soundControls=0;
        for(int i=0;i<keys.length;i++) if("BREAK_SOUND".equals(names.get(keys[i]))) {
            Object holder=values[i];
            inspectFields("holder",holder,holderCensus,retained);
            for(String name:List.of("owner","tags","type","key","value")) {
                Object child=field(holder.getClass(),name).get(holder);
                if(child!=null) inspectFields("holder."+name,child,holderCensus,retained);
            }
            // Snapshot direct holder/immediate-child fields BEFORE controls.
            // This is not a recursive owner/key/tags closure qualification.
            soundControls=verifySoundValue(loader,field(holder.getClass(),"value").get(holder));
        }
        if(holderCensus.isEmpty()) throw new AssertionError("ordinary BREAK_SOUND holder missing");
        Collections.sort(holderCensus);
        String outcome;
        try {
            new NativeGraph(new PaperItemGraph(loader,8192),32768,65536).project(stack,
                Set.of(new CustodyLedger.Resource("diagnostic","ordinary-stone")));
            outcome="PROJECTED_NOT_QUALIFIED";
        } catch(IllegalArgumentException refused) {
            outcome="REFUSED:"+refused.getMessage();
        }
        if(components.get(stack)!=original || prototype.get(original)!=originalPrototype || patch.get(original)!=originalPatch
                || entity.get(stack)!=originalEntity || bukkit.get(stack)!=originalBukkit
                || mapField.get(originalPrototype)!=map || field(map.getClass(),"key").get(map)!=keys
                || field(map.getClass(),"value").get(map)!=values)
            throw new AssertionError("ordinary diagnostic replaced original roots");
        for(int i=0;i<keys.length;i++) if(keys[i]!=savedKeys[i] || values[i]!=savedValues[i])
            throw new AssertionError("ordinary diagnostic changed prototype storage");
        for(Retained entry:retained) entry.verify();
        return "ordinary-item="+outcome+" entityBacklink="+(originalEntity!=null)+" bukkitBacklink="+(originalBukkit!=null)
            +" retainedOriginal=true productionQualified=false components="+String.join(",",census)
            +" holderFields="+String.join(",",holderCensus)+" retainedHolderFields=true soundValueControls="+soundControls;
    }
    private static int verifySoundValue(ClassLoader loader,Object sound) throws Exception {
        PaperSoundEventPlan plan=new PaperSoundEventPlan(loader,1,8192);
        Set<CustodyLedger.Resource> resources=Set.of(new CustodyLedger.Resource("diagnostic","sound-a"),
            new CustodyLedger.Resource("diagnostic","sound-b"));
        BindingPlan projection=plan.read(List.of(sound),resources);
        Object optional=field(sound.getClass(),"fixedRange").get(sound);
        Object location=field(sound.getClass(),"location").get(sound);
        for(Object required:List.of(sound,optional,location))
            if(projection.fixedStorage().stream().noneMatch(f->f.root()==required))
                throw new AssertionError("sound projection omitted original storage");
        if(projection.fixedStorage().stream().anyMatch(f->!f.resources().equals(resources)))
            throw new AssertionError("sound projection narrowed consumers");
        refuse(()->plan.read(Arrays.asList((Object)null),resources));
        refuse(()->plan.read(List.of(new Object()),resources));
        refuse(()->plan.read(List.of(sound,sound),resources));
        refuse(()->plan.read(List.of(),resources));
        refuse(()->plan.read(List.of(sound),Set.of()));
        PaperSoundEventPlan small=new PaperSoundEventPlan(loader,1,1);
        refuse(()->small.read(List.of(sound),resources));
        return 8; // original roots, all consumers, six refusal controls; NOT writes/grants.
    }
    private static void refuse(Runnable action) {
        try { action.run(); }
        catch(IllegalArgumentException expected) { return; }
        throw new AssertionError("sound malformed/bounded input unexpectedly admitted");
    }
    private record Retained(Field field,Object owner,Object value,Object[] array) {
        void verify() throws IllegalAccessException {
            Object current=field.get(owner);
            if(field.getType().isPrimitive() ? !Objects.equals(current,value) : current!=value)
                throw new AssertionError("ordinary holder field changed: "+field);
            if(array!=null) {
                Object[] actual=(Object[])current;
                if(actual.length!=array.length) throw new AssertionError("holder array length changed");
                for(int i=0;i<array.length;i++) if(actual[i]!=array[i])
                    throw new AssertionError("ordinary holder array changed: "+field);
            }
        }
    }
    private static void inspectFields(String path,Object owner,List<String> census,List<Retained> retained) throws Exception {
        int count=0;
        for(Class<?> type=owner.getClass();type!=null && type!=Object.class;type=type.getSuperclass()) {
            for(Field f:type.getDeclaredFields()) if(!Modifier.isStatic(f.getModifiers())) {
                if(++count>64 || retained.size()>=256) throw new AssertionError("holder diagnostic field bound");
                if(!f.trySetAccessible()) throw new IllegalAccessException("holder diagnostic inaccessible: "+f);
                Object value=f.get(owner);
                Object[] copy=null;
                if(value instanceof Object[] array) {
                    if(array.length>65536) throw new AssertionError("holder diagnostic array bound");
                    copy=array.clone();
                }
                retained.add(new Retained(f,owner,value,copy));
                census.add(path+"."+f.getName()+":"+(value==null?"null":value.getClass().getName()));
            }
        }
    }
    private static Field field(Class<?> type,String name) throws Exception {
        for(Class<?> c=type;c!=null;c=c.getSuperclass()) try {
            Field f=c.getDeclaredField(name);f.setAccessible(true);return f;
        } catch(NoSuchFieldException ignored) { }
        throw new NoSuchFieldException(name);
    }
}
