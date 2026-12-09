package com.softmax.craftmax.custody;

import java.util.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Production issuance MODE with TEST qualification/roots, not a native grant. */
class ProductionIssuanceTest {
    private final Resource resource = new Resource("test","complete-binding");
    private final AtomicBoolean healthy = new AtomicBoolean(true), qualified = new AtomicBoolean(true);
    private final AtomicInteger admissions = new AtomicInteger();
    private final CustodyLedger ledger = CustodyLedger.production(healthy::get, resources->{
        admissions.incrementAndGet(); return qualified.get();
    },16);
    private final WriteBoundary boundary = new WriteBoundary(ledger,32);
    private final NativeGraph graph = new NativeGraph(value->List.of(),32,32);
    private BindingPlan plan(Object root) {
        return new BindingPlan(List.of(new BindingPlan.Storage(root,Set.of(resource),graph)),List.of());
    }
    @Test void qualifiedResourcesNeverAllowPublicUnboundIssuance() {
        assertThrows(IllegalStateException.class,()->ledger.acquire("plugin-selected-owner",List.of(resource)));
        assertEquals(0,admissions.get());
        assertThrows(IllegalStateException.class,()->ledger.acquire(null,null));
        assertEquals(0,admissions.get());
    }
    @Test void atomicTestBinderCanGrantAndForeignEqualAttemptRevokes() {
        Object root = new Object(); Lease lease = boundary.bindAndAcquire("server",plan(root));
        Receipt original = ledger.receipt(lease); assertTrue(ledger.validate(original));
        assertEquals(1,admissions.get());
        try (var write = boundary.before(root,null,"equal-content-attempt")) {}
        assertFalse(ledger.validate(original)); assertEquals(State.LOST,ledger.receipt(lease).state());
        assertEquals(1,ledger.receipt(lease).foreignAttempts());
    }
    @Test void publicAcquisitionCannotReusePreviouslyQualifiedBoundResources() {
        Object root = new Object(); Lease lease = boundary.bindAndAcquire("server",plan(root));
        Receipt original = ledger.receipt(lease); ledger.release(lease);
        assertThrows(IllegalStateException.class,()->ledger.acquire("server",List.of(resource)));
        Lease fresh = boundary.bindAndAcquire("server",plan(root)); Receipt current = ledger.receipt(fresh);
        assertTrue(current.leaseGeneration()>original.leaseGeneration());
        assertTrue(current.resources().getFirst().generation()>original.resources().getFirst().generation());
        assertFalse(ledger.validate(original)); assertTrue(ledger.validate(current));
    }
    @Test void failedQualificationDoesNotPublishTheNativePlanOrConsumeGeneration() {
        Object deniedRoot = new Object(); qualified.set(false);
        assertThrows(IllegalStateException.class,()->boundary.bindAndAcquire("server",plan(deniedRoot)));
        qualified.set(true); Lease lease = boundary.bindAndAcquire("server",plan(new Object()));
        Receipt original = ledger.receipt(lease); assertEquals(1,original.leaseGeneration());
        try (var write = boundary.before(deniedRoot,null,"not-published")) {}
        assertTrue(ledger.validate(original));
    }
    @Test void inFlightAdmissionAndCoverageLossStillRefuseTheAtomicBinder() {
        try (var write = ledger.beginWrite(List.of(),"in-flight-unbound-store")) {
            assertThrows(IllegalStateException.class,()->boundary.bindAndAcquire("server",plan(new Object())));
        }
        healthy.set(false);
        assertThrows(IllegalStateException.class,()->boundary.bindAndAcquire("server",plan(new Object())));
    }
    @Test void runtimeFacadeRemainsSealedAndUnqualified() {
        assertThrows(IllegalStateException.class,()->MonitorRuntime.ledger().acquire("plugin",List.of(resource)));
        assertFalse(MonitorRuntime.status().qualified());
    }
}
