package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.function.Consumer;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import java.io.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.Result;
import com.softmax.craftmax.adapter.wire.Endpoint;
import org.bukkit.scheduler.BukkitScheduler;
import org.bukkit.*;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.*;
import org.bukkit.event.world.EntitiesUnloadEvent;
import org.bukkit.persistence.PersistentDataContainer;
import org.bukkit.persistence.PersistentDataType;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedStatic;

/** Shared Paper entity and command fixture; all admission remains in HelperBodies. */
abstract class HelperBodiesFixture {
    @TempDir Path directory;
    protected AdapterPlugin plugin;
    protected YamlConfiguration config;
    protected World world;
    protected Player owner;
    protected MockedStatic<Bukkit> bukkit;
    protected boolean mobSpawnValid = true;
    protected final List<Mob> spawned = new ArrayList<>();
    protected final List<BlockDisplay> displays = new ArrayList<>();
    protected final List<TextDisplay> bubbles = new ArrayList<>();

    @BeforeEach @SuppressWarnings({"unchecked", "rawtypes"}) void setup() throws Exception {
        PaperAttributes.initialize();
        plugin = mock(AdapterPlugin.class);
        when(plugin.chunkTickets()).thenReturn(new ChunkTickets(plugin));
        config = new YamlConfiguration();
        config.set("names", List.of("Pip", "Dot", "Zip"));
        config.set("golem.visual", "scaled-iron");
        when(plugin.getConfig()).thenReturn(config);
        when(plugin.getDataFolder()).thenReturn(directory.toFile());
        when(plugin.getName()).thenReturn("CraftmaxAdapter");
        when(plugin.namespace()).thenReturn("craftmaxadapter");
        doAnswer(call -> {
            String name = call.getArgument(0);
            try (var input = getClass().getResourceAsStream("/" + name)) {
                assertNotNull(input);
                Files.copy(input, directory.resolve(name));
            }
            return null;
        }).when(plugin).saveResource(anyString(), eq(false));
        world = mock(World.class);
        var border=mock(WorldBorder.class); when(world.getWorldBorder()).thenReturn(border);
        when(border.isInside(any(Location.class))).thenReturn(true);
        when(world.getUID()).thenReturn(UUID.fromString("00000000-0000-0000-0000-000000000001"));
        when(world.getMinHeight()).thenReturn(-64);
        when(world.getMaxHeight()).thenReturn(320);
        when(world.isChunkLoaded(anyInt(), anyInt())).thenReturn(true);
        var air = mock(org.bukkit.block.Block.class);
        when(air.getType()).thenReturn(Material.AIR);
        when(world.getBlockAt(anyInt(), anyInt(), anyInt())).thenReturn(air);
        // Open air over a flat floor at the player's feet.
        when(world.hasCollisionsIn(any())).thenAnswer(call -> call.<org.bukkit.util.BoundingBox>getArgument(0).getMinY() < 77);
        owner = player("00000000-0000-0000-0000-000000000002");
        // Offline lookup keeps this fixture out of unrelated chunk-ticket/observation work.
        bukkit = mockStatic(Bukkit.class);
        bukkit.when(() -> Bukkit.createBlockData(any(Material.class))).thenReturn(mock(org.bukkit.block.data.BlockData.class));
        doAnswer(call -> {
            Class<? extends Entity> type = call.getArgument(1);
            Entity body = mock(type);
            if (body instanceof Mob mob) {
                var equipment = mock(org.bukkit.inventory.EntityEquipment.class);
                when(mob.getEquipment()).thenReturn(equipment);
            }
            if (body instanceof Mob mob) when(mob.getAttribute(org.bukkit.attribute.Attribute.SCALE)).thenReturn(mock(org.bukkit.attribute.AttributeInstance.class));
            Map<NamespacedKey, Object> values = new HashMap<>();
            PersistentDataContainer data = mock(PersistentDataContainer.class);
            when(data.get(any(NamespacedKey.class), eq(PersistentDataType.STRING)))
                .thenAnswer(get -> values.get(get.getArgument(0)));
            doAnswer(set -> { values.put(set.getArgument(0), set.getArgument(2)); return null; })
                .when(data).set(any(NamespacedKey.class), eq(PersistentDataType.STRING), anyString());
            when(body.getPersistentDataContainer()).thenReturn(data);
            when(body.getWorld()).thenReturn(world);
            when(body.getUniqueId()).thenReturn(UUID.randomUUID());
            if (body instanceof Mob mob) when(mob.getEyeLocation()).thenAnswer(get -> body.getLocation().add(0, 0.5, 0));
            Location at = call.getArgument(0);
            when(body.getLocation()).thenAnswer(get -> at.clone());
            when(body.isValid()).thenReturn(!(body instanceof Mob) || mobSpawnValid);
            when(data.has(any(NamespacedKey.class), eq(PersistentDataType.STRING))).thenAnswer(get -> values.containsKey(get.getArgument(0)));
            Consumer configure = call.getArgument(2);
            configure.accept(body);
            if (body instanceof Mob mob) spawned.add(mob);
            else if (body instanceof TextDisplay text) bubbles.add(text);
            else displays.add((BlockDisplay)body);
            return body;
        }).when(world).spawn(any(Location.class), any(Class.class), any(Consumer.class));
    }

    @AfterEach void cleanup() { if (bukkit != null) bukkit.close(); }

    protected Player player(String id) {
        Player player = mock(Player.class);
        when(player.getUniqueId()).thenReturn(UUID.fromString(id));
        when(player.getLocation()).thenAnswer(call -> new Location(world, 0, 77, 0));
        when(player.getEyeLocation()).thenAnswer(call -> new Location(world, 0, 78.62, 0));
        return player;
    }
    protected void command(HelperBodies helpers, Player player, String... args) {
        assertTrue(helpers.onCommand(player, null, "helper", args));
    }
}
