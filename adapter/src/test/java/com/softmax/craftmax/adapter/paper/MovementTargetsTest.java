package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.Vec3;
import java.util.*;
import org.bukkit.*;
import org.bukkit.entity.*;
import org.junit.jupiter.api.Test;

class MovementTargetsTest {
    @Test void stateAndQueryShareNamedEntityRows() {
        World world=mock(World.class); Mob body=mock(Mob.class), dot=mock(Mob.class);
        AdapterPlugin plugin=mock(AdapterPlugin.class); when(plugin.getName()).thenReturn("CraftMax"); when(plugin.namespace()).thenReturn("craftmax");
        when(body.getWorld()).thenReturn(world); when(dot.getWorld()).thenReturn(world);
        when(body.getEyeLocation()).thenReturn(new Location(world,0,88,0));
        when(dot.getLocation()).thenReturn(new Location(world,2,88,0));
        when(dot.getBoundingBox()).thenReturn(new org.bukkit.util.BoundingBox(1.5,88,-.5,2.5,89,.5));
        when(dot.getEyeLocation()).thenReturn(new Location(world,2,88,0));
        when(dot.getType()).thenReturn(EntityType.ALLAY); when(dot.getUniqueId()).thenReturn(UUID.randomUUID());
        when(dot.getPersistentDataContainer()).thenReturn(mock(org.bukkit.persistence.PersistentDataContainer.class));
        when(dot.customName()).thenReturn(net.kyori.adventure.text.Component.text("[AI] Dot"));
        when(body.getNearbyEntities(16,16,16)).thenReturn(List.of(dot));
        var port=new BlockWorld(plugin,body,null,()->null,l->true,UUID::toString,id->"adult",null,null,null);
        var rows=port.entities();
        assertEquals("[AI] Dot",rows.getFirst().get("name"));
        assertEquals("e_"+dot.getUniqueId(),rows.getFirst().get("entity"));
        assertEquals(rows,port.query("entities").get("entities"));
    }
    @Test void playerObservationsUseOnlyPseudonymousIds() {
        World world=mock(World.class); Mob body=mock(Mob.class); Player player=mock(Player.class);
        AdapterPlugin plugin=mock(AdapterPlugin.class); when(plugin.namespace()).thenReturn("craftmax");
        UUID uuid=UUID.randomUUID(); when(player.getUniqueId()).thenReturn(uuid);
        when(body.getWorld()).thenReturn(world); when(player.getWorld()).thenReturn(world);
        when(body.getEyeLocation()).thenReturn(new Location(world,0,88,0));
        when(player.getLocation()).thenReturn(new Location(world,2,88,0));
        when(player.getEyeLocation()).thenReturn(new Location(world,2,88,0));
        when(player.getBoundingBox()).thenReturn(new org.bukkit.util.BoundingBox(1.5,88,-.5,2.5,89,.5));
        when(player.getType()).thenReturn(EntityType.PLAYER);
        when(body.getNearbyEntities(16,16,16)).thenReturn(List.of(player));
        var port=new BlockWorld(plugin,body,null,()->null,l->true,id->"p_friend",id->"adult",null,null,null);
        var rows=port.entities(); assertFalse(rows.getFirst().containsKey("entity"));
        assertEquals("p_friend",rows.getFirst().get("player"));
        assertEquals(rows,port.query("entities").get("entities"));
        assertFalse(rows.toString().contains(uuid.toString()));
    }
    @Test void resolvesHelperMobAndOtherPlayerWithoutNamesAndRejectsGoneOrForeignWorld() {
        World world=mock(World.class); Entity body=mock(Entity.class), dot=mock(Entity.class);
        Player friend=mock(Player.class); UUID uuid=UUID.randomUUID();
        when(body.getWorld()).thenReturn(world); when(dot.getWorld()).thenReturn(world);
        when(dot.isValid()).thenReturn(true); when(dot.getLocation()).thenReturn(new Location(world,12,88,-16));
        when(world.getEntity(uuid)).thenReturn(dot);
        when(friend.getWorld()).thenReturn(world); when(friend.isValid()).thenReturn(true); when(friend.isOnline()).thenReturn(true);
        when(friend.getUniqueId()).thenReturn(uuid); when(friend.getLocation()).thenReturn(new Location(world,15,88,-16));
        when(world.getPlayers()).thenReturn(List.of(friend));
        assertEquals(new Vec3(12,88,-16),MovementTargets.resolve(body,"h_dot",id->"p_friend",id->dot));
        assertEquals(new Vec3(12,88,-16),MovementTargets.resolve(body,"e_"+uuid,id->"p_friend",id->dot));
        assertEquals(new Vec3(15,88,-16),MovementTargets.resolve(body,"p_friend",id->"p_friend",id->dot));
        assertNull(MovementTargets.resolve(body,"Dot",id->"p_friend",id->dot));
        when(world.getEntity(uuid)).thenReturn(friend);
        assertNull(MovementTargets.resolve(body,"e_"+uuid,id->"p_friend",id->dot));
        when(world.getEntity(uuid)).thenReturn(dot);
        when(dot.isDead()).thenReturn(true);
        assertNull(MovementTargets.resolve(body,"e_"+uuid,id->"p_friend",id->dot));
        when(dot.isDead()).thenReturn(false); when(dot.getWorld()).thenReturn(mock(World.class));
        assertNull(MovementTargets.resolve(body,"h_dot",id->"p_friend",id->dot));
    }
}
