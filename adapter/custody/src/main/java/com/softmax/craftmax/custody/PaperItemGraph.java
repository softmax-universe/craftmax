package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.security.*;
import java.util.*;

/** Narrow pinned Paper 1.21.8 item-storage binder building block, NOT writer
 * qualification. Registry Item/type identities are scoped external constants;
 * their global registries are expressly outside this closure. Unknown component
 * keys, values, prototypes, subclasses and non-null entity/Bukkit backreferences
 * fail closed. In particular this slice does NOT admit rendered/warm item names
 * or nonempty enchantments. Cold argument-free names and
 * empty attribute/tooltip/enchantment values now
 * compose fixed original storage, not arbitrary nonempty components. A supported
 * plain item has only the keys below (or an empty prototype), optionally custom_data.
 * Invoke only under the binder's stable read/write boundary. */
final class PaperItemGraph implements NativeGraph.Reader {
    private final Map<Class<?>, List<Field>> fields = new IdentityHashMap<>();
    private final Set<Object> items = Collections.newSetFromMap(new IdentityHashMap<>());
    private final Map<Object, Class<?>> componentValues = new IdentityHashMap<>();
    private final Map<Object, String> componentNames = new IdentityHashMap<>();
    private final Set<Class<?>> componentMaps = Collections.newSetFromMap(new IdentityHashMap<>());
    private final PinnedFastutilGraph fastutil;
    private final PaperPdcGraph nbt;
    private final PaperEmptyComponentPlan emptyComponents;
    private final PaperEmptyEnchantmentsPlan enchantments;
    private final PaperResourceLocationPlan resourceLocations;
    private final PaperRarityPlan rarities;
    private final ClassLoader loader;
    private final Class<?> nameType;
    private PaperItemNamePlan names;
    private final PaperContainerGraph containers;
    private final JdkStorageGraph jdk;
    private final Class<?> stack, patched, simple, empty, custom, slot, emptyPatch;
    private final Field emptyDefault;
    private final Field enumVals, enumKeyType, optionalValue;
    private final List<Field> enumViews;
    private final int maxChildren;

    PaperItemGraph(ClassLoader loader, int maxChildren) throws ReflectiveOperationException, IOException, NoSuchAlgorithmException {
        if (maxChildren <= 0) throw new IllegalArgumentException("positive child bound required");
        this.maxChildren = maxChildren;
        this.loader = loader;
        nameType = pin(loader,"net.minecraft.network.chat.MutableComponent","8c831cffe0a13532ed9ea3572ca8749a869438bb2696a52bab3b566acdc80237");
        jdk = new JdkStorageGraph(maxChildren);
        fastutil = new PinnedFastutilGraph(loader, maxChildren, true);
        emptyPatch = pin(loader, "it.unimi.dsi.fastutil.objects.Reference2ObjectMaps$EmptyMap", "8d5b43fa773c7371f28132c1435658e8a3442fd914676132dd09b3c07ba58445");
        Class<?> emptyFunction = pin(loader, "it.unimi.dsi.fastutil.objects.Reference2ObjectFunctions$EmptyFunction", "f8100c1852dec0f51784107c8ed66172fb137c663f6ea3a1f0b96df7d4b942a9");
        Class<?> refFunction = Class.forName("it.unimi.dsi.fastutil.objects.AbstractReference2ObjectFunction", false, loader);
        if (emptyPatch.getSuperclass() != emptyFunction || emptyFunction.getSuperclass() != refFunction)
            throw new IllegalArgumentException("unsupported empty reference map ancestry");
        emptyDefault = field(refFunction, "defRetValue", Object.class);
        componentMaps.add(Class.forName("it.unimi.dsi.fastutil.objects.Reference2ObjectOpenHashMap", false, loader));
        componentMaps.add(Class.forName("it.unimi.dsi.fastutil.objects.Reference2ObjectArrayMap", false, loader));
        nbt = new PaperPdcGraph(Class.forName("org.bukkit.craftbukkit.persistence.CraftPersistentDataContainer", false, loader), maxChildren);
        emptyComponents = new PaperEmptyComponentPlan(loader,maxChildren);
        enchantments = new PaperEmptyEnchantmentsPlan(loader,maxChildren);
        resourceLocations = new PaperResourceLocationPlan(loader,maxChildren,maxChildren);
        rarities = new PaperRarityPlan(loader,maxChildren,maxChildren);
        containers = new PaperContainerGraph(loader,maxChildren);
        Class<?> equipment = pin(loader, "net.minecraft.world.entity.EntityEquipment", "f1df75423be0246cfc58da34f54aaaf0263bb86a5be50f0f6f6a14c58deba01d");
        slot = pin(loader, "net.minecraft.world.entity.EquipmentSlot", "f71a05c5a8348fc0c069411687fcc4a10fc172ad8f70da50d9e13db002b6bb87");
        stack = pin(loader, "net.minecraft.world.item.ItemStack", "95a46c259489e6f827a969401ab19e3d77e729826c1597d9683720469fb75468");
        patched = pin(loader, "net.minecraft.core.component.PatchedDataComponentMap", "f0753413d3d5bd06391f83301a5be4bc191d80db99c1d241a7f60c7647931a03");
        simple = pin(loader, "net.minecraft.core.component.DataComponentMap$Builder$SimpleMap", "8b2aa35deda119de95ef5cf0b190c7e7baf2ec8e7ba03a02210b2cfddb392bf4");
        empty = pin(loader, "net.minecraft.core.component.DataComponentMap$1", "94d85368ddd7d9c97f2c2be9676e30fc1befb898875fc5940667720d0ad6f81c");
        custom = pin(loader, "net.minecraft.world.item.component.CustomData", "adcb94a87a1e31ecb837c2e75102588c5c82343ba59e79d2e98e65fa0047d8f1");
        Class<?> item = Class.forName("net.minecraft.world.item.Item", false, loader);
        Class<?> map = Class.forName("net.minecraft.core.component.DataComponentMap", false, loader);
        Class<?> ref = Class.forName("it.unimi.dsi.fastutil.objects.Reference2ObjectMap", false, loader);
        fields.put(equipment, List.of(field(equipment, "items", EnumMap.class)));
        // Primitive stores mutate the stack identity itself; validate their exact layout.
        field(stack, "count", int.class); field(stack, "popTime", int.class);
        fields.put(stack, List.of(field(stack, "item", item), field(stack, "components", patched),
            field(stack, "entityRepresentation", Class.forName("net.minecraft.world.entity.Entity", false, loader)),
            field(stack, "bukkitStack", Class.forName("org.bukkit.craftbukkit.inventory.CraftItemStack", false, loader))));
        fields.put(patched, List.of(field(patched, "prototype", map), field(patched, "patch", ref)));
        field(patched, "copyOnWrite", boolean.class);
        fields.put(simple, List.of(field(simple, "map", ref)));
        fields.put(empty, List.of());
        fields.put(custom, List.of(field(custom, "tag", Class.forName("net.minecraft.nbt.CompoundTag", false, loader))));
        enumVals = field(EnumMap.class, "vals", Object[].class);
        enumKeyType = field(EnumMap.class, "keyType", Class.class);
        enumViews = List.of(field(EnumMap.class, "entrySet", Set.class),
            field(AbstractMap.class, "keySet", Set.class), field(AbstractMap.class, "values", Collection.class));
        optionalValue = field(Optional.class, "value", Object.class);
        Class<?> constants = pin(loader, "net.minecraft.world.item.Items", "60651c717253393e1a26edadc6cf686787d0a7f9f51b01f08eb43b04176f552c");
        for (Field f : constants.getDeclaredFields()) {
            if (f.getType() == item && Modifier.isStatic(f.getModifiers()) && Modifier.isFinal(f.getModifiers())) {
                if (!f.trySetAccessible()) throw new IllegalArgumentException("inaccessible item constant");
                Object value = f.get(null);
                if (value == null) throw new IllegalArgumentException("uninitialized item constant");
                items.add(value);
            }
        }
        Class<?> types = pin(loader, "net.minecraft.core.component.DataComponents", "dafb9e21f66529fec0afae8fc243f0a9f30e74ce917e6b5f72685cccc95900b3");
        Class<?> type = Class.forName("net.minecraft.core.component.DataComponentType", false, loader);
        // Names aid diagnosis only; this census NEVER admits a component.
        for(Field f:types.getDeclaredFields())
            if(f.getType()==type && Modifier.isStatic(f.getModifiers()) && Modifier.isFinal(f.getModifiers()) && f.trySetAccessible()) {
                Object key=f.get(null);
                if(key!=null) componentNames.put(key,f.getName());
            }
        for (String key : List.of("MAX_STACK_SIZE", "MAX_DAMAGE", "DAMAGE", "REPAIR_COST", "CUSTOM_DATA", "ATTRIBUTE_MODIFIERS", "TOOLTIP_DISPLAY", "ITEM_MODEL", "RARITY", "ENCHANTMENTS", "ITEM_NAME")) {
            Field f = types.getDeclaredField(key);
            if (f.getType() != type || !Modifier.isStatic(f.getModifiers()) || !Modifier.isFinal(f.getModifiers()) || !f.trySetAccessible())
                throw new IllegalArgumentException("unsupported component constant: " + key);
            Object value = f.get(null);
            if (value == null) throw new IllegalArgumentException("uninitialized component constant");
            componentValues.put(value, switch(key) {
                case "CUSTOM_DATA" -> custom;
                case "ATTRIBUTE_MODIFIERS" -> emptyComponents.attributesType();
                case "TOOLTIP_DISPLAY" -> emptyComponents.tooltipType();
                case "ITEM_MODEL" -> resourceLocations.locationType();
                case "RARITY" -> rarities.rarityType();
                case "ENCHANTMENTS" -> enchantments.componentType();
                case "ITEM_NAME" -> nameType;
                default -> Integer.class;
            });
        }
    }
    private PaperItemNamePlan names() {
        // Optional profile: no language/font initialization for graphs without a
        // name. read() captures values inside the atomic graph projection, on
        // admission AND publication; construction only discovers field layouts.
        if(names==null) try { names=new PaperItemNamePlan(loader,maxChildren,16_777_216); }
        catch(ReflectiveOperationException e) { throw new IllegalArgumentException("unsupported item-name interpretation",e); }
        return names;
    }
    private static Class<?> pin(ClassLoader loader, String name, String hash) throws ClassNotFoundException {
        Class<?> type = Class.forName(name, false, loader); NativeInputs.verify(type, hash); return type;
    }
    private static Field field(Class<?> owner, String name, Class<?> expected) throws ReflectiveOperationException {
        Field f = owner.getDeclaredField(name);
        if (f.getType() != expected || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported item storage layout: " + f);
        return f;
    }
    private static Object get(Field f, Object value) {
        try { return f.get(value); }
        catch (IllegalAccessException e) { throw new IllegalStateException("item storage inaccessible", e); }
    }
    private void validateMap(Object map, boolean patch) {
        if (map != null && map.getClass() == emptyPatch) {
            if (get(emptyDefault, map) != null) throw new IllegalArgumentException("non-null empty-map inherited default");
            return;
        }
        if (map == null || !componentMaps.contains(map.getClass()))
            throw new IllegalArgumentException("unsupported component storage map");
        List<Object> storage = fastutil.children(map);
        Object[] keys = (Object[]) storage.get(0), values = (Object[]) storage.get(1);
        if (keys.length != values.length || keys.length > maxChildren || storage.get(2) != null)
            throw new IllegalArgumentException("unsupported component map capacity/default");
        // Inspect ALL capacity, not just logical size: retained/spare slots count.
        for (int i = 0; i < keys.length; i++) {
            Object key = keys[i], value = values[i];
            if (key == null && value == null) continue;
            Class<?> expected = componentValues.get(key);
            if (expected == null || value == null) throw new IllegalArgumentException(
                "unknown component key or null value: "+componentNames.getOrDefault(key,"UNRECOGNIZED_IDENTITY"));
            if (patch) {
                if (value.getClass() != Optional.class) throw new IllegalArgumentException("non-Optional component patch");
                value = get(optionalValue, value);
                if (value == null) continue; // explicit removal, not an ignored value
            }
            if (value.getClass() != expected) throw new IllegalArgumentException("unsupported component value");
        }
    }
    @Override public Object owner(Object value) {
        Object owner=containers.owner(value);
        return owner==null?jdk.owner(value):owner;
    }
    @Override public void validatePublication(Object value) { containers.validatePublication(value); }
    @Override public NativeGraph.Dependencies dependencies(List<Object> closure, Set<CustodyLedger.Resource> resources) {
        NativeGraph.Dependencies strings=nbt.dependencies(closure,resources);
        List<Object> defaults=closure.stream().filter(emptyComponents::accepts).toList();
        List<Object> models=closure.stream().filter(resourceLocations::accepts).toList();
        List<BindingPlan.FixedStorage> fixed=new ArrayList<>(strings.storage());
        List<BindingPlan.Edge> edges=new ArrayList<>(strings.edges());
        if(!defaults.isEmpty()) fixed.addAll(emptyComponents.read(defaults,resources).fixedStorage());
        List<Object> emptyEnchants=closure.stream().filter(enchantments::accepts).toList();
        if(!emptyEnchants.isEmpty()) fixed.addAll(enchantments.read(emptyEnchants,resources).fixedStorage());
        if(!models.isEmpty()) {
            BindingPlan locations=resourceLocations.read(models,resources);
            fixed.addAll(locations.fixedStorage()); edges.addAll(locations.edges());
        }
        List<Object> rarityValues=closure.stream().filter(rarities::accepts).toList();
        if(!rarityValues.isEmpty()) {
            BindingPlan rarityPlan=rarities.read(rarityValues,resources);
            fixed.addAll(rarityPlan.fixedStorage()); edges.addAll(rarityPlan.edges());
        }
        List<Object> nameValues=closure.stream().filter(value->value.getClass()==nameType).toList();
        if(!nameValues.isEmpty()) {
            BindingPlan namePlan=names().read(nameValues,resources);
            fixed.addAll(namePlan.fixedStorage()); edges.addAll(namePlan.edges());
        }
        return new NativeGraph.Dependencies(edges,fixed);
    }
    @Override public List<Object> children(Object value) {
        Class<?> type = value.getClass();
        if(type==nameType) { names().nodes(value); return List.of(); }
        if(containers.accepts(value)) return containers.children(value);
        if(enchantments.accepts(value)) { enchantments.nodes(value); return List.of(); }
        if(rarities.accepts(value)) return List.of(); // full fixed closure validated in dependencies
        if(resourceLocations.accepts(value)) return List.of(); // validated/projected as fixed dependencies
        if(emptyComponents.accepts(value)) {
            emptyComponents.nodes(value); // validate here; fixed storage composes in dependencies
            return List.of();
        }
        if (items.contains(value) || componentValues.containsKey(value) || type == Integer.class) return List.of();
        if (type == EnumMap.class) {
            if (get(enumKeyType, value) != slot) throw new IllegalArgumentException("non-equipment EnumMap");
            for (Field f : enumViews) if (get(f, value) != null)
                throw new IllegalArgumentException("unsupported cached equipment map view");
            // keyType/keyUniverse are shared bootstrap enum metadata, not
            // per-equipment storage. No custody of that global metadata claimed.
            return Collections.singletonList(get(enumVals, value));
        }
        if (type == Optional.class) return Collections.singletonList(get(optionalValue, value));
        if (type == emptyPatch) {
            if (get(emptyDefault, value) != null) throw new IllegalArgumentException("non-null empty-map inherited default");
            return Collections.singletonList(get(emptyDefault, value));
        }
        List<Field> storage = fields.get(type);
        if (storage != null) {
            List<Object> result = new ArrayList<>();
            for (Field f : storage) result.add(get(f, value));
            if (type == stack) {
                if ((result.get(0) != null && !items.contains(result.get(0))) || result.get(1) == null || result.get(2) != null || result.get(3) != null)
                    throw new IllegalArgumentException("unsupported item identity/components/backreference");
            } else if (type == patched) {
                if (result.get(0) == null) throw new IllegalArgumentException("null component prototype");
                validateMap(result.get(1), true);
            } else if (type == simple) validateMap(result.get(0), false);
            else if (type == custom && result.get(0) == null) throw new IllegalArgumentException("null custom_data tag");
            return result;
        }
        if (componentMaps.contains(type)) {
            // Publication/collection completion may begin at the map rather
            // than its parent. Never turn unknown scalar keys into permissive
            // NBT leaves just because the enclosing component map is absent.
            boolean patchValues = false;
            Object[] values = (Object[]) fastutil.children(value).get(1);
            for (Object entry : values) if (entry != null && entry.getClass() == Optional.class) patchValues = true;
            validateMap(value, patchValues);
            return fastutil.children(value);
        }
        if (fastutil.accepts(value)) return fastutil.children(value);
        if (jdk.accepts(value)) return jdk.children(value);
        return nbt.children(value); // exact pinned NBT/scalars only; rejects unknown nodes
    }
}
