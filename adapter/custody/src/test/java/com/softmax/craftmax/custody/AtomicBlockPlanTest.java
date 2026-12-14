package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.Field;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;
import com.softmax.craftmax.custody.BlockAddressIndexTest.*;
import com.softmax.craftmax.custody.BlockAddressIndexTest.Vector;

/** Modeled atomic API projection, not full Paper admission qualification. */
class AtomicBlockPlanTest {
    final Resource cell = new Resource("atomic-cell", "world/1/2/3");
    final Resource other = new Resource("atomic-cell", "world/4/2/3");
    final Object world = new ForeignWorld();
    final Block block = new Block(world, new Position(1,2,3));
    final int[] storage = {7};
    final NativeGraph graph = new NativeGraph(value -> {
        if (value instanceof int[]) return List.of();
        throw new IllegalArgumentException("not native terminal storage");
    }, 32, 64);
    CustodyLedger ledger;
    WriteBoundary boundary;

    static String hash(Class<?> type) throws Exception {
        String name = type.getName().replace('.','/');
        try (InputStream input = type.getResourceAsStream("/"+name+".class")) {
            byte[] bytes = input.readAllBytes();
            NativeInputs.record(type.getClassLoader(), name, bytes);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        }
    }
    BlockAddressIndex index(int max) throws Exception {
        return new BlockAddressIndex(Block.class, Position.class, Vector.class, max,
            hash(Block.class), hash(Position.class), hash(Vector.class));
    }
    void installIndex(int max) throws Exception {
        Field f = WriteBoundary.class.getDeclaredField("blockAddresses"); f.setAccessible(true); f.set(boundary,index(max));
    }
    @BeforeEach void setup() throws Exception {
        ledger = new CustodyLedger(() -> true,32); boundary = new WriteBoundary(ledger,128); installIndex(128);
    }
    BindingPlan plan(Block wrapper, Resource resource) {
        return new BindingPlan(List.of(new BindingPlan.Storage(storage,Set.of(resource),graph)),
            List.of(),List.of(),List.of(new BindingPlan.Block(wrapper,Set.of(resource))));
    }
    Block fresh(int x) { return new Block(world,new Position(x,2,3)); }
    void attempt(Block wrapper) {
        try (Write ignored = boundary.targetedSemantic(new Object[]{wrapper},"modeled CraftBlock equal attempt")) { }
    }
    void valid(Receipt receipt) { assertTrue(ledger.validate(receipt),receipt.toString()); }

    @Test void cellAndTerminalGraphArePublishedTogetherWithoutWalkingWrappersAsPalettes() throws Exception {
        Lease lease = boundary.bindAndAcquire("helper",plan(block,cell)); Receipt first = ledger.receipt(lease);
        valid(first); assertEquals(1,boundary.boundObjects());
        attempt(fresh(4)); valid(first);
        attempt(new Block(new ForeignWorld(),new Position(1,2,3))); valid(first);
        ledger.helperWrite(lease,first,List.of(cell),() -> true,() -> {
            attempt(fresh(1));
            try (Write ignored = boundary.before(storage,null,"native palette write")) { storage[0] = 7; }
        });
        Receipt next = ledger.receipt(lease); valid(next); assertFalse(ledger.validate(first));
        attempt(fresh(1)); assertEquals(State.LOST,ledger.receipt(lease).state());
    }
    @Test void everyOriginalAddressFieldIsFixedEvenInsideHelperPermit() throws Exception {
        for (String name : List.of("world","position","x","y","z")) {
            Lease lease = boundary.bindAndAcquire("helper",plan(block,cell)); Receipt old = ledger.receipt(lease);
            Object owner = name.equals("world") || name.equals("position") ? block : block.position;
            Field f = (owner == block ? Block.class : Vector.class).getDeclaredField(name); f.setAccessible(true);
            ledger.helperWrite(lease,old,List.of(cell),() -> true,() -> {
                try (Write ignored = boundary.beforeField(owner,f.getDeclaringClass(),name,f.getType().descriptorString(),
                        f.getType().isPrimitive() ? null : f.get(owner),"same address field")) { }
            });
            assertEquals(State.LOST,ledger.receipt(lease).state(),name); ledger.release(lease);
        }
    }
    @Test void lateUnsupportedRootAndWrongWrapperPublishNeitherAddressNorFields() throws Exception {
        for (boolean wrongWrapper : List.of(false,true)) {
            BindingPlan bad = wrongWrapper
                ? new BindingPlan(List.of(),List.of(),List.of(),List.of(new BindingPlan.Block(block,Set.of(cell)),
                    new BindingPlan.Block(new Object(),Set.of(other))))
                : new BindingPlan(List.of(new BindingPlan.Storage(new Object(),Set.of(other),graph)),List.of(),List.of(),
                    List.of(new BindingPlan.Block(block,Set.of(cell))));
            assertThrows(IllegalArgumentException.class,() -> boundary.bindAndAcquire("helper",bad));
            assertEquals(0,boundary.boundObjects());
            Lease control = ledger.acquire("control",List.of(cell,other)); Receipt old = ledger.receipt(control);
            attempt(fresh(1)); valid(old);
            try (Write ignored = boundary.beforeField(block,Block.class,"world","Ljava/lang/Object;",world,"unpublished field")) { }
            valid(old); ledger.release(control);
        }
        valid(ledger.receipt(boundary.bindAndAcquire("helper",plan(block,cell))));
    }
    @Test void addressCapacityFailureDoesNotReserveTheFirstStagedCell() throws Exception {
        installIndex(1);
        var bad = new BindingPlan(List.of(),List.of(),List.of(),List.of(new BindingPlan.Block(block,Set.of(cell)),
            new BindingPlan.Block(fresh(4),Set.of(other))));
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",bad));
        // If the first stage leaked, this different cell would exhaust capacity.
        valid(ledger.receipt(boundary.bindAndAcquire("helper",plan(fresh(4),other))));
    }
    @Test void overlapDenialDoesNotAddResourcesToAnExistingAddress() {
        Lease first = boundary.bindAndAcquire("first",plan(block,cell)); Receipt old = ledger.receipt(first);
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("overlap",plan(fresh(4),cell)));
        attempt(fresh(4)); valid(old);
        ledger.release(first);
        Lease control = ledger.acquire("control",List.of(cell,other)); Receipt receipt = ledger.receipt(control);
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("overlap",plan(block,other)));
        // Old address retains cell only; failed stage must not add 'other'.
        ledger.release(control);
        Lease otherLease = ledger.acquire("other",List.of(other)); Receipt otherReceipt = ledger.receipt(otherLease);
        attempt(fresh(1)); valid(otherReceipt);
    }
    @Test void fieldCapacityAndInflightDenialsLeaveAddressProjectionUnpublished() throws Exception {
        boundary = new WriteBoundary(ledger,4); installIndex(8);
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",plan(block,cell)));
        Lease control = ledger.acquire("control",List.of(cell)); Receipt old = ledger.receipt(control);
        attempt(fresh(1)); valid(old); ledger.release(control);
        boundary = new WriteBoundary(ledger,128); installIndex(128);
        try (Write ignored = boundary.before(new Object(),null,"initial writer")) {
            assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",plan(block,cell)));
        }
        control = ledger.acquire("control",List.of(cell)); old = ledger.receipt(control); attempt(fresh(1)); valid(old);
    }
    @Test void admissionReentryCannotPublishAStaleAddressPlan() throws Exception {
        AtomicBoolean once = new AtomicBoolean();
        ledger = new CustodyLedger(() -> true, ignored -> {
            if (once.compareAndSet(false,true)) try (Write write = boundary.before(new Object(),null,"admission reentry")) { }
            return true;
        },32);
        boundary = new WriteBoundary(ledger,128); installIndex(128);
        assertThrows(IllegalStateException.class,() -> boundary.bindAndAcquire("helper",plan(block,cell)));
        Lease control = ledger.acquire("control",List.of(cell)); Receipt old = ledger.receipt(control); attempt(fresh(1)); valid(old);
        ledger.release(control); valid(ledger.receipt(boundary.bindAndAcquire("helper",plan(block,cell))));
    }
    @Test void staleGenerationCannotResumeAfterEqualReplacementAndReacquisition() {
        Lease first = boundary.bindAndAcquire("helper",plan(block,cell)); Receipt old = ledger.receipt(first);
        attempt(fresh(1)); ledger.release(first);
        Lease next = boundary.bindAndAcquire("helper",plan(block,cell)); Receipt current = ledger.receipt(next);
        valid(current); assertFalse(ledger.validate(old)); assertTrue(current.leaseGeneration()>old.leaseGeneration());
        assertThrows(IllegalStateException.class,() -> ledger.helperWrite(next,old,List.of(cell),() -> true,
            () -> fail("stale address generation executed")));
        valid(current);
    }
}
