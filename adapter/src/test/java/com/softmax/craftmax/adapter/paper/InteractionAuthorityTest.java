package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Action;
import java.util.Map;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.entity.Player;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Mock boundary tests, not physical Paper acceptance. */
class InteractionAuthorityTest {
    final Action action=new Action("i","mc.interact","h_1",5,Map.of("x",0,"y",64,"z",0));
    final Block block=mock(Block.class);
    final World world=mock(World.class);
    final Player player=mock(Player.class);
    void loaded() { when(block.getWorld()).thenReturn(world); when(world.isChunkLoaded(0,0)).thenReturn(true); }
    @Test void initialClaimRefusalDoesNotResolveBlockOrNativeAuthority() {
        var guard=InteractionAuthority.guard(a->"not_in_claim",a->{fail("target read");return block;},()->player,(p,b)->{fail("native check");return true;});
        assertEquals("not_in_claim",guard.apply(action)); verifyNoInteractions(block);
    }
    @Test void unloadedChunkCannotReachNativeAuthority() {
        loaded(); when(world.isChunkLoaded(0,0)).thenReturn(false);
        var guard=InteractionAuthority.guard(a->null,a->block,()->player,(p,b)->{fail("unloaded native read");return true;});
        assertEquals("chunk_unloaded",guard.apply(action));
    }
    @Test void nativeCallbackCannotRetainRevokedClaimOwnerOrLoadedChunk() {
        for(String change:new String[]{"claim","owner","chunk"}) {
            loaded(); String[] refusal={null}; Player[] owner={player};
            var guard=InteractionAuthority.guard(a->refusal[0],a->block,()->owner[0],(p,b)->{
                switch(change) {
                    case "claim" -> refusal[0]="not_in_claim";
                    case "owner" -> owner[0]=mock(Player.class);
                    case "chunk" -> when(world.isChunkLoaded(0,0)).thenReturn(false);
                }
                return true;
            });
            assertEquals(switch(change) { case "claim" -> "not_in_claim"; case "owner" -> "authority_revoked"; default -> "chunk_unloaded"; },guard.apply(action));
        }
    }
    @Test void unchangedLiveAuthorityAdmitsButNativeDenialRefuses() {
        loaded();
        assertNull(InteractionAuthority.guard(a->null,a->block,()->player,(p,b)->true).apply(action));
        assertEquals("protected",InteractionAuthority.guard(a->null,a->block,()->player,(p,b)->false).apply(action));
    }
}
