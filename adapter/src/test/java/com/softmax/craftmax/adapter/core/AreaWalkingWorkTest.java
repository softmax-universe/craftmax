package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import static com.softmax.craftmax.adapter.core.AreaWorkTest.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;

class AreaWalkingWorkTest {
    static class Walker extends World {
        Vec3 at=new Vec3(-8,1,.5);
        int navigations, stops;
        boolean stuck;
        final List<Vec3> goals=new ArrayList<>();
        public boolean walks(){return true;}
        public Vec3 position(){return at;}
        public void move(Vec3 p){fail("walking composites must not fly/teleport");}
        public void navigate(Vec3 goal,double radius,long now,BooleanSupplier active){
            assertTrue(active.getAsBoolean());assertTrue(canRoam(goal));assertFalse(blocked(goal));
            assertEquals(1,goal.y(),"only ground-level stances are visible in this fixture");
            goals.add(goal);navigations++;
            if(!stuck)at=new Vec3(at.x()+Math.signum(goal.x()-at.x())*.5,1,.5);
        }
        public void stopNavigation(){stops++;}
        public String observeCheck(Action a){return observeCheckFrom(a,at);}
        public String observeCheckFrom(Action a,Vec3 p){
            return p.y()==1 && p.distance(new Vec3(cell(a).x()+.5,1,.5))<=3?null:"out_of_reach";
        }
        public String block(Action a){assertNull(observeCheck(a),"never read unseen cells");return super.block(a);}
        public String check(Action a,String old){
            String gate=observeCheck(a);return gate==null?super.check(a,old):gate;
        }
    }
    @Test void walksIntoReachThenStopsBeforeProtectedDig(){
        Walker w=new Walker();w.world.put(new AreaWork.Cell(0,1,0),"minecraft:dirt");
        w.submit(new Action("walk","mc.clear_area","h_one",60,box(0,1,0,0,1,0)));w.tick(100);
        assertEquals("area_cleared",w.results.getFirst().code());assertEquals(1,w.count);
        assertTrue(w.navigations>0);assertTrue(w.stops>0);
        assertTrue(w.at.distance(w.goals.getLast())>.2,"stop once actual reach passes, not only at endpoint");
    }
    @Test void walkingPlacementSidestepsSelfOccupancy(){
        Walker w=new Walker(){
            public String check(Action a,String old){
                String gate=super.check(a,old);if(gate!=null)return gate;
                return Math.abs(at.x()-.5)<1?"occupied":null;
            }
        };
        w.at=new Vec3(.5,1,.5);
        var args=new LinkedHashMap<String,Object>(box(0,1,0,0,1,0));args.put("block","minecraft:dirt");
        w.submit(new Action("sidestep","mc.fill_area","h_one",60,args));w.tick(100);
        assertEquals("area_filled",w.results.getFirst().code(),w.results.getFirst().note());assertEquals(1,w.count);assertTrue(w.navigations>0);
    }
    @Test void cancellationAndClaimLossStopGroundApproach(){
        for(boolean cancel:List.of(true,false)) {
            Walker w=new Walker();w.world.put(new AreaWork.Cell(0,1,0),"minecraft:dirt");
            w.submit(new Action("lost","mc.clear_area","h_one",60,box(0,1,0,0,1,0)));w.tick(2);
            assertTrue(w.navigations>0);int n=w.navigations;
            if(cancel)w.runner.cancel("stopped");else w.boundary=0;
            w.tick(5);assertEquals(n,w.navigations);assertTrue(w.stops>0);assertEquals(0,w.count);
        }
    }
    @Test void unreachableGroundRoutesExhaustFiniteCandidatesWithoutReads(){
        Walker w=new Walker();w.stuck=true;
        w.submit(new Action("stuck","mc.clear_area","h_one",60,box(0,1,0,0,1,0)));w.tick(1100);
        assertEquals("out_of_reach",w.results.getFirst().note());assertEquals(0,w.count);
        assertTrue(new HashSet<>(w.goals).size()<=4);assertTrue(w.stops>0);
    }
    @Test void probeExpiryCannotStartGroundNavigation(){
        boolean[] active={true},expire={false};
        Walker w=new Walker(){public String observeCheck(Action a){
            if(expire[0])active[0]=false;return "out_of_reach";
        }};
        AreaWork work=new AreaWork(w,new Action("expire","mc.clear_area","h_one",60,box(0,1,0,0,1,0)));
        assertNull(work.tick(0,()->active[0]));expire[0]=true;
        assertEquals("interrupted",work.tick(50,()->active[0]).code());assertEquals(0,w.navigations);
    }
}
