package com.softmax.craftmax.adapter.fabric;

import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;

/** Bounded, fail-closed tree/build evidence. Claims authorize work, not naturalness. */
final class FabricNaturalResources {
    private static final Set<String> WOODS = Set.of("oak","spruce","birch","jungle","acacia","dark_oak","mangrove","cherry","pale_oak");
    private static final Set<String> GROUND = Set.of("grass_block","dirt","coarse_dirt","podzol","mycelium","rooted_dirt","mud","moss_block");
    private static final Set<String> NATURAL = Set.of("air","cave_air","void_air","water","lava","bedrock",
        "grass_block","dirt","coarse_dirt","podzol","mycelium","rooted_dirt","mud","moss_block","moss_carpet",
        "stone","granite","diorite","andesite","tuff","calcite","deepslate","dripstone_block","pointed_dripstone",
        "sand","red_sand","gravel","clay","snow","snow_block","powder_snow","ice","packed_ice","blue_ice",
        "short_grass","tall_grass","fern","large_fern","vine","hanging_roots","glow_lichen","dead_bush",
        "netherrack","basalt","blackstone","soul_sand","soul_soil","end_stone","obsidian",
        "dandelion","poppy","brown_mushroom","red_mushroom","azalea","flowering_azalea");
    static boolean log(BlockState s) {
        String id=FabricBody.blockId(s);
        return WOODS.stream().anyMatch(w->id.equals("minecraft:"+w+"_log"));
    }
    static boolean natural(BlockState s) {
        String id=FabricBody.blockId(s);
        if(!id.startsWith("minecraft:"))return false;
        String name=id.substring(10);
        return NATURAL.contains(name) || WOODS.stream().anyMatch(w->name.equals(w+"_log") || name.equals(w+"_leaves"));
    }
    private final FabricBody body;
    private String task;
    private final Map<BlockPos,BlockState> trunk = new HashMap<>();
    FabricNaturalResources(FabricBody body) {this.body=body;}
    // Never load or inspect a foreign cell. Unknown evidence denies harvesting.
    private BlockState read(BlockPos p) {return body.claimed(p)?body.level().getBlockState(p):null;}
    boolean builtAbove(BlockPos p) {
        for(int y=1;y<=2;y++) {
            BlockState s=read(p.above(y));
            if(s==null || !natural(s) || s.hasBlockEntity() || log(s))return true;
        }
        return false;
    }
    private boolean treeCellSafe(BlockPos p) {
        for(int x=-2;x<=2;x++)for(int y=-1;y<=1;y++)for(int z=-2;z<=2;z++) {
            BlockState s=read(p.offset(x,y,z));
            if(s==null || !natural(s) || s.hasBlockEntity() || (log(s) && (x!=0 || z!=0)))return false;
        }
        return true;
    }
    private Map<BlockPos,BlockState> naturalTree(BlockPos target) {
        BlockPos base=target;
        for(int n=0;n<25;n++) {
            BlockState below=read(base.below());
            if(below==null)return Map.of();
            if(!log(below))break;
            if(n==24)return Map.of();
            base=base.below();
        }
        BlockState ground=read(base.below());
        if(ground==null || !GROUND.contains(FabricBody.blockId(ground).replace("minecraft:","")))return Map.of();
        Map<BlockPos,BlockState> found=new HashMap<>(); boolean leaves=false;
        for(int h=0;h<25;h++) {
            BlockPos p=base.above(h); BlockState s=read(p);
            if(s==null)return Map.of();
            if(!log(s))return found.size()>=2 && leaves?found:Map.of();
            if(!s.hasProperty(BlockStateProperties.AXIS) || s.getValue(BlockStateProperties.AXIS)!=Direction.Axis.Y || !treeCellSafe(p))return Map.of();
            found.put(p,s);
            for(Direction d:Direction.values()) {
                BlockState leaf=read(p.relative(d));
                if(leaf!=null && leaf.hasProperty(BlockStateProperties.PERSISTENT)
                    && FabricBody.blockId(leaf).endsWith("_leaves") && !leaf.getValue(BlockStateProperties.PERSISTENT))leaves=true;
            }
        }
        return Map.of();
    }
    void reset() {task=null;trunk.clear();}
    String check(String actionId, BlockPos p, BlockState s) {
        if(!Objects.equals(task,actionId)) {task=actionId;trunk.clear();}
        if(log(s)) {
            if(!s.equals(trunk.get(p)))trunk.putAll(naturalTree(p));
            return s.equals(trunk.get(p)) && treeCellSafe(p)?null:"protected";
        }
        return builtAbove(p)?"protected":null;
    }
}
