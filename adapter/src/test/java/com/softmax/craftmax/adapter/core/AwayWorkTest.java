package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;

class AwayWorkTest {
    long now;
    AwayWork policy(boolean on) { return new AwayWork(on, true, 1000, 2, () -> now); }
    @Test void offStopsAtDisconnectAndReturnRestoresAdmission() {
        var p=policy(false); assertNull(p.admit()); p.left(true);
        assertEquals("owner_away",p.runningRefusal()); assertEquals("owner_away",p.admit());
        assertFalse(p.keepLoaded(true)); p.returned(); assertNull(p.admit()); assertTrue(p.keepLoaded(false));
    }
    @Test void lastAdmittedActionFinishesButNoThirdActionOrIdleTicket() {
        var p=policy(true); p.left(false);
        assertNull(p.admit()); assertNull(p.admit()); assertNull(p.runningRefusal());
        assertTrue(p.keepLoaded(true)); assertFalse(p.keepLoaded(false)); assertEquals("away_cap",p.admit());
    }
    @Test void inFlightActionIsChargedAtDisconnectExactlyOnce() {
        var p=policy(true); p.left(true); p.left(true);
        assertNull(p.admit()); assertEquals("away_cap",p.admit());
    }
    @Test void timeBoundaryFencesLastActionDespiteRemainingActionBudget() {
        var p=policy(true); p.left(true); now=999; assertNull(p.runningRefusal());
        now=1000; assertEquals("away_cap",p.runningRefusal()); assertFalse(p.keepLoaded(true));
    }
    @Test void togglingAndConnectorReplacementCannotRefillEpisode() {
        var p=policy(true); p.left(false); p.admit(); p.admit();
        p.setting(false); assertEquals("owner_away",p.admit()); p.setting(true);
        assertEquals("away_cap",p.admit()); p.returned(); p.left(false); assertNull(p.admit());
    }
    @Test void timeIsNotResetByToggleOrRepeatedLeave() {
        var p=policy(true); p.left(false); now=900; p.setting(false); p.setting(true); p.left(false);
        now=1000; assertEquals("away_cap",p.admit());
    }
    @Test void offlineRecoveryFailsClosedUntilReturn() {
        var p=new AwayWork(true,false,1000,2,()->now);
        assertEquals("away_cap",p.admit()); assertFalse(p.keepLoaded(false));
        p.returned();p.left(false);assertNull(p.admit());
    }
    @Test void observationsPreserveBudgetAndAllAdmissionRefusals() {
        var p=policy(true);p.left(true); // one of two physical actions remains
        assertNull(p.admitObservation());assertNull(p.admitObservation());assertNull(p.admit());
        assertEquals("away_cap",p.admitObservation());assertEquals("away_cap",p.admit());
        p.returned();p.left(false);p.setting(false);assertEquals("owner_away",p.admitObservation());
        p.setting(true);now=1000;assertEquals("away_cap",p.admitObservation());
        assertEquals("away_cap",new AwayWork(true,false,1000,2,()->0L).admitObservation());
    }
    @Test void invalidCapsFailClosed() {
        assertThrows(IllegalArgumentException.class,()->new AwayWork(true,true,0,2,()->now));
        assertThrows(IllegalArgumentException.class,()->new AwayWork(true,true,1000,0,()->now));
    }
    @Test void offAndTimeCapFenceRealRunnerBeforeBlockMutation() {
        for(boolean on:List.of(false,true)) {
            var p=policy(on);
            var w=new BlockWorkTest.World() { public String workRefusal(){return p.runningRefusal();} };
            w.submit("dig","mc.dig",10); w.tick(500); p.left(true); now=on?1000:0; w.tick(750); w.tick(2000);
            assertEquals(0,w.changes);assertEquals(1,w.results.size());
            assertEquals(on?"away_cap":"owner_away",w.results.getFirst().code());
            assertEquals("cancelled",w.results.getFirst().status());
        }
    }
    @Test void ownerReturnMidTaskDoesNotCancelOrRestartWork() {
        var p=policy(true);
        var w=new BlockWorkTest.World() { public String workRefusal(){return p.runningRefusal();} };
        w.submit("dig","mc.dig",10); w.tick(500); p.left(true); p.returned(); now=2000;w.tick(750);
        assertEquals(1,w.changes);assertEquals("broken",w.results.getFirst().code());
    }
    @Test void capExpiryInsideProtectionCallbackCannotCommitOrFinishTwice() {
        var p=policy(true);
        var w=new BlockWorkTest.World() {
            public String workRefusal(){return p.runningRefusal();}
            public Result commit(Action a,String original,BooleanSupplier active){now=1000;AwayWorkTest.this.now=1000;return super.commit(a,original,active);}
        };
        w.submit("dig","mc.dig",10);p.left(true);w.tick(750);w.tick(5000);
        assertEquals(0,w.changes);assertEquals(1,w.results.size());assertEquals("away_cap",w.results.getFirst().code());
    }
    @Test void awayPolicyIsRecheckedInsideWalkerNavigation() {
        for (boolean on : List.of(false, true)) {
            var p = policy(on); List<Result> results = new ArrayList<>(); int[] stepsTaken = {0};
            var w = new TaskRunnerTest.World() {
                public String workRefusal() { return p.runningRefusal(); }
                public boolean walks() { return true; }
                public void navigate(Vec3 target, double radius, long tick, BooleanSupplier active) {
                    p.left(true); now = on ? 1000 : 0;
                    if (active.getAsBoolean()) stepsTaken[0]++;
                }
            };
            now = 0;
            var r = new TaskRunner(w, () -> now, (id, pos) -> {});
            r.submit(new Action("walk", "mc.goto", "h_1", 10,
                Map.of("x", 5, "y", 0, "z", 0, "radius", 0.5)), results::add);
            r.tick(); r.tick();
            assertEquals(0, stepsTaken[0]); assertEquals(1, results.size());
            assertEquals("cancelled", results.getFirst().status());
            assertEquals(on ? "away_cap" : "owner_away", results.getFirst().code());
        }
    }
    @Test void ownerAwayInsideContainerCallbackFencesCommit() {
        var p=policy(false);List<Result> results=new ArrayList<>();int[] changes={0};
        var w=new TaskRunnerTest.World() {
            public String workRefusal(){return p.runningRefusal();}
            public ContainerWork.Port containers(){return new ContainerWork.Port(){
                public String check(Action a){return null;}
                public Result commit(Action a,BooleanSupplier active){p.left(true);if(active.getAsBoolean())changes[0]++;return new Result("done","picked_up","",Map.of());}
            };}
        };
        var r=new TaskRunner(w,()->now,(id,pos)->{});
        r.submit(new Action("pickup","mc.pickup","h_1",10,Map.of()),results::add);r.tick();r.tick();
        assertEquals(0,changes[0]);assertEquals(1,results.size());assertEquals("owner_away",results.getFirst().code());
    }
}
