package com.softmax.craftmax.fixture;

import java.lang.reflect.*;
import java.util.*;
import org.bukkit.*;
import org.bukkit.block.Chest;
import org.bukkit.plugin.Plugin;

/** Disposable original EMPTY chest-list storage, not production custody or
 * normal nonempty item admission. No prototype/default/list is stripped. */
final class CustodyContainerListProbe {
    @SuppressWarnings("unchecked")
    static void run(Plugin plugin,World world,Class<?> support) throws Exception {
        var block=world.getBlockAt(1020,80,1000);
        if(!block.getType().isAir()) throw new AssertionError("container probe cell must be empty");
        try {
            block.setType(Material.CHEST,false);
            Object nativeContainer=((Chest)block.getState()).getBlockInventory().getClass().getMethod("getInventory")
                .invoke(((Chest)block.getState()).getBlockInventory());
            List<Object> root=(List<Object>)support.getMethod("acquireContainerList",Object.class).invoke(null,nativeContainer);
            Object empty=root.get(0);
            if(root.size()!=27 || !empty.getClass().getMethod("isEmpty").invoke(empty).equals(true))
                throw new AssertionError("expected original EMPTY native chest");
            List<Object> sub=root.subList(0,1), reversed=root.reversed();
            List<Object> checked=Collections.checkedList(Collections.synchronizedList(sub.reversed()),Object.class);
            ListIterator<Object> iterator=root.listIterator();iterator.next();
            ListIterator<Object> subIterator=sub.listIterator();subIterator.next();
            ListIterator<Object> reverseIterator=reversed.listIterator();reverseIterator.next();
            ListIterator<Object> checkedIterator=checked.listIterator();checkedIterator.next();
            Object[] backing=(Object[])support.getMethod("containerBacking",Object.class).invoke(null,root);
            support.getMethod("arm").invoke(null);
            if(root.get(0)!=empty || sub.get(0)!=empty || reversed.get(0)!=empty || backing[0]!=empty)
                throw new AssertionError("original list/backing disagrees");
            List<Object> unrelated=new ArrayList<>(List.of(empty));unrelated.set(0,empty);
            if(root.toArray(Object[]::new).length!=27 || root.stream().toArray(Object[]::new).length!=27)
                throw new AssertionError("fresh generated array read disagrees");
            support.getMethod("requireHeld").invoke(null);log(plugin,support,"original-empty-list-readers-unrelated-held");support.getMethod("disarm").invoke(null);
            List<Runnable> attempts=List.of(()->root.set(0,empty),()->sub.set(0,empty),()->reversed.set(0,empty),
                ()->checked.set(0,empty),()->iterator.set(empty),()->subIterator.set(empty),
                ()->reverseIterator.set(empty),()->checkedIterator.set(empty),()->backing[0]=empty,
                ()->root.toArray(n->backing),()->root.stream().toArray(n->backing));
            String[] names={"original-list-equal","sublist-equal","reverse-list-equal","checked-synchronized-sublist-equal",
                "retained-iterator-equal","retained-subiterator-equal","retained-reverseiterator-equal","retained-checkediterator-equal","original-backing-equal",
                "generated-array-backing-equal","stream-generated-backing-equal"};
            for(int i=0;i<attempts.size();i++) {
                support.getMethod("arm").invoke(null);attempts.get(i).run();
                support.getMethod("requireLost").invoke(null);log(plugin,support,names[i]);support.getMethod("disarm").invoke(null);
            }
            Field items=nativeContainer.getClass().getDeclaredField("items");items.setAccessible(true);
            support.getMethod("arm").invoke(null);items.set(nativeContainer,root);
            support.getMethod("requireLost").invoke(null);log(plugin,support,"original-items-edge-equal");support.getMethod("disarm").invoke(null);
            support.getMethod("arm").invoke(null);
            support.getMethod("containerListHelper",Class.class,Object.class,Runnable.class).invoke(null,
                CustodyContainerListProbe.class,root,(Runnable)()->nativeContainerListCommit(root,empty));
            support.getMethod("requireHeld").invoke(null);log(plugin,support,"exact-helper-original-receipt-stale-denial");support.getMethod("disarm").invoke(null);
            if(items.get(nativeContainer)!=root || root.get(0)!=empty || backing[0]!=empty)
                throw new AssertionError("native fixture changed original list/default/contents");
        } finally {
            support.getMethod("disarm").invoke(null);
            block.setType(Material.AIR,false);
        }
    }
    private static void nativeContainerListCommit(List<Object> root,Object empty) { root.set(0,empty); }
    private static void log(Plugin plugin,Class<?> support,String operation) throws Exception {
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-container-list="+operation+" "+support.getMethod("result").invoke(null));
    }
}
