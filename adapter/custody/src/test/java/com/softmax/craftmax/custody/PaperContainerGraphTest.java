package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import static com.softmax.craftmax.custody.PaperItemGraphTest.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Actual pinned NonNullList methods + real bootstrap aliases and transformed
 * writer calls. Item definitions use the explicitly stripped layout fixture;
 * this is NOT a production-ledger or complete native-container qualification. */
class PaperContainerGraphTest {
    static final Resource A=new Resource("container-layout","left"),B=new Resource("container-layout","right");
    final PaperItemGraphTest f=new PaperItemGraphTest();
    CustodyLedger ledger;WriteBoundary boundary;Object oldHooks,writer;Class<?> writerType;
    PaperContainerGraph lists;
    @BeforeAll static void inputs() throws Exception { PaperItemGraphTest.inputs(); }
    @AfterAll static void close() throws Exception { PaperItemGraphTest.close(); }
    @BeforeEach void setup() throws Exception {
        f.setup();lists=new PaperContainerGraph(loader,128);
        Field hooks=field(BoundaryHooks.class,"boundary");oldHooks=hooks.get(null);hooks.set(null,null);
        ledger=new CustodyLedger(()->true,64);boundary=new WriteBoundary(ledger,16384);BoundaryHooks.install(boundary);
        writerType=JdkUuidRegistryPlanTest.define(new StoreTransformer().transform(
            JdkUuidRegistryPlanTest.bytes(com.softmax.craftmax.custody.fixture.StorageWriter.class)));
        writer=writerType.getConstructor().newInstance();
    }
    @AfterEach void restore() throws Exception { field(BoundaryHooks.class,"boundary").set(null,oldHooks); }
    static Field field(Class<?> type,String name) throws Exception { Field f=type.getDeclaredField(name);f.setAccessible(true);return f; }
    @SuppressWarnings("unchecked") List<Object> original(List<Object> delegate,Object fallback) throws Exception {
        Constructor<?> ctor=type("core.NonNullList").getDeclaredConstructor(List.class,Object.class);ctor.setAccessible(true);
        return (List<Object>)ctor.newInstance(delegate,fallback);
    }
    List<Object> original(boolean dynamic) throws Exception {
        return original(dynamic?new ArrayList<>(Arrays.asList(f.stack,f.stack)):Arrays.asList(f.stack,f.stack),f.stack);
    }
    BindingPlan plan(Object root,Resource resource) {
        return new BindingPlan(List.of(new BindingPlan.Storage(root,Set.of(resource),f.graph)),List.of());
    }
    Lease acquire(Object root,Resource resource) { return boundary.bindAndAcquire("helper",()->plan(root,resource)); }
    void call(String name,Class<?>[] types,Object... args) throws Exception { writerType.getMethod(name,types).invoke(writer,args); }
    void lost(Lease l,Receipt old) { assertEquals(State.LOST,ledger.receipt(l).state());assertFalse(ledger.validate(old)); }
    Object[] elements(List<Object> root) throws Exception {
        Object delegate=field(root.getClass(),"list").get(root);
        return (Object[])field(delegate.getClass(),delegate.getClass()==ArrayList.class?"elementData":"a").get(delegate);
    }
    List<Object> aliases(List<Object> root) throws Exception {
        List<Object> delegate=(List<Object>)field(root.getClass(),"list").get(root);
        List<Object> result=new ArrayList<>();
        for(List<Object> base:List.of(root,delegate)) {
            for(List<Object> list:List.of(base,base.subList(0,1),base.reversed(),
                    Collections.checkedList(base,Object.class),Collections.synchronizedList(base),
                    Collections.checkedList(Collections.synchronizedList(base.subList(0,1).reversed()),Object.class))) {
                result.add(list);ListIterator<Object> it=list.listIterator();it.next();result.add(it);
            }
        }
        return result;
    }
    void equal(Object alias) throws Exception {
        if(alias instanceof ListIterator<?>) call("listIteratorSet",new Class<?>[]{ListIterator.class,Object.class},alias,f.stack);
        else call("list",new Class<?>[]{List.class,Object.class},alias,f.stack);
    }
    @Test void originalFixedAndDynamicListsRetainDefaultFullCapacityAndItemGraph() throws Exception {
        for(boolean dynamic:List.of(false,true)) {
            List<Object> root=original(dynamic);Object delegate=field(root.getClass(),"list").get(root);
            if(dynamic) ((ArrayList<?>)delegate).ensureCapacity(64);
            List<Object> nodes=f.graph.closure(root);
            for(Object node:List.of(root,delegate,elements(root),f.stack,f.components,f.prototype,f.patch))
                assertTrue(has(nodes,node));
            assertSame(f.stack,root.get(0));assertSame(f.stack,field(root.getClass(),"defaultValue").get(root));
            Lease l=acquire(root,A);assertTrue(ledger.validate(ledger.receipt(l)));ledger.release(l);
        }
        List<Object> empty=original(new ArrayList<>(),null);assertNotNull(acquire(empty,A));
    }
    @Test void equalStoresThroughEveryRetainedOriginalListAndIteratorLoseBothConsumers() throws Exception {
        for(boolean dynamic:List.of(false,true)) for(int i=0;i<24;i++) {
            List<Object> root=original(dynamic);Object alias=aliases(root).get(i);
            Lease a=acquire(root,A),b=acquire(root,B);Receipt oldA=ledger.receipt(a),oldB=ledger.receipt(b);
            equal(alias);assertSame(f.stack,root.get(0));assertSame(f.stack,root.get(1));
            lost(a,oldA);lost(b,oldB);ledger.release(a);ledger.release(b);
        }
    }
    @Test void exactHelperCanPublishNewStackOnlyWithOriginalReceiptAndSequence() throws Exception {
        for(boolean dynamic:List.of(false,true)) {
            List<Object> root=original(dynamic);Lease l=acquire(root,A);Receipt old=ledger.receipt(l);
            Object next=node("world.item.ItemStack");set(next,"item",constant("world.item.Items","STONE"));set(next,"components",f.components);set(next,"count",2);
            ListIterator<Object> alias=root.subList(0,1).listIterator();alias.next();
            ledger.helperWrite(l,old,Set.of(A),()->true,()->call("listIteratorSet",new Class<?>[]{ListIterator.class,Object.class},alias,next));
            assertSame(next,root.get(0));Receipt current=ledger.receipt(l);assertTrue(ledger.validate(current));assertFalse(ledger.validate(old));
            assertThrows(IllegalStateException.class,()->ledger.helperWrite(l,old,Set.of(A),()->true,()->fail("stale mutation")));
            call("array",new Class<?>[]{Object[].class,Object.class},elements(root),next);lost(l,current);ledger.release(l);
        }
    }
    @Test void removedListAndBackingAliasesStayFencedAcrossNewGeneration() throws Exception {
        List<Object> old=original(false);List<Object> retained=aliases(old);Object[] array=elements(old);
        Lease first=acquire(old,A);Receipt firstReceipt=ledger.receipt(first);ledger.release(first);
        for(Object alias:retained) {
            Lease later=acquire(original(true),A);Receipt current=ledger.receipt(later);
            assertTrue(current.leaseGeneration()>firstReceipt.leaseGeneration());equal(alias);lost(later,current);ledger.release(later);
        }
        Lease later=acquire(original(true),A);Receipt current=ledger.receipt(later);
        call("array",new Class<?>[]{Object[].class,Object.class},array,f.stack);lost(later,current);
    }
    @Test void everyPendingUnboundListAliasRefusesAtomicAdmission() throws Exception {
        List<Object> root=original(false);
        List<Object> aliases=new ArrayList<>(aliases(root));aliases.add(elements(root));aliases.add(root.iterator());
        for(Object alias:aliases) {
            try(Write ignored=boundary.before(alias,null,"pending original container alias")) {
                assertThrows(IllegalStateException.class,()->acquire(root,A));assertEquals(0,boundary.boundObjects());
            }
        }
        Lease l=acquire(root,A);assertTrue(ledger.validate(ledger.receipt(l)));
    }
    @Test void unknownNullMalformedAndCapacityLayoutsRefuseWithoutCollectionCallbacks() throws Exception {
        List<Object> hostile=new AbstractList<>() {
            public Object get(int n){throw new AssertionError("callback");}
            public int size(){throw new AssertionError("callback");}
        };
        for(List<Object> bad:Arrays.asList(hostile,null,Collections.singletonList(f.stack))) {
            List<Object> root=original(bad,f.stack);
            assertThrows(IllegalArgumentException.class,()->acquire(root,A));assertEquals(0,boundary.boundObjects());
        }
        for(List<Object> bad:List.of(Arrays.asList((Object)null),Arrays.asList(new Object()),Arrays.asList(f.stack,new Object())))
            assertThrows(IllegalArgumentException.class,()->acquire(original(bad,f.stack),A));
        assertThrows(IllegalArgumentException.class,()->acquire(original(Arrays.asList(f.stack),new Object()),A));
        ArrayList<Object> oversized=new ArrayList<>();oversized.ensureCapacity(256);
        assertThrows(IllegalArgumentException.class,()->acquire(original(oversized,null),A));
        ArrayList<Object> malformed=new ArrayList<>(List.of(f.stack));field(ArrayList.class,"size").set(malformed,-1);
        assertThrows(IllegalArgumentException.class,()->acquire(original(malformed,null),A));
        assertEquals(0,boundary.boundObjects());assertThrows(IllegalArgumentException.class,()->new PaperContainerGraph(loader,0));
    }
    @Test void defaultOnlyAndSpareStackAliasesAreNotOmitted() throws Exception {
        ArrayList<Object> delegate=new ArrayList<>();delegate.ensureCapacity(16);
        List<Object> root=original(delegate,f.stack);elements(root)[7]=f.stack;
        Lease l=acquire(root,A);Receipt old=ledger.receipt(l);
        call("array",new Class<?>[]{Object[].class,Object.class},elements(root),null);lost(l,old);
    }
    @Test void exactTypedBackingAndZeroLengthArrayAreIncluded() throws Exception {
        Object[] typed=(Object[])Array.newInstance(type("world.item.ItemStack"),2);Arrays.fill(typed,f.stack);
        List<Object> root=original(Arrays.asList(typed),f.stack);assertTrue(has(f.graph.closure(root),typed));
        Lease l=acquire(root,A);Receipt old=ledger.receipt(l);call("array",new Class<?>[]{Object[].class,Object.class},typed,f.stack);lost(l,old);
        Object[] empty=(Object[])Array.newInstance(type("world.item.ItemStack"),0);
        assertTrue(has(f.graph.closure(original(Arrays.asList(empty),f.stack)),empty));
    }
    @Test void readersAndUnrelatedListsDoNotConsumeOriginalReceipt() throws Exception {
        List<Object> root=original(false);Lease l=acquire(root,A);Receipt old=ledger.receipt(l);
        assertSame(f.stack,root.reversed().get(0));assertSame(f.stack,root.iterator().next());
        List<Object> other=original(true);equal(other.subList(0,1));assertTrue(ledger.validate(old));
        assertNull(lists.owner(new Object()));
    }
    @Test void secondArraysListOverRetainedBackingAndAllItsAliasesLoseOriginalReceipt() throws Exception {
        List<Object> root=original(false);List<Object> second=Arrays.asList(elements(root));
        List<Object> retained=new ArrayList<>();
        for(List<Object> view:List.of(second,second.subList(0,1),second.reversed(),Collections.checkedList(second,Object.class))) {
            retained.add(view);ListIterator<Object> iterator=view.listIterator();iterator.next();retained.add(iterator);
        }
        for(Object alias:retained) {
            Lease l=acquire(root,A);Receipt old=ledger.receipt(l);equal(alias);lost(l,old);ledger.release(l);
        }
    }
    @Test void dynamicCapacityWritersFenceAndPublishReplacementBackingUnderHelperPermit() throws Exception {
        for(boolean helper:List.of(false,true)) for(String method:List.of("ensureCapacity","trimToSize")) {
            List<Object> root=original(true);ArrayList<?> delegate=(ArrayList<?>)field(root.getClass(),"list").get(root);
            if(method.equals("trimToSize")) delegate.ensureCapacity(64);
            Lease l=acquire(root,A);Receipt old=ledger.receipt(l);Object[] before=elements(root);
            Mutation mutation=()->{if(method.equals("ensureCapacity")) call(method,new Class<?>[]{ArrayList.class,int.class},delegate,64);
                else call(method,new Class<?>[]{ArrayList.class},delegate);};
            if(helper) {
                ledger.helperWrite(l,old,Set.of(A),()->true,mutation);Receipt current=ledger.receipt(l);
                assertTrue(ledger.validate(current));assertFalse(ledger.validate(old));
                assertNotSame(before,elements(root));call("array",new Class<?>[]{Object[].class,Object.class},elements(root),f.stack);lost(l,current);
            } else {mutation.run();lost(l,old);}
            ledger.release(l);
        }
    }
    @Test void collectionToArrayFencesDestinationNotSourceIncludingReflectionAndRetainedReference() throws Exception {
        List<Object> root=original(false);Collection<Object> source=Arrays.asList(f.stack,f.stack);
        for(String method:List.of("toArray","reflectedToArray","reference")) {
            Object[] destination=elements(root);java.util.function.Function<Object[],Object[]> function=null;
            if(method.equals("reference")) function=(java.util.function.Function<Object[],Object[]>)writerType
                .getMethod("toArrayReference",Collection.class).invoke(writer,source);
            Lease l=acquire(root,A);Receipt old=ledger.receipt(l);
            if(function!=null) function.apply(destination);
            else call(method,new Class<?>[]{Collection.class,Object[].class},source,destination);
            assertSame(f.stack,root.get(0));lost(l,old);ledger.release(l);
        }
        Lease l=acquire(root,A);Receipt old=ledger.receipt(l);
        call("toArray",new Class<?>[]{Collection.class,Object[].class},root,new Object[2]);assertTrue(ledger.validate(old));
    }
    void malformedHelperPublication(boolean dynamic) throws Exception {
        List<Object> root=original(dynamic);Object delegate=field(root.getClass(),"list").get(root);
        Lease l=acquire(root,A);Receipt old=ledger.receipt(l);
        assertThrows(Exception.class,()->ledger.helperWrite(l,old,Set.of(A),()->true,()->call("list",new Class<?>[]{List.class,Object.class},delegate,null)));
        assertFalse(ledger.validate(old));assertNotEquals(State.HELD,ledger.receipt(l).state());
    }
    @Test void fixedDelegateNullPublicationStopsBeforeReceiptCanBeAcknowledged() throws Exception { malformedHelperPublication(false); }
    @Test void dynamicDelegateNullPublicationStopsBeforeReceiptCanBeAcknowledged() throws Exception { malformedHelperPublication(true); }
    @Test void everyAliasResolvesToOriginalNativeListOrBackingWithoutUserAccessors() throws Exception {
        for(boolean dynamic:List.of(false,true)) {
            List<Object> root=original(dynamic);Object delegate=field(root.getClass(),"list").get(root);
            for(Object alias:aliases(root)) {
                Object owner=lists.owner(alias);
                if(owner==null) assertTrue(alias==root || alias==delegate);
                else assertTrue(owner==root || owner==delegate || owner==elements(root));
            }
            assertSame(dynamic?delegate:elements(root),lists.owner(((List<?>)delegate).iterator()));
        }
    }
}
