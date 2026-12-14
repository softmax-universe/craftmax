package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.function.*;
import org.bukkit.*;
import org.bukkit.entity.Mob;
import org.bukkit.util.BoundingBox;

/** Ground-only reference locomotion. Paper supplies the first route; its pathfinder
 * does not excavate/place terrain and can reject wide bodies on short quarry ramps.
 * The bounded fallback uses supported cardinal steps, never a flying line to target.
 * Terrain preparation is ordinary mc.dig/mc.place, with BlockWork's normal fences. */
final class GroundNavigation {
    private final Mob entity;
    private final Predicate<Vec3> roam;
    private List<GroundRoute.Cell> route=List.of();
    private Vec3 target;
    private long nextStep;
    GroundNavigation(Mob entity,Predicate<Vec3> roam) { this.entity=entity; this.roam=roam; }
    private GroundRoute.Cell cell(Location p) { return new GroundRoute.Cell(p.getBlockX(),p.getBlockY(),p.getBlockZ()); }
    private Location location(Vec3 p) {
        Location from = entity.getLocation();
        double dx = p.x() - from.getX(), dz = p.z() - from.getZ();
        float yaw = dx * dx + dz * dz > .00001 ? (float)Math.toDegrees(Math.atan2(-dx, dz)) : from.getYaw();
        return new Location(entity.getWorld(), p.x(), p.y(), p.z(), yaw, 0);
    }
    private boolean clear(Vec3 p) {
        World w=entity.getWorld(); double hw=entity.getWidth()/2;
        if(!roam.test(p) || p.y()<w.getMinHeight() || p.y()+entity.getHeight()>=w.getMaxHeight()) return false;
        for(int x=(int)Math.floor(p.x()-hw);x<=Math.floor(p.x()+hw);x++)
            for(int z=(int)Math.floor(p.z()-hw);z<=Math.floor(p.z()+hw);z++) if(!w.isChunkLoaded(x>>4,z>>4)) return false;
        return !w.hasCollisionsIn(new BoundingBox(p.x()-hw,p.y()+.001,p.z()-hw,p.x()+hw,p.y()+entity.getHeight(),p.z()+hw));
    }
    boolean supported(Vec3 at) { return supported(new GroundRoute.Cell((int)Math.floor(at.x()),(int)Math.floor(at.y()),(int)Math.floor(at.z()))); }
    private boolean supported(GroundRoute.Cell at) {
        Vec3 p=at.center(); if(!clear(p)) return false;
        // Wide golems step onto a riser before their centre crosses its edge.
        // A full block under any overlapping part of the footprint supports them.
        double hw=entity.getWidth()/2-.001;
        for(int x=(int)Math.floor(p.x()-hw);x<=Math.floor(p.x()+hw);x++)
            for(int z=(int)Math.floor(p.z()-hw);z<=Math.floor(p.z()+hw);z++) {
                var below=entity.getWorld().getBlockAt(x,at.y()-1,z);
                if(below.getType().isSolid() && below.getBoundingBox().getMaxY()>=at.y()-.001) return true;
            }
        return false;
    }
    private boolean edge(GroundRoute.Cell from,GroundRoute.Cell to) {
        if(Math.abs(from.x()-to.x())+Math.abs(from.z()-to.z())!=1 || Math.abs(from.y()-to.y())>1) return false;
        Vec3 a=from.center(),b=to.center(); double high=Math.max(a.y(),b.y());
        // Sweep up, across, down. In particular never step upward through a ceiling.
        for(int i=0;i<=4;i++) {
            double t=i/4.;
            if(!clear(new Vec3(a.x(),a.y()+(high-a.y())*t,a.z()))
                || !clear(new Vec3(a.x()+(b.x()-a.x())*t,high,a.z()+(b.z()-a.z())*t))
                || !clear(new Vec3(b.x(),high+(b.y()-high)*t,b.z()))) return false;
        }
        return true;
    }
    void tick(Vec3 goal,double radius,long now,BooleanSupplier active) {
        if(!active.getAsBoolean() || !entity.isValid() || now<nextStep) return;
        GroundRoute.Cell start=cell(entity.getLocation());
        nextStep=now+200;
        Vec3 actualPosition=new Vec3(entity.getX(),entity.getY(),entity.getZ());
        // Resolve exact (non-cell-centred) targets without inventing flying edges.
        if(Math.abs(actualPosition.y()-goal.y())<.1 && actualPosition.distance(goal)<=1.5 && supported(cell(location(goal)))) {
            boolean swept=true;
            for(int i=0;i<=8;i++) { double t=i/8.; Vec3 sample=new Vec3(actualPosition.x()+(goal.x()-actualPosition.x())*t,goal.y(),actualPosition.z()+(goal.z()-actualPosition.z())*t); if(!clear(sample) || !supported(cell(location(sample)))) swept=false; }
            if(swept && active.getAsBoolean()) { entity.teleport(location(goal)); return; }
        }
        if(target==null || target.distance(goal)>.25 || route.isEmpty()) {
            target=goal; route=List.of();
            // Read Paper's route, but do not leave an autonomous navigation running
            // beyond the task's generation/deadline fences.
            var paper=entity.getPathfinder().findPath(location(goal));
            if(paper!=null) {
                List<GroundRoute.Cell> proposal=new ArrayList<>(); GroundRoute.Cell previous=start;
                for(Location point:paper.getPoints()) {
                    GroundRoute.Cell next=cell(point); if(next.equals(previous)) continue;
                    if(!supported(next) || !edge(previous,next)) { proposal.clear(); break; }
                    proposal.add(next); previous=next;
                }
                if(!proposal.isEmpty() && previous.center().distance(goal)<=Math.max(radius,.72)) route=proposal;
            }
            if(route.isEmpty()) route=GroundRoute.find(start,goal,Math.max(radius,.72),4096,this::supported,this::edge);
        }
        if(route.isEmpty()) return;
        GroundRoute.Cell next=route.getFirst();
        if(!supported(next) || !edge(start,next)) { route=List.of(); return; }
        // The current location can have sub-block offsets (spawn, gravity, external
        // movement). Fence the centering sweep too, not just the grid edge.
        Vec3 actual=new Vec3(entity.getX(),entity.getY(),entity.getZ()),center=start.center();
        if(Math.abs(actual.y()-center.y())>.1) return;
        for(int i=0;i<=4;i++) { double t=i/4.; if(!clear(new Vec3(actual.x()+(center.x()-actual.x())*t,actual.y(),actual.z()+(center.z()-actual.z())*t))) return; }
        if(!active.getAsBoolean()) return;
        if(entity.teleport(location(next.center()))) { route=route.subList(1,route.size()); nextStep=now+200; }
    }
    /** Aware=false suppresses vanilla travel (including falling). Apply only a
     * downward collision-swept settle; this never supplies an upward/flying edge. */
    void fall() {
        Vec3 at=new Vec3(entity.getX(),entity.getY(),entity.getZ());
        Vec3 next=at;
        for(int i=1;i<=5;i++) {
            Vec3 sample=new Vec3(at.x(),at.y()-i*.05,at.z());
            if(!clear(sample)) break;
            next=sample;
        }
        if(next.y()<at.y()) entity.teleport(location(next));
    }
    void stop() { entity.getPathfinder().stopPathfinding(); route=List.of(); target=null; nextStep=0; }
}
