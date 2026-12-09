package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.custody.SessionFixture;
import java.util.*;
import java.util.function.*;
import org.bukkit.entity.Mob;
import org.bukkit.inventory.*;
import org.bukkit.persistence.PersistentDataContainer;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Actual task/adapter consumers with a TEST ledger, NOT native qualification. */
class HelperTaskCustodyTest {
    final Mob helper=mock(Mob.class);
    final EntityEquipment equipment=mock(EntityEquipment.class);
    final HelperInventory inventory=new HelperInventory(null,helper);
    final List<Result> results=new ArrayList<>();
    long now;
    int moves,commits;
    BooleanSupplier retained;
    Runnable duringCheck=()->{};
    Runnable duringStop=()->{};
    final BodyPort body=new BodyPort() {
        public Vec3 position() { return new Vec3(0,80,0); }
        public void move(Vec3 to) { moves++; }
        public boolean blocked(Vec3 at) { return false; }
        public String ownerId() { return "owner"; }
        public Vec3 ownerPosition() { return new Vec3(10,80,0); }
        public boolean canRoam(Vec3 to) { return true; }
        public boolean walks() { return true; }
        public void stopNavigation() { duringStop.run(); }
        public void navigate(Vec3 to,double radius,long at,BooleanSupplier active) { retained=active;moves++; }
        public ContainerWork.Port containers() { return new ContainerWork.Port() {
            public String check(Action action) { duringCheck.run();return null; }
            public Result commit(Action action,BooleanSupplier active) {
                assertTrue(active.getAsBoolean());
                inventory.commitNative(inventory.prepare(new ItemStack[1]));commits++;
                return new Result("done","stored","",Map.of());
            }
        }; }
    };
    final TaskRunner runner=new TaskRunner(body,()->now,(id,pos)->{});
    @BeforeEach void setup() {
        when(helper.getEquipment()).thenReturn(equipment);
        when(helper.getPersistentDataContainer()).thenReturn(mock(PersistentDataContainer.class));
    }
    SessionFixture bind() {
        SessionFixture fixture=new SessionFixture(helper);
        doAnswer(call->{fixture.store();return null;}).when(equipment).setItemInMainHand(any());
        return fixture;
    }
    Action action(String id,String op) { return new Action(id,op,"helper",5,Map.of("x",10,"y",80,"z",0)); }
    void submit(String id,String op) { HelperTaskCustody.submit(inventory,runner,action(id,op),results::add); }
    void interrupted() {
        runner.tick();runner.tick();assertNull(runner.activeId());assertEquals(1,results.size());
        assertEquals("interrupted",results.getFirst().code());assertEquals(0,moves);assertEquals(0,commits);
        verify(equipment,never()).setItemInMainHand(any());
    }
    @Test void equalForeignWriteBetweenSubmitAndFirstTickDeniesWithoutFreshCommitCapture() {
        SessionFixture fixture=bind();submit("store","mc.store");fixture.foreignIdenticalStore();interrupted();
    }
    @Test void successorBetweenSubmitAndFirstTickCannotBeAdoptedByOldWork() {
        SessionFixture fixture=bind();submit("store","mc.store");fixture.nextInstruction();interrupted();
    }
    @Test void previouslyUnleasedTaskCannotAdoptFirstGrantAtExecution() {
        submit("store","mc.store");bind();interrupted();
    }
    @Test void helperSequenceAdvancedOutsideTaskCannotRefreshOriginalObservation() throws Exception {
        SessionFixture fixture=bind();submit("store","mc.store");fixture.interveningHelperCommit();interrupted();
    }
    @Test void originalObservationIsCapturedBeforeAdmissionCallbacks() {
        SessionFixture fixture=bind();duringCheck=()->fixture.nextInstruction();submit("store","mc.store");interrupted();
    }
    @Test void originalTaskNativeCommitConsumesReceiptAndClosesRetainedTransaction() {
        bind();Object original=inventory.custodyReceipt();submit("store","mc.store");
        CustodyTransaction captured=inventory.transaction();runner.tick();
        assertEquals("stored",results.getFirst().code());assertEquals(1,commits);
        assertFalse(inventory.resumeCustody(original));assertTrue(inventory.resumeCustody(inventory.custodyReceipt()));
        assertFalse(captured.valid());assertThrows(CustodyGuard.Refused.class,()->captured.commit(()->fail("retired task setter")));
    }
    @Test void successiveNativeStepsReuseOnlyTheirOwnAcknowledgedObservation() {
        SessionFixture fixture=bind();submit("walk","mc.goto");CustodyTransaction captured=inventory.transaction();
        captured.commit(fixture::store);assertSame(captured,inventory.transaction());
        inventory.commitNative(inventory.prepare(new ItemStack[1]));assertTrue(captured.valid());
        runner.tick();assertEquals(1,moves);assertTrue(retained.getAsBoolean());
        fixture.foreignIdenticalStore();assertFalse(retained.getAsBoolean());assertFalse(captured.valid());
        assertEquals("interrupted",results.getFirst().code());
    }
    @Test void busySubmissionDoesNotReplaceOrCloseExecutingTaskObservation() {
        bind();submit("first","mc.goto");CustodyTransaction captured=inventory.transaction();submit("busy","mc.store");
        assertEquals("busy",results.getFirst().code());assertSame(captured,inventory.transaction());assertTrue(captured.valid());
        runner.tick();assertEquals(1,moves);assertEquals("first",runner.activeId());
    }
    @Test void stopRemainsAvailableAfterLossAndCannotLeaveOldScopeActive() {
        SessionFixture fixture=bind();submit("first","mc.goto");CustodyTransaction captured=inventory.transaction();
        fixture.foreignIdenticalStore();submit("stop","mc.stop");
        assertEquals(List.of("stopped","stopped"),results.stream().map(Result::code).toList());
        assertFalse(captured.valid());assertNotSame(captured,inventory.transaction());assertNull(runner.activeId());
    }
    @Test void reentrantCompletionMayStartNewTaskWithoutOldCleanupClearingIt() {
        bind();HelperTaskCustody.submit(inventory,runner,action("store","mc.store"),result->{
            results.add(result);submit("next","mc.goto");
        });
        CustodyTransaction first=inventory.transaction();runner.tick();
        CustodyTransaction next=inventory.transaction();assertNotSame(first,next);assertFalse(first.valid());
        assertTrue(next.valid());runner.tick();assertEquals("next",runner.activeId());assertEquals(1,moves);
        inventory.endTask(first);assertSame(next,inventory.transaction());assertTrue(next.valid());
    }
    @Test void admissionExceptionRetiresOnlyItsOwnScope() {
        bind();duringCheck=()->{throw new IllegalArgumentException("check failed");};
        CustodyTransaction[] captured={null};duringCheck=()->{
            captured[0]=inventory.transaction();throw new IllegalArgumentException("check failed");
        };
        assertThrows(IllegalArgumentException.class,()->submit("store","mc.store"));
        assertFalse(captured[0].valid());assertNotSame(captured[0],inventory.transaction());
        duringCheck=()->{};submit("next","mc.store");runner.tick();assertEquals(1,commits);
    }
    @Test void legacyNonResumeTasksRemainUsableWithoutInventingAuthority() {
        submit("store","mc.store");runner.tick();assertEquals("stored",results.getFirst().code());
        assertNull(inventory.custodyReceipt());assertFalse(inventory.resumeCustody(null));assertEquals(1,commits);
    }
    @Test void failingCancellationCleanupCannotOrphanTheInventoryTaskScope() {
        bind();submit("old","mc.goto");CustodyTransaction original=inventory.transaction();
        duringStop=()->{throw new IllegalArgumentException("stop cleanup failed");};
        assertThrows(IllegalArgumentException.class,()->runner.cancel("stopped"));
        assertNull(runner.activeId());assertFalse(original.valid());assertNotSame(original,inventory.transaction());
        duringStop=()->{};submit("next","mc.store");runner.tick();assertEquals(1,commits);
    }
    @Test void cleanupReentrancySeesBusyUntilTheOldScopeIsRetired() {
        bind();submit("old","mc.goto");CustodyTransaction original=inventory.transaction();
        duringStop=()->submit("cleanup-reentry","mc.store");runner.cancel("stopped");
        assertEquals(List.of("busy","stopped"),results.stream().map(Result::code).toList());
        assertFalse(original.valid());assertNull(runner.activeId());
        duringStop=()->{};submit("next","mc.store");runner.tick();assertEquals(1,commits);
    }
    @Test void retiredProposalCannotBorrowLaterTasksSameUnchangedLease() {
        bind();submit("old","mc.goto");HelperInventory.Prepared stale=inventory.prepare(new ItemStack[1]);
        Object original=inventory.custodyReceipt();runner.cancel("stopped");submit("next","mc.goto");
        assertSame(original,inventory.custodyReceipt(),"no intervening write or generation change");
        assertThrows(CustodyGuard.Refused.class,()->inventory.commitNative(stale));
        verify(equipment,never()).setItemInMainHand(any());
        inventory.commitNative(inventory.prepare(new ItemStack[1]));
        verify(equipment).setItemInMainHand(null);assertTrue(inventory.transaction().valid());
    }
    @Test void retiredProposalCannotRunAfterTaskCompletionWithoutAnySuccessor() {
        bind();submit("old","mc.goto");HelperInventory.Prepared stale=inventory.prepare(new ItemStack[1]);
        runner.cancel("stopped");assertThrows(CustodyGuard.Refused.class,()->inventory.commitNative(stale));
        verify(equipment,never()).setItemInMainHand(any());
    }
    @Test void unscopedLegacyProposalCannotUpgradeToAnAdmittedTask() {
        HelperInventory.Prepared stale=inventory.prepare(new ItemStack[1]);submit("new","mc.goto");
        assertThrows(CustodyGuard.Refused.class,()->inventory.commitNative(stale));
        verify(equipment,never()).setItemInMainHand(any());assertNull(inventory.custodyReceipt());
    }
}
