package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class TaskRunnerTest {
    static class World implements BodyPort {
        Vec3 pos = new Vec3(0,80,0), owner = new Vec3(10,80,0);
        boolean blocked, refuse, allowed = true;
        int moves;
        public Vec3 position() { return pos; }
        public void move(Vec3 p) { if (!refuse) pos = p; moves++; }
        public boolean blocked(Vec3 p) { return blocked; }
        public String ownerId() { return "p_owner"; }
        public Vec3 ownerPosition() { return owner; }
        public boolean canRoam(Vec3 p) { return allowed; }
    }
    final World world = new World();
    long now;
    final List<String> stuck = new ArrayList<>();
    final List<Result> results = new ArrayList<>();
    final TaskRunner runner = new TaskRunner(world, () -> now, (id, pos) -> stuck.add(id));
    Action go(String id, int deadline) { return new Action(id,"mc.goto","h_1",deadline,Map.of("x",10,"y",80,"z",0)); }
    void tick(int n) { for (int i=0;i<n;i++) { now += 50; runner.tick(); } }
    @Test void supersededHostAuthorityCancelsWithoutMovementOrOldExecutorRevival() {
        for (String change : List.of("owner", "claim", "session")) {
            Object[] stamp={List.of("owner", "claim", "session")};
            java.util.function.BooleanSupplier[] captured={null};
            World host=new World() {
                public Object authorityToken() { return stamp[0]; }
                public boolean walks() { return true; }
                public void navigate(Vec3 p,double r,long at,java.util.function.BooleanSupplier active) { captured[0]=active; }
            };
            var r=new TaskRunner(host,()->now,(id,pos)->{});
            r.submit(go(change,5),results::add); r.tick();
            var old=captured[0]; assertTrue(old.getAsBoolean());
            stamp[0]=List.of(change, "replacement");
            assertFalse(old.getAsBoolean()); r.tick();
            assertEquals("authority_revoked",results.getLast().code()); assertNull(r.activeId());
            r.submit(go("fresh",5),results::add); r.tick();
            assertTrue(captured[0].getAsBoolean()); assertFalse(old.getAsBoolean());
            assertEquals(0,host.moves);
        }
    }
    @Test void entityAndClaimAreReadAgainInsideMovementEffectCallback() {
        for (boolean removeEntity : List.of(false,true)) {
            Vec3[] target={new Vec3(10,80,0)};
            World host=new World() {
                public Vec3 targetPosition(String id) { return target[0]; }
                public void move(Vec3 p,java.util.function.BooleanSupplier active) {
                    if(removeEntity) target[0]=null; else allowed=false;
                    if(active.getAsBoolean()) super.move(p);
                }
            };
            var r=new TaskRunner(host,()->now,(id,pos)->{});
            r.submit(new Action("entity","mc.goto","h_1",5,Map.of("entity","e_cow")),results::add);
            r.tick(); r.tick();
            assertEquals(0,host.moves); assertEquals("failed",results.getLast().status());
        }
    }
    @Test void liveBlockChunkAndInventoryRefusalsSupersedeAdmittedSnapshot() {
        // Grid port proof only: none of these fixtures is physical Paper.
        for(String gate:List.of("chunk_unloaded","not_in_claim","no_item","inventory_full")) {
            var host=new BlockWorkTest.World();
            host.submit("dig","mc.dig",5); host.denied=gate; host.tick(800);
            assertEquals(0,host.changes); assertEquals(0,host.count);
            assertEquals("interrupted",host.results.getFirst().code());
        }
    }
    @Test void inventoryEffectCallbackCannotUseSupersededAuthority() {
        Object[] stamp={"session-1"}; int[] writes={0};
        World host=new World() {
            public Object authorityToken() { return stamp[0]; }
            public ContainerWork.Port containers() { return new ContainerWork.Port() {
                public String check(Action a) { return null; }
                public Result commit(Action a,java.util.function.BooleanSupplier active) {
                    stamp[0]="session-2";
                    if(active.getAsBoolean()) writes[0]++;
                    return Result.rejected("interrupted","");
                }
            }; }
        };
        var r=new TaskRunner(host,()->now,(id,pos)->{});
        r.submit(new Action("take","mc.take","h_1",5,Map.of()),results::add); r.tick(); r.tick();
        assertEquals(0,writes[0]); assertEquals(1,results.size());
        assertEquals("authority_revoked",results.getFirst().code()); assertNull(r.activeId());
    }
    @Test void targetResolutionRevocationCannotAuthorizeItsOwnStaleMovement() {
        Object[] stamp={"before"}; boolean[] revoke={false};
        World host=new World() {
            public Object authorityToken() { return stamp[0]; }
            public Vec3 targetPosition(String id) { if(revoke[0]) stamp[0]="after"; return new Vec3(10,80,0); }
            public void move(Vec3 p,java.util.function.BooleanSupplier active) {
                revoke[0]=true;
                if(active.getAsBoolean()) super.move(p);
            }
        };
        var r=new TaskRunner(host,()->now,(id,pos)->{});
        r.submit(new Action("cow","mc.goto","h_1",5,Map.of("entity","e_cow")),results::add);
        r.tick(); r.tick();
        assertEquals(0,host.moves); assertEquals(1,results.size());
        assertEquals("authority_revoked",results.getFirst().code());
    }
    @Test void reflexCallbackCannotAuthorizeRevokedTaskOrIdleStamp() {
        for(boolean working:List.of(false,true)) {
            Object[] stamp={"before"}; int[] effects={0};
            World host=new World() {
                public Object authorityToken() { return stamp[0]; }
                public String reflex() { stamp[0]="after"; return "lava"; }
                public void reflexStep(String reason,long at,java.util.function.BooleanSupplier active) {
                    if(active.getAsBoolean()) effects[0]++;
                }
            };
            var r=new TaskRunner(host,()->now,(id,pos)->{});
            if(working) r.submit(go("go",5),results::add);
            r.tick(); assertEquals(0,effects[0]);
            r.tick();
            if(working) { assertEquals("authority_revoked",results.getLast().code()); r.tick(); }
            assertEquals(1,effects[0]); // fresh idle self-preservation remains available
        }
    }
    @Test void idleCancelOnlyStopsNavigationWhenAReflexOwnsIt() {
        int[] stops = {0}; String[] hazard = {null};
        World body = new World() {
            public void stopNavigation() { stops[0]++; }
            public String reflex() { return hazard[0]; }
        };
        TaskRunner idle = new TaskRunner(body, () -> now, (id, pos) -> {});
        idle.cancel("body_gone");
        assertEquals(0, stops[0]);
        hazard[0] = "lava"; idle.tick();
        int before = stops[0];
        idle.cancel("stopped");
        assertEquals(before + 1, stops[0]);
        assertFalse(idle.suspended());
        idle.cancel("stopped");
        assertEquals(before + 1, stops[0]);
    }
    @Test void synchronousBorderCancellationDuringMoveCannotFinishAgain() {
        TaskRunner[] ref = new TaskRunner[1];
        World border = new World() {
            public void move(Vec3 p) { super.move(p); ref[0].cancel("crossing"); }
        };
        border.pos = new Vec3(8.9,80,0);
        ref[0] = new TaskRunner(border, () -> now, (id,pos) -> fail("no stuck after departure"));
        ref[0].submit(go("border",5), results::add);
        ref[0].tick(); ref[0].tick();
        assertEquals(1, results.size());
        assertEquals("cancelled", results.getFirst().status());
        assertEquals("crossing", results.getFirst().code());
        assertNull(ref[0].activeId());
    }
    @Test void walkingNavigationUsesGenerationAndDeadlineFencesAndStopsHost() {
        TaskRunner[] ref=new TaskRunner[1];
        java.util.function.BooleanSupplier[] captured=new java.util.function.BooleanSupplier[1];
        int[] stopped={0},steps={0};
        World walker=new World() {
            public boolean walks() { return true; }
            public void navigate(Vec3 target,double radius,long at,java.util.function.BooleanSupplier active) {
                assertTrue(active.getAsBoolean()); captured[0]=active; steps[0]++;
            }
            public void stopNavigation() { stopped[0]++; }
        };
        ref[0]=new TaskRunner(walker,()->now,(id,pos)->{});
        ref[0].submit(go("walk",1),results::add); ref[0].tick();
        assertEquals(0,walker.moves); assertEquals(1,steps[0]);
        now=1000; assertFalse(captured[0].getAsBoolean()); ref[0].tick();
        assertEquals("deadline",results.getLast().code()); assertEquals(1,stopped[0]);
        now=1001; ref[0].submit(go("next",5),results::add); ref[0].tick();
        var previous=captured[0]; ref[0].cancel("killed"); assertFalse(previous.getAsBoolean());
        ref[0].tick(); assertEquals(2,steps[0]); assertEquals(2,stopped[0]);
    }
    @Test void reflexPausesDeadlineResumesLiveTargetAndNeverRenewsOldExecutor() {
        String[] hazard={null};
        java.util.function.BooleanSupplier[] old={null};
        World host=new World() {
            public boolean walks(){return true;}
            public String reflex(){return hazard[0];}
            public void navigate(Vec3 target,double radius,long time,java.util.function.BooleanSupplier active){old[0]=active;}
            public void reflexStep(String reason,long time,java.util.function.BooleanSupplier active){assertTrue(active.getAsBoolean());}
        };
        var r=new TaskRunner(host,()->now,(id,pos)->{});
        r.submit(go("a",1),results::add); r.tick(); var stale=old[0];
        long token=r.movementOwner(); now=100; hazard[0]="drowning"; r.tick();
        assertTrue(r.suspended()); assertFalse(stale.getAsBoolean()); assertFalse(r.ownsMovement(token));
        now=5100; r.tick(); assertTrue(results.isEmpty());
        hazard[0]=null; host.owner=new Vec3(30,80,0); r.tick();
        assertFalse(r.suspended()); assertTrue(old[0].getAsBoolean()); assertFalse(stale.getAsBoolean());
        now=5999; r.tick(); assertTrue(results.isEmpty());
        now=6000; r.tick(); assertEquals("deadline",results.getFirst().code());
    }
    @Test void stoppedSuspendedActCannotResumeAfterReplacement() {
        String[] hazard={"lava"};
        World host=new World(){public String reflex(){return hazard[0];}};
        var r=new TaskRunner(host,()->now,(id,pos)->{});
        r.submit(go("a",1),results::add); r.tick(); r.cancel("stopped");
        hazard[0]=null; r.submit(go("b",5),results::add); r.tick();
        assertEquals(1,results.size()); assertEquals("cancelled",results.getFirst().status()); assertEquals("b",r.activeId());
    }
    @Test void walkerUses32BlockLegsAndAllFiveRecoveryRungs() {
        var goals=new ArrayList<Vec3>(); var rungs=new ArrayList<String>();
        World host=new World(){
            public boolean walks(){return true;}
            public void navigate(Vec3 target,double radius,long time,java.util.function.BooleanSupplier active){goals.add(target);}
            public void recoverNavigation(String rung,Vec3 target,long time,java.util.function.BooleanSupplier active){assertTrue(active.getAsBoolean());rungs.add(rung);}
        };
        var r=new TaskRunner(host,()->now,(id,pos)->{});
        r.submit(new Action("far","mc.goto","h_1",60,Map.of("x",100,"y",80,"z",0)),results::add);
        r.tick(); assertEquals(new Vec3(32,80,0),goals.getFirst());
        for(int i=1;i<=5;i++){now+=3000;r.tick();if(r.suspended()){now+=800;r.tick();}}
        assertEquals(List.of("repath","unstick","dig","tower","altApproach"),rungs);
        now=18000;r.tick();now=21000;r.tick();assertEquals("stuck",results.getFirst().code());
    }
    @Test void freshTaskDoesNotInheritIdleHazardAgeAndExhaustionUsesWireCode() {
        World host=new World(){public String reflex(){return "lava";}};
        var r=new TaskRunner(host,()->now,(id,pos)->{});
        r.tick(); now=13000;
        r.submit(go("fresh",60),results::add); r.tick();
        assertTrue(results.isEmpty());
        now=24999; r.tick(); assertTrue(results.isEmpty());
        now=25000; r.tick();
        assertEquals(1,results.size()); assertEquals("failed",results.getFirst().status());
        assertEquals("interrupted",results.getFirst().code());
    }
    @Test void obstructedOrUnreachableIntermediateLegFallsBackToActualGoal() {
        var goals=new ArrayList<Vec3>();
        World host=new World(){
            public boolean walks(){return true;}
            public boolean blocked(Vec3 p){return p.x()==32;}
            public void navigate(Vec3 p,double radius,long at,java.util.function.BooleanSupplier active){goals.add(p);}
        };
        var r=new TaskRunner(host,()->now,(id,pos)->{});
        r.submit(new Action("far","mc.goto","h_1",60,Map.of("x",100,"y",80,"z",0)),results::add);
        r.tick(); assertEquals(new Vec3(100,80,0),goals.getLast());
        // An apparently open but unreachable waypoint also yields on the first repath.
        goals.clear(); host=new World(){
            public boolean walks(){return true;}
            public void navigate(Vec3 p,double radius,long at,java.util.function.BooleanSupplier active){goals.add(p);}
        };
        r=new TaskRunner(host,()->now,(id,pos)->{});
        r.submit(new Action("far","mc.goto","h_1",60,Map.of("x",100,"y",80,"z",0)),results::add);
        r.tick(); assertEquals(new Vec3(32,80,0),goals.getLast());
        now=3000; r.tick(); now=3050; r.tick();
        assertEquals(new Vec3(100,80,0),goals.getLast()); assertTrue(results.isEmpty());
    }
    @Test void arrivesOnceAndHolds() {
        runner.submit(go("a",5),results::add); tick(100);
        assertEquals(1,results.size()); assertEquals("arrived",results.getFirst().code());
        assertTrue(world.pos.distance(new Vec3(10,80,0)) <= 1); assertNull(runner.activeId());
    }
    @Test void secondTaskIsBusyButStopIsInstantAndEachFinishesOnce() {
        runner.submit(go("a",5),results::add); runner.submit(go("b",5),results::add);
        assertEquals("busy",results.getFirst().code());
        runner.submit(new Action("s","mc.stop","h_1",5,Map.of()),results::add); tick(100);
        assertEquals(3,results.size()); assertEquals("cancelled",results.get(1).status());
        assertEquals("a",results.get(2).evidence().get("cancelled"));
    }
    @Test void idleStopHasNullCancelledId() {
        runner.submit(new Action("s","mc.stop","h_1",5,Map.of()),results::add);
        assertTrue(results.getFirst().evidence().containsKey("cancelled"));
        assertNull(results.getFirst().evidence().get("cancelled"));
    }
    @Test void deadlineUsesClockNotTicksAndCannotMoveAfterExpiry() {
        runner.submit(go("a",1),results::add); now=1000; runner.tick(); tick(50);
        assertEquals("timed_out",results.getFirst().status()); assertEquals(0,world.moves);
    }
    @Test void stuckIsANotificationNotAFinalResultAndCanRecover() {
        world.blocked=true; runner.submit(go("a",10),results::add); tick(70);
        assertEquals(List.of("a"),stuck); assertTrue(results.isEmpty());
        world.blocked=false; tick(50);
        assertEquals("arrived",results.getFirst().code());
    }
    @Test void followsAnyLiveTargetAndFailsWhenItDisappears() {
        Vec3[] target={new Vec3(12,80,0)};
        World host=new World() { public Vec3 targetPosition(String id) { return target[0]; } };
        var r=new TaskRunner(host,()->now,(id,pos)->{});
        r.submit(new Action("entity","mc.follow","h_1",5,Map.of("entity","e_cow","dist",2,"seconds",5)),results::add);
        for(int i=0;i<30;i++){now+=50;r.tick();}
        assertTrue(host.pos.distance(target[0])<=2);
        target[0]=new Vec3(20,80,0);
        for(int i=0;i<30;i++){now+=50;r.tick();}
        assertTrue(host.pos.distance(target[0])<=2);
        target[0]=null;r.tick();
        assertEquals("interrupted",results.getFirst().code());
    }
    @Test void creativeWalkerNeverTeleportsToAnUnsupportedDistantTarget() {
        World host=new World(){ public boolean fastTravel(){return true;} public boolean walks(){return true;} };
        var r=new TaskRunner(host,()->now,(id,pos)->{});
        r.submit(new Action("far-walk","mc.goto","h_1",5,Map.of("x",10000,"y",200,"z",10000)),results::add);
        r.tick(); assertEquals(0,host.moves); assertTrue(results.isEmpty());
    }
    @Test void creativeLongRangeGotoUsesOneActionAndStillChecksRoam() {
        World host=new World(){ public boolean fastTravel(){return true;} };
        var r=new TaskRunner(host,()->now,(id,pos)->{});
        r.submit(new Action("far","mc.goto","h_1",5,Map.of("x",10000,"y",80,"z",10000)),results::add);
        r.tick();
        assertEquals("arrived",results.getFirst().code());
        assertTrue(host.pos.distance(new Vec3(10000,80,10000))<=1);
        host.allowed=false;
        r.submit(new Action("denied","mc.goto","h_1",5,Map.of("x",20000,"y",80,"z",20000)),results::add);
        assertEquals("not_in_claim",results.getLast().code());
    }
    @Test void followTracksAMovingOwnerAndCompletesAtEqualDeadline() {
        runner.submit(new Action("f","mc.follow","h_1",3,Map.of("player","p_owner","dist",2,"seconds",3)),results::add);
        tick(25); world.owner=new Vec3(15,80,0); tick(35);
        assertTrue(world.pos.distance(world.owner)<=2);
        assertEquals("done",results.getFirst().status()); assertEquals("deadline_reached",results.getFirst().code());
    }
    @Test void omittedFollowTracksTheBodyOwnerAndCompletesAtDuration() {
        runner.submit(new Action("implicit-follow","mc.follow","h_1",3,Map.of("dist",2,"seconds",3)),results::add);
        tick(25); world.owner=new Vec3(15,80,0); tick(35);
        assertTrue(world.pos.distance(world.owner)<=2);
        assertEquals(1,results.size());
        assertEquals("done",results.getFirst().status());
        assertEquals("deadline_reached",results.getFirst().code());
    }
    @Test void omittedGotoArrivesAtTheBodyOwnerIncludingFarOwnerCatchUp() {
        world.owner=new Vec3(60,80,0);
        runner.submit(new Action("implicit-goto","mc.goto","h_1",5,Map.of("r",2)),results::add);
        tick(2);
        assertEquals(1,results.size());
        assertEquals("arrived",results.getFirst().code());
        assertTrue(world.pos.distance(world.owner)<=2);
    }
    @Test void onlyFullyOmittedCoordinatesDefaultGotoToOwner() {
        assertTrue(TaskRunner.targetsOwner(new Action("g","mc.goto","h_1",5,Map.of())));
        for (String coordinate:List.of("x","y","z"))
            assertFalse(TaskRunner.targetsOwner(new Action("g","mc.goto","h_1",5,Map.of(coordinate,0))));
        assertFalse(TaskRunner.targetsOwner(go("g",5)));
        assertFalse(TaskRunner.targetsOwner(new Action("q","mc.query","h_1",5,Map.of("what","inventory"))));
    }
    @Test void implicitOwnerMovementStillRequiresOnlineOwnerAndRoamPermission() {
        for(String op:List.of("mc.follow","mc.goto")) {
            var args=op.equals("mc.follow")?Map.<String,Object>of("seconds",3):Map.<String,Object>of();
            world.owner=null;
            runner.submit(new Action(op,op,"h_1",5,args),results::add);
            assertEquals("rejected",results.getLast().status());
            assertEquals("no_owner_online",results.getLast().code());
            var explicit=new HashMap<String,Object>(args); explicit.put("player","p_owner");
            runner.submit(new Action(op,op,"h_1",5,explicit),results::add);
            assertEquals("no_owner_online",results.getLast().code());
            world.owner=new Vec3(10,80,0); world.allowed=false;
            runner.submit(new Action(op,op,"h_1",5,args),results::add);
            assertEquals("not_in_claim",results.getLast().code());
        }
        assertEquals(0,world.moves); assertNull(runner.activeId());
    }
    @Test void explicitWrongPlayerIsATargetMismatchForBothMovementActions() {
        for(String op:List.of("mc.follow","mc.goto")) {
            runner.submit(new Action(op,op,"h_1",5,Map.of("player","p_other","seconds",3)),results::add);
            assertEquals("failed",results.getLast().status());
            assertEquals("no_path",results.getLast().code());
        }
        assertEquals(0,world.moves); assertNull(runner.activeId());
    }
    @Test void omittedOwnerMovementRetainsWorkPolicyAndRunningRoamFences() {
        World policy=new World() { public String workRefusal() { return "owner_offline"; } };
        var guarded=new TaskRunner(policy,()->now,(id,pos)->{});
        for(String op:List.of("mc.follow","mc.goto")) {
            guarded.submit(new Action(op,op,"h_1",5,Map.of("seconds",3)),results::add);
            assertEquals("owner_offline",results.getLast().code());
        }
        assertEquals(0,policy.moves);
        runner.submit(new Action("f","mc.follow","h_1",5,Map.of("seconds",3)),results::add);
        world.allowed=false; tick(1);
        assertEquals("failed",results.getLast().status());
        assertEquals("no_path",results.getLast().code()); assertEquals(0,world.moves);
    }
    @Test void followShorterDeadlineTimesOut() {
        runner.submit(new Action("f","mc.follow","h_1",1,Map.of("player","p_owner","dist",2,"seconds",3)),results::add);
        tick(20); assertEquals("timed_out",results.getFirst().status());
    }
    @Test void missingOrWrongOwnerAndRoamAreGatedWithoutMovement() {
        runner.submit(new Action("f","mc.follow","h_1",5,Map.of("player","p_other","dist",2,"seconds",3)),results::add);
        assertEquals("failed",results.getLast().status());
        assertTrue(results.getLast().evidence().containsKey("pos"));
        world.owner=null;
        runner.submit(new Action("f","mc.goto","h_1",5,Map.of("player","p_owner")),results::add);
        assertEquals("no_owner_online",results.getLast().code());
        world.allowed=false; runner.submit(go("a",5),results::add);
        assertEquals("not_in_claim",results.getLast().code()); assertEquals(0,world.moves);
    }
    @Test void ownerLossDuringFollowInterrupts() {
        runner.submit(new Action("f","mc.follow","h_1",5,Map.of("player","p_owner","dist",2,"seconds",3)),results::add);
        world.owner=null; tick(1); assertEquals("interrupted",results.getFirst().code());
    }
    @Test void duplicateInFlightAndStoredResultCannotRunWorldTwice() {
        Session session = new Session(runner::submit);
        Action a=go("a",5); session.submit(a,results::add); session.submit(a,results::add);
        tick(100); int moves=world.moves; session.submit(a,results::add); tick(100);
        assertEquals(2,results.size()); assertEquals(results.get(0),results.get(1)); assertEquals(moves,world.moves);
    }
    @Test void cancellationIsIdempotentAndFreesSlot() {
        runner.submit(go("a",5),results::add); runner.cancel("disconnected"); runner.cancel("disconnected");
        runner.submit(go("b",5),results::add); tick(100);
        assertEquals(2,results.size()); assertEquals("disconnected",results.getFirst().code()); assertEquals("arrived",results.getLast().code());
    }
    @Test void movingTargetsCannotResetPhysicalStuckDetection() {
        world.blocked=true;
        runner.submit(new Action("f","mc.follow","h_1",10,Map.of("player","p_owner","dist",2,"seconds",8)),results::add);
        for(int i=0;i<70;i++) { world.owner=new Vec3(10+i*.3,80,0); tick(1); }
        assertEquals(List.of("f"),stuck); assertTrue(results.isEmpty()); assertEquals("f",runner.activeId());
    }
    @Test void refusedMovesCannotReportProposedArrival() {
        world.pos=new Vec3(8.8,80,0); world.refuse=true;
        runner.submit(go("a",1),results::add); tick(10);
        assertTrue(results.isEmpty()); tick(10);
        assertEquals("timed_out",results.getFirst().status());
    }
    @Test void catchUpTicksCannotReportStuckBeforeThreeMonotonicSeconds() {
        world.blocked=true; runner.submit(go("a",10),results::add);
        // A busy server may run many catch-up ticks in far less than three seconds.
        for(int i=0;i<200;i++) runner.tick();
        assertTrue(stuck.isEmpty()); assertTrue(results.isEmpty());
        now=2999;runner.tick();assertTrue(stuck.isEmpty());
        now=3000;runner.tick();assertEquals(List.of("a"),stuck);assertTrue(results.isEmpty());
    }
    @Test void negativeBlockCoordinatesUseFloor() {
        assertEquals(Map.of("x",-1,"y",80,"z",-2),TaskRunner.pos(new Vec3(-.2,80,-1.1)));
    }
    @Test void farOwnerGotoRelocatesToOpenSpotNearOwner() {
        world.pos = new Vec3(0, 80, 0);
        world.owner = new Vec3(60, 80, 0);
        runner.submit(new Action("far", "mc.goto", "h_1", 5, Map.of("player", "p_owner", "r", 2)), results::add);
        tick(2);
        assertEquals(1, results.size());
        assertEquals("arrived", results.getFirst().code());
        assertTrue(world.pos.distance(world.owner) <= 2.0);
    }
    @Test void stuckOwnerFollowRelocatesWhenOwnerHasOpenAir() {
        var cave = new TaskRunnerTest.World() {
            @Override public boolean blocked(Vec3 at) { return at.x() < 5; }
        };
        cave.pos = new Vec3(0, 80, 0);
        cave.owner = new Vec3(20, 80, 0);
        var r = new TaskRunner(cave, () -> now, (id, pos) -> stuck.add(id));
        r.submit(new Action("cave-f", "mc.follow", "h_1", 10, Map.of("player", "p_owner", "dist", 2, "seconds", 8)), results::add);
        for (int i = 0; i < 65; i++) { now += 50; r.tick(); }
        assertTrue(cave.pos.distance(cave.owner) <= 2.0);
    }
    @Test void cumulativeReflexSuspensionsCannotExtendDeadlinePastBoundedBudget() {
        String[] hazard = {null};
        World host = new World() {
            public String reflex() { return hazard[0]; }
            public void reflexStep(String reason, long time, java.util.function.BooleanSupplier active) {}
        };
        var r = new TaskRunner(host, () -> now, (id, pos) -> {});
        r.submit(go("a", 15), results::add);
        r.tick();
        for (int cycle = 0; cycle < 15 && results.isEmpty(); cycle++) {
            hazard[0] = "treadWater";
            now += 500;
            r.tick();
            now += 1000;
            r.tick();
            hazard[0] = null;
            r.tick();
        }
        assertEquals(1, results.size());
        assertEquals("failed", results.getFirst().status());
        assertEquals("interrupted", results.getFirst().code());
        assertTrue(now <= 20000);
    }
}
