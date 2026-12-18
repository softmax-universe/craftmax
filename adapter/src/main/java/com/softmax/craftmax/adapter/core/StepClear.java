package com.softmax.craftmax.adapter.core;

import java.util.*;
import java.util.function.BooleanSupplier;

/** Finite self-overlap recovery. Uses host navigation for walkers; never teleports them. */
final class StepClear {
    private final BodyPort body;
    private final Action action;
    private final List<Vec3> spots = new ArrayList<>();
    private int cursor;
    private FlightStepper flight;
    private long until;
    StepClear(BodyPort body, Action action) {
        this.body=body;this.action=action;
        Vec3 at=body.position();
        int x=((Number)action.args().get("x")).intValue(), y=((Number)action.args().get("y")).intValue(), z=((Number)action.args().get("z")).intValue();
        for(int dx=-2;dx<=2;dx++)for(int dz=-2;dz<=2;dz++)for(int dy=0;dy<=1;dy++) {
            Vec3 p=new Vec3(Math.floor(at.x())+.5+dx,Math.floor(at.y())+dy,Math.floor(at.z())+.5+dz);
            if(p.x()>x-.5 && p.x()<x+1.5 && p.z()>z-.5 && p.z()<z+1.5 && p.y()>y-1.8 && p.y()<y+1)continue;
            if(body.canRoam(p) && !body.blocked(p) && body.blocks().observeCheckFrom(action,p)==null)spots.add(p);
        }
        spots.sort(Comparator.comparingDouble(at::distance));
    }
    Result tick(long now, BooleanSupplier active) {
        if(!active.getAsBoolean())return new Result("failed","interrupted","cancelled",Map.of());
        if(!body.blocks().selfOverlap(action)) {body.stopNavigation();return new Result("done","clear","",Map.of());}
        if(cursor>=Math.min(3,spots.size())) {body.stopNavigation();return new Result("failed","interrupted","occupied",Map.of());}
        Vec3 target=spots.get(cursor);
        if(flight==null) {flight=new FlightStepper(target,.4,.05,30);until=now+1500;}
        if(!body.canRoam(target) || body.blocked(target) || now>=until) {cursor++;flight=null;body.stopNavigation();return null;}
        if(body.walks())body.navigate(target,.05,now,active);
        else {
            Vec3 next=flight.step(body.position(),p->!body.canRoam(p)||body.blocked(p));
            if(active.getAsBoolean())body.move(next, active);
            if(flight.phase()!=FlightStepper.Phase.MOVING) {cursor++;flight=null;}
        }
        return null;
    }
}
