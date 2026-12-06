package com.softmax.craftmax.adapter.core;

/**
 * Method A of the allay-control spike (docs/demo/adapter.md#the-allay-body): the adapter moves a body with its AI
 * switched off, one step per server tick, checking the body's box for collisions along the way.
 *
 * <p>Routing is deliberately small: fly straight; when the straight step is blocked, climb; when climbing is blocked
 * too, try the two sideways directions. A body that makes no progress toward the target for {@code stuckTicks}
 * ticks reports {@link Phase#NO_PATH}. This gets over walls and around posts; it is not a pathfinder.
 */
public final class FlightStepper {
	public enum Phase { MOVING, ARRIVED, NO_PATH }

	/** True when a body whose feet-centre is at {@code p} would overlap a solid block. */
	@FunctionalInterface
	public interface Collider { boolean blocked(Vec3 p); }

	private final Vec3 target;
	private final double speed;
	private final double arriveWithin;
	private final int stuckTicks;
	private double best = Double.MAX_VALUE;
	private int sinceProgress;
	private Phase phase = Phase.MOVING;

	/**
	 * @param speed        blocks per tick
	 * @param arriveWithin distance from the target that counts as arrived
	 * @param stuckTicks   ticks without getting closer before giving up
	 */
	public FlightStepper(Vec3 target, double speed, double arriveWithin, int stuckTicks) {
		this.target = target;
		this.speed = speed;
		this.arriveWithin = arriveWithin;
		this.stuckTicks = stuckTicks;
	}

	public Phase phase() { return phase; }
	public Vec3 target() { return target; }

	/** One tick: returns where the body should be after it. */
	public Vec3 step(Vec3 at, Collider world) {
		if (phase != Phase.MOVING) return at;
		double d = at.distance(target);
		if (d <= arriveWithin) { phase = Phase.ARRIVED; return at; }
		Vec3 dir = target.minus(at).scale(1.0 / d);
		double len = Math.min(speed, d);
		Vec3 next = tryMove(at, dir.scale(len), world);
		if (next == null) next = tryMove(at, new Vec3(0, len, 0), world);                       // climb
		if (next == null) next = tryMove(at, new Vec3(-dir.z(), 0, dir.x()).scale(len), world); // left
		if (next == null) next = tryMove(at, new Vec3(dir.z(), 0, -dir.x()).scale(len), world); // right
		if (next == null) next = at;
		double nd = next.distance(target);
		if (nd < best - 1e-3) { best = nd; sinceProgress = 0; } else if (++sinceProgress >= stuckTicks) phase = Phase.NO_PATH;
		if (nd <= arriveWithin) phase = Phase.ARRIVED;
		return next;
	}

	/** Moves in sub-steps no longer than 0.25 blocks so a thin block can't be skipped over. */
	private static Vec3 tryMove(Vec3 at, Vec3 delta, Collider world) {
		int n = Math.max(1, (int) Math.ceil(delta.length() / 0.25));
		Vec3 p = at;
		for (int i = 0; i < n; i++) {
			Vec3 q = p.add(delta.x() / n, delta.y() / n, delta.z() / n);
			if (world.blocked(q)) return null;
			p = q;
		}
		return p;
	}
}
