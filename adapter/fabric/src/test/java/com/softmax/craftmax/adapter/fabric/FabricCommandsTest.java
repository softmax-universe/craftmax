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
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.permissions.PermissionSet;
import net.minecraft.server.players.PlayerList;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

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
        assertEquals(1,execute("dismiss",""));assertEquals(Set.of(foreign.id()),runtime.state.helpers.keySet());
    }
    @Test void spawnCanonicalizesApprovedNameAndPreservesCapacityAndNamePolicy() throws Exception {
        UUID owner=UUID.randomUUID();ServerPlayer player=mock(ServerPlayer.class);when(player.getUUID()).thenReturn(owner);when(source.getPlayer()).thenReturn(player);
        doNothing().when(runtime).spawn(any(),anyString());
        assertEquals(1,execute("spawn","pIP allay"));verify(runtime).spawn(player,"Pip");
        assertEquals(0,execute("spawn","NotApproved"));assertTrue(failure.getLast().contains("not approved"));verify(runtime,never()).spawn(player,"NotApproved");
        runtime.state.helpers.put("h_own",new FabricState.Helper("h_own",owner,"Pip",UUID.randomUUID(),"minecraft:overworld"));
        assertEquals(0,execute("spawn","Dot"));assertTrue(failure.getLast().contains("already has"));verify(runtime,never()).spawn(player,"Dot");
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
}
