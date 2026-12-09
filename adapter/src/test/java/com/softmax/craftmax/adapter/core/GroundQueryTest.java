package com.softmax.craftmax.adapter.core;

import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class GroundQueryTest {
    static class World implements GroundQuery.Port {
        final List<Integer> reads = new ArrayList<>();
        final Map<Integer,String> solids = new HashMap<>();
        int unavailable = Integer.MIN_VALUE;
        boolean sight = true;
        public boolean available(int x, int y, int z) { return y != unavailable; }
        public String solidBlock(int x, int y, int z) {
            assertEquals(-2,x); assertEquals(3,z);
            reads.add(y); return solids.get(y);
        }
        public boolean visible(int x, int y, int z) { return sight; }
        Map<String,Object> query() { return GroundQuery.observe(-2,80,3,this); }
    }
    @Test void roofIsLocalSupportNotHiddenNaturalTerrain() {
        World world = new World();
        world.solids.put(78,"minecraft:oak_planks"); world.solids.put(70,"minecraft:stone");
        assertEquals(Map.of("what","ground","ground",Map.of("pos",Map.of("x",-2,"y",78,"z",3),
            "block","minecraft:oak_planks")),world.query());
        assertEquals(List.of(79,78),world.reads);
    }
    @Test void firstSolidOccludedMeansNullNotADeeperSample() {
        World world = new World(); world.solids.put(79,"minecraft:stone"); world.sight=false;
        var result=world.query(); assertTrue(result.containsKey("ground")); assertNull(result.get("ground"));
        assertEquals(Set.of("what","ground"),result.keySet()); assertEquals(List.of(79),world.reads);
    }
    @Test void unavailableCellStopsBeforeReadingOrSearchingDeeper() {
        World world = new World(); world.unavailable=78; world.solids.put(77,"minecraft:dirt");
        assertNull(world.query().get("ground")); assertEquals(List.of(79),world.reads);
    }
    @Test void sixteenCellsInclusiveAndNeverSeventeen() {
        World world = new World(); world.solids.put(64,"minecraft:stone");
        assertNotNull(world.query().get("ground")); assertEquals(16,world.reads.size());
        world.reads.clear(); world.solids.clear(); world.solids.put(63,"minecraft:stone");
        assertNull(world.query().get("ground")); assertEquals(16,world.reads.size());
        assertEquals(64,world.reads.getLast());
    }
}
