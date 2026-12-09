package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.objectweb.asm.Opcodes.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Pinned raw class FIELD LAYOUTS with native initialization stripped. Actual
 * Paper execution is covered separately; these are not production grants. */
class PaperChunkSectionPlanTest {
    static final String N = "net.minecraft.", C = N+"world.level.chunk.";
    static final Map<String,Set<String>> KEEP = Map.of(
        C+"ChunkAccess",Set.of("sections","chunkPos","locX","locZ","coordinateKey","minSection","maxSection","levelHeightAccessor","unsaved"),
        C+"LevelChunk",Set.of("level","loaded","chunkAndHolder","minSection","maxSection","debug","defaultBlockState"),
        C+"ProtoChunk",Set.of(),
        C+"ImposterProtoChunk",Set.of("wrapped","allowWrites"),
        C+"LevelChunkSection",Set.of("states","nonEmptyBlockCount","tickingBlockCount","tickingFluidCount","specialCollidingBlocks","isClient"),
        N+"world.level.ChunkPos",Set.of("x","z","longKey"));
    static class LayoutLoader extends PaperPaletteGraphTest.LayoutLoader {
        LayoutLoader(Path jar) throws IOException { super(jar); }
        @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
            if (!KEEP.containsKey(name)) return super.findClass(name);
            try {
                String internal = name.replace('.','/'); byte[] input;
                try (InputStream in = jar.getInputStream(jar.getJarEntry(internal+".class"))) { input = in.readAllBytes(); }
                String base = switch (name) {
                    case C+"LevelChunk", C+"ProtoChunk" -> (C+"ChunkAccess").replace('.','/');
                    case C+"ImposterProtoChunk" -> (C+"ProtoChunk").replace('.','/');
                    default -> "java/lang/Object";
                };
                ClassWriter cw = new ClassWriter(0); cw.visit(V21,ACC_PUBLIC,internal,null,base,null);
                new ClassReader(input).accept(new ClassVisitor(ASM9) {
                    @Override public FieldVisitor visitField(int access,String field,String desc,String signature,Object value) {
                        return KEEP.get(name).contains(field) ? cw.visitField(access,field,desc,null,value) : null;
                    }
                },ClassReader.SKIP_CODE|ClassReader.SKIP_DEBUG|ClassReader.SKIP_FRAMES);
                MethodVisitor m = cw.visitMethod(ACC_PUBLIC,"<init>","()V",null,null); m.visitCode();
                m.visitVarInsn(ALOAD,0); m.visitMethodInsn(INVOKESPECIAL,base,"<init>","()V",false);
                m.visitInsn(RETURN); m.visitMaxs(1,1); m.visitEnd(); cw.visitEnd();
                if (record) NativeInputs.record(this,internal,input);
                byte[] bytes = cw.toByteArray(); return defineClass(name,bytes,0,bytes.length);
            } catch (IOException e) { throw new ClassNotFoundException(name,e); }
        }
    }
    static LayoutLoader loader;
    Object chunk, section, palette, position, level;
    Object[] sections;
    PaperChunkSectionPlan reader;
    final Resource resource = new Resource("chunk-layout","world/3/-2");
    static Class<?> type(String name) throws Exception { return Class.forName(name,true,loader); }
    static Object node(String name) throws Exception { return type(name).getConstructor().newInstance(); }
    static Field field(Class<?> owner,String name) throws Exception { Field f = owner.getDeclaredField(name); f.setAccessible(true); return f; }
    static void set(Object owner,String name,Object value) throws Exception { field(owner.getClass(),name).set(owner,value); }
    static Object get(Object owner,String name) throws Exception { return field(owner.getClass(),name).get(owner); }
    @BeforeAll static void open() throws Exception {
        String path = System.getProperty("custody.paperJar",System.getenv("CUSTODY_PAPER_JAR"));
        Assumptions.assumeTrue(path!=null,"opt-in pinned Paper fixture required"); loader = new LayoutLoader(Path.of(path));
    }
    @AfterAll static void close() throws Exception { if (loader!=null) loader.close(); }
    @BeforeEach void setup() throws Exception {
        chunk = node(C+"LevelChunk"); section = node(C+"LevelChunkSection"); position = node(N+"world.level.ChunkPos");
        level = node(N+"server.level.ServerLevel"); set(chunk,"level",level); set(chunk,"loaded",true);
        sections = (Object[])Array.newInstance(type(C+"LevelChunkSection"),2); sections[0] = section; sections[1] = section;
        Class<?> access = type(C+"ChunkAccess"); field(access,"sections").set(chunk,sections); field(access,"chunkPos").set(chunk,position);
        long key = (3 & 0xffffffffL) | ((-2 & 0xffffffffL) << 32);
        field(access,"locX").setInt(chunk,3); field(access,"locZ").setInt(chunk,-2); field(access,"coordinateKey").setLong(chunk,key);
        set(position,"x",3); set(position,"z",-2); set(position,"longKey",key);
        palette = node(C+"PalettedContainer"); Object data = node(C+"PalettedContainer$Data");
        Object local = node(C+"LinearPalette"), bits = node(N+"util.SimpleBitStorage");
        Object registry = Proxy.newProxyInstance(loader,new Class<?>[]{type(N+"core.IdMap")},(p,m,a) -> { throw new AssertionError("registry callback"); });
        set(palette,"registry",registry); set(palette,"data",data); set(data,"storage",bits); set(data,"palette",local);
        set(local,"registry",registry); set(local,"values",new Object[]{node(N+"world.level.block.state.BlockState")});
        set(bits,"data",new long[]{1}); set(section,"states",palette);
        reader = new PaperChunkSectionPlan(chunk,64);
    }
    BindingPlan read() { return reader.read(chunk,3,-2,List.of(0),resource); }
    @Test void selectedSectionHasPreciseAncestryAndAuthoritativeCounts() throws Exception {
        BindingPlan plan = read(); assertEquals(Set.of(resource),plan.resources());
        assertEquals(2,plan.fixedStorage().size());
        assertTrue(plan.fixedStorage().stream().anyMatch(s -> s.root()==sections));
        assertTrue(plan.fixedStorage().stream().anyMatch(s -> s.root()==position));
        assertTrue(plan.edges().stream().anyMatch(e -> e.owner()==section && e.field().getName().equals("nonEmptyBlockCount") && e.graph()!=null));
        CustodyLedger ledger = new CustodyLedger(() -> true,8); WriteBoundary boundary = new WriteBoundary(ledger,512);
        Lease lease = boundary.bindAndAcquire("helper",this::read);
        try (Write ignored = boundary.beforeField(section,section.getClass(),"isClient","Z",null,"unrelated flag")) { }
        assertTrue(ledger.validate(ledger.receipt(lease)));
        try (Write ignored = boundary.beforeField(section,section.getClass(),"nonEmptyBlockCount","S",null,"authoritative count")) { }
        assertEquals(State.LOST,ledger.receipt(lease).state());
    }
    @Test void sameSectionArrayEntryAndSameLoadedEdgeInvalidateWithoutWalkingTheChunk() throws Exception {
        CustodyLedger ledger = new CustodyLedger(() -> true,8); WriteBoundary boundary = new WriteBoundary(ledger,512);
        Lease lease = boundary.bindAndAcquire("helper",this::read);
        try (Write ignored = boundary.before(sections,section,"identical array entry")) { }
        assertEquals(State.LOST,ledger.receipt(lease).state()); ledger.release(lease);
        lease = boundary.bindAndAcquire("helper",this::read);
        try (Write ignored = boundary.beforeField(chunk,chunk.getClass(),"loaded","Z",null,"identical lifecycle edge")) { }
        assertEquals(State.LOST,ledger.receipt(lease).state());
        ledger.requireQuiescent(); // fixed edges do not gratuitously stop the epoch
    }
    @Test void inconsistentCoordinatesMissingWorldAndUnloadedChunksAreRefused() throws Exception {
        assertThrows(IllegalArgumentException.class,() -> reader.read(chunk,4,-2,List.of(0),resource));
        set(position,"longKey",7L); assertThrows(IllegalArgumentException.class,this::read);
        set(position,"longKey",field(type(C+"ChunkAccess"),"coordinateKey").getLong(chunk));
        set(chunk,"loaded",false); assertThrows(IllegalArgumentException.class,this::read);
        set(chunk,"loaded",true); set(chunk,"level",null); assertThrows(IllegalArgumentException.class,this::read);
    }
    @Test void unsupportedSelectionsAndMissingStorageFailBeforeAnyPublication() throws Exception {
        for (List<Integer> indices : List.of(List.<Integer>of(),List.of(0,0),List.of(-1),List.of(2)))
            assertThrows(IllegalArgumentException.class,() -> reader.read(chunk,3,-2,indices,resource));
        sections[0] = null; assertThrows(IllegalArgumentException.class,this::read); sections[0] = section;
        CustodyLedger ledger = new CustodyLedger(() -> true,8); WriteBoundary boundary = new WriteBoundary(ledger,512);
        set(section,"states",null);
        // A null terminal palette must not silently become a valid empty binding.
        assertThrows(IllegalArgumentException.class,() -> boundary.bindAndAcquire("helper",this::read));
        assertEquals(0,boundary.boundObjects());
    }
    @Test void capacityAndUnobservedDefinitionsCannotBorrowPinnedAuthority() throws Exception {
        assertThrows(IllegalArgumentException.class,() -> new PaperChunkSectionPlan(chunk,1));
        try (LayoutLoader unseen = new LayoutLoader(PaperPaletteGraphTest.jar())) {
            unseen.record = false; Object other = Class.forName(C+"LevelChunk",true,unseen).getConstructor().newInstance();
            assertThrows(IllegalArgumentException.class,() -> new PaperChunkSectionPlan(other,64));
        }
    }
}
