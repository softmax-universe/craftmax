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
        Map.entry(N+"world.entity.EntityEquipment", Set.of("items")),
        Map.entry(N+"world.item.ItemStack", Set.of("count","popTime","item","components","entityRepresentation","bukkitStack")),
        Map.entry(N+"core.component.PatchedDataComponentMap", Set.of("prototype","patch","copyOnWrite")),
        Map.entry(N+"core.component.DataComponentMap$Builder$SimpleMap", Set.of("map")),
        Map.entry(N+"world.item.component.CustomData", Set.of("tag")),
        Map.entry(N+"world.item.Items", Set.of("STONE")),
        Map.entry(N+"core.component.DataComponents", Set.of("MAX_STACK_SIZE","MAX_DAMAGE","DAMAGE","REPAIR_COST","CUSTOM_DATA")),
        Map.entry("org.bukkit.craftbukkit.persistence.CraftPersistentDataContainer", Set.of("customDataTags")),
        Map.entry(N+"nbt.CompoundTag", Set.of("tags")), Map.entry(N+"nbt.ListTag", Set.of("list")),
        Map.entry(N+"nbt.ByteArrayTag", Set.of("data")), Map.entry(N+"nbt.IntArrayTag", Set.of("data")),
        Map.entry(N+"nbt.LongArrayTag", Set.of("data")));
    static FixtureLoader loader;
    static Object unsafe;
    static Method allocate;
    PaperItemGraph reader;
    NativeGraph graph;
    Object prototype, patch, components, stack;

    static final class FixtureLoader extends ClassLoader implements AutoCloseable {
        final JarFile jar;
        boolean record = true;
        FixtureLoader(Path path) throws IOException { super(PaperItemGraphTest.class.getClassLoader()); jar = new JarFile(path.toFile()); }
        @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
            try {
                var entry = jar.getJarEntry(name.replace('.','/')+".class");
                if (entry == null) throw new ClassNotFoundException(name);
                byte[] bytes;
                try (InputStream in = jar.getInputStream(entry)) { bytes = in.readAllBytes(); }
                ClassReader cr = new ClassReader(bytes);
                boolean iface = name.equals(N+"core.component.DataComponentMap");
                ClassWriter cw = new ClassWriter(0);
                String internal = name.replace('.','/');
                String[] interfaces = name.endsWith("PatchedDataComponentMap") || name.endsWith("$SimpleMap") || name.endsWith("DataComponentMap$1")
                    ? new String[]{"net/minecraft/core/component/DataComponentMap"} : new String[0];
                cw.visit(Opcodes.V21, Opcodes.ACC_PUBLIC | (iface ? Opcodes.ACC_INTERFACE|Opcodes.ACC_ABSTRACT : 0), internal, null, "java/lang/Object", interfaces);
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
                    m.visitCode(); m.visitVarInsn(Opcodes.ALOAD,0); m.visitMethodInsn(Opcodes.INVOKESPECIAL,"java/lang/Object","<init>","()V",false); m.visitInsn(Opcodes.RETURN); m.visitMaxs(1,1); m.visitEnd();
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
        for (String name : List.of("Object2ObjectOpenHashMap","AbstractObject2ObjectFunction","Reference2ObjectOpenHashMap","Reference2ObjectArrayMap","AbstractReference2ObjectFunction","Reference2ObjectMaps$EmptyMap","Reference2ObjectFunctions$EmptyFunction")) {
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
