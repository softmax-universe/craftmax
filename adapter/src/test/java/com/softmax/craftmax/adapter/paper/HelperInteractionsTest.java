package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.Result;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.block.data.BlockData;
import org.bukkit.block.data.type.Gate;
import org.bukkit.entity.Allay;
import org.bukkit.entity.Mob;
import org.bukkit.entity.Player;
import org.bukkit.event.Event;
import org.bukkit.event.block.BlockIgniteEvent;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.Damageable;
import org.bukkit.plugin.PluginManager;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.MockedStatic;

class HelperInteractionsTest {
    // Paper's registries must be bootstrapped before Bukkit is statically mocked, whatever the test order.
    static { PaperAttributes.initialize(); }
    private final World world = mock(World.class);
    private final Mob body = mock(Allay.class);
    private final Player owner = mock(Player.class);
    private final HelperInventory inventory = mock(HelperInventory.class);
    private final PluginManager plugins = mock(PluginManager.class);
    private final MockedStatic<Bukkit> bukkit = mockStatic(Bukkit.class);
    // Material.isAir() consults the server registry, so empty cells use a stand-in material.
    private final Material air = mock(Material.class);
    private final Map<String, Material> types = new HashMap<>();
    private final Map<String, Block> blocks = new HashMap<>();
    private final Set<String> unclaimed = new HashSet<>();
    private final AtomicBoolean active = new AtomicBoolean(true), reachable = new AtomicBoolean(true), ownerOnline = new AtomicBoolean(true);
    private final List<Event> events = new ArrayList<>();
    private Consumer<Event> callback = e -> {};
    private boolean portalForms = true;
    private ItemStack[] slots = {null};
    private final ItemStack lighter = mock(ItemStack.class);
    private final Damageable wear = mock(Damageable.class);
    private final HelperInteractions port;

    HelperInteractionsTest() {
        when(air.isAir()).thenReturn(true);
        bukkit.when(Bukkit::getPluginManager).thenReturn(plugins);
        doAnswer(call -> { events.add(call.getArgument(0)); callback.accept(call.getArgument(0)); return null; }).when(plugins).callEvent(any());
        when(world.getMinHeight()).thenReturn(-64); when(world.getMaxHeight()).thenReturn(320);
        when(world.isChunkLoaded(anyInt(), anyInt())).thenReturn(true);
        when(world.getEnvironment()).thenReturn(World.Environment.NORMAL);
        when(world.getBlockAt(anyInt(), anyInt(), anyInt())).thenAnswer(call -> block(call.getArgument(0), call.getArgument(1), call.getArgument(2)));
        when(body.getWorld()).thenReturn(world); when(body.isValid()).thenReturn(true);
        when(owner.isOnline()).thenReturn(true); when(owner.getWorld()).thenReturn(world);
        when(inventory.snapshot()).thenAnswer(call -> slots.clone());
        doAnswer(call -> { slots = ((ItemStack[])call.getArgument(0)).clone(); return null; }).when(inventory).write(any());
        when(lighter.getType()).thenReturn(Material.FLINT_AND_STEEL); when(lighter.getAmount()).thenReturn(1);
        when(lighter.clone()).thenReturn(lighter); when(lighter.getItemMeta()).thenReturn(wear);
        port = new HelperInteractions(body, inventory, () -> ownerOnline.get() ? owner : null,
            at -> !unclaimed.contains(key(at.getBlockX(), at.getBlockY(), at.getBlockZ())), b -> reachable.get());
    }
    @AfterEach void close() { bukkit.close(); }

    private static String key(int x, int y, int z) { return x + "," + y + "," + z; }
    private Block block(int x, int y, int z) {
        return blocks.computeIfAbsent(key(x, y, z), k -> {
            Block b = mock(Block.class);
            when(b.getX()).thenReturn(x); when(b.getY()).thenReturn(y); when(b.getZ()).thenReturn(z);
            when(b.getType()).thenAnswer(call -> types.getOrDefault(k, air));
            doAnswer(call -> {
                types.put(k, call.getArgument(0));
                // Stand-in for the server: fire inside a valid frame becomes a portal.
                if (call.getArgument(0) == Material.FIRE && portalForms)
                    for (String cell : interior) types.put(cell, Material.NETHER_PORTAL);
                return null;
            }).when(b).setType(any(Material.class), anyBoolean());
            return b;
        });
    }
    private final List<String> interior = new ArrayList<>();
    private void frame(String axis) {
        boolean x = axis.equals("x");
        for (int up = 0; up < 3; up++) for (int along = 0; along < 2; along++) interior.add(x ? key(along, 64 + up, 0) : key(0, 64 + up, along));
        for (int along = 0; along < 2; along++) for (int level : new int[] {63, 67}) types.put(x ? key(along, level, 0) : key(0, level, along), Material.OBSIDIAN);
        for (int up = 0; up < 3; up++) for (int side : new int[] {-1, 2}) types.put(x ? key(side, 64 + up, 0) : key(0, 64 + up, side), Material.OBSIDIAN);
    }
    private static Action ignite(String axis) { return new Action("i", "mc.ignite", "h_1", 10, Map.of("x", 0, "y", 64, "z", 0, "axis", axis)); }
    private static Action gateAction(boolean open) { return new Action("g", "mc.interact", "h_1", 10, Map.of("x", 5, "y", 64, "z", 5, "open", open)); }
    private Gate gate(boolean open) {
        Gate gate = mock(Gate.class); boolean[] state = {open};
        when(gate.isOpen()).thenAnswer(call -> state[0]);
        doAnswer(call -> { state[0] = call.getArgument(0); return null; }).when(gate).setOpen(anyBoolean());
        when(block(5, 64, 5).getBlockData()).thenReturn(gate);
        return gate;
    }

    @Test void opensAndClosesAFenceGateOnceAndIsIdempotent() {
        Gate gate = gate(false);
        Result opened = port.commit(gateAction(true), active::get);
        assertEquals("interacted", opened.code());
        assertEquals(Map.of("pos", Map.of("x", 5, "y", 64, "z", 5), "open", true, "changed", 1), opened.evidence());
        assertTrue(gate.isOpen());
        verify(block(5, 64, 5)).setBlockData(gate, true);
        assertInstanceOf(PlayerInteractEvent.class, events.getFirst());
        assertSame(owner, ((PlayerInteractEvent)events.getFirst()).getPlayer());
        Result again = port.commit(gateAction(true), active::get);
        assertEquals(0, again.evidence().get("changed"));
        assertEquals(1, events.size(), "an already matching gate asks nothing and changes nothing");
        assertEquals(1, port.commit(gateAction(false), active::get).evidence().get("changed"));
        assertFalse(gate.isOpen());
    }

    @Test void gateRefusalsNeverChangeTheBlock() {
        Gate gate = gate(false);
        when(block(5, 64, 5).getBlockData()).thenReturn(mock(BlockData.class));
        assertEquals("blocked", port.commit(gateAction(true), active::get).code(), "doors, levers and chests are not gates");
        when(block(5, 64, 5).getBlockData()).thenReturn(gate);
        reachable.set(false);
        assertEquals("out_of_reach", port.commit(gateAction(true), active::get).code());
        reachable.set(true); unclaimed.add(key(5, 64, 5));
        assertEquals("not_in_claim", port.commit(gateAction(true), active::get).code());
        unclaimed.clear(); ownerOnline.set(false);
        assertEquals("no_owner_online", port.commit(gateAction(true), active::get).code());
        ownerOnline.set(true);
        callback = e -> ((PlayerInteractEvent)e).setUseInteractedBlock(Event.Result.DENY);
        assertEquals("protected", port.commit(gateAction(true), active::get).code());
        callback = e -> active.set(false);
        assertNull(port.commit(gateAction(true), active::get), "Stop during the protection callback");
        assertFalse(gate.isOpen());
        verify(block(5, 64, 5), never()).setBlockData(any(), anyBoolean());
    }

    @Test void lightsAValidFrameOnEitherAxisAndUsesTheFlintAndSteel() {
        for (String axis : List.of("x", "z")) {
            types.clear(); interior.clear(); events.clear(); frame(axis);
            slots = new ItemStack[] {lighter};
            Result lit = port.commit(ignite(axis), active::get);
            assertEquals("ignited", lit.code(), axis);
            assertEquals(Map.of("pos", Map.of("x", 0, "y", 64, "z", 0), "axis", axis, "lit", true), lit.evidence());
            assertInstanceOf(BlockIgniteEvent.class, events.getFirst());
            assertEquals(BlockIgniteEvent.IgniteCause.FLINT_AND_STEEL, ((BlockIgniteEvent)events.getFirst()).getCause());
            assertSame(owner, ((BlockIgniteEvent)events.getFirst()).getPlayer());
        }
        // One use is written back per portal (the durability table itself needs a running server).
        verify(inventory, times(2)).write(any());
    }

    @Test void refusesIncompleteFramesMissingToolOtherDimensionsAndUnclaimedCells() {
        frame("x"); slots = new ItemStack[] {lighter};
        types.put(key(2, 65, 0), Material.STONE);
        assertEquals("blocked", port.commit(ignite("x"), active::get).code(), "one frame cell is not obsidian");
        types.put(key(2, 65, 0), Material.OBSIDIAN); types.put(key(1, 66, 0), Material.DIRT);
        assertEquals("blocked", port.commit(ignite("x"), active::get).code(), "interior not empty");
        types.remove(key(1, 66, 0));
        assertEquals("blocked", port.commit(ignite("z"), active::get).code(), "frame lies on the other axis");
        slots = new ItemStack[] {null};
        assertEquals("missing_materials", port.commit(ignite("x"), active::get).code());
        slots = new ItemStack[] {lighter};
        unclaimed.add(key(0, 67, 0));
        assertEquals("not_in_claim", port.commit(ignite("x"), active::get).code(), "every frame cell must be in the claim");
        unclaimed.clear(); reachable.set(false);
        assertEquals("out_of_reach", port.commit(ignite("x"), active::get).code());
        reachable.set(true);
        when(world.getEnvironment()).thenReturn(World.Environment.NETHER);
        assertEquals("blocked", port.commit(ignite("x"), active::get).code());
        assertTrue(events.isEmpty());
        for (Block b : blocks.values()) verify(b, never()).setType(any(Material.class), anyBoolean());
        verify(inventory, never()).write(any());
    }

    @Test void protectionStopAndAServerThatFormsNoPortalLeaveNoFireAndNoWear() {
        frame("x"); slots = new ItemStack[] {lighter};
        callback = e -> ((BlockIgniteEvent)e).setCancelled(true);
        assertEquals("protected", port.commit(ignite("x"), active::get).code());
        callback = e -> types.put(key(-1, 64, 0), air);
        Result changed = port.commit(ignite("x"), active::get);
        assertEquals("failed", changed.status()); assertEquals("interrupted", changed.code());
        types.put(key(-1, 64, 0), Material.OBSIDIAN);
        callback = e -> active.set(false);
        assertNull(port.commit(ignite("x"), active::get));
        active.set(true); callback = e -> {}; portalForms = false;
        Result none = port.commit(ignite("x"), active::get);
        assertEquals("failed", none.status());
        assertEquals(Material.AIR, types.get(key(0, 64, 0)), "our fire is put out again");
        verify(inventory, never()).write(any());
    }
}
