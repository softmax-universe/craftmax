package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.function.Predicate;
import org.bukkit.*;
import org.bukkit.block.Block;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Mob;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Exercise actual Paper safety predicates, not a mock of the safety decision. */
class HazardPortTest {
    AdapterPlugin plugin=mock(AdapterPlugin.class);
    Mob mob=mock(Mob.class);
    World world=mock(World.class);
    YamlConfiguration config=new YamlConfiguration();
    Map<String,Block> blocks=new HashMap<>();
    HazardWork.Port port(Predicate<Location> claim) {
        when(plugin.getConfig()).thenReturn(config);
        when(mob.getWorld()).thenReturn(world);
        when(world.getMinHeight()).thenReturn(-64);when(world.getMaxHeight()).thenReturn(320);
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        when(world.getBlockAt(anyInt(),anyInt(),anyInt())).thenAnswer(inv->{
            String key=inv.getArgument(0)+","+inv.getArgument(1)+","+inv.getArgument(2);
            return blocks.computeIfAbsent(key,k->{Block b=mock(Block.class);when(b.getType()).thenReturn(Material.STONE);return b;});
        });
        return new BlockWorld(plugin,mob,null,()->null,claim,UUID::toString,id->"adult",null,null,null).hazards();
    }
    @Test void disabledConfigNeedsNoWorldAccess() {
        var p=port(l->true);clearInvocations(world,mob);
        for(String op:SurvivalWork.HAZARDS) assertFalse(p.enabled(op));
        verifyNoInteractions(world,mob);
    }
    @Test void claimDenialAndUnloadedCellsPrecedeBlockRead() {
        var p=port(l->false);
        assertNull(p.observe(new HazardWork.Cell(0,70,0),()->true));
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
        p=port(l->true);when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(false);
        assertNull(p.observe(new HazardWork.Cell(0,70,0),()->true));
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
    }
    @Test void actualLiquidNeighboursAndDeepDropsRefuseAcrossTwentySeededPits() {
        var p=port(l->true);Random random=new Random(214);
        for(int seed=0;seed<20;seed++) {
            blocks.clear();int y=70+seed;
            assertTrue(p.safeDig(new HazardWork.Cell(0,y,0),()->true));
            Block danger=blocks.get("0,"+(y-1)+",0");
            int kind=random.nextInt(3);
            when(danger.getType()).thenReturn(kind==0?Material.LAVA:kind==1?Material.WATER:Material.AIR);
            when(danger.isLiquid()).thenReturn(kind<2);
            assertFalse(p.safeDig(new HazardWork.Cell(0,y,0),()->true),"seed "+seed);
        }
    }
    @Test void foreignNeighbourAndCancellationRefuseWithoutFurtherReads() {
        var p=port(l->l.getBlockX()!=1);
        assertFalse(p.safeDig(new HazardWork.Cell(0,70,0),()->true));
        verify(world,never()).getBlockAt(eq(1),anyInt(),anyInt());
        clearInvocations(world);
        assertFalse(p.safeDig(new HazardWork.Cell(0,70,0),()->false));
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
    }
}
