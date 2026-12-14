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
    Properties config=new Properties();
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
        config.setProperty("port","0"); config.setProperty("enforce-claims","true");
        runtime=new FabricRuntime(server,dir,config);
        level=mock(ServerLevel.class); when(level.dimension()).thenReturn(Level.OVERWORLD);
        when(level.isInWorldBounds(any())).thenReturn(true); when(level.hasChunkAt(any(BlockPos.class))).thenReturn(true);
        when(level.mayInteract(any(),any())).thenReturn(true);
        WorldBorder border=mock(WorldBorder.class); when(level.getWorldBorder()).thenReturn(border); when(border.isWithinBounds(any(BlockPos.class))).thenReturn(true);
        when(level.getBlockState(any())).thenReturn(Blocks.AIR.defaultBlockState());
        var chunks=mock(ServerChunkCache.class);when(level.getChunkSource()).thenReturn(chunks);
        var chunk=mock(net.minecraft.world.level.chunk.LevelChunk.class);
        when(chunks.getChunkNow(anyInt(),anyInt())).thenReturn(chunk);
        when(chunk.getBlockState(any())).thenAnswer(i->level.getBlockState(i.getArgument(0)));
        when(chunk.getBlockEntities()).thenReturn(Map.of());
        when(level.getBlockState(target.below())).thenReturn(Blocks.STONE.defaultBlockState());
        when(level.clip(any())).thenReturn(BlockHitResult.miss(new net.minecraft.world.phys.Vec3(0,65,0),net.minecraft.core.Direction.UP,target));
        when(level.getEntities(any(net.minecraft.world.entity.Entity.class),any(AABB.class))).thenReturn(List.of());
        when(level.setBlock(any(),any(),anyInt())).thenReturn(true);
        entity=mock(Allay.class); when(entity.level()).thenReturn(level); when(entity.isAlive()).thenReturn(true);
        when(entity.blockPosition()).thenReturn(new BlockPos(0,64,0));
        when(entity.getNavigation()).thenReturn(mock(PathNavigation.class)); when(entity.position()).thenReturn(new net.minecraft.world.phys.Vec3(0,64,0));
        when(entity.getEyePosition()).thenReturn(new net.minecraft.world.phys.Vec3(0,65,0)); when(entity.getBoundingBox()).thenReturn(new AABB(0,64,0,0.5,64.6,0.5));
        hand=new AtomicReference<>(ItemStack.EMPTY); when(entity.getItemBySlot(EquipmentSlot.MAINHAND)).thenAnswer(i->hand.get());
        doAnswer(i->{hand.set(i.getArgument(1));return null;}).when(entity).setItemSlot(eq(EquipmentSlot.MAINHAND),any());
        UUID owner=UUID.randomUUID(); var helper=new FabricState.Helper("h_native",owner,"Pip",UUID.randomUUID(),"minecraft:overworld");
        runtime.state.claim(owner,new FabricState.Claim("minecraft:overworld",0,0));
        body=spy(new FabricBody(runtime,helper,entity)); doReturn(null).when(body).workRefusal();
        ServerPlayer player=mock(ServerPlayer.class); when(player.gameMode()).thenReturn(net.minecraft.world.level.GameType.SURVIVAL); when(player.getMainHandItem()).thenReturn(ItemStack.EMPTY);
        when(player.level()).thenReturn(level); when(player.getEyePosition()).thenReturn(new net.minecraft.world.phys.Vec3(3,65,0));
        when(player.getViewVector(1)).thenReturn(new net.minecraft.world.phys.Vec3(-1,0,0));
        when(player.position()).thenReturn(new net.minecraft.world.phys.Vec3(3,64,0));
        when(player.getX()).thenReturn(3.0);when(player.getY()).thenReturn(64.0);when(player.getZ()).thenReturn(0.0);
        when(player.getBoundingBox()).thenReturn(new AABB(2.7,64,-.3,3.3,65.8,.3));
        var players=mock(net.minecraft.server.players.PlayerList.class); when(server.getPlayerList()).thenReturn(players); when(players.getPlayer(owner)).thenReturn(player);
        doReturn(player).when(body).owner();
        barrel=new BarrelBlockEntity(target,Blocks.BARREL.defaultBlockState());
        when(level.getBlockEntity(target)).thenReturn(barrel); when(level.getBlockState(target)).thenReturn(Blocks.BARREL.defaultBlockState());
    }
    @AfterEach void cleanup() throws Exception { runtime.endpoint.shutdown(); }
    Action action(String op) { return new Action("native",op,"h_native",10,Map.of("x",1,"y",64,"z",0,"item","minecraft:dirt","count",8)); }
    void allowed(boolean allowed) { doReturn(allowed).when(body).useAllowed(any(),any()); }
    net.minecraft.world.entity.item.ItemEntity drop(int count) {
        var item=mock(net.minecraft.world.entity.item.ItemEntity.class,withSettings().extraInterfaces(com.softmax.craftmax.adapter.fabric.mixin.ItemEntityAccessor.class));
        when(item.isAlive()).thenReturn(true);when(item.getUUID()).thenReturn(UUID.randomUUID());
        when(item.level()).thenReturn(level);
        when(item.position()).thenReturn(new net.minecraft.world.phys.Vec3(3,64,0));when(item.blockPosition()).thenReturn(new BlockPos(3,64,0));
        when(item.getItem()).thenReturn(new ItemStack(Blocks.DIRT,count));
        when(level.getEntitiesOfClass(eq(net.minecraft.world.entity.item.ItemEntity.class),any(AABB.class))).thenReturn(List.of(item));
        return item;
    }
    @Test void validatedContainerViewsAndTransfersRememberNativeSignsAndContents() throws Exception {
        allowed(true);barrel.setItem(0,new ItemStack(Blocks.DIRT,20));
        var signPos=target.above();
        var sign=new net.minecraft.world.level.block.entity.SignBlockEntity(signPos,Blocks.OAK_SIGN.defaultBlockState());
        var lines=List.<net.minecraft.network.chat.Component>of(net.minecraft.network.chat.Component.literal("Dirt stock"),
            net.minecraft.network.chat.Component.empty(),net.minecraft.network.chat.Component.empty(),net.minecraft.network.chat.Component.empty());
        sign.setLevel(level);
        sign.setText(new net.minecraft.world.level.block.entity.SignText(lines,lines,net.minecraft.world.item.DyeColor.BLACK,false),
            net.minecraft.world.level.block.entity.SignTextSlot.FRONT);
        when(level.getBlockEntity(signPos)).thenReturn(sign);
        assertEquals("container_viewed",body.commit(action("mc.view_container"),()->true).code());
        var rows=new FabricState(dir).containers.all(body.helper.owner(),"minecraft:overworld");
        assertEquals("Dirt stock",rows.getFirst().get("signLabel"));
        assertEquals(Map.of("minecraft:dirt",20),rows.getFirst().get("items"));
        assertEquals("taken",body.commit(action("mc.take"),()->true).code());
        assertEquals(Map.of("minecraft:dirt",12),runtime.state.containers.all(body.helper.owner(),"minecraft:overworld").getFirst().get("items"));
        allowed(false);barrel.setItem(0,new ItemStack(Blocks.DIRT,40));
        assertNotEquals("done",body.commit(action("mc.view_container"),()->true).status());
        assertEquals(Map.of("minecraft:dirt",12),runtime.state.containers.all(body.helper.owner(),"minecraft:overworld").getFirst().get("items"));
    }
    @Test void nativePerceptionReportsFreshSensationsAndSchemaValidState() {
        when(entity.getAirSupply()).thenReturn(123);when(level.getMaxLocalRawBrightness(any())).thenReturn(9);when(level.canSeeSky(any())).thenReturn(true);
        var observed=body.perception();assertEquals(123,observed.get("oxygen"));assertEquals(9,observed.get("light"));assertEquals(true,observed.get("sky"));
        when(entity.getAirSupply()).thenReturn(90);assertEquals(90,body.perception().get("oxygen"));
        var frame=new com.softmax.craftmax.adapter.wire.Codec(com.softmax.craftmax.adapter.wire.Schemas.load()).stateEvent(1,1,"h_native",body.state(),4096);
        assertTrue(com.softmax.craftmax.adapter.wire.Schemas.load().validate("events/mc.state.json",frame.get("params")).isEmpty());
    }
    @Test void ownerRayUsesSelectableOutlineForNonCollidingGrass() {
        var grass=new BlockPos(1,65,0);
        when(body.owner().getEyePosition()).thenReturn(new net.minecraft.world.phys.Vec3(3,65.5,.5));
        when(level.getBlockState(grass)).thenReturn(Blocks.SHORT_GRASS.defaultBlockState());
        var snapshot=body.ownerSnapshot();
        assertEquals("minecraft:short_grass",((Map<?,?>)snapshot.get("looking_at")).get("block"));
        var look=(Map<?,?>)snapshot.get("look");
        assertEquals(1.0,Math.sqrt(look.values().stream().mapToDouble(v->Math.pow(((Number)v).doubleValue(),2)).sum()),1e-12);
        for(float yaw:new float[]{Math.nextDown(180f),Math.nextUp(-180f)}) {
            when(body.owner().getYRot()).thenReturn(yaw);
            assertEquals((double)yaw,((Number)body.ownerSnapshot().get("yaw")).doubleValue());
        }
    }
    @Test void ownerRayUsesPaperEmptyShapeContextForScaffolding() {
        var pos=new BlockPos(1,65,0);
        when(body.owner().getEyePosition()).thenReturn(new net.minecraft.world.phys.Vec3(3,65.5,.5));
        when(body.owner().isHolding(net.minecraft.world.item.Items.SCAFFOLDING)).thenReturn(true);
        when(body.owner().getMainHandItem()).thenReturn(new ItemStack(net.minecraft.world.item.Items.SCAFFOLDING));
        when(level.getBlockState(pos)).thenReturn(Blocks.SCAFFOLDING.defaultBlockState());
        // An entity context sees a full cube while holding scaffolding. Paper's
        // empty context leaves the centre clear at this height, so this ray misses.
        var state=Blocks.SCAFFOLDING.defaultBlockState();
        assertNull(state.getShape(level,pos,net.minecraft.world.phys.shapes.CollisionContext.empty())
            .clip(body.owner().getEyePosition(),body.owner().getEyePosition().add(-6,0,0),pos));
        assertNotNull(state.getShape(level,pos,net.minecraft.world.phys.shapes.CollisionContext.of(body.owner()))
            .clip(body.owner().getEyePosition(),body.owner().getEyePosition().add(-6,0,0),pos));
        assertNull(body.ownerSnapshot().get("looking_at"));
    }
    @Test void ownerRayFiltersInvisibleForegroundEntities() {
        var invisible=mock(net.minecraft.world.entity.LivingEntity.class);
        var visible=mock(net.minecraft.world.entity.LivingEntity.class);
        // Friendly-invisible/spectator-viewer exceptions must not diverge from Paper.
        when(invisible.isInvisible()).thenReturn(true);
        when(invisible.isInvisibleTo(body.owner())).thenReturn(false);
        when(level.getEntities(eq(body.owner()),any(AABB.class),any())).thenAnswer(c->{
            java.util.function.Predicate<net.minecraft.world.entity.Entity> filter=c.getArgument(2);
            assertFalse(filter.test(invisible));assertTrue(filter.test(visible));
            return List.of();
        });
        assertNull(body.ownerSnapshot().get("entity"));
    }
    @Test void ownerRayNeverSelectsEntityBehindFirstBlock() {
        when(level.getBlockState(new BlockPos(1,65,0))).thenReturn(Blocks.STONE.defaultBlockState());
        var behind=mock(net.minecraft.world.entity.LivingEntity.class);
        var front=mock(net.minecraft.world.entity.LivingEntity.class);
        when(behind.getBoundingBox()).thenReturn(new AABB(-1,64,-.3,0,66,.3));
        when(front.getBoundingBox()).thenReturn(new AABB(2,64,-.3,2.5,66,.3));
        doReturn(net.minecraft.core.registries.BuiltInRegistries.ENTITY_TYPE.getValue(net.minecraft.resources.Identifier.parse("minecraft:cow"))).when(front).getType();
        when(level.getEntities(eq(body.owner()),any(AABB.class),any())).thenReturn(List.of(behind,front));
        var snapshot=FabricOwnerSnapshot.capture(body.owner(),e->"e_visible");
        assertEquals(Map.of("id","e_visible","type","minecraft:cow","distance",0.5),snapshot.get("entity"));
        when(level.getEntities(eq(body.owner()),any(AABB.class),any())).thenReturn(List.of(behind));
        assertNull(FabricOwnerSnapshot.capture(body.owner(),e->"e_hidden").get("entity"));
    }
    @Test @SuppressWarnings("unchecked")
    void stateRetainsAuthoritativeOwnerIdOnlineAndOfflineWithoutVisiblePosition() {
        doReturn(false).when(body).visible(any(),any(),anyDouble());
        doReturn(List.of()).when(body).scan(anyInt(),anyInt());
        doReturn(List.of()).when(body).entities();
        var online=(Map<String,Object>)body.state().get("owner");
        assertEquals(runtime.state.playerId(body.helper.owner()),online.get("player"));
        assertEquals(true,online.get("online")); assertFalse(online.containsKey("pos"));
        assertNotNull(online.get("snapshot"));
        assertEquals(List.of(),com.softmax.craftmax.adapter.wire.Schemas.load().validate("defs.json#/$defs/owner_snapshot",new com.fasterxml.jackson.databind.ObjectMapper().valueToTree(online.get("snapshot"))));
        doReturn(null).when(body).owner();
        var offline=(Map<String,Object>)body.state().get("owner");
        assertEquals(online.get("player"),offline.get("player"));
        assertEquals(false,offline.get("online")); assertFalse(offline.containsKey("pos"));assertFalse(offline.containsKey("snapshot"));
    }
    @Test void entityLoadOfAlreadyPublishedBodyPreservesItsRunnerAndSelection() {
        when(entity.getUUID()).thenReturn(body.helper.entity());
        runtime.state.helpers.put(body.helper.id(),body.helper);
        runtime.bodies.put(body.helper.id(),body);
        body.corner=new RegionSelection.Point(1,64,1);
        var runner=body.runner;
        runtime.adopt(entity);
        assertSame(body,runtime.bodies.get(body.helper.id()));
        assertSame(runner,runtime.bodies.get(body.helper.id()).runner);
        assertNotNull(body.corner);
    }
    @Test void disconnectNotifiesOnlyVisibleOwnerAndIgnoresStaleConnection() throws Exception {
        runtime.bodies.put(body.helper.id(),body);
        Object active=new Object(); runtime.connection=active;
        body.corner=new RegionSelection.Point(1,64,1);
        runtime.closed(new Object());
        assertSame(active,runtime.connection); assertNotNull(body.corner);
        verify(body.owner(),never()).sendSystemMessage(any());
        runtime.closed(active);
        assertNull(runtime.connection); assertNull(body.corner);
        verify(body.owner()).sendSystemMessage(argThat(c->c.getString().contains("resting")));
        clearInvocations(body.owner());
        runtime.state.kill(body.helper.id(),true); runtime.connection=active;
        runtime.closed(active);
        verify(body.owner(),never()).sendSystemMessage(any());
    }
    @Test void nativeDemoModerationRejectsReferenceBlockedWordAndLinksForBothClasses() {
        for(String dataClass:List.of("minor","adult")) {
            for(String text:List.of("badword blocked-probe","https://example.com/private-probe","fuck","shit"))
                assertTrue(runtime.moderator.moderate(text,dataClass).dropped(),text);
            assertFalse(runtime.moderator.moderate("Private reply.",dataClass).dropped());
        }
    }
    @Test void protectionCallbackDismissalCannotBeResurrectedBySameTick() throws Exception {
        // Runner owns the original native port (not the spy); provide mock transport custody.
        var endpoint=mock(com.softmax.craftmax.adapter.wire.Endpoint.class);
        when(endpoint.connected(any())).thenReturn(true);
        var field=FabricRuntime.class.getDeclaredField("endpoint"); field.setAccessible(true); field.set(runtime,endpoint);
        runtime.connection=new Object();
        when(entity.chunkPosition()).thenReturn(new net.minecraft.world.level.ChunkPos(0,0));
        allowed(true); barrel.setItem(0,new ItemStack(Blocks.DIRT,12));
        runtime.bodies.put(body.helper.id(),body); runtime.state.helpers.put(body.helper.id(),body.helper);
        FabricContainerEvents.OPEN.register((player,pos)-> {
            if(player==body.owner() && pos.equals(target)) {
                try { runtime.dismiss(body.helper); } catch(java.io.IOException e) { throw new RuntimeException(e); }
            }
            return true;
        });
        List<Result> results=new ArrayList<>(); body.runner.submit(action("mc.take"),results::add);
        assertEquals("native",body.runner.activeId()); assertTrue(results.isEmpty());
        runtime.tick();
        assertFalse(runtime.bodies.containsKey(body.helper.id()));
        assertFalse(runtime.state.helpers.containsKey(body.helper.id()));
        runtime.state.save(); assertFalse(new FabricState(dir).helpers.containsKey(body.helper.id()));
        assertEquals(1,results.size()); assertEquals("body_gone",results.getFirst().code());
        assertEquals(12,barrel.getItem(0).getCount()); assertTrue(hand.get().isEmpty());
    }
    @Test void ownerSelectionClearingDoesNotAffectOtherOwners() {
        runtime.bodies.put(body.helper.id(),body);
        body.corner=new RegionSelection.Point(1,64,1);
        runtime.clearSelection(UUID.randomUUID()); assertNotNull(body.corner);
        runtime.clearSelection(body.helper.owner()); assertNull(body.corner); assertNull(body.region);
    }
    @Test void pickupConservesPartialNativeStackAndRespectsCapacity() {
        var item=drop(3);hand.set(new ItemStack(Blocks.DIRT,63));
        assertEquals("picked_up",body.commit(action("mc.pickup"),()->true).code());
        verify(item).setItem(argThat(s->s.getCount()==2));assertEquals(64,hand.get().getCount());
        assertEquals("inventory_full",body.check(action("mc.pickup")));
    }
    @Test void pickupDelayClaimAndCustodyAreRevalidated() {
        var item=drop(3);when(item.hasPickUpDelay()).thenReturn(true);
        assertEquals("no_item",body.commit(action("mc.pickup"),()->true).code());
        when(item.hasPickUpDelay()).thenReturn(false);when(item.blockPosition()).thenReturn(new BlockPos(9,64,0));
        assertEquals("no_item",body.commit(action("mc.pickup"),()->true).code());
        verify(item,never()).setItem(any());verify(item,never()).discard();assertTrue(hand.get().isEmpty());
    }
    @Test void pickupProtectionMutationAndVetoLeaveTransferUncommitted() {
        var item=drop(3);
        FabricContainerEvents.PICKUP.register((p,e)->e!=item);
        assertEquals("interrupted",body.commit(action("mc.pickup"),()->true).code());
        verify(item,never()).setItem(any());verify(item,never()).discard();assertTrue(hand.get().isEmpty());
    }
    @Test void transferRebindsEqualReplacementButRejectsChangedContents() {
        allowed(true);barrel.setItem(0,new ItemStack(Blocks.DIRT,12));
        var replacement=new BarrelBlockEntity(target,Blocks.BARREL.defaultBlockState());replacement.setItem(0,new ItemStack(Blocks.DIRT,12));
        FabricContainerEvents.TRANSFER.register((p,pos)->{if(p==body.owner())when(level.getBlockEntity(target)).thenReturn(replacement);return true;});
        assertEquals("taken",body.commit(action("mc.take"),()->true).code());
        assertEquals(4,replacement.getItem(0).getCount());assertEquals(12,barrel.getItem(0).getCount());assertEquals(8,hand.get().getCount());
    }
    @Test void occludedOwnerStaysOnlineWithoutDisclosingPosition() {
        doReturn(List.of()).when(body).scan(anyInt(),anyInt()); doReturn(List.of()).when(body).entities();
        when(body.owner().getX()).thenReturn(3.0); when(body.owner().getY()).thenReturn(64.0);
        var hidden=new BlockHitResult(new net.minecraft.world.phys.Vec3(1,65,0),net.minecraft.core.Direction.WEST,new BlockPos(1,65,0),false);
        when(level.clip(any())).thenReturn(hidden);
        Map<?,?> owner=(Map<?,?>)body.state().get("owner");
        assertEquals(true,owner.get("online")); assertFalse(owner.containsKey("pos"));
        assertEquals(false,body.query("clear_path").get("clear"));
        when(level.clip(any())).thenReturn(BlockHitResult.miss(new net.minecraft.world.phys.Vec3(3,65,0),net.minecraft.core.Direction.UP,target));
        assertEquals(Map.of("x",3,"y",64,"z",0),((Map<?,?>)body.state().get("owner")).get("pos"));
    }
    @Test void offlineStateDoesNotReadWorldObservations() {
        doReturn(null).when(body).owner();
        var state=body.state(); assertEquals(false,((Map<?,?>)state.get("owner")).get("online"));
        for(String key:List.of("near","scan","entities")) assertEquals(List.of(),state.get(key));
        verify(body,never()).scan(anyInt(),anyInt()); verify(body,never()).entities();
    }
    @Test void deadBodyFreshWorkRefusesWithSchemaValidUnknownBody() {
        runtime.bodies.put(body.helper.id(),body); doReturn("body_gone").when(body).workRefusal();
        var results=new ArrayList<Result>(); runtime.handle(action("mc.take"),results::add);
        assertEquals("unknown_body",results.getFirst().code());
        assertTrue(com.softmax.craftmax.adapter.wire.Schemas.load().validate("result.schema.json",FabricState.JSON.valueToTree(results.getFirst())).isEmpty());
    }
    @Test void unloadedDismissalRetiresSlotAndDiscardsLateOrphanButNotWildAllay() throws Exception {
        runtime.state.helpers.put(body.helper.id(),body.helper); runtime.state.save();
        runtime.dismiss(body.helper);
        assertTrue(new FabricState(dir).helpers.isEmpty());
        when(entity.entityTags()).thenReturn(Set.of("craftmax.helper")); when(entity.getUUID()).thenReturn(body.helper.entity());
        runtime.adopt(entity); verify(entity,never()).discard(); runtime.tick(); verify(entity).discard(); assertTrue(runtime.bodies.isEmpty());
        Allay wild=mock(Allay.class); when(wild.entityTags()).thenReturn(Set.of());
        runtime.adopt(wild); verify(wild,never()).discard();
    }
    @SuppressWarnings("unchecked")
    @Test void orphanCleanupWaitsForNativeTrackingTraversalAndRechecksCustody() throws Exception {
        when(entity.entityTags()).thenReturn(Set.of("craftmax.helper")); when(entity.getUUID()).thenReturn(body.helper.entity());
        when(entity.blockPosition()).thenReturn(BlockPos.ZERO);
        var callback=new AtomicReference<net.minecraft.world.level.entity.EntityInLevelCallback>();
        doAnswer(i->{callback.set(i.getArgument(0));return null;}).when(entity).setLevelCallback(any());
        doAnswer(i->{callback.get().onRemove(net.minecraft.world.entity.Entity.RemovalReason.DISCARDED);return null;}).when(entity).discard();
        var callbacks=mock(net.minecraft.world.level.entity.LevelCallback.class);
        doAnswer(i->{runtime.adopt(i.getArgument(0));return null;}).when(callbacks).onTrackingStart(any());
        var storage=mock(net.minecraft.world.level.entity.EntityPersistentStorage.class);
        var chunk=new net.minecraft.world.level.ChunkPos(0,0);
        when(storage.loadEntities(chunk)).thenReturn(java.util.concurrent.CompletableFuture.completedFuture(new net.minecraft.world.level.entity.ChunkEntities<>(chunk,List.of())));
        var sections=new net.minecraft.world.level.entity.PersistentEntitySectionManager<Allay>(Allay.class,callbacks,storage);
        assertTrue(sections.addNewEntity(entity));
        assertDoesNotThrow(()->sections.updateChunkStatus(chunk,net.minecraft.world.level.entity.Visibility.TRACKED));
        verify(entity,never()).discard();
        runtime.tick(); verify(entity).discard(); assertFalse(sections.isLoaded(body.helper.entity()));
    }
    @Test void queuedOrphansAreNotRemovedAfterRecordRestorationOrUnload() {
        when(entity.entityTags()).thenReturn(Set.of("craftmax.helper")); when(entity.getUUID()).thenReturn(body.helper.entity());
        runtime.adopt(entity); runtime.state.helpers.put(body.helper.id(),body.helper);
        runtime.tick(); verify(entity,never()).discard();
        runtime.state.helpers.clear(); runtime.adopt(entity); runtime.unloaded(entity);
        runtime.tick(); verify(entity,never()).discard();
    }
    @Test void stopHonorsHostLatchesButRemainsAvailableForAwayOwner() {
        runtime.bodies.put(body.helper.id(),body);
        for(String gate:List.of("killed","switched_off","disconnected","body_gone","owner_away")) {
            doReturn(gate).when(body).workRefusal(); var results=new ArrayList<Result>();
            runtime.handle(new Action("stop-"+gate,"mc.stop",body.helper.id(),10,Map.of()),results::add);
            Result result=results.getFirst();
            assertEquals(gate.equals("owner_away")?"done":gate.equals("disconnected")?"cancelled":"rejected",result.status());
            assertEquals(gate.equals("owner_away")?"stopped":gate.equals("body_gone")?"unknown_body":gate,result.code());
            assertTrue(com.softmax.craftmax.adapter.wire.Schemas.load().validate("result.schema.json",FabricState.JSON.valueToTree(result)).isEmpty());
        }
    }
    @Test void nativeBareHandBreakTimingUsesToolRequirementOnlyWhenNeeded() {
        when(level.getBlockState(target)).thenReturn(Blocks.DIRT.defaultBlockState());
        assertEquals(750,body.breakMillis(action("mc.dig")));
        when(level.getBlockState(target)).thenReturn(Blocks.STONE.defaultBlockState());
        assertEquals(11250,body.breakMillis(action("mc.dig")));
    }
    @Test void removalReasonDistinguishesDiscardUnloadAndDeathEvenWhenNotAlive() {
        when(entity.isAlive()).thenReturn(false);
        for(var reason:net.minecraft.world.entity.Entity.RemovalReason.values()) {
            when(entity.getRemovalReason()).thenReturn(reason);
            assertEquals(reason==net.minecraft.world.entity.Entity.RemovalReason.KILLED?"died":"removed",FabricRuntime.goneReason(entity));
        }
    }
    @Test void restrictedGameModesCannotEditEvenAfterCallbackModeChanges() {
        when(level.getBlockState(target)).thenReturn(Blocks.DIRT.defaultBlockState());
        for(var mode:List.of(net.minecraft.world.level.GameType.SPECTATOR,net.minecraft.world.level.GameType.ADVENTURE)) {
            when(body.owner().gameMode()).thenReturn(mode);
            assertEquals("not_in_claim",body.check(action("mc.dig"),null));
            assertEquals("interrupted",body.commit(action("mc.dig"),null,()->true).code());
        }
        when(body.owner().gameMode()).thenReturn(net.minecraft.world.level.GameType.SURVIVAL);
        net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents.BEFORE.register((world,player,p,s,be)->{
            if(world==level) when(player.gameMode()).thenReturn(net.minecraft.world.level.GameType.SPECTATOR); return true;
        });
        assertEquals("interrupted",body.commit(action("mc.dig"),null,()->true).code());
        verify(level,never()).setBlock(any(),any(),anyInt());
    }
    @Test void shulkerBoxesCannotBeStoredInsideShulkerBoxes() {
        var state=Blocks.SHULKER_BOX.defaultBlockState();
        var box=new net.minecraft.world.level.block.entity.ShulkerBoxBlockEntity(target,state);
        when(level.getBlockState(target)).thenReturn(state); when(level.getBlockEntity(target)).thenReturn(box);
        hand.set(new ItemStack(Blocks.SHULKER_BOX)); allowed(true);
        var store=new Action("shulker","mc.store",body.helper.id(),10,Map.of("x",1,"y",64,"z",0,"item","minecraft:shulker_box","count",1));
        assertEquals("container_full",body.commit(store,()->true).code()); assertEquals(1,hand.get().getCount()); assertTrue(box.isEmpty());
    }
    @Test void permanentRemovalRetiresPersistedHelperButChunkUnloadPreservesIt() throws Exception {
        runtime.bodies.put(body.helper.id(),body); runtime.state.helpers.put(body.helper.id(),body.helper); runtime.state.save();
        when(entity.getRemovalReason()).thenReturn(net.minecraft.world.entity.Entity.RemovalReason.UNLOADED_TO_CHUNK);
        runtime.unloaded(entity); assertNotNull(new FabricState(dir).helpers.get(body.helper.id()));
        runtime.bodies.put(body.helper.id(),body);
        when(entity.getRemovalReason()).thenReturn(net.minecraft.world.entity.Entity.RemovalReason.KILLED);
        runtime.unloaded(entity); assertFalse(new FabricState(dir).helpers.containsKey(body.helper.id())); assertTrue(runtime.bodies.isEmpty());
    }
    void classChangeCancelsFollowWithSchemaValidReceipt() {
        ServerPlayer player=body.owner(); UUID owner=body.helper.owner();
        var source=mock(net.minecraft.commands.CommandSourceStack.class); var permissions=mock(net.minecraft.server.permissions.PermissionSet.class);
        when(permissions.hasPermission(any())).thenReturn(true); when(source.permissions()).thenReturn(permissions); when(source.getServer()).thenReturn(runtime.server);
        doAnswer(i->{((Runnable)i.getArgument(0)).run();return null;}).when(runtime.server).execute(any(Runnable.class));
        runtime.bodies.put(body.helper.id(),body); var results=new ArrayList<Result>();
        body.runner.submit(new Action("follow","mc.follow",body.helper.id(),60,Map.of("player",body.ownerId())),results::add);
        assertNotNull(body.runner.activeId()); FabricCommands.execute(source,"class",owner+" adult",()->runtime);
        assertNull(body.runner.activeId()); assertEquals(1,results.size()); assertEquals("switched_off",results.getFirst().code());
        assertTrue(com.softmax.craftmax.adapter.wire.Schemas.load().validate("result.schema.json",new com.fasterxml.jackson.databind.ObjectMapper().valueToTree(results.getFirst())).isEmpty());
        verify(source,never()).sendFailure(any());
    }
    @Test void doubleChestAuthorizesBothHalvesAndPreservesContentsAcrossCallbacks() {
        var right=Blocks.CHEST.defaultBlockState().setValue(net.minecraft.world.level.block.ChestBlock.TYPE,net.minecraft.world.level.block.state.properties.ChestType.RIGHT);
        BlockPos other=net.minecraft.world.level.block.ChestBlock.getConnectedBlockPos(target,right);
        var left=right.setValue(net.minecraft.world.level.block.ChestBlock.TYPE,net.minecraft.world.level.block.state.properties.ChestType.LEFT);
        var first=new net.minecraft.world.level.block.entity.ChestBlockEntity(target,right);
        var second=new net.minecraft.world.level.block.entity.ChestBlockEntity(other,left);
        when(level.getBlockState(target)).thenReturn(right); when(level.getBlockState(other)).thenReturn(left);
        when(level.getBlockEntity(target)).thenReturn(first); when(level.getBlockEntity(other)).thenReturn(second);
        when(level.getEntitiesOfClass(eq(net.minecraft.world.entity.animal.feline.Cat.class),any(AABB.class))).thenReturn(List.of());
        second.setItem(0,new ItemStack(Blocks.DIRT,12)); allowed(true);
        assertEquals("container_viewed",body.commit(action("mc.view_container"),()->true).code());
        assertEquals("taken",body.commit(action("mc.take"),()->true).code()); assertEquals(4,second.getItem(0).getCount()); assertEquals(8,hand.get().getCount());
        assertEquals("stored",body.commit(action("mc.store"),()->true).code()); assertTrue(hand.get().isEmpty());
        when(level.mayInteract(body.owner(),other)).thenReturn(false);
        for(String op:List.of("mc.view_container","mc.take","mc.store")) assertEquals("not_in_claim",body.commit(action(op),()->true).code());
        when(level.mayInteract(body.owner(),other)).thenReturn(true);
        doAnswer(i->{if(other.equals(i.getArgument(0))) second.setItem(0,new ItemStack(Blocks.DIRT,3));return true;}).when(body).useAllowed(any(),any());
        assertEquals("interrupted",body.commit(action("mc.take"),()->true).code()); assertTrue(hand.get().isEmpty());
    }
    @Test void unclaimedTargetsNeverReadContainer() {
        runtime.state.claims.clear();
        assertEquals("not_in_claim",body.check(action("mc.view_container")));
        verify(level,never()).getBlockEntity(any());
    }
    @Test void claimsAreDisabledByDefaultUntilEnabledInConfig() throws Exception {
        Properties defaults=new Properties(); defaults.setProperty("port","0");
        FabricRuntime open=new FabricRuntime(runtime.server,dir,defaults);
        try {
            assertFalse(open.enforceClaims);
            assertTrue(open.claimed(UUID.randomUUID(),"minecraft:overworld",new com.softmax.craftmax.adapter.core.Vec3(500,64,-500)));
        } finally { open.endpoint.shutdown(); }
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
    @Test void unopenedLootContainersAreRefusedWithoutGeneratingLoot() {
        var loot=net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.LOOT_TABLE,
            net.minecraft.resources.Identifier.parse("minecraft:chests/simple_dungeon"));
        barrel.setLootTable(loot); BarrelBlockEntity observed=spy(barrel);
        when(level.getBlockEntity(target)).thenReturn(observed); allowed(false);
        for(String op:List.of("mc.view_container","mc.take","mc.store")) assertEquals("not_in_claim",body.commit(action(op),()->true).code());
        assertEquals(loot,observed.getLootTable());
        verify(observed,never()).getItem(anyInt()); verify(observed,never()).setItem(anyInt(),any());
        verify(body,never()).useAllowed(any(),any());
    }
    @Test void callbackCannotIntroduceUnresolvedLootBeforeSnapshotRecheck() {
        var loot=net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.LOOT_TABLE,
            net.minecraft.resources.Identifier.parse("minecraft:chests/simple_dungeon"));
        doAnswer(i->{barrel.setLootTable(loot);return true;}).when(body).useAllowed(any(),any());
        assertEquals("interrupted",body.commit(action("mc.view_container"),()->true).code());
        assertEquals(loot,barrel.getLootTable());
    }
    ItemStack largeStack(int count) {
        ItemStack item=new ItemStack(Blocks.DIRT,count);
        item.set(net.minecraft.core.component.DataComponents.MAX_STACK_SIZE,99); return item;
    }
    @Test void oversizedNativeStacksAreRefusedAndStoresNeverExceedWireCap() {
        allowed(true); barrel.setItem(0,largeStack(65));
        for(String op:List.of("mc.view_container","mc.take","mc.store")) {
            var result=body.commit(action(op),()->true); assertEquals("unsupported",result.code()); assertTrue(result.evidence().isEmpty());
        }
        assertEquals(65,barrel.getItem(0).getCount()); assertTrue(hand.get().isEmpty());
        barrel.setItem(0,largeStack(63)); hand.set(largeStack(8));
        assertEquals("stored",body.commit(action("mc.store"),()->true).code());
        assertEquals(64,barrel.getItem(0).getCount()); assertEquals(7,barrel.getItem(1).getCount()); assertTrue(hand.get().isEmpty());
        var viewed=body.commit(action("mc.view_container"),()->true);
        assertEquals("container_viewed",viewed.code());
        assertTrue(com.softmax.craftmax.adapter.wire.Schemas.load().validate("ops/mc.view_container.json#/$defs/done",
            new com.fasterxml.jackson.databind.ObjectMapper().valueToTree(viewed)).isEmpty());
    }
    @Test void sittingCatBlocksEveryChestOperation() {
        var chest=new net.minecraft.world.level.block.entity.ChestBlockEntity(target,Blocks.CHEST.defaultBlockState());
        when(level.getBlockEntity(target)).thenReturn(chest); when(level.getBlockState(target)).thenReturn(Blocks.CHEST.defaultBlockState());
        var cat=mock(net.minecraft.world.entity.animal.feline.Cat.class); when(cat.isInSittingPose()).thenReturn(true);
        when(level.getEntitiesOfClass(eq(net.minecraft.world.entity.animal.feline.Cat.class),any(AABB.class))).thenReturn(List.of(cat));
        for(String op:List.of("mc.view_container","mc.take","mc.store")) assertEquals("out_of_reach",body.commit(action(op),()->true).code());
        verify(body,never()).useAllowed(any(),any());
    }
    @Test void repeatedOpeningAndKillPoliciesEmitOnlyActualVisibilityTransitions() throws Exception {
        FabricRuntime observed=spy(runtime); observed.bodies.put(body.helper.id(),body);
        doNothing().when(observed).emit(anyString(),eq(body),anyMap()); doNothing().when(observed).state(body);
        observed.opening(new StagedOpening("all",0,Set.of()));
        verify(observed,never()).emit(anyString(),eq(body),anyMap());
        observed.opening(new StagedOpening("none",0,Set.of())); observed.opening(new StagedOpening("none",0,Set.of()));
        verify(observed,times(1)).emit(eq("body.gone"),eq(body),anyMap());
        observed.kill("all",true); observed.opening(new StagedOpening("all",0,Set.of()));
        verify(observed,never()).emit(eq("body.appeared"),eq(body),anyMap());
        observed.kill("all",false); observed.kill("all",false); observed.opening(new StagedOpening("all",0,Set.of()));
        verify(observed,times(1)).emit(eq("body.appeared"),eq(body),anyMap());
    }
    @Test void offlineReplyHasSpecificRefusalWithoutWeakeningSafetyGates() {
        runtime.bodies.put(body.helper.id(),body);
        for(String gate:List.of("owner_away","killed","switched_off","disconnected")) {
            doReturn(gate).when(body).workRefusal(); var results=new ArrayList<Result>();
            runtime.handle(new Action(UUID.randomUUID().toString(),"mc.reply",body.helper.id(),10,Map.of("text","hello")),results::add);
            assertEquals(gate.equals("owner_away")?"no_owner_online":gate,results.getFirst().code());
        }
        verify(body.owner(),never()).sendSystemMessage(any());
    }
    @Test void whisperRoutingOnlyConsumesOwnedHelperTargetsAndNeverOtherCommands() {
        ServerPlayer player=body.owner();
        var source=mock(net.minecraft.commands.CommandSourceStack.class); when(source.getServer()).thenReturn(runtime.server); when(source.getPlayer()).thenReturn(player);
        FabricRuntime observed=spy(runtime); doReturn(true).when(observed).whisper(eq(player),eq("Pip"),anyString());
        for(String alias:List.of("msg","tell","w","minecraft:msg")) assertTrue(FabricCommands.whisper(source,"/"+alias+" Pip private instruction",()->observed));
        for(String command:List.of("msg Stranger private instruction","say Pip private instruction","msg Pip")) assertFalse(FabricCommands.whisper(source,command,()->observed));
        when(source.getPlayer()).thenReturn(null); assertFalse(FabricCommands.whisper(source,"msg Pip private instruction",()->observed));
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
    @Test void explicitPlacementStateIsRefusedBeforeWorldOrCargoWrites() {
        when(level.getBlockState(target)).thenReturn(Blocks.AIR.defaultBlockState());
        hand.set(new ItemStack(Blocks.DIRT,3));
        allowed(true);
        var args = new HashMap<>(place().args());
        args.put("state", "minecraft:dirt");
        var action = new Action("state", "mc.place", "h_native", 10, args);
        var receipt = new AtomicReference<Result>();
        body.submit(action, receipt::set);
        assertEquals("rejected", receipt.get().status());
        assertEquals("unsupported", receipt.get().code());
        assertEquals("interrupted", body.commit(action, Blocks.AIR.defaultBlockState().toString(), () -> true).code());
        verify(body, never()).useAllowed(any(), any());
        verify(level, never()).setBlock(any(), any(), anyInt());
        verify(entity, never()).setItemSlot(any(), any());
        assertEquals(3, hand.get().getCount());
    }
    @Test void placementConsumesExactlyOne() {
        when(level.getBlockState(target)).thenReturn(Blocks.AIR.defaultBlockState()); hand.set(new ItemStack(Blocks.DIRT,3)); allowed(true);
        assertEquals("placed",body.commit(place(),Blocks.AIR.defaultBlockState().toString(),()->true).code());
        verify(level).setBlock(target,Blocks.DIRT.defaultBlockState(),net.minecraft.world.level.block.Block.UPDATE_ALL); assertEquals(2,hand.get().getCount());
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
    @Test void syntheticProtectionCallbacksCannotSelectStickCornersAndDepthUnwinds() {
        net.fabricmc.fabric.api.event.player.UseBlockCallback.EVENT.register((p,w,h,hit)-> {
            if(w==level) {assertEquals(1,runtime.protectionCallbackDepth);assertFalse(runtime.select((ServerPlayer)p,hit.getBlockPos()));}
            return net.minecraft.world.InteractionResult.PASS;
        });
        doCallRealMethod().when(body).useAllowed(any(),any());
        assertTrue(body.useAllowed(target,net.minecraft.core.Direction.UP));
        assertEquals(0,runtime.protectionCallbackDepth);assertNull(body.corner);
    }
    @Test void positionalProtectionHooksAuthorizeOtherDoubleHalfBeforeReadOrTransfer() {
        allowed(true);BlockPos other=target.east();
        var left=Blocks.CHEST.defaultBlockState().setValue(net.minecraft.world.level.block.ChestBlock.TYPE,net.minecraft.world.level.block.state.properties.ChestType.LEFT);
        var right=left.setValue(net.minecraft.world.level.block.ChestBlock.TYPE,net.minecraft.world.level.block.state.properties.ChestType.RIGHT);
        var a=new net.minecraft.world.level.block.entity.ChestBlockEntity(target,left);var b=new net.minecraft.world.level.block.entity.ChestBlockEntity(other,right);
        a.setItem(0,new ItemStack(Blocks.DIRT,12));
        when(level.getBlockEntity(target)).thenReturn(a);when(level.getBlockEntity(other)).thenReturn(b);
        when(level.getBlockState(target)).thenReturn(left);when(level.getBlockState(other)).thenReturn(right);
        FabricContainerEvents.OPEN.register((p,pos)->p!=body.owner() || !pos.equals(other));
        for(String op:List.of("mc.view_container","mc.take","mc.store")) {
            assertEquals("interrupted",body.commit(action(op),()->true).code());
            assertEquals(12,a.getItem(0).getCount());assertTrue(hand.get().isEmpty());
        }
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
        while(runtime.endpoint.getPort()<=0 && System.nanoTime()<until) Thread.sleep(10);
        assertTrue(runtime.endpoint.getPort()>0, "endpoint must bind before connecting");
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
            runtime.state.helpers.put(body.helper.id(),body.helper);
            ServerPlayer player=body.owner(); when(player.getUUID()).thenReturn(body.helper.owner()); when(player.blockPosition()).thenReturn(target);
            assertTrue(runtime.whisper(player,"Pip","private instruction"));
            Runnable whisper=queue.poll(5,java.util.concurrent.TimeUnit.SECONDS); assertNotNull(whisper); whisper.run();
            String heard=messages.poll(5,java.util.concurrent.TimeUnit.SECONDS); assertNotNull(heard);
            var heardEvent=new com.fasterxml.jackson.databind.ObjectMapper().readTree(heard);
            assertEquals("mc.heard",heardEvent.path("method").asText()); assertEquals("private instruction",heardEvent.at("/params/data/text").asText());
            var stranger=mock(ServerPlayer.class); when(stranger.getUUID()).thenReturn(UUID.randomUUID());
            assertFalse(runtime.whisper(stranger,"Pip","not the owner"));
            verify(player,never()).sendSystemMessage(any());
            runtime.kill(body.helper.id(),true); assertEquals("killed",body.workRefusal());
            assertTrue(new FabricState(dir).kills.killed(body.helper.id()));
            doReturn(Map.of()).when(body).state(); runtime.kill(body.helper.id(),false); assertNull(body.workRefusal());
            classChangeCancelsFollowWithSchemaValidReceipt();
            doAnswer(i->{queue.add(i.getArgument(0));return null;}).when(runtime.server).execute(any(Runnable.class));
            var results=new ArrayList<Result>(); body.runner.submit(action("mc.take"),results::add); assertNotNull(body.runner.activeId());
            assertTrue(runtime.whisper(player,"Pip","never replay this"));
            Runnable queuedWhisper=queue.poll(5,java.util.concurrent.TimeUnit.SECONDS); assertNotNull(queuedWhisper);
            client.closeBlocking();
            Runnable closed=queue.poll(5,java.util.concurrent.TimeUnit.SECONDS); assertNotNull(closed);
            // Transport close has enqueued cancellation; deliberately hold the server callback.
            assertEquals("disconnected",body.workRefusal()); body.runner.tick();
            queuedWhisper.run();
            assertNull(body.runner.activeId()); assertEquals(1,results.size()); assertEquals("cancelled",results.getFirst().status());
            assertEquals(12,barrel.getItem(0).getCount()); assertTrue(hand.get().isEmpty());
            closed.run(); Runnable work; while((work=queue.poll())!=null) work.run();
            body.runner.tick(); assertEquals(1,results.size()); assertEquals(12,barrel.getItem(0).getCount());
        } finally {client.closeBlocking();}
    }
    @Test void nativePointedOwnerChatSerializesAgainstHeardSchema() throws Exception {
        ServerPlayer player=body.owner(); when(player.getUUID()).thenReturn(body.helper.owner()); when(player.blockPosition()).thenReturn(target);
        when(player.getEyePosition()).thenReturn(new net.minecraft.world.phys.Vec3(3,65.5,.5));
        when(level.getBlockState(new BlockPos(1,65,0))).thenReturn(Blocks.SHORT_GRASS.defaultBlockState());
        // Real native traversal: outline selects grass, legacy collider passes it to stone.
        when(level.getBlockState(new BlockPos(0,65,0))).thenReturn(Blocks.STONE.defaultBlockState());
        FabricRuntime observed=spy(runtime); observed.bodies.put(body.helper.id(),body);observed.state.helpers.put(body.helper.id(),body.helper);
        var endpoint=mock(com.softmax.craftmax.adapter.wire.Endpoint.class);when(endpoint.connected(any())).thenReturn(true);
        var endpointField=FabricRuntime.class.getDeclaredField("endpoint");endpointField.setAccessible(true);endpointField.set(observed,endpoint);
        observed.connection=new Object();
        var schemas=com.softmax.craftmax.adapter.wire.Schemas.load(); var codec=new com.softmax.craftmax.adapter.wire.Codec(schemas);
        var emitted=new ArrayList<com.fasterxml.jackson.databind.JsonNode>();
        doAnswer(i->{ emitted.add(codec.event(i.getArgument(0),1,1,body.helper.id(),i.getArgument(2))); return null; }).when(observed).emit(eq("mc.heard"),eq(body),anyMap());
        // Available chunk reads must not escape through ServerLevel#getBlockState,
        // even for the legacy hit material after the collider traversal completes.
        var loaded=level.getChunkSource().getChunkNow(0,0);
        when(loaded.getBlockState(any(BlockPos.class))).thenAnswer(i->{
            BlockPos p=i.getArgument(0);
            if(p.equals(new BlockPos(1,65,0)))return Blocks.SHORT_GRASS.defaultBlockState();
            if(p.equals(new BlockPos(0,65,0)))return Blocks.STONE.defaultBlockState();
            return Blocks.AIR.defaultBlockState();
        });
        clearInvocations(level);
        observed.heard(player,"Pip, move that block"); assertEquals(1,emitted.size());
        var params=emitted.getFirst().path("params");
        assertTrue(schemas.validate("events/mc.heard.json",params).isEmpty(),params.toString());
        assertEquals(0,params.at("/data/looking_at/x").asInt()); assertEquals("minecraft:stone",params.at("/data/looking_at/block").asText());
        assertFalse(params.at("/data/looking_at").has("pos"));
        assertEquals("minecraft:short_grass",params.at("/data/owner_snapshot/looking_at/block").asText());
        verify(level,never()).clip(any());
        verify(level,never()).getBlockState(any(BlockPos.class));
    }
    @Test void nativeThreadGuardRejectsOffThreadMutation() {
        when(runtime.server.isSameThread()).thenReturn(false);
        assertThrows(IllegalStateException.class,()->body.commit(action("mc.take"),()->true));
    }
    @Test void ownerWorldChangeDuringAgeCallbackCannotEmitNullPoseCommand() {
        var player=body.owner();when(player.getUUID()).thenReturn(body.helper.owner());
        var observed=spy(runtime);observed.bodies.put(body.helper.id(),body);observed.state.helpers.put(body.helper.id(),body.helper);
        var other=mock(ServerLevel.class);
        doAnswer(c->{when(player.level()).thenReturn(other);return "minor";}).when(observed).dataClass(body.helper.owner());
        observed.heard(player,"Pip, break that");
        verify(observed,never()).emit(eq("mc.heard"),eq(body),anyMap());
        when(player.level()).thenReturn(level);observed.clicked(player,entity);
        verify(observed,never()).emit(eq("mc.clicked"),eq(body),anyMap());
    }
}
