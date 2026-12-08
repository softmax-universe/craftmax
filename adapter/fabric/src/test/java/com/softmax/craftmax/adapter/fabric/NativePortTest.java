package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import net.minecraft.SharedConstants;
import net.minecraft.server.Bootstrap;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.*;
import net.minecraft.core.BlockPos;
import net.minecraft.world.entity.EquipmentSlot;
import net.minecraft.world.entity.ai.navigation.PathNavigation;
import net.minecraft.world.entity.animal.allay.Allay;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.entity.BarrelBlockEntity;
import net.minecraft.world.level.border.WorldBorder;
import net.minecraft.world.phys.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Real native block/item/container types on mocked server ports; not physical conformance. */
class NativePortTest {
    @TempDir Path dir;
    FabricRuntime runtime;
    ServerLevel level;
    Allay entity;
    FabricBody body;
    BarrelBlockEntity barrel;
    AtomicReference<ItemStack> hand;
    final BlockPos target=new BlockPos(1,64,0);
    @BeforeAll static void bootstrap() {
        SharedConstants.tryDetectVersion(); Bootstrap.bootStrap();
        var lookup=net.minecraft.data.registries.VanillaRegistries.createWorldLookup();
        net.minecraft.core.registries.BuiltInRegistries.DATA_COMPONENT_INITIALIZERS.build(lookup).forEach(p->p.apply());
    }
    @BeforeEach void setup() throws Exception {
        Path token=dir.resolve("token"); Files.writeString(token,"test-only-token\n");
        Files.setPosixFilePermissions(token,PosixFilePermissions.fromString("rw-------"));
        MinecraftServer server=mock(MinecraftServer.class); when(server.isSameThread()).thenReturn(true);
        Properties config=new Properties(); config.setProperty("port","0");
        runtime=new FabricRuntime(server,dir,config);
        level=mock(ServerLevel.class); when(level.dimension()).thenReturn(Level.OVERWORLD);
        when(level.isInWorldBounds(any())).thenReturn(true); when(level.hasChunkAt(any(BlockPos.class))).thenReturn(true);
        when(level.mayInteract(any(),any())).thenReturn(true);
        WorldBorder border=mock(WorldBorder.class); when(level.getWorldBorder()).thenReturn(border); when(border.isWithinBounds(any(BlockPos.class))).thenReturn(true);
        when(level.getBlockState(any())).thenReturn(Blocks.AIR.defaultBlockState());
        when(level.getBlockState(target.below())).thenReturn(Blocks.STONE.defaultBlockState());
        when(level.clip(any())).thenReturn(BlockHitResult.miss(new net.minecraft.world.phys.Vec3(0,65,0),net.minecraft.core.Direction.UP,target));
        when(level.getEntities(any(net.minecraft.world.entity.Entity.class),any(AABB.class))).thenReturn(List.of());
        when(level.setBlock(any(),any(),anyInt())).thenReturn(true);
        entity=mock(Allay.class); when(entity.level()).thenReturn(level); when(entity.isAlive()).thenReturn(true);
        when(entity.getNavigation()).thenReturn(mock(PathNavigation.class)); when(entity.position()).thenReturn(new net.minecraft.world.phys.Vec3(0,64,0));
        when(entity.getEyePosition()).thenReturn(new net.minecraft.world.phys.Vec3(0,65,0)); when(entity.getBoundingBox()).thenReturn(new AABB(0,64,0,0.5,64.6,0.5));
        hand=new AtomicReference<>(ItemStack.EMPTY); when(entity.getItemBySlot(EquipmentSlot.MAINHAND)).thenAnswer(i->hand.get());
        doAnswer(i->{hand.set(i.getArgument(1));return null;}).when(entity).setItemSlot(eq(EquipmentSlot.MAINHAND),any());
        UUID owner=UUID.randomUUID(); var helper=new FabricState.Helper("h_native",owner,"Pip",UUID.randomUUID(),"minecraft:overworld");
        runtime.state.claim(owner,new FabricState.Claim("minecraft:overworld",0,0));
        body=spy(new FabricBody(runtime,helper,entity)); doReturn(null).when(body).workRefusal();
        ServerPlayer player=mock(ServerPlayer.class); when(player.getMainHandItem()).thenReturn(ItemStack.EMPTY);
        when(player.level()).thenReturn(level);
        var players=mock(net.minecraft.server.players.PlayerList.class); when(server.getPlayerList()).thenReturn(players); when(players.getPlayer(owner)).thenReturn(player);
        doReturn(player).when(body).owner();
        barrel=new BarrelBlockEntity(target,Blocks.BARREL.defaultBlockState());
        when(level.getBlockEntity(target)).thenReturn(barrel); when(level.getBlockState(target)).thenReturn(Blocks.BARREL.defaultBlockState());
    }
    @AfterEach void cleanup() throws Exception { runtime.endpoint.shutdown(); }
    Action action(String op) { return new Action("native",op,"h_native",10,Map.of("x",1,"y",64,"z",0,"item","minecraft:dirt","count",8)); }
    void allowed(boolean allowed) { doReturn(allowed).when(body).useAllowed(any(),any()); }
    @Test void unclaimedTargetsNeverReadContainer() {
        runtime.state.claims.clear();
        assertEquals("not_in_claim",body.check(action("mc.view_container")));
        verify(level,never()).getBlockEntity(any());
    }
    @Test void protectedContainerNeverDisclosesOrMovesItems() {
        barrel.setItem(0,new ItemStack(Blocks.DIRT,12)); allowed(false);
        for(String op:List.of("mc.view_container","mc.take","mc.store")) {
            var result=body.commit(action(op),()->true); assertEquals("not_in_claim",result.code()); assertTrue(result.evidence().isEmpty());
        }
        assertEquals(12,barrel.getItem(0).getCount()); assertTrue(hand.get().isEmpty());
    }
    @Test void takeAndStoreConserveNativeItems() {
        barrel.setItem(0,new ItemStack(Blocks.DIRT,12)); allowed(true);
        assertEquals("taken",body.commit(action("mc.take"),()->true).code());
        assertEquals(4,barrel.getItem(0).getCount()); assertEquals(8,hand.get().getCount());
        assertEquals("stored",body.commit(action("mc.store"),()->true).code());
        assertEquals(12,barrel.getItem(0).getCount()); assertTrue(hand.get().isEmpty());
    }
    @Test void callbackCancellationAndSnapshotMutationFenceTransfers() {
        barrel.setItem(0,new ItemStack(Blocks.DIRT,12));
        doAnswer(i->{barrel.setItem(0,new ItemStack(Blocks.DIRT,9));return true;}).when(body).useAllowed(any(),any());
        assertEquals("interrupted",body.commit(action("mc.take"),()->true).code());
        assertEquals(9,barrel.getItem(0).getCount()); assertTrue(hand.get().isEmpty());
        allowed(true); assertEquals("interrupted",body.commit(action("mc.take"),()->false).code());
        assertEquals(9,barrel.getItem(0).getCount());
    }
    Action place() { return new Action("place","mc.place","h_native",10,Map.of("x",1,"y",64,"z",0,"block","minecraft:dirt","face","top")); }
    @Test void vanillaProtectionDeniesClaimedBlockAndContainerTargets() {
        when(level.mayInteract(body.owner(),target)).thenReturn(false);
        for (String op : List.of("mc.view_container","mc.take","mc.store")) {
            assertEquals("not_in_claim",body.check(action(op)));
            assertEquals("not_in_claim",body.commit(action(op),()->true).code());
        }
        verify(level,never()).getBlockEntity(any());
        when(level.getBlockState(target)).thenReturn(Blocks.DIRT.defaultBlockState());
        assertEquals("not_in_claim",body.check(action("mc.dig"),null));
        assertEquals("interrupted",body.commit(action("mc.dig"),null,()->true).code());
        when(level.getBlockState(target)).thenReturn(Blocks.AIR.defaultBlockState()); hand.set(new ItemStack(Blocks.DIRT,3));
        assertEquals("not_in_claim",body.check(place(),null));
        assertEquals("interrupted",body.commit(place(),null,()->true).code());
        verify(level,never()).setBlock(any(),any(),anyInt()); assertEquals(3,hand.get().getCount());
    }
    @Test void vanillaProtectionAlsoChecksPlacementSupportAndPostCallbackRevocation() {
        when(level.getBlockState(target)).thenReturn(Blocks.AIR.defaultBlockState()); hand.set(new ItemStack(Blocks.DIRT,3));
        when(level.mayInteract(body.owner(),target.below())).thenReturn(false);
        assertEquals("not_in_claim",body.check(place(),null));
        assertEquals("interrupted",body.commit(place(),null,()->true).code());
        when(level.mayInteract(body.owner(),target.below())).thenReturn(true);
        doAnswer(i->{when(level.mayInteract(body.owner(),target.below())).thenReturn(false);return true;}).when(body).useAllowed(any(),any());
        assertEquals("interrupted",body.commit(place(),null,()->true).code());
        verify(level,never()).setBlock(any(),any(),anyInt()); assertEquals(3,hand.get().getCount());
    }
    @Test void nativeProtectionRevokedDuringContainerCallbackCannotDiscloseOrTransfer() {
        barrel.setItem(0,new ItemStack(Blocks.DIRT,12));
        doAnswer(i->{when(level.mayInteract(body.owner(),target)).thenReturn(false);return true;}).when(body).useAllowed(any(),any());
        assertEquals("interrupted",body.commit(action("mc.view_container"),()->true).code());
        assertEquals(12,barrel.getItem(0).getCount()); assertTrue(hand.get().isEmpty());
    }
    @Test void protectedPlacementDoesNotConsumeOrPlace() {
        when(level.getBlockState(target)).thenReturn(Blocks.AIR.defaultBlockState()); hand.set(new ItemStack(Blocks.DIRT,3)); allowed(false);
        assertEquals("interrupted",body.commit(place(),Blocks.AIR.defaultBlockState().toString(),()->true).code());
        verify(level,never()).setBlock(any(),any(),anyInt()); assertEquals(3,hand.get().getCount());
    }
    @Test void placementConsumesExactlyOne() {
        when(level.getBlockState(target)).thenReturn(Blocks.AIR.defaultBlockState()); hand.set(new ItemStack(Blocks.DIRT,3)); allowed(true);
        assertEquals("placed",body.commit(place(),Blocks.AIR.defaultBlockState().toString(),()->true).code());
        verify(level).setBlock(target,Blocks.DIRT.defaultBlockState(),net.minecraft.world.level.block.Block.UPDATE_CLIENTS); assertEquals(2,hand.get().getCount());
    }
    @Test void actualFabricUseVetoProtectsPlacementAndContainerView() {
        net.fabricmc.fabric.api.event.player.UseBlockCallback.EVENT.register((player,world,h,hit)->
            world==level?net.minecraft.world.InteractionResult.FAIL:net.minecraft.world.InteractionResult.PASS);
        doCallRealMethod().when(body).useAllowed(any(),any());
        barrel.setItem(0,new ItemStack(Blocks.DIRT,12));
        assertEquals("not_in_claim",body.commit(action("mc.view_container"),()->true).code());
        when(level.getBlockState(target)).thenReturn(Blocks.AIR.defaultBlockState()); hand.set(new ItemStack(Blocks.DIRT,3));
        assertEquals("interrupted",body.commit(place(),Blocks.AIR.defaultBlockState().toString(),()->true).code());
        verify(level,never()).setBlock(any(),any(),anyInt()); assertEquals(3,hand.get().getCount());
    }
    @Test void actualFabricBreakVetoDoesNotDig() {
        net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents.BEFORE.register((world,player,p,s,be)->world!=level);
        when(level.getBlockState(target)).thenReturn(Blocks.DIRT.defaultBlockState());
        assertEquals("interrupted",body.commit(action("mc.dig"),Blocks.DIRT.defaultBlockState().toString(),()->true).code());
        verify(level,never()).setBlock(any(),any(),anyInt()); assertTrue(hand.get().isEmpty());
    }
    @Test void disconnectCancelsPendingNativeTransferWithoutReplayAndKillPersists() throws Exception {
        var queue=new java.util.concurrent.LinkedBlockingQueue<Runnable>();
        doAnswer(i->{queue.add(i.getArgument(0));return null;}).when(runtime.server).execute(any(Runnable.class));
        runtime.endpoint.start();
        long until=System.nanoTime()+java.util.concurrent.TimeUnit.SECONDS.toNanos(5);
        while(runtime.endpoint.getPort()==0 && System.nanoTime()<until) Thread.sleep(10);
        var messages=new java.util.concurrent.LinkedBlockingQueue<String>();
        var client=new org.java_websocket.client.WebSocketClient(java.net.URI.create("ws://127.0.0.1:"+runtime.endpoint.getPort())) {
            public void onOpen(org.java_websocket.handshake.ServerHandshake h) {}
            public void onMessage(String text) {messages.add(text);}
            public void onClose(int code,String reason,boolean remote) {}
            public void onError(Exception e) {}
        };
        assertTrue(client.connectBlocking(5,java.util.concurrent.TimeUnit.SECONDS));
        try {
            client.send("{\"jsonrpc\":\"2.0\",\"id\":\"hello\",\"method\":\"hello\",\"params\":{\"version\":\"0.1\",\"token\":\"test-only-token\"}}");
            assertNotNull(messages.poll(5,java.util.concurrent.TimeUnit.SECONDS));
            Runnable activate=queue.poll(5,java.util.concurrent.TimeUnit.SECONDS); assertNotNull(activate); activate.run();
            doCallRealMethod().when(body).workRefusal(); assertNull(body.workRefusal());
            runtime.bodies.put(body.helper.id(),body); barrel.setItem(0,new ItemStack(Blocks.DIRT,12)); allowed(true);
            runtime.kill(body.helper.id(),true); assertEquals("killed",body.workRefusal());
            assertTrue(new FabricState(dir).kills.killed(body.helper.id()));
            doReturn(Map.of()).when(body).state(); runtime.kill(body.helper.id(),false); assertNull(body.workRefusal());
            var results=new ArrayList<Result>(); body.runner.submit(action("mc.take"),results::add); assertNotNull(body.runner.activeId());
            client.closeBlocking();
            Runnable closed=queue.poll(5,java.util.concurrent.TimeUnit.SECONDS); assertNotNull(closed);
            // Transport close has enqueued cancellation; deliberately hold the server callback.
            assertEquals("disconnected",body.workRefusal()); body.runner.tick();
            assertNull(body.runner.activeId()); assertEquals(1,results.size()); assertEquals("cancelled",results.getFirst().status());
            assertEquals(12,barrel.getItem(0).getCount()); assertTrue(hand.get().isEmpty());
            closed.run(); Runnable work; while((work=queue.poll())!=null) work.run();
            body.runner.tick(); assertEquals(1,results.size()); assertEquals(12,barrel.getItem(0).getCount());
        } finally {client.closeBlocking();}
    }
    @Test void nativePointedOwnerChatSerializesAgainstHeardSchema() {
        ServerPlayer player=body.owner(); when(player.getUUID()).thenReturn(body.helper.owner()); when(player.blockPosition()).thenReturn(target);
        when(player.pick(6,0,false)).thenReturn(new BlockHitResult(new net.minecraft.world.phys.Vec3(1,64,0),net.minecraft.core.Direction.UP,target,false));
        FabricRuntime observed=spy(runtime); observed.bodies.put(body.helper.id(),body);
        var schemas=com.softmax.craftmax.adapter.wire.Schemas.load(); var codec=new com.softmax.craftmax.adapter.wire.Codec(schemas);
        var emitted=new ArrayList<com.fasterxml.jackson.databind.JsonNode>();
        doAnswer(i->{ emitted.add(codec.event(i.getArgument(0),1,1,body.helper.id(),i.getArgument(2))); return null; }).when(observed).emit(eq("mc.heard"),eq(body),anyMap());
        observed.heard(player,"Pip, move that block"); assertEquals(1,emitted.size());
        var params=emitted.getFirst().path("params");
        assertTrue(schemas.validate("events/mc.heard.json",params).isEmpty(),params.toString());
        assertEquals(1,params.at("/data/looking_at/x").asInt()); assertFalse(params.at("/data/looking_at").has("pos"));
    }
    @Test void nativeThreadGuardRejectsOffThreadMutation() {
        when(runtime.server.isSameThread()).thenReturn(false);
        assertThrows(IllegalStateException.class,()->body.commit(action("mc.take"),()->true));
    }
}
