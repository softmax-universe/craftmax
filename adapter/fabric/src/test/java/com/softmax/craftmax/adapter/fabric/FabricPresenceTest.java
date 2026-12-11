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

    @Test void idleThinkingRevisingStayAnchoredWithoutVerticalDrift() {
        presence.status("Thinking...",HelperMood.THINKING); ticks(40);
        assertEquals(64,position.get().y(),1e-9); assertEquals(new Vec3(0,64,0),presence.anchor);
        presence.status("Revising...",HelperMood.REVISING); ticks(28);
        assertEquals(64,position.get().y(),1e-9);
        presence.status("Waiting",HelperMood.IDLE); ticks(10);
        assertEquals(new Vec3(0,64,0),position.get());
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

    @Test void fullActionbarIsOwnerOnlyWhileBubbleReceivesUnabridgedSource() {
        String full="Thinking about a very long instruction with unicode 🐝 and more words";
        presence.status(full,HelperMood.THINKING);ticks(1);
        verify(owner.connection).send(argThat(packet -> packet instanceof ClientboundSetActionBarTextPacket bar && bar.text().getString().endsWith(full)));
        verify(presence.bubble).show(owner,full,HelperMood.THINKING);
        verify(runtime.server.getPlayerList(),never()).broadcastAll(any());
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
            presence.status("Thinking", HelperMood.THINKING);
            assertEquals(1, dispatcher.execute("helper hud h_native " + token, source));
            assertEquals("", presence.text);
        }
        for(String bad:List.of("h_native","h_native --mood","h_native --mood thinking","h_native --mood bogus status","h_missing status"))
            assertEquals(0,dispatcher.execute("helper hud "+bad,source),bad);
        assertEquals("",presence.text);
    }
}
