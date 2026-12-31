package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.nio.file.*;
import java.util.*;
import net.minecraft.world.entity.item.ItemEntity;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.Blocks;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Mocked native ports, not live Fabric loot physics. */
class FabricDismissCargoTest {
    @TempDir Path dir;
    GolemCargoTest g;
    @BeforeAll static void bootstrap() { GolemCargoTest.bootstrap(); }
    @BeforeEach void setup() throws Exception { g=new GolemCargoTest();g.dir=dir;g.setup(); }
    @AfterEach void cleanup() throws Exception { g.cleanup(); }

    List<ItemStack> observeDrops(FabricBody body) {
        var drops=new ArrayList<ItemStack>();
        when(body.entity.getX()).thenReturn(2.5);when(body.entity.getY()).thenReturn(64.0);when(body.entity.getZ()).thenReturn(-3.5);
        when(g.f.level.addFreshEntity(any())).thenAnswer(i->{
            ItemEntity item=i.getArgument(0);
            assertTrue(Arrays.stream(body.cargo.snapshot()).allMatch(ItemStack::isEmpty),"drain all slots before any native spawn callback");
            assertEquals(2.5,item.getX());assertEquals(64.0,item.getY());assertEquals(-3.5,item.getZ());
            drops.add(item.getItem().copy());return true;
        });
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
        // A regular file in place of the state directory deterministically rejects persistence.
        Path blocker=dir.resolve("blocked");Files.writeString(blocker,"not a directory");
        var stateFile=FabricState.class.getDeclaredField("file");stateFile.setAccessible(true);
        stateFile.set(runtime.state,blocker.resolve("state.json"));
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
    @Test void emptyCargoCreatesNoItems() throws Exception {
        var drops=observeDrops(g.body);var runtime=g.f.runtime;
        runtime.state.helpers.put(g.body.helper.id(),g.body.helper);runtime.bodies.put(g.body.helper.id(),g.body);
        runtime.dismiss(g.body.helper);assertTrue(drops.isEmpty());
    }
}
