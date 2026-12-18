package com.softmax.craftmax.adapter.core;

import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class StructureQueryTest {
    static final StructureQuery.Cell SEED=new StructureQuery.Cell(0,65,0);
    static final class World implements StructureQuery.Port {
        final Map<StructureQuery.Cell,String> blocks=new HashMap<>();
        final Set<StructureQuery.Cell> reads=new HashSet<>();
        java.util.function.Predicate<StructureQuery.Cell> loaded=p->true;
        public boolean available(int x,int y,int z) { return loaded.test(new StructureQuery.Cell(x,y,z)); }
        public String solidBlock(int x,int y,int z) {
            var p=new StructureQuery.Cell(x,y,z);
            assertTrue(loaded.test(p),"read unavailable cell");reads.add(p);return blocks.get(p);
        }
        void put(int x,int y,int z,String block) { blocks.put(new StructureQuery.Cell(x,y,z),"minecraft:"+block); }
        Map<String,Object> query(int floor) {
            return StructureQuery.observe(SEED,Map.of("seed",SEED.wire(),"floor_y",floor),this);
        }
    }
    @Test void fullThirtyByTwentyBuildingBeyondSixteenWithGroundExcluded() {
        World w=new World();
        for(int x=-5;x<36;x++)for(int z=-5;z<26;z++)w.put(x,64,z,"dirt");
        int count=0;
        for(int x=0;x<30;x++)for(int z=0;z<20;z++)for(int y=65;y<=69;y++)
            if(x==0||x==29||z==0||z==19||y==69) {w.put(x,y,z,y==69?"oak_planks":"stone_bricks");count++;}
        var r=w.query(64);
        assertEquals(true,r.get("found"));assertEquals(false,r.get("truncated"));assertEquals(count,r.get("block_count"));
        assertEquals(Map.of("min",SEED.wire(),"max",Map.of("x",29,"y",69,"z",19)),r.get("bounds"));
        assertEquals(69,r.get("roof_y"));assertTrue(w.reads.stream().allMatch(p->p.y()>64));
        assertEquals(List.of(Map.of("block","minecraft:oak_planks","count",600),
            Map.of("block","minecraft:stone_bricks","count",count-600)),r.get("materials"));
    }
    @Test void unavailableBoundaryStopsBeforeReadAndMarksPartial() {
        World w=new World();for(int x=0;x<30;x++)w.put(x,65,0,"stone_bricks");
        w.loaded=p->p.x()<16;
        var r=w.query(64);assertEquals(16,r.get("block_count"));assertEquals(true,r.get("truncated"));
        assertTrue(w.reads.stream().allMatch(p->p.x()<16));
    }
    @Test void candidateBudgetBoundsAirAndSolidReadsDeterministically() {
        World w=new World();
        for(int x=-25;x<=25;x++)for(int y=65;y<90;y++)for(int z=-25;z<=25;z++)w.put(x,y,z,"stone_bricks");
        var first=w.query(64);assertEquals(true,first.get("truncated"));
        assertTrue(w.reads.size()<=StructureQuery.MAX_VISITED);assertEquals(first,w.query(64));
        assertTrue((int)first.get("block_count")<=StructureQuery.MAX_VISITED);
    }
    @Test void spanLimitAndDisconnectedBlocks() {
        World w=new World();for(int x=0;x<=80;x++)w.put(x,65,0,"stone_bricks");
        w.put(0,65,2,"gold_block");
        var r=w.query(64);assertEquals(65,r.get("block_count"));assertEquals(true,r.get("truncated"));
        assertFalse(w.reads.contains(new StructureQuery.Cell(65,65,0)));
        assertFalse(w.reads.contains(new StructureQuery.Cell(0,65,2)));
    }
    @Test void defaultsNearestAndTerrainHeuristicButExplicitFloorWins() {
        World w=new World();w.put(0,65,0,"stone_bricks");w.put(0,64,0,"dirt");
        var r=StructureQuery.observe(new StructureQuery.Cell(0,66,0),Map.of(),w);
        assertEquals(1,r.get("block_count"));assertEquals(false,r.get("truncated"));
        assertEquals(0,w.query(65).get("block_count"));
        w.reads.clear();assertEquals(false,w.query(65).get("found"));assertTrue(w.reads.isEmpty());
    }
    @Test void airOrUnavailableExplicitSeedDoesNotFallbackAndEmptyUsesNulls() {
        World w=new World();var r=w.query(64);
        assertEquals(false,r.get("found"));assertNull(r.get("bounds"));assertNull(r.get("roof_y"));
        assertEquals(List.of(),r.get("materials"));
        w.loaded=p->false;w.reads.clear();assertEquals(false,w.query(64).get("found"));assertTrue(w.reads.isEmpty());
    }
    @Test void unavailableSeedAndUnknownFloorArePartial() {
        World w=new World();w.loaded=p->false;
        assertEquals(true,w.query(64).get("truncated"));
        w.loaded=p->true;w.put(0,65,0,"oak_planks");
        assertEquals(true,StructureQuery.observe(SEED,Map.of("seed",SEED.wire()),w).get("truncated"));
    }
    @Test void defaultSelectionAndFloorSearchShareTheVisitBudget() {
        World w=new World();
        for(int x=-25;x<=25;x++)for(int y=0;y<90;y++)for(int z=-25;z<=25;z++)w.put(x,y,z,"oak_planks");
        var r=StructureQuery.observe(SEED,Map.of(),w);
        assertEquals(true,r.get("truncated"));assertTrue(w.reads.size()<=StructureQuery.MAX_VISITED);
    }
    @Test void extremeCoordinatesCannotWrapAndDistantSeedDoesNotRead() {
        World w=new World();var extreme=new StructureQuery.Cell(Integer.MAX_VALUE,65,0);
        w.blocks.put(extreme,"minecraft:stone_bricks");
        var r=StructureQuery.observe(extreme,Map.of("seed",extreme.wire(),"floor_y",64),w);
        assertEquals(1,r.get("block_count"));assertEquals(true,r.get("truncated"));
        w.reads.clear();assertEquals(false,StructureQuery.observe(SEED,Map.of("seed",extreme.wire()),w).get("found"));
        assertTrue(w.reads.isEmpty());
    }
    @Test void terrainSeedAndAdjacentHillsideExcludeTerrainWhenFloorOmitted() {
        World w=new World();
        for(int x=0;x<6;x++)for(int z=0;z<6;z++){w.put(x,64,z,"dirt");w.put(x,65,z,"grass_block");w.put(x,66,z,"stone");}
        var terrainOnly=StructureQuery.observe(SEED,Map.of("seed",SEED.wire()),w);
        assertEquals(false,terrainOnly.get("found"));assertEquals(0,terrainOnly.get("block_count"));
        w.put(1,66,1,"oak_planks");w.put(2,66,1,"oak_planks");
        var houseOnSlope=StructureQuery.observe(new StructureQuery.Cell(1,66,1),Map.of("seed",new StructureQuery.Cell(1,66,1).wire()),w);
        assertEquals(true,houseOnSlope.get("found"));assertEquals(2,houseOnSlope.get("block_count"));
        assertEquals(Map.of("min",new StructureQuery.Cell(1,66,1).wire(),"max",new StructureQuery.Cell(2,66,1).wire()),houseOnSlope.get("bounds"));
    }
}
