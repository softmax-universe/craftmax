package com.softmax.craftmax.adapter.fabric;

import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;

/** Bounded, fail-closed tree/build evidence. Claims authorize work, not naturalness. */
final class FabricNaturalResources {
    private static final Set<String> WOODS = Set.of("oak","spruce","birch","jungle","acacia","dark_oak","mangrove","cherry","pale_oak");
    private static final Set<String> GROUND = Set.of("grass_block","dirt","coarse_dirt","podzol","mycelium","rooted_dirt","mud","moss_block");
    private static final Set<String> NATURAL = Set.of("air","cave_air","void_air","water","lava","bedrock",
        "grass_block","dirt","coarse_dirt","podzol","mycelium","rooted_dirt","mud","moss_block","moss_carpet",
        "stone","granite","diorite","andesite","tuff","calcite","deepslate","dripstone_block","pointed_dripstone",
        "coal_ore","iron_ore","copper_ore","gold_ore","redstone_ore","emerald_ore","lapis_ore","diamond_ore",
        "deepslate_coal_ore","deepslate_iron_ore","deepslate_copper_ore","deepslate_gold_ore",
        "deepslate_redstone_ore","deepslate_emerald_ore","deepslate_lapis_ore","deepslate_diamond_ore",
        "nether_gold_ore","nether_quartz_ore","ancient_debris",
        "sand","red_sand","gravel","clay","snow","snow_block","powder_snow","ice","packed_ice","blue_ice",
        "short_grass","tall_grass","fern","large_fern","vine","hanging_roots","glow_lichen","dead_bush",
        "netherrack","basalt","blackstone","soul_sand","soul_soil","end_stone","obsidian",
        "dandelion","poppy","brown_mushroom","red_mushroom","azalea","flowering_azalea",
        "leaf_litter","wildflowers","bush","firefly_bush","pink_petals","peony","rose_bush","lilac","sunflower",
        "azure_bluet","oxeye_daisy","cornflower","lily_of_the_valley","allium","blue_orchid",
        "sweet_berry_bush","sugar_cane","pumpkin","melon","cocoa","sandstone","red_sandstone",
        "terracotta","mossy_cobblestone","pale_hanging_moss","pale_moss_block","pale_moss_carpet");
    static boolean log(BlockState s) {
        String id=FabricBody.blockId(s);
        return WOODS.stream().anyMatch(w->id.equals("minecraft:"+w+"_log"));
    }
    static boolean natural(BlockState s) {
        String id=FabricBody.blockId(s);
        if(!id.startsWith("minecraft:") || s.hasBlockEntity()
            || (s.hasProperty(BlockStateProperties.PERSISTENT) && s.getValue(BlockStateProperties.PERSISTENT)))return false;
        String name=id.substring(10);
        return NATURAL.contains(name) || WOODS.stream().anyMatch(w->name.equals(w+"_log") || name.equals(w+"_leaves"));
    }
    private final FabricBody body;
    private String task;
    private final Map<BlockPos,BlockState> trunk = new HashMap<>();
    // Evidence that outlives a single action: large clears are sliced into separate
    // parcels (one action id each), so a tree validated and partly cleared by an earlier
    // parcel no longer looks like a tree (canopy gone, <2 logs) when a later parcel
    // reaches its stump. Remember only the exact validated log cells/states.
    private static final int MEMORY_CAP = 8192;
    private final Map<BlockPos,BlockState> validatedLogs = new HashMap<>();
    FabricNaturalResources(FabricBody body) {this.body=body;}
    // Never load or inspect a foreign cell. Unknown evidence denies harvesting.
    private BlockState read(BlockPos p) {
        // Sky above build height has no block to inspect. Authorize its top-column
        // anchor instead; all in-world and below-world unknown evidence stays closed.
        if(body.level().isOutsideBuildHeight(p) && p.getY()>body.level().getMaxY())
            return body.claimed(new BlockPos(p.getX(),body.level().getMaxY(),p.getZ()))?Blocks.AIR.defaultBlockState():null;
        return body.claimed(p)?body.level().getBlockState(p):null;
    }
    boolean builtAbove(BlockPos p) {
        for(int y=1;y<=2;y++) {
            BlockState s=read(p.above(y));
            if(s==null || !natural(s) || s.hasBlockEntity() || (log(s) && naturalTree(p.above(y)).isEmpty()))return true;
        }
        return false;
    }
    private boolean treeCellSafe(BlockPos p) {
        for(int x=-2;x<=2;x++)for(int y=-1;y<=1;y++)for(int z=-2;z<=2;z++) {
            BlockState s=read(p.offset(x,y,z));
            if(s==null || !natural(s) || s.hasBlockEntity())return false;
        }
        return true;
    }
    private Map<BlockPos,BlockState> naturalTree(BlockPos target) {
        // Traverse only connected logs, not every log in the neighbor-safety box.
        // This admits 2x2 trunks and branches without turning nearby buildings into trees.
        Map<BlockPos,BlockState> found=new HashMap<>();
        Deque<BlockPos> pending=new ArrayDeque<>();pending.add(target);
        boolean leaves=false, grounded=false, persistentLeaf=false, remembered=true;
        while(!pending.isEmpty()) {
            BlockPos p=pending.removeFirst();
            if(found.containsKey(p))continue;
            if(Math.abs(p.getX()-target.getX())>8 || Math.abs(p.getZ()-target.getZ())>8
                || Math.abs(p.getY()-target.getY())>24 || found.size()>=256)return Map.of();
            BlockState s=read(p);
            if(s==null || !log(s) || !treeCellSafe(p))return Map.of();
            found.put(p,s);
            if(!s.equals(validatedLogs.get(p)))remembered=false;
            BlockState below=read(p.below());
            if(below!=null && GROUND.contains(FabricBody.blockId(below).replace("minecraft:",""))
                && s.hasProperty(BlockStateProperties.AXIS) && s.getValue(BlockStateProperties.AXIS)==Direction.Axis.Y)grounded=true;
            for(Direction d:Direction.values()) {
                BlockPos neighbor=p.relative(d);BlockState next=read(neighbor);
                if(next==null)return Map.of();
                if(log(next) && !found.containsKey(neighbor))pending.addLast(neighbor);
                if(next.hasProperty(BlockStateProperties.PERSISTENT) && FabricBody.blockId(next).endsWith("_leaves")) {
                    if(next.getValue(BlockStateProperties.PERSISTENT))persistentLeaf=true; else leaves=true;
                }
            }
        }
        // A tree an earlier parcel already validated may have lost its canopy/top logs
        // since; its remembered logs stand in for the missing leaves and log count.
        // Persistent (player-placed) leaves always veto.
        // Its ground-level log may already be dug (clear_area works bottom-up within a
        // parcel), so the remembered logs also stand in for the grounded evidence.
        if(persistentLeaf || !(grounded || remembered))return Map.of();
        return remembered || found.size()>=2 && leaves?found:Map.of();
    }
    void reset() {task=null;trunk.clear();}
    private static final long MEMORY_TTL_NANOS = 10L*60*1_000_000_000L;
    private long memoryAt;
    void forget() {validatedLogs.clear();}
    private void expire() {
        long now=System.nanoTime();
        if(now-memoryAt>MEMORY_TTL_NANOS)forget();
        memoryAt=now;
    }
    private void remember(Map<BlockPos,BlockState> tree) {
        if(validatedLogs.size()+tree.size()>MEMORY_CAP)validatedLogs.clear();
        validatedLogs.putAll(tree);
    }
    String check(String actionId, BlockPos p, BlockState s) {
        if(!Objects.equals(task,actionId)) {task=actionId;trunk.clear();}
        expire();
        if(log(s)) {
            if(!s.equals(trunk.get(p))) {
                var tree=naturalTree(p);
                trunk.putAll(tree);
                if(!tree.isEmpty())remember(tree);
            }
            return s.equals(trunk.get(p)) && treeCellSafe(p)?null:"protected";
        }
        // Capture the tree while canopy evidence still exists, including before
        // a later clear_area parcel reaches its remaining logs.
        if(s.hasProperty(BlockStateProperties.PERSISTENT)
            && FabricBody.blockId(s).endsWith("_leaves") && natural(s)) {
            for(Direction d:Direction.values()) {
                BlockPos neighbor=p.relative(d);
                BlockState next=read(neighbor);
                if(next!=null && log(next) && !next.equals(trunk.get(neighbor))) {
                    var tree=naturalTree(neighbor);
                    trunk.putAll(tree);
                    if(!tree.isEmpty())remember(tree);
                }
            }
        }
        return builtAbove(p)?"protected":null;
    }
}