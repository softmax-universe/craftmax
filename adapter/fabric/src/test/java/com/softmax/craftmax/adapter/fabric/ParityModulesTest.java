package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.adapter.fabric.mixin.*;
import com.softmax.craftmax.adapter.wire.Endpoint;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.atomic.*;
import net.minecraft.core.BlockPos;
import net.minecraft.server.level.*;
import net.minecraft.world.*;
import net.minecraft.world.entity.*;
import net.minecraft.world.entity.npc.villager.Villager;
import net.minecraft.world.inventory.*;
import net.minecraft.world.item.*;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.CropBlock;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.phys.AABB;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Native types on controlled ports. No claim of live client conformance. */
class ParityModulesTest {
    @TempDir Path dir;
    NativePortTest f;
    FabricRuntime r;
    FabricBody b;
    ServerPlayer p;
    Endpoint original;
    Object session=new Object();
    @BeforeAll static void bootstrap(){NativePortTest.bootstrap();}
    @BeforeEach void setup() throws Exception {
        f=new NativePortTest();f.dir=dir;f.setup();r=f.runtime;b=f.body;p=b.owner();
        when(p.getUUID()).thenReturn(b.helper.owner());when(p.blockPosition()).thenReturn(new BlockPos(3,64,0));
        original=r.endpoint;Endpoint endpoint=mock(Endpoint.class);
        var field=FabricRuntime.class.getDeclaredField("endpoint");field.setAccessible(true);field.set(r,endpoint);
        when(endpoint.connected(session)).thenReturn(true);when(endpoint.statePerSMax()).thenReturn(4);r.connection=session;r.bodies.put(b.helper.id(),b);b.refreshOwner();
        when(f.entity.getX()).thenReturn(.5);when(f.entity.getY()).thenReturn(64.0);when(f.entity.getZ()).thenReturn(.5);
        when(f.entity.getBbWidth()).thenReturn(.6f);when(f.entity.entityTags()).thenReturn(Set.of());
        doReturn(List.of()).when(b).scan(anyInt(),anyInt());doReturn(List.of()).when(b).entities();
    }
    @AfterEach void cleanup() throws Exception{original.shutdown();}
    Result act(String op,Map<String,Object> args){var results=new ArrayList<Result>();r.handle(new Action("parity",op,b.helper.id(),30,args),results::add);return results.isEmpty()?null:results.getFirst();}
    @Test void optionalActsAreNotAdvertisedOrAdmittedByDefault(){
        for(String op:List.of("mc.collect","mc.clear_area","mc.fill_area","mc.blueprint")){
            assertFalse(r.operations.contains(op));assertEquals("unsupported",act(op,Map.of()).code());
        }
    }
    @Test void configuredAreaActsRunThroughNativeProtectedPrimitives() throws Exception {
        Properties cfg=new Properties();cfg.setProperty("port","0");cfg.setProperty("optional-area-acts","true");
        var enabled=new FabricRuntime(r.server,dir,cfg);
        try {
            assertTrue(enabled.operations.containsAll(List.of("mc.collect","mc.clear_area","mc.fill_area","mc.blueprint")));
            // The same FabricBody/TaskRunner is used, no separate unrestricted bulk writer.
            f.allowed(true);f.hand.set(new ItemStack(Items.DIRT,4));
            var at=new BlockPos(1,64,0);when(f.level.getBlockState(at)).thenReturn(Blocks.AIR.defaultBlockState());
            var work=new AreaWork(b,new Action("area","mc.fill_area",b.helper.id(),30,Map.of("x",1,"y",64,"z",0,"x2",1,"y2",64,"z2",0,"block","minecraft:dirt")));
            assertNull(work.tick(0,()->true));var result=work.tick(1,()->true);
            assertEquals("area_filled",result.code());assertEquals(3,f.hand.get().getCount());
            verify(f.level).setBlock(eq(at),eq(Blocks.DIRT.defaultBlockState()),anyInt());
        }finally{enabled.endpoint.shutdown();}
    }
    @Test void awayStatePersistsAndCannotAuthorizeRestartedOfflineActor() throws Exception {
        r.away(b.helper.owner(),true);assertEquals(true,new FabricState(dir).away.get(b.helper.owner()));
        doReturn(null).when(b).owner();b.refreshOwner();assertNull(b.away.runningRefusal());assertSame(p,b.actor());
        when(r.server.getPlayerList().getPlayer(b.helper.owner())).thenReturn(null);
        var cold=new FabricBody(r,b.helper,f.entity);assertEquals("away_cap",cold.away.runningRefusal());assertNull(cold.actor());
        r.away(b.helper.owner(),false);assertEquals("owner_away",b.away.runningRefusal());
    }
    @Test void awayBudgetDoesNotRefillOnToggleAndFinalActionCanFinish(){
        AtomicLong time=new AtomicLong();var away=new AwayWork(true,true,100,1,time::get);away.left(false);
        assertNull(away.admit());assertNull(away.runningRefusal());assertEquals("away_cap",away.admit());away.setting(false);away.setting(true);assertEquals("away_cap",away.admit());
        time.set(100);assertEquals("away_cap",away.runningRefusal());away.returned();away.left(false);assertNull(away.admit());
    }
    @Test void retentionUsesPrivateNonPersistentTicketsAndDropsAtKill() {
        var chunks=mock(ServerChunkCache.class);when(f.level.getChunkSource()).thenReturn(chunks);
        r.retention.update(List.of(b));verify(chunks).addTicketWithRadius(eq(FabricChunkRetention.TYPE),any(),eq(2));
        assertFalse(FabricChunkRetention.TYPE.persist());assertTrue(FabricChunkRetention.TYPE.doesSimulate());
        r.state.kills.set(b.helper.id(),true);r.retention.update(List.of(b));verify(chunks).removeTicketWithRadius(eq(FabricChunkRetention.TYPE),any(),eq(2));
    }
    @Test void golemKindPersistsAndLegacyHelpersDefaultToAllay() throws Exception {
        var golem=new FabricState.Helper("h_golem",b.helper.owner(),"Quartz",UUID.randomUUID(),"minecraft:overworld","golem");
        r.state.helpers.put(golem.id(),golem);r.state.save();assertEquals("golem",new FabricState(dir).helpers.get(golem.id()).kind());
        assertEquals("allay",FabricState.JSON.readValue("{\"id\":\"h_old\",\"owner\":\""+b.helper.owner()+"\",\"name\":\"Old\",\"entity\":\""+UUID.randomUUID()+"\",\"dimension\":\"minecraft:overworld\"}",FabricState.Helper.class).kind());
        assertThrows(IllegalArgumentException.class,()->new FabricState.Helper("h_bad",b.helper.owner(),"Bad",UUID.randomUUID(),"world","dragon"));
    }
    FabricBody golem(){
        var attr=mock(net.minecraft.world.entity.ai.attributes.AttributeInstance.class);when(f.entity.getAttribute(net.minecraft.world.entity.ai.attributes.Attributes.SCALE)).thenReturn(attr);
        var h=new FabricState.Helper("h_golem",b.helper.owner(),"Quartz",UUID.randomUUID(),"minecraft:overworld","golem");
        FabricBody g=new FabricBody(r,h,f.entity);verify(attr).setBaseValue(.5);return g;
    }
    @Test void quartzRigTracksBodyAndCleansEveryPartWithVisibleFallback(){
        FabricBody g=golem();assertTrue(g.walks());var displays=new ArrayList<Display.BlockDisplay>();
        when(f.level.addFreshEntity(any())).thenReturn(true);
        var rig=new FabricGolemRig(g,()->{var d=mock(Display.BlockDisplay.class,withSettings().extraInterfaces(DisplayAccess.class,BlockDisplayAccess.class));displays.add(d);return d;});
        rig.tick();assertEquals(6,displays.size());verify(f.entity).setInvisible(true);
        for(var d:displays){assertTrue(rig.owns(d));verify((BlockDisplayAccess)d).craftmax$block(Blocks.QUARTZ_BLOCK.defaultBlockState());verify((DisplayAccess)d).craftmax$transform(any());verify(d,atLeastOnce()).snapTo(.5,64,.5);}
        rig.close();for(var d:displays)verify(d).discard();verify(f.entity).setInvisible(false);
    }
    @Test void failedRigLeavesScaledVanillaBodyVisible(){
        FabricBody g=golem();var rig=new FabricGolemRig(g,()->null);rig.tick();assertTrue(rig.parts.isEmpty());verify(f.entity,never()).setInvisible(true);verify(f.entity).setInvisible(false);
    }
    @Test void groundNavigationNeverFliesOrCrossesClaimAndRechecksGeneration(){
        when(f.level.noCollision(any(),any(AABB.class))).thenReturn(true);when(f.level.getBlockState(any())).thenAnswer(i->((BlockPos)i.getArgument(0)).getY()==63?Blocks.STONE.defaultBlockState():Blocks.AIR.defaultBlockState());
        var nav=new FabricGroundNavigation(f.entity,v->v.x()>=0 && v.x()<4 && v.z()>=0 && v.z()<4);
        assertTrue(nav.supported(new GroundRoute.Cell(1,64,0)));assertFalse(nav.supported(new GroundRoute.Cell(1,65,0)));assertFalse(nav.clear(new Vec3(4,64,0)));
        assertFalse(nav.edge(new GroundRoute.Cell(0,64,0),new GroundRoute.Cell(1,66,0)));
        AtomicInteger checks=new AtomicInteger();nav.tick(new Vec3(1.5,64,.5),.1,0,()->checks.incrementAndGet()==1);verify(f.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());
        nav.stop();nav.tick(new Vec3(1.5,64,.5),.1,200,()->true);verify(f.entity).snapTo(1.5,64,.5);
    }
    void flatFloor() {
        when(f.level.noCollision(any(),any(AABB.class))).thenReturn(true);
        when(f.level.getBlockState(any())).thenAnswer(i->((BlockPos)i.getArgument(0)).getY()==63?Blocks.STONE.defaultBlockState():Blocks.AIR.defaultBlockState());
    }
    AtomicReference<Vec3> track(net.minecraft.world.entity.Mob entity) {
        var pos=new AtomicReference<>(new Vec3(.5,64,.5));
        when(entity.getX()).thenAnswer(i->pos.get().x());when(entity.getY()).thenAnswer(i->pos.get().y());when(entity.getZ()).thenAnswer(i->pos.get().z());
        doAnswer(i->{pos.set(new Vec3(i.getArgument(0),i.getArgument(1),i.getArgument(2)));return null;}).when(entity).snapTo(anyDouble(),anyDouble(),anyDouble());
        return pos;
    }
    @Test void golemReachesSupportedCornerOfElevatedArrivalSphere() {
        flatFloor();golem();var pos=track(f.entity);
        var nav=new FabricGroundNavigation(f.entity,v->v.x()>=0 && v.x()<8 && v.z()>=0 && v.z()<8);
        Vec3 goal=new Vec3(5,65,5);
        for(int i=0;i<50 && pos.get().distance(goal)>1;i++)nav.tick(goal,1,i*200,()->true);
        assertTrue(pos.get().distance(goal)<=1,()->"did not arrive: "+pos.get());
        assertEquals(64,pos.get().y());assertTrue(nav.supported(pos.get()));
    }
    @Test void villagerMoveDefaultRadiusArrivesOnSupportedFloorBelowGoal() throws Exception {
        flatFloor();Villager v=villager(true);var pos=track(v);var w=r.villagers.villagers.get("h_villager");
        AtomicLong now=new AtomicLong();var runner=new TaskRunner(w,now::get,(id,at)->{});var done=new ArrayList<Result>();
        var field=w.getClass().getDeclaredField("runner");field.setAccessible(true);field.set(w,runner);
        r.handle(new Action("walk","villager.move",w.id,30,Map.of("x",5,"y",65,"z",5)),done::add);
        for(int i=0;i<50 && done.isEmpty();i++){now.set(i*200);runner.tick();}
        assertEquals(1,done.size());assertEquals("arrived",done.getFirst().code());
        assertEquals(64,pos.get().y());assertTrue(pos.get().distance(new Vec3(5,65,5))<=1);
    }
    @Test void arrivalNeverSnapsUpIntoUnsupportedAirOrAcrossPolicyBoundary() {
        flatFloor();var pos=track(f.entity);var nav=new FabricGroundNavigation(f.entity,v->v.x()>=0 && v.x()<3 && v.z()>=0 && v.z()<3);
        for(int i=0;i<20;i++)nav.tick(new Vec3(5,65,5),1,i*200,()->true);
        assertEquals(new Vec3(.5,64,.5),pos.get());
        for(int i=20;i<40;i++)nav.tick(new Vec3(2,66,2),1,i*200,()->true);
        assertEquals(new Vec3(.5,64,.5),pos.get());
    }
    FabricMenus.JobMenu menu(){
        var inv=mock(net.minecraft.world.entity.player.Inventory.class);var contents=new SimpleContainer(27);
        var m=r.menus.new JobMenu(1,inv,contents,b,p,session,Map.of(0,new FabricMenus.Choice("dig",Map.of())));
        r.menus.menus.put(p.getUUID(),m);p.containerMenu=m;return m;
    }
    @Test void menuChoiceIsSingleUseSessionBoundAndAllInventoryMutationsInert(){
        var m=menu();m.clicked(0,0,ContainerInput.QUICK_MOVE,p);assertFalse(m.consumed);assertTrue(m.quickMoveStack(p,0).isEmpty());
        m.clicked(0,0,ContainerInput.PICKUP,p);assertTrue(m.consumed);m.clicked(0,0,ContainerInput.PICKUP,p);
        verify(r.endpoint,times(1)).event(eq("menu.chosen"),eq(b.helper.id()),anyMap());
        assertTrue(r.menus.views.isEmpty(),"completed choice releases view custody");
        m=menu();r.connection=new Object();m.clicked(0,0,ContainerInput.PICKUP,p);assertFalse(m.consumed);
    }
    @Test void ownerLossEpochSurvivesImmediateReturnWithoutStoppingTheBody() {
        String initial=b.presenceEpoch;long generation=b.generation();
        r.ownerLeft(p);
        assertNotEquals(initial,b.presenceEpoch);assertEquals(generation,b.generation());
        clearInvocations(p);
        assertEquals("no_owner_online",act("mc.reply",Map.of("text","Hello","owner_presence_epoch",initial)).code());
        verify(p,never()).sendSystemMessage(any());
        assertEquals("shown",act("mc.reply",Map.of("text","Hello","owner_presence_epoch",b.presenceEpoch)).code());
        verify(p).sendSystemMessage(any());
        var state=b.state();assertEquals(true,((Map<?,?>)state.get("owner")).get("online"));
        assertEquals(b.presenceEpoch,((Map<?,?>)state.get("owner")).get("presence_epoch"));
        verify(r.endpoint,never()).event(eq("body.stopped"),anyString(),anyMap());
    }
    @Test void nativeStopRefusesAlreadyQueuedReplyWithOldCancellationEpoch() {
        String presence=b.presenceEpoch,epoch=b.stopEpoch;
        var m=menu();m.clicked(26,0,ContainerInput.PICKUP,p);clearInvocations(p);
        assertEquals(presence,b.presenceEpoch);
        assertEquals("no_owner_online",act("mc.reply",Map.of("text","Hello","owner_presence_epoch",presence,"owner_stop_epoch",epoch)).code());
        verify(p,never()).sendSystemMessage(any());
        assertEquals("shown",act("mc.reply",Map.of("text","Hello","owner_presence_epoch",presence,"owner_stop_epoch",b.stopEpoch)).code());
        verify(p).sendSystemMessage(any());assertTrue(r.menus.views.isEmpty());
    }
    Map<?,?> appearedOwner() {
        var data=org.mockito.ArgumentCaptor.forClass(Map.class);
        clearInvocations(r.endpoint);r.appeared(b);
        verify(r.endpoint).event(eq("body.appeared"),eq(b.helper.id()),data.capture());
        return (Map<?,?>)data.getValue().get("owner");
    }
    void assertOwnerEpochsMatch() {
        var appeared=appearedOwner();var state=(Map<?,?>)b.state().get("owner");
        assertEquals(b.presenceEpoch,appeared.get("presence_epoch"));
        assertEquals(b.stopEpoch,appeared.get("stop_epoch"));
        assertEquals(appeared.get("presence_epoch"),state.get("presence_epoch"));
        assertEquals(appeared.get("stop_epoch"),state.get("stop_epoch"));
        assertEquals(b.stopEpoch,UUID.fromString((String)state.get("stop_epoch")).toString());
        if(state.get("snapshot") instanceof Map<?,?> snapshot) {
            assertEquals(state.get("presence_epoch"),snapshot.get("presence_epoch"));
            assertEquals(state.get("stop_epoch"),snapshot.get("stop_epoch"));
        }
    }
    @Test void appearedAndStateExposeMatchingOwnerEpochsWithoutDependingOnPose() {
        assertOwnerEpochsMatch();
        doReturn(null).when(b).owner();
        assertOwnerEpochsMatch();
        var state=(Map<?,?>)b.state().get("owner");
        assertEquals(false,state.get("online"));assertFalse(state.containsKey("snapshot"));
    }
    @Test void transportAndRuntimeCancellationPreserveOwnerStopEpochButFenceGeneration() {
        String epoch=b.stopEpoch;long generation=b.generation();
        for(String reason:List.of("disconnected","killed","switched_off")) {
            b.cancel(reason);
            assertTrue(b.generation()>generation);generation=b.generation();
            assertEquals(epoch,b.stopEpoch);assertOwnerEpochsMatch();
        }
        b.submit(new Action("stop","mc.stop",b.helper.id(),30,Map.of()),result->assertEquals("stopped",result.code()));
        assertTrue(b.generation()>generation);assertEquals(epoch,b.stopEpoch);assertOwnerEpochsMatch();
        verify(r.endpoint,never()).event(eq("body.stopped"),anyString(),anyMap());
    }
    @Test void ownerMenuStopPublishesRotatedEpochBeforeActiveCancellationReceipt() {
        String epoch=b.stopEpoch,presence=b.presenceEpoch;
        var order=new ArrayList<String>();
        doAnswer(i->{
            Map<?,?> data=i.getArgument(2);
            assertEquals("owner_stop",data.get("reason"));assertEquals(b.stopEpoch,data.get("stop_epoch"));
            assertNotEquals(epoch,data.get("stop_epoch"));order.add("stop");return null;
        }).when(r.endpoint).event(eq("body.stopped"),eq(b.helper.id()),anyMap());
        b.submit(new Action("moving","mc.goto",b.helper.id(),30,Map.of("x",6,"y",64,"z",0)),result->{
            assertEquals("cancelled",result.status());assertEquals("stopped",result.code());order.add("receipt");
        });
        assertEquals("moving",b.runner.activeId());
        var m=menu();m.clicked(26,0,ContainerInput.PICKUP,p);
        assertEquals(List.of("stop","receipt"),order);assertNull(b.runner.activeId());
        assertEquals(presence,b.presenceEpoch);assertOwnerEpochsMatch();
    }
    @Test void idleOwnerMenuStopRotatesOnceAndDisconnectedStopStillRotates() {
        String epoch=b.stopEpoch,presence=b.presenceEpoch;
        var m=menu();m.clicked(26,0,ContainerInput.PICKUP,p);String stopped=b.stopEpoch;
        assertNotEquals(epoch,stopped);
        verify(r.endpoint).event("body.stopped",b.helper.id(),Map.of("reason","owner_stop","stop_epoch",stopped));
        m.clicked(26,0,ContainerInput.PICKUP,p);assertEquals(stopped,b.stopEpoch);
        verify(r.endpoint,times(1)).event(eq("body.stopped"),eq(b.helper.id()),anyMap());
        assertOwnerEpochsMatch();
        m=menu();r.connection=null;r.menus.disconnected();clearInvocations(r.endpoint);
        m.clicked(26,0,ContainerInput.PICKUP,p);
        assertNotEquals(stopped,b.stopEpoch);assertEquals(presence,b.presenceEpoch);
        assertEquals(b.stopEpoch,((Map<?,?>)b.state().get("owner")).get("stop_epoch"));
        verifyNoInteractions(r.endpoint);
    }
    @Test void staleScopedStopPreservesSuccessorAndMenuButBareStopStillCancels() {
        String epoch=b.stopEpoch;
        var old=menu();old.clicked(26,0,ContainerInput.PICKUP,p);
        var successorMenu=menu();
        b.runner.submit(new Action("successor","mc.goto",b.helper.id(),30,Map.of("x",4,"y",77,"z",0)),result->{});
        assertEquals("successor",b.runner.activeId());
        assertEquals("authority_revoked",act("mc.stop",Map.of("owner_stop_epoch",epoch)).code());
        assertEquals("successor",b.runner.activeId());assertFalse(successorMenu.consumed);assertFalse(r.menus.views.isEmpty());
        assertEquals("stopped",act("mc.stop",Map.of("owner_stop_epoch",b.stopEpoch)).code());assertNull(b.runner.activeId());
        assertEquals("stopped",act("mc.stop",Map.of()).code());
    }
    @Test void reloadCannotRenewAnOldStopFenceAlone() {
        String epoch=b.stopEpoch;r.state.helpers.put(b.helper.id(),b.helper);
        when(f.entity.getUUID()).thenReturn(b.helper.entity());
        r.unloaded(f.entity);r.adopt(f.entity);FabricBody replacement=r.bodies.get(b.helper.id());
        assertNotSame(b,replacement);assertNotEquals(epoch,replacement.stopEpoch);b=replacement;clearInvocations(p);
        assertEquals("no_owner_online",act("mc.reply",Map.of("text","Hello","owner_stop_epoch",epoch)).code());
        verify(p,never()).sendSystemMessage(any());
        assertEquals("shown",act("mc.reply",Map.of("text","Hello","owner_stop_epoch",b.stopEpoch)).code());verify(p).sendSystemMessage(any());
    }
    @Test void nestedOpenCloseCannotRestoreAnOuterEmptyView() throws Exception {
        for(String mode:List.of("nested","existing","pending","replace")) {
        boolean existing=Set.of("existing","replace").contains(mode);doNothing().when(p).closeContainer();
        if(existing)menu();
        if(mode.equals("replace"))doAnswer(c->{r.menus.close(p.getUUID());return null;}).when(p).closeContainer();
        doAnswer(call->{var provider=(net.minecraft.world.MenuProvider)call.getArgument(0);
            p.containerMenu=provider.createMenu(2,mock(net.minecraft.world.entity.player.Inventory.class),p);return OptionalInt.of(2);}).when(p).openMenu(any());
        var moderator=mock(Moderator.class);var field=FabricRuntime.class.getDeclaredField("moderator");field.setAccessible(true);field.set(r,moderator);
        var nested=new AtomicBoolean();
        when(moderator.moderate(anyString(),any())).thenAnswer(call->{
            if(!mode.equals("replace") && nested.compareAndSet(false,true)) {
                if(mode.equals("nested"))assertEquals("menu_opened",act("menu.open",Map.of("title","Jobs","items",List.of())).code());r.menus.close(p.getUUID());
            }
            return new Moderator.Decision("Jobs","passed");
        });
        assertEquals("unsupported",act("menu.open",Map.of("title","Jobs","items",List.of())).code());
        assertTrue(r.menus.menus.isEmpty());assertTrue(r.menus.views.isEmpty());assertTrue(r.menus.opening.isEmpty());
        assertTrue(r.menus.revisions.isEmpty());
        }
    }
    @Test void reentrantCloseReplacementRetiresOldChoiceBeforeEyeReads() {
        var old=menu();
        when(p.openMenu(any())).thenAnswer(call->{
            var provider=(net.minecraft.world.MenuProvider)call.getArgument(0);
            p.containerMenu=provider.createMenu(2,mock(net.minecraft.world.entity.player.Inventory.class),p);
            return java.util.OptionalInt.of(2);
        });
        doAnswer(call->{
            assertEquals("menu_opened",act("menu.open",Map.of("title","Jobs","items",List.of())).code());
            return null;
        }).when(p).closeContainer();
        clearInvocations(p,r.endpoint);
        old.clicked(0,0,ContainerInput.PICKUP,p);
        assertTrue(old.consumed);assertNotSame(old,r.menus.menus.get(p.getUUID()));
        assertEquals(1,r.menus.views.size());assertSame(r.menus.menus.get(p.getUUID()).view,r.menus.views.get(p.getUUID()));
        verify(p,never()).getEyePosition();verify(r.endpoint,never()).event(eq("menu.chosen"),anyString(),anyMap());
        doNothing().when(p).closeContainer();r.menus.close(p.getUUID());assertTrue(r.menus.views.isEmpty());
    }
    @Test void staleMenuStopStillCancelsWithoutEmittingAJob(){
        var done=new ArrayList<Result>();b.runner.submit(new Action("moving","mc.goto",b.helper.id(),30,Map.of("x",2,"y",64,"z",0)),done::add);
        var m=menu();r.menus.disconnected();r.connection=new Object();m.clicked(26,0,ContainerInput.PICKUP,p);
        assertEquals("stopped",done.getFirst().code());assertNull(b.runner.activeId());verify(r.endpoint,never()).event(eq("menu.chosen"),anyString(),anyMap());
    }
    @Test void killReleaseNeverRevivesOldMenuChoices() throws Exception {
        for(String id:List.of(b.helper.id(),"all")) {
            var m=menu();r.kill(id,true);assertFalse(m.enabled);assertTrue(r.menus.menus.isEmpty());
            verify(p,atLeastOnce()).closeContainer();r.kill(id,false);
            m.clicked(0,0,ContainerInput.PICKUP,p);assertFalse(m.consumed);
        }
        verify(r.endpoint,never()).event(eq("menu.chosen"),anyString(),anyMap());
        var fresh=menu();fresh.clicked(0,0,ContainerInput.PICKUP,p);
        verify(r.endpoint).event(eq("menu.chosen"),eq(b.helper.id()),anyMap());
    }
    @Test void openingExclusionIrreversiblyInvalidatesMenu() throws Exception {
        var m=menu();r.opening(new StagedOpening("none",0,Set.of()));
        assertFalse(m.enabled);assertTrue(r.menus.menus.isEmpty());verify(p).closeContainer();
        r.opening(new StagedOpening("all",0,Set.of()));m.clicked(0,0,ContainerInput.PICKUP,p);
        verify(r.endpoint,never()).event(eq("menu.chosen"),anyString(),anyMap());
    }
    @Test void runtimeReplacementClosesViewsButSocketLossRetainsLocalStop() {
        var m=menu();r.closed(session);assertFalse(m.enabled);assertSame(m,r.menus.menus.get(p.getUUID()));
        verify(p,never()).closeContainer();Object replacement=new Object();when(r.endpoint.connected(replacement)).thenReturn(true);
        r.opened(replacement);verify(p).closeContainer();assertTrue(r.menus.menus.isEmpty());
        m.clicked(0,0,ContainerInput.PICKUP,p);verify(r.endpoint,never()).event(eq("menu.chosen"),anyString(),anyMap());
    }
    @Test void menuReservedStopCannotBeOverwritten(){
        assertEquals("unsupported",act("menu.open",Map.of("title","Jobs","items",List.of(Map.of("slot",26,"icon","minecraft:stone","label","Replace Stop","job","dig","params",Map.of())))).code());
    }
    Villager villager(boolean mobile){
        Villager v=mock(Villager.class);when(v.level()).thenReturn(f.level);when(v.getNavigation()).thenReturn(mock(net.minecraft.world.entity.ai.navigation.PathNavigation.class));
        when(v.entityTags()).thenReturn(mobile?Set.of(FabricVillagers.TAG,FabricVillagers.ID+"h_villager",FabricVillagers.NAME+"Ada",FabricVillagers.MOBILE):Set.of(FabricVillagers.TAG,FabricVillagers.ID+"h_villager",FabricVillagers.NAME+"Ada"));
        when(v.getEyePosition()).thenReturn(new net.minecraft.world.phys.Vec3(0,65,0));when(v.getBoundingBox()).thenReturn(new AABB(0,64,0,.6,66,.6));when(v.getBbWidth()).thenReturn(.6f);
        when(f.level.players()).thenReturn(List.of(p));when(r.server.getPlayerList().getPlayers()).thenReturn(List.of(p));r.adopt(v);return v;
    }
    Result villagerAct(String op,Map<String,Object> args){var results=new ArrayList<Result>();r.handle(new Action("v",op,"h_villager",30,args),results::add);return results.isEmpty()?null:results.getFirst();}
    @Test void clickTokensBindPlayerBodyAndSessionAndConsumeOnlyOnce(){
        Villager v=villager(false);assertEquals(InteractionResult.FAIL,r.villagers.click(p,InteractionHand.OFF_HAND,v));assertEquals(0,r.villagers.windows.size());
        r.villagers.click(p,InteractionHand.MAIN_HAND,v);var data=org.mockito.ArgumentCaptor.forClass(Map.class);verify(r.endpoint).event(eq("villager.clicked"),eq("h_villager"),data.capture());String click=(String)data.getValue().get("click");
        var args=Map.<String,Object>of("villager","h_villager","player",b.ownerId(),"click",click,"text","Hello");
        assertEquals("shown",villagerAct("villager.say",args).code());assertEquals("too_late",villagerAct("villager.say",args).code());
        String old=r.villagers.windows.open("h_villager",b.ownerId(),session,()->{});Object replacement=new Object();r.connection=replacement;when(r.endpoint.connected(replacement)).thenReturn(true);
        assertEquals("too_late",villagerAct("villager.say",Map.of("villager","h_villager","player",b.ownerId(),"click",old,"text","Hello")).code());
    }
    @Test void villagersUseMinorBroadcastAndStationaryMoveRefuses(){
        Villager v=villager(false);assertEquals("unsupported",villagerAct("villager.move",Map.of("x",1,"y",64,"z",1)).code());
        assertEquals("shown",villagerAct("villager.say_local",Map.of("text","Welcome")).code());verify(p).sendSystemMessage(argThat(c->c.getString().contains("[AI] Ada: Welcome")));
        assertEquals("looked",villagerAct("villager.look",Map.of("target",b.ownerId())).code());var eye=p.getEyePosition();verify(v).lookAt(any(),eq(eye));
        assertEquals("out_of_reach",villagerAct("villager.look",Map.of("target","h_absent")).code());
    }
    @Test void questSnapshotsRoundTripNestedOpaqueContextAndCleanOnQuit() throws Exception {
        Villager v=villager(false);
        String json="{\"stage\":\"find apples\",\"nested\":{\"count\":2,\"flags\":[true,null,\"x\"]}}";
        r.villagers.quest(p,json);r.villagers.click(p,InteractionHand.MAIN_HAND,v);
        var data=org.mockito.ArgumentCaptor.forClass(Map.class);verify(r.endpoint).event(eq("villager.clicked"),eq("h_villager"),data.capture());
        assertEquals(FabricState.JSON.readTree(json),FabricState.JSON.valueToTree(data.getValue().get("quest_state")));
        // Mutating an emitted snapshot cannot grant the runtime quest-write authority.
        ((Map<?,?>)data.getValue().get("quest_state")).clear();
        assertEquals("find apples",r.villagers.questSnapshot(p.getUUID()).get("stage"));
        assertTrue(r.villagers.questSnapshot(UUID.randomUUID()).isEmpty());
        r.villagers.quit(p);assertTrue(r.villagers.questSnapshot(p.getUUID()).isEmpty());assertEquals(0,r.villagers.windows.size());
        r.villagers.quest(p,json);r.villagers.clear();assertTrue(r.villagers.questSnapshot(p.getUUID()).isEmpty());
    }
    @Test void staffQuestCommandIsPermissionGatedAndPreservesJsonWhitespace() throws Exception {
        var source=mock(net.minecraft.commands.CommandSourceStack.class);
        var permissions=mock(net.minecraft.server.permissions.PermissionSet.class);
        when(source.permissions()).thenReturn(permissions);when(source.getServer()).thenReturn(r.server);
        when(r.server.getPlayerList().getPlayerByName("Owner")).thenReturn(p);
        doAnswer(i->{((Runnable)i.getArgument(0)).run();return null;}).when(r.server).execute(any(Runnable.class));
        var dispatcher=new com.mojang.brigadier.CommandDispatcher<net.minecraft.commands.CommandSourceStack>();
        FabricCommands.register(dispatcher,()->r);
        String command="villager quest Owner {\"stage\": \"find apples\", \"nested\": {\"n\": 2}}";
        assertThrows(com.mojang.brigadier.exceptions.CommandSyntaxException.class,()->dispatcher.execute(command,source));
        assertTrue(r.villagers.questSnapshot(p.getUUID()).isEmpty());
        when(permissions.hasPermission(any())).thenReturn(true);assertEquals(1,dispatcher.execute(command,source));
        assertEquals(Map.of("stage","find apples","nested",Map.of("n",2)),r.villagers.questSnapshot(p.getUUID()));
        when(permissions.hasPermission(any())).thenReturn(false);
        var node=dispatcher.getRoot().getChild("villager").getChild("args");
        // Even a previously parsed command cannot execute after permission revocation.
        var context=new com.mojang.brigadier.context.CommandContextBuilder<>(dispatcher,source,dispatcher.getRoot(),0);
        context.withArgument("args",new com.mojang.brigadier.context.ParsedArgument<>(0,2,"quest Owner {}"));
        assertEquals(0,node.getCommand().run(context.build("villager quest Owner {}")));
        assertEquals("find apples",r.villagers.questSnapshot(p.getUUID()).get("stage"));
    }
    @Test void questSnapshotBoundsRejectWithoutOverwritingTrustedContext() throws Exception {
        r.villagers.quest(p,"{\"stage\":1}");
        for(String invalid:List.of("null","[]","true","{} {}","{bad}","{\"x\":\""+"a".repeat(8192)+"\"}","{\"x\":"+"[".repeat(17)+"0"+"]".repeat(17)+"}"))
            assertThrows(Exception.class,()->r.villagers.quest(p,invalid));
        Map<String,Object> tooMany=new HashMap<>();for(int i=0;i<33;i++)tooMany.put("k"+i,i);
        assertThrows(IllegalArgumentException.class,()->r.villagers.quest(p,FabricState.JSON.writeValueAsString(tooMany)));
        assertEquals(Map.of("stage",1),r.villagers.questSnapshot(p.getUUID()));
        when(p.hasDisconnected()).thenReturn(true);assertThrows(IllegalArgumentException.class,()->r.villagers.quest(p,"{}"));
    }
    @Test void mobileVillagerTasksCancelOnDisconnectAndKill() throws Exception {
        villager(true);assertNull(villagerAct("villager.move",Map.of("x",1,"y",64,"z",1)));var w=r.villagers.villagers.get("h_villager");assertEquals("v",w.runner.activeId());
        r.closed(session);assertNull(w.runner.activeId());r.connection=session;assertNull(villagerAct("villager.move",Map.of("x",1,"y",64,"z",1)));r.kill("all",true);assertNull(w.runner.activeId());assertEquals("killed",villagerAct("villager.say_local",Map.of("text","No")).code());
    }

    /** Mutable world over the mocked level; unset cells read as air. */
    Map<BlockPos,BlockState> world(){
        var w=new HashMap<BlockPos,BlockState>();
        when(f.level.getBlockState(any())).thenAnswer(i->w.getOrDefault((BlockPos)i.getArgument(0),Blocks.AIR.defaultBlockState()));
        when(f.level.setBlock(any(),any(),anyInt())).thenAnswer(i->{w.put(((BlockPos)i.getArgument(0)).immutable(),i.getArgument(1));return true;});
        return w;
    }
    Action survival(String op,Map<String,Object> args){return new Action("surv",op,b.helper.id(),30,args);}
    @Test void sealLiquidUsesProtectionAndConsumesExactlyOneCarriedBlock(){
        var w=world();var at=new BlockPos(1,64,0);w.put(at,Blocks.WATER.defaultBlockState());
        f.hand.set(new ItemStack(Items.DIRT,2));f.allowed(false);
        var port=new FabricSurvival(b).hazards();var cell=new HazardWork.Cell(1,64,0);
        assertEquals("protected",port.seal(cell,"minecraft:water","minecraft:dirt",()->true).code());
        assertTrue(w.get(at).is(Blocks.WATER));assertEquals(2,f.hand.get().getCount());
        f.allowed(true);
        assertEquals("sealed",port.seal(cell,"minecraft:water","minecraft:dirt",()->true).code());
        assertTrue(w.get(at).is(Blocks.DIRT));assertEquals(1,f.hand.get().getCount());
        assertEquals("target_changed",port.seal(cell,"minecraft:water","minecraft:dirt",()->true).code());
        assertEquals(1,f.hand.get().getCount());verify(f.level,times(1)).setBlock(any(),any(),anyInt());
    }
    @Test void sealLiquidRechecksCancellationAfterProtectionCallback(){
        var w=world();var at=new BlockPos(1,64,0);w.put(at,Blocks.LAVA.defaultBlockState());
        f.hand.set(new ItemStack(Items.DIRT,2));var active=new AtomicBoolean(true);
        doAnswer(i->{active.set(false);return true;}).when(b).useAllowed(any(),any());
        var result=new FabricSurvival(b).hazards().seal(new HazardWork.Cell(1,64,0),"minecraft:lava","minecraft:dirt",active::get);
        assertEquals("interrupted",result.code());assertTrue(w.get(at).is(Blocks.LAVA));
        assertEquals(2,f.hand.get().getCount());verify(f.level,never()).setBlock(any(),any(),anyInt());
    }
    @Test void escapeLiquidRequiresDrySupportedHeadroomAndLoadedDestination(){
        var w=world();var feet=new BlockPos(1,64,0);var cell=new HazardWork.Cell(1,64,0);
        var port=new FabricSurvival(b).hazards();w.put(feet.below(),Blocks.STONE.defaultBlockState());
        assertTrue(port.dryStand(cell,()->true));
        w.put(feet,Blocks.WATER.defaultBlockState());assertFalse(port.dryStand(cell,()->true));
        w.remove(feet);w.put(feet.above(),Blocks.STONE.defaultBlockState());assertFalse(port.dryStand(cell,()->true));
        w.remove(feet.above());w.remove(feet.below());assertFalse(port.dryStand(cell,()->true));
        w.put(feet.below(),Blocks.STONE.defaultBlockState());assertFalse(port.dryStand(cell,()->false));
        when(f.level.hasChunkAt(feet)).thenReturn(false);clearInvocations(f.level);
        assertFalse(port.dryStand(cell,()->true));assertNull(port.observe(cell,()->true));
        verify(f.level,never()).getBlockState(feet);
    }
    @Test void veinActionUsesTimedNativeDigsAndStopsAtCount() {
        var w=world();var first=new BlockPos(1,64,0);var next=new BlockPos(2,65,1);
        w.put(first,Blocks.DIRT.defaultBlockState());w.put(next,Blocks.DIRT.defaultBlockState());
        var action=survival("mc.vein_mine",Map.of("x",1,"y",64,"z",0,"max",1));
        var work=new FabricVeinWork(b,action);
        assertNull(work.tick(0,()->true));assertTrue(w.get(first).is(Blocks.DIRT));
        var done=work.tick(10000,()->true);
        assertEquals("vein_mined",done.code());assertTrue(w.get(first).isAir());assertTrue(w.get(next).is(Blocks.DIRT));
        assertEquals(1,((List<?>)done.evidence().get("changed")).size());
    }
    @Test void veinActionExpandsDiagonallyButNeverOutsideRadius() {
        var w=world();var first=new BlockPos(1,64,0);var diagonal=new BlockPos(2,65,1);var far=new BlockPos(3,66,2);
        for(var at:List.of(first,diagonal,far))w.put(at,Blocks.DIRT.defaultBlockState());
        var work=new FabricVeinWork(b,survival("mc.vein_mine",Map.of("x",1,"y",64,"z",0,"radius",1)));
        Result done=null;for(int i=0;i<10 && done==null;i++)done=work.tick(i*10000,()->true);
        assertNotNull(done);assertEquals("vein_mined",done.code());assertTrue(w.get(first).isAir());assertTrue(w.get(diagonal).isAir());assertTrue(w.get(far).is(Blocks.DIRT));
    }
    @Test void veinActionNeverReadsUnloadedOrUnclaimedTargets() {
        var at=new BlockPos(1,64,0);when(f.level.hasChunkAt(at)).thenReturn(false);
        var work=new FabricVeinWork(b,survival("mc.vein_mine",Map.of("x",1,"y",64,"z",0)));
        clearInvocations(f.level);assertEquals("failed",work.tick(0,()->true).status());
        verify(f.level,never()).getBlockState(at);verify(f.level,never()).setBlock(any(),any(),anyInt());
        when(f.level.hasChunkAt(at)).thenReturn(true);doReturn(false).when(b).claimed(at);
        work=new FabricVeinWork(b,survival("mc.vein_mine",Map.of("x",1,"y",64,"z",0)));
        clearInvocations(f.level);assertEquals("failed",work.tick(0,()->true).status());
        verify(f.level,never()).getBlockState(at);verify(f.level,never()).setBlock(any(),any(),anyInt());
    }
    @Test void veinActionCancellationClearsCracksAndNeverCommits() {
        var w=world();var at=new BlockPos(1,64,0);w.put(at,Blocks.DIRT.defaultBlockState());
        var work=new FabricVeinWork(b,survival("mc.vein_mine",Map.of("x",1,"y",64,"z",0)));
        assertNull(work.tick(0,()->true));work.cancel();assertNull(work.tick(10000,()->true));
        assertTrue(w.get(at).is(Blocks.DIRT));verify(f.level,never()).setBlock(any(),any(),anyInt());
        verify(f.level,atLeastOnce()).destroyBlockProgress(anyInt(),eq(at),eq(-1));
    }
    @Test void veinBfsIsBoundedByRadiusAndCountAndConnectivity(){
        var ore=new HashSet<BlockPos>();
        for(int i=0;i<20;i++)ore.add(new BlockPos(i,64,0));          // a line leaving the radius
        ore.add(new BlockPos(2,65,1));ore.add(new BlockPos(30,64,30)); // diagonal join; disconnected
        var origin=new BlockPos(0,64,0);
        var all=FabricSurvival.vein(origin,ore::contains,5,64);
        assertEquals(7,all.size());                                   // x0..5 plus the diagonal-joined (2,65,1)
        assertTrue(all.contains(new BlockPos(2,65,1)));assertFalse(all.contains(new BlockPos(6,64,0)));assertFalse(all.contains(new BlockPos(30,64,30)));
        assertEquals(3,FabricSurvival.vein(origin,ore::contains,5,3).size());
        assertTrue(FabricSurvival.vein(new BlockPos(9,9,9),ore::contains,5,64).isEmpty());
        assertTrue(FabricSurvival.vein(origin,ore::contains,5,0).isEmpty());
    }
    @Test void interactSetsExactDoorStateAndIsIdempotent(){
        var w=world();var low=new BlockPos(1,64,0);var door=Blocks.OAK_DOOR.defaultBlockState();
        w.put(low,door);w.put(low.above(),door.setValue(net.minecraft.world.level.block.DoorBlock.HALF,net.minecraft.world.level.block.state.properties.DoubleBlockHalf.UPPER));
        var at=Map.<String,Object>of("x",1,"y",64,"z",0);
        Map<String,Object> open=new HashMap<>(at);open.put("open",true);
        var first=b.survivalPort.commit(survival("mc.interact",open),()->true);
        assertEquals("done",first.status());assertTrue(w.get(low).getValue(BlockStateProperties.OPEN));assertTrue(w.get(low.above()).getValue(BlockStateProperties.OPEN));
        verify(f.level,times(2)).setBlock(any(),any(),anyInt());
        // Exact set, not toggle: opening an open door changes nothing.
        assertEquals("done",b.survivalPort.commit(survival("mc.interact",open),()->true).status());
        verify(f.level,times(2)).setBlock(any(),any(),anyInt());
        Map<String,Object> close=new HashMap<>(at);close.put("open",false);
        assertEquals("done",b.survivalPort.commit(survival("mc.interact",close),()->true).status());
        assertFalse(w.get(low).getValue(BlockStateProperties.OPEN));assertFalse(w.get(low.above()).getValue(BlockStateProperties.OPEN));
        // Iron doors need redstone; a hand never sets them.
        w.put(low,Blocks.IRON_DOOR.defaultBlockState());
        assertEquals("not_interactable",b.survivalPort.commit(survival("mc.interact",open),()->true).code());
        // open and action are mutually exclusive.
        Map<String,Object> both=new HashMap<>(open);both.put("action","toggle");
        assertEquals("bad_args",b.survivalPort.commit(survival("mc.interact",both),()->true).code());
    }
    @Test void harvestBreaksOnlyRipeCropsAndNeverImmatureOnes(){
        var w=world();var young=new BlockPos(1,64,0);var ripe=new BlockPos(0,64,1);
        w.put(young,Blocks.WHEAT.defaultBlockState().setValue(CropBlock.AGE,3));
        var args=Map.<String,Object>of("crop","wheat","count",1,"replant",false);
        var none=b.survivalPort.commit(survival("mc.harvest",args),()->true);
        assertEquals("none_found",none.code());assertEquals(3,w.get(young).getValue(CropBlock.AGE));
        verify(f.level,never()).setBlock(any(),any(),anyInt());
        w.put(ripe,Blocks.WHEAT.defaultBlockState().setValue(CropBlock.AGE,7));
        var done=b.survivalPort.commit(survival("mc.harvest",args),()->true);
        assertNull(done==null?null:done.status().equals("done")?null:done.code(),String.valueOf(done));
        assertTrue(w.get(ripe).isAir());assertEquals(3,w.get(young).getValue(CropBlock.AGE));
        assertEquals(1,done.evidence().get("harvested"));assertEquals(0,done.evidence().get("replanted"));
    }
    @Test void doorwayFallbackNeverReadsUnloadedOrUnclaimedCells(){
        var ahead=new BlockPos(1,64,0);
        when(f.level.noCollision(any(),any(AABB.class))).thenReturn(false);
        for(boolean unloaded:List.of(true,false)) {
            when(f.level.hasChunkAt(ahead)).thenReturn(!unloaded);
            var opened=new AtomicInteger();
            var nav=new FabricGroundNavigation(f.entity,v->unloaded || v.x()<1,at->{opened.incrementAndGet();return true;});
            clearInvocations(f.level,f.entity);
            nav.tick(new Vec3(3.5,64,.5),.1,0,()->true);
            verify(f.level,never()).getBlockState(ahead);
            verify(f.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());
            assertEquals(0,opened.get());
        }
    }
    @Test void navigationOpensClosedDoorwayThenWalksThrough(){
        var w=world();var door=new BlockPos(1,64,0);
        for(int x=0;x<=3;x++)w.put(new BlockPos(x,63,0),Blocks.STONE.defaultBlockState());
        w.put(door,Blocks.OAK_DOOR.defaultBlockState());
        when(f.entity.getBoundingBox()).thenReturn(new AABB(.2,64,.2,.8,64.6,.8));
        // Only a closed door blocks the bounding box.
        when(f.level.noCollision(any(Entity.class),any(AABB.class))).thenAnswer(i->{
            AABB box=i.getArgument(1);BlockState s=w.get(door);
            return !(s!=null && !s.getValue(BlockStateProperties.OPEN) && box.intersects(new AABB(door)));
        });
        var opened=new ArrayList<BlockPos>();
        var nav=new FabricGroundNavigation(f.entity,v->true,p->{opened.add(p);w.put(p,w.get(p).setValue(BlockStateProperties.OPEN,true));return true;});
        var goal=new com.softmax.craftmax.adapter.core.Vec3(3.5,64,.5);
        nav.tick(goal,.4,1000,()->true);
        assertEquals(List.of(door),opened);verify(f.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());
        nav.tick(goal,.4,1300,()->true);
        verify(f.entity).snapTo(1.5,64,.5);assertEquals(1,opened.size());
        // A revoked custody opens nothing.
        w.put(door,Blocks.OAK_DOOR.defaultBlockState());nav.stop();
        nav.tick(goal,.4,5000,()->false);assertEquals(1,opened.size());
    }
}
