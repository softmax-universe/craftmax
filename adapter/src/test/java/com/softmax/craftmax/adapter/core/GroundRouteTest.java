package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class GroundRouteTest {
    @Test void walksThreeDeepQuarryRampWithoutFlyingEdges() {
        Set<GroundRoute.Cell> ground=new HashSet<>();
        // Three-wide quarry with a cardinal staircase excavated using ordinary digs.
        for(int x=0;x<=6;x++) for(int z=-1;z<=1;z++) ground.add(new GroundRoute.Cell(x,Math.min(3,Math.max(0,x-2)),z));
        var start=new GroundRoute.Cell(0,0,0); Vec3 goal=new Vec3(6.5,3,.5);
        var route=GroundRoute.find(start,goal,.1,1000,ground::contains,(a,b)->true);
        assertFalse(route.isEmpty()); assertEquals(goal,route.getLast().center());
        GroundRoute.Cell previous=start;
        for(var next:route) {
            assertEquals(1,Math.abs(previous.x()-next.x())+Math.abs(previous.z()-next.z()));
            assertTrue(Math.abs(previous.y()-next.y())<=1); assertTrue(ground.contains(next)); previous=next;
        }
    }
    @Test void cannotFlyOutOfSealedPitOrIgnoreProtectedBoundary() {
        var start=new GroundRoute.Cell(0,0,0); Vec3 goal=new Vec3(2.5,3,.5);
        var isolated=Set.of(start,new GroundRoute.Cell(2,3,0));
        assertTrue(GroundRoute.find(start,goal,.1,100,isolated::contains,(a,b)->true).isEmpty());
        assertTrue(GroundRoute.find(start,new Vec3(3.5,0,.5),.1,100,c->c.y()==0 && c.z()==0 && c.x()>=0 && c.x()<=3,(a,b)->b.x()<2).isEmpty());
    }
    @Test void boundedSearchAndSweepRefusalFailClosed() {
        var start=new GroundRoute.Cell(0,0,0);
        assertTrue(GroundRoute.find(start,new Vec3(200,.0,0),.1,16,c->c.y()==0,(a,b)->true).isEmpty());
        assertTrue(GroundRoute.find(start,new Vec3(1.5,1,.5),.1,16,c->c.equals(new GroundRoute.Cell(1,1,0)),(a,b)->false).isEmpty());
    }
}
