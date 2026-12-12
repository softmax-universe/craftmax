package com.softmax.craftmax.adapter.core;

import java.util.LinkedHashMap;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.function.LongSupplier;

/** One movement task per body. Clock is monotonic milliseconds, supplied by the host/tests. */
public final class TaskRunner {
    public interface Events { void stuck(String task, Map<String, Object> pos); }
    private final BodyPort body;
    private final LongSupplier clock;
    private final Events events;
    private Task task;
    private Task ticking;

    private static final class Task {
        final Action action;
        final Consumer<Result> done;
        final BooleanSupplier authority;
        final Runnable retired;
        final List<Runnable> stopped=new ArrayList<>();
        String cancellation;
        boolean finishing;
        final long deadline, until;
        FlightStepper flight;
        BlockWork blocks;
        AreaWork area;
        SurvivalWork survival;
        RecipeWork recipe;
        boolean container;
        boolean stuck;
        Vec3 progressPos;
        long lastProgress;
        Task(Action action, Consumer<Result> done, long now, BooleanSupplier authority, Runnable retired) {
            this.action = action; this.done = done;
            this.authority = authority;
            this.retired = retired;
            deadline = now + action.deadlineS() * 1000L;
            until = now + ((Number) action.args().getOrDefault("seconds", 0)).longValue() * 1000L;
        }
    }

    public TaskRunner(BodyPort body, LongSupplier clock, Events events) {
        this.body = body; this.clock = clock; this.events = events;
    }
    public String activeId() { return task == null ? null : task.action.id(); }
    public static Map<String, Object> pos(Vec3 p) {
        return Map.of("x", (int) Math.floor(p.x()), "y", (int) Math.floor(p.y()), "z", (int) Math.floor(p.z()));
    }
    public void submit(Action a, Consumer<Result> done) {
        submit(a, done, () -> true);
    }
    /** Host-captured authority belongs to this task, never the latest instruction.
     * Keep it through every tick and host callback; Stop remains unconditional. */
    public void submit(Action a, Consumer<Result> done, BooleanSupplier authority) {
        submit(a,done,authority,()->{});
    }
    /** Retirement runs even if host cancellation cleanup throws. */
    public void submit(Action a, Consumer<Result> done, BooleanSupplier authority, Runnable retired) {
        Objects.requireNonNull(authority);
        Objects.requireNonNull(retired);
        if (a.op().equals("mc.stop")) {
            Task previous=task;
            String id = activeId();
            cancel("stopped");
            Map<String, Object> evidence = new LinkedHashMap<>();
            evidence.put("cancelled", id);
            Runnable acknowledge=()->done.accept(new Result("done", "stopped", "", evidence));
            // A Stop is not confirmed while a synchronous preview compensation
            // or host cleanup still has effects left to perform.
            if(previous!=null && task==previous && (previous.cancellation!=null || previous.finishing))
                previous.stopped.add(acknowledge);
            else acknowledge.run();
            return;
        }
        if (!authority.getAsBoolean()) { done.accept(Result.rejected("interrupted", "task authority unavailable")); return; }
        String policy = body.workRefusal();
        if (policy != null) { done.accept(Result.rejected(policy, "host work policy refused")); return; }
        if (a.op().equals("mc.query") && "owner".equals(a.args().get("what"))) {
            if (!a.delegation().isEmpty()) { done.accept(Result.rejected("authority_revoked", "owner pose is not delegated")); return; }
            Map<String,Object> evidence = new LinkedHashMap<>();
            evidence.put("what", "owner"); evidence.put("owner_snapshot", body.ownerSnapshot());
            done.accept(new Result("done", "queried", "", evidence)); return;
        }
        if (a.op().equals("mc.query") && body.blocks() != null) {
            Map<String,Object> args = a.args();
            if ("structure".equals(args.get("what")) && !args.containsKey("seed") && a.delegation().isEmpty()) {
                var snapshot = body.ownerSnapshot();
                if (snapshot != null && snapshot.get("looking_at") instanceof Map<?,?> target) {
                    args = new LinkedHashMap<>(args);
                    args.put("seed", StructureQuery.cell(target).wire());
                }
            }
            done.accept(new Result("done", "queried", "", body.blocks().query((String)args.get("what"), args))); return;
        }
        boolean blockAction = a.op().equals("mc.dig") || a.op().equals("mc.place");
        boolean areaAction = AreaWork.supports(a.op()) && body.blocks() != null;
        boolean containerAction = ContainerWork.supports(a.op()) && body.containers() != null;
        boolean survivalAction = SurvivalWork.supports(a.op()) && body.survival() != null;
        boolean recipeAction = RecipeWork.OPS.contains(a.op()) && body.recipes() != null;
        if (!a.op().equals("mc.goto") && !a.op().equals("mc.follow") && !(blockAction && body.blocks() != null) && !containerAction && !areaAction && !survivalAction && !recipeAction) {
            done.accept(Result.rejected("unsupported", "operation not advertised")); return;
        }
        if (task != null) { done.accept(Result.rejected("busy", "one task per body")); return; }
        if (recipeAction) {
            task = new Task(a, done, clock.getAsLong(), authority, retired);
            task.recipe = body.recipes().start(a); return;
        }
        if (survivalAction) {
            task = new Task(a, done, clock.getAsLong(), authority, retired);
            task.survival = new SurvivalWork(body, a, clock.getAsLong()); return;
        }
        if (areaAction) {
            AreaWork area;
            try { area = new AreaWork(body, a); }
            catch (IllegalArgumentException e) { done.accept(Result.rejected("invalid_region", e.getMessage())); return; }
            task = new Task(a, done, clock.getAsLong(), authority, retired); task.area = area; return;
        }
        if (containerAction) {
            String gate = body.containers().check(a);
            if (gate != null) { done.accept(Result.rejected(gate, "container rule refused")); return; }
            task = new Task(a, done, clock.getAsLong(), authority, retired); task.container = true; return;
        }
        if (blockAction) {
            String gate = body.blocks().check(a, null);
            if (gate != null) { done.accept(Result.rejected(gate, "block rule refused")); return; }
            BlockWork work = new BlockWork(body.blocks(), a, clock.getAsLong());
            String code = work.check();
            if (code != null) { done.accept(Result.rejected(code, "block rule refused")); return; }
            task = new Task(a, done, clock.getAsLong(), authority, retired); task.blocks = work; return;
        }
        if (targetsOwner(a) || (a.args().get("player") instanceof String player && player.equals(body.ownerId()))) {
            if (body.ownerPosition() == null) {
                done.accept(Result.rejected("no_owner_online", "owner unavailable")); return;
            }
        }
        Vec3 target = target(a);
        if (target == null) { done.accept(new Result("failed", "no_path", "target unavailable in this world", Map.of("pos", pos(body.position())))); return; }
        body.prepareTravel(target);
        if (!body.canRoam(target)) { done.accept(Result.rejected("not_in_claim", "outside roam area")); return; }
        task = new Task(a, done, clock.getAsLong(), authority, retired);
        task.progressPos = body.position(); task.lastProgress = clock.getAsLong();
    }
    /** Omission means the body's owner, never the requester or an arbitrary nearby player. */
    public static boolean targetsOwner(Action a) {
        return (a.op().equals("mc.follow") || a.op().equals("mc.goto"))
            && !a.args().containsKey("entity") && !a.args().containsKey("player")
            && !a.args().containsKey("x") && !a.args().containsKey("y") && !a.args().containsKey("z");
    }
    private Vec3 target(Action a) {
        if (targetsOwner(a) || (a.args().get("player") instanceof String player && player.equals(body.ownerId()))) return body.ownerPosition();
        for (String key : new String[]{"entity", "player"})
            if (a.args().get(key) instanceof String id) return body.targetPosition(id);
        return new Vec3(number(a, "x"), number(a, "y"), number(a, "z"));
    }
    private static double number(Action a, String key) { return ((Number) a.args().get(key)).doubleValue(); }
    public void tick() {
        Task t = task;
        if (t == null || ticking != null || t.finishing) return;
        ticking=t;
        try { tickTask(t); }
        finally {
            ticking=null;
            if(task==t && t.cancellation!=null) finish("cancelled",t.cancellation);
        }
    }
    private void tickTask(Task t) {
        if (!permitted(t)) return;
        long now = clock.getAsLong();
        boolean follow = t.action.op().equals("mc.follow");
        // Equal duration/deadline means a completed follow, not a spurious timeout.
        if (follow && now >= t.until && t.until <= t.deadline) { finish("done", "deadline_reached"); return; }
        if (now >= t.deadline) { finish("timed_out", "deadline"); return; }
        if (t.recipe != null) {
            Result result = t.recipe.tick(now, () -> permitted(t) && clock.getAsLong() < t.deadline);
            if (result != null && task == t) {
                if (!result.status().equals("done") && clock.getAsLong() >= t.deadline) finish("timed_out", "deadline");
                else { body.stopNavigation(); complete(t,result); }
            }
            return;
        }
        if (t.survival != null) {
            Result result = t.survival.tick(now, () -> permitted(t) && clock.getAsLong() < t.deadline);
            if (result != null && task == t) {
                if(clock.getAsLong() >= t.deadline) { finish("timed_out", "deadline"); return; }
                body.stopNavigation(); complete(t,result);
            }
            return;
        }
        if (t.area != null) {
            Result result = t.area.tick(now, () -> permitted(t) && clock.getAsLong() < t.deadline);
            if (result != null && task == t) {
                if (clock.getAsLong() >= t.deadline && !result.status().equals("done")) finish("timed_out", "deadline");
                else { complete(t,result); }
            }
            return;
        }
        if (t.container) {
            Result result = body.containers().commit(t.action, () -> permitted(t) && clock.getAsLong() < t.deadline);
            if (task == t) {
                if (clock.getAsLong() >= t.deadline && !result.status().equals("done")) finish("timed_out", "deadline");
                else { complete(t,result); }
            }
            return;
        }
        if (t.blocks != null) {
            Result result = t.blocks.tick(now, () -> permitted(t) && clock.getAsLong() < t.deadline);
            if (result != null && task == t) {
                if (!result.status().equals("done") && clock.getAsLong() >= t.deadline) finish("timed_out", "deadline");
                else { complete(t,result); }
            }
            return;
        }
        Vec3 target = target(t.action);
        if (target == null) { finish("failed", "interrupted"); return; }
        body.prepareTravel(target);
        if (!body.canRoam(target)) { finish("failed", "no_path"); return; }
        double radius = ((Number) t.action.args().getOrDefault(follow ? "dist" : "r", 1)).doubleValue();
        if (body.position().distance(target) <= radius) {
            if (!follow) finish("done", "arrived");
            else { t.flight = null; t.lastProgress = now; t.progressPos = body.position(); }
            return;
        }
        if (body.fastTravel() && !body.walks() && body.position().distance(target) > 32) {
            Vec3 spot = findOpenNear(target);
            if (spot != null && permitted(t) && clock.getAsLong() < t.deadline) body.move(spot);
        }
        if (task != t) return;
        if(body.walks()) body.navigate(target,radius,now,() -> permitted(t) && clock.getAsLong()<t.deadline);
        else {
            boolean toOwner = targetsOwner(t.action) || (t.action.args().get("player") instanceof String player && player.equals(body.ownerId()));
            double dist = body.position().distance(target);
            if (toOwner && (dist > 32.0 || (t.stuck && now - t.lastProgress >= 3000))) {
                Vec3 spot = findOpenNear(target);
                if (spot != null) {
                    body.move(spot);
                    t.flight = null;
                }
            }
            if (task != t || t.cancellation!=null) return;
            if (body.position().distance(target) > radius) {
                double speed = toOwner && body.position().distance(target) > 12.0 ? 0.8 : 0.4;
                if (t.flight == null || t.flight.target().distance(target) > 0.25)
                    t.flight = new FlightStepper(target, speed, radius, 60);
                body.move(t.flight.step(body.position(), body::blocked));
            }
        }
        if (task != t || t.cancellation!=null) return; // A host border handoff may synchronously cancel during move.
        if (body.position().distance(t.progressPos) > 0.05) {
            t.progressPos = body.position(); t.lastProgress = now;
        }
        if (now - t.lastProgress >= 3000 && !t.stuck) {
            t.stuck = true; events.stuck(t.action.id(), pos(body.position()));
        }
        // Arrival must use the actual body position: a platform may refuse a move.
        if (body.position().distance(target) <= radius) {
            if (!follow) finish("done", "arrived");
            else t.flight = null;
        } else if (!body.walks() && t.flight != null && t.flight.phase() == FlightStepper.Phase.NO_PATH) {
            // FlightStepper's retry budget is ticks, not elapsed time. Catch-up ticks
            // may exhaust it before three monotonic seconds; only the clock gate above
            // may publish stuck. Retry navigation without inventing elapsed time.
            // A stuck notification is not a result. Retry in case the obstruction is removed.
            t.flight = null;
        } else if (!body.walks() && t.flight != null && t.flight.phase() == FlightStepper.Phase.ARRIVED) {
            t.flight = null; // proposed arrival was refused by the platform; retry until the deadline
        }
    }
    private Vec3 findOpenNear(Vec3 target) {
        double[][] offsets = {{0, 1, 0}, {1, 1, 0}, {-1, 1, 0}, {0, 1, 1}, {0, 1, -1}, {0, 2, 0}, {1, 0, 0}, {-1, 0, 0}};
        for (double[] o : offsets) {
            Vec3 c = target.add(o[0], o[1], o[2]);
            if (!body.blocked(c) && body.canRoam(c)) return c;
        }
        return null;
    }
    private boolean permitted(Task t) {
        if (task != t || t.cancellation!=null || t.finishing) return false;
        if (!t.authority.getAsBoolean()) { cancel("interrupted"); return false; }
        String refusal = body.workRefusal();
        if (refusal != null) { cancel(refusal); return false; }
        return true;
    }
    public void cancel(String code) {
        Task t=task;
        if(t==null || t.finishing) return;
        // A protection callback can cancel with a placement preview installed.
        // Deny further work now; retire only after its original finally restores.
        if(ticking==t) { if(t.cancellation==null) t.cancellation=code;return; }
        finish("cancelled",code);
    }
    private void complete(Task t,Result result) {
        if(t.cancellation!=null) { finish("cancelled",t.cancellation);return; }
        task=null;t.retired.run();t.done.accept(result);
    }
    private void finish(String status, String code) {
        Task t = task;t.finishing=true;
        if(t.cancellation!=null) { status="cancelled";code=t.cancellation; }
        Result result;
        try {
            body.stopNavigation();
            if (t.blocks != null) t.blocks.cancel();
            if (t.area != null) t.area.cancel();
            if (t.survival != null) t.survival.cancel();
            if (t.recipe != null) t.recipe.cancel();
            result=new Result(status, code, "", t.recipe != null ? t.recipe.evidence() : t.survival != null ? t.survival.evidence() : t.area == null ? Map.of("pos", pos(body.position())) : t.area.evidence());
        } finally {
            task=null;t.retired.run();
        }
        try { t.done.accept(result); }
        finally { for(Runnable acknowledge:t.stopped) acknowledge.run(); }
    }
}
