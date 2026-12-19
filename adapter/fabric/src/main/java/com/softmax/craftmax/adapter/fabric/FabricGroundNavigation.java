package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.function.*;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.entity.Mob;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;

/** Bounded supported cardinal steps. No autonomous native path survives task custody. */
final class FabricGroundNavigation {
    private final Mob entity;
    private final Predicate<Vec3> roam;
    private List<GroundRoute.Cell> route=List.of();
    private Vec3 target;
    private long nextStep;
    private final Predicate<BlockPos> opener;
    FabricGroundNavigation(Mob entity,Predicate<Vec3> roam) {this(entity,roam,p->false);}
    /** The opener owns every claim/protection check; it returns true only after a confirmed change. */
    FabricGroundNavigation(Mob entity,Predicate<Vec3> roam,Predicate<BlockPos> opener) {this.entity=entity;this.roam=roam;this.opener=opener;}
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
    boolean supported(GroundRoute.Cell at) {return supported(at.center());}
    boolean supported(Vec3 p) {
        if(!clear(p))return false;
        double hw=entity.getBbWidth()/2-.001;
        for(int x=(int)Math.floor(p.x()-hw);x<=Math.floor(p.x()+hw);x++)
            for(int z=(int)Math.floor(p.z()-hw);z<=Math.floor(p.z()+hw);z++) {
                BlockPos below=BlockPos.containing(x,p.y()-1,z);
                if(!level().hasChunkAt(below) || !roam.test(new Vec3(x,p.y()-1,z)))continue;
                if(level().getBlockState(below).isFaceSturdy(level(),below,Direction.UP))return true;
            }
        return false;
    }
    boolean edge(GroundRoute.Cell from,GroundRoute.Cell to) {
        return edge(from,to,this::clear);
    }
    static boolean edge(GroundRoute.Cell from,GroundRoute.Cell to,Predicate<Vec3> clear) {
        if(Math.abs(from.x()-to.x())+Math.abs(from.z()-to.z())!=1 || Math.abs(from.y()-to.y())>1)return false;
        Vec3 a=from.center(),b=to.center();double high=Math.max(a.y(),b.y());
        for(int i=0;i<=4;i++) {
            double t=i/4.;
            if(!clear.test(new Vec3(a.x(),a.y()+(high-a.y())*t,a.z()))
                || !clear.test(new Vec3(a.x()+(b.x()-a.x())*t,high,a.z()+(b.z()-a.z())*t))
                || !clear.test(new Vec3(b.x(),high+(b.y()-high)*t,b.z())))return false;
        }
        return true;
    }
    // A sphere can touch a supported floor only at a cell corner, with no center inside.
    // Keep the shared bounded route search; remember reachable terminal cells at native edges.
    private Vec3 arrival(GroundRoute.Cell at,Vec3 goal,double radius) {
        Vec3 p=new Vec3(Math.clamp(goal.x(),at.x(),at.x()+1.),at.y(),Math.clamp(goal.z(),at.z(),at.z()+1.));
        return p.distance(goal)<=radius && supported(p) && sweep(at.center(),p)?p:null;
    }
    private boolean sweep(Vec3 from,Vec3 to) {
        if(Math.abs(from.y()-to.y())>.001)return false;
        for(int i=0;i<=8;i++) {
            double t=i/8.;
            if(!supported(new Vec3(from.x()+(to.x()-from.x())*t,from.y(),from.z()+(to.z()-from.z())*t)))return false;
        }
        return true;
    }
    private List<GroundRoute.Cell> find(GroundRoute.Cell start,Vec3 goal,double radius) {
        // Cheap common case: any intersecting cell center is at most half a diagonal
        // farther from the sphere. Accept it only after checking the actual arrival point.
        var nearby=GroundRoute.find(start,goal,radius+Math.sqrt(.5),4096,this::supported,this::edge);
        if(!nearby.isEmpty() && arrival(nearby.getLast(),goal,radius)!=null)return nearby;
        var terminals=new LinkedHashSet<GroundRoute.Cell>();
        var direct=GroundRoute.find(start,goal,radius,4096,this::supported,(from,to)->{
            if(!edge(from,to))return false;
            if(arrival(to,goal,radius)!=null)terminals.add(to);
            return true;
        });
        if(!direct.isEmpty() || terminals.isEmpty())return direct;
        return GroundRoute.find(start,terminals.getFirst().center(),.001,4096,this::supported,this::edge);
    }
    void tick(Vec3 goal,double radius,long now,BooleanSupplier active) {
        if(!active.getAsBoolean() || entity.isRemoved() || now<nextStep)return;
        nextStep=now+200; Vec3 actual=position();GroundRoute.Cell start=cell(actual);
        if(actual.distance(goal)<=radius)return;
        Vec3 finish=arrival(start,goal,radius);
        if(finish!=null && sweep(actual,finish) && active.getAsBoolean()){move(finish);return;}
        if(target==null || target.distance(goal)>.25 || route.isEmpty()) {
            target=goal;route=find(start,goal,radius);
        }
        if(route.isEmpty()){doorway(actual,start,goal,active);return;}
        GroundRoute.Cell next=route.getFirst();
        if(!supported(next) || !edge(start,next)){route=List.of();return;}
        Vec3 center=start.center();if(Math.abs(actual.y()-center.y())>.1)return;
        for(int i=0;i<=4;i++){double t=i/4.;if(!clear(new Vec3(actual.x()+(center.x()-actual.x())*t,actual.y(),actual.z()+(center.z()-actual.z())*t)))return;}
        if(!active.getAsBoolean())return;
        move(next.center());route=route.subList(1,route.size());
    }
    // Doorways: the cardinal route search cannot sweep through a closed or half-open
    // door frame. Open a hand-openable door ahead, then walk the doorway directly.
    // Only cells that are doors take part, so this never becomes free-form flight.
    private void doorway(Vec3 actual,GroundRoute.Cell start,Vec3 goal,BooleanSupplier active) {
        double dx=goal.x()-actual.x(),dz=goal.z()-actual.z();
        List<Direction> dirs=new ArrayList<>();
        for(Direction d:Direction.Plane.HORIZONTAL)if(d.getStepX()*dx+d.getStepZ()*dz>1e-6)dirs.add(d);
        dirs.sort(Comparator.comparingDouble((Direction d)->-(d.getStepX()*dx+d.getStepZ()*dz)));
        BlockPos current=new BlockPos(start.x(),start.y(),start.z());
        if(!doorwayReadable(current,active))return;
        boolean here=FabricSurvival.openable(level().getBlockState(current));
        for(Direction d:dirs) {
            BlockPos ahead=new BlockPos(start.x()+d.getStepX(),start.y(),start.z()+d.getStepZ());
            if(!doorwayReadable(ahead,active))continue;
            var state=level().getBlockState(ahead);
            boolean door=FabricSurvival.openable(state);
            if(!door && !here)continue;
            if(door && !state.getValue(BlockStateProperties.OPEN)) {
                if(!active.getAsBoolean())return;
                if(opener.test(ahead))return;
                continue;
            }
            Vec3 to=new Vec3(ahead.getX()+.5,start.y(),ahead.getZ()+.5);
            if(active.getAsBoolean() && supported(to) && active.getAsBoolean()){move(to);return;}
        }
    }
    private boolean doorwayReadable(BlockPos at,BooleanSupplier active) {
        return active.getAsBoolean() && level().hasChunkAt(at) && level().isInWorldBounds(at)
            && roam.test(new Vec3(at.getX(),at.getY(),at.getZ())) && active.getAsBoolean();
    }
    private void move(Vec3 p) {
        Vec3 from=position();entity.setYRot((float)Math.toDegrees(Math.atan2(from.x()-p.x(),p.z()-from.z())));
        entity.snapTo(p.x(),p.y(),p.z());
    }
    void fall(BooleanSupplier active) {
        if(!active.getAsBoolean())return;
        Vec3 at=position(),next=at;
        for(int i=1;i<=5;i++){Vec3 p=new Vec3(at.x(),at.y()-i*.05,at.z());if(!clear(p))break;next=p;}
        // clear() calls host claim policy. Its return value cannot renew revoked
        // custody, even if a callback restores the kill/opening state before return.
        if(next.y()<at.y() && active.getAsBoolean())move(next);
    }
    void stop(){entity.getNavigation().stop();route=List.of();target=null;nextStep=0;}
}
