package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class VillageBoundsTest {
    final VillageBounds bounds=new VillageBounds(-32,76,-32,32,86,32);
    @Test void inclusiveCellsButExclusiveFootprintEdgesAndNonFiniteAreRefused() {
        assertTrue(bounds.contains(new Vec3(-32,76,-32)));
        assertTrue(bounds.contains(new Vec3(32,86,32)));
        assertFalse(bounds.contains(new Vec3(33,78,0)));
        assertFalse(bounds.contains(new Vec3(0,75,0)));
        assertFalse(bounds.contains(new Vec3(0,87,0)));
        assertFalse(bounds.contains(new Vec3(Double.NaN,78,0)));
        assertFalse(bounds.contains(new Vec3(0,78,Double.POSITIVE_INFINITY)));
        assertFalse(bounds.contains(new Vec3(-32,78,0),.3));
        assertTrue(bounds.contains(new Vec3(-31.5,78,0),.3));
    }
    @Test void malformedOrUnboundedStaffConfigurationFailsClosed() {
        assertThrows(IllegalArgumentException.class,()->new VillageBounds(1,76,0,0,86,1));
        assertThrows(IllegalArgumentException.class,()->new VillageBounds(-10000,76,0,10000,86,1));
        assertThrows(IllegalArgumentException.class,()->new VillageBounds(0,-65,0,1,86,1));
    }
    @Test void groundTaskHonorsBoundsBusyDeadlineCancellationAndActualArrival() {
        long[] now={0};List<Result> results=new ArrayList<>();
        class Port implements BodyPort {
            Vec3 at=new Vec3(0,78,0); boolean stopped;
            public Vec3 position(){return at;}
            public void move(Vec3 to){fail("must never use flight");}
            public boolean walks(){return true;}
            public void navigate(Vec3 to,double r,long time,java.util.function.BooleanSupplier active){if(active.getAsBoolean())at=to;}
            public void stopNavigation(){stopped=true;}
            public boolean blocked(Vec3 at){return true;}
            public String ownerId(){return "";}
            public Vec3 ownerPosition(){return null;}
            public boolean canRoam(Vec3 to){return bounds.contains(to,.3);}
        }
        Port p=new Port();var runner=new TaskRunner(p,()->now[0],(task,pos)->{});
        var bad=new Action("bad","mc.goto","h_v",2,Map.of("x",33,"y",78,"z",0));
        runner.submit(bad,results::add);assertEquals("not_in_claim",results.getLast().code());
        var a=new Action("walk","mc.goto","h_v",2,Map.of("x",6,"y",78,"z",0));
        runner.submit(a,results::add);runner.submit(a,results::add);assertEquals("busy",results.getLast().code());
        runner.tick();assertEquals("arrived",results.getLast().code());assertEquals(6,p.position().x());assertTrue(p.stopped);
        p.at=new Vec3(0,78,0);runner.submit(a,results::add);now[0]=2000;runner.tick();
        assertEquals("timed_out",results.getLast().status());assertEquals(0,p.position().x());
        for(String reason:List.of("disconnected","killed","body_gone")) {
            runner.submit(a,results::add);runner.cancel(reason);runner.tick();assertEquals(reason,results.getLast().code());assertEquals(0,p.position().x());
        }
    }
    @Test void ambientAdmissionIsGlobalAndPerVillagerAndCannotResetWithASession() {
        long[] now={0};var limits=new ActionLimits(4,1,()->now[0]);
        var a=new Action("one","villager.say_local","h_v",1,Map.of("text","Hello."));
        assertNull(limits.admit(a));assertEquals("rate_limited",limits.admit(a).code());
        for(int i=0;i<3;i++) assertNull(limits.admit(new Action("a"+i,a.op(),"h_"+i,1,a.args())));
        assertEquals("rate_limited",limits.admit(new Action("five",a.op(),"h_new",1,a.args())).code());
        now[0]=1000;assertNull(limits.admit(a));
    }
}
