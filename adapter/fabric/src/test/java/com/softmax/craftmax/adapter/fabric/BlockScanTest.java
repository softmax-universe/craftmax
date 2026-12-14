package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.Vec3;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class BlockScanTest {
    @Test void opaqueWorldHasHardRaycastBudgetEvenWithNoResults() {
        int[] reads={0}, rays={0};
        var result=BlockScan.scan(new Vec3(.2,64,.7),Integer.MAX_VALUE,Integer.MAX_VALUE,
            c->{reads[0]++;return c;},c->{rays[0]++;return false;});
        assertTrue(result.isEmpty()); assertEquals(256,rays[0]);
        assertTrue(reads[0]<=257);
    }
    @Test void nearestFirstBeforeTruncationIncludingNegativeFractionalOrigin() {
        Vec3 at=new Vec3(-.1,64.2,-.7);
        var result=BlockScan.scan(at,16,Integer.MAX_VALUE,c->c,c->true);
        assertEquals(256,result.size());
        for(int i=1;i<result.size();i++) assertTrue(
            result.get(i-1).distanceSquared(at)<=result.get(i).distanceSquared(at));
        assertEquals(new BlockScan.Cell(-1,64,-1),result.getFirst());
        assertEquals(result.subList(0,3),BlockScan.scan(at,16,3,c->c,c->true));
    }
    @Test void queryRetainsDistantSparseBlocksWhileStateRemainsBounded() {
        Vec3 at=new Vec3(.5,.5,.5);
        var distant=new BlockScan.Cell(12,0,0);
        assertEquals(java.util.List.of(distant),BlockScan.scan(at,16,256,
            c->c.equals(distant)?c:null,c->true));
        assertTrue(BlockScan.scan(at,BlockScan.RADIUS,BlockScan.MAX_BLOCKS,
            c->c.equals(distant)?c:null,c->true).isEmpty());
        assertEquals(128,BlockScan.scan(at,BlockScan.RADIUS,BlockScan.MAX_BLOCKS,c->c,c->true).size());
    }
    @Test void radiusEmptyAndUnavailableCandidatesDoNotRaycast() {
        int[] rays={0};
        assertTrue(BlockScan.scan(new Vec3(0,0,0),8,0,c->c,c->{fail();return true;}).isEmpty());
        assertTrue(BlockScan.scan(new Vec3(0,0,0),8,128,c->null,c->{rays[0]++;return true;}).isEmpty());
        assertEquals(0,rays[0]);
        for(var c:BlockScan.scan(new Vec3(.5,.5,.5),2,128,c->c,c->true))
            assertTrue(c.distanceSquared(new Vec3(.5,.5,.5))<=4);
    }
}
