package com.softmax.craftmax.fixture;

import java.lang.reflect.*;
import java.util.*;
import org.bukkit.plugin.Plugin;

/** Original cold item-name TEST ledger, not rendering/ordinary-item qualification. */
final class CustodyItemNameProbe {
    static void run(Plugin plugin,Object item,Class<?> support) throws Exception {
        ClassLoader loader=item.getClass().getClassLoader();
        Class<?> types=Class.forName("net.minecraft.core.component.DataComponents",true,loader);
        Class<?> type=Class.forName("net.minecraft.core.component.DataComponentType",true,loader);
        Object key=types.getField("ITEM_NAME").get(null);
        Method get=item.getClass().getMethod("get",type);
        Object value=get.invoke(item,key);
        require(value!=null,"original item name absent");
        Object[] nodes=(Object[])support.getMethod("acquireItemName",Object.class).invoke(null,value);
        require(nodes.length==9,"cold item name node census");
        support.getMethod("arm").invoke(null);
        require(((List<?>)value.getClass().getMethod("getSiblings").invoke(value)).isEmpty(),"original siblings not empty");
        Object content=value.getClass().getMethod("getContents").invoke(value);
        require(content.getClass().getMethod("getKey").invoke(content) instanceof String,"original translation key");
        support.getMethod("requireHeld").invoke(null); log(plugin,support,"cold-readers-held");
        support.getMethod("disarm").invoke(null);
        int cases=0;
        for(int i=0;i<nodes.length;i++) {
            Object node=nodes[i];
            if(node.getClass().isArray()) {
                require(Array.getLength(node)==0,"unexpected nonempty cold name array");
                continue; // zero-length arrays have no writable element; their owner reference is tested
            }
            Field[] fields=(Field[])support.getMethod("itemNameFields",Object.class).invoke(null,node);
            for(Field field:fields) {
                Object prior=field.get(node);
                for(boolean helper:List.of(false,true)) {
                    support.getMethod("arm").invoke(null);
                    if(helper) support.getMethod("itemNameHelper",Class.class,Runnable.class).invoke(null,
                        CustodyItemNameProbe.class,(Runnable)()->nativeNameCommit(field,node,prior));
                    else nativeNameCommit(field,node,prior);
                    support.getMethod("requireLost").invoke(null);
                    log(plugin,support,i+"-"+field.getName()+(helper?"-helper":"-external"));
                    support.getMethod("disarm").invoke(null);
                    Object after=field.get(node);
                    require(field.getType().isPrimitive()?Objects.equals(prior,after):prior==after,"original name alias changed"); cases++;
                }
            }
        }
        require(cases==50,"cold name field census differs: "+cases);
        require(get.invoke(item,key)==value,"original name component replaced");
        Object[] retained=(Object[])support.getMethod("acquireItemName",Object.class).invoke(null,value);
        for(int i=0;i<nodes.length;i++) require(nodes[i]==retained[i],"original name closure replaced");
        support.getMethod("arm").invoke(null); support.getMethod("requireHeld").invoke(null);
        log(plugin,support,"original-name-closure-retained"); support.getMethod("disarm").invoke(null);
    }
    private static void nativeNameCommit(Field field,Object owner,Object value) {
        try { field.set(owner,value); } catch(IllegalAccessException e) { throw new AssertionError(e); }
    }
    private static void log(Plugin plugin,Class<?> support,String operation) throws Exception {
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-item-name="+operation+" "+support.getMethod("result").invoke(null));
    }
    private static void require(boolean value,String message) { if(!value)throw new AssertionError(message); }
}
