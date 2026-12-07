package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.util.*;
import java.util.function.Consumer;
import org.bukkit.*;
import org.bukkit.entity.*;
import org.bukkit.persistence.PersistentDataContainer;
import org.bukkit.util.Transformation;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class GolemVisualTest {
    @Test @SuppressWarnings({"rawtypes", "unchecked"}) void walkDigPlaceTeleportAndYawUseInterpolatedTransforms() {
        AdapterPlugin plugin = mock(AdapterPlugin.class);
        when(plugin.getName()).thenReturn("CraftmaxAdapter");
        when(plugin.namespace()).thenReturn("craftmaxadapter");
        World world = mock(World.class), other = mock(World.class);
        IronGolem mob = mock(IronGolem.class);
        Location pose = new Location(world, 0, 70, 0);
        when(mob.getLocation()).thenAnswer(c -> pose.clone());
        when(mob.getWorld()).thenAnswer(c -> pose.getWorld());
        List<BlockDisplay> parts = new ArrayList<>();
        try (var bukkit = mockStatic(Bukkit.class)) {
            bukkit.when(() -> Bukkit.createBlockData(any(Material.class))).thenReturn(mock(org.bukkit.block.data.BlockData.class));
            doAnswer(c -> {
                BlockDisplay d = mock(BlockDisplay.class);
                when(d.getPersistentDataContainer()).thenReturn(mock(PersistentDataContainer.class));
                ((Consumer)c.getArgument(2)).accept(d); parts.add(d); return d;
            }).when(world).spawn(any(Location.class), eq(BlockDisplay.class), any(Consumer.class));
            GolemVisual rig = new GolemVisual(plugin, mob, "h_test", GolemVisual.Mode.DISPLAY);
            assertEquals(10, parts.size());
            BlockDisplay arm = parts.get(4), leg = parts.get(2);
            var initial = ArgumentCaptor.forClass(Transformation.class);
            verify(arm).setTransformation(initial.capture());
            pose.add(.1, 0, 0); pose.setYaw(90); pose.setPitch(50);
            rig.tick(false);
            var walking = ArgumentCaptor.forClass(Transformation.class);
            verify(arm, times(2)).setTransformation(walking.capture());
            assertNotEquals(initial.getValue().getLeftRotation(), walking.getValue().getLeftRotation());
            var locations = ArgumentCaptor.forClass(Location.class);
            verify(arm).teleport(locations.capture());
            assertEquals(90, locations.getValue().getYaw());
            assertEquals(0, locations.getValue().getPitch());
            // The navigation step arrives only every four ticks: gait must not
            // snap idle on the three intervening ticks, then must settle at rest.
            for (int tick = 0; tick < GolemVisual.STEP_TICKS - 1; tick++) {
                rig.tick(false);
                var stride = ArgumentCaptor.forClass(Transformation.class);
                verify(leg, atLeastOnce()).setTransformation(stride.capture());
                assertNotEquals(0f, stride.getValue().getLeftRotation().x());
            }
            rig.tick(true); // dig/place while stationary
            var work = ArgumentCaptor.forClass(Transformation.class);
            verify(arm, times(6)).setTransformation(work.capture());
            assertNotEquals(walking.getValue().getLeftRotation(), work.getValue().getLeftRotation());
            var legs = ArgumentCaptor.forClass(Transformation.class);
            verify(leg, times(6)).setTransformation(legs.capture());
            assertEquals(0f, legs.getValue().getLeftRotation().x());
            pose.setWorld(other); pose.setX(200);
            rig.tick(false);
            verify(arm, times(2)).teleport(locations.capture());
            assertEquals(other, locations.getValue().getWorld());
            assertEquals(200, locations.getValue().getX());
            verify(arm, times(6)).setInterpolationDelay(0);
            verify(arm).setTeleportDuration(GolemVisual.STEP_TICKS);
            verify(arm).setInterpolationDuration(2);
            rig.close(); rig.close();
            for (BlockDisplay d : parts) verify(d).remove();
        }
    }
    @Test void doorwaySizingAndConfigurationAreExplicit() {
        assertTrue(1.4 * GolemVisual.SCALE <= .6);
        assertTrue(2.7 * GolemVisual.SCALE <= 1.8);
        assertEquals(GolemVisual.Mode.DISPLAY, GolemVisual.Mode.parse("display"));
        assertEquals(GolemVisual.Mode.SCALED_IRON, GolemVisual.Mode.parse("scaled-iron"));
        assertThrows(IllegalArgumentException.class, () -> GolemVisual.Mode.parse("typo"));
        assertEquals(GolemVisual.PARTS.size(), GolemVisual.PARTS.stream().map(GolemVisual.Part::key).distinct().count());
    }
}
