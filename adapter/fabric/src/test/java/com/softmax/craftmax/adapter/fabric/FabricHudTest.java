package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.mojang.brigadier.CommandDispatcher;
import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.adapter.fabric.mixin.*;
import com.softmax.craftmax.adapter.wire.Endpoint;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.network.protocol.game.ClientboundSetActionBarTextPacket;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.network.ServerGamePacketListenerImpl;
import net.minecraft.server.permissions.PermissionSet;
import net.minecraft.world.entity.Display;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Real native metadata types and owner-tracking veto; controlled server ports, not client proof. */
class FabricHudTest {
    @Test void silentModeClearsExplicitAndAutomaticStatusUntilClearOrText() {
        var hud = body.hud;
        work("silent-build");
        hud.set(FabricHud.parse("h_pip --mood working Build a house"));
        assertEquals("Build a house", hud.status());
        hud.tick(1);
        assertNotNull(hud.bubble);
        hud.set(FabricHud.parse("h_pip --mood idle off"));
        assertEquals("", hud.status());
        hud.tick(2);
        assertNull(hud.bubble);
        hud.set(FabricHud.parse("h_pip --mood idle clear"));
        assertEquals("Working", hud.status());
        hud.set(FabricHud.parse("h_pip off"));
        hud.set(FabricHud.parse("h_pip Hello"));
        assertEquals("Hello", hud.status());
    }

    @Test void lifecycleClearResetsSilentModeAndReconnectCanReapplyIt() {
        work("reconnect-build");
        body.hud.set(FabricHud.parse("h_pip off"));
        runtime.connection=null;
        body.hud.tick(1);
        assertFalse(body.hud.silent);
        runtime.connection=session;
        assertEquals("Working",body.hud.status());
        body.hud.set(FabricHud.parse("h_pip off"));
        body.hud.tick(2);
        assertNull(body.hud.bubble);
        assertEquals("",body.hud.status());
        body.hud.set(FabricHud.parse("h_pip clear"));
        body.hud.tick(3);
        assertNotNull(body.hud.bubble);
    }

    @TempDir Path dir;
    NativePortTest f;
    FabricBody body;
    FabricRuntime runtime;
    Endpoint original;
    Display.TextDisplay display;
    ServerPlayer owner;
    final Object session=new Object();
    @BeforeAll static void bootstrap() {NativePortTest.bootstrap();}
    @BeforeEach void setup() throws Exception {
        f=new NativePortTest();f.dir=dir;f.setup();body=f.body;runtime=f.runtime;owner=body.owner();
        owner.connection=mock(ServerGamePacketListenerImpl.class);
        var hudField=FabricBody.class.getDeclaredField("hud");hudField.setAccessible(true);hudField.set(body,new FabricHud(body));
        original=runtime.endpoint;var field=FabricRuntime.class.getDeclaredField("endpoint");field.setAccessible(true);
        Endpoint endpoint=mock(Endpoint.class);field.set(runtime,endpoint);when(endpoint.connected(session)).thenReturn(true);
        runtime.connection=session;runtime.bodies.put(body.helper.id(),body);runtime.state.helpers.put(body.helper.id(),body.helper);
        display=mock(Display.TextDisplay.class,withSettings().extraInterfaces(DisplayAccess.class,TextDisplayAccess.class));
        when(f.level.addFreshEntity(display)).thenReturn(true);body.hud.factory=()->display;
        when(owner.getUUID()).thenReturn(body.helper.owner());
    }
    @AfterEach void cleanup() throws Exception {original.shutdown();}
    /** Submit an accepted follow task, then label it as the active build work the HUD should summarize. */
    void work(String id) {
        body.submit(new Action(id,"mc.follow",body.helper.id(),10,Map.of("distance",2)),r->{});
        body.hud.action(new Action(id,"mc.dig",body.helper.id(),10,Map.of()));
    }
    void hud(String mood,String text) {body.hud.set(new FabricHud.Request(body.helper.id(),mood,text));}
    @Test void parserPreservesFullTextAndAcceptsExplicitOrInferredMoods() {
        var r=FabricHud.parse("h_example --mood thinking Measuring the entire wall before building");
        assertEquals("thinking",r.mood());assertEquals("Measuring the entire wall before building",r.text());
        assertEquals("",FabricHud.parse("h_example Listening…").mood());
        assertEquals("listening",FabricHud.inferMood("Listening…"));
        assertEquals("thinking",FabricHud.inferMood("Planning the wall"));
        assertEquals("snag",FabricHud.inferMood("Paused"));
        assertEquals("working",FabricHud.inferMood("Working"));
        assertEquals("",FabricHud.parse("h_example clear").text());
        for(String mood:FabricHud.MOODS)assertEquals(mood,FabricHud.parse("h_example --mood "+mood+" hello").mood());
        for(String bad:List.of("h_example","h_example --mood","h_example --mood wrong text","h_example --mood thinking"))assertThrows(IllegalArgumentException.class,()->FabricHud.parse(bad));
    }
    @Test void bubblesAreBoundedUnicodeSafeAndIdleIsAbsent() {
        for(String input:List.of("🧱".repeat(40),"A long status with many words and multiple sections","abc\n\tdef", "x".repeat(100))) {
            String text=FabricHud.bubbleText(input);assertTrue(text.codePointCount(0,text.length())<=28,text);
            assertTrue(text.lines().count()<=2);assertFalse(text.contains("\t"));
            for(int p:text.codePoints().toArray())assertFalse(p>=0xD800 && p<=0xDFFF);
        }
        assertEquals("",FabricHud.bubbleText(FabricHud.IDLE));
    }
    @Test void privateBubbleIsTruncatedAndEyeOffsetIs125() {
        String text="Thinking through the complete placement plan before starting the next layer";hud("thinking",text);
        doReturn(true).when(body).blocked(any()); // Keep this test about rendering, not movement.
        body.hud.tick(1);
        verify(owner.connection,never()).send(isA(ClientboundSetActionBarTextPacket.class));
        verify(owner,never()).sendOverlayMessage(any());
        verify(owner,never()).sendSystemMessage(any(),anyBoolean());
        verify((TextDisplayAccess)display).craftmax$text(argThat(c->c.getString().equals(FabricHud.bubbleText(text))));
        verify(display).snapTo(0,66.25,0);
        var order=inOrder(display,f.level);
        order.verify(display).addTag("craftmax.bubble");
        order.verify(display).setNoGravity(true);order.verify(display).setPermanentlyInvulnerable(true);
        order.verify((DisplayAccess)display).craftmax$billboard(Display.BillboardConstraints.CENTER);
        order.verify((TextDisplayAccess)display).craftmax$background(0xA00F172A);
        order.verify((TextDisplayAccess)display).craftmax$lineWidth(180);
        order.verify((TextDisplayAccess)display).craftmax$text(any());order.verify(display).snapTo(0,66.25,0);
        order.verify(f.level).addFreshEntity(display);
    }
    @Test void nativeBubblePrivacyIsOwnerOnlyFromConstructionAndNeverSaved() {
        var bubble=new FabricOwnerBubble(f.level,body.helper.owner());
        ServerPlayer stranger=mock(ServerPlayer.class);when(stranger.getUUID()).thenReturn(UUID.randomUUID());when(stranger.level()).thenReturn(f.level);
        assertFalse(bubble.broadcastToPlayer(stranger));assertTrue(bubble.broadcastToPlayer(owner));assertFalse(bubble.shouldBeSaved());
        when(owner.level()).thenReturn(mock(net.minecraft.server.level.ServerLevel.class));assertFalse(bubble.broadcastToPlayer(owner));
    }
    @Test void externalWinsOverActionAndQueryDoesNotReplaceAcceptedTaskText() {
        var action=new Action("follow","mc.follow",body.helper.id(),10,Map.of("distance",2));
        body.submit(action,r->{});assertEquals("follow",body.runner.activeId());body.hud.action(action);
        assertEquals("",body.hud.status());
        var queried=new ArrayList<Result>();runtime.handle(new Action("query","mc.query",body.helper.id(),10,Map.of("what","inventory")),queried::add);
        assertEquals("done",queried.getFirst().status());assertEquals("",body.hud.status());
        hud("revising","Revising the route");assertEquals("Revising the route",body.hud.status());
        hud("idle","");assertEquals("",body.hud.status());
        body.runner.cancel("stopped");assertEquals(FabricHud.IDLE,body.hud.status());
    }
    @Test void describeHidesMovementAndShowsWorkingForActiveWork() {
        for(String op:List.of("mc.goto","mc.follow"))
            for(Map<String,Object> args:List.of(Map.<String,Object>of(),Map.<String,Object>of("player","p_owner"),Map.<String,Object>of("x",1,"y",80,"z",2)))
                assertEquals("",FabricHud.describe(new Action("a",op,body.helper.id(),10,args)),op);
        for(String op:List.of("mc.dig","mc.place","mc.fill_area","mc.clear_area","mc.blueprint","mc.collect","mc.take","mc.store","mc.pickup","mc.view_container"))
            assertEquals("Working",FabricHud.describe(new Action("a",op,body.helper.id(),10,Map.of("block","minecraft:stone","shape","tower"))),op);
    }
    @Test void movementShowsNoBubbleAndDropsStaleWorkGraceBubble() {
        work("dig");body.hud.tick(1);assertSame(display,body.hud.bubble);
        assertEquals("Working",body.hud.status());
        body.runner.cancel("finished");
        var go=new Action("go","mc.goto",body.helper.id(),10,Map.of("x",1,"y",80,"z",2));
        body.submit(go,r->{});body.hud.action(go);assertEquals("go",body.runner.activeId());
        assertEquals("",body.hud.status());body.hud.tick(2);
        assertNull(body.hud.bubble);assertTrue(runtime.retiredBubbles.contains(display));
        body.hud.tick(3);assertNull(body.hud.bubble);
    }
    @Test void explicitHighLevelStatesStillRenderWhileMoving() {
        var go=new Action("go","mc.goto",body.helper.id(),10,Map.of());
        body.submit(go,r->{});body.hud.action(go);
        for(String state:List.of("Thinking","Planning","Revising","Paused","Working")) {
            hud(FabricHud.inferMood(state),state);assertEquals(state,body.hud.status());
            body.hud.tick(1);assertSame(display,body.hud.bubble);
            verify((TextDisplayAccess)display,atLeastOnce()).craftmax$text(argThat(c->c.getString().equals(state)));
            hud("idle","");
        }
    }
    @Test void backToBackActionsReuseBubbleAcrossShortIdleGapThenExpire() {
        work("first");body.hud.tick(1);
        assertSame(display,body.hud.bubble);
        body.runner.cancel("finished");
        body.hud.tick(2);body.hud.tick(10);
        assertSame(display,body.hud.bubble);assertFalse(runtime.retiredBubbles.contains(display));
        work("second");body.hud.tick(11);
        assertSame(display,body.hud.bubble);verify(f.level,times(1)).addFreshEntity(display);
        body.runner.cancel("finished");body.hud.tick(30);
        assertSame(display,body.hud.bubble);
        body.hud.tick(31);assertNull(body.hud.bubble);
        assertTrue(runtime.retiredBubbles.contains(display));verify(display,never()).discard();
    }
    @Test void explicitClearAndRemovedDisplaysDoNotResurrectGraceBubble() {
        work("first");body.hud.tick(1);
        body.runner.cancel("finished");body.hud.tick(2);
        hud("idle","");body.hud.tick(3);assertNull(body.hud.bubble);
        work("first");body.hud.tick(4);
        body.runner.cancel("finished");when(display.isRemoved()).thenReturn(true);
        body.hud.tick(5);assertNull(body.hud.bubble);
        verify(f.level,times(2)).addFreshEntity(display);
    }
    @Test void stopDuringActionBubbleGraceRetiresImmediately() {
        work("first");body.hud.tick(1);
        body.runner.cancel("finished");body.hud.tick(2);assertSame(display,body.hud.bubble);
        body.cancel("stopped");assertNull(body.hud.bubble);body.hud.tick(3);
        assertNull(body.hud.bubble);verify(f.level,times(1)).addFreshEntity(display);
    }
    @Test void idleHasNoBubbleOrActionBarRefresh() {
        body.hud.tick(1);body.hud.tick(2);body.hud.tick(20);
        verifyNoInteractions(owner.connection);verify(f.level,never()).addFreshEntity(any());
        hud("idle","Ready");body.hud.tick(21);verify(f.level,never()).addFreshEntity(any());
        verifyNoInteractions(owner.connection);
    }
    @Test void stopAndDisconnectRetireBubbleWithoutMutationInsideNativeTraversal() {
        hud("working","Building");body.hud.tick(1);assertSame(display,body.hud.bubble);
        body.cancel("disconnected");assertNull(body.hud.bubble);assertEquals("",body.hud.external);
        assertTrue(runtime.retiredBubbles.contains(display));verify(display,never()).discard();
        hud("working","New status");body.hud.tick(2);
        body.submit(new Action("stop","mc.stop",body.helper.id(),10,Map.of()),r->{});
        assertNull(body.hud.bubble);assertEquals("",body.hud.external);
    }
    @Test void ownerOfflineAndBodyUnloadClearExternalProjection() {
        hud("listening","Listening…");body.hud.tick(1);doReturn(null).when(body).owner();body.hud.tick(2);
        assertNull(body.hud.bubble);assertEquals("",body.hud.external);
        doReturn(owner).when(body).owner();hud("working","Placing");body.hud.tick(3);runtime.unloaded(f.entity);
        assertNull(body.hud.bubble);assertFalse(runtime.bodies.containsKey(body.helper.id()));
    }
    @Test void listeningLooksAtNearbyOwnerEyesAndNeverMovesWhileActive() {
        body.hud.language.tick("listening",1,false);verify(f.entity).setYRot(-90f);verify(f.entity).setXRot(-0f);
        clearInvocations(f.entity);body.hud.language.tick("thinking",2,true);
        verify(f.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());verify(f.entity,never()).setYRot(anyFloat());
        when(owner.getEyePosition()).thenReturn(new net.minecraft.world.phys.Vec3(30,65,0));body.hud.language.tick("listening",3,false);
        verify(f.entity,never()).setYRot(anyFloat());
    }
    @Test void thinkingBounceUsesFixedAnchorIsSolidSafeAndRestoresOnIdle() {
        AtomicReference<Vec3> position=new AtomicReference<>(new Vec3(0,64,0));
        doAnswer(i->position.get()).when(body).position();
        doAnswer(i->{position.set(new Vec3(i.getArgument(0),i.getArgument(1),i.getArgument(2)));return null;}).when(f.entity).snapTo(anyDouble(),anyDouble(),anyDouble());
        doReturn(false).when(body).blocked(any());
        for(int i=0;i<100;i++) {body.hud.language.tick("thinking",i,false);assertEquals(0,position.get().x());assertEquals(0,position.get().z());assertTrue(position.get().y()>=64 && position.get().y()<=64.2);}
        body.hud.language.tick("idle",100,false);assertEquals(new Vec3(0,64,0),position.get());
        doReturn(true).when(body).blocked(any());clearInvocations(f.entity);body.hud.language.tick("thinking",101,false);
        verify(f.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());
    }
    @Test void callbackCancellationCannotMoveOrResurrectBubble() {
        hud("thinking","Thinking…");
        doAnswer(i->{body.cancel("killed");return false;}).when(body).blocked(any());
        body.hud.tick(1);verify(f.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());
        verify(f.level,never()).addFreshEntity(any());assertNull(body.hud.bubble);
    }
    @Test void killAndOrphanCleanupRetireEphemeralDisplaysAtTickBoundary() throws Exception {
        hud("working","Building");body.hud.tick(1);runtime.kill(body.helper.id(),true);
        assertNull(body.hud.bubble);assertEquals("",body.hud.external);verify(display,never()).discard();
        var orphan=mock(Display.TextDisplay.class);when(orphan.entityTags()).thenReturn(Set.of("craftmax.bubble"));
        runtime.adopt(orphan);verify(orphan,never()).discard();
        runtime.bodies.clear();runtime.state.helpers.clear();runtime.tick();
        verify(display).discard();verify(orphan).discard();assertTrue(runtime.retiredBubbles.isEmpty());
    }
    @Test void walkingThinkingPoseDoesNotLiftItsFeet() {
        doReturn(true).when(body).walks();doReturn(false).when(body).blocked(any());doReturn(new Vec3(0,64,0)).when(body).position();
        for(int t=0;t<40;t++)body.hud.language.tick("thinking",t,false);
        verify(f.entity,times(40)).snapTo(0,64,0);
    }
    @Test void commandSendsOwnerSubtitleWithoutLineOfSightOrInWorldVisibility() throws Exception {
        CommandSourceStack source=mock(CommandSourceStack.class);when(source.getServer()).thenReturn(runtime.server);
        PermissionSet permissions=mock(PermissionSet.class);when(source.permissions()).thenReturn(permissions);
        when(permissions.hasPermission(any())).thenReturn(true);
        CommandDispatcher<CommandSourceStack> dispatcher=new CommandDispatcher<>();FabricCommands.register(dispatcher,()->runtime);
        String text="🎙️ [->Pip] Destroy this tree";
        String command="helper hud "+body.helper.id()+" --mood listening "+text;
        // Occlusion is not adapter visibility: exercise both absent LOS and the
        // policy projection gate separately. Neither may suppress owner subtitles.
        when(owner.hasLineOfSight(f.entity)).thenReturn(false);
        assertTrue(runtime.current(body));
        assertEquals(1,dispatcher.execute(command,source));
        verify(owner.connection).send(argThat(packet->packet instanceof ClientboundSetActionBarTextPacket p && p.text().getString().equals(text)));
        clearInvocations(owner.connection);body.hud.clear();body.presence.clear();
        runtime.healthy=false;assertFalse(runtime.visible(body));
        assertEquals(1,dispatcher.execute(command,source));
        verify(owner.connection).send(argThat(packet->packet instanceof ClientboundSetActionBarTextPacket p && p.text().getString().equals(text)));
        assertEquals("",body.hud.external);assertEquals("",body.presence.text);
        body.hud.tick(1);body.presence.tick();verify(f.level,never()).addFreshEntity(any());
        assertEquals(1,dispatcher.execute("helper hud "+body.helper.id()+" clear",source));
        verify(owner.connection).send(argThat(packet->packet instanceof ClientboundSetActionBarTextPacket p && p.text().getString().isEmpty()));
    }
    @Test void commandRejectsMissingOfflineAndStaleBodiesWithSpecificReasons() throws Exception {
        CommandSourceStack source=mock(CommandSourceStack.class);when(source.getServer()).thenReturn(runtime.server);
        PermissionSet permissions=mock(PermissionSet.class);when(source.permissions()).thenReturn(permissions);when(permissions.hasPermission(any())).thenReturn(true);
        CommandDispatcher<CommandSourceStack> dispatcher=new CommandDispatcher<>();FabricCommands.register(dispatcher,()->runtime);
        assertEquals(0,dispatcher.execute("helper hud h_missing text",source));
        verify(source).sendFailure(argThat(c->c.getString().equals("helper: HUD body not found")));
        doReturn(null).when(body).owner();
        assertEquals(0,dispatcher.execute("helper hud "+body.helper.id()+" text",source));
        verify(source).sendFailure(argThat(c->c.getString().equals("helper: HUD owner offline")));
        doReturn(owner).when(body).owner();when(f.entity.isRemoved()).thenReturn(true);
        assertEquals(0,dispatcher.execute("helper hud "+body.helper.id()+" text",source));
        verify(source).sendFailure(argThat(c->c.getString().equals("helper: HUD body is not current")));
        verifyNoInteractions(owner.connection);
    }
    @Test void commandIsStaffOnlyExactBodyIdAndSupportsExplicitMoodAndClear() throws Exception {
        CommandSourceStack source=mock(CommandSourceStack.class);when(source.getServer()).thenReturn(runtime.server);
        PermissionSet permissions=mock(PermissionSet.class);when(source.permissions()).thenReturn(permissions);
        CommandDispatcher<CommandSourceStack> dispatcher=new CommandDispatcher<>();FabricCommands.register(dispatcher,()->runtime);
        String command="helper hud "+body.helper.id()+" --mood listening Listening to your instructions";
        assertEquals(0,dispatcher.execute(command,source));assertEquals("",body.hud.external);
        verify(source).sendFailure(argThat(c->c.getString().equals("helper: operator only")));
        verify(owner.connection,never()).send(isA(ClientboundSetActionBarTextPacket.class));
        when(permissions.hasPermission(any())).thenReturn(true);
        assertEquals(1,dispatcher.execute(command,source));assertEquals("listening",body.hud.externalMood);assertEquals("Listening to your instructions",body.hud.external);
        assertEquals(0,dispatcher.execute("helper hud Pip text",source));
        assertEquals(0,dispatcher.execute("helper hud "+body.helper.id()+" --mood unknown text",source));
        assertEquals(1,dispatcher.execute("helper hud "+body.helper.id()+" clear",source));assertEquals("",body.hud.external);
    }
}
