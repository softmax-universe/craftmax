package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.custody.SessionFixture;
import org.bukkit.entity.Mob;
import org.bukkit.inventory.*;
import org.bukkit.persistence.PersistentDataContainer;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Real adapter setter/receipt consumer, with a TEST ledger (not native admission). */
class HelperInventoryCustodyTest {
    private final Mob body=mock(Mob.class);
    private final EntityEquipment equipment=mock(EntityEquipment.class);
    private final PersistentDataContainer pdc=mock(PersistentDataContainer.class);
    private HelperInventory inventory;
    @BeforeEach void setup() {
        when(body.getEquipment()).thenReturn(equipment);
        when(body.getPersistentDataContainer()).thenReturn(pdc);
        inventory=new HelperInventory(null,body);
    }
    private SessionFixture bind() {
        SessionFixture fixture=new SessionFixture(body);
        doAnswer(call->{fixture.store(); return null;}).when(equipment).setItemInMainHand(any());
        return fixture;
    }
    private HelperInventory.Prepared prepare() { return inventory.prepare(new ItemStack[1]); }
    private void noSetter() { verify(equipment,never()).setItemInMainHand(any()); }

    @Test void missingMonitorReceiptNeverAuthorizesResumeButLegacySettersStillWork() {
        assertNull(inventory.custodyReceipt()); assertFalse(inventory.resumeCustody(null));
        assertFalse(inventory.resumeCustody(new Object()));
        inventory.commitNative(prepare()); verify(equipment).setItemInMainHand(null);
    }
    @Test void unsupportedAdmissionCannotRefreshOrReplaceOriginalConsumerGuard() {
        SessionFixture fixture=bind();Object original=inventory.custodyReceipt();
        assertFalse(inventory.beginInstruction());assertSame(original,inventory.custodyReceipt());
        assertTrue(inventory.resumeCustody(original));
        fixture.foreignIdenticalStore();assertFalse(inventory.beginInstruction());
        assertSame(original,inventory.custodyReceipt());assertFalse(inventory.resumeCustody(original));
        assertThrows(IllegalStateException.class,()->inventory.commitNative(prepare()));noSetter();
        fixture.session.close();
    }
    @Test void realCommitConsumesOriginalReceiptAndRejectsPreparedReplay() {
        SessionFixture fixture=bind(); Object original=inventory.custodyReceipt();
        assertTrue(inventory.resumeCustody(original)); assertFalse(inventory.resumeCustody(null));
        HelperInventory.Prepared prepared=prepare(); inventory.commitNative(prepared);
        Object next=inventory.custodyReceipt(); assertNotEquals(original,next);
        assertFalse(inventory.resumeCustody(original)); assertTrue(inventory.resumeCustody(next));
        assertThrows(IllegalStateException.class,()->inventory.commitNative(prepared));
        verify(equipment,times(1)).setItemInMainHand(null); fixture.session.close();
    }
    @Test void independentlyPreparedOldProposalCannotRefreshAfterAHelperCommit() {
        bind(); HelperInventory.Prepared first=prepare(), stale=prepare();
        inventory.commitNative(first);
        assertThrows(IllegalStateException.class,()->inventory.commitNative(stale));
        verify(equipment,times(1)).setItemInMainHand(null);
    }
    @Test void identicalForeignReplacementBeforeSetterRefusesEvenThoughSnapshotsMatch() {
        SessionFixture fixture=bind(); HelperInventory.Prepared prepared=prepare(); Object old=inventory.custodyReceipt();
        fixture.foreignIdenticalStore();
        assertFalse(inventory.resumeCustody(old));
        assertThrows(IllegalStateException.class,()->inventory.commitNative(prepared)); noSetter();
        // Taking another identical snapshot cannot refresh the lost observation.
        assertThrows(IllegalStateException.class,()->inventory.commitNative(prepare())); noSetter();
        assertSame(old,inventory.custodyReceipt());
    }
    @Test void externalHelperCompletionCannotBeBlessedByFetchingLiveState() throws Exception {
        SessionFixture fixture=bind(); Object old=inventory.custodyReceipt();
        fixture.interveningHelperCommit();
        assertFalse(inventory.resumeCustody(old));
        assertThrows(IllegalStateException.class,()->inventory.commitNative(prepare())); noSetter();
        assertSame(old,inventory.custodyReceipt());
    }
    @Test void custodyInstalledDuringPreparationCannotFallBackToLegacyMutation() {
        HelperInventory.Prepared unleased=prepare(); bind();
        assertThrows(IllegalStateException.class,()->inventory.commitNative(unleased)); noSetter();
    }
    @Test void releaseNeverFallsBackToLegacyMutationOrReplacesOriginalSession() {
        SessionFixture fixture=bind(); HelperInventory.Prepared prepared=prepare(); Object old=inventory.custodyReceipt();
        fixture.session.close(); assertFalse(inventory.resumeCustody(old));
        assertThrows(IllegalStateException.class,()->inventory.commitNative(prepared)); noSetter();
        assertThrows(IllegalStateException.class,()->new SessionFixture(body));
        assertThrows(IllegalStateException.class,()->inventory.commitNative(prepare())); noSetter();
    }
    @Test void nativeFailureCannotReplayTheConsumedProposal() {
        bind(); HelperInventory.Prepared prepared=prepare();
        doThrow(new IllegalArgumentException("native setter failed")).when(equipment).setItemInMainHand(any());
        assertThrows(IllegalArgumentException.class,()->inventory.commitNative(prepared));
        assertThrows(IllegalStateException.class,()->inventory.commitNative(prepared));
        assertFalse(inventory.resumeCustody(inventory.custodyReceipt()));
    }
    @Test void explicitNewInstructionGrantsOnlyFreshOperationsAndReceipts() {
        SessionFixture first=bind(); Object old=inventory.custodyReceipt();
        CustodyTransaction oldTransaction=inventory.transaction();
        HelperInventory.Prepared oldPrepared=prepare();
        SessionFixture next=first.nextInstruction(); Object fresh=inventory.custodyReceipt();
        assertNotEquals(old,fresh); assertFalse(inventory.resumeCustody(old));
        assertTrue(inventory.resumeCustody(fresh)); assertFalse(oldTransaction.valid());
        assertThrows(IllegalStateException.class,()->oldTransaction.commit(()->fail("old world mutation ran")));
        assertThrows(IllegalStateException.class,()->inventory.commitNative(oldPrepared)); noSetter();
        inventory.commitNative(prepare()); verify(equipment,times(1)).setItemInMainHand(null);
        assertFalse(inventory.resumeCustody(fresh)); assertTrue(inventory.resumeCustody(inventory.custodyReceipt()));
        assertFalse(first.session.resume(old instanceof com.softmax.craftmax.custody.CustodyLedger.Receipt r?r:null));
        next.session.close();
    }
    @Test void newInstructionBetweenPreparationAndGroupedCommitCannotRefreshEitherProposal() {
        SessionFixture first=bind(); HelperInventory.Prepared oldPrepared=prepare();
        CustodyTransaction oldTransaction=inventory.transaction();
        SessionFixture next=first.nextInstruction();
        assertThrows(IllegalStateException.class,()->inventory.commitNative(oldPrepared,inventory.transaction(),()->fail("old proposal ran")));
        HelperInventory.Prepared fresh=prepare();
        assertThrows(IllegalStateException.class,()->inventory.commitNative(fresh,oldTransaction,()->fail("old transaction ran")));
        noSetter();
        // Failed single-use proposals cannot replay, even through fresh transactions.
        assertThrows(IllegalStateException.class,()->inventory.commitNative(fresh)); noSetter();
        inventory.commitNative(prepare()); verify(equipment,times(1)).setItemInMainHand(null); next.session.close();
    }
    @Test void foreignLossCannotBeRepairedWithoutExplicitNewInstruction() {
        SessionFixture first=bind(); Object old=inventory.custodyReceipt(); first.foreignIdenticalStore();
        assertFalse(inventory.resumeCustody(old));
        assertThrows(IllegalStateException.class,()->inventory.commitNative(prepare())); noSetter();
        SessionFixture next=first.nextInstruction();
        assertFalse(inventory.resumeCustody(old)); assertTrue(inventory.resumeCustody(inventory.custodyReceipt()));
        inventory.commitNative(prepare()); verify(equipment,times(1)).setItemInMainHand(null); next.session.close();
    }
    @Test void proposalCannotBeAppliedToAnotherHelper() {
        bind(); HelperInventory.Prepared prepared=prepare();
        HelperInventory other=new HelperInventory(null,mock(Mob.class));
        assertThrows(IllegalArgumentException.class,()->other.commitNative(prepared)); noSetter();
    }
    @Test void productionBridgeOnlyConsumesBootstrapOwnedSessions() {
        bind(); assertNull(SessionFixture.class.getClassLoader());
        assertNull(com.softmax.craftmax.custody.CustodySession.class.getClassLoader());
        assertTrue(inventory.resumeCustody(inventory.custodyReceipt()));
    }
    @Test void noMonitorAndApplicationLoaderLookalikeNeverGrantResume() throws Exception {
        String base=java.nio.file.Path.of(CustodyGuard.class.getProtectionDomain().getCodeSource().getLocation().toURI())
            + java.io.File.pathSeparator
            + java.nio.file.Path.of(CustodyBridgeLoaderProbe.class.getProtectionDomain().getCodeSource().getLocation().toURI());
        for(boolean applicationLookalike:new boolean[]{false,true}) {
            String cp=base+(applicationLookalike?java.io.File.pathSeparator+System.getProperty("custody.testMonitorJar"):"");
            ProcessBuilder builder=new ProcessBuilder(java.nio.file.Path.of(System.getProperty("java.home"),"bin","java").toString(),
                "-cp",cp,CustodyBridgeLoaderProbe.class.getName(),applicationLookalike?"lookalike":"absent");
            for(String key:new String[]{"JAVA_TOOL_OPTIONS","JDK_JAVA_OPTIONS","_JAVA_OPTIONS"}) builder.environment().remove(key);
            builder.redirectErrorStream(true);
            Process child=builder.start();
            try {
                assertTrue(child.waitFor(30,java.util.concurrent.TimeUnit.SECONDS));
                String output=new String(child.getInputStream().readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);
                assertEquals(0,child.exitValue(),output); assertTrue(output.contains("NO_BOOTSTRAP_AUTHORITY"),output);
            } finally { if(child.isAlive()) { child.destroyForcibly(); child.waitFor(); } }
        }
    }
}
