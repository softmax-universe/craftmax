package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.Vec3;

/** Cosmetic poses never overlap a task. Bounce is absolute around a fixed, collision-safe anchor. */
final class FabricBodyLanguage {
    final FabricBody body;
    Vec3 anchor,last;
    float yaw;
    long started;
    FabricBodyLanguage(FabricBody body) {this.body=body;}
    void reset() {anchor=null;last=null;}
    void tick(String mood,long tick,boolean active) {
        if(active) {reset();return;}
        if(mood.equals("listening")) {
            restore();var owner=body.owner();if(owner==null)return;
            var direction=owner.getEyePosition().subtract(body.entity.getEyePosition());
            if(direction.lengthSqr()>64 || direction.lengthSqr()<1e-8)return;
            float y=(float)Math.toDegrees(Math.atan2(-direction.x(),direction.z()));
            float pitch=(float)-Math.toDegrees(Math.atan2(direction.y(),Math.hypot(direction.x(),direction.z())));
            rotate(y,pitch);return;
        }
        if(!mood.equals("thinking") && !mood.equals("revising")) {restore();return;}
        if(anchor==null || last!=null && distance(body.position(),last)>0.0001) {
            anchor=body.position();yaw=body.entity.getYRot();started=tick;
        }
        long elapsed=tick-started;
        // Walking bodies retain solid ground. Flight never accumulates the previous tick's offset.
        Vec3 next=new Vec3(anchor.x(),anchor.y()+(body.walks()?0:.1*(1-Math.cos(elapsed*Math.PI/20))),anchor.z());
        long generation=body.generation();Object session=body.runtime.connection;
        if(!body.blocked(next) && body.custody(generation,session) && body.runner.activeId()==null) {
            body.entity.snapTo(next.x(),next.y(),next.z());last=next;
            rotate(yaw+(float)(elapsed*6%360),0);
        }
    }
    void restore() {
        Vec3 target=anchor,previous=last;
        if(target!=null && previous!=null && distance(body.position(),previous)<0.0001) {
            long generation=body.generation();Object session=body.runtime.connection;
            if(!body.blocked(target) && body.custody(generation,session) && body.runner.activeId()==null)body.entity.snapTo(target.x(),target.y(),target.z());
        }
        reset();
    }
    static double distance(Vec3 a,Vec3 b) {return Math.pow(a.x()-b.x(),2)+Math.pow(a.y()-b.y(),2)+Math.pow(a.z()-b.z(),2);}
    private void rotate(float yaw,float pitch) {body.entity.setYRot(yaw);body.entity.setXRot(pitch);body.entity.setYHeadRot(yaw);body.entity.setYBodyRot(yaw);}
}
