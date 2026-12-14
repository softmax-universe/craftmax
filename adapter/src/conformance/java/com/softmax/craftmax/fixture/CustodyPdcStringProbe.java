package com.softmax.craftmax.fixture;

import java.lang.reflect.*;
import java.util.*;
import org.bukkit.NamespacedKey;
import org.bukkit.persistence.*;
import org.bukkit.plugin.Plugin;

/** Actual PDC StringTag/key storage under the partial TEST ledger. Never an
 * operator command, normal-item qualification or production grant. */
final class CustodyPdcStringProbe {
    static void run(Plugin plugin,PersistentDataContainer pdc,Class<?> support) throws Exception {
        NamespacedKey address=new NamespacedKey(plugin,"custody_string_probe");
        String original=new String("native-\u4e16-string".toCharArray());
        pdc.set(address,PersistentDataType.STRING,original);
        support.getMethod("bindPdc",Object.class).invoke(null,pdc);
        Map<?,?> tags=(Map<?,?>)pdc.getClass().getMethod("getRaw").invoke(pdc);
        String key=null;
        for(Object candidate:tags.keySet()) if(address.toString().equals(candidate)) { key=(String)candidate; break; }
        require(key!=null,"missing actual PDC String key");
        Object tag=tags.get(key);
        require(tag.getClass().getName().equals("net.minecraft.nbt.StringTag"),"unexpected PDC tag");
        Field data=tag.getClass().getDeclaredField("value"); data.setAccessible(true);
        String text=(String)data.get(tag);
        require(text==original,"PDC StringTag did not retain supplied String");
        Field[] fields=(Field[])support.getMethod("languageStringFields").invoke(null);
        support.getMethod("arm").invoke(null);
        require(original.equals(pdc.get(address,PersistentDataType.STRING)),"PDC String reader disagrees");
        for(String s:List.of(key,text)) { s.hashCode(); s.length(); s.toCharArray(); }
        byte[] unrelated={1}; unrelated[0]=unrelated[0];
        support.getMethod("requireHeld").invoke(null); log(plugin,support,"readers-and-unrelated-held");
        support.getMethod("disarm").invoke(null);
        for(int target=0;target<2;target++) {
            String s=target==0?key:text, label=target==0?"key":"value";
            byte[] bytes=(byte[])fields[0].get(s), snapshot=bytes.clone();
            for(int at=0;at<5;at++) for(boolean helper:List.of(false,true)) {
                support.getMethod("arm").invoke(null);
                Field f=at<4?fields[at]:null;
                Object owner=f==null?bytes:s, value=f==null?0:f.get(s);
                if(helper) support.getMethod("pdcStringAliasHelper",Class.class,Runnable.class).invoke(null,
                    CustodyPdcStringProbe.class,(Runnable)()->nativeStringCommit(f,owner,value));
                else nativeStringCommit(f,owner,value);
                support.getMethod("requireLost").invoke(null);
                log(plugin,support,label+"-"+(at<4?f.getName():"bytes")+(helper?"-helper-denied":"-identical"));
                require(fields[0].get(s)==bytes && Arrays.equals(bytes,snapshot),"PDC String storage changed");
                support.getMethod("disarm").invoke(null);
            }
        }
        support.getMethod("arm").invoke(null);
        boolean denied=false;
        try { data.set(tag,text); } catch(IllegalAccessException expected) { denied=true; }
        require(denied,"record component was unexpectedly reflectively writable");
        support.getMethod("requireLost").invoke(null);
        log(plugin,support,"tag-value-attempt-denied"); support.getMethod("disarm").invoke(null);
        String replacement=new String("replacement-\u4e16-string".toCharArray());
        support.getMethod("arm").invoke(null);
        support.getMethod("pdcStringHelper",Class.class,Class.class,Runnable.class).invoke(null,
            CustodyPdcStringProbe.class,pdc.getClass(),(Runnable)()->nativePdcStringCommit(pdc,address,replacement));
        support.getMethod("requireHeld").invoke(null); log(plugin,support,"helper-publication-and-stale-denial-held");
        support.getMethod("disarm").invoke(null);
        require(replacement.equals(pdc.get(address,PersistentDataType.STRING)),"helper String publication missing");
        for(String which:List.of("published-value-bytes","removed-old-value-bytes")) {
            String s=which.startsWith("published")?replacement:text;
            byte[] bytes=(byte[])fields[0].get(s);
            support.getMethod("arm").invoke(null); bytes[0]=bytes[0]; support.getMethod("requireLost").invoke(null);
            log(plugin,support,which); support.getMethod("disarm").invoke(null);
        }
        pdc.remove(address);
        byte[] keyBytes=(byte[])fields[0].get(key);
        support.getMethod("arm").invoke(null); keyBytes[0]=keyBytes[0]; support.getMethod("requireLost").invoke(null);
        log(plugin,support,"removed-key-bytes"); support.getMethod("disarm").invoke(null);
    }
    private static void nativePdcStringCommit(PersistentDataContainer pdc,NamespacedKey key,String value) {
        pdc.set(key,PersistentDataType.STRING,value);
    }
    private static void nativeStringCommit(Field field,Object owner,Object value) {
        try {
            if(field==null) { byte[] bytes=(byte[])owner; bytes[0]=bytes[0]; }
            else field.set(owner,value);
        } catch(ReflectiveOperationException e) { throw new IllegalStateException(e); }
    }
    private static void require(boolean condition,String message) { if(!condition)throw new AssertionError(message); }
    private static void log(Plugin plugin,Class<?> support,String operation) throws Exception {
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-pdc-string="+operation+" "+support.getMethod("result").invoke(null));
    }
}
