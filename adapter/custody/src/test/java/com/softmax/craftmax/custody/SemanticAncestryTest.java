package com.softmax.craftmax.custody;

import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Composition, not qualification of the native binder. */
class SemanticAncestryTest {
    static class Owner { public Object handle=new Object(), storage=new int[]{1}; }
    final Resource resource=new Resource("semantic-ancestry","terminal");
    final CustodyLedger ledger=new CustodyLedger(()->true,16);
    final WriteBoundary boundary=new WriteBoundary(ledger,128);
    final Owner owner=new Owner();
    Lease acquire() throws Exception {
        NativeGraph graph=new NativeGraph(value->{
            if(value instanceof int[]) return List.of();
            throw new IllegalArgumentException("unknown storage");
        },16,32);
        return boundary.bindAndAcquire("helper",new BindingPlan(List.of(),List.of(
            new BindingPlan.Edge(owner,Owner.class.getField("handle"),Set.of(resource),null),
            new BindingPlan.Edge(owner,Owner.class.getField("storage"),Set.of(resource),graph))));
    }
    @Test void semanticReceiverAllowsExactTerminalCommitAndStillLosesOnEqualForeignAttempt() throws Exception {
        Lease lease=acquire(); Receipt prior=ledger.receipt(lease);
        ledger.helperWrite(lease,prior,List.of(resource),()->true,()->{
            try(Write attempt=boundary.targetedSemantic(new Object[]{owner},"terminal native API")) {
                assertEquals(State.HELD,ledger.receipt(lease).state());
                try(Write store=boundary.before(owner.storage,null,"terminal array store")) {
                    ((int[])owner.storage)[0]=2;
                }
            }
        });
        assertTrue(ledger.validate(ledger.receipt(lease))); assertFalse(ledger.validate(prior));
        try(Write attempt=boundary.targetedSemantic(new Object[]{owner},"equal foreign native API")) {
            assertEquals(State.LOST,ledger.receipt(lease).state());
        }
    }
    @Test void exactFixedStoreInsideAuthorizedSemanticCallStillLoses() throws Exception {
        Lease lease=acquire();
        ledger.helperWrite(lease,ledger.receipt(lease),List.of(resource),()->true,()->{
            try(Write attempt=boundary.targetedSemantic(new Object[]{owner},"native lifecycle")) {
                try(Write store=boundary.beforeField(owner,Owner.class,"handle","Ljava/lang/Object;",owner.handle,"equal fixed store")) {
                    owner.handle=owner.handle;
                }
            }
        });
        assertEquals(State.LOST,ledger.receipt(lease).state());
    }
    @Test void unknownIndirectReceiverWriteCannotBorrowTerminalAuthority() throws Exception {
        Lease lease=acquire();
        ledger.helperWrite(lease,ledger.receipt(lease),List.of(resource),()->true,()->{
            try(Write store=boundary.before(owner,null,"unknown indirect target")) {}
        });
        assertEquals(State.LOST,ledger.receipt(lease).state());
    }
}
