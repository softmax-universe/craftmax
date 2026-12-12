package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class AreaWorkTest {
    static Action action(String op,Map<String,Object> a) {return new Action("a",op,"h_one",1,a);}
    static Map<String,Object> box(int x,int y,int z,int xx,int yy,int zz) {return Map.of("x",x,"y",y,"z",z,"x2",xx,"y2",yy,"z2",zz);}
    static class World implements BodyPort,BlockWork.Port {
        long now; int count; boolean deny,slow,kill; int boundary=2;
        Map<AreaWork.Cell,String> world=new HashMap<>();List<Result> results=new ArrayList<>();
        List<AreaWork.Cell> commits=new ArrayList<>();
        TaskRunner runner=new TaskRunner(this,()->now,(id,pos)->fail());
        AreaWork.Cell cell(Action a){return new AreaWork.Cell(((Number)a.args().get("x")).intValue(),((Number)a.args().get("y")).intValue(),((Number)a.args().get("z")).intValue());}
        public Vec3 position(){return new Vec3(0,0,0);} public void move(Vec3 p){fail();}
        public boolean blocked(Vec3 p){return false;} public String ownerId(){return "p_owner";}
        public Vec3 ownerPosition(){return position();} public boolean canRoam(Vec3 p){return true;}
        public boolean claimedBlock(AreaWork.Cell c){return c.x()<boundary;}
        public BlockWork.Port blocks(){return this;}
        public String block(Action a){assertTrue(claimedBlock(cell(a)),"foreign cells must not even be read");return world.getOrDefault(cell(a),"minecraft:air");}
        public String check(Action a,String old){if(!claimedBlock(cell(a)))return "not_in_claim";if(deny)return "out_of_reach";return old!=null&&!old.equals(block(a))?"target_changed":null;}
        public long breakMillis(Action a){return 100;}public void progress(Action a,float f){}
        public Map<String,Object> query(String what){return Map.of();}
        public Result commit(Action a,String old,java.util.function.BooleanSupplier active){
            if(slow)now=2000;if(kill)runner.cancel("killed");
            if(!active.getAsBoolean() || check(a,old)!=null)return new Result("failed","interrupted","refused",Map.of());
            String next=a.op().equals("mc.dig")?"minecraft:air":(String)a.args().get("block");
            commits.add(cell(a));world.put(cell(a),next);count++;
            return new Result("done",a.op().equals("mc.dig")?"broken":"placed","",Map.of("changed",List.of(Map.of("pos",cell(a).wire(),"from",old,"to",next))));
        }
        void submit(Action a){runner.submit(a,results::add);} void tick(int n){for(int i=0;i<n;i++){now+=50;runner.tick();}}
    }
    static class AirProbeWorld extends World {
        Vec3 at=new Vec3(-20,1,0); int moves,observations;
        public Vec3 position(){return at;}
        public void move(Vec3 p){moves++;at=p;}
        public boolean clearAir(Action a){
            assertTrue(claimedBlock(cell(a)));
            assertTrue(cell(a).y()>0,"protected floor must not be probed");
            return Set.of("minecraft:air","minecraft:cave_air","minecraft:void_air").contains(world.getOrDefault(cell(a),"minecraft:air"));
        }
        public String observeCheck(Action a){
            observations++;
            assertNotEquals("minecraft:air",world.getOrDefault(cell(a),"minecraft:air"),"air must not need a reach observation");
            return observeCheckFrom(a,at);
        }
        public String observeCheckFrom(Action a,Vec3 feet){
            return feet.distance(new Vec3(cell(a).x()+.5,cell(a).y()+.5,cell(a).z()+.5))>4?"out_of_reach":null;
        }
    }
    @Test void allAirClearCompletesWithoutFlyingOrObservingBlockIdentities(){
        AirProbeWorld w=new AirProbeWorld();w.boundary=100;
        w.world.put(new AreaWork.Cell(1,1,0),"minecraft:cave_air");
        w.world.put(new AreaWork.Cell(2,1,0),"minecraft:void_air");
        Vec3 before=w.position();
        w.submit(new Action("air","mc.clear_area","h_one",60,box(0,1,0,95,1,0)));
        w.tick(2);
        Result r=w.results.getFirst();
        assertEquals("area_cleared",r.code());assertEquals(96,((List<?>)r.evidence().get("skipped")).size());
        assertEquals(0,w.moves);assertEquals(before,w.position());assertEquals(0,w.observations);assertEquals(0,w.count);
    }
    @Test void mixedClearOnlyApproachesNonAirAndPreservesFloorFilterAndClaim(){
        AirProbeWorld w=new AirProbeWorld();
        w.world.put(new AreaWork.Cell(1,1,0),"minecraft:dirt");
        w.world.put(new AreaWork.Cell(1,2,0),"minecraft:stone");
        w.world.put(new AreaWork.Cell(0,0,0),"minecraft:dirt");
        var args=new LinkedHashMap<String,Object>(box(0,0,0,2,2,0));
        args.put("floor_y",0);args.put("blocks",List.of("minecraft:dirt"));
        w.submit(new Action("mixed","mc.clear_area","h_one",60,args));w.tick(150);
        assertEquals("area_cleared",w.results.getFirst().code());assertTrue(w.moves>0);
        assertEquals(List.of(new AreaWork.Cell(1,1,0)),w.commits);
        assertEquals("minecraft:stone",w.world.get(new AreaWork.Cell(1,2,0)));
        assertEquals("minecraft:dirt",w.world.get(new AreaWork.Cell(0,0,0)));
        assertEquals(5,((List<?>)w.results.getFirst().evidence().get("skipped")).size());
    }
    @Test void targetBecomingAirDuringApproachCancelsFlightImmediately(){
        AirProbeWorld w=new AirProbeWorld();
        var c=new AreaWork.Cell(0,1,0);w.world.put(c,"minecraft:dirt");
        w.submit(new Action("vanished","mc.clear_area","h_one",60,box(0,1,0,0,1,0)));w.tick(2);
        assertTrue(w.moves>0);int moves=w.moves;
        w.world.remove(c);w.tick(1);
        assertEquals(moves,w.moves);assertEquals("area_cleared",w.results.getFirst().code());assertEquals(0,w.count);
    }
    @Test void claimLossDuringApproachDoesNotTakeAnotherFlightStep(){
        AirProbeWorld w=new AirProbeWorld();w.world.put(new AreaWork.Cell(0,1,0),"minecraft:dirt");
        w.submit(new Action("lost","mc.clear_area","h_one",60,box(0,1,0,0,1,0)));w.tick(2);
        int moves=w.moves;assertTrue(moves>0);w.boundary=0;w.tick(1);
        assertEquals(moves,w.moves);assertEquals(0,w.count);
        assertEquals(List.of(Map.of("pos",Map.of("x",0,"y",1,"z",0),"code","not_in_claim")),w.results.getFirst().evidence().get("skipped"));
    }
    @Test void filteredClearPreservesUnselectedStructuresAndReportsEveryCell(){
        World w=new World();
        w.world.put(new AreaWork.Cell(0,1,0),"minecraft:dirt");
        w.world.put(new AreaWork.Cell(1,1,0),"minecraft:stone");
        var args=new LinkedHashMap<String,Object>(box(0,1,0,1,1,0));
        args.put("blocks",List.of("minecraft:dirt"));
        w.submit(action("mc.clear_area",args));w.tick(12);
        assertEquals("minecraft:stone",w.world.get(new AreaWork.Cell(1,1,0)));
        assertEquals(1,w.count);
        assertEquals(List.of(Map.of("pos",Map.of("x",1,"y",1,"z",0),"code","filtered")),w.results.getFirst().evidence().get("skipped"));
    }
    @Test void clearStripStartsAtFirstCornerAndRetainsTopDownOrder(){
        World w=new World();w.boundary=4;
        for(int y=1;y<=2;y++)for(int z=0;z<4;z++)w.world.put(new AreaWork.Cell(0,y,z),"minecraft:dirt");
        w.submit(new Action("reverse","mc.clear_area","h_one",10,box(0,1,3,0,2,0)));w.tick(40);
        assertEquals(List.of(new AreaWork.Cell(0,2,3),new AreaWork.Cell(0,2,2),new AreaWork.Cell(0,2,1),new AreaWork.Cell(0,2,0),
            new AreaWork.Cell(0,1,3),new AreaWork.Cell(0,1,2),new AreaWork.Cell(0,1,1),new AreaWork.Cell(0,1,0)),w.commits);
        assertEquals(8,w.results.getFirst().evidence().get("completed"));
    }
    @Test void filteredColumnRequiresAnExactSideApproachNotAnOccludedArrivalRadius(){
        World w=new World(){
            Vec3 at=new Vec3(0,5,4);
            public Vec3 position(){return at;} public void move(Vec3 p){at=p;}
            public boolean blocked(Vec3 p){return Math.abs(p.x()-.5)<.7&&Math.abs(p.z()-.5)<.7&&p.y()<4;}
            public String observeCheck(Action a){
                return observeCheckFrom(a,at);
            }
            public String observeCheckFrom(Action a,Vec3 feet){
                // Top-down clearing may leave a taller, unselected column.
                // Its lower face is visible from a clear side, never from above.
                return feet.y()>2.5||feet.distance(new Vec3(.5,1.5,.5))>4?"out_of_reach":null;
            }
        };
        w.world.put(new AreaWork.Cell(0,1,0),"minecraft:stone");
        var args=new LinkedHashMap<String,Object>(box(0,1,0,0,1,0));args.put("blocks",List.of("minecraft:dirt"));
        w.submit(new Action("side","mc.clear_area","h_one",10,args));w.tick(100);
        assertEquals("area_cleared",w.results.getFirst().code());assertEquals(0,w.count);
        assertEquals("filtered",((Map<?,?>)((List<?>)w.results.getFirst().evidence().get("skipped")).getFirst()).get("code"));
    }
    @Test void occludedAirFliesDirectlyToTheOnlyVisiblePose(){
        List<Vec3> moves=new ArrayList<>();
        World w=new World(){
            Vec3 at=new Vec3(.5,2.1,.5);
            public Vec3 position(){return at;}
            public void move(Vec3 p){
                assertTrue(p.x()<at.x(),"must fly toward visible negative-x pose, not bounce above/right");
                moves.add(p);at=p;
            }
            public String observeCheck(Action a){return observeCheckFrom(a,at);}
            public String observeCheckFrom(Action a,Vec3 feet){
                // First above and positive-x poses are clear but occluded.
                return feet.x()< -1 ? null : "out_of_reach";
            }
            public String block(Action a){assertNull(observeCheck(a));return super.block(a);}
        };
        w.submit(new Action("occluded-air","mc.clear_area","h_one",10,box(0,1,0,0,1,0)));
        w.tick(150);
        assertEquals("area_cleared",w.results.getFirst().code());assertEquals(0,w.count);
        assertFalse(moves.isEmpty());
        assertTrue(moves.getLast().x()< -1,"stop as soon as the actual pose has LOS");
        assertTrue(moves.getLast().x()> -1.5,"do not keep flying to the planning endpoint after acquiring LOS");
        assertEquals(List.of(Map.of("pos",Map.of("x",0,"y",1,"z",0),"code","already_air")),w.results.getFirst().evidence().get("skipped"));
    }
    @Test void inaccessibleObservationExhaustsBoundedPosesWithoutProgress(){
        World w=new World(){
            Vec3 at=new Vec3(0,2,0);
            public Vec3 position(){return at;} public void move(Vec3 p){at=p;}
            public String observeCheck(Action a){return "out_of_reach";}
            public String block(Action a){fail("occluded target must not be read");return null;}
        };
        w.submit(new Action("inaccessible","mc.clear_area","h_one",60,box(0,1,0,0,1,0)));w.tick(1000);
        assertEquals("interrupted",w.results.getFirst().code());assertEquals(0,w.count);
        assertEquals(List.of(),w.results.getFirst().evidence().get("skipped"));
    }
    @Test void plannerBoundsBeforeAllocationAndOrdersTopDown(){
        var p=AreaWork.plan(action("mc.clear_area",box(1,2,1,0,1,0)));
        assertEquals(new AreaWork.Cell(0,2,0),p.getFirst());assertEquals(new AreaWork.Cell(1,1,1),p.getLast());
        assertThrows(IllegalArgumentException.class,()->AreaWork.plan(action("mc.clear_area",box(-30000000,-2048,-30000000,30000000,2047,30000000))));
        assertEquals(96,AreaWork.plan(action("mc.clear_area",box(0,0,0,95,0,0))).size());
    }
    @Test void protectedFloorNeverReadsOrDigsGroundEvenWithReversedCorners(){
        World w=new World(){@Override public String block(Action a){
            assertTrue(cell(a).y()>76,"floor must not even be read");return super.block(a);
        }};
        for(int y=75;y<=78;y++)w.world.put(new AreaWork.Cell(0,y,0),"minecraft:stone");
        var args=new LinkedHashMap<String,Object>(box(0,78,0,0,75,0));args.put("floor_y",76);
        w.submit(action("mc.clear_area",args));w.tick(12);
        assertEquals("done",w.results.getFirst().status());assertEquals(2,w.count);
        assertEquals("minecraft:stone",w.world.get(new AreaWork.Cell(0,76,0)));
        assertEquals("minecraft:stone",w.world.get(new AreaWork.Cell(0,75,0)));
        args.put("floor_y",78);assertTrue(AreaWork.plan(action("mc.clear_area",args)).isEmpty());
        args.put("y2",-2048);assertThrows(IllegalArgumentException.class,()->AreaWork.plan(action("mc.clear_area",args)));
    }
    @Test void operatorLimitCannotExpandFrozenWireEnvelope(){
        for (String op : List.of("mc.clear_area", "mc.fill_area", "mc.blueprint")) {
            World w = new World() { @Override public int maxAreaCells() { return 4096; } };
            Map<String,Object> args = new LinkedHashMap<>(box(0,1,0,4,5,4)); // 125 cells
            if (op.equals("mc.blueprint")) args = new LinkedHashMap<>(Map.of(
                "x",0,"y",1,"z",0,"shape","hut","size",Map.of("x",5,"y",5,"z",5)));
            if (!op.equals("mc.clear_area")) args.put("block", "minecraft:dirt");
            w.submit(action(op,args));
            assertEquals(1,w.results.size(),op + " must refuse before ticking or reading blocks");
            assertEquals("invalid_region",w.results.getFirst().code());
            assertNull(w.runner.activeId()); assertEquals(0,w.count);
        }
        assertThrows(IllegalArgumentException.class, () -> AreaWork.plan(
            action("mc.clear_area",box(0,0,0,96,0,0)),Integer.MAX_VALUE));
        assertEquals(96,AreaWork.plan(action("mc.clear_area",box(0,0,0,95,0,0)),4096).size());
    }
    @Test void collectSnapshotCannotExpandFrozenWireReceipt(){
        World w = new World() {
            @Override public int maxAreaCells() { return 4096; }
            @Override public Map<String,Object> query(String what) {
                return Map.of("blocks",java.util.stream.IntStream.range(0,245).mapToObj(x ->
                    Map.<String,Object>of("pos",Map.of("x",x,"y",1,"z",0),"block","minecraft:dirt")).toList());
            }
        };
        w.boundary = 0; // all foreign: no read, but each candidate produces a skip receipt
        w.submit(action("mc.collect",Map.of("block","minecraft:dirt","count",96)));
        w.tick(10);
        assertEquals(1,w.results.size());
        assertEquals(96,((List<?>)w.results.getFirst().evidence().get("skipped")).size());
        assertEquals(0,w.count);
    }
    @Test void allShapesAndHollowHaveExactCellCounts(){
        for(var shape:Map.of("floor",Map.of("x",3,"y",1,"z",3),"wall",Map.of("x",3,"y",3,"z",1),"pillar",Map.of("x",1,"y",3,"z",1),"hut",Map.of("x",3,"y",3,"z",3)).entrySet()){
            var p=AreaWork.plan(action("mc.blueprint",Map.of("x",0,"y",0,"z",0,"shape",shape.getKey(),"size",shape.getValue(),"block","minecraft:dirt")));
            assertEquals(switch(shape.getKey()){case "hut"->26;case "pillar"->3;default->9;},p.size());
        }
        assertThrows(IllegalArgumentException.class,()->AreaWork.plan(action("mc.blueprint",Map.of("x",0,"y",0,"z",0,"shape","floor","size",Map.of("x",2,"y",2,"z",2)))));
    }
    @Test void skipsForeignWithoutReadAndPreservesActualReceipts(){
        World w=new World();w.world.put(new AreaWork.Cell(1,1,0),"minecraft:dirt");
        w.submit(action("mc.clear_area",box(0,1,0,2,1,0)));w.tick(12);
        Result r=w.results.getFirst();assertEquals("area_cleared",r.code());assertEquals(1,r.evidence().get("completed"));
        assertEquals(2,((List<?>)r.evidence().get("skipped")).size());assertEquals(1,w.count);
    }
    @Test void timeoutsCancelAndResumeWithoutCountingOrReplayingUncommittedCells(){
        World w=new World();for(int x=0;x<2;x++)w.world.put(new AreaWork.Cell(x,1,0),"minecraft:dirt");
        Action a=action("mc.clear_area",box(0,1,0,1,1,0));w.submit(a);w.tick(3);assertEquals(1,w.count);
        w.runner.cancel("stopped");assertEquals(1,w.results.getFirst().evidence().get("completed"));w.tick(40);assertEquals(1,w.count);
        w.submit(new Action("resume",a.op(),a.body(),1,a.args()));w.tick(10);assertEquals(2,w.count);assertEquals("area_cleared",w.results.getLast().code());
        for(boolean slow:List.of(false,true)){
            World v=new World();v.world.put(new AreaWork.Cell(0,1,0),"minecraft:dirt");v.slow=slow;v.kill=!slow;
            v.submit(action("mc.clear_area",box(0,1,0,0,1,0)));v.tick(30);
            assertEquals(0,v.count);assertEquals(1,v.results.size());assertEquals(slow?"deadline":"killed",v.results.getFirst().code());
        }
    }
    @Test void nextDigStartsOnPreviousCommitTickWithoutReducingBreakTime(){
        World w=new World();
        w.world.put(new AreaWork.Cell(0,1,0),"minecraft:dirt");w.world.put(new AreaWork.Cell(1,1,0),"minecraft:dirt");
        w.submit(action("mc.clear_area",box(0,1,0,1,1,0)));
        w.tick(2);assertEquals(0,w.count); // Still requires the full 100ms.
        w.tick(1);assertEquals(1,w.count);
        w.tick(1);assertEquals(1,w.count); // Next block cannot commit early.
        w.tick(1);assertEquals(2,w.count);assertEquals("done",w.results.getFirst().status());
    }
    @Test void finalCellPublishesDoneWithoutAnExtraTickNearDeadline(){
        for(String op:List.of("mc.clear_area","mc.fill_area","mc.blueprint")){
            World w=new World();
            if(op.equals("mc.clear_area"))w.world.put(new AreaWork.Cell(0,1,0),"minecraft:dirt");
            Map<String,Object> args=new LinkedHashMap<>(box(0,1,0,0,1,0));
            if(op.equals("mc.blueprint"))args=new LinkedHashMap<>(Map.of("x",0,"y",1,"z",0,"shape","pillar","size",Map.of("x",1,"y",1,"z",1)));
            if(!op.equals("mc.clear_area"))args.put("block","minecraft:dirt");
            w.submit(action(op,args));
            w.now=op.equals("mc.clear_area")?850:900;w.runner.tick();
            w.now=950;w.runner.tick();
            assertEquals(1,w.count);assertEquals(1,w.results.size(),op+" must publish on the final commit tick");
            assertEquals("done",w.results.getFirst().status());assertEquals(1,w.results.getFirst().evidence().get("completed"));
            w.now=1000;w.runner.tick();assertEquals(1,w.results.size());
        }
    }
    @Test void finalSkippedCellPublishesWithoutExtraTick(){
        for(String code:List.of("not_in_claim","already_air","occupied")){
            World w=new World();String op=code.equals("occupied")?"mc.fill_area":"mc.clear_area";
            if(code.equals("not_in_claim"))w.boundary=0;
            if(code.equals("occupied"))w.world.put(new AreaWork.Cell(0,1,0),"minecraft:dirt");
            var args=new LinkedHashMap<String,Object>(box(0,1,0,0,1,0));
            if(op.equals("mc.fill_area"))args.put("block","minecraft:dirt");
            w.submit(action(op,args));w.now=950;w.runner.tick();
            assertEquals(1,w.results.size(),code);assertEquals("done",w.results.getFirst().status());
            assertEquals(0,w.count);assertEquals(1,((List<?>)w.results.getFirst().evidence().get("skipped")).size());
        }
    }
    @Test void finalSkipObservationCrossingDeadlineIsNotSuccess(){
        World w=new World(){@Override public String block(Action a){now=1000;return "minecraft:air";}};
        w.submit(action("mc.clear_area",box(0,1,0,0,1,0)));w.now=950;w.runner.tick();
        assertEquals(0,w.count);assertEquals(1,w.results.size());assertEquals("timed_out",w.results.getFirst().status());
        assertEquals("deadline",w.results.getFirst().code());assertEquals(List.of(),w.results.getFirst().evidence().get("skipped"));
    }
    @Test void claimLossDuringBreakAndBusyQueryShareRunnerFences(){
        World w=new World();w.world.put(new AreaWork.Cell(0,1,0),"minecraft:dirt");
        w.submit(action("mc.clear_area",box(0,1,0,0,1,0)));w.tick(1);
        w.submit(new Action("busy","mc.goto","h_one",1,Map.of("x",1,"y",1,"z",1)));
        assertEquals("busy",w.results.getFirst().code());w.boundary=0;w.tick(10);
        assertEquals(0,w.count);assertEquals("area_cleared",w.results.getLast().code());
        assertEquals("not_in_claim",((Map<?,?>)((List<?>)w.results.getLast().evidence().get("skipped")).getFirst()).get("code"));
    }
}
