package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.jar.*;
import org.junit.jupiter.api.*;
import org.objectweb.asm.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Original pinned input provenance + stripped field-layout fixtures. NOT live
 * Paper or a normal-item grant. String storage uses actual bootstrap Java21. */
class PaperLanguagePlanTest {
    static final String L = "net.minecraft.locale.Language";
    static final Resource A = new Resource("inventory","language-a"), B = new Resource("inventory","language-b");
    static Loader loader;
    static Class<?> language, implementation;
    static Field active, capture, table, size;
    Object originalHooks, object, map;
    CustodyLedger ledger;
    WriteBoundary boundary;
    PaperLanguagePlan plan;
    Object writer;
    Class<?> writerType;
    int controlGrants;

    public static class Writer {
        public void field(Field f,Object owner,Object value) throws Exception { f.set(owner,value); }
        public void integer(Field f,Object owner,int value) throws Exception { f.setInt(owner,value); }
        public void array(Object[] slots,int index) { slots[index] = slots[index]; }
        public void bytes(byte[] slots) { slots[0] = slots[0]; }
    }
    static class Loader extends ClassLoader implements AutoCloseable {
        final JarFile jar;
        boolean record = true;
        Loader(Path path) throws IOException { super(PaperLanguagePlanTest.class.getClassLoader()); jar = new JarFile(path.toFile()); }
        @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
            if (!name.equals(L) && !name.equals(L+"$1")) throw new ClassNotFoundException(name);
            try (InputStream in = jar.getInputStream(jar.getJarEntry(name.replace('.','/')+".class"))) {
                byte[] raw = in.readAllBytes();
                ClassWriter out = new ClassWriter(0);
                String parent = name.equals(L) ? "java/lang/Object" : L.replace('.','/');
                out.visit(Opcodes.V21,Opcodes.ACC_PUBLIC,name.replace('.','/'),null,parent,null);
                new ClassReader(raw).accept(new ClassVisitor(Opcodes.ASM9) {
                    @Override public FieldVisitor visitField(int access,String field,String desc,String signature,Object value) {
                        return field.equals("instance") || field.equals("val$map1") ? out.visitField(access,field,desc,null,value) : null;
                    }
                },ClassReader.SKIP_CODE|ClassReader.SKIP_DEBUG|ClassReader.SKIP_FRAMES);
                MethodVisitor m=out.visitMethod(Opcodes.ACC_PUBLIC,"<init>","()V",null,null);
                m.visitCode(); m.visitVarInsn(Opcodes.ALOAD,0); m.visitMethodInsn(Opcodes.INVOKESPECIAL,parent,"<init>","()V",false);
                m.visitInsn(Opcodes.RETURN); m.visitMaxs(1,1); m.visitEnd(); out.visitEnd();
                if(record)NativeInputs.record(this,name.replace('.','/'),raw);
                byte[] bytes=out.toByteArray(); return defineClass(name,bytes,0,bytes.length);
            } catch (IOException e) { throw new ClassNotFoundException(name,e); }
        }
        @Override public void close() throws IOException { jar.close(); }
    }
    static Field field(Class<?> type,String name) throws Exception { Field f=type.getDeclaredField(name); f.setAccessible(true); return f; }
    @BeforeAll static void inputs() throws Exception {
        String path=System.getProperty("custody.paperJar",System.getenv("CUSTODY_PAPER_JAR"));
        Assumptions.assumeTrue(path!=null,"opt-in pinned Paper fixture requires CUSTODY_PAPER_JAR");
        loader=new Loader(Path.of(path)); language=Class.forName(L,true,loader); implementation=Class.forName(L+"$1",true,loader);
        active=field(language,"instance"); capture=field(implementation,"val$map1");
        Class<?> mapType=Class.forName("java.util.ImmutableCollections$MapN"); table=field(mapType,"table"); size=field(mapType,"size");
    }
    @AfterAll static void close() throws Exception { if(loader!=null)loader.close(); }
    @BeforeEach void setup() throws Exception {
        Field hooks=field(BoundaryHooks.class,"boundary"); originalHooks=hooks.get(null); hooks.set(null,null);
        ledger=new CustodyLedger(()->true,32); boundary=new WriteBoundary(ledger,128); BoundaryHooks.install(boundary);
        object=implementation.getConstructor().newInstance();
        map=Map.of(new String("FB"),"first",new String("Ea"),"second","stone","Stone");
        capture.set(object,map); active.set(null,object);
        plan=new PaperLanguagePlan(loader,65536,1000000);
        byte[] raw;
        try(InputStream in=Writer.class.getResourceAsStream("/"+Writer.class.getName().replace('.','/')+".class")){raw=in.readAllBytes();}
        byte[] bytes=new StoreTransformer().transform(raw);
        writerType=new ClassLoader(getClass().getClassLoader()) { Class<?> define(){return defineClass(null,bytes,0,bytes.length);} }.define();
        writer=writerType.getConstructor().newInstance();
    }
    @AfterEach void restore() throws Exception { field(BoundaryHooks.class,"boundary").set(null,originalHooks); }
    void call(String method,Class<?>[] sig,Object... args) throws Exception { writerType.getMethod(method,sig).invoke(writer,args); }
    void set(Field f,Object receiver,Object value) throws Exception { call("field",new Class<?>[]{Field.class,Object.class,Object.class},f,receiver,value); }
    void store(Object[] slots,int index) throws Exception { call("array",new Class<?>[]{Object[].class,int.class},slots,index); }
    Lease acquire() { return boundary.bindAndAcquire("helper",()->plan.read(Set.of(A,B))); }
    void held(Lease lease) { assertTrue(ledger.validate(ledger.receipt(lease))); }
    void lost(Lease lease,Receipt old) { assertEquals(State.LOST,ledger.receipt(lease).state()); assertFalse(ledger.validate(old)); }
    Object[] slots() throws Exception { return (Object[])table.get(map); }
    int slot(boolean occupied) throws Exception {
        Object[] slots=slots(); for(int i=0;i<slots.length;i+=2)if((slots[i]!=null)==occupied)return i;
        throw new AssertionError("missing control slot");
    }
    void refused() throws Exception {
        assertThrows(IllegalArgumentException.class,this::acquire); noPublishedFence();
    }
    void noPublishedFence() throws Exception {
        // boundObjects counts terminal bindings, NOT fixed roots/edges. Prove
        // nonpublication causally through every coordinate this plan installs.
        Lease control=ledger.acquire("failure-control",List.of(A,B));
        try {
            assertEquals(++controlGrants,ledger.receipt(control).leaseGeneration());
            set(active,null,active.get(null)); held(control);
            set(capture,object,capture.get(object)); held(control);
            Object[] current=slots(); set(table,map,current); held(control);
            call("integer",new Class<?>[]{Field.class,Object.class,int.class},size,map,size.getInt(map)); held(control);
            if(current!=null && current.length>0) { store(current,0); held(control); }
            // Fixed String roots do not contribute to boundObjects either.
            // Exercise every proposed external field and backing coordinate,
            // including values (not just hash-lookup keys).
            if(current!=null) for(Object text:current) if(text instanceof String) {
                for(String name:List.of("value","coder","hash","hashIsZero")) {
                    Field f=field(String.class,name); set(f,text,f.get(text)); held(control);
                }
                byte[] bytes=(byte[])field(String.class,"value").get(text);
                if(bytes!=null && bytes.length>0) { call("bytes",new Class<?>[]{byte[].class},bytes); held(control); }
            }
            for(BindingPlan.Edge edge:new JdkStringPlan(1,1).read(new String[0],Set.of(A)).edges()) {
                assertThrows(InvocationTargetException.class,()->set(edge.field(),null,edge.field().get(null)));
                held(control);
            }
        } finally { ledger.release(control); }
    }

    @Test void actualBootstrapMapCollisionsAndReadersGrantBothConsumers() throws Exception {
        Lease lease=acquire(); Receipt before=ledger.receipt(lease);
        assertEquals(Set.of(A,B),before.resources().stream().map(Version::resource).collect(java.util.stream.Collectors.toSet()));
        assertEquals("first",((Map<?,?>)map).get("FB")); assertEquals("second",((Map<?,?>)map).get("Ea")); held(lease);
        store(new Object[]{"unrelated"},0); held(lease);
        BindingPlan projection=plan.read(Set.of(A));
        assertEquals(5,projection.edges().size()); assertTrue(projection.fixedStorage().size()>2);
        assertSame(map,projection.fixedStorage().get(0).root()); assertSame(slots(),projection.fixedStorage().get(1).root());
    }
    @Test void equalActiveAndCaptureAssignmentsLose() throws Exception {
        for(boolean statik:List.of(true,false)) {
            Lease lease=acquire(); Receipt old=ledger.receipt(lease);
            set(statik?active:capture,statik?null:object,statik?object:map); lost(lease,old); ledger.release(lease);
        }
    }
    @Test void equalMapTableSizeAndOccupiedOrSpareStoresLose() throws Exception {
        for(int mode=0;mode<4;mode++) {
            Lease lease=acquire(); Receipt old=ledger.receipt(lease);
            if(mode==0)set(table,map,slots());
            else if(mode==1)call("integer",new Class<?>[]{Field.class,Object.class,int.class},size,map,size.getInt(map));
            else store(slots(),slot(mode==2));
            lost(lease,old); ledger.release(lease);
        }
    }
    @Test void equalStringFieldsAndRetainedBytesLoseForKeysAndValues() throws Exception {
        int used=slot(true);
        for(int at:List.of(used,used+1)) {
            String text=(String)slots()[at];
            for(String name:List.of("value","coder","hash","hashIsZero","bytes")) {
                Lease lease=acquire(); Receipt old=ledger.receipt(lease);
                Field f=field(String.class,name.equals("bytes")?"value":name);
                if(name.equals("bytes"))call("bytes",new Class<?>[]{byte[].class},f.get(text));
                else set(f,text,f.get(text));
                lost(lease,old); ledger.release(lease);
            }
        }
    }
    @Test void invalidStringHashAndStringWorkBoundRefuseWholeLanguagePlan() throws Exception {
        String key=(String)slots()[slot(true)]; Field hash=field(String.class,"hash"); int old=hash.getInt(key);
        hash.setInt(key,old+1); refused(); hash.setInt(key,old);
        plan=new PaperLanguagePlan(loader,65536,1000000,1); refused();
    }
    @Test void separateLanguageConsumersBothLoseOnKeyAndValueStringAttempts() throws Exception {
        int used=slot(true);
        for(int at:List.of(used,used+1)) for(String name:List.of("value","coder","hash","hashIsZero","bytes")) {
            Lease a=boundary.bindAndAcquire("a",()->plan.read(Set.of(A)));
            Lease b=boundary.bindAndAcquire("b",()->plan.read(Set.of(B)));
            Receipt oldA=ledger.receipt(a), oldB=ledger.receipt(b);
            String text=(String)slots()[at]; Field f=field(String.class,name.equals("bytes")?"value":name);
            if(name.equals("bytes"))call("bytes",new Class<?>[]{byte[].class},f.get(text));
            else set(f,text,f.get(text));
            lost(a,oldA); lost(b,oldB); ledger.release(a); ledger.release(b);
        }
    }
    @Test void fixedDependenciesCannotBorrowHelperPermitAndGenerationCannotRefresh() throws Exception {
        Lease lease=acquire(); Receipt old=ledger.receipt(lease);
        ledger.helperWrite(lease,old,List.of(A,B),()->true,()->store(slots(),slot(false)));
        lost(lease,old); ledger.release(lease);
        Lease next=acquire(); held(next); assertTrue(ledger.receipt(next).leaseGeneration()>old.leaseGeneration()); assertFalse(ledger.validate(old));
    }
    @Test void unknownLanguageAndCallbackMapFailClosedWithoutCallbacks() throws Exception {
        active.set(null,language.getConstructor().newInstance()); refused(); active.set(null,object);
        capture.set(object,new AbstractMap<>() {
            @Override public Set<Entry<Object,Object>> entrySet(){throw new AssertionError("map callback");}
            @Override public Object get(Object key){throw new AssertionError("get callback");}
        }); refused();
        capture.set(object,Map.of("one","value")); refused(); capture.set(object,null); refused();
    }
    @Test void nullTableMalformedPairsAndUnknownValuesRefuseAtomically() throws Exception {
        Object[] original=slots(); table.set(map,null); refused(); table.set(map,original);
        int spare=slot(false); original[spare+1]="orphan"; refused(); original[spare+1]=null;
        int used=slot(true); Object value=original[used+1]; original[used+1]=null; refused();
        original[used+1]=new Object(); refused(); original[used+1]=value;
        Object key=original[used]; original[used]=new Object(); refused(); original[used]=key;
        held(acquire());
    }
    @Test void sizeCapacityAndProbeBoundsRefuse() throws Exception {
        int count=size.getInt(map); size.setInt(map,count+1); refused(); size.setInt(map,count);
        plan=new PaperLanguagePlan(loader,slots().length-1,1000); refused();
        plan=new PaperLanguagePlan(loader,1000,1); refused();
        assertThrows(IllegalArgumentException.class,()->new PaperLanguagePlan(loader,0,1));
        assertThrows(IllegalArgumentException.class,()->plan.read(Set.of()));
    }
    @Test void wrongLookupPlacementAndDuplicateEqualKeysRefuse() throws Exception {
        Object[] original=slots(), bad=original.clone(); int used=slot(true), spare=slot(false);
        bad[spare]=bad[used]; bad[spare+1]=bad[used+1]; bad[used]=bad[used+1]=null;
        table.set(map,bad); refused(); table.set(map,original);
        // Duplicate equal keys with correct pair count/capacity still disagree
        // with native probe's first matching coordinate.
        bad=original.clone(); int other=-1;
        for(int i=0;i<bad.length;i+=2)if(bad[i]!=null && i!=used){other=i;break;}
        bad[other]=new String((String)bad[used]); table.set(map,bad); refused(); table.set(map,original);
        held(acquire());
    }
    @Test void inFlightAndCompletedReentrantMutationCannotPublishPlan() throws Exception {
        Object token=BoundaryHooks.beforeStatic(language,"instance",language.descriptorString(),object,"pending");
        try { assertThrows(IllegalStateException.class,this::acquire); } finally { BoundaryHooks.after(token); }
        noPublishedFence();
        assertThrows(IllegalStateException.class,()->boundary.bindAndAcquire("helper",()->{
            BindingPlan result=plan.read(Set.of(A,B));
            try { store(slots(),slot(false)); } catch(Exception e){throw new RuntimeException(e);}
            return result;
        }));
        noPublishedFence(); held(acquire());
    }
    @Test void failedLaterGraphAndCapacityLeaveNoTranslationFenceOrConsumedGeneration() throws Exception {
        var badGraph=new NativeGraph(value->{throw new IllegalArgumentException("unknown later root");},8,16);
        assertThrows(IllegalArgumentException.class,()->boundary.bindAndAcquire("helper",()->{
            BindingPlan p=plan.read(Set.of(A,B));
            return new BindingPlan(List.of(new BindingPlan.Storage(new Object(),Set.of(A),badGraph)),p.edges(),p.fixedStorage());
        }));
        noPublishedFence();
        boundary=new WriteBoundary(ledger,1); field(BoundaryHooks.class,"boundary").set(null,boundary);
        assertThrows(IllegalStateException.class,this::acquire);
        noPublishedFence();
        Lease control=ledger.acquire("control",List.of(A,B)); assertEquals(3,ledger.receipt(control).leaseGeneration());
        set(active,null,object); store(slots(),slot(true)); held(control);
    }
    @Test void overlapPublishesNoUnionToAdditionalConsumer() throws Exception {
        Lease control=ledger.acquire("control",List.of(A));
        assertThrows(IllegalStateException.class,this::acquire);
        Lease other=ledger.acquire("other",List.of(B));
        set(capture,object,map); store(slots(),slot(false)); held(control); held(other);
        ledger.release(control); ledger.release(other); held(acquire());
    }
    @Test void missingDefiningLoaderProvenanceFailsClosed() throws Exception {
        try(Loader unobserved=new Loader(Path.of(System.getProperty("custody.paperJar",System.getenv("CUSTODY_PAPER_JAR"))))) {
            unobserved.record=false;
            Class.forName(L,true,unobserved); Class.forName(L+"$1",true,unobserved);
            assertThrows(IllegalArgumentException.class,()->new PaperLanguagePlan(unobserved,65536,1000000));
        }
    }
}
