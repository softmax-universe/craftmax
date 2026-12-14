package com.softmax.craftmax.fixture;

import java.lang.reflect.*;
import java.util.*;
import org.bukkit.plugin.Plugin;

/** Original rarity/color closure only, not nonempty item or writer admission. */
final class CustodyRarityProbe {
    static void run(Plugin plugin,ClassLoader loader,Class<?> support) throws Exception {
        Class<?> type=Class.forName("net.minecraft.world.item.Rarity",true,loader);
        Field[] stringFields=(Field[])support.getMethod("languageStringFields").invoke(null);
        Field[] jdk=(Field[])support.getMethod("rarityJdkFields").invoke(null);
        Field enumName=jdk[0],ordinal=jdk[1];
        for(String name:List.of("COMMON","UNCOMMON","RARE","EPIC")) {
            Object rarity=type.getField(name).get(null);
            Field colorField=field(type,"color"); Object color=colorField.get(rarity);
            Field rgbField=field(color.getClass(),"color"); Object rgb=rgbField.get(color);
            List<Field> fields=new ArrayList<>(); List<Object> owners=new ArrayList<>(); List<String> labels=new ArrayList<>();
            for(Object value:List.of(rarity,color)) {
                String prefix=value==rarity?"rarity":"color";
                for(Field f:value.getClass().getDeclaredFields()) if(!Modifier.isStatic(f.getModifiers())) {
                    f.setAccessible(true); fields.add(f); owners.add(value); labels.add(prefix+"-"+f.getName());
                }
                for(Field f:List.of(enumName,ordinal)) { fields.add(f);owners.add(value);labels.add(prefix+"-enum-"+f.getName()); }
            }
            fields.add(jdk[2]);owners.add(rgb);labels.add("rgb-value");
            for(Object value:List.of(rarity,color)) for(Field f:List.of(enumName,field(value.getClass(),"name"))) {
                String text=(String)f.get(value); Object bytes=stringFields[0].get(text);
                fields.add(null); owners.add(bytes); labels.add((value==rarity?"rarity":"color")+"-"+(f==enumName?"enum":"own")+"-bytes");
            }
            String display=(String)field(color.getClass(),"toString").get(color);
            fields.add(null);owners.add(stringFields[0].get(display));labels.add("color-display-bytes");
            support.getMethod("acquireRarities",Object[].class).invoke(null,(Object)new Object[]{rarity});
            support.getMethod("arm").invoke(null);
            require(type.getMethod("getSerializedName").invoke(rarity).equals(name.toLowerCase(Locale.ROOT)),"rarity reader");
            color.getClass().getMethod("getColor").invoke(color); rarity.hashCode(); display.hashCode();
            byte[] detached={1};detached[0]=detached[0];
            support.getMethod("requireHeld").invoke(null);log(plugin,support,name+"-original-readers-and-unrelated-held");
            support.getMethod("disarm").invoke(null);
            for(int i=0;i<fields.size();i++) for(boolean helper:List.of(false,true)) {
                Field f=fields.get(i); Object owner=owners.get(i),data=f==null?null:f.get(owner);
                support.getMethod("arm").invoke(null);
                if(helper) support.getMethod("rarityHelper",Class.class,Runnable.class).invoke(null,
                    CustodyRarityProbe.class,(Runnable)()->nativeRarityCommit(f,owner,data));
                else nativeRarityCommit(f,owner,data);
                support.getMethod("requireLost").invoke(null);
                log(plugin,support,name+"-"+labels.get(i)+(helper?"-helper-denied":"-identical"));
                support.getMethod("disarm").invoke(null);
            }
            require(colorField.get(rarity)==color && rgbField.get(color)==rgb,"rarity interpretation replaced");
        }
    }
    private static void nativeRarityCommit(Field f,Object owner,Object value) {
        try { if(f==null) { byte[] bytes=(byte[])owner; bytes[0]=bytes[0]; } else f.set(owner,value); }
        catch(IllegalAccessException failure) { throw new AssertionError(failure); }
    }
    private static Field field(Class<?> type,String name) throws Exception { Field f=type.getDeclaredField(name);f.setAccessible(true);return f; }
    private static void log(Plugin plugin,Class<?> support,String operation) throws Exception {
        plugin.getLogger().info("CUSTODY_EVENT_PROBE native-rarity="+operation+" "+support.getMethod("result").invoke(null));
    }
    private static void require(boolean valid,String message) { if(!valid)throw new AssertionError(message); }
}
