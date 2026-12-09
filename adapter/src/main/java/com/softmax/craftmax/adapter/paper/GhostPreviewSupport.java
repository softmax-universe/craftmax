package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.BuildPreview.Cell;
import com.softmax.craftmax.adapter.core.BuildPreview.Pos;
import java.util.*;
import java.util.function.Function;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.Location;
import org.bukkit.FluidCollisionMode;
import org.bukkit.entity.Player;

/** Draft readiness only: never substitutes for BlockWorld's atomic placement checks. */
final class GhostPreviewSupport {
    private static final int[][] FACES = {{0,-1,0},{0,1,0},{-1,0,0},{1,0,0},{0,0,-1},{0,0,1}};

    /** Owner-visible readiness only; never load chunks or inspect hidden cells. */
    static Material visibleMaterial(Player owner, World world, Pos p) {
        if(p.y()<world.getMinHeight()||p.y()>=world.getMaxHeight()||!world.isChunkLoaded(p.x()>>4,p.z()>>4))return null;
        Location eye=owner.getEyeLocation();
        if(eye==null||!world.equals(eye.getWorld()))return null;
        // Visible face centers also admit the top of a solid target; a visible
        // neighbor never authorizes a hidden cell behind it.
        double[][] samples={{.5,.5,.5},{.5,.999,.5},{.5,.001,.5},{.001,.5,.5},{.999,.5,.5},{.5,.5,.001},{.5,.5,.999}};
        for(double[] offset:samples) {
            var target=new Location(world,p.x()+offset[0],p.y()+offset[1],p.z()+offset[2]);
            var delta=target.toVector().subtract(eye.toVector());double distance=delta.length();
            if(distance>16)continue;
            boolean loaded=true;
            // The enclosing chunk rectangle is conservative and bounded by the
            // 16-block radius; unlike point sampling it cannot skip corner cuts.
            for(int x=Math.min(eye.getBlockX(),target.getBlockX())>>4;x<=(Math.max(eye.getBlockX(),target.getBlockX())>>4);x++)
                for(int z=Math.min(eye.getBlockZ(),target.getBlockZ())>>4;z<=(Math.max(eye.getBlockZ(),target.getBlockZ())>>4);z++)
                    if(!world.isChunkLoaded(x,z))loaded=false;
            if(!loaded)continue;
            var hit=distance<.001?null:world.rayTraceBlocks(eye,delta.normalize(),distance,FluidCollisionMode.ALWAYS,false);
            var block=hit==null?null:hit.getHitBlock();
            if(hit==null||(block!=null&&block.getX()==p.x()&&block.getY()==p.y()&&block.getZ()==p.z()))
                return world.getBlockAt(p.x(),p.y(),p.z()).getType();
        }
        return null;
    }

    /** Every connected component must grow from an actual solid world frontier.
     * Planned solid cells may carry that frontier, but cannot seed a floating cycle.
     * Occupied conflicting destinations are conservatively not ready either. */
    static boolean supported(List<Cell> cells, Function<Pos,Material> world) {
        if (cells.isEmpty()) return false;
        var pending = new HashMap<Pos,Material>();
        var reached = new HashSet<Pos>();
        var frontier = new ArrayDeque<Pos>();
        for (Cell cell : cells) {
            Material desired = Material.matchMaterial(cell.block());
            if (desired == null || !desired.isSolid()) return false;
            Pos p = cell.pos();
            Material actual = world.apply(p);
            if (actual == null || (!actual.isAir() && actual != desired)) return false;
            pending.put(p, desired);
            if (actual.isSolid() || neighbors(p).stream().map(world).anyMatch(m -> m != null && m.isSolid())) {
                reached.add(p);
                frontier.add(p);
            }
        }
        while (!frontier.isEmpty()) {
            for (Pos next : neighbors(frontier.removeFirst())) {
                if (pending.containsKey(next) && reached.add(next)) frontier.addLast(next);
            }
        }
        return reached.size() == pending.size();
    }

    private static List<Pos> neighbors(Pos p) {
        var result = new ArrayList<Pos>(6);
        for (int[] d : FACES) {
            long x = (long)p.x()+d[0], y = (long)p.y()+d[1], z = (long)p.z()+d[2];
            if (x >= Integer.MIN_VALUE && x <= Integer.MAX_VALUE && y >= Integer.MIN_VALUE
                    && y <= Integer.MAX_VALUE && z >= Integer.MIN_VALUE && z <= Integer.MAX_VALUE)
                result.add(new Pos((int)x, (int)y, (int)z));
        }
        return result;
    }

    private GhostPreviewSupport() {}
}
