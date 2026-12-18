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
    @Test void uphillRoofEaveIncludesDownhillWallWithoutASeedColumnFloor() {
        World w=new World();
        // The eave is over uphill ground; the connected wall rests four blocks lower.
        w.put(0,68,0,"grass_block");w.put(4,64,0,"dirt");
        for(int x=0;x<=4;x++)w.put(x,70,0,"oak_planks");
        for(int y=65;y<70;y++)w.put(4,y,0,"stone_bricks");
        var seed=new StructureQuery.Cell(0,70,0);
        var r=StructureQuery.observe(seed,Map.of("seed",seed.wire()),w);
        assertEquals(10,r.get("block_count"));assertEquals(false,r.get("truncated"));
        assertEquals(Map.of("min",Map.of("x",0,"y",65,"z",0),
            "max",Map.of("x",4,"y",70,"z",0)),r.get("bounds"));
        assertEquals(70,r.get("roof_y"));
        assertEquals(Set.of("what","found","bounds","block_count","truncated","materials","roof_y"),r.keySet());
    }
    @Test void uphillTreeCanopyIncludesTrunkDownToSlopedTerrain() {
        World w=new World();
        w.put(0,68,0,"grass_block");w.put(3,62,0,"dirt");
        for(int x=0;x<=3;x++)w.put(x,70,0,"oak_leaves");
        for(int y=63;y<70;y++)w.put(3,y,0,"oak_log");
        var seed=new StructureQuery.Cell(0,70,0);
        var r=StructureQuery.observe(seed,Map.of("seed",seed.wire()),w);
        assertEquals(11,r.get("block_count"));assertEquals(false,r.get("truncated"));
        assertEquals(Map.of("min",Map.of("x",0,"y",63,"z",0),
            "max",Map.of("x",3,"y",70,"z",0)),r.get("bounds"));
        assertEquals(List.of(Map.of("block","minecraft:oak_leaves","count",4),
            Map.of("block","minecraft:oak_log","count",7)),r.get("materials"));
    }
    @Test void omittedFloorRetainsInclusiveDownwardOffsetBoundary() {
        World w=new World();
        int bottom=SEED.y()-StructureQuery.MAX_OFFSET;
        for(int y=bottom-1;y<=SEED.y();y++)w.put(0,y,0,"oak_log");
        w.put(1,SEED.y(),0,"dirt"); // Ground evidence must not hide offset truncation.
        var r=StructureQuery.observe(SEED,Map.of("seed",SEED.wire()),w);
        assertEquals(65,r.get("block_count"));assertEquals(true,r.get("truncated"));
        assertEquals(Map.of("min",Map.of("x",0,"y",bottom,"z",0),"max",SEED.wire()),r.get("bounds"));
        assertTrue(w.reads.contains(new StructureQuery.Cell(0,bottom,0)));
        assertFalse(w.reads.contains(new StructureQuery.Cell(0,bottom-1,0)));
    }
    @Test void naturalSubsurfaceMaterialsStopFloodButExplicitFloorStillIncludesThem() {
        for(String terrain:List.of("andesite","granite","clay","diorite","tuff","calcite","mud","moss_block")) {
            World w=new World();w.put(0,65,0,"oak_log");
            for(int y=60;y<=64;y++)w.put(0,y,0,terrain);
            w.put(0,59,0,"gold_block");
            var r=StructureQuery.observe(SEED,Map.of("seed",SEED.wire()),w);
            assertEquals(1,r.get("block_count"),terrain);assertEquals(false,r.get("truncated"),terrain);
            assertEquals(List.of(Map.of("block","minecraft:oak_log","count",1)),r.get("materials"));
            assertFalse(w.reads.contains(new StructureQuery.Cell(0,63,0)),terrain);
            var terrainSeed=new StructureQuery.Cell(0,64,0);
            assertEquals(false,StructureQuery.observe(terrainSeed,Map.of("seed",terrainSeed.wire()),w).get("found"));
            assertEquals(6,w.query(59).get("block_count"),terrain);
        }
    }
    @Test void omittedFloorCannotWrapBelowMinimumIntegerY() {
        World w=new World();var seed=new StructureQuery.Cell(0,Integer.MIN_VALUE,0);
        w.blocks.put(seed,"minecraft:oak_log");w.put(1,Integer.MIN_VALUE,0,"dirt");
        var r=StructureQuery.observe(seed,Map.of("seed",seed.wire()),w);
        assertEquals(1,r.get("block_count"));assertEquals(true,r.get("truncated"));
        assertTrue(w.reads.stream().allMatch(p->p.y()<0));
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
