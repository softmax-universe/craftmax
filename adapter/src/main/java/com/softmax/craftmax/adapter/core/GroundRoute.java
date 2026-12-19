package com.softmax.craftmax.adapter.core;

import java.util.*;
import java.util.function.BiPredicate;
import java.util.function.Predicate;

/** Bounded cardinal, supported, one-block-step route search. No flying edges. */
public final class GroundRoute {
    private GroundRoute() {}
    public record Cell(int x,int y,int z) {
        public Vec3 center() { return new Vec3(x+.5,y,z+.5); }
    }
    /** reachable with an empty path means the start already satisfies the goal (zero steps). */
    public record Outcome(boolean reachable,List<Cell> path,boolean truncated) {}
    public static List<Cell> find(Cell start,Vec3 target,double radius,int budget,
                                  Predicate<Cell> standing,BiPredicate<Cell,Cell> edge) {
        return search(start,target,radius,budget,Integer.MAX_VALUE,standing,edge).path();
    }
    /** Exact truncation: true only when a valid unseen cell was dropped by the cell budget or step limit. */
    public static Outcome search(Cell start,Vec3 target,double radius,int budget,int maxSteps,
                                 Predicate<Cell> standing,BiPredicate<Cell,Cell> edge) {
        ArrayDeque<Cell> queue=new ArrayDeque<>(); Map<Cell,Cell> previous=new HashMap<>(); Map<Cell,Integer> depth=new HashMap<>();
        queue.add(start); previous.put(start,start); depth.put(start,0); boolean truncated=false;
        while(!queue.isEmpty()) {
            Cell from=queue.remove();
            if(from.center().distance(target)<=radius) {
                LinkedList<Cell> route=new LinkedList<>();
                for(Cell at=from;!at.equals(start);at=previous.get(at)) route.addFirst(at);
                return new Outcome(true,route,false);
            }
            for(int[] dir:new int[][]{{1,0},{0,1},{-1,0},{0,-1}}) for(int dy:new int[]{0,1,-1}) {
                Cell to=new Cell(from.x()+dir[0],from.y()+dy,from.z()+dir[1]);
                if(previous.containsKey(to) || !standing.test(to) || !edge.test(from,to)) continue;
                if(depth.get(from)>=maxSteps || previous.size()>=budget) {truncated=true;continue;}
                previous.put(to,from); depth.put(to,depth.get(from)+1); queue.add(to);
            }
        }
        return new Outcome(false,List.of(),truncated);
    }
}
