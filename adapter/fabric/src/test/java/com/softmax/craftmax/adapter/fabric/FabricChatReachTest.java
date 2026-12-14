package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import net.minecraft.core.BlockPos;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.AABB;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Real Fabric ports on mocked server inputs; not physical fixture acceptance. */
class FabricChatReachTest {
    @TempDir Path dir;
    FabricSandboxTest f;
    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception {
        f=new FabricSandboxTest(); f.dir=dir; f.setup();
        when(f.player.getUUID()).thenReturn(f.body.helper.owner());
        when(f.player.blockPosition()).thenReturn(new BlockPos(32,64,0));
        when(f.player.position()).thenReturn(new net.minecraft.world.phys.Vec3(32,64,0));
        when(f.player.getEyePosition()).thenReturn(new net.minecraft.world.phys.Vec3(32,65,0));
        when(f.f.entity.distanceToSqr(f.player)).thenReturn(32.0*32);
    }
    @AfterEach void cleanup() throws Exception { f.cleanup(); }

    @ParameterizedTest @ValueSource(booleans={false,true})
    void addressedOwnerChatBeyondTwentyBlocksIsDelivered(boolean creative) throws Exception {
        f.configure(creative,false,true,null);
        f.runtime.heard(f.player,"Pip, come back here");
        verify(f.runtime).emit(eq("mc.heard"),eq(f.body),argThat(data->
            "Pip, come back here".equals(data.get("text")) && f.body.ownerId().equals(data.get("player"))));
    }
    @ParameterizedTest @ValueSource(doubles={63.999,64.0,64.001})
    void addressedChatAndWhisperHaveFiniteSixtyFourBlockReach(double distance) {
        when(f.f.entity.distanceToSqr(f.player)).thenReturn(distance*distance);
        f.runtime.heard(f.player,"Pip, come back here");
        doAnswer(i->{((Runnable)i.getArgument(0)).run();return null;}).when(f.runtime.server).execute(any(Runnable.class));
        assertTrue(f.runtime.whisper(f.player,"Pip","come back here"));
        verify(f.runtime,times(distance<=64?2:0)).emit(eq("mc.heard"),eq(f.body),anyMap());
    }
    @Test void distantChatStillRequiresAddressedCurrentOwnerAndSameWorld() {
        f.runtime.heard(f.player,"ordinary unaddressed conversation");
        f.runtime.heard(f.player,"Pipper, come back here");
        var stranger=mock(net.minecraft.server.level.ServerPlayer.class);
        when(stranger.level()).thenReturn(f.f.level);
        f.runtime.heard(stranger,"Pip, come back here");
        when(f.player.level()).thenReturn(mock(ServerLevel.class));
        f.runtime.heard(f.player,"Pip, come back here");
        verify(f.runtime,never()).emit(eq("mc.heard"),any(),anyMap());
    }
    @ParameterizedTest @ValueSource(strings={"killed","opening","disconnected"})
    void distantChatDoesNotBypassLifecyclePolicy(String policy) {
        switch(policy) {
            case "killed" -> f.runtime.state.kills.set(f.body.helper.id(),true);
            case "opening" -> f.runtime.state.opening=new StagedOpening("none",0,Set.of());
            case "disconnected" -> when(f.runtime.endpoint.connected(f.session)).thenReturn(false);
            default -> fail();
        }
        f.runtime.heard(f.player,"Pip, come back here");
        verify(f.runtime,never()).emit(eq("mc.heard"),any(),anyMap());
    }
    @Test void creativeFillBeyondFiveBlocksApproachesBeforeObservingAndPlacing() {
        BlockPos target=new BlockPos(8,64,0);
        var world=new HashMap<BlockPos,BlockState>();
        when(f.f.level.getBlockState(any(BlockPos.class))).thenAnswer(i->world.getOrDefault(i.getArgument(0),Blocks.AIR.defaultBlockState()));
        when(f.f.level.setBlock(any(),any(),anyInt())).thenAnswer(i->{world.put(i.getArgument(0),i.getArgument(1));return true;});
        when(f.f.level.noCollision(eq(f.f.entity),any(AABB.class))).thenReturn(true);
        var feet=new AtomicReference<>(new net.minecraft.world.phys.Vec3(0,64,0));
        when(f.f.entity.position()).thenAnswer(i->feet.get());
        when(f.f.entity.getX()).thenAnswer(i->feet.get().x);
        when(f.f.entity.getY()).thenAnswer(i->feet.get().y);
        when(f.f.entity.getZ()).thenAnswer(i->feet.get().z);
        when(f.f.entity.getEyePosition()).thenAnswer(i->feet.get().add(0,1,0));
        when(f.f.entity.getBoundingBox()).thenAnswer(i->new AABB(feet.get().x-.25,feet.get().y,feet.get().z-.25,feet.get().x+.25,feet.get().y+.6,feet.get().z+.25));
        doAnswer(i->{feet.set(new net.minecraft.world.phys.Vec3(i.getArgument(0),i.getArgument(1),i.getArgument(2)));return null;})
            .when(f.f.entity).snapTo(anyDouble(),anyDouble(),anyDouble(),anyFloat(),anyFloat());
        var primitive=new Action("probe","mc.place",f.body.helper.id(),10,Map.of("x",8,"y",64,"z",0));
        assertEquals("out_of_reach",f.body.observeCheck(primitive));
        var fill=new Action("fill","mc.fill_area",f.body.helper.id(),10,Map.of(
            "x",8,"y",64,"z",0,"x2",8,"y2",64,"z2",0,"block","minecraft:quartz_block"));
        var work=new AreaWork(f.body,fill);
        assertNull(work.tick(0,()->true));
        verify(f.f.level,never()).getBlockState(target); // No distant block-identity disclosure.
        verify(f.f.level,never()).setBlock(any(),any(),anyInt());
        Result result=null;
        for(int tick=1;tick<=100 && result==null;tick++) result=work.tick(tick*50L,()->true);
        assertNotNull(result); assertEquals("area_filled",result.code(),result.toString());
        assertEquals(1,result.evidence().get("completed")); assertEquals(List.of(),result.evidence().get("skipped"));
        assertEquals(Blocks.QUARTZ_BLOCK.defaultBlockState(),world.get(target));
        verify(f.f.entity,atLeastOnce()).snapTo(anyDouble(),anyDouble(),anyDouble(),anyFloat(),anyFloat());
        assertTrue(f.f.hand.get().isEmpty());
    }
    @ParameterizedTest @ValueSource(booleans={false,true})
    void survivalAndCreativeObservationKeepReachClaimAndNativeProtection(boolean creative) throws Exception {
        f.configure(creative,true,true,null);
        var far=new Action("far","mc.place",f.body.helper.id(),10,Map.of("x",6,"y",64,"z",0));
        assertEquals("out_of_reach",f.body.observeCheck(far));
        assertEquals("out_of_reach",f.body.observeCheckFrom(far,new Vec3(0,64,0)));
        assertNull(f.body.observeCheckFrom(far,new Vec3(4,64,0)));
        when(f.f.level.mayInteract(f.player,new BlockPos(6,64,0))).thenReturn(false);
        assertEquals("not_in_claim",f.body.observeCheckFrom(far,new Vec3(4,64,0)));
        f.runtime.state.claims.clear();
        assertEquals("not_in_claim",f.body.observeCheckFrom(far,new Vec3(4,64,0)));
    }
}
