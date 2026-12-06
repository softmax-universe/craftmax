package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.FlightStepper;
import com.softmax.craftmax.adapter.core.Vec3;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import net.kyori.adventure.text.Component;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.World;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Allay;
import org.bukkit.entity.Entity;
import org.bukkit.util.BoundingBox;

/**
 * Slice 0 allay-control spike (docs/demo/adapter.md#the-allay-body). Operators and RCON drive it with
 * {@code /cmspike}; driver/spike/allay-control.mjs runs the pass check. Not part of the interface.
 *
 * <ul>
 *   <li><b>A</b>: AI off ({@code setAware(false)}), gravity off; the adapter moves the body each tick with
 *       {@link FlightStepper} and a collision check on the body's box.</li>
 *   <li><b>B</b>: AI on; Paper's {@code Pathfinder.moveTo} (vanilla flying navigation), with the vanilla
 *       behaviours we can reach through the API turned off.</li>
 * </ul>
 */
final class AllaySpike implements CommandExecutor {
	static final double SPEED = 0.4; // blocks per tick: 8 blocks/s
	static final int STUCK_TICKS = 60; // 3 s without getting closer

	private final AdapterPlugin plugin;
	private final Map<UUID, Spiked> bodies = new LinkedHashMap<>();

	private static final class Spiked {
		final String method;
		Location anchor; // where an idle body is held
		FlightStepper flight; // method A
		Location goal; // method B
		String status = "idle";
		int corrections; // times the hold had to put the body back
		Spiked(String method, Location anchor) { this.method = method; this.anchor = anchor; }
	}

	AllaySpike(AdapterPlugin plugin) { this.plugin = plugin; }

	@Override public boolean onCommand(CommandSender sender, Command command, String label, String[] a) {
		if (a.length == 0) return false;
		try {
			switch (a[0]) {
				case "spawn" -> {
					if (a.length != 5) return false;
					World w = Bukkit.getWorlds().get(0);
					Location at = new Location(w, Double.parseDouble(a[2]), Double.parseDouble(a[3]), Double.parseDouble(a[4]));
					Allay allay = spawn(at, a[1].toUpperCase());
					bodies.put(allay.getUniqueId(), new Spiked(a[1].toUpperCase(), at.clone()));
					reply(sender, "spawned " + allay.getUniqueId());
				}
				case "pos" -> {
					Entity e = body(a);
					Location l = e.getLocation();
					reply(sender, String.format("pos %.3f %.3f %.3f", l.getX(), l.getY(), l.getZ()));
				}
				case "fly" -> {
					if (a.length != 5) return false;
					Entity e = body(a);
					Spiked s = bodies.get(e.getUniqueId());
					Location to = new Location(e.getWorld(), Double.parseDouble(a[2]), Double.parseDouble(a[3]), Double.parseDouble(a[4]));
					s.status = "moving";
					if (s.method.equals("A")) {
						s.flight = new FlightStepper(new Vec3(to.getX(), to.getY(), to.getZ()), SPEED, 1.0, STUCK_TICKS);
					} else {
						s.goal = to;
						boolean ok = ((Allay) e).getPathfinder().moveTo(to, 1.0);
						if (!ok) s.status = "no_path";
					}
					reply(sender, "started " + s.status);
				}
				case "status" -> {
					Spiked s = bodies.get(body(a).getUniqueId());
					reply(sender, "status " + s.status + " corrections " + s.corrections);
				}
				case "clear" -> { int n = clear(); reply(sender, "cleared " + n); }
				default -> { return false; }
			}
		} catch (IllegalArgumentException | IndexOutOfBoundsException ex) {
			reply(sender, "error " + ex.getMessage());
		}
		return true;
	}

	private static void reply(CommandSender sender, String line) { sender.sendMessage(Component.text(line)); }

	private Entity body(String[] a) {
		if (a.length < 2) throw new IllegalArgumentException("missing id");
		UUID id = UUID.fromString(a[1]);
		Entity e = Bukkit.getEntity(id);
		if (e == null || !bodies.containsKey(id)) throw new IllegalArgumentException("unknown body " + id);
		return e;
	}

	private static Allay spawn(Location at, String method) {
		if (!method.equals("A") && !method.equals("B")) throw new IllegalArgumentException("method must be A or B");
		return at.getWorld().spawn(at, Allay.class, al -> {
			al.customName(Component.text("[AI] Spike-" + method));
			al.setCustomNameVisible(true);
			al.setCanDuplicate(false);
			al.setCanPickupItems(false);
			al.setInvulnerable(true);
			al.setPersistent(true);
			al.setRemoveWhenFarAway(false);
			al.setSilent(true);
			if (method.equals("A")) {
				al.setAware(false);
				al.setGravity(false);
			}
		});
	}

	int clear() {
		int n = 0;
		for (UUID id : bodies.keySet()) {
			Entity e = Bukkit.getEntity(id);
			if (e != null) { e.remove(); n++; }
		}
		bodies.clear();
		return n;
	}

	/** Every server tick. */
	void tick() {
		for (Map.Entry<UUID, Spiked> en : bodies.entrySet()) {
			Entity e = Bukkit.getEntity(en.getKey());
			if (e == null) continue;
			Spiked s = en.getValue();
			if (s.method.equals("A")) tickA((Allay) e, s); else tickB((Allay) e, s);
		}
	}

	private void tickA(Allay allay, Spiked s) {
		Location l = allay.getLocation();
		if (s.flight == null) {
			// Hold: the AI is off, so nothing should move it; put it back if something (a push) did.
			if (l.distanceSquared(s.anchor) > 0.01) { s.corrections++; allay.teleport(withLook(s.anchor, l)); }
			allay.setVelocity(new org.bukkit.util.Vector());
			return;
		}
		World w = allay.getWorld();
		double hw = allay.getWidth() / 2, h = allay.getHeight();
		FlightStepper.Collider world = p -> w.hasCollisionsIn(new BoundingBox(p.x() - hw, p.y(), p.z() - hw, p.x() + hw, p.y() + h, p.z() + hw));
		Vec3 next = s.flight.step(new Vec3(l.getX(), l.getY(), l.getZ()), world);
		Location to = new Location(w, next.x(), next.y(), next.z());
		Vec3 t = s.flight.target();
		to.setDirection(new org.bukkit.util.Vector(t.x() - next.x(), 0, t.z() - next.z()).normalize());
		if (Double.isNaN(to.getYaw())) to.setYaw(l.getYaw());
		to.setPitch(0);
		allay.teleport(to);
		switch (s.flight.phase()) {
			case ARRIVED -> { s.status = "arrived"; s.anchor = to; s.flight = null; }
			case NO_PATH -> { s.status = "no_path"; s.anchor = to; s.flight = null; }
			case MOVING -> { }
		}
	}

	private void tickB(Allay allay, Spiked s) {
		if (s.goal == null) return;
		if (allay.getLocation().distance(s.goal) <= 1.0) { s.status = "arrived"; s.goal = null; return; }
		if (!allay.getPathfinder().hasPath()) allay.getPathfinder().moveTo(s.goal, 1.0);
	}

	private static Location withLook(Location to, Location from) {
		Location c = to.clone();
		c.setYaw(from.getYaw());
		c.setPitch(from.getPitch());
		return c;
	}
}
