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
        return "ordinary-item="+outcome+" entityBacklink="+(originalEntity!=null)+" bukkitBacklink="+(originalBukkit!=null)
            +" retainedOriginal=true productionQualified=false components="+String.join(",",census);
    }
    private static Field field(Class<?> type,String name) throws Exception {
        for(Class<?> c=type;c!=null;c=c.getSuperclass()) try {
            Field f=c.getDeclaredField(name);f.setAccessible(true);return f;
        } catch(NoSuchFieldException ignored) { }
        throw new NoSuchFieldException(name);
    }
}
