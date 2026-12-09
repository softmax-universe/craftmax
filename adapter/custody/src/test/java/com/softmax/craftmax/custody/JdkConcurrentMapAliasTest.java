package com.softmax.craftmax.custody;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;
import static com.softmax.craftmax.custody.JdkUuidRegistryPlanTest.*;

/** Real Java21 aliases and transformed calls, on a partial TEST ledger only. */
class JdkConcurrentMapAliasTest {
    final JdkUuidRegistryPlanTest f=new JdkUuidRegistryPlanTest();
    @BeforeEach void setup() throws Exception { f.setup(); }
    @AfterEach void restore() throws Exception { f.restore(); }
    void call(String method,Class<?>[] types,Object... args) throws Exception {
        f.writerType.getMethod(method,types).invoke(f.writer,args);
    }
    Object alias(int kind) {
        if(kind<3) return kind==0?f.map.keySet():kind==1?f.map.values():f.map.entrySet();
        Iterator<?> it=kind==3?f.map.keySet().iterator():kind==4?f.map.values().iterator():f.map.entrySet().iterator();
        Object entry=it.next(); return kind==6?entry:it;
    }
    void mutate(Object alias) throws Exception {
        if(alias instanceof Map.Entry<?,?>) call("setEntry",new Class<?>[]{Map.Entry.class,Object.class},alias,f.expected);
        else if(alias instanceof Iterator<?>) call("remove",new Class<?>[]{Iterator.class},alias);
        else call("clear",new Class<?>[]{Collection.class},alias);
    }
    void freshMap() { f.map=new ConcurrentHashMap<>(); f.map.put(f.selected,f.expected); }
    @Test void equalMapPutsAndDetachedEntryStoresLoseBothConsumersEvenUnderHelperPermit() throws Exception {
        for(boolean helper:List.of(false,true)) for(boolean entry:List.of(false,true)) {
            freshMap(); Object retained=f.map.entrySet().iterator().next();
            Lease a=f.acquire(),b=f.boundary.bindAndAcquire("second",()->f.plan.read(f.map,f.selected,f.expected,Set.of(B)));
            Receipt oldA=f.ledger.receipt(a),oldB=f.ledger.receipt(b);
            Mutation action=()->{
                if(entry) mutate(retained);
                else call("put",new Class<?>[]{Map.class,UUID.class,Object.class},f.map,f.selected,f.expected);
            };
            if(helper) f.ledger.helperWrite(a,oldA,Set.of(A),()->true,action); else action.run();
            assertSame(f.expected,f.map.get(f.selected)); f.lost(a,oldA); f.lost(b,oldB);
            f.ledger.release(a); f.ledger.release(b);
        }
    }
    @Test void everyPreexistingViewAndIteratorLosesBeforeRealLibraryRemoval() throws Exception {
        for(int kind=0;kind<6;kind++) for(boolean helper:List.of(false,true)) {
            freshMap(); Object retained=alias(kind); Lease l=f.acquire(); Receipt old=f.ledger.receipt(l);
            if(helper) f.ledger.helperWrite(l,old,Set.of(A),()->true,()->mutate(retained)); else mutate(retained);
            assertTrue(f.map.isEmpty()); f.lost(l,old); f.ledger.release(l);
        }
    }
    @Test void originalMapAndItsDetachedAliasesRemainFencedAfterReregistration() throws Exception {
        for(int kind=0;kind<7;kind++) {
            freshMap(); Object retained=alias(kind); Lease first=f.acquire(); f.ledger.release(first);
            freshMap(); Lease later=f.acquire(); Receipt old=f.ledger.receipt(later);
            mutate(retained); f.lost(later,old); assertSame(f.expected,f.map.get(f.selected)); f.ledger.release(later);
        }
    }
    @Test void unrelatedMapAliasesAndReadAccessDoNotInvalidateOriginalReceipt() throws Exception {
        Object retained=alias(6); Lease l=f.acquire(); Receipt old=f.ledger.receipt(l);
        ConcurrentHashMap<UUID,Object> other=new ConcurrentHashMap<>(); other.put(f.selected,f.expected);
        call("clear",new Class<?>[]{Collection.class},other.values());
        assertTrue(other.isEmpty()); assertSame(f.expected,f.map.get(f.selected));
        assertSame(f.expected,((Map.Entry<?,?>)retained).getValue()); assertTrue(f.ledger.validate(old));
    }
    @Test void everyUnboundPendingAliasRefusesAtomicAdmissionWithoutPublishingBindings() throws Exception {
        for(int kind=0;kind<7;kind++) {
            Object retained=alias(kind);
            try(Write pending=f.boundary.before(retained,null,"unbound CHM alias write")) {
                assertThrows(IllegalStateException.class,f::acquire); assertEquals(0,f.boundary.boundObjects());
            }
        }
        Lease control=f.ledger.acquire("bare",Set.of(A));
        mutate(alias(6)); f.held(control); f.ledger.release(control); f.held(f.acquire());
    }
    @Test void firstResolverInstallationDuringPublicationFencesEveryPendingAlias() throws Exception {
        for(int kind=0;kind<7;kind++) {
            // Fresh boundary ensures no resolver exists before this publication.
            f.boundary=new WriteBoundary(f.ledger,8192);
            field(BoundaryHooks.class,"boundary").set(null,f.boundary);
            freshMap(); Object marker=new Object(); Object[] terminal={null};
            NativeGraph graph=new NativeGraph(new NativeGraph.Reader() {
                public List<Object> children(Object node) {
                    if(node instanceof Object[] a)return Arrays.asList(a);
                    if(node==marker)return List.of();
                    throw new IllegalArgumentException("unknown terminal");
                }
                public NativeGraph.Dependencies dependencies(List<Object> closure,Set<Resource> consumers) {
                    if(closure.stream().noneMatch(node->node==marker))return NativeGraph.Dependencies.EMPTY;
                    BindingPlan p=f.plan.read(f.map,f.selected,f.expected,consumers);
                    return new NativeGraph.Dependencies(p.edges(),p.fixedStorage());
                }
            },16,16);
            Lease l=f.boundary.bindAndAcquire("helper",()->new BindingPlan(List.of(new BindingPlan.Storage(terminal,Set.of(A),graph)),List.of()));
            Receipt old=f.ledger.receipt(l); Object retained=alias(kind);
            try(Write pending=f.boundary.before(retained,null,"pending new fixed registry alias")) {
                // Exercise actual prepublication under the same ledger lock.
                var propagate=WriteBoundary.class.getDeclaredMethod("propagate",Object.class,Set.class); propagate.setAccessible(true);
                synchronized(f.ledger) { propagate.invoke(f.boundary,marker,Set.of(A)); }
                f.lost(l,old); // The prior operation has NOT finished.
                mutate(retained);
            }
            f.lost(l,old); f.ledger.release(l);
        }
    }
    @Test void resolverPinsBootstrapIdentityAndNeverCallsUserAccessors() throws Exception {
        JdkMapOwners owners=new JdkMapOwners();
        for(int kind=0;kind<7;kind++)assertSame(f.map,owners.owner(alias(kind)));
        Map.Entry<Object,Object> foreign=new Map.Entry<>() {
            public Object getKey(){throw new AssertionError("callback");}
            public Object getValue(){throw new AssertionError("callback");}
            public Object setValue(Object value){throw new AssertionError("callback");}
        };
        assertNull(owners.owner(foreign)); assertNull(owners.owner(f.map));
        assertSame(f.map,owners.owner(Collections.checkedCollection(Collections.synchronizedCollection(f.map.keySet()),UUID.class)));
    }
}
