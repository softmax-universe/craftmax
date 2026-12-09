package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.util.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Fixed interpretation discovered by a mutable graph, including publication.
 * Uses actual transformed Java writer sites. Not native Paper qualification. */
class GraphDependenciesTest {
    static final Resource A=new Resource("graph","a"), B=new Resource("graph","b");
    static Field value, hash, coder, zero;
    CustodyLedger ledger;
    WriteBoundary boundary;
    NativeGraph graph;
    JdkStringPlan strings;
    Object oldHooks, writer;
    Class<?> writerType;
    Runnable afterRead=()->{};
    String text;
    Object[] root;
    public static class Owner { public Object child; }
    public static class Writer {
        public void field(Field f,Object owner,Object data) throws Exception { f.set(owner,data); }
        public void bytes(byte[] bytes) { bytes[0]=bytes[0]; }
        public void publish(Object[] array,Object data) { array[0]=data; }
        public void map(Map<Object,Object> map,Object key,Object data) { map.put(key,data); }
        public void copy(Object[] target,Object[] data) { System.arraycopy(data,0,target,0,1); }
    }
    static Field field(Class<?> type,String name) throws Exception { Field f=type.getDeclaredField(name); f.setAccessible(true); return f; }
    @BeforeAll static void fields() throws Exception {
        value=field(String.class,"value"); hash=field(String.class,"hash"); coder=field(String.class,"coder"); zero=field(String.class,"hashIsZero");
    }
    @BeforeEach void setup() throws Exception {
        Field hooks=field(BoundaryHooks.class,"boundary"); oldHooks=hooks.get(null); hooks.set(null,null);
        ledger=new CustodyLedger(()->true,32); boundary=new WriteBoundary(ledger,256); BoundaryHooks.install(boundary);
        strings=new JdkStringPlan(32,1024);
        JdkStorageGraph jdk=new JdkStorageGraph(128);
        graph=new NativeGraph(new NativeGraph.Reader() {
            @Override public Object owner(Object node) { return jdk.owner(node); }
            @Override public List<Object> children(Object node) {
                if (jdk.accepts(node)) return jdk.children(node);
                if (node instanceof String || node instanceof byte[]) return List.of();
                throw new IllegalArgumentException("unknown graph node");
            }
            @Override public NativeGraph.Dependencies dependencies(List<Object> closure,Set<Resource> resources) {
                String[] texts=closure.stream().filter(n->n instanceof String).toArray(String[]::new);
                if (texts.length==0) return NativeGraph.Dependencies.EMPTY;
                BindingPlan p=strings.read(texts,resources); afterRead.run();
                return new NativeGraph.Dependencies(p.edges(),p.fixedStorage());
            }
        },128,512);
        text=new String("world-\u4e16".toCharArray()); root=new Object[]{text};
        byte[] raw;
        try(InputStream in=Writer.class.getResourceAsStream("/"+Writer.class.getName().replace('.','/')+".class")){raw=in.readAllBytes();}
        byte[] bytes=new StoreTransformer().transform(raw);
        writerType=new ClassLoader(getClass().getClassLoader()) { Class<?> define(){return defineClass(null,bytes,0,bytes.length);} }.define();
        writer=writerType.getConstructor().newInstance();
    }
    @AfterEach void restore() throws Exception { field(BoundaryHooks.class,"boundary").set(null,oldHooks); }
    void call(String name,Class<?>[] sig,Object... args) throws Exception { writerType.getMethod(name,sig).invoke(writer,args); }
    byte[] bytes(String s) throws Exception { return (byte[])value.get(s); }
    void store(String s) throws Exception { call("bytes",new Class<?>[]{byte[].class},bytes(s)); }
    void set(Field f,Object owner,Object data) throws Exception { call("field",new Class<?>[]{Field.class,Object.class,Object.class},f,owner,data); }
    void publish(Object[] target,Object data) throws Exception { call("publish",new Class<?>[]{Object[].class,Object.class},target,data); }
    BindingPlan plan(Set<Resource> resources) { return new BindingPlan(List.of(new BindingPlan.Storage(root,resources,graph)),List.of()); }
    Lease acquire() { return boundary.bindAndAcquire("helper",()->plan(Set.of(A))); }
    void held(Lease l) { assertTrue(ledger.validate(ledger.receipt(l))); }
    void lost(Lease l,Receipt original) { assertEquals(State.LOST,ledger.receipt(l).state()); assertFalse(ledger.validate(original)); }
    void bareUnfenced() throws Exception {
        Lease control=ledger.acquire("bare-control",List.of(A));
        for(Field f:List.of(value,coder,hash,zero)) { set(f,text,f.get(text)); held(control); }
        store(text); held(control);
        for(var edge:strings.read(new String[]{text},Set.of(A)).edges()) {
            assertThrows(InvocationTargetException.class,()->set(edge.field(),null,edge.field().get(null))); held(control);
        }
        ledger.release(control);
    }
    @Test void allInitialBindingPathsFenceFixedStringsAndRetainedBytes() throws Exception {
        for(String mode:List.of("plan","graph","field")) {
            // Reset boundary to prove each entry point independently.
            boundary=new WriteBoundary(ledger,256); field(BoundaryHooks.class,"boundary").set(null,boundary);
            Lease l;
            if(mode.equals("plan")) l=acquire();
            else {
                if(mode.equals("graph")) boundary.bindGraph(root,List.of(A),graph);
                else { Owner owner=new Owner(); owner.child=root; boundary.bindField(owner,field(Owner.class,"child"),List.of(A),graph); }
                l=ledger.acquire("helper",List.of(A));
            }
            Receipt old=ledger.receipt(l); text.hashCode(); text.length(); store(new String("unrelated".toCharArray())); held(l);
            store(text); lost(l,old); ledger.release(l);
            l=ledger.acquire("helper",List.of(A)); old=ledger.receipt(l); set(hash,text,hash.get(text)); lost(l,old); ledger.release(l);
        }
    }
    @Test void fixedDependencyCannotBorrowHelperAuthority() throws Exception {
        for(boolean array:List.of(false,true)) {
            Lease l=acquire(); Receipt old=ledger.receipt(l);
            ledger.helperWrite(l,old,List.of(A),()->true,()->{if(array)store(text); else set(value,text,value.get(text));});
            lost(l,old); ledger.release(l);
        }
    }
    @Test void prepublicationAndBulkCompletionProjectNewStrings() throws Exception {
        for(String mode:List.of("direct","bulk","map")) {
            root=new Object[]{null}; Lease l=acquire(); Receipt old=ledger.receipt(l);
            String next=new String((mode+"-text").toCharArray());
            ledger.helperWrite(l,old,List.of(A),()->true,()->{
                switch(mode) {
                    case "direct" -> publish(root,new Object[]{next});
                    case "bulk" -> call("copy",new Class<?>[]{Object[].class,Object[].class},root,new Object[]{next});
                    case "map" -> {
                        HashMap<Object,Object> map=new HashMap<>(); publish(root,map);
                        call("map",new Class<?>[]{Map.class,Object.class,Object.class},map,new String("key".toCharArray()),next);
                    }
                }
            });
            held(l); assertFalse(ledger.validate(old));
            Receipt current=ledger.receipt(l); store(next); lost(l,current); ledger.release(l);
        }
    }
    @Test void removedStringsRemainFixedAndNewMapKeysAreCovered() throws Exception {
        HashMap<Object,Object> map=new HashMap<>(); root=new Object[]{map}; Lease l=acquire();
        String key=new String("new-key".toCharArray()), data=new String("new-value".toCharArray());
        ledger.helperWrite(l,List.of(A),()->true,()->call("map",new Class<?>[]{Map.class,Object.class,Object.class},map,key,data));
        held(l); Receipt old=ledger.receipt(l); store(key); lost(l,old); ledger.release(l);
        l=ledger.acquire("helper",List.of(A));
        ledger.helperWrite(l,List.of(A),()->true,()->publish(root,null)); held(l);
        old=ledger.receipt(l); store(data); lost(l,old);
    }
    @Test void sharedDependenciesFenceEveryIndependentConsumer() throws Exception {
        Lease a=boundary.bindAndAcquire("a",()->plan(Set.of(A)));
        Lease b=boundary.bindAndAcquire("b",()->plan(Set.of(B)));
        Receipt oldA=ledger.receipt(a),oldB=ledger.receipt(b);
        store(text); lost(a,oldA); lost(b,oldB);
    }
    @Test void malformedStringAndLaterGraphFailurePublishNothing() throws Exception {
        hash.setInt(text,123); assertThrows(IllegalArgumentException.class,this::acquire); hash.setInt(text,0); bareUnfenced();
        Object[] valid=root; root=new Object[]{text,new Object()};
        assertThrows(IllegalArgumentException.class,this::acquire); root=valid; bareUnfenced();
        NativeGraph bad=new NativeGraph(n->{throw new IllegalArgumentException("later graph");},8,8);
        assertThrows(IllegalArgumentException.class,()->boundary.bindAndAcquire("helper",()->new BindingPlan(List.of(
            new BindingPlan.Storage(root,Set.of(A),graph),new BindingPlan.Storage(new Object(),Set.of(B),bad)),List.of())));
        bareUnfenced(); assertEquals(0,boundary.boundObjects()); held(acquire());
    }
    @Test void fixedStorageAndFieldCapacityRefusalDoNotPublish() throws Exception {
        for(int capacity:List.of(2,3)) {
            boundary=new WriteBoundary(ledger,capacity); field(BoundaryHooks.class,"boundary").set(null,boundary);
            root=capacity==3?new Object[]{text,new String("second".toCharArray())}:new Object[]{text};
            assertThrows(IllegalStateException.class,this::acquire); assertEquals(0,boundary.boundObjects()); bareUnfenced();
        }
    }
    @Test void overlapAndInFlightRefuseWithoutConsumingGeneration() throws Exception {
        Lease first=ledger.acquire("bare",List.of(A));
        assertThrows(IllegalStateException.class,this::acquire); store(text); held(first); ledger.release(first);
        try(Write pending=boundary.before(bytes(text),null,"initial pending")) { assertThrows(IllegalStateException.class,this::acquire); }
        bareUnfenced(); Lease l=acquire(); held(l);
        assertEquals(3,ledger.receipt(l).leaseGeneration());
    }
    @Test void completedReentrantAttemptDuringDependencyReadRefusesEveryBindingPath() throws Exception {
        for(String mode:List.of("plan","graph","field")) {
            afterRead=()->{ try { store(text); } catch(Exception e){throw new RuntimeException(e);} };
            if(mode.equals("plan")) assertThrows(IllegalStateException.class,this::acquire);
            else if(mode.equals("graph")) assertThrows(IllegalStateException.class,()->boundary.bindGraph(root,List.of(A),graph));
            else { Owner owner=new Owner(); owner.child=root; assertThrows(IllegalStateException.class,()->boundary.bindField(owner,field(Owner.class,"child"),List.of(A),graph)); }
            afterRead=()->{}; bareUnfenced(); assertEquals(0,boundary.boundObjects());
        }
        held(acquire());
    }
    @Test void pendingUnboundBackingCannotBeLaunderedByPublication() throws Exception {
        root=new Object[]{null}; Lease l=acquire(); Receipt old=ledger.receipt(l);
        try(Write pending=boundary.before(bytes(text),null,"pending unbound String backing")) {
            ledger.helperWrite(l,List.of(A),()->true,()->publish(root,text));
            lost(l,old); assertThrows(IllegalStateException.class,()->ledger.acquire("early",List.of(A)));
        }
        Lease next=ledger.acquire("next",List.of(A)); Receipt fresh=ledger.receipt(next); store(text); lost(next,fresh);
    }
    @Test void pendingStaticInterpretationCannotBeLaunderedByPublication() throws Exception {
        root=new Object[]{null}; Lease l=acquire(); Receipt old=ledger.receipt(l);
        var edge=strings.read(new String[]{text},Set.of(A)).edges().getFirst();
        try(Write pending=boundary.beforeField(edge.owner(),edge.field().getDeclaringClass(),edge.field().getName(),
                edge.field().getType().descriptorString(),null,"pending interpretation")) {
            ledger.helperWrite(l,List.of(A),()->true,()->publish(root,text)); lost(l,old);
        }
    }
    @Test void invalidPublishedInterpretationStopsEpochInsteadOfGrantingPartialCoverage() throws Exception {
        root=new Object[]{null}; Lease l=acquire(); Receipt old=ledger.receipt(l);
        hash.setInt(text,123);
        assertThrows(Exception.class,()->ledger.helperWrite(l,old,List.of(A),()->true,()->publish(root,text)));
        lost(l,old); assertNull(root[0]);
        assertThrows(IllegalStateException.class,()->ledger.acquire("next",List.of(A)));
    }
    @Test void pendingFixedMapViewsAreResolvedByTheStagedResolver() throws Exception {
        for(String alias:List.of("keys","values","entries","iterator")) {
            // A reader may have no mutable map owner resolver. The fixed map
            // dependency FIRST appears while this view operation is in flight.
            boundary=new WriteBoundary(ledger,256); field(BoundaryHooks.class,"boundary").set(null,boundary);
            HashMap<Object,Object> map=new HashMap<>(); map.put("key","value");
            Object marker=new Object(); Object[] mutable={null};
            NativeGraph policy=new NativeGraph(new NativeGraph.Reader() {
                public List<Object> children(Object node) {
                    if(node instanceof Object[] array)return Arrays.asList(array);
                    if(node==marker)return List.of();
                    throw new IllegalArgumentException("unknown marker");
                }
                public NativeGraph.Dependencies dependencies(List<Object> closure,Set<Resource> resources) {
                    return closure.stream().anyMatch(node->node==marker)
                        ? new NativeGraph.Dependencies(List.of(),List.of(new BindingPlan.FixedStorage(map,resources)))
                        : NativeGraph.Dependencies.EMPTY;
                }
            },16,16);
            Lease l=boundary.bindAndAcquire("helper",()->new BindingPlan(List.of(new BindingPlan.Storage(mutable,Set.of(A),policy)),List.of()));
            Receipt old=ledger.receipt(l);
            Object view=switch(alias) {
                case "keys" -> map.keySet(); case "values" -> map.values(); case "entries" -> map.entrySet();
                default -> { Iterator<?> it=map.entrySet().iterator(); it.next(); yield it; }
            };
            try(Write pending=boundary.before(view,null,"already admitted fixed-map view write")) {
                ledger.helperWrite(l,List.of(A),()->true,()->publish(mutable,marker));
                lost(l,old); // Must revoke BEFORE the earlier view write finishes.
                if(view instanceof Iterator<?> iterator)iterator.remove(); else ((Collection<?>)view).clear();
            }
            assertTrue(map.isEmpty()); lost(l,old); ledger.release(l);
        }
    }
    @Test void everyPendingMapAliasFencesItsIndependentConsumer() throws Exception {
        HashMap<Object,Object> mapA=new HashMap<>(),mapB=new HashMap<>();
        mapA.put("a","a"); mapB.put("b","b");
        Object marker=new Object();
        List<Lease> leases=new ArrayList<>();
        for(var entry:List.of(Map.entry(A,mapA),Map.entry(B,mapB))) {
            NativeGraph policy=new NativeGraph(new NativeGraph.Reader() {
                public List<Object> children(Object node) {
                    if(node instanceof Object[] array)return Arrays.asList(array);
                    if(node==marker)return List.of();
                    throw new IllegalArgumentException("unknown marker");
                }
                public NativeGraph.Dependencies dependencies(List<Object> closure,Set<Resource> resources) {
                    return closure.stream().anyMatch(node->node==marker)
                        ? new NativeGraph.Dependencies(List.of(),List.of(new BindingPlan.FixedStorage(entry.getValue(),resources)))
                        : NativeGraph.Dependencies.EMPTY;
                }
            },16,16);
            leases.add(boundary.bindAndAcquire("consumer-"+entry.getKey(),()->new BindingPlan(
                List.of(new BindingPlan.Storage(new Object[]{null},Set.of(entry.getKey()),policy)),List.of())));
        }
        List<Receipt> originals=leases.stream().map(ledger::receipt).toList();
        try(Write pendingA=boundary.before(mapA.keySet(),null,"pending A");
            Write pendingB=boundary.before(mapB.values(),null,"pending B")) {
            // Invoke the production prepublication step under its real ledger
            // lock, independently of a setter/permit. Separate leases ensure
            // finding just ONE pending alias cannot satisfy this assertion.
            Method propagate=WriteBoundary.class.getDeclaredMethod("propagate",Object.class,Set.class); propagate.setAccessible(true);
            synchronized(ledger) { propagate.invoke(boundary,marker,Set.of(A,B)); }
            for(int i=0;i<leases.size();i++)lost(leases.get(i),originals.get(i));
            mapA.keySet().clear(); mapB.values().clear();
        }
        for(int i=0;i<leases.size();i++)lost(leases.get(i),originals.get(i));
    }
    @Test void dependencyAPIRejectsMutableEdgesAndMismatchedConsumers() throws Exception {
        Owner owner=new Owner();
        assertThrows(IllegalArgumentException.class,()->new NativeGraph.Dependencies(List.of(
            new BindingPlan.Edge(owner,field(Owner.class,"child"),Set.of(A),graph)),List.of()));
        NativeGraph wrong=new NativeGraph(new NativeGraph.Reader() {
            public List<Object> children(Object value){return List.of();}
            public NativeGraph.Dependencies dependencies(List<Object> closure,Set<Resource> resources){
                return new NativeGraph.Dependencies(List.of(),List.of(new BindingPlan.FixedStorage(text,Set.of(B))));
            }
        },8,8);
        assertThrows(IllegalArgumentException.class,()->boundary.bindGraph(root,List.of(A),wrong)); bareUnfenced();
    }
}
