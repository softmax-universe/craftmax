package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Original vanilla rarity/color interpretation, not full ordinary-stack support.
 * All instance and inherited enum storage, boxed color, String caches and full
 * backing arrays are FIXED. No helper permit may mutate them. Global static
 * codecs and enum lookup registries are outside this per-value closure, as are
 * the item registry constants in PaperItemGraph. No supplied reader is invoked.
 */
final class PaperRarityPlan {
    private final Class<?> rarity, color;
    private final List<Field> rarityText, colorText;
    private final Field rarityColor, colorValue;
    private final JdkStringPlan strings;
    private final int maxValues;

    PaperRarityPlan(ClassLoader loader,int maxValues,int maxBytes) throws ReflectiveOperationException {
        if(maxValues<=0 || maxValues>Integer.MAX_VALUE/5)
            throw new IllegalArgumentException("positive bounded rarity count required");
        this.maxValues=maxValues;
        rarity=pin(loader,"net.minecraft.world.item.Rarity","6b88318c91ef067b25df81838a2ab4c7a27b17fd30c903e5e601f63f95cb82ea");
        color=pin(loader,"net.minecraft.ChatFormatting","0aa274c614256b76724466c9ee24840741f82cc0684df4a8d4630abcdaff5351");
        if(rarity.getSuperclass()!=Enum.class || color.getSuperclass()!=Enum.class)
            throw new IllegalArgumentException("exact enum ancestry required");
        Field enumName=field(Enum.class,"name",String.class);
        field(Enum.class,"ordinal",int.class);
        rarityText=List.of(field(rarity,"name",String.class),enumName);
        colorText=List.of(field(color,"name",String.class),field(color,"toString",String.class),enumName);
        rarityColor=field(rarity,"color",color); colorValue=field(color,"color",Integer.class);
        field(rarity,"id",int.class); field(color,"id",int.class);
        field(color,"code",char.class); field(color,"isFormat",boolean.class);
        strings=new JdkStringPlan(maxValues*5,maxBytes);
    }
    boolean accepts(Object value) { return value!=null && value.getClass()==rarity; }
    Class<?> rarityType() { return rarity; }
    BindingPlan read(Collection<?> values,Set<Resource> consumers) {
        Set<Resource> resources=Set.copyOf(consumers);
        if(resources.isEmpty()) throw new IllegalArgumentException("rarity needs consumers");
        List<BindingPlan.FixedStorage> fixed=new ArrayList<>();
        List<String> text=new ArrayList<>();
        Set<Object> seen=Collections.newSetFromMap(new IdentityHashMap<>());
        int count=0;
        for(Object value:values) {
            if(++count>maxValues) throw new IllegalArgumentException("rarity input bound exceeded");
            if(!accepts(value)) throw new IllegalArgumentException("exact rarity required");
            if(!seen.add(value)) continue;
            fixed.add(new BindingPlan.FixedStorage(value,resources));
            addText(value,rarityText,text);
            Object formatting=get(rarityColor,value);
            if(formatting==null || formatting.getClass()!=color) throw new IllegalArgumentException("exact rarity color required");
            if(seen.add(formatting)) {
                fixed.add(new BindingPlan.FixedStorage(formatting,resources));
                addText(formatting,colorText,text);
                Object rgb=get(colorValue,formatting);
                if(rgb==null || rgb.getClass()!=Integer.class) throw new IllegalArgumentException("color value required");
                // Integer.value is mutable through reflection/Unsafe too. Do not
                // treat this boxed interpretation datum as an untracked leaf.
                if(seen.add(rgb)) fixed.add(new BindingPlan.FixedStorage(rgb,resources));
            }
        }
        if(fixed.isEmpty()) throw new IllegalArgumentException("rarity plan needs roots");
        BindingPlan interpretation=strings.read(text.toArray(String[]::new),resources);
        fixed.addAll(interpretation.fixedStorage());
        return new BindingPlan(List.of(),interpretation.edges(),fixed);
    }
    private static void addText(Object value,List<Field> fields,List<String> text) {
        for(Field f:fields) {
            Object s=get(f,value);
            if(s==null || s.getClass()!=String.class) throw new IllegalArgumentException("rarity text required");
            text.add((String)s);
        }
    }
    private static Class<?> pin(ClassLoader loader,String name,String hash) throws ClassNotFoundException {
        Class<?> type=Class.forName(name,false,loader); NativeInputs.verify(type,hash); return type;
    }
    private static Field field(Class<?> owner,String name,Class<?> type) throws ReflectiveOperationException {
        Field f=owner.getDeclaredField(name);
        if(f.getType()!=type || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported rarity field: "+f);
        return f;
    }
    private static Object get(Field f,Object value) {
        try { return f.get(value); }
        catch(IllegalAccessException e) { throw new IllegalStateException("rarity storage inaccessible",e); }
    }
}
