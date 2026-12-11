package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Action;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.bukkit.*;
import org.bukkit.block.Block;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ClearAirTest {
    final World world=mock(World.class),other=mock(World.class);
    final Mob mob=mock(Mob.class);
    final Player owner=mock(Player.class);
    final Block block=mock(Block.class);
    final YamlConfiguration config=new YamlConfiguration();
    final AtomicBoolean claim=new AtomicBoolean(true),online=new AtomicBoolean(true);
    final BlockWorld port;
    ClearAirTest(){
        AdapterPlugin plugin=mock(AdapterPlugin.class);
        when(plugin.getConfig()).thenReturn(config);
        when(mob.getWorld()).thenReturn(world);
        when(owner.getWorld()).thenReturn(world);
        when(world.getMinHeight()).thenReturn(-64);when(world.getMaxHeight()).thenReturn(320);
        when(world.isChunkLoaded(-2,2)).thenReturn(true);
        when(world.getBlockAt(-17,80,32)).thenReturn(block);
        port=new BlockWorld(plugin,mob,null,()->online.get()?owner:null,p->claim.get(),UUID::toString,id->"adult",null,null,null);
    }
    Action at(int y){return new Action("clear","mc.dig","h_one",60,Map.of("x",-17,"y",y,"z",32));}
    @Test void allAirVariantsAreNativeNoOpsButNonAirIsNot(){
        for(Material material:List.of(Material.AIR,Material.CAVE_AIR,Material.VOID_AIR,Material.STONE)){
            when(block.getType()).thenReturn(material);
            assertEquals(material!=Material.STONE,port.clearAir(at(80)));
        }
        verify(mob,never()).getLocation();verify(mob,never()).getEyeLocation();
    }
    @Test void unloadedForeignAndInvalidHeightNeverReadBlocks(){
        claim.set(false);assertFalse(port.clearAir(at(80)));
        claim.set(true);when(world.isChunkLoaded(-2,2)).thenReturn(false);assertFalse(port.clearAir(at(80)));
        assertFalse(port.clearAir(at(-65)));assertFalse(port.clearAir(at(320)));
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
        verify(block,never()).getType();
    }
    @Test void OwnerPolicyAndWorldStillGateAirRead(){
        online.set(false);assertFalse(port.clearAir(at(80)));
        online.set(true);when(owner.getWorld()).thenReturn(other);assertFalse(port.clearAir(at(80)));
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
        online.set(false);config.set("require-owner-online",false);when(block.getType()).thenReturn(Material.AIR);
        assertTrue(port.clearAir(at(80)));
    }
}
