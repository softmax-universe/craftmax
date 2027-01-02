package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.mojang.brigadier.CommandDispatcher;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.permissions.PermissionSet;
import net.minecraft.server.players.PlayerList;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.border.WorldBorder;
import net.minecraft.world.phys.AABB;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

// behavior: helpers.names-unique-per-owner
// behavior: helpers.fabric-staff-kill-by-name
// behavior: helpers.fabric-refusals-name-choices
class FabricCommandsTest {
    @TempDir Path dir;
    MinecraftServer server;
    CommandSourceStack source;
    FabricRuntime runtime;
    PlayerList players;
    PermissionSet permissions;
    final List<String> success=new ArrayList<>(), failure=new ArrayList<>();
    @BeforeAll static void bootstrap() {
        net.minecraft.SharedConstants.tryDetectVersion();net.minecraft.server.Bootstrap.bootStrap();
    }
    @BeforeEach void setup() throws Exception {
        Files.writeString(dir.resolve("token"),"test-only-token\n");
        Files.setPosixFilePermissions(dir.resolve("token"),PosixFilePermissions.fromString("rw-------"));
        server=mock(MinecraftServer.class);when(server.isSameThread()).thenReturn(true);
        players=mock(PlayerList.class);when(server.getPlayerList()).thenReturn(players);
        Properties config=new Properties();config.setProperty("port","0");runtime=spy(new FabricRuntime(server,dir,config));
        source=mock(CommandSourceStack.class);when(source.getServer()).thenReturn(server);
        permissions=mock(PermissionSet.class);when(permissions.hasPermission(any())).thenReturn(true);when(source.permissions()).thenReturn(permissions);
        doAnswer(i->{Supplier<Component> message=i.getArgument(0);success.add(message.get().getString());return null;}).when(source).sendSuccess(any(),eq(false));
        doAnswer(i->{failure.add(((Component)i.getArgument(0)).getString());return null;}).when(source).sendFailure(any());
    }
    @AfterEach void close() throws Exception {runtime.endpoint.shutdown();}
    int execute(String op,String args) {return FabricCommands.execute(source,op,args,()->runtime);}
    @Test void helpAdvertisesBothHelperKindsAndAwayOptionsForPlayersAndStaff() throws Exception {
        var player=mock(ServerPlayer.class);
        when(player.getUUID()).thenReturn(UUID.randomUUID());
        when(source.getPlayer()).thenReturn(player);
        var dispatcher=new CommandDispatcher<CommandSourceStack>();
        FabricCommands.register(dispatcher,()->runtime);
        for(boolean staff:List.of(false,true)) {
            when(permissions.hasPermission(any())).thenReturn(staff);
            for(String command:List.of("helper","helper help")) {
                assertEquals(1,dispatcher.execute(command,source));
                String help=success.getLast();
                assertTrue(help.contains("spawn [name] [allay|golem]"),help);
                assertTrue(help.contains("away on|off"),help);
                assertEquals(staff,help.contains(" | open "),help);
            }
        }
        assertTrue(failure.isEmpty());
    }
    @Test void openingNamesUuidsStatusValidationAndSynchronousSourceOutput() throws Exception {
        UUID owner=UUID.randomUUID();ServerPlayer player=mock(ServerPlayer.class);when(player.getUUID()).thenReturn(owner);when(players.getPlayerByName("Owner")).thenReturn(player);
        assertEquals(1,execute("open","list Owner"));assertEquals(Set.of(owner),runtime.state.opening.owners());
        assertTrue(success.getLast().startsWith("helper: opening list"));assertTrue(new FabricState(dir).opening.allows(owner));
        assertEquals(1,execute("open","status"));assertTrue(success.getLast().contains(owner.toString()));
        for(String bad:List.of("share -1","share 101","share potato","all extra","list","list Owner missing-player","list 1-1-1-1-1")) {
            assertEquals(0,execute("open",bad),bad);assertTrue(failure.getLast().contains("invalid opening"),bad);
            assertEquals(Set.of(owner),runtime.state.opening.owners(),"failed list must not partially commit");
        }
        assertEquals(1,execute("open","share 42"));assertEquals("helper: opening share 42",success.getLast());
        assertEquals(1,execute("open","list "+owner));assertEquals(Set.of(owner),runtime.state.opening.owners());
        verify(server,never()).execute(any(Runnable.class));
    }
    @Test void classAcceptsOnlineNameOrCanonicalUuidAndPersistsBeforeReply() throws Exception {
        UUID owner=UUID.randomUUID();ServerPlayer player=mock(ServerPlayer.class);when(player.getUUID()).thenReturn(owner);when(players.getPlayerByName("Owner")).thenReturn(player);
        assertEquals(1,execute("class","Owner adult"));assertEquals("adult",new FabricState(dir).dataClass(owner));assertEquals("helper: class adult",success.getLast());
        assertEquals(1,execute("class",owner+" minor"));assertEquals("minor",new FabricState(dir).dataClass(owner));
        assertEquals(0,execute("class","1-1-1-1-1 adult"));assertEquals("minor",runtime.state.dataClass(owner));
    }
    @Test void staffChatCommandsParseButFailClosedWithOperatorOnlyResponse() throws Exception {
        when(permissions.hasPermission(any())).thenReturn(false);
        CommandDispatcher<CommandSourceStack> dispatcher=new CommandDispatcher<>();FabricCommands.register(dispatcher,()->runtime);
        for(String command:List.of("helper open none","helper class Owner adult","helper kill all","helper release all")) {
            assertEquals(0,dispatcher.execute(command,source));assertEquals("helper: operator only",failure.getLast());
        }
        assertEquals("all",runtime.state.opening.mode());assertFalse(runtime.state.kills.global());assertTrue(runtime.state.classes.isEmpty());
    }
    @Test void bareDismissIsOwnerScopedAndCanRetireUnloadedRecords() throws Exception {
        UUID owner=UUID.randomUUID(),other=UUID.randomUUID();ServerPlayer player=mock(ServerPlayer.class);when(player.getUUID()).thenReturn(owner);when(source.getPlayer()).thenReturn(player);
        var own=new FabricState.Helper("h_own",owner,"Pip",UUID.randomUUID(),"minecraft:overworld");
        var foreign=new FabricState.Helper("h_foreign",other,"Dot",UUID.randomUUID(),"minecraft:overworld");
        runtime.state.helpers.put(own.id(),own);runtime.state.helpers.put(foreign.id(),foreign);runtime.state.save();
        assertEquals(0,execute("dismiss","Dot"));assertTrue(runtime.state.helpers.containsKey(foreign.id()));
        assertEquals(1,execute("dismiss",""));assertEquals("helper: dismissed",success.getLast());
        assertEquals(Set.of(foreign.id()),new FabricState(dir).helpers.keySet());
        assertEquals(0,execute("dismiss",""));assertEquals("helper: you have no helper to dismiss",failure.getLast());
        assertEquals(1,success.size());assertEquals(Set.of(foreign.id()),runtime.state.helpers.keySet());
    }
    @Test void bareDismissWithSeveralHelpersListsOnlyTheOwnersNames() throws Exception {
        UUID owner=UUID.randomUUID();ServerPlayer player=mock(ServerPlayer.class);when(player.getUUID()).thenReturn(owner);when(source.getPlayer()).thenReturn(player);
        rememberHelper(owner,"Pip","allay");rememberHelper(UUID.randomUUID(),"Zip","golem");rememberHelper(owner,"Dot","golem");
        assertEquals(0,execute("dismiss",""));
        assertEquals("helper: use /helper dismiss <name>; you have several helpers: Pip, Dot",failure.getLast());
        assertTrue(success.isEmpty());assertEquals(3,new FabricState(dir).helpers.size());
    }
    @Test void refusedNameListsTheApprovedNamesThisOwnerDoesNotUse() throws Exception {
        configureHelperCap("4");UUID owner=UUID.randomUUID();ServerPlayer player=mock(ServerPlayer.class);
        when(player.getUUID()).thenReturn(owner);when(source.getPlayer()).thenReturn(player);
        rememberHelper(owner,"Pip","allay");rememberHelper(UUID.randomUUID(),"Dot","allay");
        for(String refused:List.of("Steve","golem")) {
            assertEquals(0,execute("spawn",refused));
            assertEquals("helper: name not approved; free names: Dot, Zip",failure.getLast());
        }
        rememberHelper(owner,"Dot","golem");rememberHelper(owner,"Zip","allay");
        assertEquals(0,execute("spawn","Steve"));
        assertEquals("helper: you already use every approved name; dismiss a helper first",failure.getLast());
        verify(runtime,never()).spawn(any(),anyString());assertEquals(4,runtime.state.helpers.size());
    }
    @Test void spawnCanonicalizesApprovedNameAndPreservesCapacityAndNamePolicy() throws Exception {
        UUID owner=UUID.randomUUID();ServerPlayer player=mock(ServerPlayer.class);when(player.getUUID()).thenReturn(owner);when(source.getPlayer()).thenReturn(player);
        doNothing().when(runtime).spawn(any(),anyString());
        assertEquals(1,execute("spawn","pIP allay"));verify(runtime).spawn(player,"Pip");
        assertEquals(0,execute("spawn","NotApproved"));assertTrue(failure.getLast().contains("not approved"));verify(runtime,never()).spawn(player,"NotApproved");
        runtime.state.helpers.put("h_own",new FabricState.Helper("h_own",owner,"Pip",UUID.randomUUID(),"minecraft:overworld"));
        assertEquals(0,execute("spawn","Dot"));assertTrue(failure.getLast().contains("already has"),failure.getLast());verify(runtime,never()).spawn(player,"Dot");
    }
    @Test void flightdeckSpawnUsesPinnedOnlineOwnerAndNativeCapacity() throws Exception {
        var player=mock(ServerPlayer.class);var owner=UUID.randomUUID();
        when(player.getUUID()).thenReturn(owner);
        when(players.getPlayers()).thenReturn(List.of(player));
        String args=runtime.state.playerId(owner)+" h_anchor golem dot";
        assertEquals(0,execute("spawn-for",args));

        runtime.endpoint.shutdown();
        var config=new Properties();
        config.setProperty("port","0");config.setProperty("flightdeck-spawn","true");
        runtime=spy(new FabricRuntime(server,dir,config));
        var anchor=rememberHelper(owner,"Pip","allay");
        var session=new com.softmax.craftmax.adapter.core.Session(runtime);
        var level=mock(net.minecraft.server.level.ServerLevel.class);
        when(player.level()).thenReturn(level);
        when(level.dimension()).thenReturn(net.minecraft.world.level.Level.OVERWORLD);
        when(players.getPlayer(owner)).thenReturn(player);
        var entity=mock(net.minecraft.world.entity.Mob.class);
        when(entity.level()).thenReturn(level);
        when(entity.getNavigation()).thenReturn(mock(net.minecraft.world.entity.ai.navigation.PathNavigation.class));
        var firstBody=new FabricBody(runtime,anchor,entity);
        String epoch=firstBody.presenceEpoch;
        attachSession(session);
        runtime.bodies.put(anchor.id(),firstBody);
        String prefix=runtime.state.playerId(owner)+" "+anchor.id()+" "+session.nonce()+" ";
        args=prefix+epoch+" golem dot";
        assertEquals(0,execute("spawn-for",args));
        assertTrue(failure.getLast().contains("already has"),failure.getLast());
        assertEquals(0,execute("spawn-for","p_other "+anchor.id()+" "+session.nonce()+" "+epoch+" golem Dot"));
        assertEquals(0,execute("spawn-for",runtime.state.playerId(owner)+" h_foreign "+session.nonce()+" "+epoch+" golem Dot"));
        assertEquals(0,execute("spawn-for",args+";stop"));
        assertEquals(0,execute("spawn-for",prefix+epoch+" villager Dot"));
        when(source.getEntity()).thenReturn(player);
        assertEquals(0,execute("spawn-for",args));
        when(source.getEntity()).thenReturn(null);
        when(permissions.hasPermission(net.minecraft.server.permissions.Permissions.COMMANDS_OWNER)).thenReturn(false);
        assertEquals(0,execute("spawn-for",args));
        when(permissions.hasPermission(net.minecraft.server.permissions.Permissions.COMMANDS_OWNER)).thenReturn(true);

        config.setProperty("max-helpers-per-owner","2");
        runtime=spy(new FabricRuntime(server,dir,config));
        session=new com.softmax.craftmax.adapter.core.Session(runtime);
        var endpoint=attachSession(session);
        prefix=runtime.state.playerId(owner)+" "+anchor.id()+" "+session.nonce()+" ";
        args=prefix+epoch+" golem dot";
        var dispatcher=new CommandDispatcher<CommandSourceStack>();
        FabricCommands.register(dispatcher,()->runtime);
        assertEquals(0,dispatcher.execute("helper spawn-for "+args,source),"persisted anchor without live presence must fail");
        var live=new FabricBody(runtime,anchor,entity);
        live.presenceEpoch=epoch;
        runtime.bodies.put(anchor.id(),live);
        assertEquals(0,execute("spawn-for",runtime.state.playerId(owner)+" "+anchor.id()+" "+UUID.randomUUID()+" "+epoch+" golem Dot"));
        when(endpoint.connected(session)).thenReturn(false);
        assertEquals(0,execute("spawn-for",args));
        when(endpoint.connected(session)).thenReturn(true);
        String rejoined=UUID.randomUUID().toString();
        live.presenceEpoch=rejoined;
        assertEquals(0,execute("spawn-for",args));
        verify(runtime,never()).spawn(any(),anyString(),anyString(),any());
        assertEquals(Set.of(anchor.id()),new FabricState(dir).helpers.keySet());

        // A host claim callback can revoke the anchor after command admission.
        doAnswer(call->{live.presenceEpoch=epoch;return true;}).when(runtime).claimed(eq(owner),anyString(),any());
        assertEquals(0,execute("spawn-for",prefix+rejoined+" golem Dot"));
        assertEquals("helper: spawn unavailable",failure.getLast());
        verify(level,never()).addFreshEntity(any());
        assertEquals(Set.of(anchor.id()),new FabricState(dir).helpers.keySet());

        doReturn("h_fixture").when(runtime).spawn(eq(player),eq("Dot"),eq("golem"),any());
        assertEquals(1,dispatcher.execute("helper spawn-for "+args,source));
        assertEquals("helper: spawned h_fixture",success.getLast());
        when(players.getPlayers()).thenReturn(List.of());
        assertEquals(0,dispatcher.execute("helper spawn-for "+args,source));
    }

    @Test void flightdeckSpawnRollsBackWhenSessionChangesDuringSave() throws Exception {
        runtime.endpoint.shutdown();
        var config=new Properties();
        config.setProperty("port","0");
        config.setProperty("flightdeck-spawn","true");
        config.setProperty("max-helpers-per-owner","2");
        runtime=new FabricRuntime(server,dir,config);

        UUID owner=UUID.randomUUID();
        var player=mock(ServerPlayer.class);
        var level=mock(ServerLevel.class);
        when(player.getUUID()).thenReturn(owner);
        when(player.level()).thenReturn(level);
        when(players.getPlayers()).thenReturn(List.of(player));
        when(players.getPlayer(owner)).thenReturn(player);
        when(level.dimension()).thenReturn(Level.OVERWORLD);
        when(level.enabledFeatures()).thenReturn(net.minecraft.world.flag.FeatureFlags.DEFAULT_FLAGS);
        when(level.getServer()).thenReturn(server);
        when(server.debugSubscribers()).thenReturn(mock(net.minecraft.util.debug.ServerDebugSubscribers.class));
        when(level.isInWorldBounds(any(BlockPos.class))).thenReturn(true);
        when(level.hasChunkAt(any(BlockPos.class))).thenReturn(true);
        var border=mock(WorldBorder.class);
        when(level.getWorldBorder()).thenReturn(border);
        when(border.isWithinBounds(any(BlockPos.class))).thenReturn(true);
        when(level.noCollision(any(),any(AABB.class))).thenReturn(true);

        var anchor=rememberHelper(owner,"Pip","allay");
        var entity=mock(net.minecraft.world.entity.Mob.class);
        when(entity.level()).thenReturn(level);
        when(entity.getNavigation()).thenReturn(mock(net.minecraft.world.entity.ai.navigation.PathNavigation.class));
        var body=new FabricBody(runtime,anchor,entity);
        runtime.bodies.put(anchor.id(),body);
        var session=new com.softmax.craftmax.adapter.core.Session(runtime);
        var replacement=new com.softmax.craftmax.adapter.core.Session(runtime);
        var endpoint=attachSession(session);
        when(endpoint.connected(replacement)).thenReturn(true);
        String args=runtime.state.playerId(owner)+" "+anchor.id()+" "+session.nonce()+" "+body.presenceEpoch+" golem Dot";

        Path stateFile=dir.resolve("state.json");
        try (var writes=mockStatic(FabricState.class,CALLS_REAL_METHODS)) {
            writes.when(()->FabricState.atomic(eq(stateFile),any(byte[].class))).thenAnswer(call->{
                call.callRealMethod();
                if(runtime.connection==session) {
                    assertEquals(2,new FabricState(dir).helpers.size());
                    runtime.connection=replacement;
                }
                return null;
            });
            assertEquals(0,execute("spawn-for",args));
            assertEquals("helper: spawn unavailable",failure.getLast());
            writes.verify(()->FabricState.atomic(eq(stateFile),any(byte[].class)),times(2));
        }
        assertSame(replacement,runtime.connection);
        assertTrue(success.isEmpty());
        verify(level,never()).addFreshEntity(any());
        verify(endpoint,never()).event(eq("body.appeared"),anyString(),anyMap());
        assertEquals(Set.of(anchor.id()),runtime.bodies.keySet());
        assertEquals(Set.of(anchor.id()),runtime.state.helpers.keySet());
        assertEquals(Set.of(anchor.id()),new FabricState(dir).helpers.keySet());
    }

    private com.softmax.craftmax.adapter.wire.Endpoint attachSession(com.softmax.craftmax.adapter.core.Session session) throws Exception {
        runtime.endpoint.shutdown();
        var endpoint=mock(com.softmax.craftmax.adapter.wire.Endpoint.class);
        doCallRealMethod().when(endpoint).connected(any(),anyString());
        when(endpoint.connected(session)).thenReturn(true);
        var field=FabricRuntime.class.getDeclaredField("endpoint");
        field.setAccessible(true);
        field.set(runtime,endpoint);
        runtime.connection=session;
        return endpoint;
    }

    @Test void offThreadExecutionWaitsForServerThreadAndResponseBeforeReturning() throws Exception {
        Thread testThread=Thread.currentThread();when(server.isSameThread()).thenAnswer(i->Thread.currentThread()==testThread);
        AtomicReference<Runnable> queued=new AtomicReference<>();CountDownLatch enqueued=new CountDownLatch(1);
        doAnswer(i->{queued.set(i.getArgument(0));enqueued.countDown();return null;}).when(server).execute(any(Runnable.class));
        CompletableFuture<Integer> reply=CompletableFuture.supplyAsync(()->execute("open","none"));
        assertTrue(enqueued.await(5,TimeUnit.SECONDS));assertFalse(reply.isDone());assertTrue(success.isEmpty());assertEquals("all",runtime.state.opening.mode());
        queued.get().run();assertEquals(1,reply.get(5,TimeUnit.SECONDS));assertEquals("helper: opening none",success.getLast());
        assertEquals("none",new FabricState(dir).opening.mode());
    }
    void configureHelperCap(String cap) throws Exception {
        runtime.endpoint.shutdown();
        Files.writeString(dir.resolve("adapter.properties"),"port=0\nmax-helpers-per-owner="+cap+"\n");
        Properties config=new Properties();
        try(var in=Files.newInputStream(dir.resolve("adapter.properties"))) {config.load(in);}
        runtime=spy(new FabricRuntime(server,dir,config));
    }
    FabricState.Helper rememberHelper(UUID owner,String name,String kind) throws Exception {
        String id="h_"+UUID.randomUUID().toString().replace("-","");
        var helper=new FabricState.Helper(id,owner,name,UUID.randomUUID(),"minecraft:overworld",kind);
        runtime.state.helpers.put(id,helper);runtime.state.save();return helper;
    }
    @Test void omittedCapDefaultsToOneAndNativeSpawnCannotBypassIt() throws Exception {
        assertEquals(1,runtime.maxHelpersPerOwner);
        UUID owner=UUID.randomUUID();rememberHelper(owner,"Pip","allay");
        ServerPlayer player=mock(ServerPlayer.class);when(player.getUUID()).thenReturn(owner);
        for(String kind:List.of("allay","golem")) {
            var refusal=assertThrows(IllegalArgumentException.class,()->runtime.spawn(player,"Dot",kind));
            assertTrue(refusal.getMessage().contains("limit 1"));
            assertTrue(refusal.getMessage().contains("/helper dismiss <name>"));
        }
        verify(player,never()).level();
    }
    @Test void configuredCapAdmitsSecondHelperOfEitherKindButRejectsThird() throws Exception {
        configureHelperCap("2");assertEquals(2,runtime.maxHelpersPerOwner);
        UUID owner=UUID.randomUUID();ServerPlayer player=mock(ServerPlayer.class);
        when(player.getUUID()).thenReturn(owner);when(source.getPlayer()).thenReturn(player);
        rememberHelper(owner,"Pip","allay");
        rememberHelper(UUID.randomUUID(),"Zip","golem"); // Another owner's slot never counts.
        doNothing().when(runtime).spawn(any(),anyString());
        doReturn("h_fixture").when(runtime).spawn(any(),anyString(),anyString());
        assertEquals(1,execute("spawn","dot allay"));verify(runtime).spawn(player,"Dot");
        assertEquals(1,execute("spawn","dot golem"));verify(runtime).spawn(player,"Dot","golem");
        rememberHelper(owner,"Dot","golem");
        assertEquals(0,execute("spawn","Zip"));assertTrue(failure.getLast().contains("limit 2"));
        verify(runtime,never()).spawn(player,"Zip");
        var refusal=assertThrows(IllegalArgumentException.class,()->runtime.checkHelperCapacity(owner));
        assertTrue(refusal.getMessage().contains("limit 2"));
    }
    @Test void restartCountsUnloadedHelpersAndDismissalReleasesExactlyOneSlot() throws Exception {
        configureHelperCap("2");UUID owner=UUID.randomUUID();
        var pip=rememberHelper(owner,"Pip","allay");rememberHelper(owner,"Dot","golem");
        configureHelperCap("2");assertTrue(runtime.bodies.isEmpty());
        assertThrows(IllegalArgumentException.class,()->runtime.checkHelperCapacity(owner));
        runtime.dismiss(pip);assertDoesNotThrow(()->runtime.checkHelperCapacity(owner));
        assertEquals(1,new FabricState(dir).helpers.size());
        configureHelperCap("1");assertEquals(1,runtime.state.helpers.size());
        assertThrows(IllegalArgumentException.class,()->runtime.checkHelperCapacity(owner));
    }
    @Test void loweringCapRetainsEveryExistingHelperButBlocksNewSpawns() throws Exception {
        UUID owner=UUID.randomUUID();rememberHelper(owner,"Pip","allay");rememberHelper(owner,"Dot","golem");
        configureHelperCap("1");assertEquals(2,runtime.state.helpers.size());
        assertThrows(IllegalArgumentException.class,()->runtime.checkHelperCapacity(owner));
        assertEquals(2,new FabricState(dir).helpers.size());
    }
    @Test void bareSpawnsTakeUnusedNamesAndDuplicatesAreRefused() throws Exception {
        configureHelperCap("4");UUID owner=UUID.randomUUID();ServerPlayer player=mock(ServerPlayer.class);
        when(player.getUUID()).thenReturn(owner);when(source.getPlayer()).thenReturn(player);
        rememberHelper(UUID.randomUUID(),"Pip","allay"); // Another owner's names never count.
        doAnswer(i->{rememberHelper(owner,i.getArgument(1),"allay");return null;}).when(runtime).spawn(any(),anyString());
        assertEquals(1,execute("spawn",""));assertEquals("helper: spawned [AI] Pip",success.getLast());
        assertEquals(1,execute("spawn",""));assertEquals("helper: spawned [AI] Dot",success.getLast());
        assertEquals(0,execute("spawn","pIP"));
        assertEquals("helper: you already have a helper named Pip; choose another name or dismiss it first",failure.getLast());
        assertEquals(1,execute("spawn",""));assertEquals("helper: spawned [AI] Zip",success.getLast());
        assertEquals(0,execute("spawn",""));
        assertEquals("helper: you already use every approved name; dismiss a helper first",failure.getLast());
        assertEquals(4,runtime.state.helpers.size());
    }
    @Test void staffKillAndReleaseByNameActOnEveryMatchWhileDismissStaysUnambiguous() throws Exception {
        UUID owner=UUID.randomUUID();ServerPlayer player=mock(ServerPlayer.class);
        when(player.getUUID()).thenReturn(owner);when(source.getPlayer()).thenReturn(player);
        var mine=rememberHelper(owner,"Pip","allay");var theirs=rememberHelper(UUID.randomUUID(),"Pip","allay");
        var other=rememberHelper(owner,"Dot","allay");
        assertEquals(1,execute("kill","pip"));
        var saved=new FabricState(dir);
        assertTrue(saved.kills.killed(mine.id()));assertTrue(saved.kills.killed(theirs.id()));assertFalse(saved.kills.killed(other.id()));
        assertEquals(1,execute("release","Pip"));
        saved=new FabricState(dir);assertFalse(saved.kills.killed(mine.id()));assertFalse(saved.kills.killed(theirs.id()));
        assertEquals(0,execute("kill","Zip"));assertEquals("unknown helper",failure.getLast());
        var twin=rememberHelper(owner,"Pip","allay");
        assertEquals(0,execute("dismiss","Pip"));
        assertTrue(failure.getLast().contains(mine.id()) && failure.getLast().contains(twin.id()),failure.getLast());
        assertFalse(failure.getLast().contains(theirs.id()));assertEquals(4,runtime.state.helpers.size());
        assertEquals(1,execute("dismiss",twin.id()));assertEquals(3,runtime.state.helpers.size());
    }
    @Test void invalidHelperCapsFailStartupClosed() {
        for(String cap:List.of("0","-1","","two","1.5","2147483648")) {
            Properties config=new Properties();config.setProperty("max-helpers-per-owner",cap);
            var refusal=assertThrows(java.io.IOException.class,()->new FabricRuntime(server,dir,config),cap);
            assertTrue(refusal.getMessage().contains("max-helpers-per-owner"),cap);
        }
    }
    @Test void capsAboveTwoAreSupported() throws Exception {
        configureHelperCap("3");UUID owner=UUID.randomUUID();
        rememberHelper(owner,"Pip","allay");rememberHelper(owner,"Dot","golem");
        assertDoesNotThrow(()->runtime.checkHelperCapacity(owner));
        rememberHelper(owner,"Zip","allay");
        assertThrows(IllegalArgumentException.class,()->runtime.checkHelperCapacity(owner));
    }
}
