package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class CollectWorkTest {
    static class World extends AreaWorkTest.World {
        @Override public Map<String,Object> query(String what) {
            assertEquals("nearest_blocks",what);
            return Map.of("blocks",world.entrySet().stream().filter(e->!e.getValue().equals("minecraft:air"))
                .map(e->Map.<String,Object>of("pos",e.getKey().wire(),"block",e.getValue())).toList());
        }
        void seed(int x,String block) {world.put(new AreaWork.Cell(x,1,0),block);}
        void collect(int count) {submit(new Action("collect","mc.collect","h_one",1,Map.of("block","minecraft:dirt","count",count)));}
    }
    @Test void selectsOnlyMatchingVisibleSnapshotAndStopsAtCount() {
        World w=new World();w.seed(0,"minecraft:dirt");w.seed(1,"minecraft:dirt");w.seed(-1,"minecraft:stone");
        w.collect(1);w.tick(12);
        assertEquals("collected",w.results.getFirst().code());assertEquals(1,w.count);
        assertEquals(List.of(new AreaWork.Cell(0,1,0)),w.commits);
    }
    @Test void foreignMatchingCandidatesSkipBeforeTargetReadsAndReportShortfall() {
        World w=new World();w.seed(1,"minecraft:dirt");w.seed(2,"minecraft:dirt");w.collect(3);w.tick(15);
        Result r=w.results.getFirst();assertEquals("collected",r.code());assertEquals(1,r.evidence().get("completed"));
        assertEquals(List.of(Map.of("pos",new AreaWork.Cell(2,1,0).wire(),"code","not_in_claim")),r.evidence().get("skipped"));
        assertTrue(r.note().contains("1 of 3"));assertEquals("minecraft:dirt",w.world.get(new AreaWork.Cell(2,1,0)));
    }
    @Test void noMatchingCandidatesIsExplicitZeroProgressNotInventedGain() {
        World w=new World();w.collect(2);w.tick(1);assertEquals("done",w.results.getFirst().status());
        assertEquals(0,w.results.getFirst().evidence().get("completed"));assertTrue(w.results.getFirst().note().contains("0 of 2"));
    }
    @Test void snapshotTargetChangeCannotBreakReplacementKind() {
        World w=new World();w.seed(0,"minecraft:dirt");w.collect(1);w.tick(1);w.seed(0,"minecraft:stone");w.tick(6);
        assertEquals(0,w.count);assertEquals("interrupted",w.results.getFirst().code());
    }
    @Test void cancellationAndSlowProtectionRetainOnlyConfirmedProgress() {
        World w=new World();w.seed(0,"minecraft:dirt");w.seed(1,"minecraft:dirt");w.collect(2);w.tick(3);
        w.runner.cancel("stopped");w.tick(10);assertEquals(1,w.count);assertEquals(1,w.results.getFirst().evidence().get("completed"));
        World slow=new World();slow.seed(0,"minecraft:dirt");slow.slow=true;slow.collect(1);slow.tick(30);
        assertEquals(0,slow.count);assertEquals("deadline",slow.results.getFirst().code());
    }
}
