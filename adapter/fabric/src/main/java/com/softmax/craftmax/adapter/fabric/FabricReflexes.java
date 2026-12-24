package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import net.minecraft.core.BlockPos;
import net.minecraft.tags.FluidTags;
import net.minecraft.world.level.block.Blocks;

/** Local body safety and bounded recovery. No inference, chunk loads or unguarded edits. */
final class FabricReflexes {
    private final FabricBody body;
    private long next, generation;
    private String recovery;
    private BlockWork work;
    private BlockPos digging;
    private Vec3 goal;
    private int step;
    private static final int[][] DIRS={{1,0},{-1,0},{0,1},{0,-1}};
    FabricReflexes(FabricBody body) { this.body=body; }
    private BlockPos at(Vec3 p) { return BlockPos.containing(p.x(),p.y(),p.z()); }
    private boolean loaded(BlockPos p) { return body.level().isInWorldBounds(p) && body.level().hasChunkAt(p); }
    private boolean dangerous(BlockPos p) { return dangerous(p,false); }
    private boolean dangerous(BlockPos p,boolean escapingLava) {
        if(!loaded(p))return true;
        var s=body.level().getBlockState(p);
        return s==null || (!escapingLava && s.getFluidState().is(FluidTags.LAVA)) || s.is(Blocks.FIRE) || s.is(Blocks.SOUL_FIRE)
            || s.is(Blocks.MAGMA_BLOCK) || s.is(Blocks.CAMPFIRE) || s.is(Blocks.SOUL_CAMPFIRE);
    }
    String observe() {
        if(body.entity.isInLava())return "lava";
        if(body.entity.isOnFire())return "fire";
        if(body.entity.isUnderWater() && body.entity.getAirSupply()<180)return "drowning";
        if(body.entity.isInWater())return "treadWater";
        return null;
    }
    void reflex(String reason,long now,BooleanSupplier active) {
        if(now<next || !active.getAsBoolean())return;
        next=now+100;
        Vec3 p=body.position();
        if(reason.equals("lava") && !body.walks()) {
            // Rise directly instead of sliding along the lava/wall. Movement uses
            // guarded snapTo, so native lava drag cannot swallow the ascent.
            if(safeMove(p.add(0,.3,0),active,true,true))return;
            for(int[] d:DIRS)
                if(safeMove(p.add(d[0]*.3,.3,d[1]*.3),active,true,true))return;
            // A low roof can block ascent while a safe lateral exit is open.
            for(int[] d:DIRS)
                if(safeMove(p.add(d[0]*.3,0,d[1]*.3),active,true))return;
        } else if(reason.equals("drowning") || reason.equals("treadWater")) {
            if(body.blocked(p) && liftFromOverhang(p,active))return;
            if(safeMove(p.add(0,.2,0),active,false))return;
            for(int[] d:DIRS) if(safeMove(p.add(d[0]*.2,.1,d[1]*.2),active,false))return;
        } else if(reason.equals("unstuck")) {
            for(int[] d:DIRS) {
                Vec3 dest=p.add(d[0],0,d[1]);
                if(body.navigation.supported(dest)) {body.navigation.tick(dest,.1,now,active);return;}
            }
        } else {
            for(int[] d:DIRS) for(double dy:new double[]{0,.2})
                if(safeMove(p.add(d[0]*.3,dy,d[1]*.3),active,true))return;
        }
    }
    /** Sweep the whole body; never skip a wall or step onto a hazard/unloaded cell. */
    private boolean safeMove(Vec3 to,BooleanSupplier active,boolean dry) {
        return safeMove(to,active,dry,false);
    }
    private boolean safeMove(Vec3 to,BooleanSupplier active,boolean dry,boolean escapingLava) {
        Vec3 from=body.position();
        for(int i=1;i<=4;i++) {
            double t=i/4.; Vec3 p=from.add((to.x()-from.x())*t,(to.y()-from.y())*t,(to.z()-from.z())*t);
            BlockPos c=at(p);
            BlockPos origin=at(from);
            if((!c.equals(origin) && (dangerous(c,escapingLava) || dangerous(c.above(),escapingLava) || dangerous(c.below(),escapingLava))) || body.blocked(p))return false;
            if(dry && (!loaded(c) || body.level().getFluidState(c)==null || body.level().getFluidState(c).is(FluidTags.WATER)))return false;
        }
        if(!active.getAsBoolean())return false;
        body.move(to,active); return body.position().distance(to)<.01;
    }
    /** Walls and fences collide 1.5 blocks high. A body inside that overhang fails every
     * swept step, so hop to the first clear pose above it, through shapeless cells only. */
    private boolean liftFromOverhang(Vec3 from,BooleanSupplier active) {
        double height=body.entity.getBoundingBox().getYsize();
        for(int i=1;i<=6;i++) {
            Vec3 to=from.add(0,i*.1,0);
            if(body.blocked(to))continue;
            for(BlockPos c:List.of(at(from),at(to),at(to.add(0,height,0))))
                if(dangerous(c) || !body.level().getBlockState(c).getCollisionShape(body.level(),c).isEmpty())return false;
            if(!active.getAsBoolean())return false;
            body.move(to,active); return body.position().distance(to)<.01;
        }
        return false;
    }
    boolean atOpenSky() {
        BlockPos p=at(body.position()).above();
        return loaded(p) && body.level().canSeeSky(p);
    }
    boolean inPit() {
        Vec3 start=body.position();
        var seen=new HashSet<GroundRoute.Cell>(); var q=new ArrayDeque<GroundRoute.Cell>();
        var first=new GroundRoute.Cell((int)Math.floor(start.x()),(int)Math.floor(start.y()),(int)Math.floor(start.z()));
        q.add(first); seen.add(first);
        while(!q.isEmpty() && seen.size()<256) {
            var c=q.remove(); if(Math.hypot(c.x()-first.x(),c.z()-first.z())>=6)return false;
            for(int[] d:DIRS) for(int y:new int[]{0,1,-1}) {
                var n=new GroundRoute.Cell(c.x()+d[0],c.y()+y,c.z()+d[1]);
                if(!seen.contains(n) && body.navigation.supported(n) && body.navigation.edge(c,n)) {seen.add(n);q.add(n);}
            }
        }
        return q.isEmpty(); // budget exhaustion is unknown, not permission to dig
    }
    void start(String rung,Vec3 target,long now,BooleanSupplier active) {
        if(!active.getAsBoolean())return;
        clear(); body.navigation.stop(); recovery=rung.equals("tower") && target.y()>body.position().y()+3 && !atOpenSky()?"to_surface":rung; goal=target; generation=body.runner.movementOwner(); step=0; next=now;
    }
    void clear() { BlockWork old=work; work=null; digging=null; recovery=null; if(old!=null)old.cancel(); }
    private boolean safeDig(BlockPos target) {
        if (!loaded(target) || dangerous(target) || target.getY() < at(body.position()).getY()) return false;
        var state=body.level().getBlockState(target);
        if (!FabricBody.simple(state) || state.hasBlockEntity()) return false;
        for (var dir:net.minecraft.core.Direction.values()) {
            BlockPos near=target.relative(dir);
            if (!loaded(near) || !body.level().getFluidState(near).isEmpty() || dangerous(near)) return false;
        }
        return true;
    }
    /** true while a recovery maneuver owns this tick. */
    boolean tick(long now,BooleanSupplier active) {
        if(recovery==null)return false;
        BooleanSupplier own=()->body.runner.ownsMovement(generation) && active.getAsBoolean() && body.runner.ownsMovement(generation);
        if(!own.getAsBoolean()) {clear();return true;}
        if(now<next)return true;
        if(work!=null) {
            // FabricBody rechecks this supplier after every callback and immediately
            // before setBlock; recovery terrain safety must survive the mining delay.
            BlockPos target=digging;
            Result result=work.tick(now,()->own.getAsBoolean() && (target==null || safeDig(target)));
            if(result!=null) {work=null; digging=null; if(!result.status().equals("done"))clear();}
            return true;
        }
        String rung=recovery;
        if(rung.equals("repath")) {clear();return false;}
        if(rung.equals("unstick")) {
            int[] d=DIRS[step++%4]; Vec3 p=body.position();
            if(body.walks()) {
                Vec3 dest=p.add(d[0],0,d[1]);
                if(body.navigation.supported(dest))body.navigation.tick(dest,.1,now,own);
            } else safeMove(p.add(d[0]*.3,0,d[1]*.3),own,true);
            next=now+200; if(step>=4)clear(); return true;
        }
        if(rung.equals("altApproach")) {
            Vec3 p=body.position(); double dx=goal.x()-p.x(),dz=goal.z()-p.z(),len=Math.max(1,Math.hypot(dx,dz));
            Vec3 side=p.add(-dz*4/len,0,dx*4/len);
            body.navigation.tick(side,1,now,own); if(++step>=10)clear(); next=now+200; return true;
        }
        boolean ascent=rung.equals("tower") || rung.equals("to_surface");
        if(rung.equals("to_surface") && atOpenSky()) {clear();return false;}
        Vec3 p=body.position(); int dx=(int)Math.signum(goal.x()-p.x()), dz=(int)Math.signum(goal.z()-p.z());
        if(Math.abs(goal.x()-p.x())>=Math.abs(goal.z()-p.z()))dz=0;else dx=0;
        if(dx==0 && dz==0)dx=1;
        // Stair out through natural terrain, never dig underfoot or into adjacent liquid.
        BlockPos feet=at(p),front=feet.offset(dx,ascent?1:0,dz);
        for(BlockPos c:ascent?List.of(feet.above(2),front.above(),front):List.of(front.above(),front)) {
            if(!loaded(c) || dangerous(c) || !body.claimed(c) || !own.getAsBoolean()) {clear();return true;}
            var s=body.level().getBlockState(c);
            if(!s.isAir()) {
                // Automatic recovery is stricter than creative explicit work: natural/simple blocks only.
                if(!FabricBody.simple(s) || s.hasBlockEntity()) {clear();return true;}
                for(var dir:net.minecraft.core.Direction.values()) {
                    BlockPos near=c.relative(dir);
                    if(!loaded(near) || !body.level().getFluidState(near).isEmpty() || dangerous(near)) {clear();return true;}
                }
                var a=new Action("reflex_recovery","mc.dig",body.helper.id(),60,Map.of("x",c.getX(),"y",c.getY(),"z",c.getZ()));
                if(body.check(a,null)!=null || !own.getAsBoolean()) {clear();return true;}
                digging=c; work=new BlockWork(body,a,now); return true;
            }
        }
        Vec3 dest=new Vec3(front.getX()+.5,front.getY(),front.getZ()+.5);
        if(ascent && !body.navigation.supported(dest)) {
            BlockPos support=front.below();
            if(!loaded(support) || dangerous(support) || !body.claimed(support) || !body.level().getBlockState(support).isAir()) {clear();return true;}
            String material=null;
            for(var stack:body.cargo.snapshot()) {
                if(stack.isEmpty())continue;
                String id=FabricBody.itemId(stack);
                if(id.equals("minecraft:dirt") || id.equals("minecraft:cobblestone") || id.equals("minecraft:netherrack")) {material=id;break;}
            }
            if(material==null) {clear();return true;}
            var a=new Action("reflex_scaffold","mc.place",body.helper.id(),60,Map.of("x",support.getX(),"y",support.getY(),"z",support.getZ(),"block",material));
            if(body.check(a,null)!=null || !own.getAsBoolean()) {clear();return true;}
            work=new BlockWork(body,a,now); return true;
        }
        body.navigation.tick(dest,.1,now,own);
        if(++step >= (rung.equals("to_surface")?96:4))clear();
        next=now+200; return true;
    }
}
