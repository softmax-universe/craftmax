package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import static com.softmax.craftmax.adapter.core.AreaWorkTest.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;

/** Deterministic tick benchmark: no movement/protection latency, not live TPS evidence. */
class AreaCreativePlaceTest {
    static class FastWorld extends World {
        public boolean creativeAreaPlace() { return true; }
    }
    static Action area(String op, int cells) {
        var args=new LinkedHashMap<String,Object>(Map.of("x",0,"y",1,"z",0,"block","minecraft:dirt"));
        if(op.equals("mc.blueprint")) {args.put("shape","floor");args.put("size",Map.of("x",cells,"y",1,"z",1));}
        else {args.put("x2",cells-1);args.put("y2",1);args.put("z2",0);}
        return new Action("fill",op,"h_one",30,args);
    }
    @Test void fillsAndBlueprintsCommitAtMostTwoPerTickWithExact96CellReceipts() {
        for(String op:List.of("mc.fill_area","mc.blueprint")) {
            FastWorld w=new FastWorld();w.boundary=100;w.submit(area(op,96));
            for(int tick=1;tick<=48;tick++) {
                w.tick(1);assertEquals(tick*2,w.count);
                assertEquals(tick==48?1:0,w.results.size());
            }
            var r=w.results.getFirst();assertEquals("done",r.status());
            assertEquals(96,r.evidence().get("completed"));
            assertEquals(96,((List<?>)r.evidence().get("changed")).size());
            assertEquals(96,new HashSet<>(w.commits).size());
            assertEquals(List.of(),r.evidence().get("skipped"));
            assertEquals(2400,w.now); // 40 cells/sec at 20 TPS, versus 96+1 ordinary ticks.
            World ordinary=new World();ordinary.boundary=100;ordinary.submit(area(op,96));
            ordinary.tick(48);assertEquals(47,ordinary.count);assertTrue(ordinary.results.isEmpty());
            ordinary.tick(49);assertEquals(96,ordinary.count);assertEquals("done",ordinary.results.getFirst().status());
        }
    }
    @Test void failureOnSecondPlacementRetainsOnlyConfirmedPrefix() {
        FastWorld w=new FastWorld(){
            public Result commit(Action a,String old,BooleanSupplier active) {
                if(count==1)return new Result("failed","interrupted","protected",Map.of());
                return super.commit(a,old,active);
            }
        };
        w.boundary=100;w.submit(area("mc.fill_area",3));w.tick(1);
        assertEquals(1,w.count);assertEquals("failed",w.results.getFirst().status());
        assertEquals(1,w.results.getFirst().evidence().get("completed"));
        assertFalse(w.world.containsKey(new AreaWork.Cell(2,1,0)));
    }
    @Test void claimRevocationSkipsWithoutReadsAndAccountsForSkippedCells() {
        FastWorld w=new FastWorld(){
            public Result commit(Action a,String old,BooleanSupplier active) {
                var r=super.commit(a,old,active);boundary=1;return r;
            }
        };
        w.submit(area("mc.fill_area",3));w.tick(1);
        assertEquals(1,w.count);assertEquals("done",w.results.getFirst().status());
        assertEquals(2,((List<?>)w.results.getFirst().evidence().get("skipped")).size());
    }
    @Test void cancellationAndDeadlineStillFenceTheAtomicWriter() {
        for(boolean slow:List.of(false,true)) {
            FastWorld w=new FastWorld();w.slow=slow;w.kill=!slow;
            var a=area("mc.fill_area",3);w.submit(new Action(a.id(),a.op(),a.body(),1,a.args()));w.tick(1);
            assertEquals(0,w.count);assertEquals(slow?"deadline":"killed",w.results.getFirst().code());
        }
    }
    @Test void singlePlaceRetainsItsOriginalDelayEvenOnFastPort() {
        FastWorld w=new FastWorld();
        var a=action("mc.place",Map.of("x",0,"y",1,"z",0,"block","minecraft:dirt"));
        var work=new BlockWork(w,a,0);
        assertNull(work.tick(0,()->true));assertEquals(0,w.count);
        assertEquals("done",work.tick(1,()->true).status());assertEquals(1,w.count);
    }
}
