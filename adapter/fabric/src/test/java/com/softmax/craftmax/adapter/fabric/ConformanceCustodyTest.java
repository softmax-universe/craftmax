package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.concurrent.atomic.*;
import net.minecraft.core.BlockPos;
import net.minecraft.world.phys.Vec3;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

class ConformanceCustodyTest {
    @TempDir java.nio.file.Path dir;
    NativePortTest f;
    FabricRuntime integrated;
    @BeforeAll static void bootstrap(){NativePortTest.bootstrap();}
    @BeforeEach void setup() throws Exception {f=new NativePortTest();f.dir=dir;f.setup();}
    @AfterEach void cleanup() throws Exception {if(integrated!=null)integrated.endpoint.shutdown();f.cleanup();}
    @Test void pickupRequiresBodyInsideStrictClaimNotOnlineRoamMargin() {
        when(f.entity.blockPosition()).thenReturn(new BlockPos(8,64,0));
        assertTrue(f.body.canRoam(new com.softmax.craftmax.adapter.core.Vec3(8,64,0)));
        assertEquals("not_in_claim",f.body.commit(f.action("mc.pickup"),()->true).code());
        assertTrue(f.hand.get().isEmpty());
    }
    @Test void claimCallbackCannotMoveDropAcrossBoundaryDuringFinalValidation() throws Exception {
        var item=f.drop(3);AtomicInteger calls=new AtomicInteger();
        var props=new Properties(); props.setProperty("port","0"); props.setProperty("enforce-claims","true");
        integrated=new FabricRuntime(f.runtime.server,dir,props,ref->new CraftmaxHostSpi((o,w,p)->{
            boolean allowed=ref.claims().allows(o,w,p);
            if(p.x()==3 && calls.incrementAndGet()==2) {
                when(item.position()).thenReturn(new Vec3(8.1,64,0));when(item.blockPosition()).thenReturn(new BlockPos(8,64,0));
            }
            return allowed;
        },ref.moderator(),ref.ageClasses(),null,null));
        var body=spy(new FabricBody(integrated,f.body.helper,f.entity));
        doReturn(f.body.owner()).when(body).owner();doReturn(null).when(body).workRefusal();
        assertEquals("interrupted",body.commit(f.action("mc.pickup"),()->true).code());
        assertEquals(2,calls.get());verify(item,never()).setItem(any());verify(item,never()).discard();assertTrue(f.hand.get().isEmpty());
    }
    @Test void fullPickupDefersUnloadUntilAllNativeStockAndCargoAreCommitted() {
        var first=f.drop(3);var second=f.drop(4);
        when(first.getUUID()).thenReturn(new UUID(0,1));when(second.getUUID()).thenReturn(new UUID(0,2));
        when(f.level.getEntitiesOfClass(eq(net.minecraft.world.entity.item.ItemEntity.class),any(net.minecraft.world.phys.AABB.class))).thenReturn(List.of(first,second));
        AtomicBoolean active=new AtomicBoolean(true);
        var firstStack=new AtomicReference<>(first.getItem());var secondStack=new AtomicReference<>(second.getItem());
        when(first.getItem()).thenAnswer(i->firstStack.get());when(second.getItem()).thenAnswer(i->secondStack.get());
        doAnswer(i->{firstStack.set(i.getArgument(0));return null;}).when(first).setItem(any());
        doAnswer(i->{secondStack.set(i.getArgument(0));return null;}).when(second).setItem(any());
        // Models Fabric's synchronous ENTITY_UNLOAD kill listener on native discard.
        doAnswer(i->{active.set(false);return null;}).when(first).discard();
        doAnswer(i->{active.set(false);return null;}).when(second).discard();
        assertEquals("picked_up",f.body.commit(f.action("mc.pickup"),active::get).code());
        assertTrue(active.get());verify(first,never()).discard();verify(second,never()).discard();
        assertTrue(firstStack.get().isEmpty());assertTrue(secondStack.get().isEmpty());assertEquals(7,f.hand.get().getCount());
        // Vanilla's later empty-stack removal cannot interrupt a partially committed pickup.
        first.discard();assertFalse(active.get());assertEquals(7,f.hand.get().getCount());assertTrue(secondStack.get().isEmpty());
    }
    @Test void crossHalfClaimCannotLockPreviouslyCheckedHalfBeforeInitialSnapshot() {
        crossHalfPolicyMutation(false,false);
    }
    @Test void crossHalfClaimCannotAddLootBeforeInitialSnapshot() {
        crossHalfPolicyMutation(true,false);
    }
    @Test void crossHalfClaimCannotLockPreviouslyCheckedHalfDuringRevalidation() {
        crossHalfPolicyMutation(false,true);
    }
    @Test void crossHalfClaimCannotAddLootDuringRevalidation() {
        crossHalfPolicyMutation(true,true);
    }
    void crossHalfPolicyMutation(boolean loot,boolean later) {
        var p=f.target;var other=p.south();
        var right=net.minecraft.world.level.block.Blocks.CHEST.defaultBlockState()
            .setValue(net.minecraft.world.level.block.ChestBlock.TYPE,net.minecraft.world.level.block.state.properties.ChestType.RIGHT)
            .setValue(net.minecraft.world.level.block.ChestBlock.FACING,net.minecraft.core.Direction.WEST);
        var left=right.setValue(net.minecraft.world.level.block.ChestBlock.TYPE,net.minecraft.world.level.block.state.properties.ChestType.LEFT);
        // Explicit stable native inventory topology; policy mutation is independent of facing.
        doReturn(List.of(p,other)).when(f.body).containerPositions(p);doReturn(List.of(p,other)).when(f.body).containerPositions(other);
        when(f.level.getBlockState(p)).thenReturn(right);when(f.level.getBlockState(other)).thenReturn(left);
        var a=spy(new net.minecraft.world.level.block.entity.ChestBlockEntity(p,right));
        var b=new net.minecraft.world.level.block.entity.ChestBlockEntity(other,left);
        a.setItem(0,new net.minecraft.world.item.ItemStack(net.minecraft.world.level.block.Blocks.DIRT,12));
        when(f.level.getBlockEntity(p)).thenReturn(a);when(f.level.getBlockEntity(other)).thenReturn(b);
        AtomicInteger calls=new AtomicInteger();
        doAnswer(i->{
            if(calls.incrementAndGet()==(later?2:1)) {
                if(loot) a.setLootTable(net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.LOOT_TABLE,
                    net.minecraft.resources.Identifier.parse("minecraft:chests/simple_dungeon")));
                else doReturn(true).when(a).isLocked();
                clearInvocations(a);
            }
            return true;
        }).when(f.body).claimed(other);
        f.allowed(true);
        assertEquals(later?"interrupted":"not_in_claim",f.body.commit(f.action("mc.take"),()->true).code());
        verify(a,never()).getItem(anyInt());verify(a,never()).setItem(anyInt(),any());assertTrue(f.hand.get().isEmpty());
        assertEquals(later?2:1,calls.get());
    }
    @Test void snapshotAgePolicyDismissalCannotEmitStateOrResurrectRoster() throws Exception {
        AtomicInteger calls=new AtomicInteger();
        integrated=spy(new FabricRuntime(f.runtime.server,dir,new Properties(),ref->new CraftmaxHostSpi(ref.claims(),ref.moderator(),o->{
            calls.incrementAndGet();
            try {integrated.dismiss(f.body.helper);}catch(java.io.IOException e){throw new RuntimeException(e);}
            return "minor";
        },null,null)));
        var body=spy(new FabricBody(integrated,f.body.helper,f.entity));
        doReturn(f.body.owner()).when(body).owner();doReturn(null).when(body).workRefusal();
        doNothing().when(body).tickTasks();doNothing().when(body).tickBody();
        var player=f.body.owner();when(player.getUUID()).thenReturn(f.body.helper.owner());
        when(player.blockPosition()).thenReturn(new BlockPos(3,64,0));doReturn(net.minecraft.world.entity.EntityTypes.PLAYER).when(player).getType();
        when(f.level.getEntities(eq(f.entity),any(net.minecraft.world.phys.AABB.class),any(java.util.function.Predicate.class))).thenReturn(List.of(player));
        when(f.entity.chunkPosition()).thenReturn(new net.minecraft.world.level.ChunkPos(0,0));
        var endpoint=mock(com.softmax.craftmax.adapter.wire.Endpoint.class);when(endpoint.statePerSMax()).thenReturn(20);when(endpoint.connected(any())).thenReturn(true);
        var field=FabricRuntime.class.getDeclaredField("endpoint");field.setAccessible(true);field.set(integrated,endpoint);
        integrated.bodies.put(body.helper.id(),body);integrated.state.helpers.put(body.helper.id(),body.helper);
        integrated.connection=new Object();
        var ticks=FabricRuntime.class.getDeclaredField("ticks");ticks.setAccessible(true);ticks.setInt(integrated,19);
        integrated.tick();
        assertEquals(1,calls.get());verify(endpoint,never()).event(eq("mc.state"),anyString(),anyMap());
        assertFalse(integrated.bodies.containsKey(body.helper.id()));assertFalse(integrated.state.helpers.containsKey(body.helper.id()));
        integrated.state.save();assertFalse(new FabricState(dir).helpers.containsKey(body.helper.id()));
    }
    @Test void selectionIncludesHighestNativeBlockLayer() {
        var r=f.runtime;var player=f.body.owner();when(player.getUUID()).thenReturn(f.body.helper.owner());
        when(f.level.getMinY()).thenReturn(-64);when(f.level.getMaxY()).thenReturn(319);
        r.bodies.put(f.body.helper.id(),f.body);r.connection=new Object();
        assertTrue(r.select(player,new BlockPos(0,319,0)));assertTrue(r.select(player,new BlockPos(1,319,1)));
        assertNotNull(f.body.region);assertEquals(319,f.body.region.max().y());assertEquals(319,f.body.region.min().y());
    }
    @Test void clickUsesHostAgeClassRatherThanPersistedLocalAdult() throws Exception {
        integrated=spy(new FabricRuntime(f.runtime.server,dir,new Properties(),ref->new CraftmaxHostSpi(ref.claims(),ref.moderator(),o->"minor",null,null)));
        integrated.state.classes.put(f.body.helper.owner(),"adult");integrated.bodies.put(f.body.helper.id(),f.body);
        integrated.state.helpers.put(f.body.helper.id(),f.body.helper);
        when(f.body.owner().getUUID()).thenReturn(f.body.helper.owner());
        when(f.body.owner().blockPosition()).thenReturn(new BlockPos(0,64,0));
        doNothing().when(integrated).emit(anyString(),any(),anyMap());
        var endpoint=mock(com.softmax.craftmax.adapter.wire.Endpoint.class);when(endpoint.connected(any())).thenReturn(true);
        var field=FabricRuntime.class.getDeclaredField("endpoint");field.setAccessible(true);field.set(integrated,endpoint);
        integrated.connection=new Object();
        integrated.clicked(f.body.owner(),f.entity);
        verify(integrated).emit(eq("mc.clicked"),eq(f.body),argThat(data->"minor".equals(data.get("data_class"))));
    }
    @Test void restorationDoesNotReacquireOfflineKilledOrExcludedHelpers() throws Exception {
        var r=f.runtime;var h=f.body.helper;r.state.helpers.put(h.id(),h);
        assertEquals(List.of(h),r.restorationHelpers());
        r.state.kill(h.id(),true);assertTrue(r.restorationHelpers().isEmpty());r.state.kill(h.id(),false);
        r.state.opening(new StagedOpening("none",0,Set.of()));assertTrue(r.restorationHelpers().isEmpty());
        r.state.opening(new StagedOpening("all",0,Set.of()));
        when(r.server.getPlayerList().getPlayer(h.owner())).thenReturn(null);
        r.bodies.clear();assertTrue(r.restorationHelpers().isEmpty(),"an unloaded offline roster is not fresh loading authority");
    }
}
