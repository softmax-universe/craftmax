package com.softmax.craftmax.fixture;

import java.lang.reflect.*;
import java.util.*;
import org.bukkit.plugin.Plugin;

/** Real original component of an unmodified nonempty stack, partial TEST ledger.
 * Does not claim the remaining item-name closure or production writer admission. */
final class CustodyEnchantmentsProbe {
    static void run(Plugin plugin,Object item,Class<?> support) throws Exception {
        ClassLoader loader=item.getClass().getClassLoader();
        Class<?> types=Class.forName("net.minecraft.core.component.DataComponents",true,loader);
        Class<?> type=Class.forName("net.minecraft.core.component.DataComponentType",true,loader);
        Object key=types.getField("ENCHANTMENTS").get(null);
        Method get=item.getClass().getMethod("get",type);
        Object value=get.invoke(item,key);
        require(value!=null,"original enchantment default absent");
        Field components=field(item.getClass(),"components"); Object originalComponents=components.get(item);
        Field prototype=field(originalComponents.getClass(),"prototype"); Object originalPrototype=prototype.get(originalComponents);
        Object[] nodes=(Object[])support.getMethod("acquireEmptyEnchantments",Object.class).invoke(null,value);
        require(nodes.length==7,"unexpected original enchantment closure");
        support.getMethod("arm").invoke(null);
        require((Integer)value.getClass().getMethod("size").invoke(value)==0,"original enchantments size");
        require((Boolean)value.getClass().getMethod("isEmpty").invoke(value),"original enchantments empty");
        byte[] unrelated={1}; unrelated[0]=unrelated[0];
        support.getMethod("requireHeld").invoke(null); log(plugin,support,"original-readers-and-unrelated-held");
        support.getMethod("disarm").invoke(null);
        int cases=0, inaccessibleCaptures=0;
        for(int i=0;i<nodes.length;i++) {
            Object node=nodes[i];
            if(node instanceof boolean[] path) {
                for(boolean helper:List.of(false,true)) {
                    support.getMethod("arm").invoke(null);
                    if(helper) support.getMethod("emptyEnchantmentsHelper",Class.class,Runnable.class).invoke(null,
                        CustodyEnchantmentsProbe.class,(Runnable)()->nativeEnchantmentsCommit(null,path,null));
                    else nativeEnchantmentsCommit(null,path,null);
                    support.getMethod("requireLost").invoke(null); log(plugin,support,"path-identical"+(helper?"-helper":"-external"));
                    support.getMethod("disarm").invoke(null); cases++;
                }
                continue;
            }
            for(Class<?> owner=node.getClass();owner!=Object.class;owner=owner.getSuperclass())
                for(Field f:owner.getDeclaredFields()) if(!Modifier.isStatic(f.getModifiers())) {
                    try { f.setAccessible(true); }
                    catch(InaccessibleObjectException denied) {
                        // The fixture module is deliberately not granted java.util access.
                        // This is an omitted TEST observation, never native qualification.
                        require(owner.isHidden() && owner.getNestHost()==Comparator.class
                            && owner.getModule()==Object.class.getModule(),"unexpected inaccessible field: "+f);
                        inaccessibleCaptures++;
                        plugin.getLogger().info("CUSTODY_EVENT_PROBE enchantments-inaccessible-capture="+f.getName()
                            +" productionQualified=false");
                        continue;
                    }
                    Object prior=f.get(node);
                    for(boolean helper:List.of(false,true)) {
                        support.getMethod("arm").invoke(null);
                        if(helper) support.getMethod("emptyEnchantmentsHelper",Class.class,Runnable.class).invoke(null,
                            CustodyEnchantmentsProbe.class,(Runnable)()->nativeEnchantmentsCommit(f,node,prior));
                        else nativeEnchantmentsCommit(f,node,prior);
                        support.getMethod("requireLost").invoke(null);
                        log(plugin,support,i+"-"+f.getName()+(helper?"-helper":"-external"));
                        support.getMethod("disarm").invoke(null);
                        Object after=f.get(node);
                        require(f.getType().isPrimitive()?Objects.equals(prior,after):prior==after,"original alias changed"); cases++;
                    }
                }
        }
        require(cases==34 && inaccessibleCaptures==1,"partial native field/path census differs: "
            +cases+" inaccessible="+inaccessibleCaptures);
        require(components.get(item)==originalComponents && prototype.get(originalComponents)==originalPrototype
            && get.invoke(item,key)==value,"original item/prototype/default replaced");
        Object[] retained=(Object[])support.getMethod("acquireEmptyEnchantments",Object.class).invoke(null,value);
        for(int i=0;i<nodes.length;i++) require(nodes[i]==retained[i],"original closure replaced");
        support.getMethod("arm").invoke(null); support.getMethod("requireHeld").invoke(null);
        log(plugin,support,"original-stack-prototype-and-closure-retained"); support.getMethod("disarm").invoke(null);
    }
    private static void nativeEnchantmentsCommit(Field field,Object owner,Object value) {
        try {
            if(field==null) { boolean[] array=(boolean[])owner; array[0]=array[0]; }
            else field.set(owner,value);
        } catch(IllegalAccessException denied) {
            if(!owner.getClass().isHidden()) throw new AssertionError(denied);
        }
    }
    private static Field field(Class<?> owner,String name) throws Exception {
        Field f=owner.getDeclaredField(name); f.setAccessible(true); return f;
    }
    private static void log(Plugin plugin,Class<?> support,String operation) throws Exception {
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-enchantments="+operation+" "+support.getMethod("result").invoke(null));
    }
    private static void require(boolean value,String message) { if(!value)throw new AssertionError(message); }
}
