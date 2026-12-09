package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.jar.*;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import static org.objectweb.asm.Opcodes.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Pinned original field layouts with stripped server initialization; actual
 * bootstrap UUID map/concurrentutil ID map. Not native production qualification. */
class PaperEntityRegistrationPlanTest {
    static final String E="net.minecraft.world.entity.", C="org.bukkit.craftbukkit.entity.";
    static final String L="ca.spottedleaf.moonrise.patches.chunk_system.level.entity.";
    static final String WORLD="net.minecraft.server.level.ServerLevel", BASE="net.minecraft.world.level.Level";
    static final String STATUS="net.minecraft.server.level.FullChunkStatus";
    static final Map<String,Set<String>> KEEP=Map.ofEntries(
        Map.entry(C+"CraftEntity",Set.of("entity")),Map.entry(C+"CraftAllay",Set.of()),Map.entry(C+"CraftIronGolem",Set.of()),
        Map.entry(E+"Entity",Set.of("bukkitEntity","level","id","uuid","valid","removalReason","chunkStatus","updatingSectionStatus")),
        Map.entry(E+"Entity$RemovalReason",Set.of()),Map.entry(E+"animal.allay.Allay",Set.of()),Map.entry(E+"animal.IronGolem",Set.of()),
        Map.entry(WORLD,Set.of()),Map.entry(BASE,Set.of("entityLookup")),
        Map.entry(L+"EntityLookup",Set.of("world","entityById","entityByUUID")),Map.entry(L+"server.ServerEntityLookup",Set.of("serverWorld")));
    static final class Loader extends ClassLoader implements AutoCloseable {
        final JarFile paper,library;boolean record=true;
        Loader(Path p,Path l) throws IOException { super(ClassLoader.getPlatformClassLoader());paper=new JarFile(p.toFile());library=new JarFile(l.toFile()); }
        @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
            String internal=name.replace('.','/');JarFile jar=name.startsWith("ca.spottedleaf.concurrentutil.")?library:paper;
            JarEntry entry=jar.getJarEntry(internal+".class");if(entry==null) throw new ClassNotFoundException(name);
            try(InputStream in=jar.getInputStream(entry)) {
                byte[] original=in.readAllBytes();if(record) NativeInputs.record(this,internal,original);
                if(!KEEP.containsKey(name)) {
                    if(!name.startsWith("ca.spottedleaf.concurrentutil.") && !name.equals(STATUS) && !name.equals("net.minecraft.world.level.entity.Visibility")) throw new ClassNotFoundException(name);
                    return defineClass(name,original,0,original.length);
                }
                String parent="java.lang.Object";
                if(name.equals(WORLD)) parent=BASE;
                else if(name.equals(L+"server.ServerEntityLookup")) parent=L+"EntityLookup";
                else if(name.equals(C+"CraftAllay") || name.equals(C+"CraftIronGolem")) parent=C+"CraftEntity";
                else if(name.equals(E+"animal.allay.Allay") || name.equals(E+"animal.IronGolem")) parent=E+"Entity";
                ClassWriter cw=new ClassWriter(0);String superName=parent.replace('.','/');cw.visit(V21,ACC_PUBLIC,internal,null,superName,null);
                new ClassReader(original).accept(new ClassVisitor(ASM9) {
                    @Override public FieldVisitor visitField(int access,String field,String desc,String sig,Object value) {
                        return KEEP.get(name).contains(field)?cw.visitField(access,field,desc,null,value):null;
                    }
                },ClassReader.SKIP_CODE|ClassReader.SKIP_DEBUG|ClassReader.SKIP_FRAMES);
                MethodVisitor m=cw.visitMethod(ACC_PUBLIC,"<init>","()V",null,null);m.visitCode();m.visitVarInsn(ALOAD,0);
                m.visitMethodInsn(INVOKESPECIAL,superName,"<init>","()V",false);m.visitInsn(RETURN);m.visitMaxs(1,1);m.visitEnd();cw.visitEnd();
                byte[] data=cw.toByteArray();return defineClass(name,data,0,data.length);
            } catch(IOException failure) { throw new ClassNotFoundException(name,failure); }
        }
        public void close() throws IOException { paper.close();library.close(); }
    }
    static Loader loader;Object helper,entity,world,lookup,idMap;ConcurrentHashMap<UUID,Object> uuidMap;UUID uuid;
    PaperEntityRegistrationPlan plan;
    static final Resource A=new Resource("registration","equipment"), B=new Resource("registration","world");
    @BeforeAll static void open() throws Exception {
        String p=System.getenv("CUSTODY_PAPER_JAR"),l=System.getenv("CUSTODY_CONCURRENTUTIL_JAR");
        Assumptions.assumeTrue(p!=null && l!=null,"pinned Paper/concurrentutil inputs required");loader=new Loader(Path.of(p),Path.of(l));
    }
    @AfterAll static void close() throws Exception { if(loader!=null) loader.close(); }
    static Class<?> type(String name) throws Exception { return Class.forName(name,true,loader); }
    static Object node(String name) throws Exception { return type(name).getConstructor().newInstance(); }
    static Field field(Object owner,String name) throws Exception {
        for(Class<?> t=owner.getClass();t!=null;t=t.getSuperclass()) try { Field f=t.getDeclaredField(name);f.setAccessible(true);return f; } catch(NoSuchFieldException missing) {}
        throw new NoSuchFieldException(name);
    }
    static Object get(Object owner,String name) throws Exception { return field(owner,name).get(owner); }
    static void set(Object owner,String name,Object value) throws Exception { field(owner,name).set(owner,value); }
    @BeforeEach void setup() throws Exception { setup(false); }
    void setup(boolean golem) throws Exception {
        helper=node(C+(golem?"CraftIronGolem":"CraftAllay"));entity=node(E+(golem?"animal.IronGolem":"animal.allay.Allay"));
        world=node(WORLD);lookup=node(L+"server.ServerEntityLookup");idMap=node(PaperLongRegistryPlanTest.NAME);uuid=new UUID(3,7);uuidMap=new ConcurrentHashMap<>();uuidMap.put(uuid,entity);
        idMap.getClass().getMethod("put",long.class,Object.class).invoke(idMap,17L,entity);
        set(helper,"entity",entity);set(entity,"bukkitEntity",helper);set(entity,"level",world);set(entity,"id",17);set(entity,"uuid",uuid);set(entity,"valid",true);
        set(entity,"chunkStatus",type(STATUS).getField("ENTITY_TICKING").get(null));set(world,"entityLookup",lookup);
        set(lookup,"world",world);set(lookup,"serverWorld",world);set(lookup,"entityById",idMap);set(lookup,"entityByUUID",uuidMap);
        plan=new PaperEntityRegistrationPlan(helper,2048,1024);
    }
    BindingPlan read() { return plan.read(helper,world,Set.of(A,B)); }
    Lease acquire(CustodyLedger ledger,WriteBoundary b) { return b.bindAndAcquire("helper",this::read); }
    void equal(WriteBoundary b,Object owner,String name) throws Exception {
        Field f=field(owner,name);try(Write ignored=b.beforeField(owner,f.getDeclaringClass(),name,f.getType().descriptorString(),f.getType().isPrimitive()?null:f.get(owner),"identical native registration")) {}
    }
    @Test void bothHelperKindsAndAccessibleStatusesComposeEveryConsumerWithoutLeasingWholeEntities() throws Exception {
        for(boolean golem:List.of(false,true)) {
            setup(golem);
            for(String status:List.of("FULL","BLOCK_TICKING","ENTITY_TICKING")) {
                set(entity,"chunkStatus",type(STATUS).getField(status).get(null));BindingPlan p=read();assertEquals(Set.of(A,B),p.resources());assertTrue(p.storage().isEmpty());
                assertTrue(p.fixedStorage().stream().noneMatch(s->s.root()==entity || s.root()==world || s.root()==helper));
                CustodyLedger ledger=new CustodyLedger(()->true,8);WriteBoundary b=new WriteBoundary(ledger,8192);Lease l=acquire(ledger,b);assertTrue(ledger.validate(ledger.receipt(l)));
                try(Write ignored=b.before(new Object(),null,"unrelated activity")) {} assertTrue(ledger.validate(ledger.receipt(l)));
            }
        }
    }
    @Test void everyBacklinkLifecycleAndRegistryEdgeIdenticalAttemptLoses() throws Exception {
        for(Object owner:List.of(helper,entity,world,lookup)) {
            List<String> names=owner==helper?List.of("entity"):owner==entity?List.of("bukkitEntity","level","id","uuid","valid","removalReason","chunkStatus","updatingSectionStatus"):
                owner==world?List.of("entityLookup"):List.of("world","serverWorld","entityById","entityByUUID");
            for(String name:names) { CustodyLedger ledger=new CustodyLedger(()->true,8);WriteBoundary b=new WriteBoundary(ledger,8192);Lease l=acquire(ledger,b);Receipt old=ledger.receipt(l);equal(b,owner,name);assertEquals(State.LOST,ledger.receipt(l).state(),name);assertFalse(ledger.validate(old)); }
        }
    }
    @Test void helperCannotBorrowFixedPermitAndTwoIndependentConsumersLose() throws Exception {
        CustodyLedger ledger=new CustodyLedger(()->true,8);WriteBoundary b=new WriteBoundary(ledger,8192);
        Lease a=b.bindAndAcquire("a",()->plan.read(helper,world,Set.of(A))),c=b.bindAndAcquire("b",()->plan.read(helper,world,Set.of(B)));
        Receipt oldA=ledger.receipt(a),oldB=ledger.receipt(c);
        ledger.helperWrite(a,oldA,Set.of(A),()->true,()->equal(b,entity,"uuid"));assertFalse(ledger.validate(oldA));assertFalse(ledger.validate(oldB));
    }
    @Test void mismatchedLookupAlternativesAndIdentityBacklinksRefuseAtomically() throws Exception {
        for(Object owner:List.of(helper,entity,world,lookup)) {
            for(String name:owner==helper?List.of("entity"):owner==entity?List.of("bukkitEntity","level","uuid"):owner==world?List.of("entityLookup"):List.of("world","serverWorld","entityById","entityByUUID")) {
                Object original=get(owner,name);set(owner,name,null);CustodyLedger ledger=new CustodyLedger(()->true,8);WriteBoundary b=new WriteBoundary(ledger,8192);
                assertThrows(IllegalArgumentException.class,()->acquire(ledger,b),name);assertEquals(0,b.boundObjects());set(owner,name,original);
            }
        }
        uuidMap.put(uuid,new Object());assertThrows(IllegalArgumentException.class,this::read);uuidMap.put(uuid,entity);
        idMap.getClass().getMethod("put",long.class,Object.class).invoke(idMap,17L,new Object());assertThrows(IllegalArgumentException.class,this::read);
    }
    @Test void removedInvalidChangingInaccessibleAndWrongRuntimeRefuse() throws Exception {
        set(entity,"valid",false);assertThrows(IllegalArgumentException.class,this::read);set(entity,"valid",true);
        set(entity,"updatingSectionStatus",true);assertThrows(IllegalArgumentException.class,this::read);set(entity,"updatingSectionStatus",false);
        set(entity,"removalReason",node(E+"Entity$RemovalReason"));assertThrows(IllegalArgumentException.class,this::read);set(entity,"removalReason",null);
        set(entity,"chunkStatus",type(STATUS).getField("INACCESSIBLE").get(null));assertThrows(IllegalArgumentException.class,this::read);
        assertThrows(IllegalArgumentException.class,()->plan.read(new Object(),world,Set.of(A)));
        try(Loader unseen=new Loader(Path.of(System.getenv("CUSTODY_PAPER_JAR")),Path.of(System.getenv("CUSTODY_CONCURRENTUTIL_JAR")))) {
            unseen.record=false;Object shadow=Class.forName(C+"CraftAllay",true,unseen).getConstructor().newInstance();assertThrows(IllegalArgumentException.class,()->new PaperEntityRegistrationPlan(shadow,1024,1024));
        }
    }
    @Test void nativeAccessibilityInterpretationIsValidatedAndFixedForAllConsumers() throws Exception {
        Class<?> visibility=type("net.minecraft.world.level.entity.Visibility");
        List<Object> constants=new ArrayList<>();
        for(String name:List.of("INACCESSIBLE","FULL","BLOCK_TICKING","ENTITY_TICKING")) constants.add(type(STATUS).getField(name).get(null));
        for(String name:List.of("HIDDEN","TRACKED","TICKING")) constants.add(visibility.getField(name).get(null));
        for(Object value:constants) {
            CustodyLedger ledger=new CustodyLedger(()->true,8);WriteBoundary b=new WriteBoundary(ledger,8192);Lease l=acquire(ledger,b);
            Receipt old=ledger.receipt(l);equal(b,value,"ordinal");assertFalse(ledger.validate(old));
            Field ordinal=field(value,"ordinal");int original=ordinal.getInt(value);
            try { ordinal.setInt(value,original+1);assertThrows(IllegalArgumentException.class,this::read); }
            finally { ordinal.setInt(value,original); }
        }
        Object tracked=visibility.getField("TRACKED").get(null);
        for(String name:List.of("accessible","ticking")) {
            CustodyLedger ledger=new CustodyLedger(()->true,8);WriteBoundary b=new WriteBoundary(ledger,8192);Lease l=acquire(ledger,b);Receipt old=ledger.receipt(l);
            ledger.helperWrite(l,old,Set.of(A,B),()->true,()->equal(b,tracked,name));assertFalse(ledger.validate(old));
            Field f=field(tracked,name);boolean original=f.getBoolean(tracked);
            try { f.setBoolean(tracked,!original);assertThrows(IllegalArgumentException.class,this::read); } finally { f.setBoolean(tracked,original); }
        }
    }
    @Test void preexistingUnboundWriterAndStaleGenerationCannotPublishOrRefresh() throws Exception {
        CustodyLedger ledger=new CustodyLedger(()->true,8);WriteBoundary b=new WriteBoundary(ledger,8192);
        try(Write ignored=b.before(uuid,null,"unbound UUID store")) { assertThrows(IllegalStateException.class,()->acquire(ledger,b));assertEquals(0,b.boundObjects()); }
        Lease first=acquire(ledger,b);Receipt old=ledger.receipt(first);equal(b,lookup,"entityByUUID");ledger.release(first);Lease next=acquire(ledger,b);
        assertTrue(ledger.receipt(next).leaseGeneration()>old.leaseGeneration());assertThrows(IllegalStateException.class,()->ledger.helperWrite(next,old,Set.of(A,B),()->true,()->fail("stale")));assertTrue(ledger.validate(ledger.receipt(next)));
    }
}
