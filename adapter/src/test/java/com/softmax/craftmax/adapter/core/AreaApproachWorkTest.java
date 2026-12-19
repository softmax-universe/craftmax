package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import static com.softmax.craftmax.adapter.core.AreaWorkTest.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class AreaApproachWorkTest {
    static class FlyingWorld extends World {
        Vec3 at=new Vec3(.5,6,.5);
        List<Vec3> moves=new ArrayList<>();
        public Vec3 position(){return at;}
        public void move(Vec3 p){moves.add(p);at=p;}
        public String observeCheck(Action a){return observeCheckFrom(a,at);}
        public String block(Action a){assertNull(observeCheck(a));return super.block(a);}
    }
    // #1018: a furnished upper floor can leave no above/level/centre-below stance
    // for roof work; the approach must also consider lower side stances.
    @Test void approachesCeilingFromBelowAndBesideObstructedCentre() {
        Vec3 side=new Vec3(2.5,4.1,.5);
        FlyingWorld w=new FlyingWorld(){
            public boolean blocked(Vec3 p){return p.x()==.5 && p.z()==.5 && p.y()<5;}
            public String observeCheckFrom(Action a,Vec3 feet){return feet.distance(side)<.001?null:"out_of_reach";}
        };
        w.at=new Vec3(-6,4.1,.5);
        w.submit(new Action("ceiling","mc.clear_area","h_one",30,box(0,5,0,0,5,0)));w.tick(200);
        assertEquals("area_cleared",w.results.getFirst().code());
        assertTrue(w.moves.stream().anyMatch(p->side.distance(p)<.001));
    }
    // #1041: the same enclosed upper-floor geometry made mc.fill_area fail as
    // "interrupted" (out_of_reach, no approach stance) on every retry until the
    // curriculum observation deadline expired. Floor fills need the lower side stance too.
    @Test void fillsCeilingFromBelowAndBesideObstructedCentre() {
        Vec3 side=new Vec3(2.5,4.1,.5);
        FlyingWorld w=new FlyingWorld(){
            public boolean blocked(Vec3 p){return p.x()==.5 && p.z()==.5 && p.y()<5;}
            public String observeCheckFrom(Action a,Vec3 feet){return feet.distance(side)<.001?null:"out_of_reach";}
            public String block(Action a){return "minecraft:air";}
        };
        w.at=new Vec3(-6,4.1,.5);
        Map<String,Object> args=new LinkedHashMap<>(box(0,5,0,0,5,0));
        args.put("block","minecraft:oak_planks");
        w.submit(new Action("ceilingFill","mc.fill_area","h_one",30,args));w.tick(200);
        assertEquals("area_filled",w.results.getFirst().code());
        assertTrue(w.moves.stream().anyMatch(p->side.distance(p)<.001));
    }
    @Test void picksVantageWithMostRemainingReachableCellsAndStaysThere() {
        Vec3 near=new Vec3(.5,2.1,.5),cluster=new Vec3(2.5,2.1,.5);
        FlyingWorld w=new FlyingWorld(){
            public String observeCheckFrom(Action a,Vec3 feet){
                if(feet.distance(cluster)<.001)return null;
                return feet.distance(near)<.001 && cell(a).x()==0?null:"out_of_reach";
            }
        };
        w.submit(new Action("cluster","mc.clear_area","h_one",10,box(0,1,0,1,1,0)));w.tick(30);
        assertEquals("area_cleared",w.results.getFirst().code());
        assertTrue(cluster.distance(w.moves.getLast())<.001);
        assertFalse(w.moves.contains(near));
        assertEquals(2,((List<?>)w.results.getFirst().evidence().get("skipped")).size());
    }
    @Test void tiesPreferElevatedThenNearestVisibleCandidate() {
        Vec3 low=new Vec3(2.5,1.1,.5),high=new Vec3(2.5,2.1,.5),far=new Vec3(-1.5,2.1,.5);
        FlyingWorld w=new FlyingWorld(){
            public String observeCheckFrom(Action a,Vec3 feet){
                return List.of(low,high,far).stream().anyMatch(p->feet.distance(p)<.001)?null:"out_of_reach";
            }
        };
        w.at=new Vec3(3,1,.5);
        w.submit(new Action("tie","mc.clear_area","h_one",10,box(0,1,0,0,1,0)));w.tick(30);
        assertEquals("area_cleared",w.results.getFirst().code());assertEquals(high,w.moves.getLast());
    }
    @Test void excludesBlockedAndOutsideRoamCandidatesBeforeLosProbe() {
        Vec3 valid=new Vec3(-1.5,1.1,.5);
        FlyingWorld w=new FlyingWorld(){
            public boolean canRoam(Vec3 p){return p.x()<=.5;}
            public boolean blocked(Vec3 p){return p.x()==.5;}
            public String observeCheckFrom(Action a,Vec3 feet){
                // The current pose is checked ordinarily; candidate probes must
                // never inspect geometry from a forbidden or colliding stance.
                if(!feet.equals(at)){assertTrue(canRoam(feet));assertFalse(blocked(feet));}
                return feet.distance(valid)<.001?null:"out_of_reach";
            }
        };
        // Keep the actual flight corridor clear (the blocked candidates are x=.5).
        w.at=new Vec3(-3,4,.5);
        w.submit(new Action("bounds","mc.clear_area","h_one",10,box(0,1,0,0,1,0)));w.tick(30);
        assertEquals("area_cleared",w.results.getFirst().code());assertEquals(valid,w.moves.getLast());
    }
    @Test void noVisibleCandidateFailsWithoutAnyPhysicalMoveOrMaterialRead() {
        FlyingWorld w=new FlyingWorld(){
            public String observeCheckFrom(Action a,Vec3 feet){return "out_of_reach";}
            public String block(Action a){fail("unseen material must not be read");return null;}
        };
        w.submit(action("mc.clear_area",box(0,1,0,0,1,0)));w.tick(1);
        assertTrue(w.moves.isEmpty());assertEquals("interrupted",w.results.getFirst().code());
        assertEquals(0,w.results.getFirst().evidence().get("completed"));
    }
    @Test void arrivalLosChangeExhaustsAlternatesWithoutReadingTarget() {
        Vec3 target=new Vec3(.5,3.1,.5);
        FlyingWorld w=new FlyingWorld(){
            public String observeCheck(Action a){return "out_of_reach";}
            public String observeCheckFrom(Action a,Vec3 feet){return null;}
            public String block(Action a){fail("arrival must recheck actual LOS");return null;}
        };
        w.submit(new Action("changed","mc.clear_area","h_one",60,box(0,1,0,0,1,0)));w.tick(1000);
        assertEquals(1,w.results.size());
        assertEquals("failed",w.results.getFirst().status());
        assertEquals("interrupted",w.results.getFirst().code());
        assertEquals("out_of_reach",w.results.getFirst().note());
        assertTrue(w.moves.stream().anyMatch(p->target.distance(p)<.001),"first try the preferred endpoint");
        assertTrue(target.distance(w.moves.getLast())>.001,"then try alternate endpoints");
        assertEquals(0,w.count);
    }
    @Test void expiryDuringApproachProbeNeverMovesBody() {
        for (boolean expireInCollision : List.of(false,true)) {
            boolean[] active={true},expire={false};
            FlyingWorld w=new FlyingWorld(){
                public String observeCheck(Action a){
                    if(expire[0] && !expireInCollision) active[0]=false;
                    return "out_of_reach";
                }
                public String observeCheckFrom(Action a,Vec3 feet){return null;}
                public boolean blocked(Vec3 p){
                    if(expire[0] && expireInCollision) active[0]=false;
                    return false;
                }
            };
            AreaWork work=new AreaWork(w,new Action("expire","mc.clear_area","h_one",60,box(0,1,0,0,1,0)));
            assertNull(work.tick(0,()->active[0])); // Plan the approach while active.
            expire[0]=true;
            Result result=work.tick(50,()->active[0]);
            assertTrue(w.moves.isEmpty(),"no move after probe expires active");
            assertNotNull(result);assertEquals("interrupted",result.code());
            assertEquals("task inactive",result.note());assertEquals(0,w.count);
        }
    }
    @Test void selfOccupiedFillSidestepsOutOfCellAndCompletes() {
        FlyingWorld w=new FlyingWorld(){
            public String block(Action a){return "minecraft:air";}
            public String observeCheck(Action a){return null;}
            public String observeCheckFrom(Action a,Vec3 feet){return null;}
            public String check(Action a,String old){
                int x=((Number)a.args().get("x")).intValue(), y=((Number)a.args().get("y")).intValue(), z=((Number)a.args().get("z")).intValue();
                boolean inside = at.x()>x-0.5 && at.x()<x+1.5 && at.y()>y-0.8 && at.y()<y+1.0 && at.z()>z-0.5 && at.z()<z+1.5;
                return inside ? "occupied" : null;
            }
        };
        w.at = new Vec3(0.5, 0.9, 0.5);
        Map<String,Object> args = new LinkedHashMap<>(box(0,1,0,0,1,0));
        args.put("block","minecraft:blue_wool");
        w.submit(new Action("sidestep","mc.fill_area","h_one",10,args));w.tick(30);
        assertEquals("area_filled",w.results.getFirst().code());
        assertFalse(w.moves.isEmpty());
        assertEquals(1,w.results.getFirst().evidence().get("completed"));
    }
    // craftmax-train 4e1c8199934c (#1230): a walking body standing on y=78 occupies
    // 78..79.8, so a fill at y=79 is self-occupied even though feet are a full block
    // below the cell. The heuristic used a 0.8 lower bound, skipped the sidestep and
    // the fill failed "occupied" until the curriculum observation expired.
    @Test void selfOccupiedFillSidestepsWhenBodyStandsOneBlockBelowCell() {
        FlyingWorld w=new FlyingWorld(){
            public String block(Action a){return "minecraft:air";}
            public String observeCheck(Action a){return null;}
            public String observeCheckFrom(Action a,Vec3 feet){return null;}
            public String check(Action a,String old){
                int x=((Number)a.args().get("x")).intValue(), y=((Number)a.args().get("y")).intValue(), z=((Number)a.args().get("z")).intValue();
                boolean inside = at.x()+.3>x && at.x()-.3<x+1 && at.y()+1.8>y && at.y()<y+1 && at.z()+.3>z && at.z()-.3<z+1;
                return inside ? "occupied" : null;
            }
        };
        w.at = new Vec3(0.5, 0.0, 0.5);
        Map<String,Object> args = new LinkedHashMap<>(box(0,1,0,0,1,0));
        args.put("block","minecraft:dirt");
        w.submit(new Action("below","mc.fill_area","h_one",10,args));w.tick(30);
        assertEquals("area_filled",w.results.getFirst().code());
        assertFalse(w.moves.isEmpty());
        assertEquals(1,w.results.getFirst().evidence().get("completed"));
    }
    @Test void fillsNarrowHallwayRoofFromOneBlockLowerSideStance() {
        // Roof at y=3, floor at y=0: only the centre of the one-wide
        // passage is free. Two-block side offsets land in the opposite wall;
        // the centre directly below the target is occupied by the near wall.
        FlyingWorld w=new FlyingWorld(){
            public boolean blocked(Vec3 p){return p.x()<1.3 || p.x()>1.7 || p.y()<1 || p.y()>1.2;}
            public String observeCheckFrom(Action a,Vec3 feet){
                return !blocked(feet) && feet.distance(new Vec3(.5,3,.5))<3 ? null : "out_of_reach";
            }
            public String block(Action a){assertNull(observeCheck(a));return "minecraft:air";}
        };
        w.at=new Vec3(1.5,1.1,5.5);
        var args=new LinkedHashMap<String,Object>(box(0,3,0,0,3,0));
        args.put("block","minecraft:oak_planks");
        w.submit(new Action("narrowRoof","mc.fill_area","h_one",30,args));w.tick(200);
        assertEquals("area_filled",w.results.getFirst().code());
        assertEquals(1,w.count);
        assertEquals(1,w.results.getFirst().evidence().get("completed"));
        assertFalse(w.moves.isEmpty());
        assertTrue(w.moves.stream().noneMatch(w::blocked));
    }
    @Test void lowCeilingHallwayWallCellIsApproachedFromStanceBelowTarget() {
        // An enclosed hallway can leave only a stance one block below a wall
        // target with line of sight; it must be an approach candidate.
        Vec3 below=new Vec3(2.5,.1,.5);
        FlyingWorld w=new FlyingWorld(){
            public String observeCheckFrom(Action a,Vec3 feet){
                return feet.distance(below)<.001?null:"out_of_reach";
            }
        };
        w.at=new Vec3(2.5,.1,3.5);
        w.submit(new Action("below","mc.clear_area","h_one",10,box(0,1,0,0,1,0)));w.tick(30);
        assertEquals("area_cleared",w.results.getFirst().code());
        assertTrue(below.distance(w.moves.getLast())<.001);
    }
    // #1157: a reflex resume() used to reset the approach budget, so a floor layer the
    // body can never observe on arrival kept re-flying until the 60s task deadline
    // (mc.fill_area timed_out/deadline) instead of failing out_of_reach promptly.
    @Test void reflexResumesDoNotMintFreshApproachBudgetForUnreachableFloor() {
        FlyingWorld w=new FlyingWorld(){
            public String observeCheck(Action a){return "out_of_reach";}
            public String observeCheckFrom(Action a,Vec3 feet){return null;}
            public String block(Action a){fail("arrival must recheck actual LOS");return null;}
        };
        w.at=new Vec3(-3.5,77,.5);
        Map<String,Object> args=new LinkedHashMap<>(box(0,81,0,1,81,4));
        args.put("block","minecraft:oak_planks");
        AreaWork work=new AreaWork(w,new Action("floor4Up","mc.fill_area","h_one",60,args));
        Result result=null; long now=0;
        for(int i=0;i<400 && result==null;i++){
            result=work.tick(now,()->true); now+=50;
            if(i%3==2) work.resume(); // a reflex interrupts every few ticks
        }
        assertNotNull(result,"must stop approaching instead of looping until the task deadline");
        assertEquals("failed",result.status());
        assertEquals("interrupted",result.code());
        assertEquals("out_of_reach",result.note());
        assertEquals(0,w.count);
    }
    // #1207: a 2x4 (8-cell) foliage layer under an existing canopy fell below the dense-layer
    // threshold, so the nearest cell was placed first and sealed the cell behind it from the only
    // stance with line of sight; the layer ended interrupted/out_of_reach every retry.
    @Test void smallFoliageLayerFillsFarthestFirstSoNearPlacementsDoNotSealFarCells() {
        FlyingWorld w=new FlyingWorld(){
            { at=new Vec3(-1.5,1.1,2.5); }
            public String observeCheckFrom(Action a,Vec3 feet){
                var c=cell(a);
                // The body looks east: a cell is hidden once the cell directly west of it is filled.
                return world.containsKey(new AreaWork.Cell(c.x()-1,c.y(),c.z()))?"out_of_reach":null;
            }
            public String check(Action a,String old){
                String gate=observeCheck(a);
                return gate!=null?gate:super.check(a,old);
            }
            public String block(Action a){return world.getOrDefault(cell(a),"minecraft:air");}
        };
        w.boundary=10;
        Map<String,Object> args=new LinkedHashMap<>(box(2,1,0,3,1,3));
        args.put("block","minecraft:spruce_leaves");
        w.submit(new Action("canopy","mc.fill_area","h_one",30,args));w.tick(200);
        assertEquals("area_filled",w.results.getFirst().code(),String.valueOf(w.results.getFirst()));
        assertEquals(8,w.count);
        assertEquals(3,w.commits.getFirst().x());
    }
}
