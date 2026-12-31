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
        public String observeCheckFrom(Action a,Vec3 feet){return null;}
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
    @Test void replacementRequiresCreativeAndContinuesPastProtectedCells() {
        for (String mode : List.of("replace_natural", "overwrite")) {
            World survival = new World();
            var args = new LinkedHashMap<String,Object>(box(0,1,0,1,1,0));
            args.put("mode",mode); args.put("block","minecraft:dirt");
            survival.submit(action("mc.fill_area",args));
            assertEquals("rejected",survival.results.getFirst().status());
            assertEquals("unsupported",survival.results.getFirst().code());
            World creative = new World() {
                public boolean creativeAreaPlace() { return true; }
                public String check(Action a,String old) {
                    assertEquals(mode,a.args().get("mode"));
                    return cell(a).x()==0 ? "protected" : super.check(a,old);
                }
            };
            creative.world.put(new AreaWork.Cell(0,1,0),"minecraft:oak_log");
            creative.world.put(new AreaWork.Cell(1,1,0),"minecraft:stone");
            creative.submit(action("mc.fill_area",args)); creative.tick(30);
            assertEquals("done",creative.results.getFirst().status());
            assertEquals(1,creative.count);
            assertEquals("minecraft:oak_log",creative.world.get(new AreaWork.Cell(0,1,0)));
            assertEquals("minecraft:dirt",creative.world.get(new AreaWork.Cell(1,1,0)));
        }
    }
    @Test void unsupportedLowerCellRetriesAfterUpperBridgeAndPreservesReceipts() {
        World w=new World() {
            public String check(Action a,String old) {
                String gate=super.check(a,old);if(gate!=null)return gate;
                var c=cell(a);
                return c.y()==1 && !world.containsKey(new AreaWork.Cell(c.x(),2,c.z()))?"no_support":null;
            }
        };
        var args=new LinkedHashMap<String,Object>(box(0,1,0,1,2,0));args.put("block","minecraft:dirt");
        w.submit(new Action("bridge","mc.fill_area","h_one",60,args));w.tick(30);
        assertEquals("done",w.results.getFirst().status());assertEquals(4,w.count);
        assertEquals(2,w.commits.getFirst().y());assertEquals(1,w.commits.getLast().y());
        assertEquals(4,new HashSet<>(w.commits).size());
    }
    @Test void threePassesCanBridgeTwoDeferredLayersButNeverRetryPermanentRefusals() {
        for(String refusal:List.of("no_support","protected")) {
            World w=new World() {
                public String check(Action a,String old) {
                    String gate=super.check(a,old);if(gate!=null)return gate;
                    var c=cell(a);
                    return c.y()<3 && !world.containsKey(new AreaWork.Cell(c.x(),c.y()+1,c.z()))?refusal:null;
                }
            };
            var args=new LinkedHashMap<String,Object>(box(0,1,0,0,3,0));args.put("block","minecraft:dirt");
            w.submit(new Action("passes","mc.fill_area","h_one",60,args));w.tick(30);
            assertEquals(refusal.equals("no_support")?"done":"failed",w.results.getFirst().status());
            assertEquals(refusal.equals("no_support")?3:0,w.count);
        }
    }
    @Test void singlePlaceStepsClearBeforeCreatingBlockWorkAndHonorsStop() {
        for(boolean stop:List.of(false,true)) {
            World w=new World() {
                Vec3 at=new Vec3(.5,1,.5);
                public Vec3 position(){return at;}
                public void move(Vec3 p){at=p;}
                public boolean selfOverlap(Action a){return Math.abs(at.x()-.5)<1 && Math.abs(at.z()-.5)<1;}
                public String check(Action a,String old){return selfOverlap(a)?"occupied":super.check(a,old);}
            };
            w.submit(new Action("self","mc.place","h_one",10,Map.of("x",0,"y",1,"z",0,"block","minecraft:dirt")));
            w.tick(1);if(stop)w.runner.cancel("stopped");w.tick(30);
            assertEquals(stop?0:1,w.count);assertEquals(stop?"cancelled":"done",w.results.getFirst().status());
        }
    }
    @Test void reflexPauseDuringSelfClearUsesLogicalBlockClock() {
        World w=new World() {
            Vec3 at=new Vec3(.5,1,.5);
            public Vec3 position(){return at;}
            public void move(Vec3 p){at=p;}
            public boolean selfOverlap(Action a){return Math.abs(at.x()-.5)<1 && Math.abs(at.z()-.5)<1;}
            public String check(Action a,String old){return selfOverlap(a)?"occupied":super.check(a,old);}
            public String reflex(){return now>=100 && now<5100?"hazard":null;}
        };
        w.submit(new Action("paused-self","mc.place","h_one",2,Map.of("x",0,"y",1,"z",0,"block","minecraft:dirt")));
        w.tick(140);
        assertEquals(1,w.count);assertEquals("done",w.results.getFirst().status());
    }
    static int travel(List<AreaWork.Cell> cells) {
        int d=0; for(int i=1;i<cells.size();i++) {
            var a=cells.get(i-1);var b=cells.get(i);
            d+=Math.abs(a.x()-b.x())+Math.abs(a.y()-b.y())+Math.abs(a.z()-b.z());
        } return d;
    }
    @Test void snakesPreserveCellSetsLayersAndEliminateRowAndLayerFlybacks() {
        for(String op:List.of("mc.fill_area","mc.clear_area")) for(int width:List.of(3,4)) {
            var args=new LinkedHashMap<String,Object>(box(0,1,0,width-1,3,5));args.put("block","minecraft:dirt");
            var snake=AreaWork.plan(action(op,args));
            var raster=new ArrayList<>(snake);raster.sort(Comparator.comparingInt(AreaWork.Cell::y)
                .thenComparingInt(AreaWork.Cell::x).thenComparingInt(AreaWork.Cell::z));
            assertEquals(new HashSet<>(raster),new HashSet<>(snake));assertEquals(raster.size(),snake.size());
            assertEquals(snake.size()-1,travel(snake));assertTrue(travel(snake)<travel(raster));
            for(int i=1;i<snake.size();i++) assertTrue(op.equals("mc.clear_area")?
                snake.get(i).y()<=snake.get(i-1).y():snake.get(i).y()>=snake.get(i-1).y());
            var near=AreaWork.snake(snake,op.equals("mc.clear_area"),new Vec3(20,0,20));
            assertEquals(width-1,near.getFirst().x());assertEquals(5,near.getFirst().z());
        }
    }
    @Test void unreachableMiddleFacingWallApproachesSnakeCornerRatherThanInterior() {
        for(String op:List.of("mc.fill_area","mc.clear_area")) {
            List<Vec3> moves=new ArrayList<>();
            World w=new World() {
                Vec3 at=new Vec3(2.5,2,-8);
                public Vec3 position(){return at;}
                public void move(Vec3 p){moves.add(p);at=p;}
                public String observeCheck(Action a){return "out_of_reach";}
                public String observeCheckFrom(Action a,Vec3 feet){return feet.x()<1?null:"out_of_reach";}
            };
            w.boundary=5;
            var args=new LinkedHashMap<String,Object>(box(0,1,0,4,1,0));args.put("block","minecraft:dirt");
            w.submit(new Action("corner",op,"h_one",60,args));w.tick(2);
            assertFalse(moves.isEmpty());
            assertTrue(moves.getFirst().x()<2.5,"approach nearest snake corner, not wall interior");
            assertEquals(0,w.count);
        }
    }
    @Test void nearestUnsupportedCornerDefersToSupportedLayerFrontier() {
        for(String op:List.of("mc.fill_area","mc.blueprint")) {
            World w=new World() {
                public Vec3 position(){return new Vec3(3.5,2.5,.5);}
                public String check(Action a,String old) {
                    String gate=super.check(a,old);if(gate!=null)return gate;
                    assertEquals("minecraft:dirt",a.args().get("block"));
                    var c=cell(a);
                    for(int[] d:new int[][]{{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1}})
                        if(world.containsKey(new AreaWork.Cell(c.x()+d[0],c.y()+d[1],c.z()+d[2])))return null;
                    return "no_support";
                }
            };
            w.world.put(new AreaWork.Cell(0,0,0),"minecraft:stone");
            var args=new LinkedHashMap<String,Object>(box(0,1,0,1,1,0));args.put("block","minecraft:dirt");
            if(op.equals("mc.blueprint")) {
                args=new LinkedHashMap<>(Map.of("x",0,"y",1,"z",0,"shape","floor","size",Map.of("x",2,"y",1,"z",1),"block","minecraft:dirt"));
            }
            w.submit(new Action("frontier",op,"h_one",60,args));w.tick(10);
            assertEquals("done",w.results.getFirst().status());
            assertEquals(List.of(new AreaWork.Cell(0,1,0),new AreaWork.Cell(1,1,0)),w.commits);
        }
    }
    @Test void unsupportedNearCornerApproachesUnknownFrontierWithoutBlindSupportReads() {
        for(String op:List.of("mc.fill_area","mc.blueprint")) for(boolean supported:List.of(true,false)) {
            List<Vec3> moves=new ArrayList<>();
            World w=new World() {
                Vec3 at=new Vec3(4.5,2.1,.5);
                public Vec3 position(){return at;}
                public void move(Vec3 p){moves.add(p);at=p;}
                public String observeCheck(Action a){return at.distance(new Vec3(cell(a).x()+.5,1.5,.5))>4?"out_of_reach":null;}
                public String block(Action a){assertNull(observeCheck(a),"no unseen block reads");return super.block(a);}
                public String check(Action a,String old){
                    String visible=observeCheck(a);assertNull(visible,"no unseen support reads");
                    String gate=super.check(a,old);if(gate!=null)return gate;
                    var c=cell(a);
                    for(int[] d:new int[][]{{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1}})
                        if(world.containsKey(new AreaWork.Cell(c.x()+d[0],c.y()+d[1],c.z()+d[2])))return null;
                    return "no_support";
                }
            };
            if(supported)w.world.put(new AreaWork.Cell(0,0,0),"minecraft:stone");
            var args=new LinkedHashMap<String,Object>(box(0,1,0,1,1,0));args.put("block","minecraft:dirt");
            if(op.equals("mc.blueprint"))args=new LinkedHashMap<>(Map.of("x",0,"y",1,"z",0,"shape","floor","size",Map.of("x",2,"y",1,"z",1),"block","minecraft:dirt"));
            w.submit(new Action("frontier-reach",op,"h_one",60,args));w.tick(400);
            assertFalse(moves.isEmpty());assertEquals(1,w.results.size());
            assertEquals(supported?"done":"failed",w.results.getFirst().status());
            assertEquals(supported?List.of(new AreaWork.Cell(0,1,0),new AreaWork.Cell(1,1,0)):List.of(),w.commits);
            if(!supported)assertEquals("no_support",w.results.getFirst().note());
        }
    }
    @Test void drainsReachableCellsBeforeMovingWithoutCrossingLayer() {
        for(String op:List.of("mc.clear_area","mc.fill_area")) {
            World w=new World() {
                Vec3 at=new Vec3(.5,2,.5); boolean moved;
                public Vec3 position(){return at;}
                public void move(Vec3 p) {
                    // z=1 is occluded at the initial pose, but z=2 is visible.
                    assertTrue(commits.contains(new AreaWork.Cell(0,1,2)),"drain visible cell before hop");
                    moved=true;at=p;
                }
                public String observeCheck(Action a) {return !moved && cell(a).z()==1?"out_of_reach":null;}
            };
            if(op.equals("mc.clear_area")) for(int z=0;z<3;z++)w.world.put(new AreaWork.Cell(0,1,z),"minecraft:dirt");
            var args=new LinkedHashMap<String,Object>(box(0,1,0,0,1,2));args.put("block","minecraft:dirt");
            w.submit(new Action("cluster",op,"h_one",20,args));w.tick(150);
            assertEquals("done",w.results.getFirst().status());
            assertEquals(List.of(new AreaWork.Cell(0,1,0),new AreaWork.Cell(0,1,2),new AreaWork.Cell(0,1,1)),w.commits);
        }
    }
    @Test void arrivalDrainsNewlyObservableCellsBeforeAnotherApproach() {
        for(String op:List.of("mc.fill_area","mc.clear_area")) {
            World w=new World() {
                Vec3 at=new Vec3(-1,2.1,.5); boolean arrived, probedAfterArrival;
                public Vec3 position(){return at;}
                public void move(Vec3 p){
                    if(probedAfterArrival) assertTrue(commits.contains(new AreaWork.Cell(0,1,1)),
                        "newly visible neighbor must be drained before a second hop");
                    at=p;arrived=true;
                }
                public String observeCheck(Action a){
                    if(arrived)probedAfterArrival=true;
                    return arrived && cell(a).z()==1 ? null : "out_of_reach";
                }
            };
            if(op.equals("mc.clear_area"))w.world.put(new AreaWork.Cell(0,1,1),"minecraft:dirt");
            var args=new LinkedHashMap<String,Object>(box(0,1,0,0,1,1));args.put("block","minecraft:dirt");
            w.submit(new Action("arrival",op,"h_one",60,args));w.tick(400);
            assertEquals(List.of(new AreaWork.Cell(0,1,1)),w.commits);
            assertEquals("interrupted",w.results.getFirst().code());
        }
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
    @Test void clearStripStartsNearestBodyAndRetainsTopDownSnake(){
        World w=new World();w.boundary=4;
        for(int y=1;y<=2;y++)for(int z=0;z<4;z++)w.world.put(new AreaWork.Cell(0,y,z),"minecraft:dirt");
        w.submit(new Action("reverse","mc.clear_area","h_one",10,box(0,1,3,0,2,0)));w.tick(40);
        assertEquals(List.of(new AreaWork.Cell(0,2,0),new AreaWork.Cell(0,2,1),new AreaWork.Cell(0,2,2),new AreaWork.Cell(0,2,3),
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
        assertEquals(new AreaWork.Cell(0,2,0),p.getFirst());assertEquals(new AreaWork.Cell(0,1,0),p.getLast());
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
    @Test void configuredLimitAdmitsLargerPlansAndStillBoundsAllocation(){
        for (String op : List.of("mc.clear_area", "mc.fill_area", "mc.blueprint")) {
            Map<String,Object> args = new LinkedHashMap<>(box(0,1,0,124,1,0));
            if (op.equals("mc.blueprint")) args = new LinkedHashMap<>(Map.of(
                "x",0,"y",1,"z",0,"shape","floor","size",Map.of("x",125,"y",1,"z",1)));
            if (!op.equals("mc.clear_area")) args.put("block", "minecraft:dirt");
            Action a=action(op,args);
            assertThrows(IllegalArgumentException.class,()->AreaWork.plan(a));
            assertThrows(IllegalArgumentException.class,()->AreaWork.plan(a,124));
            assertEquals(125,AreaWork.plan(a,125).size());
        }
        assertEquals(1,AreaWork.cellLimit(0));
        assertEquals(2000,AreaWork.cellLimit(Integer.MAX_VALUE));
        assertEquals(2000,AreaWork.plan(action("mc.clear_area",box(0,0,0,1999,0,0)),2000).size());
        assertThrows(IllegalArgumentException.class,()->AreaWork.plan(
            action("mc.clear_area",box(0,0,0,2000,0,0)),Integer.MAX_VALUE));
    }
    @Test void configuredBodyExecutesAndReportsMoreThan96Cells(){
        World w=new World(){public int maxAreaCells(){return 125;}};
        w.boundary=200;
        var args=new LinkedHashMap<String,Object>(box(0,1,0,124,1,0));args.put("block","minecraft:dirt");
        w.submit(new Action("large","mc.fill_area","h_one",60,args));w.tick(400);
        assertEquals("area_filled",w.results.getFirst().code());assertEquals(125,w.count);
        assertEquals(125,w.results.getFirst().evidence().get("completed"));
        assertEquals(125,((List<?>)w.results.getFirst().evidence().get("changed")).size());
    }
    @Test void collectSnapshotHonorsConfiguredLimit(){
        for(int cap:List.of(32,125,2000)) {
            World w = new World() {
                @Override public int maxAreaCells() { return cap; }
                @Override public Map<String,Object> query(String what) {
                    return Map.of("blocks",java.util.stream.IntStream.range(0,2100).mapToObj(x ->
                        Map.<String,Object>of("pos",Map.of("x",x,"y",1,"z",0),"block","minecraft:dirt")).toList());
                }
            };
            w.boundary = 0; // foreign candidates produce skips, never reads
            w.submit(new Action("collect","mc.collect","h_one",60,Map.of("block","minecraft:dirt","count",96)));
            w.tick(40);
            assertEquals(1,w.results.size());
            assertEquals(cap,((List<?>)w.results.getFirst().evidence().get("skipped")).size());
            assertEquals(0,w.count);
        }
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
    @Test void replaceModeOccupiedNoteDoesNotClaimADifferentBlock(){
        for(String mode:List.of("replace_natural","overwrite")) {
            World w=new World(){
                public boolean creativeAreaPlace(){return true;}
                public String check(Action a,String old){return "occupied";}
            };
            var args=new LinkedHashMap<String,Object>(box(1,1,0,1,1,0));args.put("block","minecraft:dirt");args.put("mode",mode);
            w.submit(action("mc.fill_area",args));w.tick(10);
            assertEquals("done",w.results.getFirst().status());
            assertEquals("No blocks changed; skipped cells by code: {occupied=1}."
                +" occupied = the cell could not be filled because a block or an entity is there.",w.results.getFirst().note());
        }
    }
    @Test void unchangedBlueprintSaysSoButUnchangedClearKeepsEmptyNote(){
        World w=new World();
        w.world.put(new AreaWork.Cell(0,1,0),"minecraft:stone");
        w.submit(action("mc.blueprint",Map.of("x",0,"y",1,"z",0,"shape","pillar","size",Map.of("x",1,"y",1,"z",1),"block","minecraft:dirt")));w.tick(10);
        assertEquals("No blocks changed; skipped cells by code: {occupied=1}."
            +" occupied = a different block is already there and was kept.",w.results.getFirst().note());
        World clear=new World();
        clear.submit(action("mc.clear_area",box(0,1,0,0,1,0)));clear.tick(10);
        assertEquals(0,clear.count);assertEquals("done",clear.results.getFirst().status());
        assertEquals("",clear.results.getFirst().note());
    }
    // behavior: feedback.unchanged-placement-note
    @Test void fillOverMatchingBlockIsIdempotentAlreadyPlacedButDifferentBlockStaysOccupied(){
        World w=new World();
        w.world.put(new AreaWork.Cell(0,1,0),"minecraft:dirt");
        w.world.put(new AreaWork.Cell(1,1,0),"minecraft:stone");
        var args=new LinkedHashMap<String,Object>(box(0,1,0,1,1,0));args.put("block","minecraft:dirt");
        w.submit(action("mc.fill_area",args));w.tick(10);
        assertEquals(0,w.count);assertEquals(1,w.results.size());
        var skipped=(List<?>)w.results.getFirst().evidence().get("skipped");
        assertEquals(2,skipped.size());
        var codes=new HashMap<Object,Object>();
        for(Object o:skipped){var m=(Map<?,?>)o;codes.put(m.get("pos"),m.get("code"));}
        assertEquals("already_placed",codes.get(Map.of("x",0,"y",1,"z",0)));
        assertEquals("occupied",codes.get(Map.of("x",1,"y",1,"z",0)));
        assertEquals(0,w.results.getFirst().evidence().get("completed"));
        assertEquals("No blocks changed; skipped cells by code: {already_placed=1, occupied=1}."
            +" occupied = a different block is already there and was kept.",w.results.getFirst().note());
    }
    @Test void fillThatChangesSomethingKeepsEmptyNote(){
        World w=new World();
        w.world.put(new AreaWork.Cell(1,1,0),"minecraft:stone");
        var args=new LinkedHashMap<String,Object>(box(0,1,0,1,1,0));args.put("block","minecraft:dirt");
        w.submit(action("mc.fill_area",args));w.tick(10);
        assertEquals(1,w.count);assertEquals("",w.results.getFirst().note());
    }
    @Test void enclosedInteriorUnreachableCellDoesNotAbortLowerReachableClearCells() {
        AreaWork.Cell sealedCenter = new AreaWork.Cell(1, 2, 1);
        List<AreaWork.Cell> exteriorFins = List.of(new AreaWork.Cell(0, 1, 1), new AreaWork.Cell(2, 1, 1));
        World w = new World() {
            {
                boundary = 5;
                for (int x = 0; x <= 2; x++) {
                    for (int z = 0; z <= 2; z++) {
                        world.put(new AreaWork.Cell(x, 2, z), "minecraft:iron_block");
                    }
                }
                for (AreaWork.Cell fin : exteriorFins) {
                    world.put(fin, "minecraft:red_concrete");
                }
            }
            @Override public boolean creativeClear() { return true; }
            @Override public Vec3 position() { return new Vec3(1.5, 4.1, 1.5); }
            @Override public String observeCheckFrom(Action a, Vec3 feet) {
                return cell(a).equals(sealedCenter) ? "out_of_reach" : null;
            }
            @Override public String observeCheck(Action a) { return observeCheckFrom(a, position()); }
            @Override public String block(Action a) {
                assertNotEquals(sealedCenter, cell(a), "enclosed interior cell must never be read");
                return super.block(a);
            }
            @Override public String check(Action a, String old) {
                String gate = observeCheck(a);
                return gate != null ? gate : super.check(a, old);
            }
        };
        var args = new LinkedHashMap<String, Object>(box(0, 1, 0, 2, 2, 2));
        args.put("blocks", List.of("minecraft:red_concrete"));
        w.submit(new Action("recolor-clear", "mc.clear_area", "h_one", 60, args));
        w.tick(120);
        assertEquals(1, w.results.size());
        Result r = w.results.getFirst();
        assertEquals("failed", r.status());
        assertEquals("interrupted", r.code());
        assertEquals("out_of_reach", r.note());
        assertEquals(2, r.evidence().get("completed"));
        assertTrue(w.commits.containsAll(exteriorFins), "lower exterior fins must be cleared despite y=2 interior center");
        for (AreaWork.Cell fin : exteriorFins) {
            assertEquals("minecraft:air", w.world.get(fin));
        }
        assertEquals("minecraft:iron_block", w.world.get(new AreaWork.Cell(0, 2, 0)));
    }
    @Test void enclosedInteriorUnreachableCellDoesNotAbortReachableFillCells() {
        AreaWork.Cell sealedCenter = new AreaWork.Cell(1, 1, 1);
        List<AreaWork.Cell> exteriorWings = List.of(new AreaWork.Cell(0, 1, 1), new AreaWork.Cell(2, 1, 1));
        World w = new World() {
            {
                boundary = 5;
                world.put(sealedCenter, "minecraft:iron_block");
            }
            @Override public boolean creativeAreaPlace() { return true; }
            @Override public Vec3 position() { return new Vec3(1.5, 4.1, 1.5); }
            @Override public String observeCheckFrom(Action a, Vec3 feet) {
                return cell(a).equals(sealedCenter) ? "out_of_reach" : null;
            }
            @Override public String observeCheck(Action a) { return observeCheckFrom(a, position()); }
            @Override public String block(Action a) {
                assertNotEquals(sealedCenter, cell(a), "enclosed interior cell must never be read");
                return super.block(a);
            }
            @Override public String check(Action a, String old) {
                String gate = observeCheck(a);
                return gate != null ? gate : super.check(a, old);
            }
        };
        var args = new LinkedHashMap<String, Object>(box(0, 1, 1, 2, 1, 1));
        args.put("block", "minecraft:iron_block");
        args.put("mode", "overwrite");
        w.submit(new Action("wing-fill", "mc.fill_area", "h_one", 60, args));
        w.tick(120);
        assertEquals(1, w.results.size());
        Result r = w.results.getFirst();
        assertEquals("failed", r.status());
        assertEquals("interrupted", r.code());
        assertEquals("out_of_reach", r.note());
        assertEquals(2, r.evidence().get("completed"));
        assertTrue(w.commits.containsAll(exteriorWings), "reachable exterior wing cells must be filled despite sealed center");
        for (AreaWork.Cell wing : exteriorWings) {
            assertEquals("minecraft:iron_block", w.world.get(wing));
        }
    }
    @Test void partialProgressFillWithUnreachableTailStopsWellBeforeDeadline() {
        World w = new World() {
            Vec3 at = new Vec3(0.5, 4.1, 1.5);
            { boundary = 10; }
            @Override public boolean creativeAreaPlace() { return true; }
            @Override public Vec3 position() { return at; }
            @Override public void move(Vec3 p) { at = p; }
            @Override public boolean blocked(Vec3 p) { return !p.equals(at); }
            @Override public String observeCheckFrom(Action a, Vec3 feet) {
                return cell(a).x() >= 2 ? "out_of_reach" : null;
            }
            @Override public String observeCheck(Action a) { return observeCheckFrom(a, at); }
            @Override public String check(Action a, String old) {
                String gate = observeCheck(a);
                return gate != null ? gate : super.check(a, old);
            }
        };
        var args = new LinkedHashMap<String, Object>(box(0, 1, 1, 6, 1, 1));
        args.put("block", "minecraft:iron_block");
        args.put("mode", "overwrite");
        w.submit(new Action("partial-tail", "mc.fill_area", "h_one", 60, args));
        // 450 ticks * 50ms = 22.5s << 60s deadline (previously spun across all 37 offsets/cell to deadline).
        w.tick(450);
        assertEquals(1, w.results.size());
        Result r = w.results.getFirst();
        assertEquals("failed", r.status());
        assertEquals("interrupted", r.code());
        assertEquals("out_of_reach", r.note());
        assertEquals(2, r.evidence().get("completed"));
    }
    @Test void midFlightApproachExpirationDefersToOutOfReachNotTaskInactive() {
        World slowW = new World() {
            Vec3 at = new Vec3(350.5, 6.0, 0.5);
            { boundary = 10; }
            @Override public Vec3 position() { return at; }
            @Override public void move(Vec3 p) { at = p; }
            @Override public String observeCheck(Action a) { return "out_of_reach"; }
            @Override public String observeCheckFrom(Action a, Vec3 feet) {
                return feet.distance(new Vec3(0.5, 2.1, 0.5)) < 0.001 ? null : "out_of_reach";
            }
        };
        slowW.submit(new Action("mid-expire", "mc.clear_area", "h_one", 60, box(0, 1, 0, 0, 1, 0)));
        // Open-air frontier flight of 344 blocks at 0.8/tick exceeds MAX_MILLIS (20s) mid-flight;
        // tick(410) = 20.5s must abort the flight cleanly as out_of_reach, not "task inactive".
        slowW.tick(410);
        assertEquals(1, slowW.results.size());
        Result r = slowW.results.getFirst();
        assertEquals("failed", r.status());
        assertEquals("interrupted", r.code());
        assertEquals("out_of_reach", r.note());
        assertTrue(slowW.position().x() > 20.0, "must have stopped mid-flight at MAX_MILLIS before arriving");
    }
    @Test void clearAreaReachPassTwoClearsCellUnblockedByNeighborDigAfterPassOneDefers() {
        AreaWork.Cell unblockedLater = new AreaWork.Cell(1, 1, 0);
        AreaWork.Cell triggerDig = new AreaWork.Cell(2, 1, 0);
        AreaWork.Cell alwaysBuried = new AreaWork.Cell(0, 1, 0);
        World w = new World() {
            Vec3 at = new Vec3(3.5, 2.1, 0.5);
            {
                boundary = 10;
                world.put(alwaysBuried, "minecraft:stone");
                world.put(unblockedLater, "minecraft:stone");
                world.put(triggerDig, "minecraft:stone");
            }
            @Override public Vec3 position() { return at; }
            @Override public void move(Vec3 p) { at = p; }
            @Override public boolean blocked(Vec3 p) { return !p.equals(at); }
            @Override public String observeCheckFrom(Action a, Vec3 feet) {
                AreaWork.Cell c = cell(a);
                if (c.equals(alwaysBuried)) return "out_of_reach";
                if (c.equals(unblockedLater) && "minecraft:stone".equals(world.get(triggerDig))) return "out_of_reach";
                return null;
            }
            @Override public String observeCheck(Action a) { return observeCheckFrom(a, at); }
            @Override public String check(Action a, String old) {
                String gate = observeCheck(a);
                return gate != null ? gate : super.check(a, old);
            }
        };
        w.submit(new Action("clear-p2", "mc.clear_area", "h_one", 60, box(0, 1, 0, 2, 1, 0)));
        w.tick(600);
        assertEquals(1, w.results.size());
        assertEquals("minecraft:air", w.world.get(triggerDig));
        assertEquals("minecraft:air", w.world.get(unblockedLater), "reachPass=2 must still run and clear newly exposed cell");
        assertEquals("minecraft:stone", w.world.get(alwaysBuried));
        assertEquals(2, w.results.getFirst().evidence().get("completed"));
        assertEquals("out_of_reach", w.results.getFirst().note());
    }
    @Test void selfOccupiedFillWithBlockedApproachSkipsInsteadOfAborting() {
        AreaWork.Cell blocked = new AreaWork.Cell(0, 1, 0);
        AreaWork.Cell clear = new AreaWork.Cell(1, 1, 0);
        for (String mode : List.of("replace_air", "overwrite")) {
            World w = new World() {
                @Override public boolean creativeAreaPlace() { return true; }
                @Override public boolean blocked(Vec3 p) { return !p.equals(position()); }
                @Override public boolean selfOverlap(Action a) { return cell(a).equals(blocked); }
                @Override public String check(Action a, String old) {
                    return cell(a).equals(blocked) ? "occupied" : super.check(a, old);
                }
            };
            var args = new LinkedHashMap<String, Object>(box(0, 1, 0, 1, 1, 0));
            args.put("block", "minecraft:stone_bricks");
            args.put("mode", mode);
            w.submit(action("mc.fill_area", args));
            w.tick(30);
            assertEquals(1, w.results.size());
            Result r = w.results.getFirst();
            assertEquals("done", r.status());
            assertEquals(1, r.evidence().get("completed"));
            assertEquals("minecraft:stone_bricks", w.world.get(clear));
            assertEquals(List.of(Map.of("pos", blocked.wire(), "code", "occupied")), r.evidence().get("skipped"));
        }
    }
}
