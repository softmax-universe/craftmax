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
            // Admission installs the original session in the real bootstrap
            // registry. No private guard injection or replacement monitor.
            Runnable transaction=()->{
                try { transaction(inventoryType,inventory,prepare); }
                catch(ReflectiveOperationException e) { throw new IllegalStateException(e); }
            };
            Object proof=support.getMethod("equipmentTransaction",Object.class,Class.class,Class.class,Runnable.class)
                .invoke(null,helper,inventoryType,pdc,transaction);
            fixture.getLogger().info("CUSTODY_EVENT_PROBE native-equipment-writer=registered-session-task-commit-consumed "+proof);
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
    private static void transaction(Class<?> type,Object inventory,Method prepare) throws ReflectiveOperationException {
        Method begin=method(type,"beginTask"),receipt=method(type,"custodyReceipt");
        Method resume=method(type,"resumeCustody",Object.class);
        Object original=receipt.invoke(inventory);
        if(original==null || !Boolean.TRUE.equals(resume.invoke(inventory,original))
                || Boolean.TRUE.equals(resume.invoke(inventory,new Object[]{null})))
            throw new AssertionError("adapter did not discover registered original session");
        Object task=begin.invoke(inventory);
        Method valid=method(type,"taskValid",task.getClass()),end=method(type,"endTask",task.getClass());
        Object retired;
        try {
            Object first=prepare.invoke(inventory,(Object)new ItemStack[9]);
            Object stale=prepare.invoke(inventory,(Object)new ItemStack[9]);
            Method commit=method(type,"commitNative",first.getClass());
            commit.invoke(inventory,first);
            Object current=receipt.invoke(inventory);
            if(original.equals(current) || Boolean.TRUE.equals(resume.invoke(inventory,original))
                    || !Boolean.TRUE.equals(resume.invoke(inventory,current))
                    || !Boolean.TRUE.equals(valid.invoke(inventory,task)))
                throw new AssertionError("task did not advance its own exact observation");
            refused(commit,inventory,first);refused(commit,inventory,stale);
            if(!current.equals(receipt.invoke(inventory))) throw new AssertionError("rejected proposal changed receipt");
            // The same task may advance only through another fresh preparation.
            commit.invoke(inventory,prepare.invoke(inventory,(Object)new ItemStack[9]));
            if(current.equals(receipt.invoke(inventory)) || !Boolean.TRUE.equals(valid.invoke(inventory,task)))
                throw new AssertionError("task could not consume a second fresh preparation");
            retired=prepare.invoke(inventory,(Object)new ItemStack[9]);
        } finally { end.invoke(inventory,task); }
        if(Boolean.TRUE.equals(valid.invoke(inventory,task))) throw new AssertionError("retired task remained valid");
        Object before=receipt.invoke(inventory);
        refused(method(type,"commitNative",retired.getClass()),inventory,retired);
        if(!before.equals(receipt.invoke(inventory))) throw new AssertionError("retired task proposal wrote");
    }
    private static Method method(Class<?> type,String name,Class<?>... parameters) throws NoSuchMethodException {
        Method method=type.getDeclaredMethod(name,parameters);method.setAccessible(true);return method;
    }
    private static void refused(Method commit,Object inventory,Object proposal) throws ReflectiveOperationException {
        try { commit.invoke(inventory,proposal);throw new AssertionError("consumed/stale/retired proposal replayed"); }
        catch(InvocationTargetException failure) {
            if(!(failure.getCause() instanceof IllegalStateException)) throw failure;
        }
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
