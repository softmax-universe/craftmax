package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.function.*;
import org.bukkit.*;
import org.bukkit.block.*;
import org.bukkit.entity.*;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.block.BlockPlaceEvent;
import com.softmax.craftmax.adapter.core.Action;
import java.util.Comparator;
import org.bukkit.util.Vector;
import org.bukkit.inventory.*;
import org.bukkit.util.*;

/** Server-thread world port. Only this platform layer knows blocks, rays or equipment. */
final class BlockWorld implements BlockWork.Port {
    private final AdapterPlugin plugin;
    private final Mob entity;
    private final HelperInventory inventory;
    private final Supplier<Player> owner;
    private final Predicate<Location> claimed;
    private final Function<UUID, String> playerId;
    private final Function<UUID, String> dataClass;
    private final FixtureTerrain terrain;
    private final FixtureTerrain.Port terrainPort;
    private final java.util.function.Consumer<RuntimeException> terrainFailure;
    BlockWorld(AdapterPlugin plugin, Mob entity, HelperInventory inventory, Supplier<Player> owner,
               Predicate<Location> claimed, Function<UUID, String> playerId, Function<UUID, String> dataClass,
               FixtureTerrain terrain, FixtureTerrain.Port terrainPort, java.util.function.Consumer<RuntimeException> terrainFailure) {
        this.plugin=plugin; this.entity=entity; this.inventory=inventory; this.owner=owner; this.claimed=claimed; this.playerId=playerId; this.dataClass=dataClass;
        this.terrain=terrain; this.terrainPort=terrainPort; this.terrainFailure=terrainFailure;
    }
    private Block at(Action a) {
        return entity.getWorld().getBlockAt(((Number)a.args().get("x")).intValue(),
            ((Number)a.args().get("y")).intValue(), ((Number)a.args().get("z")).intValue());
    }
    private boolean validHeight(Action a) {
        int y=((Number)a.args().get("y")).intValue();
        return y>=entity.getWorld().getMinHeight() && y<entity.getWorld().getMaxHeight();
    }
    public String block(Action a) { return validHeight(a) ? at(a).getType().getKey().toString() : "minecraft:air"; }
    public String snapshot(Action a) { return validHeight(a) ? at(a).getBlockData().getAsString() : "minecraft:air"; }
    private ItemStack hand() { return entity.getEquipment().getItemInMainHand(); }
    private Map<String,Object> held() {
        ItemStack h=hand(); return h.getType().isAir() ? null : Map.of("item",h.getType().getKey().toString(),"count",h.getAmount());
    }
    List<Map<String,Object>> inventory() { return inventory.wire(); }
    private boolean visible(Location to, Block target, double radius) {
        Location eye=entity.getEyeLocation();
        if (!eye.getWorld().equals(to.getWorld()) || eye.distanceSquared(to)>radius*radius) return false;
        Vector delta=to.toVector().subtract(eye.toVector()); double d=delta.length();
        if (d<0.001) return true;
        RayTraceResult hit=eye.getWorld().rayTraceBlocks(eye,delta.normalize(),d,FluidCollisionMode.ALWAYS,false);
        return hit==null || (target!=null && target.equals(hit.getHitBlock()));
    }
    boolean visible(Entity e) {
        Location at=e instanceof LivingEntity living ? living.getEyeLocation() : e.getLocation().add(0,e.getHeight()/2,0);
        return visible(at,null,16);
    }
    private double reach() { return Math.max(0.1,Math.min(4,plugin.getConfig().getDouble("reach",4))); }
    private Block support(Action a, Block b) {
        String face=(String)a.args().getOrDefault("face","side");
        List<BlockFace> faces=switch(face) {
            case "top" -> List.of(BlockFace.DOWN); case "bottom" -> List.of(BlockFace.UP);
            case "north" -> List.of(BlockFace.SOUTH); case "south" -> List.of(BlockFace.NORTH);
            case "east" -> List.of(BlockFace.WEST); case "west" -> List.of(BlockFace.EAST);
            default -> List.of(BlockFace.DOWN,BlockFace.UP,BlockFace.NORTH,BlockFace.SOUTH,BlockFace.EAST,BlockFace.WEST);
        };
        for (BlockFace f:faces) if(b.getRelative(f).getType().isSolid()) return b.getRelative(f);
        return null;
    }
    // The reference's one-stack subset transports the plain block item, not tool loot.
    // Exclude tile entities, multi-block/gravity/stateful mechanics: no hidden storage may be destroyed.
    private boolean simple(Material m) {
        return Set.of(Material.DIRT,Material.STONE,Material.COBBLESTONE,Material.GRASS_BLOCK,
            Material.OAK_LOG,Material.OAK_PLANKS,Material.GLASS,Material.DIAMOND_BLOCK,Material.GOLD_BLOCK,
            Material.IRON_BLOCK,Material.EMERALD_BLOCK,Material.DEEPSLATE,Material.NETHERRACK).contains(m);
    }
    public String observeCheck(Action a) {
        if(!validHeight(a)) return "not_in_claim";
        Block b=at(a); Location center=b.getLocation().add(.5,.5,.5);
        if(!claimed.test(b.getLocation())) return "not_in_claim";
        if(entity.getLocation().distanceSquared(center)>reach()*reach() || !visible(center,b,reach())) return "out_of_reach";
        Player p=owner.get();
        return p==null || !p.getWorld().equals(entity.getWorld()) ? "no_owner_online" : null;
    }
    public String check(Action a,String original) {
        if(!validHeight(a)) return "not_in_claim";
        Block b=at(a); Location center=b.getLocation().add(.5,.5,.5);
        if(!claimed.test(b.getLocation())) return "not_in_claim";
        if(entity.getLocation().distanceSquared(center)>reach()*reach() || !visible(center,b,reach())) return "out_of_reach";
        if(original!=null && !snapshot(a).equals(original)) return "target_changed";
        ItemStack h=hand();
        if(a.op().equals("mc.dig")) {
            if(a.args().containsKey("expectedBlock") && !a.args().get("expectedBlock").equals(block(a))) return "target_changed";
            if(!simple(b.getType())) return "unbreakable";
            if(HelperInventory.receive(inventory.snapshot(),new ItemStack(b.getType()),1)!=1) return "inventory_full";
        } else {
            Material requested=Material.matchMaterial((String)a.args().get("block"));
            if(requested==null || !simple(requested)) return "no_item";
            if(HelperInventory.find(inventory.snapshot(),requested,true)<0) return "no_item";
            if(!b.getType().isAir()) return "occupied";
            BoundingBox box=new BoundingBox(b.getX(),b.getY(),b.getZ(),b.getX()+1,b.getY()+1,b.getZ()+1);
            if(entity.getWorld().getNearbyEntities(box,e->e.getBoundingBox().overlaps(box)).size()>0) return "occupied";
            if(support(a,b)==null) return "no_support";
        }
        if(owner.get()==null) return "no_owner_online";
        return null;
    }
    public long breakMillis(Action a) {
        if(!validHeight(a)) return 1;
        Material m=at(a).getType();
        boolean tool=m==Material.STONE || m==Material.COBBLESTONE || m==Material.DEEPSLATE || m==Material.NETHERRACK
            || m==Material.DIAMOND_BLOCK || m==Material.GOLD_BLOCK || m==Material.IRON_BLOCK || m==Material.EMERALD_BLOCK;
        double multiplier=Math.max(.01,plugin.getConfig().getDouble("break-time-multiplier",1));
        return Math.max(1,(long)Math.ceil(m.getHardness()*1500*(tool?5:1)*multiplier));
    }
    public void progress(Action a,float fraction) {
        if(!validHeight(a)) return;
        for(Player p:entity.getWorld().getPlayers())
            if(p.getLocation().distanceSquared(entity.getLocation())<64*64)
                p.sendBlockDamage(at(a).getLocation(),fraction,entity.getEntityId());
    }
    public Result commit(Action a,String original, BooleanSupplier active) {
        if (terrain == null) return commitLocal(a, original, active);
        try { return terrain.commit(a, terrainPort, () -> commitLocal(a, original, active)); }
        catch (RuntimeException e) {
            terrainFailure.accept(e);
            return new Result("failed", "interrupted", "disposable terrain uncertainty; discard run", Map.of());
        }
    }
    private Result commitLocal(Action a,String original, BooleanSupplier active) {
        String refusal=check(a,original);
        if(refusal!=null) return new Result("failed","interrupted",refusal,Map.of());
        Block b=at(a); Player p=owner.get();
        boolean dig=a.op().equals("mc.dig");
        ItemStack[] before=inventory.snapshot(); BlockState old=b.getState();
        ItemStack used=dig?new ItemStack(b.getType()):before[HelperInventory.find(before,Material.matchMaterial((String)a.args().get("block")),true)].clone();
        Material material=dig ? Material.AIR : Material.matchMaterial((String)a.args().get("block"));
        if(dig) {
            BlockBreakEvent event=new BlockBreakEvent(b,p); event.setDropItems(false); event.setExpToDrop(0);
            Bukkit.getPluginManager().callEvent(event);
            if(event.isCancelled()) return new Result("failed","interrupted","protection refused",Map.of());
        } else {
            // Normal placement listeners inspect the proposed block during their callback.
            b.setType(material,false);
            var proposed=b.getBlockData();
            BlockPlaceEvent event=new BlockPlaceEvent(b,old,support(a,b),used,p,true,EquipmentSlot.HAND);
            try { Bukkit.getPluginManager().callEvent(event); }
            finally { if(b.getBlockData().equals(proposed)) old.update(true,false); }
            if(event.isCancelled() || !event.canBuild()) return new Result("failed","interrupted","protection refused",Map.of());
        }
        // Protection callbacks can move the owner/body, edit claims, blocks or the hand.
        refusal=check(a,original);
        if(!active.getAsBoolean() || !entity.isValid() || refusal!=null || !Arrays.equals(before,inventory.snapshot())) return new Result("failed","interrupted","world changed during callback",Map.of());
        b.setType(material,false);
        if(dig) HelperInventory.receive(before,new ItemStack(old.getType()),1);
        else HelperInventory.remove(before,used,1);
        inventory.write(before);
        // Vanilla equipment detection ignores count-only differences. Publish the actual
        // hand so the independent client agrees with inventory/state even on 63 -> 64.
        for(Player viewer:entity.getWorld().getPlayers())
            if(viewer.getLocation().distanceSquared(entity.getLocation())<64*64)
                viewer.sendEquipmentChange(entity,EquipmentSlot.HAND,hand());
        Map<String,Object> evidence=new LinkedHashMap<>();
        evidence.put("changed",List.of(Map.of("pos",Map.of("x",b.getX(),"y",b.getY(),"z",b.getZ()),"from",old.getType().getKey().toString(),"to",material.getKey().toString())));
        evidence.put("held",held()); return new Result("done",dig?"broken":"placed","",evidence);
    }
    private List<Map<String,Object>> blocks(boolean near) { return blocks(near, near ? 128 : 256); }
    private List<Map<String,Object>> blocks(boolean near, int max) {
        Location eye=entity.getEyeLocation(); int radius=near?(int)Math.ceil(reach()):16;
        List<Block> candidates=new ArrayList<>(); World w=entity.getWorld();
        for(int x=eye.getBlockX()-radius;x<=eye.getBlockX()+radius;x++)
            for(int y=Math.max(w.getMinHeight(),eye.getBlockY()-radius);y<=Math.min(w.getMaxHeight()-1,eye.getBlockY()+radius);y++)
                for(int z=eye.getBlockZ()-radius;z<=eye.getBlockZ()+radius;z++) {
                    if(!w.isChunkLoaded(x>>4,z>>4)) continue;
                    Block b=w.getBlockAt(x,y,z);
                    if(b.getType().isAir()) continue;
                    Location center=b.getLocation().add(.5,.5,.5);
                    if(near && entity.getLocation().distanceSquared(center)>reach()*reach()) continue;
                    if(visible(center,b,near?reach():16)) candidates.add(b);
                }
        // Bound the frame, favour points of interest over the ubiquitous terrain floor.
        candidates.sort(Comparator.<Block>comparingInt(b->b.getType()==Material.STONE?1:0)
            .thenComparingDouble(b->b.getLocation().add(.5,.5,.5).distanceSquared(eye))
            .thenComparingInt(Block::getX).thenComparingInt(Block::getY).thenComparingInt(Block::getZ));
        return candidates.stream().limit(max).map(b->Map.<String,Object>of(
            "pos",Map.of("x",b.getX(),"y",b.getY(),"z",b.getZ()),"block",b.getType().getKey().toString())).toList();
    }
    List<Map<String,Object>> near() { return blocks(true); }
    List<Map<String,Object>> scan() { return blocks(false); }
    List<Map<String,Object>> stateScan() { return blocks(false, Integer.MAX_VALUE); }
    List<Map<String,Object>> entities() {
        return entity.getNearbyEntities(16,16,16).stream().filter(e->e!=entity && visible(e))
            .sorted(Comparator.comparing(e->e.getUniqueId().toString())).limit(128).map(e->{
                Map<String,Object> data=new LinkedHashMap<>(); data.put("kind",e.getType().getKey().toString());
                Location l=e.getLocation(); data.put("pos",Map.of("x",l.getBlockX(),"y",l.getBlockY(),"z",l.getBlockZ()));
                if(e instanceof Player p) { data.put("player",playerId.apply(p.getUniqueId())); data.put("data_class",dataClass.apply(p.getUniqueId())); }
                return data;
            }).toList();
    }
    public Map<String,Object> query(String what) {
        return switch(what) {
            case "nearest_blocks" -> Map.of("what",what,"blocks",scan());
            case "inventory" -> Map.of("what",what,"inventory",inventory());
            case "entities" -> Map.of("what",what,"entities",entities());
            case "clear_path" -> Map.of("what",what,"clear",owner.get()!=null && owner.get().isOnline() && visible(owner.get()));
            default -> throw new IllegalArgumentException("schema allowed unknown question");
        };
    }
}
