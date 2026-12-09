package com.softmax.craftmax.fixture;

import java.lang.reflect.*;
import java.util.*;
import org.bukkit.*;
import org.bukkit.block.Barrel;
import org.bukkit.plugin.Plugin;

/** Original single barrel + chunk/membership/item/PDC composition on the partial
 * TEST ledger. Does NOT stand in for complete production admission. */
final class CustodyBarrelTerminalProbe {
    @SuppressWarnings("unchecked")
    static void run(Plugin plugin,World world,Class<?> support) throws Exception {
        var block=world.getBlockAt(1022,80,1000);
        if(!block.getType().isAir()) throw new AssertionError("barrel probe cell must be empty");
        try {
            block.setType(Material.BARREL,false);
            var inventory=((Barrel)block.getState()).getInventory();
            Object barrel=inventory.getClass().getMethod("getInventory").invoke(inventory);
            Object level=world.getClass().getMethod("getHandle").invoke(world);
            Object cache=field(level,"chunkSource").get(level),registry=field(cache,"fullChunks").get(cache);
            long key=((1022>>4)&0xffffffffL)|(((1000>>4)&0xffffffffL)<<32);
            Object chunk=registry.getClass().getMethod("get",long.class).invoke(registry,key);
            if(chunk==null) throw new AssertionError("original barrel chunk missing");
            Field items=field(barrel,"items");List<Object> list=(List<Object>)items.get(barrel);Object empty=list.getFirst();
            Object[] backing=(Object[])support.getMethod("containerBacking",Object.class).invoke(null,list);
            if(list.size()!=27 || !(Boolean)empty.getClass().getMethod("isEmpty").invoke(empty))
                throw new AssertionError("original ordinary empty barrel required");
            Method acquire=support.getMethod("acquireBarrelTerminal",Object.class,Object.class);
            acquire.invoke(null,chunk,barrel);
            if(list.getFirst()!=empty || backing[0]!=empty) throw new AssertionError("barrel storage changed");
            new ArrayList<>(List.of(empty)).set(0,empty);
            support.getMethod("requireHeld").invoke(null);log(plugin,support,"original-readers-unrelated-held");support.getMethod("disarm").invoke(null);
            for(String name:List.of("items","components","persistentDataContainer","maxStack","lootTable","lootTableSeed")) {
                Field edge=field(barrel,name);Object original=edge.get(barrel);
                acquire.invoke(null,chunk,barrel);edge.set(barrel,original);
                support.getMethod("requireLost").invoke(null);log(plugin,support,"equal-"+name);support.getMethod("disarm").invoke(null);
            }
            acquire.invoke(null,chunk,barrel);list.subList(0,1).set(0,empty);
            support.getMethod("requireLost").invoke(null);log(plugin,support,"equal-retained-list-alias");support.getMethod("disarm").invoke(null);
            acquire.invoke(null,chunk,barrel);backing[0]=empty;
            support.getMethod("requireLost").invoke(null);log(plugin,support,"equal-original-backing");support.getMethod("disarm").invoke(null);
            acquire.invoke(null,chunk,barrel);
            support.getMethod("barrelTerminalHelper",Class.class,Object.class,Runnable.class).invoke(null,
                CustodyBarrelTerminalProbe.class,list,(Runnable)()->nativeBarrelCommit(list,empty));
            support.getMethod("requireHeld").invoke(null);log(plugin,support,"original-helper-receipt-stale-denial");support.getMethod("disarm").invoke(null);
            if(items.get(barrel)!=list || list.getFirst()!=empty || backing[0]!=empty)
                throw new AssertionError("barrel fixture replaced original default/list/items");
        } finally {
            support.getMethod("disarm").invoke(null);block.setType(Material.AIR,false);
        }
    }
    private static void nativeBarrelCommit(List<Object> list,Object empty) { list.set(0,empty); }
    private static Field field(Object owner,String name) throws Exception {
        for(Class<?> type=owner.getClass();type!=null;type=type.getSuperclass()) {
            try { Field f=type.getDeclaredField(name);f.setAccessible(true);return f; }
            catch(NoSuchFieldException ignored) { }
        }
        throw new NoSuchFieldException(name);
    }
    private static void log(Plugin plugin,Class<?> support,String operation) throws Exception {
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-barrel-terminal="+operation+" "+support.getMethod("result").invoke(null));
    }
}
