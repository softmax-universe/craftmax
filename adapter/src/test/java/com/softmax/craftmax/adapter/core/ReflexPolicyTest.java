package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import static com.softmax.craftmax.adapter.core.ReflexPolicy.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class ReflexPolicyTest {
    final Set<Mode> all = EnumSet.allOf(Mode.class);
    final Config config = new Config(all, all);
    final Vec3 origin = new Vec3(0, 80, 0);
    final Step step = new Step(new Vec3(1, 80, 0), true, true, true);
    Snapshot snapshot(Body body, Hazard hazard, double hp, int food, int hostiles,
                      long stalled, boolean dark, List<Step> steps, List<Target> targets) {
        return new Snapshot(body, origin, true, hazard, hp, food, hostiles, false,
            stalled, dark, false, true, true, step, steps, targets);
    }
    Snapshot forMode(Mode m, Body body) {
        return snapshot(body, m == Mode.SELF_PRESERVATION ? Hazard.LAVA : Hazard.NONE,
            m == Mode.COWARDICE ? 8 : 20, m == Mode.HUNTING ? 14 : 20,
            m == Mode.COWARDICE || m == Mode.SELF_DEFENSE ? 1 : 0,
            m == Mode.UNSTUCK ? 15_000 : 0, m == Mode.TORCH_PLACING,
            List.of(step), List.of(target(false, false, false, false, false)));
    }
    Target target(boolean player, boolean pet, boolean villager, boolean golem, boolean named) {
        return new Target("zombie", 3, true, true, true, player, pet, villager, golem, named);
    }
    Tick tick(Snapshot s, State state, long now) { return ReflexPolicy.tick(s, config, state, now, false); }

    @Test void eachModeChoosesOneBoundedManeuver() {
        Act[] acts = {Act.ESCAPE, Act.FLEE, Act.ATTACK, Act.EAT, Act.JUMP, Act.TORCH};
        for (Mode mode : Mode.values()) {
            Tick t = tick(forMode(mode, Body.GOLEM), State.idle(), 0);
            assertEquals(mode, t.plan().mode());
            assertEquals(acts[mode.ordinal()], t.plan().act());
            assertTrue(t.plan().untilMs() > 0 && t.plan().untilMs() <= 3000);
        }
        assertNull(tick(snapshot(Body.GOLEM, Hazard.NONE, 20, 20, 0, 0, false,
            List.of(step), List.of()), State.idle(), 0).plan());
    }
    @Test void operatorAndOwnerSwitchesAndAllayFenceCannotBeWidened() {
        for (Mode m : Mode.values()) {
            Snapshot s = forMode(m, Body.ALLAY);
            assertEquals(m == Mode.UNSTUCK, tick(s, State.idle(), 0).plan() != null);
            assertNull(ReflexPolicy.tick(s, new Config(Set.of(), all), State.idle(), 0, false).plan());
            assertNull(ReflexPolicy.tick(s, new Config(all, Set.of()), State.idle(), 0, false).plan());
        }
        State golemEscape = tick(forMode(Mode.SELF_PRESERVATION, Body.GOLEM), State.idle(), 0).state();
        assertNull(tick(forMode(Mode.SELF_PRESERVATION, Body.ALLAY), golemEscape, 1).plan());
    }
    @Test void killAndStopCancelSoftModesImmediatelyAndNeverStartHardModes() {
        KillSwitch kills = new KillSwitch(false, Set.of());
        for (Mode m : Mode.values()) {
            Snapshot s = forMode(m, Body.PLAYER);
            State active = tick(s, State.idle(), 0).state();
            kills.set("h", true);
            assertNull(kills.reflex("h", s, config, State.idle(), 1, false).plan());
            Tick killed = kills.reflex("h", s, config, active, 1, false);
            assertEquals(m == Mode.SELF_PRESERVATION, killed.plan() != null);
            assertEquals(m == Mode.SELF_PRESERVATION,
                ReflexPolicy.tick(s, config, active, 1, true).plan() != null);
            kills.set("h", false);
        }
    }
    @Test void hardEscapeDeadlineIsOriginalAndCannotRenewWhileKilled() {
        for (Hazard hazard : Hazard.values()) {
            Snapshot s = snapshot(Body.GOLEM, hazard, 20, 20, 0, 0, false, List.of(step), List.of());
            Tick start = tick(s, State.idle(), 100);
            if (hazard == Hazard.NONE) { assertNull(start.plan()); continue; }
            KillSwitch kills = new KillSwitch(true, Set.of());
            boolean hard = hazard == Hazard.LAVA || hazard == Hazard.DROWNING;
            Tick mid = kills.reflex("h", s, config, start.state(), 3099, false);
            assertEquals(hard, mid.plan() != null);
            Tick end = kills.reflex("h", s, config, start.state(), 3100, false);
            assertNull(end.plan());
            assertNull(kills.reflex("h", s, config, end.state(), 10000, false).plan());
        }
    }
    @Test void independentGlobalAndBodyLatchesBothApply() {
        KillSwitch k = new KillSwitch(true, Set.of("a"));
        Snapshot s = forMode(Mode.UNSTUCK, Body.ALLAY);
        k.set("a", false);
        assertNull(k.reflex("a", s, config, State.idle(), 0, false).plan());
        k.set("a", true); k.set("all", false);
        assertNull(k.reflex("a", s, config, State.idle(), 0, false).plan());
        assertNotNull(k.reflex("b", s, config, State.idle(), 0, false).plan());
    }
    @Test void cooldownAndFourthTriggerGiveUpRetainHistoryAcrossCompletion() {
        for (Mode m : List.of(Mode.SELF_PRESERVATION, Mode.UNSTUCK)) {
            Snapshot s = forMode(m, Body.GOLEM);
            State state = State.idle();
            for (int i = 0; i < 3; i++) {
                long at = i * 4000;
                Tick t = tick(s, state, at);
                assertNotNull(t.plan());
                state = finish(t.state(), at + 100);
                assertNull(tick(s, state, at + 1099).plan());
            }
            assertEquals(m == Mode.UNSTUCK ? Outcome.NO_PROGRESS : Outcome.HAZARD,
                tick(s, state, 12000).outcome());
            assertNotNull(tick(s, state, 25000).plan());
        }
    }
    @Test void protectedTargetsNeverAttackedAndActiveTargetsAreRechecked() {
        var denied = List.of(target(true,false,false,false,false), target(false,true,false,false,false),
            target(false,false,true,false,false), target(false,false,false,true,false),
            target(false,false,false,false,true), new Target("cow", 1,true,true,false,false,false,false,false,false),
            new Target("far", 6,true,true,true,false,false,false,false,false),
            new Target("hidden", 1,false,true,true,false,false,false,false,false),
            new Target("foreign", 1,true,false,true,false,false,false,false,false));
        State active = tick(forMode(Mode.SELF_DEFENSE, Body.GOLEM), State.idle(), 0).state();
        for (Target t : denied) {
            Snapshot s = snapshot(Body.GOLEM, Hazard.NONE, 20,20,1,0,false,List.of(step),List.of(t));
            assertNull(tick(s, State.idle(), 0).plan());
            assertNull(tick(s, active, 1).plan());
        }
    }
    @Test void claimAndPerceptionRailsHoldAtAdmissionAndContinuation() {
        for (Step bad : List.of(new Step(step.position(),false,true,true),
                new Step(step.position(),true,false,true), new Step(step.position(),true,true,false),
                new Step(new Vec3(4,80,0),true,true,true), new Step(new Vec3(Double.NaN,80,0),true,true,true))) {
            Snapshot s = snapshot(Body.GOLEM,Hazard.LAVA,20,20,0,0,false,List.of(bad),List.of());
            assertNull(tick(s, State.idle(), 0).plan());
            State active = tick(forMode(Mode.SELF_PRESERVATION,Body.GOLEM),State.idle(),0).state();
            assertNull(tick(s,active,1).plan());
        }
        Snapshot s = forMode(Mode.SELF_PRESERVATION, Body.GOLEM);
        Snapshot outside = new Snapshot(s.body(),origin,false,s.hazard(),20,20,0,false,0,false,false,
            true,true,step,List.of(step),List.of());
        assertNull(tick(outside,State.idle(),0).plan());
        assertNull(tick(outside,tick(s,State.idle(),0).state(),1).plan());
    }
    @Test void configAndStateAreImmutable() {
        Set<Mode> mutable = EnumSet.allOf(Mode.class);
        Config c = new Config(mutable, mutable); mutable.clear();
        assertTrue(c.enabled(Mode.UNSTUCK,Body.ALLAY));
        State s = tick(forMode(Mode.UNSTUCK,Body.ALLAY),State.idle(),0).state();
        assertThrows(UnsupportedOperationException.class, () -> s.triggers().clear());
        assertThrows(UnsupportedOperationException.class, () -> s.triggers().get(Mode.UNSTUCK).clear());
    }
}
