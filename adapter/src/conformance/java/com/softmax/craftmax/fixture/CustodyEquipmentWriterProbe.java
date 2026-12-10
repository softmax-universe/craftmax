package com.softmax.craftmax.fixture;

import java.lang.reflect.*;
import java.util.*;
import org.bukkit.*;
import org.bukkit.entity.IronGolem;
import org.bukkit.inventory.ItemStack;
import org.bukkit.plugin.Plugin;

/** Real adapter preparation/private anchor and pinned Paper setter, but only
 * empty-hand storage on the partial TEST ledger. Not production admission. */
final class CustodyEquipmentWriterProbe {
    @SuppressWarnings("unchecked")
    static void run(Plugin fixture,World world,Class<?> support) throws Exception {
        IronGolem helper=world.spawn(new Location(world,1025.5,80,1000.5),IronGolem.class);
        helper.setAI(false);
        Plugin adapter=Bukkit.getPluginManager().getPlugin("CraftmaxAdapter");
        if(adapter==null) throw new AssertionError("real adapter required");
        try {
            ClassLoader loader=adapter.getClass().getClassLoader();
            Class<?> inventoryType=Class.forName("com.softmax.craftmax.adapter.paper.HelperInventory",true,loader);
            Constructor<?> constructor=inventoryType.getDeclaredConstructors()[0];constructor.setAccessible(true);
            Object inventory=constructor.newInstance(adapter,helper);
            Method prepare=inventoryType.getDeclaredMethod("prepare",ItemStack[].class);prepare.setAccessible(true);
            Object prepared=prepare.invoke(inventory,(Object)new ItemStack[9]);
            Method apply=inventoryType.getDeclaredMethod("applyPrepared",prepared.getClass());apply.setAccessible(true);
            Runnable commit=()->{try { apply.invoke(inventory,prepared); }
                catch(ReflectiveOperationException e) { throw new IllegalStateException(e); }};
            Method acquire=support.getMethod("acquireEquipment",Object.class);
            Method write=support.getMethod("equipmentHelper",Class.class,Class.class,boolean.class,Runnable.class);
            Class<?> pdc=helper.getPersistentDataContainer().getClass();
            acquire.invoke(null,helper);
            write.invoke(null,inventoryType,pdc,true,commit);
            log(fixture,support,"empty-real-anchor-receipt-stale-missing");disarm(support);
            if(!helper.getEquipment().getItemInMainHand().getType().isAir()) throw new AssertionError("hand changed");
            acquire.invoke(null,helper);
            write.invoke(null,inventoryType,pdc,false,commit);
            log(fixture,support,"default-policy-denied");disarm(support);
            acquire.invoke(null,helper);
            helper.getEquipment().setItemInMainHand(null);
            support.getMethod("requireLost").invoke(null);log(fixture,support,"equal-foreign-setter");disarm(support);
            acquire.invoke(null,helper);
            Object session=support.getMethod("equipmentSession",Object.class,Class.class,Class.class)
                .invoke(null,helper,inventoryType,pdc);
            Class<?> guardType=Class.forName("com.softmax.craftmax.adapter.paper.CustodyGuard",true,loader);
            Constructor<?> guardConstructor=guardType.getDeclaredConstructor(Object.class);guardConstructor.setAccessible(true);
            field(inventory,"custody").set(inventory,guardConstructor.newInstance(session));
            Method beginTask=inventoryType.getDeclaredMethod("beginTask");beginTask.setAccessible(true);
            Object task=beginTask.invoke(inventory);
            Object proposal=prepare.invoke(inventory,(Object)new ItemStack[9]);
            Method nativeCommit=inventoryType.getDeclaredMethod("commitNative",prepared.getClass());nativeCommit.setAccessible(true);
            nativeCommit.invoke(inventory,proposal);
            support.getMethod("equipmentSessionCompleted",session.getClass()).invoke(null,session);
            // The same real adapter preparation is permanently consumed, even
            // though its identical empty proposal has no visible content delta.
            try { nativeCommit.invoke(inventory,proposal);throw new AssertionError("prepared proposal replayed"); }
            catch(InvocationTargetException rejected) {
                if(!(rejected.getCause() instanceof IllegalStateException)) throw rejected;
            }
            Method endTask=inventoryType.getDeclaredMethod("endTask",task.getClass());endTask.setAccessible(true);
            endTask.invoke(inventory,task);
            log(fixture,support,"real-session-task-commit-consumed");disarm(support);
            Object entity=helper.getClass().getMethod("getHandle").invoke(helper);
            Field equipment=field(entity,"equipment");Object original=equipment.get(entity);
            Map<Object,Object> items=(Map<Object,Object>)field(original,"items").get(original);
            // Retain the actual map/slot without materializing an EnumMap view:
            // cached views are intentionally outside this bounded graph profile.
            Class<?> slots=Class.forName("net.minecraft.world.entity.EquipmentSlot",false,entity.getClass().getClassLoader());
            Object slot=slots.getField("MAINHAND").get(null);
            Object stack=items.get(slot);
            for(String operation:List.of("retained-map-equal","equal-owner-edge")) {
                acquire.invoke(null,helper);
                if(operation.equals("equal-owner-edge")) equipment.set(entity,original);
                else items.put(slot,stack);
                support.getMethod("requireLost").invoke(null);log(fixture,support,operation);disarm(support);
            }
        } finally { disarm(support);helper.remove(); }
    }
    private static void disarm(Class<?> support) throws Exception { support.getMethod("disarm").invoke(null); }
    private static Field field(Object owner,String name) throws Exception {
        for(Class<?> type=owner.getClass();type!=null;type=type.getSuperclass()) {
            try { Field f=type.getDeclaredField(name);f.setAccessible(true);return f; }
            catch(NoSuchFieldException ignored) { }
        }
        throw new NoSuchFieldException(name);
    }
    private static void log(Plugin plugin,Class<?> support,String operation) throws Exception {
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-equipment-writer="+operation+" "+support.getMethod("result").invoke(null));
    }
}
