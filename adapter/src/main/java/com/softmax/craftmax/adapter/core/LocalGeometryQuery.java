package com.softmax.craftmax.adapter.core;

import java.util.*;

/** Bounded local observations. Unavailable/hidden cells are never interpreted as air. */
public final class LocalGeometryQuery {
    private LocalGeometryQuery() {}
    public interface Port {
        boolean available(StructureQuery.Cell cell);
        boolean visible(StructureQuery.Cell cell);
        /** Null means unknown, not air. Called only after availability and visibility. */
        String block(StructureQuery.Cell cell);
    }
    public static Map<String,Object> blocks(StructureQuery.Cell feet, Map<String,Object> args, Port port) {
        if (!args.containsKey("min") || !args.containsKey("max")) throw new IllegalArgumentException("min/max required");
        var min=StructureQuery.cell((Map<?,?>)args.get("min"));
        var max=StructureQuery.cell((Map<?,?>)args.get("max"));
        long dx=(long)max.x()-min.x()+1, dy=(long)max.y()-min.y()+1, dz=(long)max.z()-min.z()+1;
        if (dx<1 || dy<1 || dz<1 || dx>512 || dy>512 || dz>512 || dx*dy*dz>512)
            throw new IllegalArgumentException("blocks volume must be 1..512");
        long extentX=Math.max(Math.abs((long)min.x()-feet.x()),Math.abs((long)max.x()-feet.x()));
        long extentY=Math.max(Math.abs((long)min.y()-feet.y()),Math.abs((long)max.y()-feet.y()));
        long extentZ=Math.max(Math.abs((long)min.z()-feet.z()),Math.abs((long)max.z()-feet.z()));
        if (extentX>16 || extentY>16 || extentZ>16 || extentX*extentX+extentY*extentY+extentZ*extentZ>256)
            throw new IllegalArgumentException("blocks box outside 16 block range");
        List<String> palette=new ArrayList<>(List.of("unknown"));
        Map<String,Integer> index=new HashMap<>(); index.put("unknown",0);
        List<Integer> cells=new ArrayList<>();
        // X fastest, then Z, then Y. Bound palette bytes as well as cell count.
        int paletteBytes=9;
        for (int y=min.y();y<=max.y();y++) for (int z=min.z();z<=max.z();z++) for (int x=min.x();x<=max.x();x++) {
            var c=new StructureQuery.Cell(x,y,z);
            String id=port.available(c) && port.visible(c)?port.block(c):null;
            if (id==null) id="unknown";
            Integer slot=index.get(id);
            if (slot==null) {
                int bytes=id.getBytes(java.nio.charset.StandardCharsets.UTF_8).length+3;
                // Resource IDs only; malformed or excessive host data becomes unknown.
                if (id.length()>256 || !id.matches("[a-z0-9_.-]+:[a-z0-9_./-]+") || paletteBytes+bytes>4096) slot=0;
                else {slot=palette.size();palette.add(id);index.put(id,slot);paletteBytes+=bytes;}
            }
            cells.add(slot);
        }
        return Map.of("what","blocks","palette",palette,"dims",List.of(dx,dy,dz),"cells",cells);
    }

    /** Local safe-stance hint, not a pathfinding promise. No block reads outside the host's guards. */
    public static Map<String,Object> nearestOpen(BodyPort body, Map<String,Object> args) {
        if (!args.containsKey("near")) throw new IllegalArgumentException("near required");
        var near=StructureQuery.cell((Map<?,?>)args.get("near"));
        int radius=((Number)args.getOrDefault("radius",3)).intValue();
        if(radius<1 || radius>6) throw new IllegalArgumentException("radius must be 1..6");
        var feet=body.position();
        if (feet.distance(new Vec3(near.x(),near.y(),near.z()))>16) throw new IllegalArgumentException("near outside 16 block range");
        return nearestOpen(body,near,radius);
    }
    public static Map<String,Object> nearestOpen(BodyPort body, StructureQuery.Cell near, int radius) {
        return nearestOpen(body,near,radius,System::nanoTime);
    }
    static Map<String,Object> nearestOpen(BodyPort body, StructureQuery.Cell near, int radius, java.util.function.LongSupplier clock) {
        var queue=new ArrayDeque<StructureQuery.Cell>();
        var seen=new HashSet<StructureQuery.Cell>(); queue.add(near);seen.add(near);
        long until=clock.getAsLong()+750_000;
        int visited=0;
        int[][] directions={{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1}};
        while(!queue.isEmpty() && visited++<512 && clock.getAsLong()<until) {
            var c=queue.remove();
            var p=new Vec3(c.x()+.5,c.y(),c.z()+.5);
            // availableRoamCell checks loaded chunks independently of canRoam's host semantics.
            if(body.availableRoamCell(c) && body.claimedBlock(new AreaWork.Cell(c.x(),c.y(),c.z()))
                && body.canRoam(p) && !body.blocked(p))
                return Map.of("pos",c.wire(),"reachable",true);
            for(var d:directions) {
                var next=new StructureQuery.Cell(c.x()+d[0],c.y()+d[1],c.z()+d[2]);
                if(Math.abs(next.x()-near.x())+Math.abs(next.y()-near.y())+Math.abs(next.z()-near.z())<=radius && seen.add(next)) queue.add(next);
            }
        }
        Map<String,Object> result=new LinkedHashMap<>();result.put("pos",null);result.put("reachable",false);return result;
    }
}
