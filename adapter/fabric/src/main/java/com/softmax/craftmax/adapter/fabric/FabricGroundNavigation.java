package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.function.*;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.entity.Mob;

/** Bounded supported cardinal steps. No autonomous native path survives task custody. */
final class FabricGroundNavigation {
    private final Mob entity;
    private final Predicate<Vec3> roam;
    private List<GroundRoute.Cell> route=List.of();
    private Vec3 target;
    private long nextStep;
    FabricGroundNavigation(Mob entity,Predicate<Vec3> roam) {this.entity=entity;this.roam=roam;}
    private ServerLevel level() {return (ServerLevel)entity.level();}
    private GroundRoute.Cell cell(Vec3 p) {return new GroundRoute.Cell((int)Math.floor(p.x()),(int)Math.floor(p.y()),(int)Math.floor(p.z()));}
    private Vec3 position() {return new Vec3(entity.getX(),entity.getY(),entity.getZ());}
    boolean clear(Vec3 p) {
        double hw=entity.getBbWidth()/2;
        if(!roam.test(p))return false;
        for(int x=(int)Math.floor(p.x()-hw);x<=Math.floor(p.x()+hw);x++)
            for(int z=(int)Math.floor(p.z()-hw);z<=Math.floor(p.z()+hw);z++) {
                BlockPos at=BlockPos.containing(x,p.y(),z);
                if(!level().hasChunkAt(at) || !level().isInWorldBounds(at) || !roam.test(new Vec3(x,p.y(),z)))return false;
            }
        return level().noCollision(entity,entity.getBoundingBox().move(p.x()-entity.getX(),p.y()-entity.getY(),p.z()-entity.getZ()));
    }
    boolean supported(GroundRoute.Cell at) {
        if(!clear(at.center()))return false;
        double hw=entity.getBbWidth()/2-.001; Vec3 p=at.center();
        for(int x=(int)Math.floor(p.x()-hw);x<=Math.floor(p.x()+hw);x++)
            for(int z=(int)Math.floor(p.z()-hw);z<=Math.floor(p.z()+hw);z++) {
                BlockPos below=new BlockPos(x,at.y()-1,z);
                if(!level().hasChunkAt(below) || !roam.test(new Vec3(x,at.y()-1,z)))continue;
                if(level().getBlockState(below).isFaceSturdy(level(),below,Direction.UP))return true;
            }
        return false;
    }
    boolean edge(GroundRoute.Cell from,GroundRoute.Cell to) {
        if(Math.abs(from.x()-to.x())+Math.abs(from.z()-to.z())!=1 || Math.abs(from.y()-to.y())>1)return false;
        Vec3 a=from.center(),b=to.center();double high=Math.max(a.y(),b.y());
        for(int i=0;i<=4;i++) {
            double t=i/4.;
            if(!clear(new Vec3(a.x(),a.y()+(high-a.y())*t,a.z()))
                || !clear(new Vec3(a.x()+(b.x()-a.x())*t,high,a.z()+(b.z()-a.z())*t))
                || !clear(new Vec3(b.x(),high+(b.y()-high)*t,b.z())))return false;
        }
        return true;
    }
    void tick(Vec3 goal,double radius,long now,BooleanSupplier active) {
        if(!active.getAsBoolean() || entity.isRemoved() || now<nextStep)return;
        nextStep=now+200; Vec3 actual=position();GroundRoute.Cell start=cell(actual);
        if(Math.abs(actual.y()-goal.y())<.1 && actual.distance(goal)<=1.5 && supported(cell(goal))) {
            boolean swept=true;
            for(int i=0;i<=8;i++) {double t=i/8.;Vec3 p=new Vec3(actual.x()+(goal.x()-actual.x())*t,goal.y(),actual.z()+(goal.z()-actual.z())*t);if(!clear(p)||!supported(cell(p)))swept=false;}
            if(swept && active.getAsBoolean()){move(goal);return;}
        }
        if(target==null || target.distance(goal)>.25 || route.isEmpty()) {
            target=goal;route=GroundRoute.find(start,goal,Math.max(radius,.72),4096,this::supported,this::edge);
        }
        if(route.isEmpty())return;
        GroundRoute.Cell next=route.getFirst();
        if(!supported(next) || !edge(start,next)){route=List.of();return;}
        Vec3 center=start.center();if(Math.abs(actual.y()-center.y())>.1)return;
        for(int i=0;i<=4;i++){double t=i/4.;if(!clear(new Vec3(actual.x()+(center.x()-actual.x())*t,actual.y(),actual.z()+(center.z()-actual.z())*t)))return;}
        if(!active.getAsBoolean())return;
        move(next.center());route=route.subList(1,route.size());
    }
    private void move(Vec3 p) {
        Vec3 from=position();entity.setYRot((float)Math.toDegrees(Math.atan2(from.x()-p.x(),p.z()-from.z())));
        entity.snapTo(p.x(),p.y(),p.z());
    }
    void fall() {
        Vec3 at=position(),next=at;
        for(int i=1;i<=5;i++){Vec3 p=new Vec3(at.x(),at.y()-i*.05,at.z());if(!clear(p))break;next=p;}
        if(next.y()<at.y())move(next);
    }
    void stop(){entity.getNavigation().stop();route=List.of();target=null;nextStep=0;}
}
