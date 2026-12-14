package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.jar.*;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import static org.objectweb.asm.Opcodes.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;
import com.softmax.craftmax.custody.PaperBlockEntityPlan.*;

/** Original pinned input/layout fixtures, stripped execution. Actual native
 * Map.get/Level.getBlockEntity proof is a separate disposable-Paper gate. */
class PaperBlockEntityPlanTest {
    static final String N="net.minecraft.", C=N+"world.level.chunk.", B=N+"world.level.block.entity.";
    static final Map<String,Set<String>> KEEP=Map.ofEntries(
        Map.entry(C+"LevelChunk",Set.of("level")), Map.entry(C+"ChunkAccess",Set.of("locX","locZ","blockEntities","pendingBlockEntities")),
        Map.entry(N+"server.level.ServerLevel",Set.of("emptyTime")), Map.entry(N+"world.level.Level",Set.of("capturedTileEntities")),
        Map.entry(N+"core.BlockPos",Set.of()), Map.entry(N+"core.Vec3i",Set.of("x","y","z")),
        Map.entry(B+"BlockEntity",Set.of("level","worldPosition","remove","blockState")),
        Map.entry(B+"ChestBlockEntity",Set.of("openersCounter")), Map.entry(B+"BarrelBlockEntity",Set.of()),
        Map.entry(B+"ShulkerBoxBlockEntity",Set.of()));
    static final class Loader extends ClassLoader implements AutoCloseable {
        final JarFile jar; boolean record=true;
        Loader(Path paper) throws IOException { super(PaperBlockEntityPlanTest.class.getClassLoader()); jar=new JarFile(paper.toFile()); }
        @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
            if (!KEEP.containsKey(name)) {
                String internal=name.replace('.','/'); ClassWriter cw=new ClassWriter(0);
                cw.visit(V21,ACC_PUBLIC,internal,null,"java/lang/Object",null); constructor(cw,internal,"java/lang/Object"); cw.visitEnd();
                byte[] bytes=cw.toByteArray(); return defineClass(name,bytes,0,bytes.length);
            }
            try {
                String internal=name.replace('.','/'); byte[] input;
                try (InputStream in=jar.getInputStream(jar.getJarEntry(internal+".class"))) { input=in.readAllBytes(); }
                if (record) NativeInputs.record(this,internal,input);
                String parent=switch(name) {
                    case C+"LevelChunk" -> C+"ChunkAccess";
                    case N+"server.level.ServerLevel" -> N+"world.level.Level";
                    case N+"core.BlockPos" -> N+"core.Vec3i";
                    case B+"ChestBlockEntity",B+"BarrelBlockEntity",B+"ShulkerBoxBlockEntity" -> B+"BlockEntity";
                    default -> "java.lang.Object";
                };
                parent=parent.replace('.','/'); ClassWriter cw=new ClassWriter(0); cw.visit(V21,ACC_PUBLIC,internal,null,parent,null);
                new ClassReader(input).accept(new ClassVisitor(ASM9) {
                    @Override public FieldVisitor visitField(int a,String f,String d,String s,Object v) {
                        return KEEP.get(name).contains(f)?cw.visitField(a,f,d,null,v):null;
                    }
                },ClassReader.SKIP_CODE|ClassReader.SKIP_DEBUG|ClassReader.SKIP_FRAMES);
                constructor(cw,internal,parent);
                if (name.equals(N+"core.Vec3i")) {
                    MethodVisitor m=cw.visitMethod(ACC_PUBLIC,"hashCode","()I",null,null); m.visitCode();
                    m.visitVarInsn(ALOAD,0); m.visitFieldInsn(GETFIELD,internal,"y","I");
                    m.visitVarInsn(ALOAD,0); m.visitFieldInsn(GETFIELD,internal,"z","I"); m.visitIntInsn(BIPUSH,31); m.visitInsn(IMUL); m.visitInsn(IADD);
                    m.visitIntInsn(BIPUSH,31); m.visitInsn(IMUL); m.visitVarInsn(ALOAD,0); m.visitFieldInsn(GETFIELD,internal,"x","I"); m.visitInsn(IADD);
                    m.visitInsn(IRETURN); m.visitMaxs(3,1); m.visitEnd();
                }
                cw.visitEnd(); byte[] bytes=cw.toByteArray(); return defineClass(name,bytes,0,bytes.length);
            } catch (IOException e) { throw new ClassNotFoundException(name,e); }
        }
        static void constructor(ClassWriter cw,String owner,String parent) {
            MethodVisitor m=cw.visitMethod(ACC_PUBLIC,"<init>","()V",null,null); m.visitCode();
            m.visitVarInsn(ALOAD,0); m.visitMethodInsn(INVOKESPECIAL,parent,"<init>","()V",false); m.visitInsn(RETURN); m.visitMaxs(1,1); m.visitEnd();
        }
        @Override public void close() throws IOException { jar.close(); }
    }
    static Loader loader;
    Object chunk,world,left,right,leftPos,rightPos;
    Map<Object,Object> members,pending,captured;
    PaperBlockEntityPlan reader;
    final Resource resource=new Resource("block-entity-layout","world/3/-2");
    final Position a=new Position(48,64,-32), b=new Position(49,64,-32);
    static Field field(Object root,String name) throws Exception {
        for (Class<?> c=root.getClass();c!=null;c=c.getSuperclass()) {
            try { Field f=c.getDeclaredField(name); f.setAccessible(true); return f; } catch (NoSuchFieldException ignored) {}
        }
        throw new NoSuchFieldException(name);
    }
    static Object get(Object root,String name) throws Exception { return field(root,name).get(root); }
    static void set(Object root,String name,Object value) throws Exception { field(root,name).set(root,value); }
    static Object node(String name) throws Exception { return Class.forName(name,true,loader).getConstructor().newInstance(); }
    Object pos(Position p) throws Exception { Object v=node(N+"core.BlockPos"); set(v,"x",p.x()); set(v,"y",p.y()); set(v,"z",p.z()); return v; }
    Object entity(Position p,String type) throws Exception {
        Object e=node(B+type); set(e,"level",world); set(e,"worldPosition",pos(p)); return e;
    }
    @BeforeAll static void open() throws Exception {
        String paper=System.getenv("CUSTODY_PAPER_JAR"); Assumptions.assumeTrue(paper!=null,"opt-in pinned Paper required");
        loader=new Loader(Path.of(paper));
    }
    @AfterAll static void close() throws Exception { if (loader!=null) loader.close(); }
    @BeforeEach void setup() throws Exception {
        chunk=node(C+"LevelChunk"); world=node(N+"server.level.ServerLevel"); set(chunk,"level",world); set(chunk,"locX",3); set(chunk,"locZ",-2);
        members=new HashMap<>(); pending=new HashMap<>(); captured=new LinkedHashMap<>();
        set(chunk,"blockEntities",members); set(chunk,"pendingBlockEntities",pending); set(world,"capturedTileEntities",captured);
        left=entity(a,"ChestBlockEntity"); right=entity(b,"ChestBlockEntity");
        leftPos=pos(a); rightPos=pos(b); members.put(leftPos,left); members.put(rightPos,right);
        reader=new PaperBlockEntityPlan(chunk,1024,1024);
    }
    BindingPlan read() { return reader.read(chunk,world,List.of(new Target(a,left),new Target(b,right)),resource); }
    @Test void twoHalvesAndEmptySelectedPositionAdmitWithoutRecursingIntoValues() {
        BindingPlan p=read(); assertEquals(Set.of(resource),p.resources()); assertTrue(p.storage().isEmpty());
        for (var f:p.fixedStorage()) assertNotSame(left,f.root());
        for (var f:p.fixedStorage()) assertNotSame(right,f.root());
        assertNotNull(reader.read(chunk,world,List.of(new Target(new Position(50,64,-32),null)),resource));
    }
    @Test void allSupportedContainersAndNegativeExtremeCoordinateHashingAdmit() throws Exception {
        for (String type:List.of("ChestBlockEntity","BarrelBlockEntity","ShulkerBoxBlockEntity")) {
            left=entity(a,type); members.put(leftPos,left); assertNotNull(read());
        }
        for (Position p:List.of(new Position(Integer.MIN_VALUE,-2048,Integer.MAX_VALUE),new Position(-1,2047,-1),new Position(0,0,0))) {
            set(chunk,"locX",p.x()>>4); set(chunk,"locZ",p.z()>>4); members.clear(); Object e=entity(p,"ChestBlockEntity"); members.put(pos(p),e);
            assertNotNull(reader.read(chunk,world,List.of(new Target(p,e)),resource));
        }
    }
    @Test void independentlyNamedMandatoryRootsAndFieldsAreFixed() throws Exception {
        BindingPlan p=read(); Set<Object> roots=Collections.newSetFromMap(new IdentityHashMap<>());
        p.fixedStorage().forEach(f -> { assertEquals(Set.of(resource),f.resources()); roots.add(f.root()); });
        for (Object root:List.of(members,pending,captured,leftPos,rightPos,get(left,"worldPosition"),get(right,"worldPosition"))) assertTrue(roots.contains(root));
        for (Object root:List.of(members,pending,captured)) {
            Object[] table=(Object[])get(root,"table"); if (table==null) continue;
            assertTrue(roots.contains(table));
            for (Object first:table) for (Object n=first;n!=null;n=get(n,"next")) assertTrue(roots.contains(n));
        }
        var expected=new IdentityHashMap<Object,Set<String>>();
        expected.put(chunk,Set.of("level","locX","locZ","blockEntities","pendingBlockEntities"));
        expected.put(world,Set.of("capturedTileEntities"));
        expected.put(left,Set.of("level","worldPosition","remove","blockState")); expected.put(right,expected.get(left));
        var actual=new IdentityHashMap<Object,Set<String>>();
        p.edges().forEach(e -> { assertNull(e.graph()); actual.computeIfAbsent(e.owner(),ignored -> new HashSet<>()).add(e.field().getName()); });
        assertEquals(expected.size(),actual.size()); expected.forEach((owner,fields) -> assertEquals(fields,actual.get(owner)));
    }
    @Test void everyFixedRootAndFieldLosesOnEqualWriteEvenUnderHelperPermit() throws Exception {
        BindingPlan p=read();
        for (var root:p.fixedStorage()) {
            CustodyLedger l=new CustodyLedger(() -> true,8); WriteBoundary boundary=new WriteBoundary(l,1024);
            Lease lease=boundary.bindAndAcquire("helper",this::read); Receipt prior=l.receipt(lease);
            l.helperWrite(lease,prior,List.of(resource),() -> true,() -> { try (Write w=boundary.before(root.root(),null,"equal membership storage")) {} });
            assertFalse(l.validate(prior)); assertEquals(State.LOST,l.receipt(lease).state());
        }
        for (var edge:p.edges()) {
            CustodyLedger l=new CustodyLedger(() -> true,8); WriteBoundary boundary=new WriteBoundary(l,1024);
            Lease lease=boundary.bindAndAcquire("helper",this::read); Receipt prior=l.receipt(lease); Field f=edge.field();
            Object reference=f.getType().isPrimitive()?null:f.get(edge.owner());
            l.helperWrite(lease,prior,List.of(resource),() -> true,() -> {
                try (Write w=boundary.beforeField(edge.owner(),f.getDeclaringClass(),f.getName(),f.getType().descriptorString(),reference,"equal membership edge")) {}
            });
            assertFalse(l.validate(prior),f.toString()); assertEquals(State.LOST,l.receipt(lease).state());
        }
    }
    @Test void identicalContentEntityReplacementOnEitherHalfCannotRetainReceiptOrGeneration() throws Exception {
        for (boolean other:List.of(false,true)) {
            CustodyLedger l=new CustodyLedger(() -> true,8); WriteBoundary boundary=new WriteBoundary(l,1024);
            Lease first=boundary.bindAndAcquire("helper",this::read); Receipt prior=l.receipt(first);
            Object replacement=entity(other?b:a,"ChestBlockEntity");
            try (Write w=boundary.before(members,replacement,"equal-content replacement")) { members.put(other?rightPos:leftPos,replacement); }
            assertFalse(l.validate(prior)); assertThrows(IllegalArgumentException.class,this::read);
            if (other) right=replacement; else left=replacement;
            Lease next=boundary.bindAndAcquire("helper",this::read); Receipt current=l.receipt(next);
            assertTrue(current.leaseGeneration()>prior.leaseGeneration()); assertTrue(l.validate(current));
            assertThrows(IllegalStateException.class,() -> l.helperWrite(next,prior,List.of(resource),() -> true,() -> fail("stale receipt mutated replacement")));
            l.release(next);
        }
    }
    @Test void pendingCapturedOrDuplicateCoordinateEntriesRefuseEvenIfIdentityMatches() throws Exception {
        pending.put(pos(a),left); assertThrows(IllegalArgumentException.class,this::read); pending.clear();
        captured.put(pos(a),left); assertThrows(IllegalArgumentException.class,this::read); captured.clear();
        members.put(pos(a),left); assertThrows(IllegalArgumentException.class,this::read);
    }
    @Test void wrongWorldRemovedDetachedPositionAndDuplicateTargetRefuse() throws Exception {
        set(left,"level",node(N+"server.level.ServerLevel")); assertThrows(IllegalArgumentException.class,this::read); set(left,"level",world);
        set(right,"remove",true); assertThrows(IllegalArgumentException.class,this::read); set(right,"remove",false);
        Object p=get(right,"worldPosition"); set(right,"worldPosition",pos(a)); assertThrows(IllegalArgumentException.class,this::read); set(right,"worldPosition",p);
        assertThrows(IllegalArgumentException.class,() -> reader.read(chunk,world,List.of(new Target(a,left),new Target(a,left)),resource));
        assertThrows(IllegalArgumentException.class,() -> reader.read(chunk,world,List.of(new Target(new Position(64,64,-32),null)),resource));
        assertThrows(IllegalArgumentException.class,() -> reader.read(chunk,world,List.of(),resource));
    }
    @Test void malformedHashBucketSizeCyclesAndNullValueRefuse() throws Exception {
        Object[] table=(Object[])get(members,"table"); int slot=0; while (table[slot]==null) slot++;
        Object n=table[slot]; int hash=(Integer)get(n,"hash"); set(n,"hash",hash^1); assertThrows(IllegalArgumentException.class,this::read); set(n,"hash",hash);
        int other=(slot+1)%table.length; Object saved=table[other]; table[other]=n;
        assertThrows(IllegalArgumentException.class,this::read); table[other]=saved;
        Object next=get(n,"next"); set(n,"next",n); assertThrows(IllegalArgumentException.class,this::read); set(n,"next",next);
        set(members,"size",3); assertThrows(IllegalArgumentException.class,this::read); set(members,"size",2);
        Object value=get(n,"value"); set(n,"value",null); assertThrows(IllegalArgumentException.class,this::read); set(n,"value",value);
        assertNotNull(read());
    }
    @Test void linkedMapOrderAndAccessOrderCannotLaunderLookup() throws Exception {
        LinkedHashMap<Object,Object> linked=new LinkedHashMap<>(); linked.putAll(members); set(chunk,"blockEntities",linked);
        assertNotNull(read()); Object first=get(linked,"head"), tail=get(linked,"tail");
        set(first,"before",tail); assertThrows(IllegalArgumentException.class,this::read); set(first,"before",null);
        set(linked,"tail",null); assertThrows(IllegalArgumentException.class,this::read); set(linked,"tail",tail);
        set(linked,"accessOrder",true); assertThrows(IllegalArgumentException.class,this::read);
    }
    @Test void mapSubclassAndMutablePositionSubclassAreRefusedWithoutCallbacks() throws Exception {
        set(chunk,"blockEntities",new HashMap<>() { @Override public Object get(Object key) { fail("map callback"); return null; } });
        assertThrows(IllegalArgumentException.class,this::read); set(chunk,"blockEntities",members);
        Object key=new Object() { @Override public int hashCode() { return 1; } };
        members.put(key,left); assertThrows(IllegalArgumentException.class,this::read);
    }
    @Test void initialWriterCapacityAndAdmissionRefusalsPublishNoFixedAuthority() throws Exception {
        for (int mode=0;mode<3;mode++) {
            CustodyLedger l=new CustodyLedger(() -> true,ignored -> modeAdmission[0],8);
            modeAdmission[0]=mode!=2; WriteBoundary boundary=new WriteBoundary(l,mode==1?1:1024);
            if (mode==0) {
                try (Write w=boundary.before(members,null,"initial unbound writer")) { assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",this::read)); }
            } else assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",this::read));
            modeAdmission[0]=true; Lease control=l.acquire("control",List.of(resource)); Receipt prior=l.receipt(control);
            for (var f:read().fixedStorage()) { try (Write w=boundary.before(f.root(),null,"failed plan leaked fixed authority")) {} assertTrue(l.validate(prior)); }
            for (var e:read().edges()) { Field f=e.field(); try (Write w=boundary.beforeField(e.owner(),f.getDeclaringClass(),f.getName(),f.getType().descriptorString(),null,"failed plan leaked edge")) {} assertTrue(l.validate(prior)); }
        }
    }
    final boolean[] modeAdmission={true};
}
