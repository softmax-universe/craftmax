package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.nio.file.Path;
import java.util.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Native rotation writer coverage on mocked server ports, not physical conformance. */
class FabricFlightOrientationTest {
    @TempDir Path dir;
    NativePortTest f;
    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception {
        f=new NativePortTest(); f.dir=dir; f.setup();
        f.runtime.bodies.put(f.body.helper.id(),f.body);
        when(f.entity.getX()).thenReturn(10.0);
        when(f.entity.getY()).thenReturn(64.0);
        when(f.entity.getZ()).thenReturn(20.0);
        doReturn(false).when(f.body).blocked(any());
        clearInvocations(f.entity);
    }
    @AfterEach void cleanup() throws Exception { f.cleanup(); }

    private void rotations(float yaw,float pitch) {
        verify(f.entity).setYRot(yaw);
        verify(f.entity).setYHeadRot(yaw);
        verify(f.entity).setYBodyRot(yaw);
        verify(f.entity).setXRot(pitch);
    }
    @Test void cardinalFlightWritesForwardEntityHeadAndBodyYaw() {
        for (double[] step:new double[][]{{1,0,-90},{-1,0,90},{0,1,0},{0,-1,-180}}) {
            clearInvocations(f.entity);
            Vec3 to=new Vec3(10+step[0],64,20+step[1]);
            f.body.move(to);
            float yaw=(float)Math.toDegrees(Math.atan2(-step[0],step[1]));
            assertEquals(step[2],yaw,0.001);
            verify(f.entity).snapTo(to.x(),to.y(),to.z(),yaw,-0f);
            rotations(yaw,-0f);
        }
    }
    @Test void ascentAndDescentClampPitch() {
        for (int dy:new int[]{10,-10}) {
            clearInvocations(f.entity);
            f.body.move(new Vec3(11,64+dy,20));
            rotations(-90f,dy>0?-35f:35f);
        }
    }
    @Test void verticalAndStationaryStepsPreserveOrientation() {
        for (int dy:new int[]{0,1}) {
            f.body.move(new Vec3(10,64+dy,20));
            verify(f.entity).snapTo(10,64+dy,20);
        }
        verify(f.entity,never()).setYRot(anyFloat());
        verify(f.entity,never()).setYHeadRot(anyFloat());
        verify(f.entity,never()).setYBodyRot(anyFloat());
        verify(f.entity,never()).setXRot(anyFloat());
    }
    @Test void refusedOrRevokedMoveDoesNotRotate() {
        doReturn(true).when(f.body).blocked(any());
        f.body.move(new Vec3(11,64,20));
        doReturn(false).when(f.body).blocked(any());
        f.runtime.bodies.clear();
        f.body.move(new Vec3(11,64,20));
        verify(f.entity,never()).setYRot(anyFloat());
        verify(f.entity,never()).setYHeadRot(anyFloat());
        verify(f.entity,never()).setYBodyRot(anyFloat());
        verify(f.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble(),anyFloat(),anyFloat());
    }
    @Test void ownerGotoAndFollowFaceOwnerEvenWhenAlreadyInsideArrivalRadius() {
        for (String op:List.of("mc.goto","mc.follow")) {
            for (boolean explicit:List.of(false,true)) {
                clearInvocations(f.entity);
                doReturn(new Vec3(11,64,20)).when(f.body).ownerPosition();
                doReturn(true).when(f.body).canRoam(any());
                Map<String,Object> args=new HashMap<>(Map.of("r",2,"dist",2,"seconds",10));
                if(explicit) args.put("player",f.body.ownerId());
                var results=new ArrayList<Result>();
                var runner=new TaskRunner(f.body,()->0L,(id,pos)->{});
                runner.submit(new Action("arrival",op,f.body.helper.id(),20,args),results::add);
                runner.tick();
                rotations(-90f,0);
                assertEquals(op.equals("mc.goto")?1:0,results.size());
            }
        }
    }
    @Test void finalFlightStepSettlesFacingOwnerInsteadOfClimbPitch() {
        doReturn(new Vec3(10.3,64.3,20)).when(f.body).ownerPosition();
        doReturn(true).when(f.body).canRoam(any());
        doAnswer(i->{
            Vec3 to=i.getArgument(0);
            when(f.entity.getX()).thenReturn(to.x());
            when(f.entity.getY()).thenReturn(to.y());
            when(f.entity.getZ()).thenReturn(to.z());
            return null;
        }).when(f.body).move(any());
        var results=new ArrayList<Result>();
        var runner=new TaskRunner(f.body,()->0L,(id,pos)->{});
        runner.submit(new Action("last-step","mc.goto",f.body.helper.id(),20,Map.of("r",0.1)),results::add);
        runner.tick();
        rotations(-90f,0);
        assertEquals("arrived",results.getFirst().code());
    }
    @Test void coordinateArrivalDoesNotTurnTowardOwner() {
        doReturn(true).when(f.body).canRoam(any());
        var runner=new TaskRunner(f.body,()->0L,(id,pos)->{});
        runner.submit(new Action("coordinates","mc.goto",f.body.helper.id(),20,
            Map.of("x",11,"y",64,"z",20,"r",2)),r->{});
        runner.tick();
        verify(f.entity,never()).setYRot(anyFloat());
    }
    @Test void arrivalUsesShortestYawAcrossSeamAndRespectsRevocation() {
        when(f.entity.getYRot()).thenReturn(179f);
        double angle=Math.toRadians(-179);
        f.body.faceTravelTarget(new Vec3(10-Math.sin(angle),64,20+Math.cos(angle)),()->true);
        rotations(181f,0);
        clearInvocations(f.entity);
        f.body.faceTravelTarget(new Vec3(11,64,20),()->false);
        f.runtime.bodies.clear();
        f.body.faceTravelTarget(new Vec3(11,64,20),()->true);
        verify(f.entity,never()).setYRot(anyFloat());
    }
}
