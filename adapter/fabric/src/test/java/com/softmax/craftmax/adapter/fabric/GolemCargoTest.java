package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import net.fabricmc.fabric.api.attachment.v1.AttachmentTarget;
import net.minecraft.core.component.DataComponents;
import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.EquipmentSlot;
import net.minecraft.world.entity.ai.navigation.PathNavigation;
import net.minecraft.world.entity.animal.golem.IronGolem;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.phys.AABB;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Native item/block/container types, mocked server and Fabric attachment target.
 * Codec recovery is tested separately from live Fabric entity-NBT qualification.
 */
class GolemCargoTest {
    @TempDir Path dir;
    NativePortTest f;
    FabricBody body;
    AtomicReference<FabricCargo.Reserve> reserve;
    @BeforeAll static void bootstrap(){
        NativePortTest.bootstrap();
        // Vanilla JUnit does not apply Fabric's attachment mixins (registry sync uses
        // an accessor mixin). Mock only registration; exercise the real cargo/codec.
        try(var registry=mockStatic(net.fabricmc.fabric.api.attachment.v1.AttachmentRegistry.class)) {
            var type=mock(net.fabricmc.fabric.api.attachment.v1.AttachmentType.class);
            registry.when(()->net.fabricmc.fabric.api.attachment.v1.AttachmentRegistry.createPersistent(
                net.minecraft.resources.Identifier.fromNamespaceAndPath("craftmax","golem_reserve"),FabricCargo.Reserve.CODEC)).thenReturn(type);
            FabricCargo.register();
            registry.verify(()->net.fabricmc.fabric.api.attachment.v1.AttachmentRegistry.createPersistent(
                net.minecraft.resources.Identifier.fromNamespaceAndPath("craftmax","golem_reserve"),FabricCargo.Reserve.CODEC));
        }
    }
    @BeforeEach void setup() throws Exception {
        f=new NativePortTest();f.dir=dir;f.setup();
        IronGolem entity=mock(IronGolem.class,withSettings().extraInterfaces(AttachmentTarget.class));
        when(entity.level()).thenReturn(f.level);when(entity.isAlive()).thenReturn(true);
        when(entity.getNavigation()).thenReturn(mock(PathNavigation.class));
        when(entity.position()).thenReturn(new net.minecraft.world.phys.Vec3(0,64,0));
        when(entity.getEyePosition()).thenReturn(new net.minecraft.world.phys.Vec3(0,65,0));
        when(entity.getBoundingBox()).thenReturn(new AABB(0,64,0,0.5,64.6,0.5));
        when(entity.getItemBySlot(EquipmentSlot.MAINHAND)).thenAnswer(i->f.hand.get());
        doAnswer(i->{f.hand.set(i.getArgument(1));return null;}).when(entity).setItemSlot(eq(EquipmentSlot.MAINHAND),any());
        reserve=new AtomicReference<>();AttachmentTarget attachments=(AttachmentTarget)entity;
        when(attachments.getAttached(FabricCargo.reserveType())).thenAnswer(i->reserve.get());
        when(attachments.setAttached(eq(FabricCargo.reserveType()),any())).thenAnswer(i->reserve.getAndSet(i.getArgument(1)));
        var h=f.body.helper;
        body=spy(new FabricBody(f.runtime,new FabricState.Helper(h.id(),h.owner(),h.name(),h.entity(),h.dimension(),"golem"),entity));
        doReturn(null).when(body).workRefusal();doReturn(f.body.owner()).when(body).owner();
        doReturn(true).when(body).useAllowed(any(),any());
    }
    @AfterEach void cleanup() throws Exception {f.cleanup();}
    Action transfer(String op,String item,int count){return new Action(UUID.randomUUID().toString(),op,body.helper.id(),10,Map.of("x",1,"y",64,"z",0,"item","minecraft:"+item,"count",count));}
    ItemStack named(int count,String name){ItemStack s=new ItemStack(Blocks.DIRT,count);s.set(DataComponents.CUSTOM_NAME,Component.literal(name));return s;}
    ItemStack[] empty(){ItemStack[] s=new ItemStack[9];Arrays.fill(s,ItemStack.EMPTY);return s;}
    int total(ItemStack[] slots){return Arrays.stream(slots).mapToInt(ItemStack::getCount).sum();}
    @Test void mixedMaterialTakeUsesReserveAndAllayStillHasOneSlot() {
        f.hand.set(new ItemStack(Blocks.DIRT,32));f.barrel.setItem(0,new ItemStack(Blocks.STONE,8));
        assertEquals("taken",body.commit(transfer("mc.take","stone",8),()->true).code());
        assertEquals(2,body.inventory().size());assertEquals(32,f.hand.get().getCount());assertTrue(f.barrel.isEmpty());
        assertEquals(8,body.cargo.snapshot()[1].getCount());
        f.barrel.setItem(0,new ItemStack(Blocks.STONE,8));
        assertEquals("inventory_full",f.body.commit(transfer("mc.take","stone",8),()->true).code());
        assertEquals(1,f.body.cargo.capacity());assertEquals(8,f.barrel.getItem(0).getCount());
    }
    @Test void advertisesNineOnlyForGolemAndQueriesAllOccupiedStacks() {
        ItemStack[] slots=empty();for(int i=0;i<9;i++)slots[i]=named(64,"slot"+i);body.cargo.write(slots);
        assertEquals(9,((List<?>)body.query("inventory").get("inventory")).size());
        FabricRuntime runtime=spy(f.runtime);var events=new ArrayList<Map<String,Object>>();
        doAnswer(i->{events.add(i.getArgument(2));return null;}).when(runtime).emit(eq("body.appeared"),any(),anyMap());
        runtime.appeared(body);runtime.appeared(f.body);
        assertEquals(9,((Map<?,?>)events.get(0).get("capabilities")).get("inventory_stacks"));
        assertEquals(1,((Map<?,?>)events.get(1).get("capabilities")).get("inventory_stacks"));
    }
    @Test void nineComponentBearingSlotsEnforceCapacityAndFillMatchingReserveFirst() {
        ItemStack[] slots=empty();for(int i=0;i<9;i++)slots[i]=named(64,"slot"+i);body.cargo.write(slots);
        f.barrel.setItem(0,named(4,"new"));
        assertEquals("inventory_full",body.commit(transfer("mc.take","dirt",4),()->true).code());
        assertEquals(576,total(body.cargo.snapshot()));assertEquals(4,f.barrel.getItem(0).getCount());
        slots[7]=named(62,"slot7");body.cargo.write(slots);f.barrel.setItem(0,named(4,"slot7"));
        var result=body.commit(transfer("mc.take","dirt",4),()->true);
        assertEquals("taken",result.code());assertEquals(2,result.evidence().get("count"));
        assertEquals(64,body.cargo.snapshot()[7].getCount());assertEquals(2,f.barrel.getItem(0).getCount());
    }
    @Test void takeAndStorePreserveDistinctComponentsAcrossSlotsAndBoundActionTo64() {
        f.hand.set(new ItemStack(Blocks.STONE,32));
        f.barrel.setItem(0,named(30,"A"));f.barrel.setItem(1,named(50,"B"));
        var taken=body.commit(transfer("mc.take","dirt",64),()->true);
        assertEquals(64,taken.evidence().get("count"));assertEquals(16,f.barrel.getItem(1).getCount());
        assertEquals(3,body.inventory().size());assertEquals("A",body.cargo.snapshot()[1].getCustomName().getString());
        var stored=body.commit(transfer("mc.store","dirt",64),()->true);
        assertEquals(64,stored.evidence().get("count"));assertEquals(32,total(body.cargo.snapshot()));
        assertEquals(50,f.barrel.getItem(1).getCount());assertEquals("B",f.barrel.getItem(1).getCustomName().getString());
        assertEquals(30,f.barrel.getItem(0).getCount());assertEquals("A",f.barrel.getItem(0).getCustomName().getString());
    }
    @Test void placeAndDigUseReserveWithoutOverwritingUnrelatedHand() {
        ItemStack[] slots=empty();slots[0]=new ItemStack(Blocks.STONE,32);slots[5]=named(2,"build");body.cargo.write(slots);
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.AIR.defaultBlockState());
        assertEquals("placed",body.commit(f.place(),null,()->true).code());
        assertEquals(32,f.hand.get().getCount());assertEquals(1,body.cargo.snapshot()[5].getCount());
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.DIRT.defaultBlockState());
        assertEquals("broken",body.commit(f.action("mc.dig"),null,()->true).code());
        assertEquals(34,total(body.cargo.snapshot()));assertEquals(3,body.inventory().size());
    }
    @Test void useOpenAndTransferCallbacksCannotMutateUnrelatedReserveThenCommit() {
        for(String op:List.of("mc.take","mc.store","mc.view_container")) for(String phase:List.of("use","OPEN","TRANSFER")) {
            if(op.equals("mc.view_container") && phase.equals("TRANSFER"))continue;
            var enabled=new java.util.concurrent.atomic.AtomicBoolean(true);
            ItemStack[] slots=empty();slots[0]=new ItemStack(Blocks.STONE,32);slots[8]=named(5,"before");body.cargo.write(slots);
            f.barrel.setItem(0,new ItemStack(Blocks.DIRT,12));
            Runnable mutate=()->{var changed=body.cargo.snapshot();changed[8]=named(5,"after");body.cargo.write(changed);};
            if(phase.equals("use")) doAnswer(i->{mutate.run();return true;}).when(body).useAllowed(any(),any());
            else {
                doReturn(true).when(body).useAllowed(any(),any());
                FabricContainerEvents.BEFORE.register((p,owner,world,pos,c,a)->{if(enabled.get() && world==f.level && p.name().equals(phase))mutate.run();return true;});
            }
            assertEquals("interrupted",body.commit(transfer(op,"dirt",8),()->true).code(),op+" "+phase);
            assertEquals(12,f.barrel.getItem(0).getCount());assertEquals(37,total(body.cargo.snapshot()));
            assertEquals("after",body.cargo.snapshot()[8].getCustomName().getString());
            enabled.set(false);
        }
    }
    @Test void placementAndBreakCallbacksFenceWholeCargoAndCancellation() {
        ItemStack[] slots=empty();slots[0]=new ItemStack(Blocks.DIRT,32);slots[8]=new ItemStack(Blocks.STONE,4);body.cargo.write(slots);
        Runnable mutate=()->{var changed=body.cargo.snapshot();changed[8]=new ItemStack(Blocks.STONE,3);body.cargo.write(changed);};
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.AIR.defaultBlockState());
        doAnswer(i->{mutate.run();return true;}).when(body).useAllowed(any(),any());
        assertEquals("interrupted",body.commit(f.place(),null,()->true).code());
        doReturn(true).when(body).useAllowed(any(),any());body.cargo.write(slots);
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.DIRT.defaultBlockState());
        net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents.BEFORE.register((world,player,p,s,be)->{if(world==f.level)mutate.run();return true;});
        assertEquals("interrupted",body.commit(f.action("mc.dig"),null,()->true).code());
        verify(f.level,never()).setBlock(any(),any(),anyInt());assertEquals(32,f.hand.get().getCount());
        f.barrel.setItem(0,new ItemStack(Blocks.DIRT,12));
        var active=new java.util.concurrent.atomic.AtomicBoolean(true);
        doAnswer(i->{active.set(false);return true;}).when(body).useAllowed(any(),any());
        assertEquals("interrupted",body.commit(transfer("mc.take","dirt",8),active::get).code());
        assertEquals(12,f.barrel.getItem(0).getCount());
    }
    @Test void attachmentCodecAndReadoptionPreserveSlotsComponentsAndDetachedSnapshots() {
        ItemStack[] slots=empty();slots[0]=new ItemStack(Blocks.STONE,32);slots[2]=named(5,"saved");slots[8]=named(1,"last");body.cargo.write(slots);
        var lookup=net.minecraft.data.registries.VanillaRegistries.createWorldLookup();
        var ops=lookup.createSerializationContext(net.minecraft.nbt.NbtOps.INSTANCE);
        var encoded=FabricCargo.Reserve.CODEC.encodeStart(ops,reserve.get()).getOrThrow();
        reserve.set(FabricCargo.Reserve.CODEC.parse(ops,encoded).getOrThrow());
        var recovered=new FabricBody(f.runtime,body.helper,body.entity);
        assertTrue(recovered.cargo.matches(slots));
        slots[2].shrink(2);assertEquals(5,recovered.cargo.snapshot()[2].getCount());
        var detached=recovered.cargo.snapshot();detached[2].shrink(1);assertEquals(5,recovered.cargo.snapshot()[2].getCount());
        assertEquals("saved",recovered.cargo.snapshot()[2].getCustomName().getString());assertEquals(9,recovered.cargo.capacity());

    }
    @Nested class DismissCargo {
        final GolemCargoTest g=GolemCargoTest.this;
        List<ItemStack> observeDrops(FabricBody body) {
            var drops=new ArrayList<ItemStack>();
            when(body.entity.getX()).thenReturn(2.5);when(body.entity.getY()).thenReturn(64.0);when(body.entity.getZ()).thenReturn(-3.5);
            doAnswer(i->{
                net.minecraft.world.entity.item.ItemEntity item=i.getArgument(0);
                assertTrue(Arrays.stream(body.cargo.snapshot()).allMatch(ItemStack::isEmpty),"drain all slots before any native spawn callback");
                assertEquals(2.5,item.getX());assertEquals(64.0,item.getY());assertEquals(-3.5,item.getZ());
                drops.add(item.getItem().copy());return true;
            }).when(g.f.level).addFreshEntity(any());
            return drops;
        }
        void fill(FabricBody body) {
            ItemStack[] slots=new ItemStack[body.cargo.capacity()];
            for(int i=0;i<slots.length;i++) slots[i]=g.named(i+1,"slot"+i);
            body.cargo.write(slots);
        }
        void assertDrops(List<ItemStack> drops,int size) {
            assertEquals(size,drops.size());
            for(int i=0;i<size;i++) { assertEquals(i+1,drops.get(i).getCount());assertEquals("slot"+i,drops.get(i).getCustomName().getString()); }
        }
        // behavior: helpers.no-loot-carried-drop-once
        @Test void loadedDismissalDrainsAllayAndAllNineGolemSlotsOnce() throws Exception {
            for(FabricBody body:List.of(g.f.body,g.body)) {
                fill(body);var drops=observeDrops(body);
                g.f.runtime.state.helpers.put(body.helper.id(),body.helper);g.f.runtime.bodies.put(body.helper.id(),body);
                g.f.runtime.dismiss(body.helper);g.f.runtime.dismiss(body.helper);
                assertDrops(drops,body.cargo.capacity());verify(body.entity).discard();
                assertTrue(new FabricState(dir).helpers.isEmpty());
            }
        }
        @Test void failedSaveLeavesCargoAndEntityIntact() throws Exception {
            fill(g.body);var before=g.body.cargo.snapshot();var drops=observeDrops(g.body);
            var runtime=g.f.runtime;runtime.state.helpers.put(g.body.helper.id(),g.body.helper);runtime.bodies.put(g.body.helper.id(),g.body);
            // A directory at the atomic temporary-file path deterministically rejects persistence.
            java.nio.file.Files.createDirectory(dir.resolve("state.json.tmp"));
            assertThrows(java.io.IOException.class,()->runtime.dismiss(g.body.helper));
            assertTrue(g.body.cargo.matches(before));assertTrue(drops.isEmpty());verify(g.body.entity,never()).discard();
            assertSame(g.body,runtime.bodies.get(g.body.helper.id()));assertEquals(g.body.helper,runtime.state.helpers.get(g.body.helper.id()));
        }
        @Test void unloadedDismissalDropsOnlyWhenTaggedOrphanIsCleanedUpOnce() throws Exception {
            for(FabricBody body:List.of(g.f.body,g.body)) {
                fill(body);var drops=observeDrops(body);var runtime=g.f.runtime;
                runtime.state.helpers.put(body.helper.id(),body.helper);runtime.dismiss(body.helper);
                assertTrue(drops.isEmpty());
                when(body.entity.entityTags()).thenReturn(Set.of("craftmax.helper"));when(body.entity.getUUID()).thenReturn(body.helper.entity());
                runtime.adopt(body.entity);assertTrue(drops.isEmpty());
                runtime.tick();runtime.adopt(body.entity);runtime.tick();
                assertDrops(drops,body.cargo.capacity());
            }
        }
        // behavior: helpers.no-loot-carried-drop-once
        @Test void refusedInsertionRetainsOnlyUndeliveredCargoAcrossDismissAndOrphanRetries() throws Exception {
            for(FabricBody body:List.of(g.f.body,g.body)) for(boolean unloaded:List.of(false,true))
                for(int prefix:List.of(0,body.cargo.capacity()-1)) for(boolean reentrant:List.of(false,true)) {
                    var runtime=g.f.runtime;
                    reset(body.entity); // Restore only native ports used by retirement/cleanup below.
                    when(body.entity.level()).thenReturn(g.f.level);
                    when(body.entity.getItemBySlot(EquipmentSlot.MAINHAND)).thenAnswer(i->g.f.hand.get());
                    doAnswer(i->{g.f.hand.set(i.getArgument(1));return null;}).when(body.entity).setItemSlot(eq(EquipmentSlot.MAINHAND),any());
                    if(body.cargo.capacity()==9) {
                        AttachmentTarget target=(AttachmentTarget)body.entity;
                        when(target.getAttached(FabricCargo.reserveType())).thenAnswer(i->g.reserve.get());
                        when(target.setAttached(eq(FabricCargo.reserveType()),any())).thenAnswer(i->g.reserve.getAndSet(i.getArgument(1)));
                    }
                    when(body.entity.entityTags()).thenReturn(Set.of("craftmax.helper"));
                    when(body.entity.getUUID()).thenReturn(body.helper.entity());
                    var removed=new java.util.concurrent.atomic.AtomicBoolean();
                    when(body.entity.isRemoved()).thenAnswer(i->removed.get());
                    doAnswer(i->{removed.set(true);return null;}).when(body.entity).discard();
                    fill(body);var original=body.cargo.snapshot();var drops=new ArrayList<ItemStack>();
                    var accepting=new java.util.concurrent.atomic.AtomicBoolean(false);
                    doAnswer(i->{
                        assertEquals(0,g.total(body.cargo.snapshot()),"drain before every native callback");
                        // Exercise nested dismissal and end-of-tick cleanup while cargo is in flight.
                        if(reentrant) {runtime.dismiss(body.helper);runtime.adopt(body.entity);runtime.tick();}
                        assertFalse(removed.get(),"in-flight cargo must pin its carrier");
                        if(!accepting.get() && drops.size()>=prefix)return false;
                        net.minecraft.world.entity.item.ItemEntity item=i.getArgument(0);
                        drops.add(item.getItem().copy());return true;
                    }).when(g.f.level).addFreshEntity(any());
                    runtime.bodies.clear();runtime.state.helpers.put(body.helper.id(),body.helper);
                    if(!unloaded)runtime.bodies.put(body.helper.id(),body);
                    runtime.dismiss(body.helper);
                    if(unloaded) {runtime.adopt(body.entity);runtime.tick();}
                    assertEquals(prefix,drops.size());assertConserved(original,drops,body.cargo.snapshot());
                    assertFalse(removed.get());verify(body.entity,never()).discard();
                    assertTrue(new FabricState(dir).helpers.isEmpty(),"retirement stays durable during recovery");
                    runtime.dismiss(body.helper);runtime.tick();runtime.adopt(body.entity);runtime.tick();
                    assertEquals(prefix,drops.size(),"successful prefix is never replayed");
                    assertConserved(original,drops,body.cargo.snapshot());verify(body.entity,never()).discard();
                    accepting.set(true);runtime.tick();
                    assertEquals(body.cargo.capacity(),drops.size());assertConserved(original,drops,body.cargo.snapshot());
                    assertEquals(0,g.total(body.cargo.snapshot()));verify(body.entity).discard();
                    runtime.tick();runtime.dismiss(body.helper);runtime.tick();
                    assertEquals(body.cargo.capacity(),drops.size());verify(body.entity).discard();
                }
        }
        void assertConserved(ItemStack[] original,List<ItemStack> drops,ItemStack[] retained) {
            for(ItemStack expected:original) {
                int spawned=drops.stream().filter(s->ItemStack.isSameItemSameComponents(s,expected)).mapToInt(ItemStack::getCount).sum();
                int carried=Arrays.stream(retained).filter(s->ItemStack.isSameItemSameComponents(s,expected)).mapToInt(ItemStack::getCount).sum();
                assertEquals(expected.getCount(),spawned+carried,expected.getCustomName().getString());
            }
            assertEquals(g.total(original),drops.stream().mapToInt(ItemStack::getCount).sum()+g.total(retained));
        }
        @Test void emptyCargoCreatesNoItems() throws Exception {
            var drops=observeDrops(g.body);var runtime=g.f.runtime;
            runtime.state.helpers.put(g.body.helper.id(),g.body.helper);runtime.bodies.put(g.body.helper.id(),g.body);
            runtime.dismiss(g.body.helper);assertTrue(drops.isEmpty());
        }
    }
}
