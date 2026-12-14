package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class FlightStepperTest {
	static final double SPEED = 0.4;

	/** Ground is solid below y=77; a wall fills x in [10,11), y in [77,82), all z. Body box is 0.35 wide, 0.6 high. */
	static boolean wallWorld(Vec3 p) {
		if (p.y() < 77) return true;
		double h = 0.175;
		boolean xOverlap = p.x() + h > 10 && p.x() - h < 11;
		boolean yOverlap = p.y() < 82 && p.y() + 0.6 > 77;
		return xOverlap && yOverlap;
	}

	static FlightStepper.Phase run(FlightStepper s, Vec3 start, FlightStepper.Collider world, int maxTicks, Vec3[] end) {
		Vec3 p = start;
		for (int i = 0; i < maxTicks && s.phase() == FlightStepper.Phase.MOVING; i++) {
			p = s.step(p, world);
			assertFalse(world.blocked(p), "stepped into a block at " + p);
		}
		end[0] = p;
		return s.phase();
	}

	@Test void fliesStraightInOpenAir() {
		Vec3 target = new Vec3(20, 80, 0);
		FlightStepper s = new FlightStepper(target, SPEED, 0.5, 60);
		Vec3[] end = new Vec3[1];
		assertEquals(FlightStepper.Phase.ARRIVED, run(s, new Vec3(0, 80, 0), p -> p.y() < 77, 200, end));
		assertTrue(end[0].distance(target) <= 0.5);
	}

	@Test void climbsOverAFiveHighWallWithinTwentySeconds() {
		Vec3 target = new Vec3(20, 78, 0);
		FlightStepper s = new FlightStepper(target, SPEED, 1.0, 60);
		Vec3[] end = new Vec3[1];
		assertEquals(FlightStepper.Phase.ARRIVED, run(s, new Vec3(0.5, 80, 0.5), FlightStepperTest::wallWorld, 400, end));
	}

	@Test void reportsNoPathWhenBoxedIn() {
		FlightStepper.Collider box = p -> Math.abs(p.x()) > 2 || Math.abs(p.z()) > 2 || p.y() < 77 || p.y() > 79;
		FlightStepper s = new FlightStepper(new Vec3(20, 78, 0), SPEED, 1.0, 20);
		Vec3[] end = new Vec3[1];
		int ticks = 0;
		Vec3 p = new Vec3(0, 78, 0);
		for (; ticks < 400 && s.phase() == FlightStepper.Phase.MOVING; ticks++) {
			p = s.step(p, box);
			assertFalse(box.blocked(p), "stepped into a block at " + p);
		}
		end[0] = p;
		assertEquals(FlightStepper.Phase.NO_PATH, s.phase());
		// Fly ~2 blocks at 0.4/tick, then exhaustive A* must fail the same tick.
		assertTrue(ticks < 30, "sealed space must not wait stuckTicks; ticks=" + ticks);
	}

	@Test void staysInVoxelWhileClosingATinyArrivalRadius() {
		Vec3 start = new Vec3(0.2, 80.1, 0.2);
		Vec3 target = new Vec3(0.8, 80.1, 0.8);
		FlightStepper s = new FlightStepper(target, SPEED, 0.001, 20);
		Vec3[] end = new Vec3[1];
		assertEquals(FlightStepper.Phase.ARRIVED, run(s, start, p -> false, 20, end));
		assertTrue(end[0].distance(target) <= 0.001);
	}

	@Test void staysPutOnceArrived() {
		Vec3 here = new Vec3(3, 80, 3);
		FlightStepper s = new FlightStepper(here, SPEED, 1.0, 60);
		assertEquals(here, s.step(here, p -> false));
		assertEquals(FlightStepper.Phase.ARRIVED, s.phase());
		assertEquals(here, s.step(here, p -> false));
	}

	@Test void descendsAroundPillarBlockingDirectPath() {
		// Solid 1x1 pillar at x in [0,1), z in [10,11), y in [77,92) — exact tower scenario.
		FlightStepper.Collider pillar = p -> {
			if (p.y() < 77) return true;
			double h = 0.175;
			return p.x() + h > 0 && p.x() - h < 1 && p.z() + h > 10 && p.z() - h < 11 && p.y() < 92 && p.y() + 0.6 > 77;
		};
		Vec3 start = new Vec3(0.5, 92.2, 10.5);
		Vec3 target = new Vec3(0.5, 84.0, 10.5);
		FlightStepper s = new FlightStepper(target, SPEED, 1.5, 60);
		Vec3[] end = new Vec3[1];
		assertEquals(FlightStepper.Phase.ARRIVED, run(s, start, pillar, 200, end));
		assertTrue(end[0].distance(target) <= 1.5);
	}
}
