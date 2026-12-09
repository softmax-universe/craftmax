package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Default server translation-table dependency, NOT complete text/item custody.
 * Read only inside the complete binder's single bindAndAcquire supplier. The
 * exact Language implementation and its bootstrap MapN storage are fixed: even
 * equal stores under helper authority revoke. No arbitrary map callbacks run.
 * String value/coder/cache/backing and runtime interpretation fields are fixed
 * in the SAME plan. This does not qualify rendered caches or visual-order code. */
final class PaperLanguagePlan {
    private final Class<?> language, implementation, mapType;
    private final Field instance, capture, table, size;
    private final int maxSlots, maxProbes;
    private final JdkStringPlan strings;

    PaperLanguagePlan(ClassLoader loader, int maxSlots, int maxProbes) throws ReflectiveOperationException {
        this(loader,maxSlots,maxProbes,16_777_216);
    }
    PaperLanguagePlan(ClassLoader loader, int maxSlots, int maxProbes, int maxStringBytes) throws ReflectiveOperationException {
        if (maxSlots <= 0 || maxProbes <= 0) throw new IllegalArgumentException("positive translation bounds required");
        this.maxSlots = maxSlots; this.maxProbes = maxProbes;
        strings = new JdkStringPlan(maxSlots,maxStringBytes);
        language = pin(loader,"net.minecraft.locale.Language","1183c3611eb61c6530447c0696cea1fe7d2071c11ebf4435ac6945aa6fb33c2c");
        implementation = pin(loader,"net.minecraft.locale.Language$1","43647292ab86c351f3dbf1aab5268763a3f229b3057ea650f0a5f6ad8992948c");
        if (implementation.getSuperclass() != language)
            throw new IllegalArgumentException("unsupported default language ancestry");
        instance = language.getDeclaredField("instance");
        if (instance.getType() != language || !Modifier.isStatic(instance.getModifiers()) || !instance.trySetAccessible())
            throw new IllegalArgumentException("unsupported active language field");
        capture = field(implementation,"val$map1",Map.class);
        mapType = Class.forName("java.util.ImmutableCollections$MapN",false,null);
        if (Runtime.version().feature() != 21 || mapType.getClassLoader() != null || mapType.getModule() != Object.class.getModule())
            throw new IllegalArgumentException("unsupported bootstrap translation storage runtime");
        table = field(mapType,"table",Object[].class); size = field(mapType,"size",int.class);
    }

    BindingPlan read(Set<Resource> consumers) {
        Set<Resource> resources = Set.copyOf(consumers);
        if (resources.isEmpty()) throw new IllegalArgumentException("translation dependency needs consumers");
        Object active = get(instance,null);
        exact(active,implementation);
        Object map = get(capture,active);
        exact(map,mapType);
        Object raw = get(table,map);
        exact(raw,Object[].class);
        Object[] slots = (Object[])raw;
        int count = (Integer)get(size,map);
        // JDK21 MapN allocates exactly four slots per entry. Restrict this
        // profile to nonempty multi-entry maps (the real default language).
        if (count < 2 || slots.length > maxSlots || (long)count * 4 != slots.length)
            throw new IllegalArgumentException("unsupported translation table capacity/count");
        int actual = 0;
        for (int i=0;i<slots.length;i+=2) {
            if (slots[i] == null) {
                if (slots[i+1] != null) throw new IllegalArgumentException("translation value in spare slot");
            } else {
                exact(slots[i],String.class); exact(slots[i+1],String.class); actual++;
            }
        }
        if (actual != count) throw new IllegalArgumentException("translation table size disagrees");
        String[] text = new String[actual*2];
        for (int i=0, at=0;i<slots.length;i+=2) if (slots[i]!=null) {
            text[at++]=(String)slots[i]; text[at++]=(String)slots[i+1];
        }
        // Validate backing/coder/hash consistency BEFORE hashCode/equals are
        // used to check lookup placement. A forged nonzero cache cannot bless
        // an otherwise unreachable native entry. No roots publish on refusal.
        BindingPlan interpretation = strings.read(text,resources);
        // Validate actual native lookup placement, including wraparound and
        // duplicate equal keys, not merely a bag of key/value pairs. Only exact
        // bootstrap Strings and their interpretation were validated above;
        // no caller-defined callbacks.
        int probes = 0;
        for (int i=0;i<slots.length;i+=2) if (slots[i] != null) {
            String key = (String)slots[i];
            int at = Math.floorMod(key.hashCode(),slots.length/2)*2;
            while (true) {
                if (++probes > maxProbes) throw new IllegalArgumentException("translation probe bound exceeded");
                Object found = slots[at];
                if (found == null || key.equals(found)) {
                    if (at != i) throw new IllegalArgumentException("translation lookup placement/duplicate disagrees");
                    break;
                }
                at += 2; if (at == slots.length) at = 0;
            }
        }
        List<BindingPlan.Edge> edges = new ArrayList<>(interpretation.edges());
        edges.addAll(List.of(
            new BindingPlan.Edge(language,instance,resources,null),
            new BindingPlan.Edge(active,capture,resources,null)));
        List<BindingPlan.FixedStorage> fixed = new ArrayList<>();
        fixed.add(new BindingPlan.FixedStorage(map,resources));
        fixed.add(new BindingPlan.FixedStorage(slots,resources));
        fixed.addAll(interpretation.fixedStorage());
        return new BindingPlan(List.of(),edges,fixed);
    }

    private static Class<?> pin(ClassLoader loader,String name,String hash) throws ClassNotFoundException {
        Class<?> type = Class.forName(name,false,loader); NativeInputs.verify(type,hash); return type;
    }
    private static Field field(Class<?> owner,String name,Class<?> type) throws ReflectiveOperationException {
        Field field = owner.getDeclaredField(name);
        if (field.getType() != type || Modifier.isStatic(field.getModifiers()) || !field.trySetAccessible())
            throw new IllegalArgumentException("unsupported translation field: "+field);
        return field;
    }
    private static Object get(Field field,Object owner) {
        try { return field.get(owner); }
        catch (IllegalAccessException e) { throw new IllegalStateException("translation storage inaccessible",e); }
    }
    private static void exact(Object value,Class<?> type) {
        if (value == null || value.getClass() != type)
            throw new IllegalArgumentException("exact translation storage required: "+type.getName());
    }
}
