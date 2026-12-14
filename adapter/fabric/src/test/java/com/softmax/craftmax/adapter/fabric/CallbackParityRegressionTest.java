package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.adapter.wire.Endpoint;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.*;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.*;
import net.minecraft.world.entity.npc.villager.Villager;
import net.minecraft.world.inventory.ContainerInput;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.Blocks;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Third-party callbacks execute real reentrant runtime operations on controlled native ports. */
class CallbackParityRegressionTest {
    @TempDir Path dir;
    ParityModulesTest f;
    FabricRuntime r;
    FabricBody b;
    ServerPlayer p;
    Endpoint original;
    AtomicReference<Runnable> claim=new AtomicReference<>(), age=new AtomicReference<>(), moderation=new AtomicReference<>();
    AtomicLong now=new AtomicLong();
    static void fire(AtomicReference<Runnable> hook){Runnable run=hook.getAndSet(null);if(run!=null)run.run();}
    static void set(Object object,String name,Object value) throws Exception {
        var field=object.getClass().getDeclaredField(name);field.setAccessible(true);field.set(object,value);
    }
    @BeforeAll static void bootstrap(){NativePortTest.bootstrap();}
    @BeforeEach void setup() throws Exception {
        f=new ParityModulesTest();f.dir=dir;f.setup();p=f.p;
        Properties config=new Properties();config.setProperty("port","0");config.setProperty("away.max-actions","1");
        r=new FabricRuntime(f.r.server,dir,config,ref->new CraftmaxHostSpi(
            (o,w,pos)->{fire(claim);return true;},
            (text,data)->{fire(moderation);return new Moderator.Decision(text,"passed");},
            o->{fire(age);return "adult";},null,null));
        original=r.endpoint;set(r,"endpoint",f.r.endpoint);r.connection=f.session;
        b=spy(new FabricBody(r,f.b.helper,f.f.entity));
        set(b,"runner",new TaskRunner(b,now::get,(id,pos)->{}));
        doReturn(List.of()).when(b).scan(anyInt(),anyInt());doReturn(List.of()).when(b).entities();
        doReturn(true).when(b).useAllowed(any(),any());
        r.bodies.put(b.helper.id(),b);f.r=r;f.b=b;
        f.f.hand.set(new ItemStack(Blocks.DIRT,3));f.f.barrel.setItem(0,new ItemStack(Blocks.DIRT,12));
    }
    @AfterEach void cleanup() throws Exception {original.shutdown();f.cleanup();}
    Result act(String op,Map<String,Object> args){return f.act(op,args);}
    Result stop(){return act("mc.stop",Map.of());}
    void kill(String id,boolean killed){try{r.kill(id,killed);}catch(Exception e){throw new AssertionError(e);}}
    Action action(String op){return op.equals("mc.place")?f.f.place():f.f.action(op);}
    @ParameterizedTest @ValueSource(strings={"mc.take","mc.store","mc.view_container","mc.dig","mc.place","mc.goto","mc.follow"})
    void idleStopInvalidatesSubmissionAlreadyInClaimAdmission(String op) {
        if(op.equals("mc.dig"))when(f.f.level.getBlockState(f.f.target)).thenReturn(Blocks.DIRT.defaultBlockState());
        if(op.equals("mc.place"))when(f.f.level.getBlockState(f.f.target)).thenReturn(Blocks.AIR.defaultBlockState());
        Action action=action(op);
        if(op.equals("mc.follow"))action=new Action("follow",op,b.helper.id(),30,Map.of("player",b.ownerId(),"seconds",10));
        var done=new ArrayList<Result>();
        claim.set(()->{
            assertNull(b.runner.activeId(),"hook must run before task installation");
            assertTrue(b.admitting());assertEquals("stopped",stop().code());
            // A callback cannot sneak another submission into the invalidated admission.
            assertEquals("busy",act("mc.goto",Map.of("x",2,"y",64,"z",0)).code());
            b.tickTasks();
        });
        r.handle(action,done::add);
        assertNull(claim.get(),op+" must invoke the real ClaimPolicy");
        assertEquals(1,done.size());assertEquals("cancelled",done.getFirst().status());assertEquals("stopped",done.getFirst().code());
        assertNull(b.runner.activeId());b.tickTasks();
        assertEquals(3,f.f.hand.get().getCount());assertEquals(12,f.f.barrel.getItem(0).getCount());
        verify(f.f.level,never()).setBlock(any(),any(),anyInt());
        verify(f.f.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());
        verify(f.f.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble(),anyFloat(),anyFloat());
    }
    @Test void menuStopAlsoInvalidatesClaimAdmission() {
        var menu=f.menu();claim.set(()->menu.clicked(26,0,ContainerInput.PICKUP,p));
        var done=new ArrayList<Result>();r.handle(action("mc.take"),done::add);
        assertEquals("stopped",done.getFirst().code());assertNull(b.runner.activeId());b.tickTasks();
        assertEquals(12,f.f.barrel.getItem(0).getCount());
    }
    @Test void killAndReleaseDuringAdmissionCannotResurrectTheSubmission() {
        claim.set(()->{kill(b.helper.id(),true);kill(b.helper.id(),false);});
        var done=new ArrayList<Result>();r.handle(action("mc.take"),done::add);
        assertEquals("killed",done.getFirst().code());assertNull(b.runner.activeId());
        // A genuinely new submission still works, and its later cancellation is schema-valid.
        r.handle(action("mc.take"),done::add);assertNotNull(b.runner.activeId());
        assertEquals("stopped",stop().code());assertEquals(2,done.size());assertEquals("stopped",done.getLast().code());
    }
    @ParameterizedTest @ValueSource(strings={"elapsed","cold"})
    void stopRemainsAvailableAfterAwayExpiryOrOfflineReconstruction(String mode) throws Exception {
        AwayWork away=new AwayWork(true,!mode.equals("cold"),10,1,now::get);
        if(mode.equals("elapsed")){away.left(false);now.set(10);}
        when(r.server.getPlayerList().getPlayer(b.helper.owner())).thenReturn(null);set(b,"away",away);
        assertEquals("away_cap",b.workRefusal());assertEquals("stopped",stop().code());
        kill(b.helper.id(),true);assertEquals("killed",stop().code());kill(b.helper.id(),false);
        r.opening(new StagedOpening("none",0,Set.of()));assertEquals("switched_off",stop().code());
        r.opening(new StagedOpening("all",0,Set.of()));r.connection=null;assertEquals("disconnected",stop().code());
    }
    @Test void delegatedQueryRetryCannotRefreshPrivateStateButOrdinaryRefreshStillRuns() {
        r.state.helpers.put(b.helper.id(),b.helper);when(r.endpoint.statePerSMax()).thenReturn(20);
        var session=new Session(r);var results=new ArrayList<Result>();
        var action=new Action("private-query","mc.query",b.helper.id(),5,Map.of("what","owner"),Map.of("player","p_delegate","epoch","fixture-epoch"));
        clearInvocations(r.endpoint,p);
        session.submit(action,results::add);session.submit(action,results::add);
        assertEquals(2,results.size());assertTrue(results.stream().allMatch(v->v.code().equals("authority_revoked")&&!v.evidence().containsKey("owner_snapshot")));
        verify(p,never()).getEyePosition();verify(r.endpoint,never()).event(eq("mc.state"),anyString(),anyMap());
        r.afterResult(new Action("owner-refresh","mc.query",b.helper.id(),5,Map.of("what","owner")));
        verify(r.endpoint).event(eq("mc.state"),eq(b.helper.id()),anyMap());
    }
    @Test void ownerObservationDoesNotSpendTheLastPhysicalAwayAction() throws Exception {
        r.away(b.helper.owner(),true);
        when(r.server.getPlayerList().getPlayer(b.helper.owner())).thenReturn(null);b.refreshOwner();
        for(int i=0;i<2;i++) {
            Result query=act("mc.query",Map.of("what","owner"));
            assertEquals("queried",query.code());assertNull(query.evidence().get("owner_snapshot"));
        }
        var done=new ArrayList<Result>();r.handle(action("mc.take"),done::add);
        assertTrue(done.isEmpty());assertNotNull(b.runner.activeId());b.tickTasks();
        assertEquals("taken",done.getFirst().code());assertEquals(4,f.f.barrel.getItem(0).getCount());
        assertEquals("away_cap",act("mc.query",Map.of("what","owner")).code());
        assertEquals("away_cap",act("mc.take",action("mc.take").args()).code());
    }
    @Test void undeliverableReplyDoesNotSpendTheOneActionAwayBudget() throws Exception {
        r.away(b.helper.owner(),true);
        when(r.server.getPlayerList().getPlayer(b.helper.owner())).thenReturn(null);b.refreshOwner();
        assertNull(b.workRefusal());assertEquals("no_owner_online",act("mc.reply",Map.of("text","Hello")).code());
        var done=new ArrayList<Result>();r.handle(action("mc.take"),done::add);
        assertTrue(done.isEmpty());assertNotNull(b.runner.activeId());b.tickTasks();
        assertEquals("taken",done.getFirst().code());assertEquals(4,f.f.barrel.getItem(0).getCount());
        assertEquals("away_cap",act("mc.take",action("mc.take").args()).code());
        verify(p,never()).sendSystemMessage(any());
    }
    @ParameterizedTest @ValueSource(strings={"kill","kill-release","disconnect","replacement"})
    void menuChoiceRevalidatesAfterAgeProvider(String mode) {
        var menu=f.menu();age.set(()->{
            switch(mode){
                case "kill" -> kill(b.helper.id(),true);
                case "kill-release" -> {kill(b.helper.id(),true);kill(b.helper.id(),false);}
                case "disconnect" -> r.closed(f.session);
                case "replacement" -> r.opened(new Object());
                default -> fail();
            }
        });
        clearInvocations(p);
        menu.clicked(0,0,ContainerInput.PICKUP,p);assertNull(age.get());
        verify(p,never()).getEyePosition();verify(p,never()).getViewVector(anyFloat());
        verify(p,never()).blockPosition();
        verify(r.endpoint,never()).event(eq("menu.chosen"),anyString(),anyMap());
    }
    @ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({
        "heard,kill-release", "clicked,kill-release", "heard,stop", "clicked,stop",
        "heard,replacement", "clicked,replacement", "heard,socket-only", "clicked,socket-only",
        "heard,disconnect", "clicked,disconnect", "heard,unchanged", "clicked,unchanged"
    })
    void ownerInstructionRetainsOriginalSocketAndGenerationAcrossAgeCallback(String input,String mode) {
        r.state.helpers.put(b.helper.id(),b.helper);
        var originalSession=r.connection;long generation=b.generation();
        age.set(()->{
            switch(mode){
                case "kill-release" -> {kill(b.helper.id(),true);kill(b.helper.id(),false);}
                case "stop" -> assertEquals("stopped",stop().code());
                case "replacement" -> r.opened(new Object());
                // Isolate the socket fence independently of opened()'s cancellation.
                case "socket-only" -> r.connection=new Object();
                case "disconnect" -> r.closed(originalSession);
                case "unchanged" -> { }
                default -> fail(mode);
            }
        });
        if(input.equals("heard"))r.heard(p,"Pip, move that block");else r.clicked(p,b.entity);
        assertNull(age.get(),"must reach the real age provider");
        if(mode.equals("unchanged")) {
            assertEquals(generation,b.generation());assertSame(originalSession,r.connection);
            verify(r.endpoint).event(eq("mc."+input),eq(b.helper.id()),argThat(data->data.get("owner_snapshot")!=null));
        } else {
            assertTrue(b.generation()!=generation || r.connection!=originalSession);
            verify(r.endpoint,never()).event(eq("mc."+input),anyString(),anyMap());
        }
    }
    @ParameterizedTest @org.junit.jupiter.params.provider.CsvSource({"heard,null", "clicked,null", "heard,socket", "clicked,socket"})
    void ownerInstructionsWithoutEndpointCustodyDoNotReadGaze(String input,String mode) {
        if(mode.equals("null"))r.closed(f.session);
        else when(r.endpoint.connected(f.session)).thenReturn(false);
        clearInvocations(p);
        if(input.equals("heard"))r.heard(p,"Pip, move that block");else r.clicked(p,b.entity);
        verify(p,never()).getEyePosition();verify(p,never()).getViewVector(anyFloat());
        verify(r.endpoint,never()).event(startsWith("mc."),anyString(),anyMap());
    }
    Map<String,Object> speech(String token){return Map.of("villager","h_villager","player",b.ownerId(),"click",token,"text","Hello");}
    @ParameterizedTest @ValueSource(strings={"private-unload","private-remove","ambient-unload","ambient-remove","private-replace","ambient-replace"})
    void speechCannotEscapeRetiredOrRemovedNpc(String mode) {
        Villager npc=f.villager(false);
        String token=r.villagers.windows.open("h_villager",b.ownerId(),f.session,()->{});
        moderation.set(()->{
            if(mode.endsWith("unload"))r.villagers.unload(npc);
            else if(mode.endsWith("replace"))f.villager(false);
            else when(npc.isRemoved()).thenReturn(true);
        });
        Result result=f.villagerAct(mode.startsWith("private")?"villager.say":"villager.say_local",speech(token));
        assertNull(moderation.get());assertNotEquals("shown",result.code());verify(p,never()).sendSystemMessage(any());
        if(!mode.endsWith("remove"))assertEquals(0,r.villagers.windows.size());
    }
    @Test void retiredNpcTokenCannotBeAnsweredAfterReAdoption() {
        Villager npc=f.villager(false);String token=r.villagers.windows.open("h_villager",b.ownerId(),f.session,()->{});
        r.villagers.unload(npc);f.villager(false);
        assertEquals("too_late",f.villagerAct("villager.say",speech(token)).code());verify(p,never()).sendSystemMessage(any());
    }
    @ParameterizedTest @ValueSource(strings={"unload","remove","replace","opening","world","radius","quit","player-replace"})
    void fallbackRepeatsFullEligibilityAfterModeration(String mode) {
        Villager npc=f.villager(false);AtomicLong clock=new AtomicLong();
        // Force a real scripted timeout without sleeping or invoking a private method.
        try{set(r.villagers,"windows",new FabricVillagerWindows(clock::get,()->"click_timeout",1));}catch(Exception e){throw new AssertionError(e);}
        r.villagers.click(p,InteractionHand.MAIN_HAND,npc);
        moderation.set(()->{
            switch(mode){
                case "unload" -> r.villagers.unload(npc);
                case "remove" -> when(npc.isRemoved()).thenReturn(true);
                case "replace" -> f.villager(false);
                case "opening" -> {try{r.opening(new StagedOpening("list",0,Set.of(UUID.randomUUID())));}catch(Exception e){throw new AssertionError(e);}}
                case "world" -> when(p.level()).thenReturn(mock(ServerLevel.class));
                case "radius" -> when(npc.distanceToSqr(p)).thenReturn(10000.0);
                case "quit" -> when(p.hasDisconnected()).thenReturn(true);
                case "player-replace" -> when(r.server.getPlayerList().getPlayer(p.getUUID())).thenReturn(mock(ServerPlayer.class));
                default -> fail();
            }
        });
        clock.set(1);r.villagers.windows.expire();assertNull(moderation.get());
        verify(p,never()).sendSystemMessage(any());
    }
    @Test void npcRetirementDoesNotRevokeOtherNpcsPendingWindows() {
        AtomicLong clock=new AtomicLong();AtomicInteger token=new AtomicInteger(),shown=new AtomicInteger();
        var windows=new FabricVillagerWindows(clock::get,()->"click_"+token.incrementAndGet(),1);
        String first=windows.open("h_first","p",f.session,()->fail("retired fallback"));
        String second=windows.open("h_second","p",f.session,shown::incrementAndGet);
        windows.cancelVillager("h_first");
        assertFalse(windows.eligible(first,"h_first","p",f.session));
        assertTrue(windows.eligible(second,"h_second","p",f.session));assertEquals(1,windows.size());
        clock.set(1);windows.expire();assertEquals(1,shown.get());assertEquals(0,windows.size());
    }
    @ParameterizedTest @ValueSource(strings={"stop","kill-release"})
    void menuOpenCannotSurviveRevocationDuringModeration(String mode) {
        moderation.set(()->{if(mode.equals("stop"))assertEquals("stopped",stop().code());else{kill(b.helper.id(),true);kill(b.helper.id(),false);}});
        Result result=act("menu.open",Map.of("title","Jobs","items",List.of(Map.of("slot",0,"icon","minecraft:stone","label","Dig","job","dig","params",Map.of()))));
        assertNull(moderation.get());assertEquals("unsupported",result.code());
        verify(p,never()).openMenu(any());assertTrue(r.menus.menus.isEmpty());
    }
    @Test void fallbackStillDeliversAfterSocketLossWhenNpcAndClickerRemainEligible() throws Exception {
        Villager npc=f.villager(false);AtomicLong clock=new AtomicLong();
        set(r.villagers,"windows",new FabricVillagerWindows(clock::get,()->"click_timeout",1));
        r.villagers.click(p,InteractionHand.MAIN_HAND,npc);r.closed(f.session);clock.set(1);r.villagers.windows.expire();
        verify(p).sendSystemMessage(argThat(c->c.getString().contains("Welcome to the village.")));
    }
}
