package com.softmax.craftmax.fixture;

import java.lang.reflect.*;
import java.util.*;
import org.bukkit.plugin.Plugin;

/** Retains real ordinary stack/default identities. Partial TEST-ledger proof,
 * not complete item admission and never a production grant or operator command. */
final class CustodyEmptyComponentProbe {
    static void run(Plugin plugin,Object item,Class<?> support) throws Exception {
        ClassLoader loader=item.getClass().getClassLoader();
        Class<?> types=Class.forName("net.minecraft.core.component.DataComponents",true,loader);
        Class<?> type=Class.forName("net.minecraft.core.component.DataComponentType",true,loader);
        Method get=item.getClass().getMethod("get",type);
        Object attributeKey=types.getField("ATTRIBUTE_MODIFIERS").get(null), tooltipKey=types.getField("TOOLTIP_DISPLAY").get(null);
        Object attributes=get.invoke(item,attributeKey), tooltip=get.invoke(item,tooltipKey);
        require(attributes!=null && tooltip!=null,"ordinary defaults missing");
        Field components=item.getClass().getDeclaredField("components"); components.setAccessible(true);
        Object originalComponents=components.get(item);
        Field prototype=originalComponents.getClass().getDeclaredField("prototype"); prototype.setAccessible(true);
        Object originalPrototype=prototype.get(originalComponents);
        require(originalPrototype!=null,"normal prototype missing");
        Field[] fields=(Field[])support.getMethod("emptyComponentFields",Object.class,Object.class).invoke(null,attributes,tooltip);
        Object list=fields[0].get(attributes), hidden=fields[1].get(tooltip);
        Object[] backing=(Object[])fields[3].get(list);
        require(backing.length==0 && !fields[4].getBoolean(list),"not original empty ListN");
        support.getMethod("acquireEmptyComponents",Object[].class).invoke(null,(Object)new Object[]{attributes,tooltip});
        support.getMethod("arm").invoke(null);
        require(((List<?>)list).isEmpty() && ((Set<?>)hidden).isEmpty(),"empty default reader disagrees");
        require(attributes.getClass().getMethod("modifiers").invoke(attributes)==list,"attribute reader identity");
        require(tooltip.getClass().getMethod("hiddenComponents").invoke(tooltip)==hidden,"tooltip reader identity");
        require((Boolean)tooltip.getClass().getMethod("shows",type).invoke(tooltip,attributeKey),"default tooltip does not show attributes");
        byte[] unrelated={1}; unrelated[0]=unrelated[0];
        support.getMethod("requireHeld").invoke(null); log(plugin,support,"original-readers-and-unrelated-held");
        support.getMethod("disarm").invoke(null);
        Object[] owners={attributes,tooltip,tooltip,list,list};
        for(int i=0;i<fields.length;i++) for(boolean helper:List.of(false,true)) {
            Field f=fields[i]; Object owner=owners[i], value=f.get(owner);
            support.getMethod("arm").invoke(null);
            if(helper) support.getMethod("emptyComponentHelper",Class.class,Runnable.class).invoke(null,
                CustodyEmptyComponentProbe.class,(Runnable)()->nativeEmptyCommit(f,owner,value));
            else nativeEmptyCommit(f,owner,value);
            support.getMethod("requireLost").invoke(null);
            log(plugin,support,f.getName()+(helper?"-helper-denied":"-identical"));
            require(Objects.equals(f.get(owner),value),"empty-default field changed");
            support.getMethod("disarm").invoke(null);
        }
        for(boolean helper:List.of(false,true)) {
            support.getMethod("arm").invoke(null);
            if(helper) support.getMethod("emptyComponentHelper",Class.class,Runnable.class).invoke(null,
                CustodyEmptyComponentProbe.class,(Runnable)()->nativeEmptyCommit(null,backing,null));
            else nativeEmptyCommit(null,backing,null);
            support.getMethod("requireLost").invoke(null);
            log(plugin,support,helper?"backing-zero-bulk-helper-denied":"backing-zero-bulk-identical");
            support.getMethod("disarm").invoke(null);
        }
        support.getMethod("arm").invoke(null);
        boolean denied=false;
        try { ((Set<?>)hidden).remove(new Object()); }
        catch(UnsupportedOperationException expected) { denied=true; }
        require(denied,"native immutable-set remove unexpectedly succeeded");
        // Even a JVM/library-denied no-content write attempt must revoke.
        support.getMethod("requireLost").invoke(null); log(plugin,support,"empty-set-remove-attempt");
        support.getMethod("disarm").invoke(null);
        require(components.get(item)==originalComponents && prototype.get(originalComponents)==originalPrototype,
            "ordinary prototype was replaced");
        require(get.invoke(item,attributeKey)==attributes && get.invoke(item,tooltipKey)==tooltip,
            "ordinary default replaced");
        require(fields[0].get(attributes)==list && fields[1].get(tooltip)==hidden && fields[3].get(list)==backing,
            "original inner storage replaced");
        support.getMethod("arm").invoke(null); support.getMethod("requireHeld").invoke(null);
        log(plugin,support,"original-prototype-and-storage-retained"); support.getMethod("disarm").invoke(null);
    }
    private static void nativeEmptyCommit(Field field,Object owner,Object value) {
        try {
            if(field==null) System.arraycopy(new Object[0],0,owner,0,0);
            else field.set(owner,value);
        } catch(IllegalAccessException denied) {
            // Actual record fields are denied by the JVM. The attempted store
            // must STILL lose before this exception, including helper authority.
            if(!owner.getClass().isRecord()) throw new AssertionError(denied);
        }
    }
    private static void log(Plugin plugin,Class<?> support,String operation) throws Exception {
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-empty-component="+operation+" "+support.getMethod("result").invoke(null));
    }
    private static void require(boolean condition,String message) { if(!condition)throw new AssertionError(message); }
}
