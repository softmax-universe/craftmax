package com.softmax.craftmax.adapter.core;

import java.util.*;
import java.util.function.BooleanSupplier;
import java.util.function.Function;

/**
 * Single owner of "move into reach of one block": candidate stances, the in-flight approach and its bounded search
 * budget. Shared by {@link AreaWork} (per cell) and {@link TaskRunner} (single mc.dig / mc.place).
 */
final class BlockApproach {
    enum Step { MOVING, DONE, INACTIVE }
    /** Single-block budget: at most this many flight starts, including interrupted flights ... */
    static final int MAX_FLIGHTS = Integer.getInteger("craftmax.block_approach.max_flights", 8);
    /** ... or this many milliseconds since the first flight started. */
    static final long MAX_MILLIS = Long.getLong("craftmax.block_approach.max_millis", 20_000L);
    /** Keep the first long-range hop separate from the local +/-2 stance search. */
    static final double FRONTIER_HOP = 6.0;

    private final BodyPort body;
    private final Set<Vec3> attempted = new HashSet<>();
    private FlightStepper flight;
    private Vec3 walking;
    private double walkingDistance;
    private long walkingProgress;
    private int flights;
    private long started = -1;
    private boolean frontierAttempted;
    private int maxFlights = MAX_FLIGHTS;
    private long maxMillis = MAX_MILLIS;

    private void begin(Vec3 spot, long now) {
        flights++;
        if (started < 0) started = now;
        if (body.walks()) { walking = spot; walkingDistance = body.position().distance(spot); walkingProgress = now; }
        else flight = new FlightStepper(spot, 0.8, 0.001, 40);
    }

    BlockApproach(BodyPort body) { this.body = body; }

    /** Player hitbox height: a body standing up to this far below a cell still occupies it. */
    static final double BODY_HEIGHT = 1.8;

    static boolean overlapsCell(Vec3 p, AreaWork.Cell cell) {
        return p.x() > cell.x() - 0.5 && p.x() < cell.x() + 1.5
            && p.y() > cell.y() - BODY_HEIGHT && p.y() < cell.y() + 1.0
            && p.z() > cell.z() - 0.5 && p.z() < cell.z() + 1.5;
    }

    boolean active() { return flight != null || walking != null; }
    int flights() { return flights; }
    void stop() {
        if (walking != null) body.stopNavigation();
        flight = null; walking = null;
    }
    void clearAttempts() { attempted.clear(); frontierAttempted = false; }
    /** Area work can discard all per-cell state. Single-block reflexes retain their budget. */
    void reset() { reset(MAX_FLIGHTS, MAX_MILLIS); }
    void reset(int maxFlights, long maxMillis) {
        stop();
        attempted.clear();
        flights = 0;
        started = -1;
        frontierAttempted = false;
        this.maxFlights = Math.max(0, Math.min(maxFlights, MAX_FLIGHTS));
        this.maxMillis = Math.max(0L, Math.min(maxMillis, MAX_MILLIS));
    }
    long elapsed(long now) {
        return started < 0 ? 0L : Math.max(0L, now - started);
    }
    /** True once the active search budget is spent. */
    boolean exhausted(long now) {
        return (!active() && flights >= maxFlights) || expired(now);
    }
    boolean expired(long now) {
        return started >= 0 && now - started >= maxMillis;
    }

    private static final int[][] WALK_OFFSETS = {
        {2,0,0},{-2,0,0},{0,0,2},{0,0,-2},
        {2,-1,0},{-2,-1,0},{0,-1,2},{0,-1,-2},
        {2,1,0},{-2,1,0},{0,1,2},{0,1,-2}
    };
    private static final int[][] FLY_OFFSETS = {
        {0,1,0},{2,0,0},{-2,0,0},{0,0,2},{0,0,-2},
        // Adjacent level stances: reachable when a two-block side stance is inside a wall.
        {1,0,0},{-1,0,0},{0,0,1},{0,0,-1},
        {0,2,0},{1,1,0},{-1,1,0},{0,1,1},{0,1,-1},
        {2,1,0},{-2,1,0},{0,1,2},{0,1,-2},{1,2,0},{-1,2,0},{0,2,1},{0,2,-1},
        // Enclosed upper floors may have no above/level hover. Include
        // lower side stances when furniture blocks the centre underneath;
        // all candidates still pass roam, collision and LOS checks below.
        {0,-2,0},{2,-1,0},{-2,-1,0},{0,-1,2},{0,-1,-2},
        {2,-2,0},{-2,-2,0},{0,-2,2},{0,-2,-2},
        // In a one-wide enclosed passage the two-block side stance is
        // inside the opposite wall. Probe adjacent lower stances too;
        // retain the same collision, roam, LOS and self-overlap guards.
        {1,-1,0},{-1,-1,0},{0,-1,1},{0,-1,-1},
        {1,-2,0},{-1,-2,0},{0,-2,1},{0,-2,-1}
    };

    /** Best untried stance for {@code cell}; {@code remaining} starts with the cell being approached. */
    private Vec3 findSpot(Function<AreaWork.Cell,Action> probeOf, AreaWork.Cell cell, List<AreaWork.Cell> remaining, boolean dig) {
        int[][] offsets = body.walks() ? WALK_OFFSETS : FLY_OFFSETS;
        Vec3 best = null; int bestCount = -1; boolean bestClearOfBox = false; boolean bestElevated = false; double bestDistance = Double.MAX_VALUE;
        for (int[] o : offsets) {
            Vec3 p = new Vec3(cell.x() + 0.5 + o[0], cell.y() + (body.walks() ? 0 : 0.1) + o[1], cell.z() + 0.5 + o[2]);
            if (attempted.contains(p) || (!dig && overlapsCell(p, cell)) || !body.canRoam(p) || body.blocked(p)
                || body.blocks().observeCheckFrom(probeOf.apply(cell), p) != null) continue;
            int count = 0; boolean clearOfBox = true;
            for (AreaWork.Cell r : remaining) {
                if (!dig && overlapsCell(p, r)) clearOfBox = false;
                if (body.claimedBlock(r) && body.blocks().observeCheckFrom(probeOf.apply(r), p) == null) count++;
            }
            boolean elevated = !body.walks() && p.y() > cell.y() + .5;
            double distance = body.position().distance(p);
            if ((!dig && clearOfBox && !bestClearOfBox)
                || ((dig || clearOfBox == bestClearOfBox) && (count > bestCount || (count == bestCount && (elevated && !bestElevated
                || elevated == bestElevated && distance < bestDistance))))) {
                best = p; bestCount = count; bestClearOfBox = clearOfBox; bestElevated = elevated; bestDistance = distance;
            }
        }
        return best;
    }

    /** Begin one finite approach leg, first moving a distant body to the work frontier. */
    boolean start(Function<AreaWork.Cell,Action> probeOf, AreaWork.Cell cell, List<AreaWork.Cell> remaining, boolean dig, long now) {
        Vec3 target = new Vec3(cell.x() + .5, cell.y() + .5, cell.z() + .5);
        Vec3 from = body.position();
        double distance = from.distance(target);
        if (!body.walks() && !frontierAttempted && distance > FRONTIER_HOP + 2.0) {
            frontierAttempted = true;
            double scale = (distance - FRONTIER_HOP) / distance;
            Vec3 frontier = new Vec3(
                from.x() + (target.x() - from.x()) * scale,
                from.y() + (target.y() - from.y()) * scale,
                from.z() + (target.z() - from.z()) * scale);
            if (body.canRoam(frontier) && !body.blocked(frontier)) {
                begin(frontier, now);
                return true;
            }
        }
        Vec3 spot = findSpot(probeOf, cell, remaining, dig);
        if (spot == null) return false;
        attempted.add(spot);
        begin(spot, now);
        return true;
    }

    Step step(long now, BooleanSupplier active) {
        if (walking != null) {
            if (!active.getAsBoolean()) return Step.INACTIVE;
            double distance = body.position().distance(walking);
            if (distance < walkingDistance - .05) { walkingDistance = distance; walkingProgress = now; }
            if (distance <= .2 || now - walkingProgress >= 3000) { stop(); return Step.DONE; }
            body.navigate(walking, .2, now, active);
            return Step.MOVING;
        }
        FlightStepper current = flight;
        if (current != null) {
            Vec3 at = body.position();
            Vec3 next = current.step(at, p -> !body.canRoam(p) || body.blocked(p));
            // Reach/collision probes may cross the deadline or cancel the
            // task. Revalidate at the physical writer, not just tick entry.
            if (!active.getAsBoolean() || flight != current) return Step.INACTIVE;
            if (!next.equals(at)) body.move(next, active);
            if (!active.getAsBoolean() || flight != current) return Step.INACTIVE;
            if (current.phase() == FlightStepper.Phase.MOVING) return Step.MOVING;
            flight = null;
            // Creative fast travel: enter a validated stance that flight cannot reach (the body
            // built itself in, or the route exceeds the bounded search). move() still checks it.
            if (current.phase() == FlightStepper.Phase.NO_PATH && body.fastTravel()) {
                body.move(current.target(), active);
                if (!active.getAsBoolean()) return Step.INACTIVE;
            }
        }
        return Step.DONE;
    }
}
