package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.jar.*;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.objectweb.asm.Opcodes.*;

/** Actual pinned input field layouts with executable initialization stripped.
 * These tests are NOT native server qualification; native execution is separate. */
class PaperPaletteGraphTest {
    static final String N = "net.minecraft.", C = "world.level.chunk.";
    static final Map<String,Set<String>> KEEP = Map.ofEntries(
        Map.entry(N+C+"PalettedContainer",Set.of("registry","data","presetValues")),
        Map.entry(N+C+"PalettedContainer$Data",Set.of("storage","palette","moonrise$palette")),
        Map.entry(N+C+"LinearPalette",Set.of("registry","values")),
        Map.entry(N+C+"SingleValuePalette",Set.of("registry","value","rawPalette")),
        Map.entry(N+C+"HashMapPalette",Set.of("registry","values")),
        Map.entry(N+C+"GlobalPalette",Set.of("registry")),
        Map.entry(N+"util.SimpleBitStorage",Set.of("data")),
        Map.entry(N+"util.CrudeIncrementalIntIdentityHashBiMap",Set.of("keys","values","byId","reference")));
    static class LayoutLoader extends ClassLoader implements AutoCloseable {
        final JarFile jar; boolean record = true;
        LayoutLoader(Path path) throws IOException { super(PaperPaletteGraphTest.class.getClassLoader()); jar = new JarFile(path.toFile()); }
        @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
            try {
                String internal = name.replace('.','/'); var entry = jar.getJarEntry(internal+".class");
                if (entry == null) throw new ClassNotFoundException(name);
                byte[] input; try (InputStream in = jar.getInputStream(entry)) { input = in.readAllBytes(); }
                boolean iface = name.equals(N+"core.IdMap") || name.equals(N+C+"Palette") || name.equals(N+"util.BitStorage")
                    || name.equals("ca.spottedleaf.moonrise.patches.fast_palette.FastPaletteData");
                String[] interfaces = name.equals(N+"util.SimpleBitStorage") || name.equals(N+"util.ZeroBitStorage")
                    ? new String[]{"net/minecraft/util/BitStorage"}
                    : name.equals(N+C+"PalettedContainer$Data") ? new String[]{"ca/spottedleaf/moonrise/patches/fast_palette/FastPaletteData"}
                    : List.of(N+C+"LinearPalette",N+C+"SingleValuePalette",N+C+"HashMapPalette",N+C+"GlobalPalette").contains(name)
                        ? new String[]{"net/minecraft/world/level/chunk/Palette"} : new String[0];
                ClassWriter cw = new ClassWriter(0);
                cw.visit(V21,ACC_PUBLIC|(iface ? ACC_INTERFACE|ACC_ABSTRACT : 0),internal,null,"java/lang/Object",interfaces);
                new ClassReader(input).accept(new ClassVisitor(ASM9) {
                    @Override public FieldVisitor visitField(int access,String field,String desc,String signature,Object value) {
                        return KEEP.getOrDefault(name,Set.of()).contains(field) ? cw.visitField(access,field,desc,null,value) : null;
                    }
                },ClassReader.SKIP_CODE|ClassReader.SKIP_DEBUG|ClassReader.SKIP_FRAMES);
                if (!iface) {
                    MethodVisitor m = cw.visitMethod(ACC_PUBLIC,"<init>","()V",null,null); m.visitCode();
                    m.visitVarInsn(ALOAD,0); m.visitMethodInsn(INVOKESPECIAL,"java/lang/Object","<init>","()V",false);
                    m.visitInsn(RETURN); m.visitMaxs(1,1); m.visitEnd();
                }
                cw.visitEnd(); byte[] bytes = cw.toByteArray();
                if (record) NativeInputs.record(this,internal,input);
                return defineClass(name,bytes,0,bytes.length);
            } catch (IOException e) { throw new ClassNotFoundException(name,e); }
        }
        @Override public void close() throws IOException { jar.close(); }
    }
    static LayoutLoader loader;
    Object root, data, palette, storage, registry, state;
    long[] words;
    PaperPaletteGraph reader;
    NativeGraph graph;
    static Path jar() { return Path.of(System.getProperty("custody.paperJar",System.getenv("CUSTODY_PAPER_JAR"))); }
    @BeforeAll static void open() throws Exception {
        Assumptions.assumeTrue(System.getProperty("custody.paperJar",System.getenv("CUSTODY_PAPER_JAR")) != null,"opt-in pinned Paper fixture required");
        loader = new LayoutLoader(jar());
    }
    @AfterAll static void close() throws Exception { if (loader != null) loader.close(); }
    static Class<?> type(String suffix) throws Exception { return Class.forName(N+suffix,true,loader); }
    static Object node(String suffix) throws Exception { return type(suffix).getConstructor().newInstance(); }
    static void set(Object target,String name,Object value) throws Exception { Field f = target.getClass().getDeclaredField(name); f.setAccessible(true); f.set(target,value); }
    static boolean has(List<Object> closure,Object node) { return closure.stream().anyMatch(v -> v == node); }
    @BeforeEach void setup() throws Exception {
        root = node(C+"PalettedContainer"); data = node(C+"PalettedContainer$Data");
        palette = node(C+"LinearPalette"); storage = node("util.SimpleBitStorage");
        // An arbitrary identity implementing the stripped IdMap marker; no registry callback.
        registry = java.lang.reflect.Proxy.newProxyInstance(loader,new Class<?>[]{type("core.IdMap")},(p,m,a) -> { throw new AssertionError("registry callback"); });
        state = node("world.level.block.state.BlockState"); words = new long[]{7,9};
        set(root,"registry",registry); set(root,"data",data); set(data,"storage",storage); set(data,"palette",palette);
        set(palette,"registry",registry); set(palette,"values",new Object[]{state,null}); set(storage,"data",words);
        reader = new PaperPaletteGraph(root,128); graph = new NativeGraph(reader,512,4096);
    }
    @Test void closureContainsDataPaletteSpareCapacityAndBitStorage() throws Exception {
        Object[] spare = {null,state}; set(root,"presetValues",spare); set(data,"moonrise$palette",spare);
        var closure = graph.closure(root);
        for (Object value : List.of(root,data,palette,storage,words,spare,state)) assertTrue(has(closure,value));
        assertFalse(has(closure,registry));
    }
    @Test void hashPaletteIncludesAllThreeArraysAndDataBackreference() throws Exception {
        Object hash = node(C+"HashMapPalette"), index = node("util.CrudeIncrementalIntIdentityHashBiMap");
        Object[] keys = {state,null}, byId = {null,state}; int[] values = {3,0};
        set(hash,"registry",registry); set(hash,"values",index); set(data,"palette",hash);
        set(index,"keys",keys); set(index,"byId",byId); set(index,"values",values); set(index,"reference",data);
        var closure = graph.closure(root);
        for (Object value : List.of(hash,index,keys,byId,values,data)) assertTrue(has(closure,value));
        set(index,"keys",new Object[]{new Object()}); assertThrows(IllegalArgumentException.class,() -> graph.closure(root));
    }
    @Test void singleAndZeroStorageAreSupportedWithoutPretendingSharedStaticArraysAreLocal() throws Exception {
        Object single = node(C+"SingleValuePalette"), zero = node("util.ZeroBitStorage"); Object[] raw = {state};
        set(single,"registry",registry); set(single,"value",state); set(single,"rawPalette",raw);
        set(data,"palette",single); set(data,"storage",zero);
        var closure = graph.closure(root); assertTrue(has(closure,raw)); assertTrue(has(closure,zero));
    }
    @Test void wrongRegistryUnknownNodesAndNullStorageDenyAdmission() throws Exception {
        set(palette,"registry",null); assertThrows(IllegalArgumentException.class,() -> graph.closure(root));
        set(palette,"registry",registry); set(data,"storage",null); assertThrows(IllegalArgumentException.class,() -> graph.closure(root));
        assertThrows(IllegalArgumentException.class,() -> reader.children(new Object()));
        assertThrows(IllegalArgumentException.class,() -> reader.children(new Object[]{"not a state"}));
    }
    @Test void capacityAndGraphBoundsFailClosed() throws Exception {
        set(storage,"data",new long[129]); assertThrows(IllegalArgumentException.class,() -> graph.closure(root));
        assertThrows(IllegalStateException.class,() -> new NativeGraph(reader,1,4096).closure(root));
        assertThrows(IllegalArgumentException.class,() -> new PaperPaletteGraph(root,0));
    }
    @Test void missingObservedInputCannotBorrowParentResource() throws Exception {
        try (LayoutLoader unseen = new LayoutLoader(jar())) {
            unseen.record = false; Class<?> t = Class.forName(N+C+"PalettedContainer",false,unseen);
            assertThrows(IllegalArgumentException.class,() -> NativeInputs.verify(t,"e903bf4e24d1455a7e7a957531b5893908301159d83e69342f68194c5d8f7150"));
        }
    }
    @Test void prebuiltDataPublicationClosesNewNestedStorageWithoutRebinding() throws Exception {
        CustodyLedger ledger = new CustodyLedger(() -> true,8); WriteBoundary boundary = new WriteBoundary(ledger,512);
        var resource = new CustodyLedger.Resource("palette","new-data"); boundary.bindGraph(root,List.of(resource),graph);
        Object next = node(C+"PalettedContainer$Data"), nextStorage = node("util.SimpleBitStorage");
        long[] nextWords = {13,17}; set(nextStorage,"data",nextWords); set(next,"storage",nextStorage); set(next,"palette",palette);
        var lease = ledger.acquire("helper",List.of(resource)); var prior = ledger.receipt(lease);
        ledger.helperWrite(lease,prior,List.of(resource),() -> true,() -> {
            try (var write = boundary.before(root,next,"complete data publication")) { set(root,"data",next); }
        });
        var current = ledger.receipt(lease); assertTrue(ledger.validate(current)); assertFalse(ledger.validate(prior));
        try (var write = boundary.before(nextWords,null,"new nested alias")) { nextWords[0] = nextWords[0]; }
        assertEquals(CustodyLedger.State.LOST,ledger.receipt(lease).state()); assertFalse(ledger.validate(current));
    }
    @Test void everyPaletteVariantAndRootRequireTheSameNonNullRegistry() throws Exception {
        for (String name : List.of("SingleValuePalette","LinearPalette","HashMapPalette","GlobalPalette")) {
            Object wrong = node(C+name); set(wrong,"registry",null);
            assertThrows(IllegalArgumentException.class,() -> reader.children(wrong),name);
        }
        set(root,"registry",null);
        assertThrows(IllegalArgumentException.class,() -> graph.closure(root));
        assertThrows(IllegalArgumentException.class,() -> new PaperPaletteGraph(root,128));
    }
    @Test void oldBackingArrayRemainsWatchedAfterReplacement() throws Exception {
        CustodyLedger ledger = new CustodyLedger(() -> true,8); WriteBoundary boundary = new WriteBoundary(ledger,512);
        var resource = new CustodyLedger.Resource("palette","section"); boundary.bindGraph(root,List.of(resource),graph);
        var lease = ledger.acquire("helper",List.of(resource)); var prior = ledger.receipt(lease);
        // Exercise the boundary's publication path; native bytecode is covered by the Paper probe.
        long[] replacement = words.clone();
        ledger.helperWrite(lease,prior,List.of(resource),() -> true,() -> {
            try (var write = boundary.before(storage,replacement,"test replacement")) { set(storage,"data",replacement); }
        });
        var current = ledger.receipt(lease); assertTrue(ledger.validate(current)); assertFalse(ledger.validate(prior));
        try (var write = boundary.before(words,null,"retained old long alias")) { words[0] = words[0]; }
        assertEquals(CustodyLedger.State.LOST,ledger.receipt(lease).state()); assertFalse(ledger.validate(current));
    }
}
