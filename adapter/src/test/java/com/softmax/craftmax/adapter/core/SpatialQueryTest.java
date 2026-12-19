package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class SpatialQueryTest {
    private static final StructureQuery.Cell FEET = new StructureQuery.Cell(0, 64, 0);

    /** Flat natural ground at y=63 with a water strip at x>=3; nothing available beyond |x|>20. */
    private static final HeightmapQuery.Port FLAT = new HeightmapQuery.Port() {
        public boolean available(int x, int y, int z) { return Math.abs(x) <= 20; }
        public HeightmapQuery.Kind kind(int x, int y, int z) {
            if (y > 63) return HeightmapQuery.Kind.AIR;
            if (y == 63 && x >= 3) return HeightmapQuery.Kind.WATER;
            return HeightmapQuery.Kind.NATURAL;
        }
    };

    @Test void heightmapReportsGridSurfacesAndPad() {
        var r = HeightmapQuery.observe(FEET, new HashMap<>(Map.of("radius", 4, "pad_width", 3, "pad_depth", 3)), FLAT);
        assertEquals("heightmap", r.get("what"));
        assertEquals(Map.of("x", -4, "z", -4), r.get("origin"));
        List<?> rows = (List<?>) r.get("heights");
        assertEquals(9, rows.size());
        assertEquals(9, ((List<?>) rows.get(0)).size());
        var surfaces = (List<?>) r.get("surfaces");
        assertEquals("NNNNNNNWW", surfaces.get(0));
        var pad = (Map<?, ?>) r.get("suggested_pad");
        assertNotNull(pad);
        assertEquals(0, pad.get("flatness_delta"));
        assertEquals(false, pad.get("water_adjacent"));
    }
    @Test void heightmapMarksUnavailableCellsUnknownAndRejectsBadArgs() {
        var r = HeightmapQuery.observe(new StructureQuery.Cell(19, 64, 0), new HashMap<>(Map.of("radius", 4)), FLAT);
        assertTrue(((List<?>) r.get("surfaces")).get(0).toString().endsWith("UUU"));
        assertThrows(IllegalArgumentException.class, () -> HeightmapQuery.observe(FEET, new HashMap<>(Map.of("radius", 13)), FLAT));
        assertThrows(IllegalArgumentException.class, () -> HeightmapQuery.observe(FEET, new HashMap<>(Map.of("bogus", 1)), FLAT));
        assertThrows(IllegalArgumentException.class, () -> HeightmapQuery.observe(FEET, new HashMap<>(Map.of("center", Map.of("x", 500, "z", 0))), FLAT));
    }
    @Test void heightmapNeverExceedsCellBudget() {
        int[] reads = {0};
        var counting = new HeightmapQuery.Port() {
            public boolean available(int x, int y, int z) { reads[0]++; return true; }
            public HeightmapQuery.Kind kind(int x, int y, int z) { return HeightmapQuery.Kind.AIR; }
        };
        var r = HeightmapQuery.observe(FEET, new HashMap<>(Map.of("radius", 12)), counting);
        assertTrue(reads[0] <= HeightmapQuery.MAX_VISITED);
        assertEquals(true, r.get("truncated"));
    }

    private static ReachQuery.Port ports(boolean walks, Set<GroundRoute.Cell> open) {
        return new ReachQuery.Port() {
            public boolean walks() { return walks; }
            public boolean standing(GroundRoute.Cell c) { return open.contains(c); }
            public boolean edge(GroundRoute.Cell a, GroundRoute.Cell b) { return true; }
            public boolean open(GroundRoute.Cell c) { return open.contains(c); }
        };
    }
    @Test void canReachDistinguishesZeroStepsUnreachableAndTruncated() {
        Set<GroundRoute.Cell> line = new HashSet<>();
        for (int x = 0; x <= 40; x++) line.add(new GroundRoute.Cell(x, 64, 0));
        var feet = new GroundRoute.Cell(0, 64, 0);
        var same = ReachQuery.observe(feet, new HashMap<>(Map.of("to", Map.of("x", 0, "y", 64, "z", 0))), ports(true, line));
        assertEquals(true, same.get("reachable")); assertEquals(0, same.get("steps")); assertEquals(false, same.get("truncated"));
        var near = ReachQuery.observe(feet, new HashMap<>(Map.of("to", Map.of("x", 5, "y", 64, "z", 0))), ports(true, line));
        assertEquals(true, near.get("reachable")); assertEquals(5, near.get("steps"));
        var cut = ReachQuery.observe(feet, new HashMap<>(Map.of("to", Map.of("x", 40, "y", 64, "z", 0), "max_steps", 16)), ports(true, line));
        assertEquals(false, cut.get("reachable")); assertEquals(true, cut.get("truncated")); assertFalse(cut.containsKey("steps"));
        var walled = ReachQuery.observe(feet, new HashMap<>(Map.of("to", Map.of("x", 0, "y", 64, "z", 9))), ports(true, line));
        assertEquals(false, walled.get("reachable")); assertEquals(false, walled.get("truncated"));
    }
    @Test void canReachFliesThroughOpenAirWhenBodyDoesNotWalk() {
        Set<GroundRoute.Cell> air = new HashSet<>();
        for (int y = 64; y <= 70; y++) air.add(new GroundRoute.Cell(0, y, 0));
        var feet = new GroundRoute.Cell(0, 64, 0);
        var up = ReachQuery.observe(feet, new HashMap<>(Map.of("to", Map.of("x", 0, "y", 70, "z", 0))), ports(false, air));
        assertEquals(true, up.get("reachable")); assertEquals(6, up.get("steps"));
        var walk = ReachQuery.observe(feet, new HashMap<>(Map.of("to", Map.of("x", 0, "y", 70, "z", 0), "mode", "walk")), ports(false, air));
        assertEquals(false, walk.get("reachable"));
        assertThrows(IllegalArgumentException.class, () -> ReachQuery.observe(feet, new HashMap<>(Map.of("to", Map.of("x", 0, "y", 70, "z", 0), "max_steps", 4)), ports(false, air)));
        assertThrows(IllegalArgumentException.class, () -> ReachQuery.observe(feet, new HashMap<>(), ports(false, air)));
    }

    @Test void voxelProjectionRendersViewsAndEnforcesBounds() {
        VoxelViewQuery.Port world = new VoxelViewQuery.Port() {
            public boolean available(int x, int y, int z) { return x < 3; }
            public String block(int x, int y, int z) { return y <= 63 ? "minecraft:stone" : (y == 64 && x == 1 ? "minecraft:oak_log" : null); }
        };
        var r = VoxelViewQuery.observe(FEET, new HashMap<>(Map.of("min", Map.of("x", 0, "y", 63, "z", 0), "max", Map.of("x", 3, "y", 65, "z", 1))), world);
        assertEquals("voxel_projection", r.get("what")); assertEquals(false, r.get("truncated"));
        var top = (List<?>) r.get("top_view");
        assertEquals(2, top.size()); assertEquals(4, top.get(0).toString().length());
        assertTrue(top.get(0).toString().endsWith("?"));
        var side = (List<?>) r.get("side_view");
        assertEquals(3, side.size());
        assertTrue(((Map<?, ?>) r.get("legend")).containsValue("minecraft:stone"));
        assertThrows(IllegalArgumentException.class, () -> VoxelViewQuery.observe(FEET, new HashMap<>(Map.of("min", Map.of("x", 0, "y", 0, "z", 0), "max", Map.of("x", 24, "y", 0, "z", 0))), world));
        assertThrows(IllegalArgumentException.class, () -> VoxelViewQuery.observe(FEET, new HashMap<>(Map.of("min", Map.of("x", 0, "y", 0, "z", 0), "max", Map.of("x", 23, "y", 23, "z", 23))), world));
    }
    @Test void voxelProjectionClampsToSixtyFourBlocksAndFlagsTruncation() {
        VoxelViewQuery.Port none = new VoxelViewQuery.Port() {
            public boolean available(int x, int y, int z) { return true; }
            public String block(int x, int y, int z) { return null; }
        };
        var r = VoxelViewQuery.observe(FEET, new HashMap<>(Map.of("min", Map.of("x", 60, "y", 64, "z", 0), "max", Map.of("x", 70, "y", 64, "z", 0))), none);
        assertEquals(true, r.get("truncated"));
        assertEquals(5, ((List<?>) r.get("top_view")).get(0).toString().length());
    }
    @Test void groundRouteFindStillDelegates() {
        var start = new GroundRoute.Cell(0, 0, 0);
        var out = GroundRoute.search(start, new Vec3(.5, 0, .5), .1, 10, 5, c -> true, (a, b) -> true);
        assertTrue(out.reachable()); assertTrue(out.path().isEmpty());
        assertTrue(GroundRoute.find(start, new Vec3(.5, 0, .5), .1, 10, c -> true, (a, b) -> true).isEmpty());
    }
    @Test void invalidStartsCannotFinishOrEscape() {
        var feet=new GroundRoute.Cell(1,64,0);
        var from=Map.of("x",0,"y",64,"z",0);
        for(boolean walk:List.of(true,false)) {
            for(int x:List.of(0,1)) {
                var result=ReachQuery.observe(feet,Map.of("from",from,"to",Map.of("x",x,"y",64,"z",0)),ports(walk,Set.of(feet)));
                assertEquals(Map.of("what","can_reach","reachable",false,"truncated",false),result);
            }
            assertEquals(0,ReachQuery.observe(feet,Map.of("to",Map.of("x",1,"y",64,"z",0)),ports(walk,Set.of(feet))).get("steps"));
        }
    }
    @Test void groundBudgetIncludesStartAndOnlyTruncatesValidEdges() {
        var a=new GroundRoute.Cell(0,64,0);
        var b=new GroundRoute.Cell(1,64,0);
        var cut=GroundRoute.search(a,b.center(),.001,1,16,b::equals,(u,v)->true);
        assertFalse(cut.reachable());
        assertTrue(cut.truncated());
        assertTrue(GroundRoute.search(a,b.center(),.001,2,16,b::equals,(u,v)->true).reachable());
        assertFalse(GroundRoute.search(a,b.center(),.001,1,16,b::equals,(u,v)->false).truncated());
    }
    @Test void overflowLegendKeepsSpecialGlyphsAndOmitsHiddenBlocks() {
        var result=VoxelViewQuery.observe(FEET,Map.of("min",Map.of("x",0,"y",64,"z",0),
            "max",Map.of("x",8,"y",65,"z",7)),new VoxelViewQuery.Port() {
                public boolean available(int x,int y,int z) {return x!=8 || z!=7;}
                public String block(int x,int y,int z) {
                    if(y==64 && x==0 && z==0) return "minecraft:block_0";
                    if(y==64) return x==0 && z==1?"minecraft:aaa_hidden":null;
                    return x==8 && z==6?null:"minecraft:block_"+(x*8+z);
                }
            });
        var legend=(Map<?,?>)result.get("legend");
        assertEquals(64,legend.size());
        assertEquals("other",legend.get("#"));
        assertEquals("air",legend.get("."));
        assertEquals("unavailable",legend.get("?"));
        assertFalse(legend.containsValue("minecraft:aaa_hidden"));
        for(String view:List.of("top_view","side_view"))
            for(Object row:(List<?>)result.get(view))
                for(char ch:row.toString().toCharArray()) assertTrue(legend.containsKey(String.valueOf(ch)));
    }
}
