package com.softmax.craftmax.adapter.core;

import java.util.List;
import java.util.Map;
import java.util.EnumMap;
import java.util.Set;
import java.util.Objects;

/** Pure, per-body reflex reducer. Decisions are proposals, not world authority.
 * The host must recheck perception, claim, inventory and target rails at every
 * effect. No executor, wire operation, task pause or Bukkit dependency lives here.
 * Times are monotonic milliseconds; keep State per body, including across Stop.
 */
public final class ReflexPolicy {
    private ReflexPolicy() {}
    public enum Mode { SELF_PRESERVATION, COWARDICE, SELF_DEFENSE, HUNTING, UNSTUCK, TORCH_PLACING }
    public enum Body { ALLAY, GOLEM, PLAYER }
    public enum Hazard { NONE, LAVA, DROWNING, FIRE, CONTACT }
    public enum Act { ESCAPE, FLEE, ATTACK, EAT, JUMP, TORCH }
    public enum Outcome { IDLE, RUNNING, STOPPED, HAZARD, NO_PROGRESS }

    /** Operator ceiling and owner selection intersect; neither can widen the other. */
    public record Config(Set<Mode> operator, Set<Mode> owner) {
        public Config { operator = Set.copyOf(operator); owner = Set.copyOf(owner); }
        public boolean enabled(Mode mode, Body body) {
            return operator.contains(mode) && owner.contains(mode)
                && (body != Body.ALLAY || mode == Mode.UNSTUCK);
        }
    }
    /** Only a perceived, adjacent, traversable step with its whole edge in claim. */
    public record Step(Vec3 position, boolean perceived, boolean traversable, boolean edgeInClaim) {
        public Step { Objects.requireNonNull(position); }
        boolean safe(Vec3 from) {
            double d = from.distance(position);
            return perceived && traversable && edgeInClaim && Double.isFinite(d) && d > 0 && d <= 1.5;
        }
    }
    public record Target(String id, double distance, boolean perceived, boolean inClaim,
                         boolean hostile, boolean player, boolean pet, boolean villager,
                         boolean golem, boolean named) {
        boolean safe() {
            return id != null && !id.isBlank() && Double.isFinite(distance) && distance >= 0
                && distance <= 5 && perceived && inClaim && hostile
                && !player && !pet && !villager && !golem && !named;
        }
    }
    /** Trusted host observations only. Steps are escape/flee destinations in preference order.
     * torchSite is a visible, replaceable supported cell in claim, within host reach;
     * torchAvailable means one ordinary torch is held. No generic placement proposal exists.
     */
    public record Snapshot(Body body, Vec3 position, boolean inClaim, Hazard hazard,
                           double hp, int food, int hostiles, boolean creeperWithinSix,
                           long stalledMs, boolean dark, boolean nearbyTorch,
                           boolean safeFood, boolean torchAvailable, Step torchSite,
                           List<Step> steps, List<Target> targets) {
        public Snapshot {
            Objects.requireNonNull(body); Objects.requireNonNull(position); Objects.requireNonNull(hazard);
            steps = List.copyOf(steps); targets = List.copyOf(targets);
        }
    }
    public record Plan(Mode mode, Act act, Vec3 destination, String target, long untilMs, boolean hard) {}
    public record State(Plan active, Map<Mode, List<Long>> triggers, Map<Mode, Long> readyAt) {
        public State {
            var copy = new EnumMap<Mode, List<Long>>(Mode.class);
            triggers.forEach((k, v) -> copy.put(k, List.copyOf(v)));
            triggers = Map.copyOf(copy); readyAt = Map.copyOf(readyAt);
        }
        public static State idle() { return new State(null, Map.of(), Map.of()); }
    }
    public record Tick(State state, Plan plan, Outcome outcome) {}

    /** Completion does not erase trigger history: three attempts per 25s window,
     * then hazard/no_progress on the fourth eligible attempt. Refusals consume none.
     */
    public static State finish(State state, long now) {
        if (state.active == null) return state;
        var ready = new EnumMap<Mode, Long>(Mode.class);
        ready.putAll(state.readyAt); ready.put(state.active.mode, now + 1000);
        return new State(null, state.triggers, ready);
    }

    /** Stop and KillSwitch have identical semantics. Only an already-running lava
     * or drowning escape may continue; its original deadline is never extended.
     * A host must execute STOPPED/timeout by stopping navigation/inputs immediately.
     */
    public static Tick tick(Snapshot s, Config config, State state, long now, boolean stopped) {
        Plan p = state.active;
        if (p != null) {
            boolean allowed = s.inClaim && config.enabled(p.mode, s.body) && valid(p, s);
            if (!allowed || now >= p.untilMs || (stopped && !p.hard))
                return new Tick(finish(state, now), null, Outcome.STOPPED);
            return new Tick(state, p, Outcome.RUNNING);
        }
        if (stopped || !s.inClaim || !Double.isFinite(s.hp) || s.hp < 0)
            return new Tick(state, null, Outcome.IDLE);
        for (Mode mode : Mode.values()) {
            if (!config.enabled(mode, s.body) || now < state.readyAt.getOrDefault(mode, Long.MIN_VALUE)) continue;
            Plan next = propose(mode, s, now);
            if (next == null) continue;
            List<Long> recent = state.triggers.getOrDefault(mode, List.of()).stream()
                .filter(t -> now >= t && now - t < 25_000).toList();
            if ((mode == Mode.SELF_PRESERVATION || mode == Mode.UNSTUCK) && recent.size() >= 3)
                return new Tick(state, null, mode == Mode.UNSTUCK ? Outcome.NO_PROGRESS : Outcome.HAZARD);
            var history = new EnumMap<Mode, List<Long>>(Mode.class);
            history.putAll(state.triggers);
            var times = new java.util.ArrayList<>(recent); times.add(now);
            // Only these modes use give-up accounting; all histories stay bounded.
            history.put(mode, List.copyOf(times.subList(Math.max(0, times.size() - 3), times.size())));
            State started = new State(next, history, state.readyAt);
            return new Tick(started, next, Outcome.RUNNING);
        }
        return new Tick(state, null, Outcome.IDLE);
    }

    private static Plan propose(Mode mode, Snapshot s, long now) {
        Step step = s.steps.stream().filter(v -> v.safe(s.position)).findFirst().orElse(null);
        return switch (mode) {
            case SELF_PRESERVATION -> s.hazard != Hazard.NONE && step != null
                ? new Plan(mode, Act.ESCAPE, step.position, null, now + 3000,
                    s.hazard == Hazard.LAVA || s.hazard == Hazard.DROWNING) : null;
            case COWARDICE -> (s.creeperWithinSix || s.hostiles > 1 || (s.hostiles > 0 && s.hp <= 8)) && step != null
                ? new Plan(mode, Act.FLEE, step.position, null, now + 3000, false) : null;
            case SELF_DEFENSE -> s.hp > 8 && s.hostiles == 1 ? s.targets.stream().filter(Target::safe)
                .findFirst().map(t -> new Plan(mode, Act.ATTACK, null, t.id, now + 1000, false)).orElse(null) : null;
            case HUNTING -> s.food >= 0 && s.food <= 14 && s.safeFood
                ? new Plan(mode, Act.EAT, null, null, now + 3000, false) : null;
            case UNSTUCK -> s.stalledMs >= 15_000 && step != null
                ? new Plan(mode, Act.JUMP, step.position, null, now + 1000, false) : null;
            case TORCH_PLACING -> s.dark && !s.nearbyTorch && s.torchAvailable && s.torchSite != null && s.torchSite.safe(s.position)
                ? new Plan(mode, Act.TORCH, s.torchSite.position, null, now + 1000, false) : null;
        };
    }

    private static boolean valid(Plan p, Snapshot s) {
        if (p.act == Act.ESCAPE && (s.hazard == Hazard.NONE
                || (p.hard && s.hazard != Hazard.LAVA && s.hazard != Hazard.DROWNING))) return false;
        if (p.act == Act.ATTACK) return s.hp > 8 && s.hostiles == 1
            && s.targets.stream().anyMatch(t -> t.safe() && t.id.equals(p.target));
        if (p.act == Act.TORCH) return s.torchAvailable && !s.nearbyTorch && s.torchSite != null
            && s.torchSite.safe(s.position) && s.torchSite.position.equals(p.destination);
        if (p.destination != null) return s.steps.stream().anyMatch(t -> t.safe(s.position) && t.position.equals(p.destination));
        return p.act == Act.EAT && s.safeFood;
    }
}
