package com.softmax.craftmax.adapter.core;

import java.util.*;

/** Bounded read-only "can the helper get there" check. Never moves the body. */
public final class ReachQuery {
    public static final int MAX_VISITED = 8192;
    private static final int[][] FACES = {{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1}};
    private ReachQuery() {}
    public interface Port {
        boolean walks();
        /** Ground mode: a supported, claimed, unobstructed standing cell. */
        boolean standing(GroundRoute.Cell at);
        boolean edge(GroundRoute.Cell from,GroundRoute.Cell to);
        /** Flight mode: claimed, loaded and clear for a body at the cell. */
        boolean open(GroundRoute.Cell at);
    }
    public static Map<String,Object> observe(GroundRoute.Cell feet,Map<String,Object> args,Port port) {
        SpatialArgs.only(args,"from","to","mode","max_steps");
        if(args.get("to")==null) throw new IllegalArgumentException("to is required");
        Object m=args.get("mode");
        if(m!=null && !"body".equals(m) && !"walk".equals(m)) throw new IllegalArgumentException("mode must be body or walk");
        int max=SpatialArgs.integer(args,"max_steps",16,512,256);
        var to=SpatialArgs.pos(args.get("to"),"to");
        GroundRoute.Cell start=feet,goal=new GroundRoute.Cell(to.x(),to.y(),to.z());
        if(args.get("from")!=null) {var f=SpatialArgs.pos(args.get("from"),"from"); start=new GroundRoute.Cell(f.x(),f.y(),f.z());}
        GroundRoute.Outcome out;
        boolean walk="walk".equals(m) || port.walks();
        if(!(walk ? port.standing(start) : port.open(start)))
            out=new GroundRoute.Outcome(false,List.of(),false);
        else if(walk)
            out=GroundRoute.search(start,goal.center(),.001,MAX_VISITED,max,port::standing,port::edge);
        else out=fly(start,goal,max,port);
        Map<String,Object> r=new LinkedHashMap<>();
        r.put("what","can_reach"); r.put("reachable",out.reachable());
        if(out.reachable()) r.put("steps",out.path().size());
        r.put("truncated",out.truncated());
        return r;
    }
    private static GroundRoute.Outcome fly(GroundRoute.Cell start,GroundRoute.Cell goal,int max,Port port) {
        ArrayDeque<GroundRoute.Cell> queue=new ArrayDeque<>(); Map<GroundRoute.Cell,Integer> depth=new HashMap<>();
        queue.add(start); depth.put(start,0); boolean truncated=false;
        while(!queue.isEmpty()) {
            var from=queue.remove(); int d=depth.get(from);
            if(from.equals(goal)) return new GroundRoute.Outcome(true,Collections.nCopies(d,from),false);
            for(int[] f:FACES) {
                var to=new GroundRoute.Cell(from.x()+f[0],from.y()+f[1],from.z()+f[2]);
                if(depth.containsKey(to) || !port.open(to)) continue;
                if(d>=max || depth.size()>=MAX_VISITED) {truncated=true;continue;}
                depth.put(to,d+1); queue.add(to);
            }
        }
        return new GroundRoute.Outcome(false,List.of(),truncated);
    }
}
