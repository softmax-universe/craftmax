package com.softmax.craftmax.adapter.core;

import java.util.*;

/**
 * Method A of the allay-control spike (docs/demo/adapter.md#the-allay-body): the adapter moves a body with its AI
 * switched off, one step per server tick, checking the body's box for collisions along the way.
 *
 * <p>Routing tries straight-line flight first, then climbs/strafes, and falls back to a bounded 3D A* voxel search
 * (up to 400 expanded nodes) when an obstacle such as a tower or wall blocks direct progress.
 */
public final class FlightStepper {
	public enum Phase { MOVING, ARRIVED, NO_PATH }

	/** True when a body whose feet-centre is at {@code p} would overlap a solid block. */
	@FunctionalInterface
	public interface Collider { boolean blocked(Vec3 p); }

	private record Node(int x, int y, int z) {}
	private static final int[][] DIRS = {
		{1,0,0},{-1,0,0},{0,0,1},{0,0,-1},{0,1,0},{0,-1,0}
	};

	private final Vec3 target;
	private final double speed;
	private final double arriveWithin;
	private final int stuckTicks;
	private double best = Double.MAX_VALUE;
	private int sinceProgress;
	private Phase phase = Phase.MOVING;
	private List<Vec3> waypoints = List.of();
	private int waypointIndex;
	private boolean searched;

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

		// If we have an active 3D A* detour path, follow its waypoints first.
		if (waypointIndex < waypoints.size()) {
			while (waypointIndex < waypoints.size() && at.distance(waypoints.get(waypointIndex)) <= Math.max(0.4, speed)) {
				waypointIndex++;
			}
			if (waypointIndex < waypoints.size()) {
				Vec3 wp = waypoints.get(waypointIndex);
				double wd = at.distance(wp);
				Vec3 moved = wd > 1e-6 ? tryMove(at, wp.minus(at).scale(Math.min(speed, wd) / wd), world) : at;
				if (moved != null) {
					double nd = moved.distance(target);
					if (nd < best - 1e-3) { best = nd; sinceProgress = 0; }
					else if (++sinceProgress >= stuckTicks) phase = Phase.NO_PATH;
					if (nd <= arriveWithin) phase = Phase.ARRIVED;
					return moved;
				}
				waypoints = List.of();
				waypointIndex = 0;
			}
		}

		Vec3 dir = target.minus(at).scale(1.0 / d);
		double len = Math.min(speed, d);
		Vec3 next = tryMove(at, dir.scale(len), world);
		if (next == null) {
			// When straight flight is blocked, try a bounded 3D A* detour around walls/towers.
			if (!searched) {
				searched = true;
				List<Vec3> path = findPath(at, target, world);
				if (path.isEmpty()) {
					// Exhausted the reachable voxels (sealed cage) or could not leave
					// this cell. Local climb/strafe only shuffles inside the enclosure
					// and would wait stuckTicks; fail the same tick instead.
					phase = Phase.NO_PATH;
					return at;
				}
				waypoints = path;
				waypointIndex = 0;
				Vec3 wp = waypoints.get(0);
				double wd = at.distance(wp);
				if (wd > 1e-6) next = tryMove(at, wp.minus(at).scale(Math.min(speed, wd) / wd), world);
			}
		}
		if (next == null) next = tryMove(at, new Vec3(0, len, 0), world);                       // climb
		if (next == null) next = tryMove(at, new Vec3(-dir.z(), 0, dir.x()).scale(len), world); // left
		if (next == null) next = tryMove(at, new Vec3(dir.z(), 0, -dir.x()).scale(len), world); // right
		if (next == null) next = at;
		double nd = next.distance(target);
		if (nd < best - 1e-3) { best = nd; sinceProgress = 0; } else if (++sinceProgress >= stuckTicks) phase = Phase.NO_PATH;
		if (nd <= arriveWithin) phase = Phase.ARRIVED;
		return next;
	}

	/** Bounded 3D A* in integer air voxels (centered at +0.5, y, +0.5), up to 400 expanded nodes. */
	private List<Vec3> findPath(Vec3 startPos, Vec3 goalPos, Collider world) {
		Node start = new Node((int) Math.floor(startPos.x()), (int) Math.floor(startPos.y()), (int) Math.floor(startPos.z()));
		Node goal = new Node((int) Math.floor(goalPos.x()), (int) Math.floor(goalPos.y()), (int) Math.floor(goalPos.z()));
		// Same voxel is not "no path": AreaWork approaches use a 0.001 arrival
		// radius, so the stepper still needs to walk to the cell centre.
		if (start.equals(goal)) return List.of(center(goal));
		Map<Node, Node> parent = new HashMap<>();
		Map<Node, Integer> gScore = new HashMap<>();
		PriorityQueue<Node> open = new PriorityQueue<>(Comparator.comparingDouble(
			n -> gScore.getOrDefault(n, Integer.MAX_VALUE) + heuristic(n, goal)));
		gScore.put(start, 0);
		open.add(start);
		Set<Node> closed = new HashSet<>();
		Node bestReached = null;
		double bestH = heuristic(start, goal);
		int expanded = 0;
		boolean reached = false;
		while (!open.isEmpty() && expanded < 400) {
			Node cur = open.poll();
			if (!closed.add(cur)) continue;
			expanded++;
			double h = heuristic(cur, goal);
			if (h < bestH) { bestH = h; bestReached = cur; }
			if (h <= Math.max(1.2, arriveWithin)) { bestReached = cur; reached = true; break; }
			int g = gScore.get(cur) + 1;
			Vec3 curCenter = center(cur);
			for (int[] d : DIRS) {
				Node nb = new Node(cur.x() + d[0], cur.y() + d[1], cur.z() + d[2]);
				if (closed.contains(nb) || g >= gScore.getOrDefault(nb, Integer.MAX_VALUE)) continue;
				Vec3 nbCenter = center(nb);
				if (world.blocked(nbCenter) || tryMove(curCenter, nbCenter.minus(curCenter), world) == null) continue;
				gScore.put(nb, g);
				parent.put(nb, cur);
				open.add(nb);
			}
		}
		// If the search exhausted the entire reachable space (e.g. sealed cage) without reaching the goal,
		// report no path immediately rather than bouncing around inside the enclosure.
		if (!reached && open.isEmpty()) return List.of();
		if (bestReached == null || bestReached.equals(start)) return List.of();
		LinkedList<Vec3> path = new LinkedList<>();
		for (Node n = bestReached; n != null && !n.equals(start); n = parent.get(n)) path.addFirst(center(n));
		return path;
	}

	private static Vec3 center(Node n) { return new Vec3(n.x() + 0.5, n.y() + 0.1, n.z() + 0.5); }
	private static double heuristic(Node a, Node b) {
		double dx = a.x() - b.x(), dy = a.y() - b.y(), dz = a.z() - b.z();
		return Math.sqrt(dx * dx + dy * dy + dz * dz);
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
