package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.custody.SessionFixture;
import org.bukkit.entity.Mob;
import org.bukkit.inventory.*;
import org.bukkit.persistence.PersistentDataContainer;
import org.junit.jupiter.api.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Actual grouped adapter consumer, TEST ledger rather than native admission. */
class CustodyTransactionTest {
    final Mob body=mock(Mob.class);
    final EntityEquipment equipment=mock(EntityEquipment.class);
    HelperInventory inventory;
    @BeforeEach void setup() {
        when(body.getEquipment()).thenReturn(equipment);
        when(body.getPersistentDataContainer()).thenReturn(mock(PersistentDataContainer.class));
        inventory=new HelperInventory(null,body);
    }
    SessionFixture bind() {
        SessionFixture fixture=new SessionFixture(body);
        doAnswer(i->{fixture.store();return null;}).when(equipment).setItemInMainHand(any());
        return fixture;
    }
    @Test void previewRestoreAndFinalWorldInventoryCommitShareOriginalAdvancingObservation() {
        SessionFixture fixture=bind(); Object original=inventory.custodyReceipt();
        CustodyTransaction transaction=inventory.transaction();
        transaction.commit(fixture::store); // preview
        Object preview=inventory.custodyReceipt(); assertNotEquals(original,preview);
        assertFalse(inventory.resumeCustody(original));
        // Protection callback is outside the native permit.
        assertTrue(inventory.resumeCustody(preview));
        transaction.commit(fixture::store); // restore
        Object restored=inventory.custodyReceipt(); assertNotEquals(preview,restored);
        HelperInventory.Prepared prepared=inventory.prepare(new ItemStack[1]);
        inventory.commitNative(prepared,transaction,fixture::store);
        assertNotEquals(restored,inventory.custodyReceipt());
        assertTrue(inventory.resumeCustody(inventory.custodyReceipt()));
        verify(equipment).setItemInMainHand(null);
    }
    @Test void equalForeignCallbackCannotRestoreOrCommitTheFinalWorldSetter() {
        SessionFixture fixture=bind(); CustodyTransaction transaction=inventory.transaction();
        transaction.commit(fixture::store);
        fixture.foreignIdenticalStore();
        AtomicInteger writes=new AtomicInteger();
        assertFalse(transaction.valid());
        assertThrows(CustodyGuard.Refused.class,()->transaction.commit(writes::incrementAndGet));
        assertThrows(CustodyGuard.Refused.class,()->inventory.commitNative(inventory.prepare(new ItemStack[1]),transaction,writes::incrementAndGet));
        assertEquals(0,writes.get()); verify(equipment,never()).setItemInMainHand(any());
    }
    @Test void anotherSuccessfulHelperOperationCannotRefreshAnOlderWorldTransaction() {
        bind(); CustodyTransaction stale=inventory.transaction();
        inventory.commitNative(inventory.prepare(new ItemStack[1]));
        AtomicInteger writes=new AtomicInteger();
        assertThrows(CustodyGuard.Refused.class,()->inventory.commitNative(inventory.prepare(new ItemStack[1]),stale,writes::incrementAndGet));
        assertEquals(0,writes.get());
    }
    @Test void groupSetterFailureConsumesProposalAndLosesWholeSession() {
        SessionFixture fixture=bind(); CustodyTransaction transaction=inventory.transaction();
        HelperInventory.Prepared prepared=inventory.prepare(new ItemStack[1]);
        assertThrows(IllegalArgumentException.class,()->inventory.commitNative(prepared,transaction,()->{
            fixture.store(); throw new IllegalArgumentException("world setter failed after first store");
        }));
        assertFalse(transaction.valid()); assertFalse(inventory.resumeCustody(inventory.custodyReceipt()));
        assertThrows(IllegalStateException.class,()->inventory.commitNative(prepared,transaction,()->{}));
        verify(equipment,never()).setItemInMainHand(any());
    }
    @Test void noBindingAtEntryCannotBeUpgradedDuringProtectionOrPreparation() {
        CustodyTransaction unleased=inventory.transaction(); bind();
        assertThrows(CustodyGuard.Refused.class,()->unleased.commit(()->fail("late grant ran world setter")));
        assertThrows(CustodyGuard.Refused.class,()->inventory.commitNative(inventory.prepare(new ItemStack[1]),unleased,()->fail("late grant ran world setter")));
    }
    @Test void nativeGroupRejectsAnotherHelpersTransactionBeforeAnyWrite() {
        bind(); HelperInventory other=new HelperInventory(null,mock(Mob.class));
        assertThrows(IllegalArgumentException.class,()->inventory.commitNative(inventory.prepare(new ItemStack[1]),other.transaction(),()->fail("foreign transaction")));
        verify(equipment,never()).setItemInMainHand(any());
    }
    @Test void reentrantGroupCannotReuseTheOuterObservation() {
        bind(); CustodyTransaction transaction=inventory.transaction();
        transaction.commit(()->assertThrows(CustodyGuard.Refused.class,()->transaction.commit(()->fail("reentry"))));
        assertTrue(transaction.valid());
    }
}
