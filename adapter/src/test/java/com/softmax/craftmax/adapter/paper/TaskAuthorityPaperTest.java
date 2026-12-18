package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.adapter.wire.Endpoint;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import org.bukkit.*;
import org.bukkit.block.*;
import org.bukkit.block.data.BlockData;
import org.bukkit.entity.*;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.inventory.*;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.plugin.PluginManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Actual host Body, TaskRunner, BlockWorld and HelperInventory; only Paper is mocked. */
class TaskAuthorityPaperTest extends HelperBodiesFixture {
    HelperBodies helpers;
    HelperBodies.Body body;
    Block target;
    EntityEquipment equipment;
    PluginManager events;
    TaskRunner runner;
    AtomicLong now = new AtomicLong();
    List<Result> results = new ArrayList<>();
    Action dig = new Action("dig", "mc.dig", "unused", 10, Map.of("x",1,"y",77,"z",0));

    @BeforeEach @SuppressWarnings("unchecked") void host() throws Exception {
        config.set("creative-helper", true);
        config.set("require-owner-online", false);
        config.set("enforce-claims", false);
        config.set("claim-radius",8);
        when(world.getMinHeight()).thenReturn(-64); when(world.getMaxHeight()).thenReturn(320);
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        helpers = new HelperBodies(plugin);
        command(helpers,owner,"spawn","Pip");
        command(helpers,owner,"claim");
        var field = HelperBodies.class.getDeclaredField("bodies"); field.setAccessible(true);
        body = ((Map<String,HelperBodies.Body>)field.get(helpers)).values().iterator().next();
        equipment = mock(EntityEquipment.class);
        when(body.entity.getEquipment()).thenReturn(equipment);
        ItemStack empty = mock(ItemStack.class); when(empty.getType()).thenReturn(Material.AIR);
        when(equipment.getItemInMainHand()).thenReturn(empty);
        body.actor = owner;
        target = mock(Block.class);
        when(world.getBlockAt(1,77,0)).thenReturn(target);
        when(target.getLocation()).thenAnswer(c -> new Location(world,1,77,0));
        when(target.getWorld()).thenReturn(world); when(world.getUID()).thenReturn(UUID.randomUUID());
        when(target.getType()).thenReturn(Material.STONE);
        BlockState state = mock(BlockState.class); when(state.getType()).thenReturn(Material.STONE);
        when(target.getState()).thenReturn(state);
        BlockData data = mock(BlockData.class); when(data.getAsString()).thenReturn("minecraft:stone");
        when(target.getBlockData()).thenReturn(data);
        events = mock(PluginManager.class); bukkit.when(Bukkit::getPluginManager).thenReturn(events);
        runner = new TaskRunner(body, now::get, (id,pos) -> {});
    }
    void submit() { runner.submit(dig,results::add); assertNotNull(runner.activeId()); }
    void tick() { now.addAndGet(50); runner.tick(); }
    void unchanged() { verify(target,never()).setType(any(Material.class),anyBoolean()); }

    @Test void unchangedHostCommitsThroughProductionPort() {
        submit(); tick(); assertEquals("broken",results.getFirst().code());
        verify(target).setType(Material.AIR,false);
    }
    @ParameterizedTest @ValueSource(strings={"chunk","entity","claim"})
    void staleAdmissionCannotAuthorizeExecution(String change) {
        submit(); // live admission succeeded, then the world changes without publishing state
        switch(change) {
            case "chunk" -> when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(false);
            case "entity" -> when(body.entity.isValid()).thenReturn(false);
            case "claim" -> moveClaimAway();
        }
        clearInvocations(world); tick(); unchanged();
        assertNotEquals("done",results.getFirst().status());
        if(change.equals("chunk")) verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
    }
    void moveClaimAway() {
        config.set("enforce-claims",true);
        when(owner.getLocation()).thenReturn(new Location(world,100,77,100));
        command(helpers,owner,"claim");
    }
    void transition(String change) throws Exception {
        switch(change) {
            case "owner" -> body.entity.getPersistentDataContainer().set(new NamespacedKey(plugin,"owner"),
                PersistentDataType.STRING,UUID.randomUUID().toString());
            case "owner-aba" -> {
                var key=new NamespacedKey(plugin,"owner");
                body.entity.getPersistentDataContainer().set(key,PersistentDataType.STRING,UUID.randomUUID().toString());
                helpers.handle(new Action("owner-change-probe", "mc.dig", body.id,10,dig.args()),
                    result -> assertEquals("authority_revoked",result.code()));
                body.entity.getPersistentDataContainer().set(key,PersistentDataType.STRING,body.owner.toString());
            }
            case "claim", "claim-aba" -> {
                if(change.equals("claim-aba")) {
                    when(owner.getLocation()).thenReturn(new Location(world,100,77,100));
                    command(helpers,owner,"claim");
                    long intermediate=body.authorityGeneration();
                    when(owner.getLocation()).thenReturn(new Location(world,0,77,0));
                    command(helpers,owner,"claim");
                    assertTrue(body.authorityGeneration()>intermediate);
                } else {
                    long before=body.authorityGeneration();
                    command(helpers,owner,"claim"); // identical world/center must still revoke
                    assertTrue(body.authorityGeneration()>before);
                }
            }
            case "kit" -> config.set("optional-acts.attack",true);
            case "kit-aba" -> {
                config.set("creative-helper",false); helpers.authorityChanged();
                config.set("creative-helper",true); helpers.authorityChanged();
            }
            case "session" -> {
                var field=HelperBodies.class.getDeclaredField("endpoint");field.setAccessible(true);
                field.set(helpers,mock(Endpoint.class));
                helpers.opened(new Session(helpers)); helpers.opened(new Session(helpers));
            }
            default -> fail(change);
        }
    }
    @ParameterizedTest @ValueSource(strings={"owner","owner-aba","claim","claim-aba","kit","kit-aba","session"})
    void oldGenerationCannotRunAfterHostTransition(String change) throws Exception {
        submit(); long old=body.authorityGeneration(); transition(change);
        assertTrue(body.authorityGeneration()>old); tick(); unchanged();
        assertEquals("authority_revoked",results.getFirst().code());
    }
    @ParameterizedTest @ValueSource(strings={"owner","owner-aba","claim","claim-aba","kit","kit-aba","session"})
    void callbackRevocationFencesTheActualBlockEffect(String change) {
        submit();
        doAnswer(c -> { transition(change); return null; }).when(events).callEvent(any(BlockBreakEvent.class));
        tick(); unchanged();
        assertEquals("authority_revoked",results.getFirst().code());
        assertEquals(1,results.size());
    }
    @Test void observedTargetEntityIdIsResolvedAgainAtRpcExecution() {
        UUID id=UUID.randomUUID(); Mob targetEntity=mock(Mob.class);
        when(targetEntity.isValid()).thenReturn(true); when(targetEntity.getWorld()).thenReturn(world);
        when(targetEntity.getLocation()).thenReturn(new Location(world,2,77,0));
        when(world.getEntity(id)).thenReturn(targetEntity);
        String wireId="e_"+id;
        Vec3 observed=body.targetPosition(wireId); assertNotNull(observed);
        when(targetEntity.isValid()).thenReturn(false);
        helpers.handle(new Action("gone-target", "mc.goto",body.id,10,Map.of("entity",wireId)),results::add);
        assertEquals("no_path",results.getFirst().code());
        assertNull(body.runner.activeId()); verify(body.entity,never()).teleport(any(Location.class));
    }
    @Test void unloadedChunkAfterProtectionCannotBeReadOrMutated() {
        submit();
        doAnswer(c -> {
            when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(false);
            clearInvocations(world); return null;
        }).when(events).callEvent(any(BlockBreakEvent.class));
        tick(); unchanged();
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
        assertEquals("interrupted",results.getFirst().code());
    }
    @Test void staleInventoryObservationCannotAdmitPlaceAtRpcExecution() {
        config.set("creative-helper",false);
        ItemStack stock=mock(ItemStack.class); when(stock.getType()).thenReturn(Material.DIRT);
        when(stock.getAmount()).thenReturn(1); when(stock.clone()).thenReturn(stock);
        when(equipment.getItemInMainHand()).thenReturn(stock);
        ItemStack[] observed=body.inventory.snapshot(); assertNotNull(observed[0]);
        when(equipment.getItemInMainHand()).thenReturn(null);
        helpers.handle(new Action("place", "mc.place", body.id, 10,
            Map.of("x",1,"y",77,"z",0,"block","minecraft:dirt")),results::add);
        assertEquals("no_item",results.getFirst().code()); unchanged();
        assertNotNull(observed[0],"stale observed stock remains advisory");
    }
    @ParameterizedTest @ValueSource(strings={"chunk","entity","claim"})
    void staleObservationCannotAdmitAtRpcExecution(String change) {
        assertNull(body.blockWorld.check(dig,null)); // earlier valid observation/admission
        switch(change) {
            case "chunk" -> when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(false);
            case "entity" -> when(body.entity.isValid()).thenReturn(false);
            case "claim" -> moveClaimAway();
        }
        clearInvocations(world);
        helpers.handle(new Action("rpc", "mc.dig", body.id,10,dig.args()),results::add);
        assertEquals(switch(change) {
            case "chunk" -> "out_of_reach"; case "entity" -> "body_gone"; default -> "not_in_claim";
        },results.getFirst().code());
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt()); unchanged();
    }
    @Test void callbackInventoryEditIsRejectedWithoutPolicyRevision() {
        submit(); long stamp=body.authorityGeneration();
        doAnswer(c -> {
            ItemStack stock=mock(ItemStack.class); when(stock.getType()).thenReturn(Material.DIRT);
            when(stock.getAmount()).thenReturn(1); when(stock.clone()).thenReturn(stock);
            when(equipment.getItemInMainHand()).thenReturn(stock);
            return null;
        }).when(events).callEvent(any(BlockBreakEvent.class));
        tick(); unchanged();
        assertEquals(stamp,body.authorityGeneration());
        assertEquals("interrupted",results.getFirst().code());
        verify(equipment,never()).setItemInMainHand(any());
    }
    @Test @SuppressWarnings("unchecked") void adoptionWithChangedPdcOwnerGetsFreshHostGeneration() throws Exception {
        helpers.handle(new Action("old-owner", "mc.dig", body.id,10,dig.args()),results::add);
        assertNotNull(body.runner.activeId()); long old=body.authorityGeneration();
        var unload=mock(org.bukkit.event.world.EntitiesUnloadEvent.class);
        when(unload.getEntities()).thenReturn(List.of(body.entity)); helpers.unloaded(unload);
        assertEquals("body_gone",results.getFirst().code());
        UUID nextOwner=UUID.randomUUID();
        body.entity.getPersistentDataContainer().set(new NamespacedKey(plugin,"owner"),PersistentDataType.STRING,nextOwner.toString());
        Chunk chunk=mock(Chunk.class); when(chunk.getWorld()).thenReturn(world);
        var load=mock(org.bukkit.event.world.EntitiesLoadEvent.class);
        when(load.getChunk()).thenReturn(chunk); when(load.getEntities()).thenReturn(List.of(body.entity));
        helpers.loaded(load);
        var field=HelperBodies.class.getDeclaredField("bodies");field.setAccessible(true);
        var adopted=((Map<String,HelperBodies.Body>)field.get(helpers)).get(body.id);
        assertNotSame(body,adopted); assertEquals(nextOwner,adopted.owner);
        assertTrue(adopted.authorityGeneration()>old); unchanged();
        assertEquals("authority_revoked",body.workRefusal());
    }
    @Test void creativeFlightPreparesTheLiveDestinationBeforeTeleport() {
        var border = mock(WorldBorder.class);
        when(world.getWorldBorder()).thenReturn(border);
        when(border.isInside(any(Location.class))).thenReturn(true);
        body.prepareTravel(new Vec3(256,100,256));
        verify(world).getChunkAt(16,16);
        config.set("enforce-claims",true);
        clearInvocations(world);
        body.prepareTravel(new Vec3(256,100,256));
        verify(world,never()).getChunkAt(anyInt(),anyInt());
    }
    @Test void directPdcOwnerChangeNeverAdmitsWorkForTheFinalOldOwner() {
        body.entity.getPersistentDataContainer().set(new NamespacedKey(plugin,"owner"),PersistentDataType.STRING,UUID.randomUUID().toString());
        runner.submit(dig,results::add);
        assertEquals("authority_revoked",results.getFirst().code()); unchanged();
    }
}
