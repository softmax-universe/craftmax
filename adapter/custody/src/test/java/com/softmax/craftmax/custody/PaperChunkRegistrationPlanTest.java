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
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Real pinned field layouts, stripped initialization except actual status enum
 * and actual concurrentutil registry. Not a live Paper qualification. */
class PaperChunkRegistrationPlanTest {
    static final String S="net.minecraft.server.level.", M="ca.spottedleaf.moonrise.patches.chunk_system.scheduling.";
    static final Map<String,Set<String>> KEEP=Map.of(
        S+"ServerLevel",Set.of("chunkSource","chunkTaskScheduler","emptyTime"),
        S+"ServerChunkCache",Set.of("level","fullChunks","lastInhabitedUpdate"),
        M+"NewChunkHolder",Set.of("world","chunkX","chunkZ","scheduler","currentChunk","unloaded","currentFullChunkStatus","vanillaChunkHolder","lastAutoSave"),
        M+"ChunkTaskScheduler",Set.of("world","chunkHolderManager"),
        M+"ChunkHolderManager",Set.of("world","taskScheduler","chunkHolders","currentTick"),
        S+"ChunkHolder",Set.of("newChunkHolder"));
    static final class Loader extends PaperHolderCompletionPlanTest.Loader {
        final JarFile library;
        Loader(Path paper,Path lib) throws IOException { super(paper); library=new JarFile(lib.toFile()); }
        @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
            boolean raw=name.startsWith("ca.spottedleaf.concurrentutil.") || name.equals(S+"FullChunkStatus");
            if (!raw && !KEEP.containsKey(name)) return super.findClass(name);
            try {
                String internal=name.replace('.','/'); JarFile source=name.startsWith("ca.spottedleaf.concurrentutil.")?library:jar;
                byte[] input; try (InputStream in=source.getInputStream(source.getJarEntry(internal+".class"))) { input=in.readAllBytes(); }
                if (record) NativeInputs.record(this,internal,input);
                if (raw) return defineClass(name,input,0,input.length);
                if (name.equals(M+"NewChunkHolder")) {
                    Set<String> fields=new HashSet<>(KEEP.get(name));
                    fields.addAll(PaperHolderCompletionPlanTest.KEEP.get(name));
                    return defineLayout(name,input,fields);
                }
                ClassWriter cw=new ClassWriter(0); cw.visit(V21,ACC_PUBLIC,internal,null,"java/lang/Object",null);
                new ClassReader(input).accept(new ClassVisitor(ASM9) {
                    @Override public FieldVisitor visitField(int access,String field,String desc,String signature,Object value) {
                        return KEEP.get(name).contains(field)?cw.visitField(access,field,desc,null,value):null;
                    }
                },ClassReader.SKIP_CODE|ClassReader.SKIP_DEBUG|ClassReader.SKIP_FRAMES);
                MethodVisitor m=cw.visitMethod(ACC_PUBLIC,"<init>","()V",null,null); m.visitCode();
                m.visitVarInsn(ALOAD,0); m.visitMethodInsn(INVOKESPECIAL,"java/lang/Object","<init>","()V",false);
                m.visitInsn(RETURN); m.visitMaxs(1,1); m.visitEnd(); cw.visitEnd();
                byte[] bytes=cw.toByteArray(); return defineClass(name,bytes,0,bytes.length);
            } catch (IOException e) { throw new ClassNotFoundException(name,e); }
        }
        @Override public void close() throws IOException { super.close(); library.close(); }
    }
    static Loader loader;
    Object world,chunk,cache,holder,scheduler,manager,vanilla,fullRegistry,holderRegistry;
    PaperChunkRegistrationPlan reader;
    final Resource resource=new Resource("registration-layout","world/3/-2");
    static final long KEY=(3 & 0xffffffffL) | ((-2 & 0xffffffffL)<<32);
    static Class<?> type(String name) throws Exception { return Class.forName(name,true,loader); }
    static Object node(String name) throws Exception { return type(name).getConstructor().newInstance(); }
    static Field field(Object owner,String name) throws Exception { Field f=owner.getClass().getDeclaredField(name); f.setAccessible(true); return f; }
    static void set(Object owner,String name,Object value) throws Exception { field(owner,name).set(owner,value); }
    static Object get(Object owner,String name) throws Exception { return field(owner,name).get(owner); }
    static void put(Object map,long key,Object value) throws Exception { map.getClass().getMethod("put",long.class,Object.class).invoke(map,key,value); }
    @BeforeAll static void open() throws Exception {
        String paper=System.getenv("CUSTODY_PAPER_JAR"), library=System.getenv("CUSTODY_CONCURRENTUTIL_JAR");
        Assumptions.assumeTrue(paper!=null && library!=null,"opt-in pinned Paper and concurrentutil required");
        loader=new Loader(Path.of(paper),Path.of(library));
    }
    @AfterAll static void close() throws Exception { if (loader!=null) loader.close(); }
    @BeforeEach void setup() throws Exception {
        chunk=node("net.minecraft.world.level.chunk.LevelChunk"); world=node(S+"ServerLevel"); cache=node(S+"ServerChunkCache");
        holder=node(M+"NewChunkHolder"); scheduler=node(M+"ChunkTaskScheduler"); manager=node(M+"ChunkHolderManager"); vanilla=node(S+"ChunkHolder");
        fullRegistry=node(PaperLongRegistryPlanTest.NAME); holderRegistry=node(PaperLongRegistryPlanTest.NAME);
        set(chunk,"level",world); set(chunk,"chunkAndHolder",holder);
        set(world,"chunkSource",cache); set(world,"chunkTaskScheduler",scheduler); set(cache,"level",world); set(cache,"fullChunks",fullRegistry);
        set(holder,"world",world); set(holder,"chunkX",3); set(holder,"chunkZ",-2); set(holder,"scheduler",scheduler);
        set(holder,"currentChunk",chunk); set(holder,"unloaded",false); set(holder,"currentFullChunkStatus",type(S+"FullChunkStatus").getField("FULL").get(null));
        set(holder,"vanillaChunkHolder",vanilla); set(vanilla,"newChunkHolder",holder);
        set(scheduler,"world",world); set(scheduler,"chunkHolderManager",manager); set(manager,"world",world); set(manager,"taskScheduler",scheduler);
        set(manager,"chunkHolders",holderRegistry); put(fullRegistry,KEY,chunk); put(holderRegistry,KEY,holder);
        PaperHolderCompletionPlanTest.populate(holder,chunk,loader);
        reader=new PaperChunkRegistrationPlan(chunk,1024,1024);
    }
    BindingPlan read() { return reader.read(chunk,world,3,-2,resource); }
    @Test void binderLookupUsesActualNonloadingPrimitiveKeyRegistryMethod() throws Exception {
        // The production candidate resolves this table directly; pinned CraftChunk
        // has no zero-argument getHandle and its status-taking getter may load.
        Method lookup=fullRegistry.getClass().getMethod("get",long.class);
        assertSame(chunk,lookup.invoke(fullRegistry,KEY));
        assertNull(lookup.invoke(fullRegistry,KEY+1));
        assertSame(chunk,lookup.invoke(fullRegistry,KEY));
        assertDoesNotThrow(this::read);
    }
    @Test void coherentRegistriesAndFullStatusesAreAcceptedWithoutWholeBindingMovingOwners() throws Exception {
        for (String status:List.of("FULL","BLOCK_TICKING","ENTITY_TICKING")) {
            set(holder,"currentFullChunkStatus",type(S+"FullChunkStatus").getField(status).get(null));
            BindingPlan p=read(); assertEquals(Set.of(resource),p.resources()); assertTrue(p.storage().isEmpty());
            assertTrue(p.fixedStorage().stream().noneMatch(s -> s.root()==chunk || s.root()==world || s.root()==holder));
        }
    }
    @Test void everyProjectedAncestryEdgeRevokesOnIdenticalStore() throws Exception {
        BindingPlan plan=read();
        for (BindingPlan.Edge e:plan.edges()) {
            CustodyLedger l=new CustodyLedger(() -> true,8); WriteBoundary b=new WriteBoundary(l,512);
            Lease lease=b.bindAndAcquire("helper",this::read); Receipt old=l.receipt(lease); Field f=e.field();
            Object reference=f.getType().isPrimitive()?null:f.get(e.owner());
            try (Write ignored=b.beforeField(e.owner(),f.getDeclaringClass(),f.getName(),f.getType().descriptorString(),reference,"identical ancestry")) {}
            assertFalse(l.validate(old),f.toString()); assertEquals(State.LOST,l.receipt(lease).state(),f.toString());
        }
    }
    @Test void unrelatedWorldHolderCacheAndManagerCountersRemainWritable() throws Exception {
        CustodyLedger l=new CustodyLedger(() -> true,8); WriteBoundary b=new WriteBoundary(l,512);
        Lease lease=b.bindAndAcquire("helper",this::read); Receipt old=l.receipt(lease);
        for (var pair:List.of(new Object[]{world,"emptyTime"},new Object[]{holder,"lastAutoSave"},new Object[]{cache,"lastInhabitedUpdate"},new Object[]{manager,"currentTick"})) {
            Field f=field(pair[0],(String)pair[1]);
            try (Write ignored=b.beforeField(pair[0],f.getDeclaringClass(),f.getName(),f.getType().descriptorString(),null,"unrelated counter")) {}
        }
        assertTrue(l.validate(old));
    }
    @Test void detachedEqualCoordinateChunkAndHolderRegistryReplacementAreRefused() throws Exception {
        Object replacement=node("net.minecraft.world.level.chunk.LevelChunk"); put(fullRegistry,KEY,replacement);
        assertThrows(IllegalArgumentException.class,this::read); put(fullRegistry,KEY,chunk);
        put(holderRegistry,KEY,node(M+"NewChunkHolder")); assertThrows(IllegalArgumentException.class,this::read);
    }
    @Test void wrongWorldCurrentChunkBacklinkAndCoordinatesAreRefused() throws Exception {
        for (var pair:List.of(new Object[]{cache,"level"},new Object[]{holder,"world"},new Object[]{scheduler,"world"},new Object[]{manager,"world"},
                new Object[]{holder,"currentChunk"},new Object[]{vanilla,"newChunkHolder"},new Object[]{manager,"taskScheduler"})) {
            Object before=get(pair[0],(String)pair[1]); set(pair[0],(String)pair[1],null);
            assertThrows(IllegalArgumentException.class,this::read); set(pair[0],(String)pair[1],before);
        }
        set(holder,"chunkX",4); assertThrows(IllegalArgumentException.class,this::read); set(holder,"chunkX",3);
        set(holder,"chunkZ",2); assertThrows(IllegalArgumentException.class,this::read);
    }
    @Test void unloadInaccessibleMissingRegistryAndCapacityDenyWithoutPublishing() throws Exception {
        set(holder,"unloaded",true); assertThrows(IllegalArgumentException.class,this::read); set(holder,"unloaded",false);
        set(holder,"currentFullChunkStatus",type(S+"FullChunkStatus").getField("INACCESSIBLE").get(null)); assertThrows(IllegalArgumentException.class,this::read);
        set(holder,"currentFullChunkStatus",type(S+"FullChunkStatus").getField("FULL").get(null)); set(cache,"fullChunks",null);
        CustodyLedger l=new CustodyLedger(() -> true,8); WriteBoundary b=new WriteBoundary(l,512);
        assertThrows(IllegalArgumentException.class,() -> b.bindAndAcquire("helper",this::read)); assertEquals(0,b.boundObjects());
        set(cache,"fullChunks",fullRegistry); WriteBoundary small=new WriteBoundary(l,1);
        assertThrows(IllegalStateException.class,() -> small.bindAndAcquire("helper",this::read)); assertEquals(0,small.boundObjects());
    }
}
