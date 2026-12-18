package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.adapter.core.EscapeWork.Cell;
import com.softmax.craftmax.adapter.core.EscapeWork.Seen;
import java.util.*;
import java.util.function.*;
import org.bukkit.*;
import org.bukkit.block.Block;
import org.bukkit.block.data.Levelled;
import org.bukkit.block.data.Waterlogged;
import org.bukkit.entity.*;
import org.bukkit.inventory.ItemStack;
import org.bukkit.util.BoundingBox;
import org.bukkit.util.Vector;

/** Conservative, visible-cell Paper implementation. No autonomous pathfinder survives a tick. */
final class HazardWorld implements EscapeWork.Port {
    private final AdapterPlugin plugin;
    private final Mob entity;
    private final HelperInventory inventory;
    private final Supplier<Player> owner;
    private final Predicate<Location> claimed;
    private final BlockWorld blocks;
    HazardWorld(AdapterPlugin plugin,Mob entity,HelperInventory inventory,Supplier<Player> owner,Predicate<Location> claimed,BlockWorld blocks) {
        this.plugin=plugin;this.entity=entity;this.inventory=inventory;this.owner=owner;this.claimed=claimed;this.blocks=blocks;
    }
    private boolean authority(BooleanSupplier active) {
        if(!active.getAsBoolean() || !entity.isValid()) return false;
        Player p=owner.get();
        return p!=null && p.isOnline() && p.getWorld()==entity.getWorld() && active.getAsBoolean();
    }
    private Block loaded(Cell c,BooleanSupplier active) {
        World w=entity.getWorld();
        if(!authority(active) || c.y()<w.getMinHeight() || c.y()>=w.getMaxHeight() ||
            !claimed.test(new Location(w,c.x(),c.y(),c.z())) || !active.getAsBoolean() || !w.isChunkLoaded(c.x()>>4,c.z()>>4)) return null;
        return w.getBlockAt(c.x(),c.y(),c.z());
    }
    private static boolean dry(Block b) {
        return b!=null && !b.isLiquid() && !(b.getBlockData() instanceof Waterlogged wet && wet.isWaterlogged()) &&
            !Set.of(Material.FIRE,Material.SOUL_FIRE,Material.MAGMA_BLOCK,Material.CACTUS,Material.SWEET_BERRY_BUSH,
                Material.POWDER_SNOW,Material.CAMPFIRE,Material.SOUL_CAMPFIRE,Material.WITHER_ROSE).contains(b.getType());
    }
    private static boolean solid(Block b) {
        if(b==null || !b.getType().isSolid()) return false;
        BoundingBox box=b.getBoundingBox();
        return box!=null && box.getWidthX()>=.999 && box.getWidthZ()>=.999 && box.getHeight()>=.999;
    }
    private boolean rayLoaded(Location target,BooleanSupplier active) {
        Location eye=entity.getEyeLocation();
        if(eye==null || eye.getWorld()!=target.getWorld()) return false;
        Vector delta=target.toVector().subtract(eye.toVector());int count=Math.max(1,(int)Math.ceil(delta.length()*2));
        for(int i=0;i<=count;i++) {
            Location p=eye.clone().add(delta.clone().multiply(i/(double)count));
            if(!authority(active) || !entity.getWorld().isChunkLoaded(p.getBlockX()>>4,p.getBlockZ()>>4)) return false;
        }
        return active.getAsBoolean();
    }
    @Override public Seen see(Cell c,BooleanSupplier active) {
        Block b=loaded(c,active);
        if(b==null || !rayLoaded(b.getLocation().add(.5,.5,.5),active) || !blocks.survivalVisible(b,16) || !active.getAsBoolean()) return null;
        return new Seen(b.getType().getKey().toString(),solid(b),dry(b),b.isPassable() || b.isLiquid(),
            b.getBlockData() instanceof Levelled level && level.getLevel()==0);
    }
    @Override public boolean sky(Cell c,BooleanSupplier active) {
        Block feet=loaded(c,active);
        if(feet==null || !blocks.survivalVisible(feet,16)) return false;
        // A vertical ray is ordinary sight, not a heightmap/hidden-block search.
        Location eye=feet.getLocation().add(.5,2.1,.5);
        double distance=entity.getWorld().getMaxHeight()-eye.getY();
        return distance>0 && entity.getWorld().rayTraceBlocks(eye,new Vector(0,1,0),distance,FluidCollisionMode.ALWAYS,false)==null && active.getAsBoolean();
    }
    @Override public Vec3 threat(BooleanSupplier active) {
        if(!authority(active)) return null;
        return entity.getNearbyEntities(16,16,16).stream().filter(e->e instanceof Enemy)
            .filter(e->loaded(Cell.at(new Vec3(e.getX(),e.getY(),e.getZ())),active)!=null && blocks.visible(e))
            .min(Comparator.comparingDouble(e->e.getLocation().distanceSquared(entity.getLocation())))
            .map(e->new Vec3(e.getX(),e.getY(),e.getZ())).orElse(null);
    }
    /** Inspect only the cells of the swept AABB, after claim/loaded admission for each. */
    private boolean clear(Vec3 p,Cell start,BooleanSupplier active) {
        double half=entity.getWidth()/2, height=Math.max(2,entity.getHeight());
        for(int x=(int)Math.floor(p.x()-half);x<=Math.floor(p.x()+half);x++)
            for(int y=(int)Math.floor(p.y()+.001);y<=Math.floor(p.y()+height-.001);y++)
                for(int z=(int)Math.floor(p.z()-half);z<=Math.floor(p.z()+half);z++) {
                    Cell c=new Cell(x,y,z);Block b=loaded(c,active);
                    if(b==null) return false;
                    // Existing immersion may be exited, but never enter new lava or other damaging cells.
                    boolean initial=c.x()==start.x()&&c.z()==start.z()&&c.y()>=start.y()&&c.y()<=start.y()+1;
                    if(!b.getType().isAir() && !(b.getType()==Material.WATER || initial&&b.isLiquid())) return false;
                }
        return authority(active);
    }
    @Override public boolean step(Cell from,Cell to,BooleanSupplier active) {
        if(!authority(active) || !Cell.at(new Vec3(entity.getX(),entity.getY(),entity.getZ())).equals(from) ||
            Math.abs(from.x()-to.x())+Math.abs(from.z()-to.z())>1 || Math.abs(from.y()-to.y())>1) return false;
        Seen target=see(to,active),head=see(to.add(0,1,0),active),floor=see(to.add(0,-1,0),active);
        if(target==null||head==null||floor==null || !target.passable()||!head.passable() ||
            (!target.dry() && !target.block().equals("minecraft:water")) || !head.dry() || !floor.solid()||!floor.dry()) return false;
        Vec3 a=new Vec3(entity.getX(),entity.getY(),entity.getZ()),b=to.feet();
        double high=Math.max(a.y(),b.y());
        for(int i=0;i<=8;i++) {
            double t=i/8.;
            if(!clear(new Vec3(a.x(),a.y()+(high-a.y())*t,a.z()),from,active) ||
                !clear(new Vec3(a.x()+(b.x()-a.x())*t,high,a.z()+(b.z()-a.z())*t),from,active) ||
                !clear(new Vec3(b.x(),high+(b.y()-high)*t,b.z()),from,active)) return false;
        }
        if(!authority(active)) return false;
        entity.getPathfinder().stopPathfinding();
        Location landing=new Location(entity.getWorld(),b.x(),b.y(),b.z(),entity.getYaw(),entity.getPitch());
        // Teleport is itself a synchronous plugin callback gap. Deny late Stop,
        // deadline, redirected destinations and changed swept cells at that boundary.
        org.bukkit.event.Listener guard=new org.bukkit.event.Listener() {};
        Bukkit.getPluginManager().registerEvent(org.bukkit.event.entity.EntityTeleportEvent.class,guard,
            org.bukkit.event.EventPriority.MONITOR,(listener,event)->{
                var teleport=(org.bukkit.event.entity.EntityTeleportEvent)event;
                if(teleport.getEntity()!=entity) return;
                Location end=teleport.getTo();
                boolean valid=end!=null && end.getWorld()==landing.getWorld() && end.distanceSquared(landing)<.000001 && authority(active);
                for(int i=0;valid&&i<=8;i++) {
                    double t=i/8.;
                    valid=clear(new Vec3(a.x(),a.y()+(high-a.y())*t,a.z()),from,active) &&
                        clear(new Vec3(a.x()+(b.x()-a.x())*t,high,a.z()+(b.z()-a.z())*t),from,active) &&
                        clear(new Vec3(b.x(),high+(b.y()-high)*t,b.z()),from,active);
                }
                Block support=valid?loaded(to.add(0,-1,0),active):null;
                if(!valid||support==null||!solid(support)||!dry(support)||!authority(active)) teleport.setCancelled(true);
            },plugin,false);
        try { return authority(active) && entity.teleport(landing); }
        finally { org.bukkit.event.HandlerList.unregisterAll(guard); }
    }
    @Override public boolean safeDig(Cell c,BooleanSupplier active) {
        Block target=loaded(c,active);
        if(target==null) return false;
        // Atomic safety guard only: never return identities of hidden neighbours.
        // Refuse fluids, gravity, block entities, or unverified support, even when not yet exposed.
        for(int[] d:List.of(new int[]{0,0,0},new int[]{1,0,0},new int[]{-1,0,0},new int[]{0,1,0},new int[]{0,-1,0},new int[]{0,0,1},new int[]{0,0,-1})) {
            Block b=loaded(c.add(d[0],d[1],d[2]),active);
            if(b==null || !dry(b) || b.getType().hasGravity() || b.getState() instanceof org.bukkit.block.TileState) return false;
        }
        Block floor=loaded(c.add(0,-1,0),active);
        return floor!=null && (c.y()>=entity.getLocation().getBlockY() || solid(floor)) && dry(floor) && authority(active);
    }
    private boolean standable(Cell c,BooleanSupplier active) {
        Block a=loaded(c,active),b=loaded(c.add(0,1,0),active),floor=loaded(c.add(0,-1,0),active);
        return a!=null&&b!=null&&floor!=null&&a.getType().isAir()&&b.getType().isAir()&&solid(floor)&&dry(floor);
    }
    @Override public Result seal(Cell c,String liquid,String block,BooleanSupplier active) {
        if(!authority(active)) return null;
        Material material=Material.matchMaterial(block);
        if(material==null || !Set.of(Material.DIRT,Material.COBBLESTONE,Material.STONE).contains(material)) return Result.rejected("unsafe","seal requires a plain solid non-falling block");
        Block b=loaded(c,active),floor=loaded(c.add(0,-1,0),active);
        if(b==null||floor==null) return Result.rejected("not_in_claim","seal cells unavailable");
        if(!b.getType().getKey().toString().equals("minecraft:"+liquid)) return Result.rejected("target_changed","liquid changed");
        if(!blocks.survivalVisible(b,4)) return Result.rejected("out_of_reach","liquid not visible within reach");
        if(!solid(floor) || !dry(floor)) return Result.rejected("unsafe","seal requires a dry solid support");
        ItemStack[] before=inventory.snapshot();
        if(HelperInventory.find(before,material,true)<0) return Result.rejected("no_blocks","carried seal blocks required");
        ItemStack[] after=HelperInventory.cloneSlots(before);HelperInventory.remove(after,new ItemStack(material),1);
        var support=floor.getBlockData();
        BoundingBox box=new BoundingBox(c.x(),c.y(),c.z(),c.x()+1,c.y()+1,c.z()+1);
        Location pose=entity.getLocation();
        BooleanSupplier fenced=()->authority(active) && entity.getLocation().distanceSquared(pose)<.000001 && standable(Cell.at(new Vec3(entity.getX(),entity.getY(),entity.getZ())),active) && loaded(c.add(0,-1,0),active)!=null && floor.getBlockData().equals(support) &&
            entity.getWorld().getNearbyEntities(box,e->!(e instanceof Display) && e.getBoundingBox().overlaps(box)).isEmpty();
        if(!fenced.getAsBoolean()) return Result.rejected("unsafe","occupied liquid cell");
        String refusal=blocks.survivalChange(b,material.createBlockData(),new ItemStack(material),before,after,false,fenced);
        if(refusal!=null) return Result.rejected(refusal,"seal refused");
        return new Result("done","sealed","",Map.of("changed",1));
    }
}
