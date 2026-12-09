package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Real bootstrap Java21 storage; foreign stores pass the actual transformer.
 * The granting ledger is TEST ONLY, not native-writer production qualification. */
class JdkUuidRegistryPlanTest {
    static final Resource A=new Resource("entity","uuid-a"), B=new Resource("entity","uuid-b");
    static Class<?> nodeType;
    ConcurrentHashMap<UUID,Object> map;
    UUID selected;
    Object expected, originalHooks, writer;
    Class<?> writerType;
    JdkUuidRegistryPlan plan;
    CustodyLedger ledger;
    WriteBoundary boundary;
    public static class Writer {
        public void field(Field f,Object owner,Object data) throws Exception { f.set(owner,data); }
        public void array(Object[] a,int at) { a[at]=a[at]; }
        public void put(Map<UUID,Object> map,UUID key,Object value) { map.put(key,value); }
        public void setEntry(Map.Entry<UUID,Object> entry,Object value) { entry.setValue(value); }
        public void remove(Iterator<?> iterator) { iterator.remove(); }
        public void clear(Collection<?> view) { view.clear(); }
    }
    public static class ForeignMap extends ConcurrentHashMap<UUID,Object> {
        @Override public Object get(Object key) { throw new AssertionError("foreign map callback"); }
    }
    static Field field(Class<?> type,String name) throws Exception { Field f=type.getDeclaredField(name); f.setAccessible(true); return f; }
    static Object get(Object owner,String name) throws Exception { return field(owner.getClass(),name).get(owner); }
    static void raw(Object owner,String name,Object data) throws Exception { field(owner.getClass(),name).set(owner,data); }
    static byte[] bytes(Class<?> type) throws Exception {
        try(InputStream in=type.getResourceAsStream("/"+type.getName().replace('.','/')+".class")) { return in.readAllBytes(); }
    }
    static Class<?> define(byte[] data) {
        return new ClassLoader(JdkUuidRegistryPlanTest.class.getClassLoader()) {
            Class<?> define() { return defineClass(null,data,0,data.length); }
        }.define();
    }
    @BeforeEach void setup() throws Exception {
        Field hooks=field(BoundaryHooks.class,"boundary"); originalHooks=hooks.get(null); hooks.set(null,null);
        ledger=new CustodyLedger(()->true,32); boundary=new WriteBoundary(ledger,8192); BoundaryHooks.install(boundary);
        plan=new JdkUuidRegistryPlan(2048,1024); nodeType=Class.forName("java.util.concurrent.ConcurrentHashMap$Node");
        selected=new UUID(3,7);
        expected=new Object() {
            @Override public int hashCode() { throw new AssertionError("value hash callback"); }
            @Override public boolean equals(Object other) { throw new AssertionError("value equality callback"); }
        };
        map=new ConcurrentHashMap<>(); map.put(selected,expected);
        writerType=define(new StoreTransformer().transform(bytes(Writer.class))); writer=writerType.getConstructor().newInstance();
    }
    @AfterEach void restore() throws Exception { field(BoundaryHooks.class,"boundary").set(null,originalHooks); }
    Object[] buckets() throws Exception { return (Object[])get(map,"table"); }
    Object node() throws Exception { for(Object n:buckets()) if(n!=null) return n; throw new AssertionError("missing node"); }
    BindingPlan read() { return plan.read(map,selected,expected,Set.of(A)); }
    Lease acquire() { return boundary.bindAndAcquire("helper",this::read); }
    void set(Field f,Object owner,Object data) throws Exception {
        writerType.getMethod("field",Field.class,Object.class,Object.class).invoke(writer,f,owner,data);
    }
    void array(Object[] a,int at) throws Exception { writerType.getMethod("array",Object[].class,int.class).invoke(writer,a,at); }
    void held(Lease l) { assertTrue(ledger.validate(ledger.receipt(l))); }
    void lost(Lease l,Receipt old) { assertEquals(State.LOST,ledger.receipt(l).state()); assertFalse(ledger.validate(old)); }
    void refused() throws Exception {
        assertThrows(IllegalArgumentException.class,this::acquire); assertEquals(0,boundary.boundObjects());
        Lease control=ledger.acquire("bare",Set.of(A));
        try {
            set(field(ConcurrentHashMap.class,"sizeCtl"),map,get(map,"sizeCtl"));
            set(field(UUID.class,"mostSigBits"),selected,get(selected,"mostSigBits")); held(control);
        } finally { ledger.release(control); }
    }
    @Test void normalGetAgreesForRandomBitsExtremesAndCollisionChainsWithoutBindingValues() throws Exception {
        map=new ConcurrentHashMap<>(512); map.put(selected,expected); // Avoid transient treeification during growth.
        List<UUID> keys=new ArrayList<>(List.of(new UUID(0,0),new UUID(-1,-1),new UUID(Long.MIN_VALUE,Long.MAX_VALUE)));
        for(int i=0;i<4;i++) keys.add(new UUID(i,i)); // Equal hashes, ordinary Node chain, not tree.
        Random r=new Random(314159L); for(int i=0;i<120;i++) keys.add(new UUID(r.nextLong(),r.nextLong()));
        for(UUID k:keys) map.put(k,new Object());
        for(UUID k:keys) assertNotNull(plan.read(map,new UUID(k.getMostSignificantBits(),k.getLeastSignificantBits()),map.get(k),Set.of(A,B)));
        BindingPlan p=read(); assertEquals(Set.of(A),p.resources()); assertTrue(p.storage().isEmpty());
        assertTrue(p.edges().stream().noneMatch(e->e.owner()==expected));
        assertTrue(p.fixedStorage().stream().noneMatch(s->s.root()==expected)); assertSame(expected,map.get(selected));
        Lease l=acquire(); Receipt old=ledger.receipt(l);
        try(Write ignored=boundary.before(expected,null,"value graph not leased")) {} assertTrue(ledger.validate(old));
    }
    @Test void exactIdentityMissingAndNullInputsRefuse() throws Exception {
        assertThrows(IllegalArgumentException.class,()->plan.read(map,selected,new Object(),Set.of(A)));
        assertThrows(IllegalArgumentException.class,()->plan.read(map,new UUID(8,9),expected,Set.of(A)));
        assertThrows(IllegalArgumentException.class,()->plan.read(map,selected,null,Set.of(A)));
        assertThrows(IllegalArgumentException.class,()->plan.read(map,null,expected,Set.of(A)));
        assertThrows(IllegalArgumentException.class,()->plan.read(map,selected,expected,Set.of()));
        assertThrows(IllegalArgumentException.class,()->plan.read(null,selected,expected,Set.of(A)));
        assertThrows(IllegalArgumentException.class,()->new JdkUuidRegistryPlan(0,1));
        assertThrows(IllegalArgumentException.class,()->new JdkUuidRegistryPlan(1,0));
    }
    @Test void identicalEveryMapAndNodeFieldAndEveryBucketAttemptLoses() throws Exception {
        for(Object owner:List.of(map,node())) for(String name:owner==map?List.of("table","nextTable","sizeCtl","transferIndex"):List.of("hash","key","val","next")) {
            Lease l=acquire(); Receipt old=ledger.receipt(l); Field f=field(owner.getClass(),name);
            set(f,owner,f.get(owner)); lost(l,old); ledger.release(l);
        }
        Object[] a=buckets(); for(int i=0;i<a.length;i++) {
            Lease l=acquire(); Receipt old=ledger.receipt(l); array(a,i); lost(l,old); ledger.release(l);
        }
    }
    @Test void identicalUuidStoresAndRawKeyMutationAreFixedEvenUnderHelperPermit() throws Exception {
        for(String name:List.of("mostSigBits","leastSigBits")) {
            Lease l=acquire(); Receipt old=ledger.receipt(l); Field f=field(UUID.class,name);
            ledger.helperWrite(l,old,Set.of(A),()->true,()->set(f,selected,f.get(selected)));
            lost(l,old); ledger.release(l);
        }
        Lease l=acquire(); Receipt old=ledger.receipt(l);
        set(field(UUID.class,"leastSigBits"),selected,99L); lost(l,old); assertThrows(IllegalArgumentException.class,this::read);
    }
    @Test void twoIndependentConsumerLeasesLoseOnSharedRegistrationAndUuidStores() throws Exception {
        for(String name:List.of("val","mostSigBits")) {
            Lease a=acquire(); Lease b=boundary.bindAndAcquire("other",()->plan.read(map,selected,expected,Set.of(B)));
            Receipt oldA=ledger.receipt(a),oldB=ledger.receipt(b);
            Object owner=name.equals("val")?node():selected; Field f=field(owner.getClass(),name); set(f,owner,f.get(owner));
            lost(a,oldA); lost(b,oldB); ledger.release(a); ledger.release(b);
        }
    }
    @Test void helperCannotBorrowFixedRegistrationPermitAndStaleGenerationCannotAuthorize() throws Exception {
        Lease l=acquire(); Receipt old=ledger.receipt(l); Field value=field(nodeType,"val"); Object n=node();
        ledger.helperWrite(l,old,Set.of(A),()->true,()->set(value,n,expected)); lost(l,old); ledger.release(l);
        Lease later=acquire(); held(later); assertTrue(ledger.receipt(later).leaseGeneration()>old.leaseGeneration());
        assertThrows(IllegalStateException.class,()->ledger.helperWrite(later,old,Set.of(A),()->true,()->fail("stale helper"))); held(later);
    }
    @Test void retainedOldTableNodeAndUuidAliasesStayFencedAfterReplacementAndRelease() throws Exception {
        Lease l=acquire(); Receipt old=ledger.receipt(l); Object[] a=buckets(); Object n=node(); UUID uuid=selected;
        ConcurrentHashMap<UUID,Object> replacement=new ConcurrentHashMap<>(); replacement.put(new UUID(3,7),expected);
        set(field(ConcurrentHashMap.class,"table"),map,get(replacement,"table")); lost(l,old); ledger.release(l);
        selected=new UUID(3,7); // Do not re-project the old UUID as the expected-key input.
        for(Object alias:List.of(a,n,uuid)) {
            Lease later=acquire(); Receipt receipt=ledger.receipt(later);
            try(Write ignored=boundary.before(alias,null,"retained registration alias")) {} lost(later,receipt); ledger.release(later);
        }
    }
    @Test void resizeInitializationAndTransferMarkersRefuseWithoutPublishing() throws Exception {
        int ctl=(Integer)get(map,"sizeCtl");
        for(int state:new int[]{0,-1,-2,Integer.MIN_VALUE}) { raw(map,"sizeCtl",state); refused(); }
        raw(map,"sizeCtl",ctl); raw(map,"nextTable",buckets().clone()); refused(); raw(map,"nextTable",null);
        raw(map,"transferIndex",1); refused(); raw(map,"transferIndex",0); held(acquire());
    }
    @Test void malformedHashesWrongKeysNullValuesCyclesAndDuplicatesRefuse() throws Exception {
        Object n=node(); int h=(Integer)get(n,"hash");
        raw(n,"hash",h+1); refused(); raw(n,"hash",h);
        raw(n,"key",new Object()); refused(); raw(n,"key",null); refused(); raw(n,"key",selected);
        raw(n,"val",null); refused(); raw(n,"val",expected);
        raw(n,"next",n); refused(); raw(n,"next",null);
        Constructor<?> ctor=nodeType.getDeclaredConstructor(int.class,Object.class,Object.class,nodeType); ctor.setAccessible(true);
        raw(n,"next",ctor.newInstance(h,new UUID(3,7),expected,null)); refused(); raw(n,"next",null);
        raw(n,"key",new UUID(11,15)); // same UUID hash as 3/7; selected registration is now absent
        refused(); raw(n,"key",selected); held(acquire());
    }
    @Test void wrongBucketUnselectedCorruptionAndBoundsRefuse() throws Exception {
        Object[] a=buckets(); Object n=node(); int slot=selected.hashCode()&(a.length-1), other=(slot+1)&(a.length-1);
        a[slot]=null; a[other]=n; refused(); a[other]=null; a[slot]=n;
        map.put(new UUID(0,1),new Object()); Object unrelated=buckets()[1]; raw(unrelated,"next",unrelated); refused(); raw(unrelated,"next",null);
        plan=new JdkUuidRegistryPlan(1,1024); refused(); plan=new JdkUuidRegistryPlan(2048,1); refused();
        plan=new JdkUuidRegistryPlan(2048,1024);
        raw(map,"table",Array.newInstance(nodeType,3)); refused(); raw(map,"table",Array.newInstance(nodeType,0)); refused();
        raw(map,"table",null); refused();
    }
    @Test void actualTreeForwardingAndReservationNodesAndUnknownDefiningLoaderRefuse() throws Exception {
        Object[] a=buckets(); Object n=node(); int slot=selected.hashCode()&(a.length-1);
        for(String suffix:List.of("ForwardingNode","ReservationNode")) {
            Class<?> type=Class.forName("java.util.concurrent.ConcurrentHashMap$"+suffix);
            Constructor<?> ctor=suffix.equals("ForwardingNode")?type.getDeclaredConstructor(a.getClass()):type.getDeclaredConstructor(); ctor.setAccessible(true);
            Object marker=suffix.equals("ForwardingNode")?ctor.newInstance((Object)a):ctor.newInstance();
            a[slot]=marker; refused(); a[slot]=n; raw(n,"next",marker); refused(); raw(n,"next",null);
        }
        ConcurrentHashMap<UUID,Object> tree=new ConcurrentHashMap<>(128);
        for(int i=0;i<12;i++) tree.put(new UUID(i,i),new Object());
        assertEquals("TreeBin",((Object[])get(tree,"table"))[0].getClass().getSimpleName());
        assertThrows(IllegalArgumentException.class,()->plan.read(tree,new UUID(0,0),tree.get(new UUID(0,0)),Set.of(A)));
        Object foreign=define(bytes(ForeignMap.class)).getConstructor().newInstance(); assertNotNull(foreign.getClass().getClassLoader());
        assertThrows(IllegalArgumentException.class,()->plan.read(foreign,selected,expected,Set.of(A)));
    }
    @Test void unboundInflightAndCompletedReentrantWritesDenyAtomicAcquisition() throws Exception {
        try(Write ignored=boundary.before(buckets(),null,"unbound pending array store")) {
            assertThrows(IllegalStateException.class,this::acquire); assertEquals(0,boundary.boundObjects());
        }
        assertThrows(IllegalStateException.class,()->boundary.bindAndAcquire("helper",()->{
            BindingPlan p=read(); try(Write ignored=boundary.before(selected,null,"reentrant UUID attempt")) {} return p;
        }));
        Lease control=ledger.acquire("bare",Set.of(A)); array(buckets(),0); held(control); ledger.release(control); held(acquire());
    }
}
