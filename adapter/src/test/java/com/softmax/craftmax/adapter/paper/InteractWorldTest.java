package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.Result;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import org.bukkit.Material;
import org.bukkit.block.Block;
import org.bukkit.block.data.*;
import org.bukkit.block.data.type.*;
import org.bukkit.entity.Player;
import org.bukkit.event.Event;
import org.bukkit.event.player.PlayerInteractEvent;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class InteractWorldTest {
    Block block=mock(Block.class);
    Player player=mock(Player.class);
    BlockData current;
    String refusal;
    boolean active=true, creative=true;
    Runnable reset;
    long delay;
    int reads;
    Consumer<PlayerInteractEvent> callback=e->{};
    InteractWorld port=new InteractWorld(a->refusal,a->{reads++;return block;},()->player,()->creative,
        e->callback.accept(e),this::pulse,()->mock(org.bukkit.inventory.ItemStack.class),(b,d)->b.setBlockData(d,true));
    void pulse(Block b,BlockData before,BlockData powered,long ticks) {
        delay=ticks;
        b.setBlockData(powered,true);
        reset=()->{if(b.getBlockData().equals(powered))b.setBlockData(before,true);};
    }
    Action action(String kind) { return new Action("i","mc.interact","h_1",10,Map.of("x",0,"y",64,"z",0,"action",kind)); }
    <T extends BlockData> T data(Class<T> type,Material material,String text) {
        T d=mock(type);when(d.getMaterial()).thenReturn(material);when(d.getAsString()).thenReturn(text);return d;
    }
    void install(BlockData d) {
        var world=mock(org.bukkit.World.class);when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);when(block.getWorld()).thenReturn(world);
        current=d;when(block.getBlockData()).thenAnswer(i->current);when(block.getType()).thenAnswer(i->current.getMaterial());
        doAnswer(i->{current=i.getArgument(0);return null;}).when(block).setBlockData(any(BlockData.class),eq(true));
    }
    @Test void toggleLeverReturnsNativeReadbackNotProposedState() {
        Switch off=data(Switch.class,Material.LEVER,"minecraft:lever[powered=false]");
        Switch on=data(Switch.class,Material.LEVER,"minecraft:lever[powered=true]");
        when(off.clone()).thenReturn(on);when(on.isPowered()).thenReturn(false,true);install(off);
        Result r=port.commit(action("toggle"),()->active);
        assertEquals("interacted",r.code());assertEquals("toggle",r.evidence().get("action"));
        assertEquals(1,r.evidence().get("changed"));
        assertEquals("minecraft:lever[powered=true]",((Map<?,?>)r.evidence().get("after")).get("state"));
        verify(on).setPowered(true);verify(block).setBlockData(on,true);
    }
    @Test void physicsReplacementCannotBecomeSuccessfulAfterEvidence() {
        Switch off=data(Switch.class,Material.LEVER,"off"),on=data(Switch.class,Material.LEVER,"on");
        when(off.clone()).thenReturn(on);install(off);
        doAnswer(i->{current=data(BlockData.class,Material.STONE,"stone");return null;}).when(block).setBlockData(on,true);
        Result r=port.commit(action("toggle"),()->active);
        assertEquals("failed",r.status());assertEquals("interrupted",r.code());
        assertEquals(1,r.evidence().get("attempted"));assertFalse(r.evidence().containsKey("after"));
    }
    @Test void physicsRevertingRequestedPropertyCannotClaimSuccess() {
        Switch off=data(Switch.class,Material.LEVER,"off"),on=data(Switch.class,Material.LEVER,"on");
        when(off.clone()).thenReturn(on);when(on.isPowered()).thenReturn(false,true);install(off);
        doAnswer(i->{current=off;return null;}).when(block).setBlockData(on,true);
        Result r=port.commit(action("toggle"),()->active);
        assertEquals("interrupted",r.code());assertEquals(1,r.evidence().get("attempted"));
    }
    @Test void claimsAndVisibilityGatePrecedeTargetRead() {
        for(String gate:List.of("not_in_claim","out_of_reach","no_owner_online")) {
            refusal=gate;assertEquals(gate,port.commit(action("toggle"),()->active).code());
        }
        assertEquals(0,reads);verifyNoInteractions(block);
    }
    @Test void callbackStopDeadlineProtectionAndChangedTargetNeverMutate() {
        Switch off=data(Switch.class,Material.LEVER,"off");install(off);
        callback=e->active=false;assertNull(port.commit(action("toggle"),()->active));
        active=true;callback=e->e.setUseInteractedBlock(Event.Result.DENY);
        assertEquals("protected",port.commit(action("toggle"),()->active).code());
        callback=e->refusal="not_in_claim";
        assertEquals("not_in_claim",port.commit(action("toggle"),()->active).code());
        refusal=null;callback=e->current=data(Switch.class,Material.LEVER,"replacement");
        assertEquals("target_changed",port.commit(action("toggle"),()->active).code());
        verify(block,never()).setBlockData(any(),anyBoolean());
    }
    @Test void unsupportedAndSurvivalIgnitionNeverWrite() {
        install(data(BlockData.class,Material.TNT,"minecraft:tnt"));
        assertEquals("unsupported",port.commit(action("ignite"),()->active).code());
        install(data(org.bukkit.block.data.type.Observer.class,Material.OBSERVER,"observer"));creative=false;
        assertEquals("unsupported",port.commit(action("ignite"),()->active).code());
        verify(block,never()).setBlockData(any(),anyBoolean());
    }
    @Test void creativeIgnitionPulsesObserverForTwoTicksAndKeepsRequestedAction() {
        var off=data(org.bukkit.block.data.type.Observer.class,Material.OBSERVER,"observer[powered=false]");
        var on=data(org.bukkit.block.data.type.Observer.class,Material.OBSERVER,"observer[powered=true]");
        when(off.clone()).thenReturn(on);when(on.clone()).thenReturn(on);when(on.isPowered()).thenReturn(true);install(off);

        Action a=action("ignite");
        Result r=port.commit(a,()->active);assertEquals("interacted",r.code());
        assertEquals("ignite",r.evidence().get("action"));assertSame(on,current);
        assertEquals(2,delay);assertEquals(true,((Map<?,?>)r.evidence().get("after")).get("powered"));
        active=false;reset.run();assertSame(off,current);
        verify(block).setBlockData(on,true);verify(block).setBlockData(off,true);
    }
    @Test void admittedReleaseSurvivesStopButDoesNotOverwriteReplacement() {
        var off=data(Switch.class,Material.STONE_BUTTON,"button[powered=false]");
        var on=data(Switch.class,Material.STONE_BUTTON,"button[powered=true]");
        when(off.clone()).thenReturn(on);when(on.clone()).thenReturn(on);when(on.isPowered()).thenReturn(true);install(off);
        Action a=action("pulse");assertEquals("interacted",port.commit(a,()->active).code());
        assertEquals(20,delay);active=false;refusal="not_in_claim";
        current=data(Switch.class,Material.STONE_BUTTON,"changed");
        reset.run();verify(block,never()).setBlockData(off,true);
    }
    @Test void repeaterAndComparatorPulseAreRefusedBeforeProtectionAndWrites() {
        for(Class<? extends Powerable> type:List.of(Repeater.class,org.bukkit.block.data.type.Comparator.class)) {
            Material material=type==Repeater.class?Material.REPEATER:Material.COMPARATOR;
            install(data(type,material,"off"));
            callback=e->fail("unsupported pulse reached protection");
            Result r=port.commit(action("pulse"),()->active);
            assertEquals("rejected",r.status());assertEquals("unsupported",r.code());
            assertTrue(r.evidence().isEmpty());
            verify(block,never()).setBlockData(any(),anyBoolean());
        }
    }
    @Test void doorPhysicsMaySynchronizePartnerBeforeExplicitWrite() {
        Door bottom=data(Door.class,Material.OAK_DOOR,"door[half=lower,open=false]");
        Door opened=data(Door.class,Material.OAK_DOOR,"door[half=lower,open=true]");
        Door top=data(Door.class,Material.OAK_DOOR,"door[half=upper,open=false]");
        Door topOpen=data(Door.class,Material.OAK_DOOR,"door[half=upper,open=true]");
        when(bottom.getHalf()).thenReturn(Bisected.Half.BOTTOM);when(top.getHalf()).thenReturn(Bisected.Half.TOP);
        when(bottom.clone()).thenReturn(opened);when(opened.isOpen()).thenReturn(true);when(top.clone()).thenReturn(topOpen);when(topOpen.isOpen()).thenReturn(true);
        Block partner=mock(Block.class);var partnerState=new AtomicReference<BlockData>(top);
        when(partner.getBlockData()).thenAnswer(i->partnerState.get());when(partner.getY()).thenReturn(65);
        install(bottom);
        doAnswer(i->{current=i.getArgument(0);partnerState.set(topOpen);return null;}).when(block).setBlockData(opened,true);
        port=new InteractWorld(a->refusal,a->((Number)a.args().get("y")).intValue()==64?block:partner,
            ()->player,()->creative,e->callback.accept(e),this::pulse,()->mock(org.bukkit.inventory.ItemStack.class),(b,d)->b.setBlockData(d,true));
        assertEquals("interacted",port.commit(action("toggle"),()->active).code());
        verify(partner,never()).setBlockData(any(),anyBoolean());
    }
    @Test void partnerClaimCheckedBeforeReadingDoorPartner() {
        Door bottom=data(Door.class,Material.OAK_DOOR,"door");when(bottom.getHalf()).thenReturn(Bisected.Half.BOTTOM);install(bottom);
        port=new InteractWorld(a->((Number)a.args().get("y")).intValue()==65?"not_in_claim":null,
            a->{reads++;return block;},()->player,()->creative,e->{},this::pulse,()->mock(org.bukkit.inventory.ItemStack.class),(b,d)->b.setBlockData(d,true));
        assertEquals("not_in_claim",port.commit(action("toggle"),()->active).code());assertEquals(1,reads);
        verify(block,never()).setBlockData(any(),anyBoolean());
    }
    @Test void physicsStopDoesNotReadBackAndRetainsAttemptEvidence() {
        Switch off=data(Switch.class,Material.LEVER,"off"),on=data(Switch.class,Material.LEVER,"on");
        when(off.clone()).thenReturn(on);install(off);
        doAnswer(i->{current=on;active=false;clearInvocations(block);return null;}).when(block).setBlockData(on,true);
        Action a=action("toggle");assertNull(port.commit(a,()->active));
        verify(block,never()).getBlockData();assertEquals(1,port.evidence(a).get("attempted"));
        assertFalse(port.evidence(a).containsKey("after"));assertFalse(port.evidence(a).containsKey("changed"));
    }
    @Test void physicsClaimRevocationReturnsFailureWithAttemptNotFalseRejection() {
        Switch off=data(Switch.class,Material.LEVER,"off"),on=data(Switch.class,Material.LEVER,"on");
        when(off.clone()).thenReturn(on);install(off);
        doAnswer(i->{current=on;refusal="not_in_claim";return null;}).when(block).setBlockData(on,true);
        Result r=port.commit(action("toggle"),()->active);
        assertEquals("failed",r.status());assertEquals("interrupted",r.code());assertTrue(r.note().contains("not_in_claim"));assertEquals(1,r.evidence().get("attempted"));
    }
    @Test void partnerRevocationAfterProtectionPrecedesPartnerRead() {
        Door bottom=data(Door.class,Material.OAK_DOOR,"bottom"),top=data(Door.class,Material.OAK_DOOR,"top");
        when(bottom.getHalf()).thenReturn(Bisected.Half.BOTTOM);when(top.getHalf()).thenReturn(Bisected.Half.TOP);install(bottom);
        Block partner=mock(Block.class);when(partner.getBlockData()).thenReturn(top);
        port=new InteractWorld(a->((Number)a.args().get("y")).intValue()==65?refusal:null,
            a->((Number)a.args().get("y")).intValue()==64?block:partner,()->player,()->creative,
            e->{refusal="not_in_claim";clearInvocations(partner);},this::pulse,()->null,(b,d)->b.setBlockData(d,true));
        assertEquals("not_in_claim",port.commit(action("toggle"),()->active).code());
        verify(partner,never()).getBlockData();verify(block,never()).setBlockData(any(),anyBoolean());
    }
    @Test void partnerProtectionDenialPrecedesBothWrites() {
        Door bottom=data(Door.class,Material.OAK_DOOR,"bottom"),top=data(Door.class,Material.OAK_DOOR,"top");
        when(bottom.getHalf()).thenReturn(Bisected.Half.BOTTOM);when(top.getHalf()).thenReturn(Bisected.Half.TOP);install(bottom);
        Block partner=mock(Block.class);when(partner.getBlockData()).thenReturn(top);
        port=new InteractWorld(a->null,a->((Number)a.args().get("y")).intValue()==64?block:partner,
            ()->player,()->creative,e->{if(e.getClickedBlock()==partner)e.setUseInteractedBlock(Event.Result.DENY);},this::pulse,()->null,(b,d)->b.setBlockData(d,true));
        assertEquals("protected",port.commit(action("toggle"),()->active).code());
        verify(block,never()).setBlockData(any(),anyBoolean());verify(partner,never()).setBlockData(any(),anyBoolean());
    }
    @Test void survivalCannotHandOpenIronDoorOrTrapdoor() {
        creative=false;
        for(Material material:List.of(Material.IRON_DOOR,Material.IRON_TRAPDOOR)) {
            BlockData data=material==Material.IRON_DOOR?data(Door.class,material,"closed"):data(TrapDoor.class,material,"closed");
            install(data);
            assertEquals("unsupported",port.commit(action("toggle"),()->active).code());
            verify(block,never()).setBlockData(any(),anyBoolean());
        }
    }
    @Test void nativeAuthorityGuardRechecksAfterCallbacksAndBothDoorHalves() {
        Door bottom=data(Door.class,Material.OAK_DOOR,"bottom"),top=data(Door.class,Material.OAK_DOOR,"top");
        when(bottom.getHalf()).thenReturn(Bisected.Half.BOTTOM);when(top.getHalf()).thenReturn(Bisected.Half.TOP);install(bottom);
        Block partner=mock(Block.class);when(partner.getBlockData()).thenReturn(top);
        var nativeWorld=block.getWorld(); when(partner.getWorld()).thenReturn(nativeWorld);
        java.util.function.Function<Action,Block> targets=a->((Number)a.args().get("y")).intValue()==64?block:partner;
        Set<Block> denied=new HashSet<>();
        var guard=InteractionAuthority.guard(a->null,targets,()->player,(p,b)->!denied.contains(b));
        port=new InteractWorld(guard,targets,()->player,()->creative,e->callback.accept(e),this::pulse,()->null,(b,d)->b.setBlockData(d,true));
        denied.add(block);assertEquals("protected",port.commit(action("toggle"),()->active).code());
        denied.clear();denied.add(partner);assertEquals("protected",port.commit(action("toggle"),()->active).code());
        denied.clear();callback=e->denied.add(partner);
        assertEquals("protected",port.commit(action("toggle"),()->active).code());
        denied.clear();callback=e->denied.add(block);
        assertEquals("protected",port.commit(action("toggle"),()->active).code());
        verify(block,never()).setBlockData(any(),anyBoolean());verify(partner,never()).setBlockData(any(),anyBoolean());
    }
    @Test void doorTrapdoorGateAndNoteStatesAndComparatorRepeaterSettings() {
        for(Class<? extends BlockData> type:List.of(Door.class,TrapDoor.class,Gate.class,NoteBlock.class))
            assertTrue(InteractWorld.supported(mock(type)));
        var c=mock(org.bukkit.block.data.type.Comparator.class);var c2=mock(org.bukkit.block.data.type.Comparator.class);
        when(c.clone()).thenReturn(c2);when(c2.getMode()).thenReturn(org.bukkit.block.data.type.Comparator.Mode.COMPARE);
        InteractWorld.toggle(c);verify(c2).setMode(org.bukkit.block.data.type.Comparator.Mode.SUBTRACT);
        var r=mock(Repeater.class);var r2=mock(Repeater.class);when(r.clone()).thenReturn(r2);
        when(r2.getDelay()).thenReturn(4);when(r2.getMaximumDelay()).thenReturn(4);when(r2.getMinimumDelay()).thenReturn(1);
        InteractWorld.toggle(r);verify(r2).setDelay(1);
        var gate=mock(Gate.class);var opened=mock(Gate.class);when(gate.clone()).thenReturn(opened);
        InteractWorld.toggle(gate);verify(opened).setOpen(true);
    }
}
