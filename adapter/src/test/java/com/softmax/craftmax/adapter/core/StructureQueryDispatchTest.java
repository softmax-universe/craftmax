package com.softmax.craftmax.adapter.core;

import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class StructureQueryDispatchTest {
    @Test void forwardsArgsAndUsesFreshOwnerSeedWithoutReplacingActiveTask() {
        var port=mock(BlockWork.Port.class);var body=mock(BodyPort.class);
        when(body.blocks()).thenReturn(port);when(body.position()).thenReturn(new Vec3(0,65,0));
        when(body.canRoam(any())).thenReturn(true);
        var pointed=Map.of("x",5,"y",66,"z",7,"block","minecraft:stone_bricks");
        when(body.ownerSnapshot()).thenReturn(Map.of("looking_at",pointed));
        when(port.query(eq("structure"),anyMap())).thenReturn(Map.of("what","structure"));
        var runner=new TaskRunner(body,()->0,(id,pos)->{});var results=new ArrayList<Result>();
        runner.submit(new Action("go","mc.goto","h_1",10,Map.of("x",10,"y",65,"z",0)),results::add);
        runner.submit(new Action("q","mc.query","h_1",10,Map.of("what","structure","floor_y",64)),results::add);
        verify(port).query("structure",Map.of("what","structure","floor_y",64,"seed",Map.of("x",5,"y",66,"z",7)));
        assertEquals("go",runner.activeId());assertEquals("queried",results.getFirst().code());
    }
    @Test void explicitSeedAndDelegationNeverReadPrivateOwnerPose() {
        var port=mock(BlockWork.Port.class);var body=mock(BodyPort.class);when(body.blocks()).thenReturn(port);
        when(port.query(eq("structure"),anyMap())).thenReturn(Map.of("what","structure"));
        var runner=new TaskRunner(body,()->0,(id,pos)->{});
        var explicit=Map.<String,Object>of("what","structure","seed",Map.of("x",1,"y",65,"z",0),"floor_y",64);
        runner.submit(new Action("explicit","mc.query","h_1",10,explicit),r->{});
        verify(port).query("structure",explicit);
        var delegated=Map.<String,Object>of("what","structure");
        runner.submit(new Action("delegated","mc.query","h_1",10,delegated,Map.of("id","delegate")),r->{});
        verify(port).query("structure",delegated);verify(body,never()).ownerSnapshot();
    }
    @Test void missingPointingFallsBackToPortNearestSeed() {
        var port=mock(BlockWork.Port.class);var body=mock(BodyPort.class);when(body.blocks()).thenReturn(port);
        when(port.query(eq("structure"),anyMap())).thenReturn(Map.of());
        var args=Map.<String,Object>of("what","structure","floor_y",64);
        new TaskRunner(body,()->0,(id,pos)->{}).submit(new Action("q","mc.query","h_1",10,args),r->{});
        verify(port).query("structure",args);
    }
}
