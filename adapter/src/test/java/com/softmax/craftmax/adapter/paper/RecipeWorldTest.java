package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.RecipeWork;
import com.softmax.craftmax.adapter.core.Result;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import org.bukkit.*;
import org.bukkit.block.*;
import org.bukkit.block.data.BlockData;
import org.bukkit.entity.*;
import org.bukkit.event.Event;
import org.bukkit.event.inventory.*;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.inventory.*;
import org.bukkit.plugin.PluginManager;
import org.bukkit.util.RayTraceResult;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.MockedStatic;

/** Actual RecipeWorld transactions; only detached recipe arithmetic is stubbed. */
class RecipeWorldTest {
    final Mob body = mock(Mob.class);
    final Player owner = mock(Player.class);
    final World world = mock(World.class);
    final HelperInventory helper = mock(HelperInventory.class);
    final PluginManager plugins = mock(PluginManager.class);
    final Inventory grid = mock(Inventory.class), bottom = mock(Inventory.class);
    final Block station = mock(Block.class), air = mock(Block.class);
    final BlockData data = mock(BlockData.class);
    final Material material = mock(Material.class);
    final ItemStack input = mock(ItemStack.class), output = mock(ItemStack.class);
    final ItemStack[] before = {input}, after = {output};
    final AtomicBoolean active = new AtomicBoolean(true), claimed = new AtomicBoolean(true);
    final AtomicBoolean stationClaim = new AtomicBoolean(true);
    final AtomicLong clock = new AtomicLong();
    Recipe recipe;
    MockedStatic<Material> materials;
    MockedStatic<Bukkit> bukkit;
    MockedStatic<RecipePlan> plans;
    MockedStatic<HelperInventory> items;
    RecipeWorld port;

    @BeforeAll static void initializeInventoryTypesWithoutServerRegistry() {
        PaperAttributes.initialize(); // Preserve the shared Attribute registry before menu initialization.
        InventoryType.values();
    }

    @BeforeEach void setup() {
        when(body.isValid()).thenReturn(true);
        when(body.getWorld()).thenReturn(world);
        when(body.getLocation()).thenAnswer(i -> new Location(world, 0, 64, 0));
        when(body.getEyeLocation()).thenAnswer(i -> new Location(world, 0, 65, 0));
        when(owner.isOnline()).thenReturn(true);
        when(owner.getWorld()).thenReturn(world);
        when(world.getMinHeight()).thenReturn(0);
        when(world.getMaxHeight()).thenReturn(128);
        when(world.isChunkLoaded(anyInt(), anyInt())).thenReturn(true);
        when(world.getBlockAt(anyInt(), anyInt(), anyInt())).thenAnswer(i ->
            i.<Integer>getArgument(0) == 1 && i.<Integer>getArgument(1) == 64
                && i.<Integer>getArgument(2) == 0 ? station : air);
        when(air.getType()).thenReturn(Material.AIR);
        when(station.getType()).thenReturn(Material.CRAFTING_TABLE);
        when(station.getWorld()).thenReturn(world);
        when(station.getLocation()).thenAnswer(i -> new Location(world, 1, 64, 0));
        when(station.getX()).thenReturn(1); when(station.getY()).thenReturn(64);
        when(station.getBlockData()).thenReturn(data); when(data.clone()).thenReturn(data);
        materials = mockStatic(Material.class);
        materials.when(() -> Material.matchMaterial("minecraft:planks")).thenReturn(material);
        when(material.isItem()).thenReturn(true);
        when(material.getKey()).thenReturn(NamespacedKey.minecraft("planks"));
        when(input.getType()).thenReturn(material); when(input.getAmount()).thenReturn(1);
        when(input.clone()).thenReturn(input);
        when(output.getType()).thenReturn(material); when(output.getAmount()).thenReturn(1);
        when(helper.snapshot()).thenReturn(before);
        when(grid.getItem(0)).thenReturn(output);
        when(bottom.getStorageContents()).thenReturn(Arrays.copyOf(before, 9));
        bukkit = mockStatic(Bukkit.class);
        bukkit.when(Bukkit::getPluginManager).thenReturn(plugins);
        bukkit.when(Bukkit::recipeIterator).thenAnswer(i -> List.of(recipe).iterator());
        bukkit.when(() -> Bukkit.createInventory(null, InventoryType.WORKBENCH)).thenReturn(grid);
        bukkit.when(() -> Bukkit.createInventory(null, 9, "Helper inventory")).thenReturn(bottom);
        items = mockStatic(HelperInventory.class, CALLS_REAL_METHODS);
        plans = mockStatic(RecipePlan.class);
        ShapelessRecipe craft = mock(ShapelessRecipe.class);
        when(craft.getKey()).thenReturn(NamespacedKey.minecraft("planks"));
        when(craft.getResult()).thenReturn(output);
        recipe = craft;
        plans.when(() -> RecipePlan.table(craft)).thenReturn(true);
        plans.when(() -> RecipePlan.craft(before, craft, 1))
            .thenReturn(new RecipePlan.Plan(after, 1, null));
        port = new RecipeWorld(body, helper, () -> owner, l -> claimed.get()
            && (l.getBlockX() != 1 || stationClaim.get()));
    }

    @AfterEach void close() {
        if (plans != null) plans.close();
        if (items != null) items.close();
        if (bukkit != null) bukkit.close();
        if (materials != null) materials.close();
    }
    RecipeWork start(String op) {
        return port.start(new Action("recipe", op, "h_pip", 10,
            Map.of("item", "minecraft:planks", "count", 1)));
    }
    Result craft() { return start("mc.craft").tick(clock.get(), active::get); }
    void noWrites() { verify(helper, never()).write(any()); }

    @Test void serverEvidenceIsEmittedOnlyAfterSuccessfulCraftCommit() {
        ServerEvidence evidence = mock(ServerEvidence.class);
        var binding = new com.softmax.craftmax.adapter.core.AuditEvents.Binding("h_pip", "conn", "rev");
        port = new RecipeWorld(body, helper, () -> owner, l -> true, evidence, () -> binding);
        assertEquals("crafted", craft().code());
        var order = inOrder(helper, evidence);
        order.verify(helper).write(same(after));
        order.verify(evidence).craft(binding, station, "minecraft:planks", 1);
        reset(evidence); active.set(false); craft(); verifyNoInteractions(evidence);
    }
    @Test void craftOffersBothProtectionEventsThenWritesExactlyThePlannedSlots() {
        Result result = craft();
        assertEquals("crafted", result.code());
        assertEquals(1, result.evidence().get("count"));
        assertEquals("minecraft:planks", result.evidence().get("item"));
        var order = inOrder(plugins, helper);
        order.verify(plugins).callEvent(isA(PlayerInteractEvent.class));
        order.verify(plugins).callEvent(isA(CraftItemEvent.class));
        order.verify(helper).write(same(after));
        verify(helper, times(1)).write(any());
        verify(owner, never()).getInventory();
    }

    @ParameterizedTest @ValueSource(strings = {"interact", "craft"})
    void protectionVetoNeverCommits(String veto) {
        doAnswer(i -> {
            Object event = i.getArgument(0);
            if (veto.equals("interact") && event instanceof PlayerInteractEvent use)
                use.setUseInteractedBlock(Event.Result.DENY);
            if (veto.equals("craft") && event instanceof CraftItemEvent craft) craft.setCancelled(true);
            return null;
        }).when(plugins).callEvent(any());
        assertEquals("interrupted", craft().code()); noWrites();
        if (veto.equals("interact")) verify(plugins, never()).callEvent(isA(CraftItemEvent.class));
    }

    static java.util.stream.Stream<org.junit.jupiter.params.provider.Arguments> callbackMutations() {
        return java.util.stream.Stream.of("interact", "craft").flatMap(callback ->
            java.util.stream.Stream.of("cancel", "deadline", "claim", "station_claim", "inventory",
                "owner", "station", "invalid")
                .map(mutation -> org.junit.jupiter.params.provider.Arguments.of(callback, mutation)));
    }

    @ParameterizedTest @org.junit.jupiter.params.provider.MethodSource("callbackMutations")
    void everyCallbackRechecksCommitFences(String callback, String mutation) {
        // RecipeWork receives deadline/cancellation through the runner's active supplier.
        doAnswer(i -> {
            Object event = i.getArgument(0);
            if (callback.equals("craft") ? event instanceof CraftItemEvent : event instanceof PlayerInteractEvent) {
                switch (mutation) {
                    case "cancel" -> active.set(false);
                    case "deadline" -> clock.set(10_000);
                    case "claim" -> claimed.set(false);
                    case "station_claim" -> stationClaim.set(false);
                    case "inventory" -> when(helper.snapshot()).thenReturn(new ItemStack[1]);
                    case "owner" -> when(owner.isOnline()).thenReturn(false);
                    case "station" -> when(station.getBlockData()).thenReturn(mock(BlockData.class));
                    case "invalid" -> when(body.isValid()).thenReturn(false);
                    default -> fail(mutation);
                }
            }
            return null;
        }).when(plugins).callEvent(any());
        Result result = start("mc.craft").tick(0, () -> active.get() && clock.get() < 10_000);
        assertEquals("interrupted", result.code()); noWrites();
    }

    @ParameterizedTest @ValueSource(strings = {"result", "bottom", "cursor"})
    void protectionCannotRewriteDetachedCraftContents(String mutation) {
        doAnswer(i -> {
            if (i.getArgument(0) instanceof CraftItemEvent event) {
                switch (mutation) {
                    case "result" -> when(grid.getItem(0)).thenReturn(input);
                    case "bottom" -> when(bottom.getStorageContents()).thenReturn(new ItemStack[9]);
                    case "cursor" -> event.getView().setCursor(input);
                    default -> fail(mutation);
                }
            }
            return null;
        }).when(plugins).callEvent(any());
        assertEquals("interrupted", craft().code()); noWrites();
    }

    @ParameterizedTest @ValueSource(strings = {"absent", "occluded", "outside_claim", "unloaded"})
    void inaccessibleWorkstationRefusesBeforeEventsOrMutation(String reason) {
        switch (reason) {
            case "absent" -> when(station.getType()).thenReturn(Material.AIR);
            case "occluded" -> when(world.rayTraceBlocks(any(), any(), anyDouble(), any(), anyBoolean()))
                .thenReturn(new RayTraceResult(new org.bukkit.util.Vector(0, 64, 0), air, BlockFace.UP));
            case "outside_claim" -> stationClaim.set(false);
            case "unloaded" -> when(world.isChunkLoaded(anyInt(), anyInt())).thenReturn(false);
            default -> fail(reason);
        }
        assertEquals("no_workstation", craft().code()); noWrites(); verifyNoInteractions(plugins);
        if (reason.equals("outside_claim")) verify(world, never()).getBlockAt(eq(1), anyInt(), anyInt());
        if (reason.equals("unloaded")) verify(world, never()).getBlockAt(anyInt(), anyInt(), anyInt());
    }

    @Test void fullPlanRefusesBeforeEventsOrMutation() {
        plans.when(() -> RecipePlan.craft(before, recipe, 1))
            .thenReturn(new RecipePlan.Plan(null, 0, "inventory_full"));
        assertEquals("inventory_full", craft().code()); noWrites(); verifyNoInteractions(plugins);
    }

    @Test void inactiveJobDoesNotEvenReadInventory() {
        active.set(false);
        assertEquals("interrupted", craft().code());
        verifyNoInteractions(helper, plugins);
    }

    void smelting() {
        FurnaceRecipe furnace = mock(FurnaceRecipe.class);
        RecipeChoice choice = mock(RecipeChoice.class);
        when(furnace.getKey()).thenReturn(NamespacedKey.minecraft("planks"));
        when(furnace.getResult()).thenReturn(output);
        when(furnace.getCookingTime()).thenReturn(2);
        when(furnace.getInputChoice()).thenReturn(choice);
        when(choice.test(any())).thenReturn(true);
        when(station.getType()).thenReturn(Material.FURNACE);
        recipe = furnace;
        plans.when(() -> RecipePlan.smelt(before, furnace, material, 1))
            .thenReturn(new RecipePlan.Plan(after, 1, null));
    }

    @Test void smeltWaitsForBothTicksAndElapsedTimeAndReprotectsAtCommit() {
        smelting();
        try (var construction = mockConstruction(ItemStack.class)) {
            RecipeWork job = start("mc.smelt");
            assertNull(job.tick(0, active::get)); noWrites();
            assertNull(job.tick(100, active::get)); noWrites();
            Result result = job.tick(100, active::get);
            assertEquals("smelted", result.code());
            verify(plugins, times(2)).callEvent(isA(PlayerInteractEvent.class));
            verify(plugins, never()).callEvent(isA(CraftItemEvent.class));
            verify(helper).write(same(after));
        }
    }

    @Test void smeltCannotFinishEarlyJustBecauseTicksHavePassed() {
        smelting();
        try (var construction = mockConstruction(ItemStack.class)) {
            RecipeWork job = start("mc.smelt");
            assertNull(job.tick(0, active::get));
            assertNull(job.tick(0, active::get));
            assertNull(job.tick(99, active::get)); noWrites();
            assertEquals("smelted", job.tick(100, active::get).code());
            verify(helper).write(same(after));
        }
    }

    @Test void smeltCompletionProtectionVetoDoesNotConsumeAnything() {
        smelting();
        var callbacks = new java.util.concurrent.atomic.AtomicInteger();
        doAnswer(i -> {
            if (i.getArgument(0) instanceof PlayerInteractEvent use && callbacks.incrementAndGet() == 2)
                use.setUseInteractedBlock(Event.Result.DENY);
            return null;
        }).when(plugins).callEvent(any());
        try (var construction = mockConstruction(ItemStack.class)) {
            RecipeWork job = start("mc.smelt");
            assertNull(job.tick(0, active::get));
            assertNull(job.tick(100, active::get));
            assertEquals("interrupted", job.tick(100, active::get).code()); noWrites();
            assertEquals(2, callbacks.get());
        }
    }

    @Test void smeltInventoryChangeDuringWaitDoesNotConsumeAnything() {
        smelting();
        try (var construction = mockConstruction(ItemStack.class)) {
            RecipeWork job = start("mc.smelt");
            assertNull(job.tick(0, active::get));
            when(helper.snapshot()).thenReturn(new ItemStack[1]);
            assertEquals("interrupted", job.tick(100, active::get).code()); noWrites();
            verify(plugins, times(1)).callEvent(isA(PlayerInteractEvent.class));
        }
    }
}
