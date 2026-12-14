package com.softmax.craftmax.fixture;

import java.lang.reflect.*;
import java.util.*;
import org.bukkit.plugin.Plugin;

/** Actual original model dependencies only, on an explicitly partial TEST ledger.
 * No prototype stripping, operator command, production grant or deployment. */
final class CustodyResourceLocationProbe {
    static void run(Plugin plugin,ClassLoader loader,Class<?> support) throws Exception {
        Class<?> items=Class.forName("net.minecraft.world.item.Items",true,loader);
        Class<?> types=Class.forName("net.minecraft.core.component.DataComponents",true,loader);
        Class<?> type=Class.forName("net.minecraft.core.component.DataComponentType",true,loader);
        Object key=types.getField("ITEM_MODEL").get(null);
        Field[] strings=(Field[])support.getMethod("languageStringFields").invoke(null);
        for(String name:List.of("STONE","DIRT","COBBLESTONE","OAK_PLANKS")) {
            Object item=items.getField(name).get(null);
            Object stack=item.getClass().getMethod("getDefaultInstance").invoke(item);
            Method get=stack.getClass().getMethod("get",type);
            Object model=get.invoke(stack,key);
            require(model!=null,"ordinary model missing");
            Field components=field(stack.getClass(),"components"); Object originalComponents=components.get(stack);
            Field prototype=field(originalComponents.getClass(),"prototype"); Object originalPrototype=prototype.get(originalComponents);
            Field namespace=field(model.getClass(),"namespace"), path=field(model.getClass(),"path");
            String ns=(String)namespace.get(model), value=(String)path.get(model);
            byte[] nsBytes=(byte[])strings[0].get(ns), pathBytes=(byte[])strings[0].get(value);
            support.getMethod("acquireResourceLocations",Object[].class).invoke(null,(Object)new Object[]{model});
            support.getMethod("arm").invoke(null);
            require(model.getClass().getMethod("getNamespace").invoke(model).equals("minecraft"),"namespace reader");
            require(model.getClass().getMethod("getPath").invoke(model).equals(name.toLowerCase(Locale.ROOT)),"model reader");
            model.hashCode(); ns.hashCode(); value.hashCode();
            byte[] unrelated={1}; unrelated[0]=unrelated[0];
            support.getMethod("requireHeld").invoke(null); log(plugin,support,name+"-original-readers-and-unrelated-held");
            support.getMethod("disarm").invoke(null);
            Field[] fields={namespace,path,strings[2],strings[1],null,null};
            Object[] owners={model,model,value,value,nsBytes,pathBytes};
            String[] labels={"namespace","path","path-hash","path-coder","namespace-bytes","path-bytes"};
            for(int i=0;i<fields.length;i++) for(boolean helper:List.of(false,true)) {
                Field f=fields[i]; Object owner=owners[i], data=f==null?null:f.get(owner);
                support.getMethod("arm").invoke(null);
                if(helper) support.getMethod("resourceLocationHelper",Class.class,Runnable.class).invoke(null,
                    CustodyResourceLocationProbe.class,(Runnable)()->nativeLocationCommit(f,owner,data));
                else nativeLocationCommit(f,owner,data);
                support.getMethod("requireLost").invoke(null);
                log(plugin,support,name+"-"+labels[i]+(helper?"-helper-denied":"-identical"));
                support.getMethod("disarm").invoke(null);
            }
            require(components.get(stack)==originalComponents && prototype.get(originalComponents)==originalPrototype && get.invoke(stack,key)==model,
                "ordinary prototype/model replaced");
            require(namespace.get(model)==ns && path.get(model)==value && strings[0].get(ns)==nsBytes && strings[0].get(value)==pathBytes,
                "original model inner storage replaced");
            support.getMethod("arm").invoke(null); support.getMethod("requireHeld").invoke(null);
            log(plugin,support,name+"-original-prototype-and-storage-retained"); support.getMethod("disarm").invoke(null);
        }
    }
    private static void nativeLocationCommit(Field field,Object owner,Object value) {
        try {
            if(field==null) { byte[] bytes=(byte[])owner; bytes[0]=bytes[0]; }
            else field.set(owner,value);
        } catch(IllegalAccessException failure) { throw new AssertionError(failure); }
    }
    private static Field field(Class<?> owner,String name) throws Exception { Field f=owner.getDeclaredField(name); f.setAccessible(true); return f; }
    private static void log(Plugin plugin,Class<?> support,String operation) throws Exception {
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-resource-location="+operation+" "+support.getMethod("result").invoke(null));
    }
    private static void require(boolean condition,String message) { if(!condition)throw new AssertionError(message); }
}
