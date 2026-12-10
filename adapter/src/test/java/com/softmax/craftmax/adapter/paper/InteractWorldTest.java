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
    long tick;
    int reads;
    Consumer<PlayerInteractEvent> callback=e->{};
    InteractWorld port=new InteractWorld(a->refusal,a->{reads++;return block;},()->player,()->creative,
        e->callback.accept(e),()->tick);
    Action action(String kind) { return new Action("i","mc.interact","h_1",10,Map.of("x",0,"y",64,"z",0,"action",kind)); }
    <T extends BlockData> T data(Class<T> type,Material material,String text) {
        T d=mock(type);when(d.getMaterial()).thenReturn(material);when(d.getAsString()).thenReturn(text);return d;
    }
    void install(BlockData d) {
        current=d;when(block.getBlockData()).thenAnswer(i->current);when(block.getType()).thenAnswer(i->current.getMaterial());
        doAnswer(i->{current=i.getArgument(0);return null;}).when(block).setBlockData(any(BlockData.class),eq(true));
    }
    @Test void toggleLeverReturnsNativeReadbackNotProposedState() {
        Switch off=data(Switch.class,Material.LEVER,"minecraft:lever[powered=false]");
        Switch on=data(Switch.class,Material.LEVER,"minecraft:lever[powered=true]");
        when(off.clone()).thenReturn(on);when(on.isPowered()).thenReturn(true);install(off);
        Result r=port.commit(action("toggle"),()->active);
        assertEquals("interacted",r.code());assertEquals("toggle",r.evidence().get("action"));
        assertEquals(1,r.evidence().get("changed"));
        assertEquals("minecraft:lever[powered=true]",((Map<?,?>)r.evidence().get("after")).get("state"));
        verify(on).setPowered(true);verify(block).setBlockData(on,true);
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
        assertNull(port.commit(a,()->active));assertSame(on,current);
        tick=1;assertNull(port.commit(a,()->active));
        tick=2;Result r=port.commit(a,()->active);assertEquals("interacted",r.code());
        assertEquals("ignite",r.evidence().get("action"));assertSame(off,current);
        verify(block).setBlockData(on,true);verify(block).setBlockData(off,true);
    }
    @Test void stoppedPulseHasNoDetachedResetAndRefusesReplacement() {
        var off=data(Switch.class,Material.STONE_BUTTON,"button[powered=false]");
        var on=data(Switch.class,Material.STONE_BUTTON,"button[powered=true]");
        when(off.clone()).thenReturn(on);when(on.clone()).thenReturn(on);install(off);
        Action a=action("pulse");assertNull(port.commit(a,()->active));active=false;tick=30;
        assertNull(port.commit(a,()->active));verify(block,never()).setBlockData(off,true);
        active=true;current=data(Switch.class,Material.STONE_BUTTON,"changed");
        assertEquals("target_changed",port.commit(a,()->active).code());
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
