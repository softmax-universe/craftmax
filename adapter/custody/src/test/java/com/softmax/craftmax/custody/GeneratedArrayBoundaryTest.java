package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import java.util.function.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Real transformed calls and bootstrap array writers, not modeled hook calls. */
class GeneratedArrayBoundaryTest {
    static final Resource A=new Resource("generated-destination","left"),B=new Resource("generated-destination","right");
    CustodyLedger ledger; WriteBoundary boundary; Object prior,writer; Class<?> writerType;
    @BeforeEach void setup() throws Exception {
        Field hook=BoundaryHooks.class.getDeclaredField("boundary");hook.setAccessible(true);prior=hook.get(null);hook.set(null,null);
        ledger=new CustodyLedger(()->true,32);boundary=new WriteBoundary(ledger,8192);BoundaryHooks.install(boundary);
        writerType=JdkUuidRegistryPlanTest.define(new StoreTransformer().transform(
            JdkUuidRegistryPlanTest.bytes(com.softmax.craftmax.custody.fixture.StorageWriter.class)));
        writer=writerType.getConstructor().newInstance();
    }
    @AfterEach void restore() throws Exception {
        Field hook=BoundaryHooks.class.getDeclaredField("boundary");hook.setAccessible(true);hook.set(null,prior);
    }
    Object call(String method,Class<?>[] types,Object... args) throws Exception {return writerType.getMethod(method,types).invoke(writer,args);}
    Lease acquire(Object[] destination,Resource resource) {boundary.bind(destination,Set.of(resource));return ledger.acquire("helper",Set.of(resource));}
    Object[] generated(Collection<?> source,IntFunction<Object[]> generator) throws Exception {
        return (Object[])call("generatedToArray",new Class<?>[]{Collection.class,IntFunction.class},source,generator);
    }
    @Test void equalGeneratedDestinationLosesBothConsumersBeforeBootstrapWrites() throws Exception {
        for(String route:List.of("direct","reflection","reference","stream")) {
            Object[] destination={"same","same"};Lease a=acquire(destination,A),b=acquire(destination,B);
            Receipt oldA=ledger.receipt(a),oldB=ledger.receipt(b);
            List<Object> source=new ArrayList<>(List.of("same","same")) {
                @Override public <T>T[] toArray(T[] array) {
                    assertFalse(ledger.validate(oldA));assertFalse(ledger.validate(oldB));
                    return super.toArray(array);
                }
            };
            IntFunction<Object[]> generator=n->destination;Object[] result;
            switch(route) {
                case "reflection" -> {Object[] arguments={generator};result=(Object[])call("reflectedGeneratedToArray",new Class<?>[]{Collection.class,Object[].class},source,arguments);assertSame(generator,arguments[0]);}
                case "reference" -> {
                    Function<IntFunction<Object[]>,Object[]> reference=(Function<IntFunction<Object[]>,Object[]>)call("generatedToArrayReference",new Class<?>[]{Collection.class},source);
                    result=reference.apply(generator);
                }
                case "stream" -> result=(Object[])call("streamToArray",new Class<?>[]{java.util.stream.Stream.class,IntFunction.class},source.stream(),generator);
                default -> result=generated(source,generator);
            }
            assertSame(destination,result);assertArrayEquals(new Object[]{"same","same"},result);
            assertEquals(State.LOST,ledger.receipt(a).state());assertEquals(State.LOST,ledger.receipt(b).state());
            assertFalse(ledger.validate(oldA));assertFalse(ledger.validate(oldB));ledger.requireQuiescent();ledger.release(a);ledger.release(b);
        }
    }
    @Test void freshArraysDoNotRevokeSourceOrPoisonLaterAdmissions() throws Exception {
        Object[] source={"same"};Lease first=acquire(source,A);Receipt receipt=ledger.receipt(first);
        for(String route:List.of("direct","reflection","reference","stream")) {
            IntFunction<Object[]> generator=Object[]::new;
            if(route.equals("reflection")) call("reflectedGeneratedToArray",new Class<?>[]{Collection.class,Object[].class},Arrays.asList(source),new Object[]{generator});
            else if(route.equals("reference")) ((Function<IntFunction<Object[]>,Object[]>)call("generatedToArrayReference",new Class<?>[]{Collection.class},Arrays.asList(source))).apply(generator);
            else if(route.equals("stream")) call("streamToArray",new Class<?>[]{java.util.stream.Stream.class,IntFunction.class},Arrays.stream(source),generator);
            else assertArrayEquals(source,generated(Arrays.asList(source),generator));
            assertTrue(ledger.validate(receipt));ledger.requireQuiescent();
        }
        ledger.release(first);Lease next=ledger.acquire("helper",Set.of(A));assertTrue(ledger.validate(ledger.receipt(next)));
    }
    @Test void helperConsumesOriginalReceiptAndCannotReuseIt() throws Exception {
        Object[] destination={"same"};Lease l=acquire(destination,A);Receipt old=ledger.receipt(l);
        ledger.helperWrite(l,old,Set.of(A),()->true,()->generated(List.of("next"),n->destination));
        Receipt next=ledger.receipt(l);assertTrue(ledger.validate(next));assertFalse(ledger.validate(old));assertEquals("next",destination[0]);
        assertThrows(IllegalStateException.class,()->ledger.helperWrite(l,old,Set.of(A),()->true,()->fail("stale writer")));
    }
    @Test void destinationRemainsInFlightUntilVirtualCallReturns() throws Exception {
        Object[] destination={"same"};
        Collection<Object> source=new ArrayList<>(List.of("same")) {
            @Override public <T>T[] toArray(T[] array) {
                assertThrows(IllegalStateException.class,ledger::requireQuiescent);
                assertThrows(IllegalStateException.class,()->acquire(destination,A));
                return super.toArray(array);
            }
        };
        assertSame(destination,generated(source,n->destination));ledger.requireQuiescent();
        Lease l=acquire(destination,A);assertTrue(ledger.validate(ledger.receipt(l)));
    }
    @Test void exceptionsReleaseEveryGeneratedArrayScopeAndPreserveOriginalFailure() throws Exception {
        Object[] destination={"same"};RuntimeException original=new IllegalArgumentException("original failure");
        Collection<Object> source=new ArrayList<>() {
            @Override public <T>T[] toArray(IntFunction<T[]> generator) {
                generator.apply(1);generator.apply(2);throw original;
            }
        };
        InvocationTargetException failure=assertThrows(InvocationTargetException.class,()->generated(source,n->destination));
        assertSame(original,failure.getCause());
        assertTrue(assertThrows(IllegalStateException.class,()->acquire(destination,A)).getMessage().contains("generated-array exceptional writers not quiescent"));
    }
    @Test void multipleDestinationsAreFencedAndRetainedGeneratorCannotEscapeCompletedScope() throws Exception {
        Object[] first={"same"},second={"same"};Lease a=acquire(first,A),b=acquire(second,B);
        Receipt oldA=ledger.receipt(a),oldB=ledger.receipt(b);IntFunction<?>[] retained=new IntFunction<?>[1];
        Collection<Object> source=new ArrayList<>() {
            @Override public <T>T[] toArray(IntFunction<T[]> generator) {
                retained[0]=generator;T[] one=generator.apply(1);assertFalse(ledger.validate(oldA));assertEquals(State.HELD,ledger.receipt(b).state());
                T[] two=generator.apply(2);assertFalse(ledger.validate(oldB));return two;
            }
        };
        assertSame(second,generated(source,n->n==1?first:second));ledger.requireQuiescent();
        assertThrows(IllegalStateException.class,()->retained[0].apply(1));
    }
    @Test void nullGeneratorAndBadGeneratorResultRetainJvmFailureAndDoNotLeakScopes() throws Exception {
        InvocationTargetException absent=assertThrows(InvocationTargetException.class,()->generated(List.of("same"),null));
        assertInstanceOf(NullPointerException.class,absent.getCause());ledger.requireQuiescent();
        InvocationTargetException missing=assertThrows(InvocationTargetException.class,()->generated(List.of("same"),n->null));
        assertInstanceOf(NullPointerException.class,missing.getCause());ledger.requireQuiescent();
    }
    @Test void firstStopCauseSurvivesLaterLivenessFailures() {
        ledger.stop("original opaque site");ledger.stop("later failure");
        assertEquals("write-boundary enforcement unavailable: original opaque site",assertThrows(IllegalStateException.class,
            ()->ledger.acquire("helper",Set.of(A))).getMessage());
    }
    @Test void concurrentGeneratorsDoNotSerializeCallbacksOrLoseCompletionOwnership() throws Exception {
        Object[] first={"same"},second={"same"};Lease a=acquire(first,A),b=acquire(second,B);
        var pool=java.util.concurrent.Executors.newFixedThreadPool(2);
        var entered=new java.util.concurrent.CyclicBarrier(2);
        Collection<Object> source=new ArrayList<>() {
            @Override public <T>T[] toArray(IntFunction<T[]> generator) {
                var one=pool.submit(()->generator.apply(1));var two=pool.submit(()->generator.apply(2));
                try {one.get(5,java.util.concurrent.TimeUnit.SECONDS);return two.get(5,java.util.concurrent.TimeUnit.SECONDS);}
                catch(Exception failure) {throw new IllegalStateException(failure);}
            }
        };
        try {
            assertSame(second,generated(source,n->{
                try {entered.await(3,java.util.concurrent.TimeUnit.SECONDS);}
                catch(Exception failure) {throw new IllegalStateException(failure);}
                return n==1?first:second;
            }));
            assertEquals(State.LOST,ledger.receipt(a).state());assertEquals(State.LOST,ledger.receipt(b).state());
            ledger.requireQuiescent();ledger.release(a);ledger.release(b);
            assertTrue(ledger.validate(ledger.receipt(ledger.acquire("helper",Set.of(A)))));
        } finally {pool.shutdownNow();assertTrue(pool.awaitTermination(5,java.util.concurrent.TimeUnit.SECONDS));}
    }
    @Test void generatedScopeBoundRefusesBeforeReturningAnotherArrayAndUnwindsAllEarlierScopes() throws Exception {
        Object[] destination={"same"};int[] returned={0};
        Collection<Object> source=new ArrayList<>() {
            @Override public <T>T[] toArray(IntFunction<T[]> generator) {
                for(int i=0;i<1025;i++) {generator.apply(1);returned[0]++;}
                throw new AssertionError("scope bound was not enforced");
            }
        };
        InvocationTargetException failure=assertThrows(InvocationTargetException.class,()->generated(source,n->destination));
        assertEquals("generated-array scope capacity exhausted",failure.getCause().getMessage());assertEquals(1024,returned[0]);
        assertTrue(assertThrows(IllegalStateException.class,()->acquire(destination,A)).getMessage().contains("generated-array exceptional writers not quiescent"));
    }
    @Test void generatorFailureBeforeAnyDestinationDoesNotPoisonEpoch() throws Exception {
        RuntimeException original=new IllegalArgumentException("generator failure");
        InvocationTargetException failure=assertThrows(InvocationTargetException.class,()->generated(List.of("same"),n->{throw original;}));
        assertSame(original,failure.getCause());ledger.requireQuiescent();
        assertTrue(ledger.validate(ledger.receipt(acquire(new Object[]{"same"},A))));
    }
    void exceptionalParallelSibling(boolean initiallyBound) throws Exception {
        Object[] destination={"same","same"};Lease old=initiallyBound?acquire(destination,A):null;
        var entered=new java.util.concurrent.CountDownLatch(1);
        var release=new java.util.concurrent.CountDownLatch(1);
        var done=new java.util.concurrent.CountDownLatch(1);
        RuntimeException original=new IllegalArgumentException("parallel original failure");
        var source=List.of(0,1).parallelStream().map(n->{
            if(n==0) {
                entered.countDown();
                try {if(!release.await(5,java.util.concurrent.TimeUnit.SECONDS)) throw new AssertionError("sibling release timeout");}
                catch(InterruptedException failure) {throw new IllegalStateException(failure);}
                finally {done.countDown();}
                return "late sibling";
            }
            try {if(!entered.await(3,java.util.concurrent.TimeUnit.SECONDS)) throw new AssertionError("sibling did not enter");}
            catch(InterruptedException failure) {throw new IllegalStateException(failure);}
            throw original;
        });
        try {
            InvocationTargetException failure=assertThrows(InvocationTargetException.class,()->call("streamToArray",
                new Class<?>[]{java.util.stream.Stream.class,IntFunction.class},source,(IntFunction<Object[]>)n->destination));
            assertSame(original,failure.getCause());assertEquals(1,done.getCount(),"exception propagated before sibling joined");
            assertArrayEquals(new Object[]{"same","same"},destination,"sibling has not written yet");
            if(old!=null) assertEquals(State.LOST,ledger.receipt(old).state());
            assertTrue(assertThrows(IllegalStateException.class,()->acquire(destination,A)).getMessage().contains("generated-array exceptional writers not quiescent"));
        } finally {
            release.countDown();assertTrue(done.await(5,java.util.concurrent.TimeUnit.SECONDS));
            assertTrue(java.util.concurrent.ForkJoinPool.commonPool().awaitQuiescence(5,java.util.concurrent.TimeUnit.SECONDS));
        }
        assertEquals("late sibling",destination[0],"actual bootstrap store occurred after failed return/admission denial");
    }
    @Test void actualParallelExceptionCannotReleaseFencingWhileSiblingStillWrites() throws Exception {exceptionalParallelSibling(true);}
    @Test void actualParallelExceptionBeforeFirstBindingStillRefusesFutureAdmission() throws Exception {exceptionalParallelSibling(false);}
}
