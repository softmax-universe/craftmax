package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

/** Real FlightStepper regressions; no platform server or navigation mocks. */
class AreaApproachTest {
    private static final AreaWork.Cell TARGET = new AreaWork.Cell(0,1,0);
    private static final Vec3 ABOVE = new Vec3(.5,2.1,.5);
    private static final Vec3 HIGHER = new Vec3(.5,3.1,.5);

    static class FlightWorld extends AreaWorkTest.World {
        Vec3 at = new Vec3(-10,1.1,.5);
        final List<Vec3> moves = new ArrayList<>();
        final Set<Vec3> endpoints = new HashSet<>(Set.of(ABOVE,HIGHER));
        final Map<Vec3,Integer> endpointChecks = new HashMap<>();
        boolean sealed = true;
        int reads;

        FlightWorld() { world.put(TARGET,"minecraft:dirt"); }
        @Override public Vec3 position() { return at; }
        @Override public void move(Vec3 p) { moves.add(p); at=p; }
        @Override public boolean blocked(Vec3 p) {
            // The endpoints are clear, but the starting pose is sealed off.
            // This forces the real flight stepper's bounded NO_PATH branch.
            if(endpoints.contains(p)) {
                endpointChecks.merge(p,1,Integer::sum);
                return false;
            }
            return sealed;
        }
        @Override public String observeCheckFrom(Action a,Vec3 feet) {
            return endpoints.contains(feet) ? null : "out_of_reach";
        }
        @Override public String observeCheck(Action a) {
            return at.distance(HIGHER)<.01 ? null : "out_of_reach";
        }
        @Override public String block(Action a) {
            assertNull(observeCheck(a),"planning must not authorize an actual block read");
            reads++;
            return super.block(a);
        }
        @Override public String check(Action a,String old) {
            String gate=observeCheck(a);
            return gate!=null ? gate : super.check(a,old);
        }
        void submitClear() {
            submit(new Action("approach","mc.clear_area","h_one",60,
                AreaWorkTest.box(0,1,0,0,1,0)));
        }
    }

    @Test void walkerApproachesUsingHostNavigationAndStopsOnCancel() {
        class Walker extends FlightWorld {
            int navigations, stops;
            java.util.function.BooleanSupplier captured;
            public boolean walks(){return true;}
            public void navigate(Vec3 target,double radius,long now,java.util.function.BooleanSupplier active){
                captured=active; navigations++;
                if(active.getAsBoolean()) at=HIGHER;
            }
            public void stopNavigation(){stops++;}
            public void move(Vec3 p){fail("walker must not use flight movement");}
        }
        Walker w=new Walker();w.submitClear();w.tick(10);
        assertEquals("area_cleared",w.results.getFirst().code());
        assertTrue(w.navigations>0);assertTrue(w.stops>0);assertFalse(w.captured.getAsBoolean());
        Walker cancelled=new Walker();cancelled.submitClear();cancelled.tick(1);
        cancelled.runner.cancel("stopped");cancelled.tick(10);
        assertEquals(0,cancelled.navigations);assertEquals(0,cancelled.reads);
    }
    @Test void walkingFlatGroundApproachRejectsUnsupportedFlightEndpoints() {
        for(String op:List.of("mc.fill_area","mc.clear_area")) {
            class Walker extends AreaWorkTest.World {
                Vec3 at=new Vec3(0,0,.5);
                int moves;
                public boolean walks(){return true;}
                public Vec3 position(){return at;}
                public boolean areaApproachAllowed(Vec3 p){return p.y()>=0 && p.y()<.2;}
                public String observeCheckFrom(Action a,Vec3 feet){
                    return feet.distance(new Vec3(8.5,.5,.5))<=4?null:"out_of_reach";
                }
                public String observeCheck(Action a){return observeCheckFrom(a,at);}
                public void navigate(Vec3 goal,double radius,long now,java.util.function.BooleanSupplier active){
                    var route=GroundRoute.find(new GroundRoute.Cell((int)Math.floor(at.x()),0,(int)Math.floor(at.z())),
                        goal,radius,4096,c->c.y()==0,(a,b)->a.y()==0 && b.y()==0);
                    if(!route.isEmpty() && active.getAsBoolean()){at=route.getFirst().center();moves++;}
                }
                public void move(Vec3 p){fail("no flight movement");}
            }
            Walker w=new Walker();w.boundary=10;
            if(op.equals("mc.clear_area"))w.world.put(new AreaWork.Cell(8,0,0),"minecraft:dirt");
            var args=new LinkedHashMap<String,Object>(AreaWorkTest.box(8,0,0,8,0,0));args.put("block","minecraft:dirt");
            w.submit(new Action("ground",op,"h_one",10,args));w.tick(100);
            assertTrue(w.moves>0);assertEquals(1,w.count);
            assertEquals("done",w.results.getFirst().status());
        }
    }
    @Test void noPathRetriesADifferentEndpointAndCanComplete() {
        FlightWorld w=new FlightWorld();
        w.submitClear();
        // Tick one plans; tick two exhausts the first search and selects the alternate.
        // Unseal before tick three, which now promptly exhausts that alternate too.
        w.tick(2);
        assertTrue(w.results.isEmpty(),"NO_PATH for one endpoint must not end the cell");
        assertTrue(w.moves.isEmpty());assertEquals(0,w.reads);
        assertEquals(Map.of(ABOVE,1,HIGHER,2),w.endpointChecks,
            "the failed endpoint must be excluded when choosing the alternate");

        w.sealed=false;
        w.tick(100);
        assertEquals(1,w.results.size());
        assertEquals("area_cleared",w.results.getFirst().code());
        assertEquals(List.of(TARGET),w.commits);
        assertEquals(1,w.results.getFirst().evidence().get("completed"));
        assertEquals(List.of(),w.results.getFirst().evidence().get("skipped"));
        assertTrue(w.position().distance(HIGHER)<.01,
            "the second flight must reach the alternate, not retry the failed endpoint");
    }

    @Test void allNineteenUnreachableEndpointsExhaustWithoutDeadlineOrBlockReads() {
        FlightWorld w=new FlightWorld();
        int[][] offsets={
            {0,1,0},{2,0,0},{-2,0,0},{0,0,2},{0,0,-2},
            {0,2,0},{1,1,0},{-1,1,0},{0,1,1},{0,1,-1},
            {2,1,0},{-2,1,0},{0,1,2},{0,1,-2},
            {1,2,0},{-1,2,0},{0,2,1},{0,2,-1},{0,-2,0}
        };
        w.endpoints.clear();
        for(int[] o:offsets)w.endpoints.add(new Vec3(.5+o[0],1.1+o[1],.5+o[2]));
        w.submitClear();w.tick(800);
        assertEquals(1,w.results.size(),"all candidates must exhaust within the finite flight budget");
        Result r=w.results.getFirst();
        assertEquals("failed",r.status());assertEquals("interrupted",r.code());
        assertEquals("out_of_reach",r.note());
        assertEquals(0,r.evidence().get("completed"));
        assertEquals(List.of(),r.evidence().get("changed"));
        assertEquals(List.of(),r.evidence().get("skipped"));
        assertEquals(0,w.reads);assertEquals(0,w.count);assertTrue(w.moves.isEmpty());
        // Each selection scans only remaining endpoints: 19,18,...,1,0.
        assertEquals(java.util.stream.IntStream.rangeClosed(1,19).boxed().toList(),
            w.endpointChecks.values().stream().sorted().toList());
        assertNull(w.runner.activeId());
    }

    @Test void actualReachStopsFlightBeforeItsPlannedEndpoint() {
        FlightWorld w=new FlightWorld() {
            @Override public String observeCheck(Action a) {
                return at.distance(new Vec3(.5,1.5,.5))<=4 ? null : "out_of_reach";
            }
        };
        w.sealed=false;w.submitClear();
        for(int i=0;i<30 && w.observeCheck(null)!=null;i++)w.tick(1);
        assertNull(w.observeCheck(null),"flight must actually acquire reach");
        assertFalse(w.moves.isEmpty());assertTrue(w.results.isEmpty());
        Vec3 reached=w.position();int moves=w.moves.size();
        assertTrue(reached.distance(ABOVE)>1,"the planning endpoint is still far away");
        assertEquals(0,w.reads,"reach was acquired on the last movement tick");
        w.tick(1);
        assertEquals(moves,w.moves.size(),"do not take another flight step once actual reach passes");
        assertEquals(reached,w.position());assertTrue(w.reads>0);
        w.tick(10);
        assertEquals(moves,w.moves.size());assertEquals(List.of(TARGET),w.commits);
        assertEquals("area_cleared",w.results.getFirst().code());
    }
}
