package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.function.Consumer;
import org.bukkit.*;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.*;
import org.bukkit.event.world.EntitiesUnloadEvent;
import org.bukkit.persistence.PersistentDataContainer;
import org.bukkit.persistence.PersistentDataType;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedStatic;

/** Exercises the real command, entity configuration/adoption and persisted body index.
 * Only the Paper platform is mocked: no alternate admission implementation. */
class HelperBodiesCommandTest {
    @TempDir Path directory;
    private AdapterPlugin plugin;
    private YamlConfiguration config;
    private World world;
    private Player owner;
    private MockedStatic<Bukkit> bukkit;
    private final List<Mob> spawned = new ArrayList<>();

    @BeforeEach @SuppressWarnings({"unchecked", "rawtypes"}) void setup() throws Exception {
        plugin = mock(AdapterPlugin.class);
        config = new YamlConfiguration();
        config.set("names", List.of("Pip", "Dot", "Zip"));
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
        when(world.getUID()).thenReturn(UUID.fromString("00000000-0000-0000-0000-000000000001"));
        owner = player("00000000-0000-0000-0000-000000000002");
        // Offline lookup keeps this fixture out of unrelated chunk-ticket/observation work.
        bukkit = mockStatic(Bukkit.class);
        doAnswer(call -> {
            Class<? extends Mob> type = call.getArgument(1);
            Mob body = mock(type);
            Map<NamespacedKey, Object> values = new HashMap<>();
            PersistentDataContainer data = mock(PersistentDataContainer.class);
            when(data.get(any(NamespacedKey.class), eq(PersistentDataType.STRING)))
                .thenAnswer(get -> values.get(get.getArgument(0)));
            doAnswer(set -> { values.put(set.getArgument(0), set.getArgument(2)); return null; })
                .when(data).set(any(NamespacedKey.class), eq(PersistentDataType.STRING), anyString());
            when(body.getPersistentDataContainer()).thenReturn(data);
            when(body.getWorld()).thenReturn(world);
            Location at = call.getArgument(0);
            when(body.getLocation()).thenAnswer(get -> at.clone());
            when(body.isValid()).thenReturn(true);
            Consumer configure = call.getArgument(2);
            configure.accept(body);
            spawned.add(body);
            return body;
        }).when(world).spawn(any(Location.class), any(Class.class), any(Consumer.class));
    }

    @AfterEach void cleanup() { if (bukkit != null) bukkit.close(); }

    private Player player(String id) {
        Player player = mock(Player.class);
        when(player.getUniqueId()).thenReturn(UUID.fromString(id));
        when(player.getLocation()).thenAnswer(call -> new Location(world, 0, 77, 0));
        return player;
    }
    private void command(HelperBodies helpers, Player player, String... args) {
        assertTrue(helpers.onCommand(player, null, "helper", args));
    }
    private YamlConfiguration persisted() {
        return YamlConfiguration.loadConfiguration(directory.resolve("bodies.yml").toFile());
    }

    @Test void defaultCapIsOneAndTeamAliasCannotBypassIt() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip", "allay");
        command(helpers, owner, "spawn", "Dot", "golem");
        command(helpers, owner, "spawn-team", "Zip", "golem");
        assertEquals(1, spawned.size());
        verify(owner, times(2)).sendMessage("helper: already has a helper (limit 1)");
        assertEquals(1, persisted().getConfigurationSection("helpers").getKeys(false).size());
    }

    @Test void threeMixedBodiesCoexistAndFourthIsRefusedWithoutDoubleCounting() throws Exception {
        config.set("max-helpers-per-owner", 3);
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip", "allay");
        command(helpers, owner, "spawn", "Dot", "golem");
        command(helpers, owner, "spawn", "Zip", "allay");
        command(helpers, owner, "spawn", "Pip", "golem");
        assertEquals(3, spawned.size());
        assertInstanceOf(Allay.class, spawned.get(0));
        assertInstanceOf(IronGolem.class, spawned.get(1));
        assertInstanceOf(Allay.class, spawned.get(2));
        verify((Allay) spawned.get(0), atLeastOnce()).setCanDuplicate(false);
        verify(spawned.get(1), atLeastOnce()).setGravity(true);
        verify(owner).sendMessage("helper: already has a helper (limit 3)");
        assertEquals(3, persisted().getConfigurationSection("helpers").getKeys(false).size());
    }

    @Test void unloadedHelpersStillConsumeCapacityAcrossRestartAndOwnersAreIndependent() throws Exception {
        config.set("max-helpers-per-owner", 3);
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip", "allay");
        command(helpers, owner, "spawn", "Dot", "allay");
        command(helpers, owner, "spawn", "Zip", "allay");
        helpers.unloaded(new EntitiesUnloadEvent(mock(Chunk.class), new ArrayList<Entity>(spawned)));
        command(helpers, owner, "spawn", "Pip", "golem");
        assertEquals(3, spawned.size());
        helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip", "golem");
        assertEquals(3, spawned.size());
        verify(owner, times(2)).sendMessage("helper: already has a helper (limit 3)");
        Player other = player("00000000-0000-0000-0000-000000000003");
        command(helpers, other, "spawn", "Dot", "golem");
        assertEquals(4, spawned.size());
        verify(other).sendMessage("helper: spawned Dot");
    }

    @Test void dismissFreesExactlyOneSlot() throws Exception {
        config.set("max-helpers-per-owner", 3);
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip", "allay");
        command(helpers, owner, "spawn", "Dot", "allay");
        command(helpers, owner, "spawn", "Zip", "allay");
        command(helpers, owner, "dismiss");
        verify(spawned.getFirst()).remove();
        command(helpers, owner, "spawn", "Pip", "golem");
        assertEquals(4, spawned.size());
        assertEquals(3, persisted().getConfigurationSection("helpers").getKeys(false).size());
        command(helpers, owner, "spawn", "Dot", "golem");
        assertEquals(4, spawned.size());
        verify(owner).sendMessage("helper: already has a helper (limit 3)");
    }

    @Test void invalidNonPositiveCapsFailBeforeSpawning() {
        for (int cap : List.of(0, -1)) {
            config.set("max-helpers-per-owner", cap);
            assertThrows(IllegalArgumentException.class, () -> new HelperBodies(plugin));
        }
        assertTrue(spawned.isEmpty());
    }
}
