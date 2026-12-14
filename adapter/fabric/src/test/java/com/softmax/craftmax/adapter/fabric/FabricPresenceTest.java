package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.mojang.brigadier.CommandDispatcher;
import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.adapter.wire.Endpoint;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.network.protocol.game.*;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.network.ServerGamePacketListenerImpl;
import net.minecraft.server.permissions.PermissionSet;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.Vec3;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedConstruction;

/** Native server ports with deterministic tick/position clocks; not physical conformance. */
class FabricPresenceTest {
    @TempDir Path dir;
    NativePortTest fixture;
    FabricRuntime runtime;
    FabricBody body;
    FabricPresence presence;
    ServerPlayer owner;
    AtomicReference<Vec3> position;
    MockedConstruction<FabricBubble> bubbles;

    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception {
        fixture = new NativePortTest(); fixture.dir = dir; fixture.setup(); runtime = fixture.runtime;
        var endpoint = mock(Endpoint.class); when(endpoint.connected(any())).thenReturn(true);
        var field = FabricRuntime.class.getDeclaredField("endpoint"); field.setAccessible(true); field.set(runtime, endpoint);
        runtime.connection = new Object();
        owner = fixture.body.owner(); when(owner.getUUID()).thenReturn(fixture.body.helper.owner());
        owner.connection = mock(ServerGamePacketListenerImpl.class);
        position = new AtomicReference<>(new Vec3(0,64,0));
        when(fixture.entity.position()).thenAnswer(i -> position.get());
        when(fixture.entity.getX()).thenAnswer(i -> position.get().x());
        when(fixture.entity.getY()).thenAnswer(i -> position.get().y());
        when(fixture.entity.getZ()).thenAnswer(i -> position.get().z());
        when(fixture.entity.getEyePosition()).thenAnswer(i -> position.get().add(0,.6,0));
        when(fixture.entity.getBoundingBox()).thenAnswer(i -> new AABB(-.25,0,-.25,.25,.6,.25).move(position.get()));
        when(fixture.level.noCollision(eq(fixture.entity),any(AABB.class))).thenReturn(true);
        doAnswer(i -> {position.set(new Vec3(i.getArgument(0),i.getArgument(1),i.getArgument(2)));return null;})
            .when(fixture.entity).snapTo(anyDouble(),anyDouble(),anyDouble());
        bubbles = mockConstruction(FabricBubble.class);
        body = new FabricBody(runtime,fixture.body.helper,fixture.entity); presence = body.presence;
        runtime.bodies.put(body.helper.id(),body); runtime.state.helpers.put(body.helper.id(),body.helper);
        clearInvocations(fixture.entity);
    }
    @AfterEach void cleanup() throws Exception { bubbles.close(); fixture.cleanup(); }
    void ticks(int n) {for(int i=0;i<n;i++) presence.tick();}

    @Test void subtitleCommandsSendExactPacketsWhileBothHelpersTick() throws Exception {
        CommandSourceStack source=mock(CommandSourceStack.class);when(source.getServer()).thenReturn(runtime.server);
        PermissionSet permissions=mock(PermissionSet.class);when(source.permissions()).thenReturn(permissions);
        when(permissions.hasPermission(any())).thenReturn(true);
        CommandDispatcher<CommandSourceStack> dispatcher=new CommandDispatcher<>();FabricCommands.register(dispatcher,()->runtime);
        var follow=new Action("follow","mc.follow",body.helper.id(),10,Map.of("distance",2));
        body.submit(follow,r->{});body.hud.action(follow);
        assertEquals("follow",body.runner.activeId());
        body.hud.factory=()->null;

        var helper=body.helper;
        var otherRecord=new FabricState.Helper("h_other",helper.owner(),"Dot",UUID.randomUUID(),
            helper.dimension(),"golem",0,0);
        var other=new FabricBody(runtime,otherRecord,fixture.entity);
        runtime.bodies.put(otherRecord.id(),other);runtime.state.helpers.put(otherRecord.id(),otherRecord);
        body.hud.tick(20);other.hud.tick(20);
        verify(owner.connection,never()).send(isA(ClientboundSetActionBarTextPacket.class));

        var ordered=inOrder(owner.connection);
        for (String text : List.of("🎙️ ▌", "🎙️ build a ▌", "🎙️ build a tower", "")) {
            assertEquals(1,dispatcher.execute("helper hud h_native "+(text.isEmpty()?"clear":"--mood listening "+text),source));
            other.presence.status("Thinking",HelperMood.THINKING);
            for (int tick=1;tick<=40;tick++) {
                if (tick==20) other.presence.clear();
                presence.tick();body.hud.tick(tick);
                other.presence.tick();other.hud.tick(tick);
            }
            ordered.verify(owner.connection).send(argThat(p -> p instanceof ClientboundSetActionBarTextPacket bar
                && bar.text().getString().equals(text)));
        }
        verify(owner.connection,times(4)).send(isA(ClientboundSetActionBarTextPacket.class));
        verify(presence.bubble,atLeastOnce()).show(owner,"🎙️ build a ▌",HelperMood.LISTENING);
        assertEquals("Following you",body.hud.status());
        assertEquals("follow",body.runner.activeId());
    }

    @Test void nativeHazardsSuspendActsAndSuppressCosmeticsEvenWithoutStatus() {
        when(fixture.level.getBlockState(any())).thenReturn(net.minecraft.world.level.block.Blocks.AIR.defaultBlockState());
        when(fixture.level.getFluidState(any())).thenReturn(net.minecraft.world.level.material.Fluids.EMPTY.defaultFluidState());
        var results=new ArrayList<Result>();
        body.submit(new Action("travel","mc.goto",body.helper.id(),60,Map.of("x",5,"y",64,"z",0)),results::add);
        when(fixture.entity.isInLava()).thenReturn(true);
        presence.tick(); assertTrue(body.runner.suspended()); assertEquals("lava",body.reflex());
        long stale=body.runner.movementOwner();
        when(fixture.entity.isInLava()).thenReturn(false); when(fixture.entity.isOnFire()).thenReturn(true);
        presence.tick();assertEquals("fire",body.reflex());assertTrue(results.isEmpty());
        when(fixture.entity.isOnFire()).thenReturn(false); when(fixture.entity.isUnderWater()).thenReturn(true);
        when(fixture.entity.getAirSupply()).thenReturn(100);
        presence.tick();assertEquals("drowning",body.reflex());
        when(fixture.entity.isUnderWater()).thenReturn(false); when(fixture.entity.isInWater()).thenReturn(true);
        presence.tick();assertEquals("treadWater",body.reflex());
        when(fixture.entity.isInWater()).thenReturn(false);
        presence.tick();assertFalse(body.runner.suspended()); assertFalse(body.runner.ownsMovement(stale));
        assertEquals("travel",body.runner.activeId()); assertTrue(results.isEmpty());
    }
    @Test void nativeFinalHopRejectsMovementOwnerRevokedInsideClaimCallback() {
        var port=spy(body);runtime.bodies.put(body.helper.id(),port);
        long token=port.runner.movementOwner();
        doAnswer(i->{port.runner.cancel("stopped");return true;}).when(port).canRoam(any());
        clearInvocations(fixture.entity);
        port.move(new com.softmax.craftmax.adapter.core.Vec3(1,64,0),()->port.runner.ownsMovement(token));
        verify(fixture.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());
        verify(fixture.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble(),anyFloat(),anyFloat());
    }
    void recoveryLiquidFence(int hazardPhase) {
        var target=new net.minecraft.core.BlockPos(1,65,0);
        var neighbor=target.east();
        when(fixture.level.getBlockState(any())).thenReturn(net.minecraft.world.level.block.Blocks.AIR.defaultBlockState());
        when(fixture.level.getBlockState(target)).thenReturn(net.minecraft.world.level.block.Blocks.STONE.defaultBlockState());
        when(fixture.level.getFluidState(any())).thenReturn(net.minecraft.world.level.material.Fluids.EMPTY.defaultFluidState());
        when(fixture.level.getBlockEntity(target)).thenReturn(null);
        var host=fixture.body;
        var recovery=new FabricReflexes(host);
        recovery.start("dig",new com.softmax.craftmax.adapter.core.Vec3(5,64,0),0,()->true);
        recovery.tick(0,()->true); // creates delayed work, without changing the block
        verify(host).breakMillis(argThat(a->a.id().equals("reflex_recovery")));
        verify(fixture.level,never()).setBlock(eq(target),any(),anyInt());
        if(hazardPhase==2) {
            // A callback-capable check changes neighboring terrain after admission.
            doAnswer(i->{
                var result=i.callRealMethod();
                when(fixture.level.getFluidState(neighbor)).thenReturn(net.minecraft.world.level.material.Fluids.LAVA.defaultFluidState());
                return result;
            }).when(host).check(any(Action.class),anyString());
        } else if(hazardPhase==1) {
            when(fixture.level.getFluidState(neighbor)).thenReturn(net.minecraft.world.level.material.Fluids.LAVA.defaultFluidState());
        }
        recovery.tick(20000,()->true);
        verify(fixture.level,times(hazardPhase==0?1:0)).setBlock(eq(target),any(),anyInt());
        if(hazardPhase!=0) assertTrue(host.cargo.snapshot()[0].isEmpty());
    }
    @Test void recoveryCommitsWhenTerrainRemainsSafe() { recoveryLiquidFence(0); }
    @Test void recoveryRejectsLiquidArrivingDuringMining() { recoveryLiquidFence(1); }
    @Test void recoveryRejectsLiquidChangedByValidationCallback() { recoveryLiquidFence(2); }
    @Test void openSkyAndPitAreNativeObservedNotAssumedFromHeight() {
        when(fixture.level.canSeeSky(any())).thenReturn(false);
        assertFalse(body.reflexes.atOpenSky());
        when(fixture.level.canSeeSky(any())).thenReturn(true);
        assertTrue(body.reflexes.atOpenSky());
        when(fixture.level.noCollision(eq(fixture.entity),any(AABB.class))).thenReturn(false);
        assertTrue(body.reflexes.inPit());
    }
    @Test void thinkingFramesSparklesAndGazeAreTickAnimatedAndOwnerPrivate() {
        presence.status("💭 Thinking…",HelperMood.THINKING); ticks(9);
        verify(owner.connection,never()).send(isA(ClientboundLevelParticlesPacket.class));
        verify(presence.bubble,atLeastOnce()).show(owner,"💭 Thinking.",HelperMood.THINKING);
        ticks(1);
        verify(presence.bubble).show(owner,"💭 Thinking..",HelperMood.THINKING);
        verify(owner.connection).send(argThat(p -> p instanceof ClientboundLevelParticlesPacket particles
            && particles.particle() == net.minecraft.core.particles.ParticleTypes.ENCHANT && particles.count() == 2));
        verify(fixture.entity,atLeastOnce()).setYHeadRot(floatThat(v -> v > 0 && v <= 12));
        verify(fixture.entity,atLeastOnce()).setXRot(floatThat(v -> v > 0 && v <= 5));
        ticks(10); verify(presence.bubble).show(owner,"💭 Thinking...",HelperMood.THINKING);
        ticks(10); verify(presence.bubble,times(10)).show(owner,"💭 Thinking.",HelperMood.THINKING);
        verify(runtime.server.getPlayerList(),never()).broadcastAll(any());
        presence.clear(); clearInvocations(owner.connection); ticks(30);
        verify(owner.connection,never()).send(isA(ClientboundLevelParticlesPacket.class));
        assertEquals("Revising..",FabricBubble.frame("Revising...",HelperMood.REVISING,10));
        assertEquals("Working",FabricBubble.frame("Working",HelperMood.WORKING,20));
    }

    @Test void hudClearAndListeningCannotClobberExplicitMood() throws Exception {
        var source=mock(CommandSourceStack.class);when(source.getServer()).thenReturn(runtime.server);
        var permissions=mock(PermissionSet.class);when(source.permissions()).thenReturn(permissions);
        when(permissions.hasPermission(any())).thenReturn(true);
        var dispatcher=new CommandDispatcher<CommandSourceStack>();FabricCommands.register(dispatcher,()->runtime);
        for (String mood : List.of("thinking","working","revising")) {
            dispatcher.execute("helper mood h_native --mood "+mood+" Busy",source);
            dispatcher.execute("helper hud h_native --mood listening Subtitle",source);
            dispatcher.execute("helper hud h_native clear",source);
            assertEquals(HelperMood.parse(mood),presence.requested);assertEquals("Busy",presence.text);
            verify(owner.connection,atLeastOnce()).send(argThat(p -> p instanceof ClientboundSetActionBarTextPacket bar && bar.text().getString().isEmpty()));
            dispatcher.execute("helper mood h_native --mood idle clear",source);
            assertEquals("",presence.text);
        }
    }

    @Test void stopClearsBothPresenceAndUpstreamHudProjection() {
        presence.status("Thinking",HelperMood.THINKING);
        body.hud.set(new FabricHud.Request(body.helper.id(),"thinking","Thinking"));
        body.submit(new Action("stop","mc.stop",body.helper.id(),10,Map.of()),r->{});
        assertEquals("",presence.text);assertEquals("",body.hud.external);
        assertEquals(FabricHud.IDLE,body.hud.status());
        verify(presence.bubble,atLeastOnce()).close();
    }

    @Test void idleThinkingRevisingStayAnchoredWithoutVerticalDrift() {
        presence.status("Thinking...",HelperMood.THINKING); ticks(40);
        assertEquals(64,position.get().y(),1e-9); assertEquals(new Vec3(0,64,0),presence.anchor);
        presence.status("Revising...",HelperMood.REVISING); ticks(28);
        assertEquals(64,position.get().y(),1e-9);
        presence.status("Waiting",HelperMood.IDLE); ticks(10);
        assertEquals(new Vec3(0,64,0),position.get());
    }

    @Test void midBounceClearRestoresAnchorWithoutAccumulatingHeight() {
        for (int cycle = 0; cycle < 3; cycle++) {
            presence.status("Thinking", HelperMood.THINKING); ticks(10);
            assertTrue(position.get().y() > 64);
            presence.clear(); ticks(1);
            assertEquals(new Vec3(0,64,0), position.get());
        }
    }

    @Test void vetoedClearSettlementRetriesWithoutRebasingTheCosmeticOffset() {
        presence.status("Thinking", HelperMood.THINKING); ticks(10);
        Vec3 displaced = position.get(); presence.clear();
        when(fixture.level.noCollision(eq(fixture.entity), any(AABB.class))).thenReturn(false);
        ticks(1); assertEquals(displaced, position.get());
        assertEquals(new Vec3(0,64,0), presence.anchor);
        when(fixture.level.noCollision(eq(fixture.entity), any(AABB.class))).thenReturn(true);
        ticks(1); assertEquals(new Vec3(0,64,0), position.get());
        ticks(1); assertEquals(new Vec3(0,64,0), presence.anchor);
    }

    @Test void activeCompletionIsConsumedRatherThanReplayedAfterCancellation() {
        body.runner.submit(new Action("follow","mc.follow",body.helper.id(),60,
            Map.of("player",body.ownerId())), r -> {});
        presence.status("Done!", HelperMood.DONE); ticks(1);
        body.runner.cancel("stopped"); ticks(1);
        verify(owner.connection, never()).send(isA(ClientboundLevelParticlesPacket.class));
    }

    @Test void clearingDuringActiveWorkNeverRestoresAnOldAnchor() {
        presence.status("Thinking", HelperMood.THINKING); ticks(10);
        presence.clear();
        body.runner.submit(new Action("follow","mc.follow",body.helper.id(),60,
            Map.of("player",body.ownerId())), r -> {});
        position.set(new Vec3(5,64,0)); clearInvocations(fixture.entity); ticks(1);
        verify(fixture.entity, never()).snapTo(anyDouble(),anyDouble(),anyDouble());
        assertEquals(position.get(), presence.anchor);
    }

    @Test void listeningLooksAtNearbyOwnerButNotBeyondEightBlocks() {
        presence.status("Listening",HelperMood.LISTENING); ticks(1);
        verify(fixture.entity).setYHeadRot(-90f);
        assertTrue(position.get().y()>64 && position.get().y()<64.051);
        when(owner.position()).thenReturn(new Vec3(9,64,0)); clearInvocations(fixture.entity); ticks(1);
        verify(fixture.entity).setYHeadRot(0f);
    }

    @Test void sweptWholeBodyCeilingCollisionVetoesBounceAndReturn() {
        presence.status("Thinking",HelperMood.THINKING);
        when(fixture.level.noCollision(eq(fixture.entity),any(AABB.class))).thenAnswer(i -> {
            AABB swept=i.getArgument(1);assertEquals(.5,swept.maxX-swept.minX,1e-9);
            assertEquals(64,swept.minY,1e-9);assertTrue(swept.maxY>64.6);return false;
        });
        ticks(5);assertEquals(new Vec3(0,64,0),position.get());
        verify(fixture.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());
    }

    @Test void activeWorkAndWalkerNeverGetDecorativeMoveRotationOrCelebration() {
        presence.status("Done!",HelperMood.DONE);
        body.runner.submit(new Action("follow","mc.follow",body.helper.id(),60,Map.of("player",body.ownerId())),r -> {});
        assertNotNull(body.runner.activeId()); position.set(new Vec3(5,64,0)); ticks(1);
        assertEquals(new Vec3(5,64,0),presence.anchor);
        verify(fixture.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());
        verify(fixture.entity,never()).setYRot(anyFloat());
        verify(owner.connection,never()).send(isA(ClientboundLevelParticlesPacket.class));
        body.runner.cancel("stopped"); presence.clear();
        var h=body.helper;
        var walker=new FabricBody(runtime,new FabricState.Helper(h.id(),h.owner(),h.name(),h.entity(),h.dimension(),"golem",0,0),fixture.entity);
        runtime.bodies.put(h.id(),walker); runtime.state.helpers.put(h.id(),walker.helper);
        clearInvocations(fixture.entity,owner.connection);
        walker.presence.status("Thinking",HelperMood.THINKING);walker.presence.tick();
        verify(fixture.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());
        verify(fixture.entity,never()).setYRot(anyFloat());
    }

    @Test void doneDoubleHopExpiresAtThirtyTicksAndDoesNotRepeatForHeartbeat() {
        presence.status("Done!",HelperMood.DONE);ticks(7);double first=position.get().y();
        ticks(8);assertEquals(64,position.get().y(),1e-9);
        ticks(7);assertEquals(first,position.get().y(),1e-9);
        ticks(8);assertEquals(HelperMood.IDLE,presence.displayed);assertEquals(64,position.get().y(),1e-9);
        verify(presence.bubble).close();
        clearInvocations(presence.bubble);
        presence.status("Done!",HelperMood.DONE);ticks(40);
        verify(presence.bubble,never()).show(any(),anyString(),any());
        verify(presence.bubble,times(40)).close();
        verify(owner.connection,times(2)).send(isA(ClientboundLevelParticlesPacket.class));
        verify(owner.connection,never()).send(isA(ClientboundSoundPacket.class));
    }

    @Test void lastActiveTickRefreshesAnchorEvenWhenTaskFinishesBeforePresenceTick() {
        presence.status("Thinking",HelperMood.THINKING);ticks(3);
        body.runner.submit(new Action("goto","mc.goto",body.helper.id(),60,
            Map.of("x",5,"y",64,"z",0,"radius",1)),r -> {});
        assertNotNull(body.runner.activeId());
        position.set(new Vec3(5,64,0));body.tickTasks();
        assertNull(body.runner.activeId());assertEquals(new Vec3(5,64,0),presence.anchor);
        ticks(1);assertEquals(5,position.get().x(),1e-9);
    }

    @Test void cancellationInsideClaimPolicyCannotAuthorizeDecorationOrCompletionEffects() {
        var port=spy(body);runtime.bodies.put(body.helper.id(),port);
        var local=new FabricPresence(port);local.status("Done!",HelperMood.DONE);
        doAnswer(i->{port.cancel("stopped");return true;}).when(port).canRoam(any());
        local.tick();
        verify(fixture.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());
        verify(fixture.entity,never()).setYRot(anyFloat());
        verify(owner.connection,never()).send(isA(ClientboundLevelParticlesPacket.class));
    }

    @Test void snagHeadShakeStopsAfterSixteenTicks() {
        presence.status("Snag",HelperMood.SNAG);ticks(1);
        verify(fixture.entity).setYHeadRot(floatThat(f -> Math.abs(f)>1));
        verify(fixture.entity).setYBodyRot(0f);
        ticks(15);clearInvocations(fixture.entity);ticks(2);
        verify(fixture.entity,times(2)).setYHeadRot(0f);
    }

    @Test void clearRemoveDisconnectDimensionAndShutdownRemoveEphemeralPresentation() {
        presence.status("Thinking",HelperMood.THINKING);ticks(1);presence.clear();
        assertEquals("",presence.text);verify(presence.bubble,atLeastOnce()).close();
        presence.status("Thinking",HelperMood.THINKING);body.removeRig();assertEquals("",presence.text);
        presence.status("Thinking",HelperMood.THINKING);runtime.ownerLeft(owner);assertEquals("",presence.text);
        presence.status("Thinking",HelperMood.THINKING);when(owner.level()).thenReturn(mock(net.minecraft.server.level.ServerLevel.class));
        ticks(1);assertEquals("",presence.text);when(owner.level()).thenReturn(fixture.level);
        presence.status("Thinking",HelperMood.THINKING);runtime.closed(runtime.connection);assertEquals("",presence.text);
        presence.status("Thinking",HelperMood.THINKING);runtime.stop();assertEquals("",presence.text);
    }

    @Test void presenceOnlySendsPrivateBubble() {
        String full="Thinking about a very long instruction with unicode 🐝 and more words";
        presence.status(full,HelperMood.THINKING);ticks(1);
        presence.clear();ticks(20);
        verify(owner.connection,never()).send(isA(ClientboundSetActionBarTextPacket.class));
        verify(presence.bubble).show(owner,full+".",HelperMood.THINKING);
        verify(runtime.server.getPlayerList(),never()).broadcastAll(any());
    }

    @Test void subtitleClearDoesNotClobberExplicitMoodAndMicrophoneInfersListening() throws Exception {
        var source=mock(CommandSourceStack.class);when(source.getServer()).thenReturn(runtime.server);
        var permissions=mock(PermissionSet.class);when(source.permissions()).thenReturn(permissions);
        when(permissions.hasPermission(any())).thenReturn(true);
        var dispatcher=new CommandDispatcher<CommandSourceStack>();FabricCommands.register(dispatcher,()->runtime);
        assertEquals(1,dispatcher.execute("helper hud h_native 🎙️ listening",source));
        assertEquals(HelperMood.LISTENING,presence.requested);
        assertEquals("listening",FabricHud.inferMood("🎙️ listening"));
        for(String mood:List.of("thinking","working","revising")) {
            assertEquals(1,dispatcher.execute("helper mood h_native --mood "+mood+" Active mood",source));
            assertEquals(1,dispatcher.execute("helper hud h_native clear",source));
            assertEquals(HelperMood.parse(mood),presence.requested);assertEquals("Active mood",presence.text);
            assertEquals("",body.hud.external);
            assertEquals(1,dispatcher.execute("helper mood h_native --mood idle clear",source));
            assertEquals("",presence.text);
        }
    }

    @Test void operatorCommandGrammarLegacyInferenceClearAndPermissions() throws Exception {
        var source=mock(CommandSourceStack.class);when(source.getServer()).thenReturn(runtime.server);
        var permissions=mock(PermissionSet.class);when(source.permissions()).thenReturn(permissions);
        var dispatcher=new CommandDispatcher<CommandSourceStack>();FabricCommands.register(dispatcher,()->runtime);
        assertEquals(0,dispatcher.execute("helper hud h_native --mood thinking secret",source));assertEquals("",presence.text);
        when(permissions.hasPermission(any())).thenReturn(true);
        assertEquals(1,dispatcher.execute("helper hud h_native --mood revising Full status text",source));
        assertEquals(HelperMood.REVISING,presence.requested);assertEquals("Full status text",presence.text);
        assertEquals(1,dispatcher.execute("helper hud h_native Listening to owner",source));assertEquals(HelperMood.LISTENING,presence.requested);
        assertEquals(1,dispatcher.execute("helper hud h_native clear",source));assertEquals("",presence.text);
        for (String token : List.of("CLEAR", "Clear", "clear")) {
            presence.status("Thinking", HelperMood.THINKING, true);
            assertEquals(1, dispatcher.execute("helper hud h_native " + token, source));
            assertEquals("", presence.text);
        }
        for(String bad:List.of("h_native","h_native --mood","h_native --mood thinking","h_native --mood bogus status","h_missing status"))
            assertEquals(0,dispatcher.execute("helper hud "+bad,source),bad);
        assertEquals("",presence.text);
    }
}
