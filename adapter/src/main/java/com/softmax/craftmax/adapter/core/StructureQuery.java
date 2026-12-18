package com.softmax.craftmax.adapter.core;

import java.util.*;

/** Read-only, six-face connected-component summary. No native ray or chunk-loading API. */
public final class StructureQuery {
    public static final int MAX_OFFSET = 64;
    public static final int MAX_VISITED = 8192;
    private static final int NEAREST_RADIUS = 4;
    private static final Set<String> TERRAIN = Set.of("minecraft:grass_block", "minecraft:dirt",
        "minecraft:coarse_dirt", "minecraft:rooted_dirt", "minecraft:podzol", "minecraft:mycelium",
        "minecraft:sand", "minecraft:red_sand", "minecraft:gravel", "minecraft:stone",
        "minecraft:deepslate", "minecraft:bedrock", "minecraft:netherrack", "minecraft:end_stone");
    private static final int[][] FACES = {{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1}};
    private StructureQuery() {}

    public interface Port {
        /** Check build height, loaded chunk and claim BEFORE any material read. */
        boolean available(int x, int y, int z);
        /** Solid material resource ID, or null for air/fluids/non-solid decoration. */
        String solidBlock(int x, int y, int z);
    }
    public record Cell(int x, int y, int z) {
        public Map<String,Object> wire() { return Map.of("x",x,"y",y,"z",z); }
    }
    public static Cell cell(Map<?,?> pos) {
        return new Cell(((Number)pos.get("x")).intValue(), ((Number)pos.get("y")).intValue(),
            ((Number)pos.get("z")).intValue());
    }
    private static String read(Port port, Cell p) {
        return port.available(p.x,p.y,p.z) ? port.solidBlock(p.x,p.y,p.z) : null;
    }
    /** One shared distinct-cell budget includes seed selection, floor search, air and boundaries. */
    private static final class BoundedPort implements Port {
        private record Sample(boolean available, String block) {}
        private final Port source;
        private final Map<Cell,Sample> samples = new HashMap<>();
        boolean incomplete;
        BoundedPort(Port source) { this.source=source; }
        public boolean available(int x,int y,int z) {
            Cell p=new Cell(x,y,z);
            Sample sample=samples.get(p);
            if (sample==null) {
                if (samples.size()>=MAX_VISITED) { incomplete=true; return false; }
                boolean available=source.available(x,y,z);
                sample=new Sample(available,available?source.solidBlock(x,y,z):null);
                samples.put(p,sample);
                if (!available) incomplete=true;
            }
            return sample.available;
        }
        public String solidBlock(int x,int y,int z) { return samples.get(new Cell(x,y,z)).block; }
    }
    /** Explicit/owner-pointed seeds do not silently fall back to a different structure. */
    public static Map<String,Object> observe(Cell feet, Map<String,Object> args, Port source) {
        BoundedPort port=new BoundedPort(source);
        Integer floor = args.get("floor_y") instanceof Number n ? n.intValue() : null;
        boolean heuristicFloor = (floor == null);
        Cell seed;
        if (args.get("seed") instanceof Map<?,?> p) seed = cell(p);
        else seed = nearest(feet, floor, port, heuristicFloor);
        if (seed == null || floor != null && seed.y <= floor || !within(seed,feet,MAX_OFFSET))
            return empty(port.incomplete);
        String seedBlock = read(port,seed);
        if (seedBlock == null || heuristicFloor && TERRAIN.contains(seedBlock)) return empty(port.incomplete);
        // Default is deliberately a terrain-material heuristic, not a natural-ground oracle.
        // Callers must supply a confirmed floor for demolition, stone buildings or slopes.
        boolean incomplete = port.incomplete;
        if (floor == null) {
            incomplete=true;
            floor = (int)Math.max(Integer.MIN_VALUE,(long)seed.y-MAX_OFFSET);
            for (long y=(long)seed.y-1; y>=floor; y--) {
                Cell p = new Cell(seed.x,(int)y,seed.z);
                if (!port.available(p.x,p.y,p.z)) { incomplete=true; break; }
                if (TERRAIN.contains(Objects.toString(port.solidBlock(p.x,p.y,p.z),""))) {
                    floor=(int)y; incomplete=port.incomplete; break;
                }
            }
        }
        return flood(seed, floor, port, incomplete, heuristicFloor);
    }
    private static Cell nearest(Cell feet, Integer floor, Port port, boolean skipTerrain) {
        List<Cell> candidates = new ArrayList<>();
        for (int x=-NEAREST_RADIUS;x<=NEAREST_RADIUS;x++)
            for (int y=-NEAREST_RADIUS;y<=NEAREST_RADIUS;y++)
                for (int z=-NEAREST_RADIUS;z<=NEAREST_RADIUS;z++) {
                    long xx=(long)feet.x+x, yy=(long)feet.y+y, zz=(long)feet.z+z;
                    if (xx<Integer.MIN_VALUE || xx>Integer.MAX_VALUE || yy<Integer.MIN_VALUE || yy>Integer.MAX_VALUE
                        || zz<Integer.MIN_VALUE || zz>Integer.MAX_VALUE || floor!=null && yy<=floor) continue;
                    candidates.add(new Cell((int)xx,(int)yy,(int)zz));
                }
        candidates.sort(Comparator.comparingLong((Cell p)->distance(p,feet))
            .thenComparingInt(Cell::x).thenComparingInt(Cell::y).thenComparingInt(Cell::z));
        for (Cell p:candidates) {
            String block = read(port,p);
            if (block != null && (!skipTerrain || !TERRAIN.contains(block))) return p;
        }
        return null;
    }
    private static long distance(Cell a, Cell b) {
        long x=(long)a.x-b.x,y=(long)a.y-b.y,z=(long)a.z-b.z;
        return x*x+y*y+z*z;
    }
    private static boolean within(Cell a, Cell b, int radius) {
        return Math.abs((long)a.x-b.x)<=radius && Math.abs((long)a.y-b.y)<=radius
            && Math.abs((long)a.z-b.z)<=radius;
    }
    private static Map<String,Object> flood(Cell seed, int floor, Port port, boolean truncated, boolean skipTerrain) {
        ArrayDeque<Cell> queue = new ArrayDeque<>(); Set<Cell> seen = new HashSet<>();
        queue.add(seed); seen.add(seed);
        int count=0, minX=seed.x,minY=seed.y,minZ=seed.z,maxX=seed.x,maxY=seed.y,maxZ=seed.z;
        Map<String,Integer> materials = new TreeMap<>();
        while (!queue.isEmpty()) {
            Cell p=queue.removeFirst();
            if (!port.available(p.x,p.y,p.z)) { truncated=true; continue; }
            String block=port.solidBlock(p.x,p.y,p.z);
            if (block==null || skipTerrain && TERRAIN.contains(block)) continue;
            count++; materials.merge(block,1,Integer::sum);
            minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);minZ=Math.min(minZ,p.z);
            maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y);maxZ=Math.max(maxZ,p.z);
            for (int[] face:FACES) {
                long x=(long)p.x+face[0],y=(long)p.y+face[1],z=(long)p.z+face[2];
                if (y<=floor) continue; // Excluded plane is never checked or read.
                if (x<Integer.MIN_VALUE || x>Integer.MAX_VALUE || y>Integer.MAX_VALUE
                    || z<Integer.MIN_VALUE || z>Integer.MAX_VALUE) { truncated=true;continue; }
                Cell next=new Cell((int)x,(int)y,(int)z);
                if (!within(next,seed,MAX_OFFSET)) { truncated=true;continue; }
                if (seen.contains(next)) continue;
                if (seen.size()>=MAX_VISITED) { truncated=true;continue; }
                seen.add(next);queue.addLast(next);
            }
        }
        if(count==0) return empty(truncated);
        Map<String,Object> result=new LinkedHashMap<>();
        result.put("what","structure");result.put("found",true);
        result.put("bounds",Map.of("min",new Cell(minX,minY,minZ).wire(),"max",new Cell(maxX,maxY,maxZ).wire()));
        result.put("block_count",count);result.put("truncated",truncated);
        result.put("materials",materials.entrySet().stream().map(e->Map.<String,Object>of("block",e.getKey(),"count",e.getValue())).toList());
        result.put("roof_y",maxY);return result;
    }
    private static Map<String,Object> empty(boolean truncated) {
        Map<String,Object> result=new LinkedHashMap<>();result.put("what","structure");result.put("found",false);
        result.put("bounds",null);result.put("block_count",0);result.put("truncated",truncated);
        result.put("materials",List.of());result.put("roof_y",null);return result;
    }
}
