package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.jar.*;
import it.unimi.dsi.fastutil.objects.*;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import static org.junit.jupiter.api.Assertions.*;

/** Opt-in pinned-byte layout fixtures: strips executable server initialization,
 * retaining the explicitly used field descriptors from the ACTUAL jar. Records
 * the original pre-transform bytes, like a test transformer, not fabricated
 * matching hashes. NOT an execution/producer qualification of native Paper. */
class PaperItemGraphTest {
    static final String N = "net.minecraft.";
    static final Map<String, Set<String>> KEEP = Map.ofEntries(
        Map.entry(N+"core.NonNullList", Set.of("list","defaultValue")),
        Map.entry(N+"world.entity.EntityEquipment", Set.of("items")),
        Map.entry(N+"world.item.ItemStack", Set.of("count","popTime","item","components","entityRepresentation","bukkitStack")),
        Map.entry(N+"core.component.PatchedDataComponentMap", Set.of("prototype","patch","copyOnWrite")),
        Map.entry(N+"core.component.DataComponentMap$Builder$SimpleMap", Set.of("map")),
        Map.entry(N+"world.item.component.CustomData", Set.of("tag")),
        Map.entry(N+"world.item.component.ItemAttributeModifiers", Set.of("modifiers")),
        Map.entry(N+"world.item.component.TooltipDisplay", Set.of("hideTooltip","hiddenComponents")),
        Map.entry(N+"world.item.enchantment.ItemEnchantments", Set.of("enchantments")),
        Map.entry(N+"resources.ResourceLocation", Set.of("namespace","path")),
        Map.entry(N+"sounds.SoundEvent", Set.of("location","fixedRange")),
        Map.entry(N+"world.item.Rarity", Set.of("id","name","color")),
        Map.entry(N+"ChatFormatting", Set.of("name","code","isFormat","toString","id","color")), 
        Map.entry(N+"world.item.Items", Set.of("STONE")),
        Map.entry(N+"core.component.DataComponents", Set.of("MAX_STACK_SIZE","MAX_DAMAGE","DAMAGE","REPAIR_COST","CUSTOM_DATA","ATTRIBUTE_MODIFIERS","TOOLTIP_DISPLAY","ITEM_MODEL","RARITY","ENCHANTMENTS","ITEM_NAME")),
        Map.entry("org.bukkit.craftbukkit.persistence.CraftPersistentDataContainer", Set.of("customDataTags")),
        Map.entry(N+"nbt.CompoundTag", Set.of("tags")), Map.entry(N+"nbt.ListTag", Set.of("list")),
        Map.entry(N+"nbt.ByteArrayTag", Set.of("data")), Map.entry(N+"nbt.IntArrayTag", Set.of("data")),
        Map.entry(N+"nbt.LongArrayTag", Set.of("data")), Map.entry(N+"nbt.StringTag", Set.of("value")));
    static FixtureLoader loader;
    static Object unsafe;
    static Method allocate;
    PaperItemGraph reader;
    NativeGraph graph;
    Object prototype, patch, components, stack;

    static class FixtureLoader extends ClassLoader implements AutoCloseable {
        final JarFile jar;
        boolean record = true;
        FixtureLoader(Path path) throws IOException { super(PaperItemGraphTest.class.getClassLoader()); jar = new JarFile(path.toFile()); }
        @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
            try {
                var entry = jar.getJarEntry(name.replace('.','/')+".class");
                if (entry == null) throw new ClassNotFoundException(name);
                byte[] bytes;
                try (InputStream in = jar.getInputStream(entry)) { bytes = in.readAllBytes(); }
                if(name.equals(N+"core.NonNullList")) {
                    if(record) NativeInputs.record(this,name.replace('.','/'),bytes);
                    return defineClass(name,bytes,0,bytes.length); // real list methods, not generated execution
                }
                ClassReader cr = new ClassReader(bytes);
                boolean iface = name.equals(N+"core.component.DataComponentMap");
                ClassWriter cw = new ClassWriter(0);
                String internal = name.replace('.','/');
                String[] interfaces = name.endsWith("PatchedDataComponentMap") || name.endsWith("$SimpleMap") || name.endsWith("DataComponentMap$1")
                    ? new String[]{"net/minecraft/core/component/DataComponentMap"} : new String[0];
                boolean enumType=name.equals(N+"world.item.Rarity") || name.equals(N+"ChatFormatting");
                String parent=enumType?"java/lang/Enum":"java/lang/Object";
                cw.visit(Opcodes.V21, Opcodes.ACC_PUBLIC | (iface ? Opcodes.ACC_INTERFACE|Opcodes.ACC_ABSTRACT : 0), internal, null, parent, interfaces);
                List<String[]> constants = new ArrayList<>();
                cr.accept(new ClassVisitor(Opcodes.ASM9) {
                    @Override public FieldVisitor visitField(int access, String field, String desc, String signature, Object value) {
                        if (!KEEP.getOrDefault(name, Set.of()).contains(field)) return null;
                        if ((access & Opcodes.ACC_STATIC) != 0) constants.add(new String[]{field,desc});
                        return cw.visitField(access,field,desc,null,value);
                    }
                }, ClassReader.SKIP_CODE|ClassReader.SKIP_DEBUG|ClassReader.SKIP_FRAMES);
                if (!iface) {
                    MethodVisitor m = cw.visitMethod(Opcodes.ACC_PUBLIC,"<init>","()V",null,null);
                    m.visitCode(); m.visitVarInsn(Opcodes.ALOAD,0);
                    if(enumType) { m.visitLdcInsn("LAYOUT"); m.visitInsn(Opcodes.ICONST_0); }
                    m.visitMethodInsn(Opcodes.INVOKESPECIAL,parent,"<init>",enumType?"(Ljava/lang/String;I)V":"()V",false); m.visitInsn(Opcodes.RETURN); m.visitMaxs(3,1); m.visitEnd();
                }
                if (!constants.isEmpty()) {
                    MethodVisitor m = cw.visitMethod(Opcodes.ACC_STATIC,"<clinit>","()V",null,null); m.visitCode();
                    for (String[] f : constants) {
                        String type = org.objectweb.asm.Type.getType(f[1]).getInternalName();
                        m.visitTypeInsn(Opcodes.NEW,type); m.visitInsn(Opcodes.DUP); m.visitMethodInsn(Opcodes.INVOKESPECIAL,type,"<init>","()V",false);
                        m.visitFieldInsn(Opcodes.PUTSTATIC,internal,f[0],f[1]);
                    }
                    m.visitInsn(Opcodes.RETURN); m.visitMaxs(2,0); m.visitEnd();
                }
                if(name.equals(N+"world.item.enchantment.ItemEnchantments")) {
                    // Layout-only hidden capture fixture, NOT native comparator qualification.
                    MethodVisitor fn=cw.visitMethod(Opcodes.ACC_PUBLIC|Opcodes.ACC_STATIC,"extract","(Ljava/lang/Object;)Ljava/lang/Object;",null,null);
                    fn.visitCode(); fn.visitLdcInsn(""); fn.visitInsn(Opcodes.ARETURN); fn.visitMaxs(1,1); fn.visitEnd();
                    MethodVisitor factory=cw.visitMethod(Opcodes.ACC_PUBLIC|Opcodes.ACC_STATIC,"extractor","()Ljava/util/function/Function;",null,null);
                    factory.visitCode();
                    factory.visitInvokeDynamicInsn("apply","()Ljava/util/function/Function;",
                        new Handle(Opcodes.H_INVOKESTATIC,"java/lang/invoke/LambdaMetafactory","metafactory",
                            "(Ljava/lang/invoke/MethodHandles$Lookup;Ljava/lang/String;Ljava/lang/invoke/MethodType;Ljava/lang/invoke/MethodType;Ljava/lang/invoke/MethodHandle;Ljava/lang/invoke/MethodType;)Ljava/lang/invoke/CallSite;",false),
                        org.objectweb.asm.Type.getMethodType("(Ljava/lang/Object;)Ljava/lang/Object;"),
                        new Handle(Opcodes.H_INVOKESTATIC,internal,"extract","(Ljava/lang/Object;)Ljava/lang/Object;",false),
                        org.objectweb.asm.Type.getMethodType("(Ljava/lang/Object;)Ljava/lang/Object;"));
                    factory.visitInsn(Opcodes.ARETURN); factory.visitMaxs(1,0); factory.visitEnd();
                }
                cw.visitEnd();
                if (record) NativeInputs.record(this,internal,bytes);
                byte[] transformed = cw.toByteArray();
                return defineClass(name,transformed,0,transformed.length);
            } catch (IOException e) { throw new ClassNotFoundException(name,e); }
        }
        @Override public void close() throws IOException { jar.close(); }
    }
    @BeforeAll static void inputs() throws Exception {
        String path = System.getProperty("custody.paperJar", System.getenv("CUSTODY_PAPER_JAR"));
        Assumptions.assumeTrue(path != null, "opt-in pinned Paper fixture requires CUSTODY_PAPER_JAR");
        loader = new FixtureLoader(Path.of(path));
        Class<?> u = Class.forName("sun.misc.Unsafe"); Field f = u.getDeclaredField("theUnsafe"); f.setAccessible(true); unsafe = f.get(null);
        allocate = u.getMethod("allocateInstance",Class.class);
        for (String name : List.of("Object2IntAVLTreeMap","AbstractObject2IntSortedMap","AbstractObject2IntMap","AbstractObject2IntFunction","Object2IntAVLTreeMap$1","AbstractObjectSortedSet","AbstractObjectSet","AbstractObjectCollection","Object2ObjectOpenHashMap","AbstractObject2ObjectFunction","Reference2ObjectOpenHashMap","Reference2ObjectArrayMap","AbstractReference2ObjectFunction","Reference2ObjectMaps$EmptyMap","Reference2ObjectFunctions$EmptyFunction","ReferenceSortedSets$EmptySet","ReferenceSets$EmptySet","ReferenceCollections$EmptyCollection","AbstractReferenceCollection")) {
            Class<?> t = Class.forName("it.unimi.dsi.fastutil.objects."+name);
            try (InputStream in = t.getResourceAsStream("/"+t.getName().replace('.','/')+".class")) {
                NativeInputs.record(t.getClassLoader(),t.getName().replace('.','/'),in.readAllBytes());
            }
        }
    }
    @AfterAll static void close() throws Exception { if (loader != null) loader.close(); }
    static Class<?> type(String suffix) throws Exception { return Class.forName(N+suffix,true,loader); }
    static Object node(String suffix) throws Exception { return type(suffix).getConstructor().newInstance(); }
    static void set(Object target, String name, Object value) throws Exception {
        Field f = target.getClass().getDeclaredField(name); f.setAccessible(true); f.set(target,value);
    }
    static Object constant(String owner, String name) throws Exception { return type(owner).getField(name).get(null); }
    static Object get(Object target, String name) throws Exception {
        Field f = target.getClass().getDeclaredField(name); f.setAccessible(true); return f.get(target);
    }
    @BeforeEach void setup() throws Exception {
        // Load all selected definitions before constructing the production reader:
        // provenance is not inferred by resource lookup in production.
        for (String name : KEEP.keySet()) Class.forName(name,true,loader);
        for (String name : List.of("world.entity.EquipmentSlot","core.component.DataComponentMap$1","nbt.ByteTag","nbt.ShortTag","nbt.IntTag","nbt.LongTag","nbt.FloatTag","nbt.DoubleTag","nbt.StringTag","nbt.EndTag")) type(name);
        reader = new PaperItemGraph(loader,128); graph = new NativeGraph(reader,512,4096);
        prototype = node("core.component.DataComponentMap$Builder$SimpleMap");
        set(prototype,"map",new Reference2ObjectArrayMap<>());
        patch = new Reference2ObjectOpenHashMap<>();
        components = node("core.component.PatchedDataComponentMap"); set(components,"prototype",prototype); set(components,"patch",patch);
        stack = node("world.item.ItemStack"); set(stack,"item",constant("world.item.Items","STONE")); set(stack,"components",components); set(stack,"count",1);
    }
    static boolean has(List<Object> values, Object identity) { return values.stream().anyMatch(v -> v == identity); }
    @Test void equipmentToStackPrototypePatchAndAllBackingArrays() throws Exception {
        EnumMap<?,?> equipmentMap = (EnumMap<?,?>) allocate.invoke(unsafe,EnumMap.class);
        Field k = EnumMap.class.getDeclaredField("keyType"), v = EnumMap.class.getDeclaredField("vals"); k.setAccessible(true); v.setAccessible(true);
        Object[] vals = {stack}; k.set(equipmentMap,type("world.entity.EquipmentSlot")); v.set(equipmentMap,vals);
        Object equipment = node("world.entity.EntityEquipment"); set(equipment,"items",equipmentMap);
        List<Object> closure = graph.closure(equipment);
        for (Object expected : List.of(equipmentMap,vals,stack,components,prototype,patch,get(patch,"key"),get(patch,"value"),get(get(prototype,"map"),"key")))
            assertTrue(has(closure,expected));
        assertEquals(1,get(stack,"count"));
        assertEquals(List.of(),reader.children(constant("world.item.Items","STONE")));
    }
    private Object rarity() throws Exception {
        Object color=node("ChatFormatting"); set(color,"name",new String("white"));
        set(color,"toString",new String("section-f")); set(color,"color",Integer.valueOf(0xffffff));
        Object rarity=node("world.item.Rarity"); set(rarity,"name",new String("common")); set(rarity,"color",color);
        return rarity;
    }
    @SuppressWarnings("unchecked")
    @Test void rarityComposesOriginalEnumColorBoxAndStringsAsFixedStorage() throws Exception {
        Object rarity=rarity(),color=get(rarity,"color");
        ((Reference2ObjectMap<Object,Object>)get(prototype,"map")).put(constant("core.component.DataComponents","RARITY"),rarity);
        var resource=new CustodyLedger.Resource("item","rarity");
        NativeGraph.Projection p=graph.project(stack,Set.of(resource));
        for(Object expected:List.of(rarity,color,get(color,"color"),get(rarity,"name"),get(color,"name"),get(color,"toString")))
            assertTrue(p.dependencies().storage().stream().anyMatch(root->root.root()==expected));
        Field bytes=String.class.getDeclaredField("value"); bytes.setAccessible(true);
        Object backing=bytes.get(get(rarity,"name"));
        assertTrue(p.dependencies().storage().stream().anyMatch(root->root.root()==backing));
        var ledger=new CustodyLedger(()->true,16); var boundary=new WriteBoundary(ledger,2048);
        var lease=boundary.bindAndAcquire("helper",()->new BindingPlan(List.of(new BindingPlan.Storage(stack,Set.of(resource),graph)),List.of()));
        assertTrue(ledger.validate(ledger.receipt(lease)));
        try(var ignored=boundary.before(rarity,null,"equal rarity field write")) {
            assertFalse(ledger.validate(ledger.receipt(lease)));
        }
    }
    @Test void rarityRefusesUnknownNullColorMissingTextAndBounds() throws Exception {
        var plan=new PaperRarityPlan(loader,1,128); var resources=Set.of(new CustodyLedger.Resource("item","rarity"));
        Object rarity=rarity(); assertDoesNotThrow(()->plan.read(List.of(rarity),resources));
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(rarity,rarity),resources));
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(new Object()),resources));
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(rarity),Set.of()));
        set(rarity,"color",null); assertThrows(IllegalArgumentException.class,()->plan.read(List.of(rarity),resources));
        Object malformed=rarity(); set(malformed,"name",null);
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(malformed),resources));
    }
    @SuppressWarnings("unchecked")
    @Test void customDataFollowsNbtMapListAndPrimitiveAliasesInPrototypeAndPatch() throws Exception {
        byte[] bytes = {1,2}; Object array = node("nbt.ByteArrayTag"); set(array,"data",bytes);
        Object list = node("nbt.ListTag"); ArrayList<Object> elements = new ArrayList<>(); elements.add(array); set(list,"list",elements);
        Object tag = node("nbt.CompoundTag"); HashMap<String,Object> tags = new HashMap<>(); tags.put("nested",list); set(tag,"tags",tags);
        Object data = node("world.item.component.CustomData"); set(data,"tag",tag);
        Object key = constant("core.component.DataComponents","CUSTOM_DATA");
        ((Reference2ObjectMap<Object,Object>)patch).put(key,Optional.of(data));
        ((Reference2ObjectMap<Object,Object>)get(prototype,"map")).put(constant("core.component.DataComponents","MAX_STACK_SIZE"),64);
        List<Object> closure = graph.closure(stack);
        for (Object expected : List.of(data,tag,tags,list,elements,array,bytes)) assertTrue(has(closure,expected));
        assertTrue(has(closure,get(patch,"value")));
    }
    @SuppressWarnings("unchecked")
    @Test void unknownComponentsAndWrongValuesFailEvenWhenScalar() throws Exception {
        var map = (Reference2ObjectMap<Object,Object>) patch;
        map.put(new Object(),Optional.of(1)); assertThrows(IllegalArgumentException.class,() -> graph.closure(stack));
        map.clear(); map.put(constant("core.component.DataComponents","CUSTOM_DATA"),Optional.of(1));
        assertThrows(IllegalArgumentException.class,() -> graph.closure(stack));
        map.clear(); map.put(constant("core.component.DataComponents","DAMAGE"),Optional.empty()); assertDoesNotThrow(() -> graph.closure(stack));
    }
    @SuppressWarnings("unchecked")
    private Object stringCustomData(String key,String text) throws Exception {
        Object stringTag=node("nbt.StringTag"); set(stringTag,"value",text);
        Object tag=node("nbt.CompoundTag"); HashMap<String,Object> tags=new HashMap<>(); tags.put(key,stringTag); set(tag,"tags",tags);
        Object data=node("world.item.component.CustomData"); set(data,"tag",tag);
        ((Reference2ObjectMap<Object,Object>)patch).put(constant("core.component.DataComponents","CUSTOM_DATA"),Optional.of(data));
        return stringTag;
    }
    @Test void stringTagKeysValuesAndBackingComposeInItemGraph() throws Exception {
        String key=new String("nested-key".toCharArray()), text=new String("nested-\u4e16".toCharArray());
        Object tag=stringCustomData(key,text);
        var resource=new CustodyLedger.Resource("item","strings");
        NativeGraph.Projection p=graph.project(stack,Set.of(resource));
        assertTrue(has(p.nodes(),key)); assertTrue(has(p.nodes(),text)); assertTrue(has(p.nodes(),tag));
        Field bytes=String.class.getDeclaredField("value"); bytes.setAccessible(true);
        for(Object expected:List.of(key,text,bytes.get(key),bytes.get(text)))
            assertTrue(p.dependencies().storage().stream().anyMatch(root->root.root()==expected));
        assertEquals(3,p.dependencies().edges().size());
        var ledger=new CustodyLedger(()->true,16); var boundary=new WriteBoundary(ledger,2048);
        var lease=boundary.bindAndAcquire("helper",()->new BindingPlan(List.of(new BindingPlan.Storage(stack,Set.of(resource),graph)),List.of()));
        var old=ledger.receipt(lease); assertTrue(ledger.validate(old));
        try(var attempt=boundary.before(bytes.get(text),null,"equal NBT backing write")) {
            assertEquals(CustodyLedger.State.LOST,ledger.receipt(lease).state());
        }
        assertFalse(ledger.validate(old));
    }
    @Test void rawPdcAndNestedTagShareTheSameFixedInterpretationPolicy() throws Exception {
        String key=new String("pdc-key".toCharArray()), text=new String("pdc-value".toCharArray());
        Object tag=stringCustomData(key,text);
        Object pdc=Class.forName("org.bukkit.craftbukkit.persistence.CraftPersistentDataContainer",true,loader).getConstructor().newInstance();
        HashMap<String,Object> tags=new HashMap<>(); tags.put(key,tag); set(pdc,"customDataTags",tags);
        var reader=new PaperPdcGraph(pdc.getClass(),128); var graph=new NativeGraph(reader,512,4096);
        var resource=new CustodyLedger.Resource("pdc","strings");
        var p=graph.project(pdc,Set.of(resource));
        assertTrue(has(p.nodes(),key)); assertTrue(has(p.nodes(),text));
        assertEquals(4,p.dependencies().storage().size());
        set(tag,"value",null); assertThrows(IllegalArgumentException.class,()->graph.project(pdc,Set.of(resource)));
        set(tag,"value",text);
        Field hash=String.class.getDeclaredField("hash"); hash.setAccessible(true); hash.setInt(text,123);
        assertThrows(IllegalArgumentException.class,()->graph.project(pdc,Set.of(resource)));
        hash.setInt(text,0); assertDoesNotThrow(()->graph.project(pdc,Set.of(resource)));
    }
    @Test void realEmptyReferencePatchIncludesInheritedStorageAndRejectsChangedDefault() throws Exception {
        var constructor = Class.forName("it.unimi.dsi.fastutil.objects.Reference2ObjectMaps$EmptyMap").getDeclaredConstructor();
        constructor.setAccessible(true); Object emptyMap = constructor.newInstance();
        set(components,"patch",emptyMap);
        assertTrue(has(graph.closure(stack), emptyMap));
        Field inherited = Class.forName("it.unimi.dsi.fastutil.objects.AbstractReference2ObjectFunction").getDeclaredField("defRetValue");
        inherited.setAccessible(true); inherited.set(emptyMap, new byte[]{1});
        assertThrows(IllegalArgumentException.class, () -> graph.closure(stack));
        assertThrows(IllegalArgumentException.class, () -> graph.closure(emptyMap));
    }
    @SuppressWarnings("unchecked")
    @Test void closureStartingAtPublishedMapStillChecksComponentKeysAndValues() throws Exception {
        var map = (Reference2ObjectMap<Object,Object>)patch;
        map.put("unknown-component",1);
        assertThrows(IllegalArgumentException.class, () -> graph.closure(map));
        map.clear(); map.put(constant("core.component.DataComponents","DAMAGE"),Optional.of(1));
        assertDoesNotThrow(() -> graph.closure(map));
        map.put(constant("core.component.DataComponents","MAX_DAMAGE"),1);
        assertThrows(IllegalArgumentException.class, () -> graph.closure(map));
    }
    @Test void rejectsUnknownPrototypeItemAndBackreference() throws Exception {
        set(stack,"item",node("world.item.Item")); assertThrows(IllegalArgumentException.class,() -> graph.closure(stack));
        set(stack,"item",constant("world.item.Items","STONE"));
        set(stack,"entityRepresentation",node("world.entity.Entity")); assertThrows(IllegalArgumentException.class,() -> graph.closure(stack));
        set(stack,"entityRepresentation",null); set(components,"prototype",node("core.component.PatchedDataComponentMap"));
        assertThrows(IllegalArgumentException.class,() -> graph.closure(stack));
    }
    @Test void boundsCapacityAndRejectsHostileMapWithoutCallbacks() throws Exception {
        set(components,"patch",new Reference2ObjectOpenHashMap<>(256)); assertThrows(IllegalArgumentException.class,() -> graph.closure(stack));
        set(components,"patch",new Reference2ObjectOpenHashMap<>() { @Override public int size() { throw new AssertionError("callback"); }});
        assertThrows(IllegalArgumentException.class,() -> graph.closure(stack));
        assertThrows(IllegalStateException.class,() -> new NativeGraph(reader,1,4096).closure(stack));
        assertThrows(IllegalArgumentException.class,() -> reader.children(new Object()));
    }
    @Test void missingDefiningLoaderProvenanceFailsClosed() throws Exception {
        try (FixtureLoader unobserved = new FixtureLoader(Path.of(System.getProperty("custody.paperJar",System.getenv("CUSTODY_PAPER_JAR"))))) {
            unobserved.record = false;
            Class<?> t = Class.forName(N+"world.item.ItemStack",false,unobserved);
            assertThrows(IllegalArgumentException.class,() -> NativeInputs.verify(t,"95a46c259489e6f827a969401ab19e3d77e729826c1597d9683720469fb75468"));
        }
        assertThrows(IllegalArgumentException.class,() -> NativeInputs.verify(stack.getClass(),"0".repeat(64)));
        assertThrows(IllegalArgumentException.class,() -> new PaperItemGraph(loader,0));
    }
    @SuppressWarnings("unchecked")
    @Test void cachedReferenceViewsAndMutableDefaultValuesFailClosed() throws Exception {
        var map = (Reference2ObjectMap<Object,Object>)patch;
        map.defaultReturnValue(new byte[]{1});
        assertThrows(IllegalArgumentException.class,() -> graph.closure(stack));
        map.defaultReturnValue(null); map.keySet();
        assertThrows(IllegalArgumentException.class,() -> graph.closure(stack));
    }
}
