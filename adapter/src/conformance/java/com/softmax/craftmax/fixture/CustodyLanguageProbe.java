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
    }
    private static void nativeTranslationCommit(Field field,Object owner,Object value) {
        try {
            if(field==null) { Object[] slots=(Object[])owner; int index=(Integer)value; slots[index]=slots[index]; }
            else field.set(owner,value);
        }
        catch(ReflectiveOperationException e){throw new IllegalStateException(e);}
    }
    private static void require(boolean condition,String message){if(!condition)throw new AssertionError(message);}
    private static void log(Plugin plugin,Class<?> support,String operation) throws Exception {
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-language="+operation+" "+support.getMethod("result").invoke(null));
    }
}
