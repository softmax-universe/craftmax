package com.softmax.craftmax.fixture;

import java.lang.reflect.*;
import java.util.*;
import org.bukkit.plugin.Plugin;

/** Disposable native TEST-ledger default-language proof; never an operator tool. */
final class CustodyLanguageProbe {
    static void run(Plugin plugin,Class<?> language,Class<?> support) throws Exception {
        Object active=language.getMethod("getInstance").invoke(null);
        require(active.getClass().getName().equals("net.minecraft.locale.Language$1"),"not default language");
        Field capture=active.getClass().getDeclaredField("val$map1"); capture.setAccessible(true);
        Object map=capture.get(active);
        require(map.getClass().getName().equals("java.util.ImmutableCollections$MapN"),"not bootstrap MapN");
        Field[] fields=(Field[])support.getMethod("languageTableFields",Object.class).invoke(null,map);
        Field table=fields[0], size=fields[1];
        Object[] slots=(Object[])table.get(map), snapshot=slots.clone();
        int count=size.getInt(map), occupied=-1, spare=-1;
        for(int i=0;i<slots.length;i+=2) {
            if(slots[i]!=null && occupied<0)occupied=i;
            if(slots[i]==null && spare<0)spare=i;
        }
        require(occupied>=0 && spare>=0,"missing native slot controls");
        plugin.getLogger().info("CUSTODY_EVENT_PROBE language-layout implementation="+active.getClass().getName()
            +" map="+map.getClass().getName()+" count="+count+" slots="+slots.length);
        Method acquire=support.getMethod("acquireLanguage",Class.class);
        acquire.invoke(null,language);
        String key=(String)slots[occupied], value=(String)slots[occupied+1];
        require(value.equals(language.getMethod("getOrDefault",String.class).invoke(active,key)),"native translation lookup disagrees");
        require(Boolean.TRUE.equals(language.getMethod("has",String.class).invoke(active,key)),"native translation key absent");
        Object[] unrelated={1}; unrelated[0]=unrelated[0];
        support.getMethod("requireHeld").invoke(null);
        log(plugin,support,"actual-lookup-and-unrelated-held"); support.getMethod("disarm").invoke(null);
        final int used=occupied, empty=spare;
        for(String operation:List.of("identical-capture","identical-map-table","identical-map-size","identical-occupied-slot","identical-spare-slot",
                "helper-capture-denied","helper-map-table-denied","helper-map-size-denied","helper-occupied-slot-denied","helper-spare-slot-denied")) {
            acquire.invoke(null,language);
            switch(operation) {
                case "identical-capture" -> capture.set(active,map);
                case "identical-map-table" -> table.set(map,slots);
                case "identical-map-size" -> size.setInt(map,count);
                case "identical-occupied-slot" -> slots[occupied]=slots[occupied];
                case "identical-spare-slot" -> slots[spare]=slots[spare];
                case "helper-capture-denied" -> support.getMethod("languageTableHelper",Class.class,Runnable.class).invoke(null,
                    CustodyLanguageProbe.class,(Runnable)()->nativeTranslationCommit(capture,active,map));
                case "helper-map-table-denied" -> support.getMethod("languageTableHelper",Class.class,Runnable.class).invoke(null,
                    CustodyLanguageProbe.class,(Runnable)()->nativeTranslationCommit(table,map,slots));
                case "helper-map-size-denied" -> support.getMethod("languageTableHelper",Class.class,Runnable.class).invoke(null,
                    CustodyLanguageProbe.class,(Runnable)()->nativeTranslationCommit(size,map,count));
                case "helper-occupied-slot-denied" -> support.getMethod("languageTableHelper",Class.class,Runnable.class).invoke(null,
                    CustodyLanguageProbe.class,(Runnable)()->nativeTranslationCommit(null,slots,used));
                case "helper-spare-slot-denied" -> support.getMethod("languageTableHelper",Class.class,Runnable.class).invoke(null,
                    CustodyLanguageProbe.class,(Runnable)()->nativeTranslationCommit(null,slots,empty));
                default -> throw new AssertionError(operation);
            }
            support.getMethod("requireLost").invoke(null); log(plugin,support,operation);
            require(capture.get(active)==map && table.get(map)==slots && size.getInt(map)==count,"native identity changed");
            for(int i=0;i<slots.length;i++)require(slots[i]==snapshot[i],"native slot changed");
            support.getMethod("disarm").invoke(null);
        }
        stringStorage(plugin,language,support,slots,occupied);
    }
    private static void stringStorage(Plugin plugin,Class<?> language,Class<?> support,Object[] slots,int occupied) throws Exception {
        Field[] fields=(Field[])support.getMethod("languageStringFields").invoke(null);
        String key=(String)slots[occupied], value=(String)slots[occupied+1], wide=null;
        for(Object slot:slots) if(slot instanceof String s && fields[1].getByte(s)==1 && s.length()>0) { wide=s; break; }
        require(key.length()>0 && value.length()>0 && wide!=null,"missing native String encoding controls");
        Method acquire=support.getMethod("acquireLanguage",Class.class);
        acquire.invoke(null,language);
        for(String text:List.of(key,value,wide)) { text.hashCode(); text.length(); text.toCharArray(); }
        byte[] unrelated={1}; unrelated[0]=unrelated[0];
        support.getMethod("requireHeld").invoke(null); logString(plugin,support,"readers-and-unrelated-held");
        support.getMethod("disarm").invoke(null);
        for(int target=0;target<3;target++) {
            String text=List.of(key,value,wide).get(target);
            String label=List.of("key","value","utf16").get(target);
            byte[] bytes=(byte[])fields[0].get(text), snapshot=bytes.clone();
            for(int at=0;at<5;at++) for(boolean helper:List.of(false,true)) {
                acquire.invoke(null,language);
                Field f=at<4?fields[at]:null;
                Object owner=f==null?bytes:text, data=f==null?0:f.get(text);
                if(helper) support.getMethod("languageTableHelper",Class.class,Runnable.class).invoke(null,
                    CustodyLanguageProbe.class,(Runnable)()->nativeTranslationCommit(f,owner,data));
                else nativeTranslationCommit(f,owner,data);
                support.getMethod("requireLost").invoke(null);
                logString(plugin,support,label+"-"+(at<4?fields[at].getName():"bytes")+(helper?"-helper-denied":"-identical"));
                require(fields[0].get(text)==bytes && Arrays.equals(bytes,snapshot),"native String content/identity changed");
                support.getMethod("disarm").invoke(null);
            }
        }
    }
    private static void nativeTranslationCommit(Field field,Object owner,Object value) {
        try {
            if(field==null && owner instanceof byte[] bytes) { int index=(Integer)value; bytes[index]=bytes[index]; }
            else if(field==null) { Object[] slots=(Object[])owner; int index=(Integer)value; slots[index]=slots[index]; }
            else field.set(owner,value);
        }
        catch(ReflectiveOperationException e){throw new IllegalStateException(e);}
    }
    private static void require(boolean condition,String message){if(!condition)throw new AssertionError(message);}
    private static void logString(Plugin plugin,Class<?> support,String operation) throws Exception {
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-string="+operation+" "+support.getMethod("result").invoke(null));
    }
    private static void log(Plugin plugin,Class<?> support,String operation) throws Exception {
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-language="+operation+" "+support.getMethod("result").invoke(null));
    }
}
