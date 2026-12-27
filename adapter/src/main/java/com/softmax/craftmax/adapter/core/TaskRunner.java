package com.softmax.craftmax.adapter.core;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;
import java.util.function.LongSupplier;

/** One movement task per body. Clock is monotonic milliseconds, supplied by the host/tests. */
public final class TaskRunner {
    private static final Set<String> SPATIAL = Set.of("heightmap", "can_reach", "voxel_projection", "blocks", "nearest_open");
    public interface Events { void stuck(String task, Map<String, Object> pos); }
    private final BodyPort body;
    private final LongSupplier clock;
    private final Events events;
    private Task task;
    private long owner;
    private String reflex;
    private long suspendedAt, unstuckUntil;
    public boolean suspended() { return reflex != null; }
    public long movementOwner() { return owner; }
    public boolean ownsMovement(long token) { return owner == token; }
    private static final String[] RUNGS = {"repath", "unstick", "dig", "tower", "altApproach"};

    private static final class Task {
        final Action action;
        final Consumer<Result> done;
        long deadline, until, paused;
        final long created, generation;
        int rung;
        Vec3 leg, legGoal;
        FlightStepper flight;
        BlockWork blocks;
        StepClear stepClear;
        BlockApproach blockApproach;
        AreaWork area;
        SurvivalWork survival;
        RecipeWork recipe;
        boolean container;
        boolean stuck;
        Vec3 progressPos;
        long lastProgress;
        Task(Action action, Consumer<Result> done, long now, long generation) {
            this.generation = generation;
            this.action = action; this.done = done; created = now;
            deadline = now + action.deadlineS() * 1000L;
            until = now + ((Number) action.args().getOrDefault("seconds", 0)).longValue() * 1000L;
        }
    }

    public TaskRunner(BodyPort body, LongSupplier clock, Events events) {
        this.body = body; this.clock = clock; this.events = events;
    }
    private Map<String,Object> nearestOpenQuery(Map<String,Object> args) {
        var result = new LinkedHashMap<>(LocalGeometryQuery.nearestOpen(body,args));
        result.put("what","nearest_open");return result;
    }
    public String activeId() { return task == null ? null : task.action.id(); }
    public static Map<String, Object> pos(Vec3 p) {
        return Map.of("x", (int) Math.floor(p.x()), "y", (int) Math.floor(p.y()), "z", (int) Math.floor(p.z()));
    }
    public void submit(Action a, Consumer<Result> done) {
        if (a.op().equals("mc.stop")) {
            String id = activeId();
            cancel("stopped");
            Map<String, Object> evidence = new LinkedHashMap<>();
            evidence.put("cancelled", id);
            done.accept(new Result("done", "stopped", "", evidence));
            return;
        }
        long generation = body.authorityGeneration();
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
            String what = (String)args.get("what");
            if (body.blocks().unsupportedQuery(what)) { done.accept(Result.rejected("unsupported", "query not available on this host")); return; }
            try {
                done.accept(new Result("done", "queried", "", what.equals("nearest_open") ? nearestOpenQuery(args) : body.blocks().query(what, args)));
            } catch (IllegalArgumentException e) {
                if (!SPATIAL.contains(what)) throw e;
                done.accept(Result.rejected("bad_args", String.valueOf(e.getMessage())));
            }
            return;
        }
        boolean blockAction = a.op().equals("mc.dig") || a.op().equals("mc.place");
        boolean areaAction = AreaWork.supports(a.op()) && body.blocks() != null;
        boolean containerAction = ContainerWork.supports(a.op()) && body.containers() != null;
        boolean survivalAction = SurvivalWork.supports(a.op()) && body.survival() != null;
        boolean recipeAction = RecipeWork.OPS.contains(a.op()) && body.recipes() != null;
        if (!a.op().equals("mc.goto") && !a.op().equals("mc.follow") && !(blockAction && body.blocks() != null) && !containerAction && !areaAction && !survivalAction && !recipeAction) {
            done.accept(Result.rejected("unsupported", "operation not advertised")); return;
        }
        if (SurvivalWork.HAZARDS.contains(a.op()) && survivalAction &&
            (body.survival().hazards()==null || !body.survival().hazards().enabled(a.op()))) {
            done.accept(Result.rejected("unsupported","hazard operation disabled")); return;
        }
        if (task != null) { done.accept(Result.rejected("busy", "one task per body")); return; }
        if (recipeAction) {
            task = newTask(a, done, generation);
            task.recipe = body.recipes().start(a); return;
        }
        if (survivalAction) {
            task = newTask(a, done, generation);
            task.survival = new SurvivalWork(body, a, clock.getAsLong()); return;
        }
        if (areaAction) {
            if (a.op().equals("mc.fill_area") && !"replace_air".equals(a.args().getOrDefault("mode", "replace_air"))
                && !body.blocks().creativeAreaPlace()) {
                done.accept(Result.rejected("unsupported", "replacement requires creative area placement")); return;
            }
            AreaWork area;
            try { area = new AreaWork(body, a); }
            catch (IllegalArgumentException e) { done.accept(Result.rejected("invalid_region", e.getMessage())); return; }
            task = newTask(a, done, generation); task.area = area; return;
        }
        if (containerAction) {
            String gate = body.containers().check(a);
            if (gate != null) { done.accept(Result.rejected(gate, "container rule refused")); return; }
            task = newTask(a, done, generation); task.container = true; return;
        }
        if (blockAction) {
            String gate = body.blocks().check(a, null);
            if (body.autoApproachBlock() && needsApproach(a, gate)) {
                // One owner for out_of_reach and self-overlap: a bounded BlockApproach, no StepClear.
                task = newTask(a, done, generation); task.blockApproach = new BlockApproach(body); return;
            }
            if (a.op().equals("mc.place") && "occupied".equals(gate) && body.blocks().selfOverlap(a)) {
                Task pending = newTask(a, done, generation);
                task = pending;
                StepClear clear = new StepClear(body,a);
                if(task==pending)pending.stepClear=clear;
                return;
            }
            if (gate != null) { done.accept(Result.rejected(gate, "block rule refused")); return; }
            BlockWork work = new BlockWork(body.blocks(), a, clock.getAsLong());
            String code = work.check();
            if (code != null) { done.accept(Result.rejected(code, "block rule refused")); return; }
            task = newTask(a, done, generation); task.blocks = work; return;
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
        task = newTask(a, done, generation);
        task.progressPos = body.position(); task.lastProgress = clock.getAsLong();
    }
    private boolean needsApproach(Action a, String gate) {
        return "out_of_reach".equals(gate) || (a.op().equals("mc.place") && "occupied".equals(gate) && body.blocks().selfOverlap(a));
    }
    private void failBlock(Task t, String note) {
        if (task != t || suspended()) return;
        task = null; owner++;
        t.blockApproach.stop(); body.stopNavigation();
        t.done.accept(new Result("failed", "interrupted", note, Map.of("pos", pos(body.position()))));
    }
    /** True once the single block is reachable and the ordinary BlockWork may start. */
    private boolean blockApproachReady(Task t, long now, java.util.function.BooleanSupplier active) {
        BlockApproach ap = t.blockApproach;
        AreaWork.Cell cell = new AreaWork.Cell(((Number) t.action.args().get("x")).intValue(),
            ((Number) t.action.args().get("y")).intValue(), ((Number) t.action.args().get("z")).intValue());
        boolean dig = t.action.op().equals("mc.dig");
        for (int pass = 0; pass < 2; pass++) {
            String gate = body.blocks().check(t.action, null);
            if (task != t || !permitted(t)) return false;
            if (gate == null) {
                ap.stop(); t.blockApproach = null;
                t.blocks = new BlockWork(body.blocks(), t.action, now - t.paused);
                return true;
            }
            boolean approach = needsApproach(t.action, gate);
            if (!active.getAsBoolean()) return false;
            if (!approach) { failBlock(t, gate); return false; }
            if (ap.exhausted(clock.getAsLong())) { failBlock(t, "out_of_reach"); return false; }
            if (ap.active()) {
                BlockApproach.Step moved = ap.step(now, () -> active.getAsBoolean() && !ap.expired(clock.getAsLong()));
                if (!active.getAsBoolean()) return false;
                if (ap.expired(clock.getAsLong())) {
                    failBlock(t, "out_of_reach");
                    return false;
                }
                if (moved != BlockApproach.Step.DONE) return false;
                continue;
            }
            boolean started = ap.start(c -> t.action, cell, List.of(cell), dig, now);
            if (active.getAsBoolean() && (!started || ap.expired(clock.getAsLong()))) failBlock(t, "out_of_reach");
            return false;
        }
        return false;
    }
    private Task newTask(Action a, Consumer<Result> done, long generation) {
        owner++;
        return new Task(a, done, clock.getAsLong(), generation);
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
    /** Also called by native presence before cosmetic effects, including while idle. */
    public boolean tickReflexes() {
        long now = clock.getAsLong();
        String refusal = body.workRefusal();
        if (refusal != null) { cancel(refusal); return false; }
        String hit = body.reflex();
        if (hit == null && now < unstuckUntil) hit = "unstuck";
        if (hit != null) {
            if (reflex == null) { suspendedAt = now; owner++; body.stopNavigation(); }
            reflex = hit;
            if (task != null && task.paused + Math.max(0, now - Math.max(suspendedAt, task.created)) >= 12000) {
                finish("failed", "interrupted", "reflex_suspension:" + hit); // bounded act suspension; idle self-preservation continues
            }
            long token = owner;
            body.reflexStep(hit, now, () -> owner == token && reflex != null && body.workRefusal() == null && owner == token);
            return true;
        }
        if (reflex != null) {
            owner++; reflex = null; unstuckUntil = 0; body.stopNavigation();
            if (task != null) {
                long pause = Math.max(0, now - Math.max(suspendedAt, task.created));
                long extend = Math.min(pause, Math.max(0L, 12000L - task.paused));
                task.deadline += extend; task.until += extend; task.paused += extend;
                task.flight = null; task.leg = null;
                Task resumed = task;
                if (resumed.blockApproach != null) {
                    resumed.blockApproach.stop();
                    if (task != resumed) return false;
                    resumed.blockApproach.clearAttempts();
                }
                if (resumed.blocks != null) {
                    resumed.blocks.cancel();
                    BlockWork fresh = new BlockWork(body.blocks(), resumed.action, now - resumed.paused);
                    if (task != resumed) { fresh.cancel(); return false; }
                    resumed.blocks = fresh;
                }
                if (task.area != null) task.area.resume();
                if (task.survival != null) task.survival.resume();
                if (task == resumed) { resumed.progressPos = body.position(); resumed.lastProgress = now; }
            }
        }
        return false;
    }
    public void tick() {
        if (tickReflexes()) return;
        Task t = task;
        if (t == null) return;
        if (!permitted(t)) return;
        long token = owner;
        java.util.function.BooleanSupplier active = () -> owner == token && permitted(t) && owner == token && !suspended() && clock.getAsLong() < t.deadline;
        long now = clock.getAsLong();
        boolean follow = t.action.op().equals("mc.follow");
        if (timeExpired(t, now)) return;
        if (t.recipe != null) {
            Result result = t.recipe.tick(now - t.paused, active);
            if (result != null && task == t) {
                if (!result.status().equals("done") && clock.getAsLong() >= t.deadline) finish("timed_out", "deadline");
                else { body.stopNavigation(); task = null; owner++; t.done.accept(result); }
            }
            return;
        }
        if (t.survival != null) {
            Result result = t.survival.tick(now - t.paused, active);
            if (result != null && task == t) {
                if(clock.getAsLong() >= t.deadline) { finish("timed_out", "deadline"); return; }
                body.stopNavigation(); task = null; owner++; t.done.accept(result);
            }
            return;
        }
        if (t.area != null) {
            Result result = t.area.tick(now - t.paused, active);
            if (result != null && task == t) {
                if (clock.getAsLong() >= t.deadline && !result.status().equals("done")) finish("timed_out", "deadline");
                else { task = null; owner++; t.done.accept(result); }
            }
            return;
        }
        if (t.container) {
            Result result = body.containers().commit(t.action, active);
            if (task == t) {
                if (clock.getAsLong() >= t.deadline && !result.status().equals("done")) finish("timed_out", "deadline");
                else { task = null; owner++; t.done.accept(result); }
            }
            return;
        }
        if (t.blockApproach != null && (!blockApproachReady(t, now, active) || task != t)) return;
        if (t.stepClear != null) {
            Result clear = t.stepClear.tick(now, active);
            if (clear == null || task != t) return;
            if (!clear.status().equals("done")) {body.stopNavigation();task=null;owner++;t.done.accept(clear);return;}
            String gate=body.blocks().check(t.action,null);
            if(task!=t || !permitted(t) || timeExpired(t,clock.getAsLong()))return;
            if(gate!=null) {task=null;t.done.accept(new Result("failed","interrupted",gate,Map.of()));return;}
            t.stepClear=null; t.blocks=new BlockWork(body.blocks(),t.action,now - t.paused);
        }
        if (t.blocks != null) {
            Result result = t.blocks.tick(now - t.paused, active);
            if (result != null && task == t) {
                if (!result.status().equals("done") && clock.getAsLong() >= t.deadline) finish("timed_out", "deadline");
                else { task = null; owner++; t.done.accept(result); }
            }
            return;
        }
        Vec3 target = target(t.action);
        if (target == null) { finish("failed", "interrupted"); return; }
        body.prepareTravel(target);
        if (!body.canRoam(target)) { finish("failed", "no_path"); return; }
        double radius = ((Number) t.action.args().getOrDefault(follow ? "dist" : "r", 1)).doubleValue();
        if (body.position().distance(target) <= radius) {
            if (!settle(t,target)) return;
            if (!follow) finish("done", "arrived");
            else { t.flight = null; t.lastProgress = now; t.progressPos = body.position(); }
            return;
        }
        if (body.fastTravel() && !body.walks() && body.position().distance(target) > 32) {
            Vec3 spot = findOpenNear(target);
            if (spot != null && permitted(t) && clock.getAsLong() < t.deadline) body.move(spot, active);
        }
        if (task != t) return;
        boolean toOwner = targetsOwner(t.action) || (t.action.args().get("player") instanceof String player && player.equals(body.ownerId()));
        if(body.walks()) {
            if (t.leg == null || t.legGoal.distance(target) > .25 || body.position().distance(t.leg) <= 1) {
                t.legGoal = target;
                Vec3 here = body.position(); double flat = Math.hypot(target.x()-here.x(), target.z()-here.z());
                t.leg = flat > 48 ? here.add((target.x()-here.x())*32/flat, 0, (target.z()-here.z())*32/flat) : target;
                if (body.blocked(t.leg)) t.leg = target;
            }
            body.navigate(t.leg, t.leg.equals(target) ? radius : 1, now, active);
        }
        else {
            double dist = body.position().distance(target);
            if (toOwner && (dist > 32.0 || (t.stuck && now - t.lastProgress >= 3000))) {
                Vec3 spot = findOpenNear(target);
                if (spot != null) {
                    body.move(spot, active);
                    t.flight = null;
                }
            }
            if (task != t) return;
            if (body.position().distance(target) > radius) {
                double speed = toOwner && body.position().distance(target) > 12.0 ? 0.8 : 0.4;
                if (t.flight == null || t.flight.target().distance(target) > 0.25)
                    t.flight = new FlightStepper(target, speed, radius, 60);
                body.move(t.flight.step(body.position(), body::blocked), active);
            }
        }
        if (!active.getAsBoolean()) return; // Policy callbacks may synchronously revoke the executor.
        if (body.position().distance(t.progressPos) > 0.05) {
            t.progressPos = body.position(); t.lastProgress = now; t.rung = 0;
        }
        if (now - t.lastProgress >= 3000 && !t.stuck) {
            t.stuck = true; events.stuck(t.action.id(), pos(body.position()));
        }
        if (body.walks() && now - t.lastProgress >= 3000) {
            if (t.rung == RUNGS.length) { finish("failed", "stuck"); return; }
            String rung = RUNGS[t.rung++]; t.lastProgress = now;
            // An intermediate geometric leg is only a hint. Repath to the actual
            // goal before escalating: a solid/unreachable waypoint is not a blocked trip.
            if (rung.equals("repath")) { t.leg = target; t.legGoal = target; }
            body.recoverNavigation(rung, target, now, active);
            if (rung.equals("unstick") && active.getAsBoolean()) {
                unstuckUntil = now + 800;
                tickReflexes(); return;
            }
            if (!active.getAsBoolean()) return;
        }
        // Arrival must use the actual body position: a platform may refuse a move.
        if (body.position().distance(target) <= radius) {
            if (!settle(t,target)) return;
            if (!follow) finish("done", "arrived");
            else t.flight = null;
        } else if (!body.walks() && t.flight != null && t.flight.phase() == FlightStepper.Phase.NO_PATH) {
            // Creative fast travel also gets a sealed-in body out to any other goto destination.
            if (toOwner || !follow && body.fastTravel()) {
                Vec3 before = body.position();
                Vec3 spot = !toOwner && !body.blocked(target) ? target : findOpenNear(target);
                // A target on a block corner or inside a wall: try around its cell centre too.
                if (spot == null && !toOwner)
                    spot = findOpenNear(new Vec3(Math.floor(target.x())+.5, Math.floor(target.y())+.1, Math.floor(target.z())+.5));
                if (spot != null && !spot.equals(before)) {
                    body.move(spot, active);
                    if (task != t || !active.getAsBoolean()) return;
                    if (!body.position().equals(before)) {
                        t.flight = null;
                        return;
                    }
                }
            }
            // Exhausted flight search is terminal, independently of the clock-based stuck notification.
            finish("failed", "no_path");
        } else if (!body.walks() && t.flight != null && t.flight.phase() == FlightStepper.Phase.ARRIVED) {
            t.flight = null; // proposed arrival was refused by the platform; retry until the deadline
        }
    }
    private boolean timeExpired(Task t, long now) {
        // Equal duration/deadline means a completed follow, not a spurious timeout.
        if (t.action.op().equals("mc.follow") && now >= t.until && t.until <= t.deadline) {
            finish("done", "deadline_reached"); return true;
        }
        if (now >= t.deadline) { finish("timed_out", "deadline"); return true; }
        return false;
    }
    private boolean settle(Task t, Vec3 target) {
        if (!permitted(t)) return false;
        if (timeExpired(t, clock.getAsLong())) return false;
        if (targetsOwner(t.action) || (t.action.args().get("player") instanceof String player && player.equals(body.ownerId()))) {
            // Claim checks can synchronously move the owner. Retry the next tick
            // against a fresh target rather than pose/complete at the stale one.
            if (!target.equals(body.ownerPosition())) return false;
            long token = owner;
            body.faceTravelTarget(target, () -> owner == token && permitted(t) && owner == token && !suspended() && clock.getAsLong() < t.deadline);
        }
        if (!permitted(t)) return false;
        if (timeExpired(t, clock.getAsLong())) return false;
        return true;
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
        if (task != t) return false;
        String refusal = body.workRefusal();
        if (body.authorityGeneration() != t.generation) refusal = "authority_revoked";
        if (refusal != null) { cancel(refusal); return false; }
        return task == t && !suspended();
    }
    public void cancel(String code) {
        boolean wasReflex = suspended();
        owner++; reflex = null; unstuckUntil = 0;
        if (task != null) finish("cancelled", code);
        else if (wasReflex) body.stopNavigation();
    }
    private void finish(String status, String code) { finish(status, code, ""); }
    /** The note names the cause so identical wire codes stay distinguishable in receipts. */
    private void finish(String status, String code, String note) {
        Task t = task; task = null; owner++;
        body.stopNavigation();
        if (t.blocks != null) t.blocks.cancel();
        if (t.blockApproach != null) t.blockApproach.stop();
        if (t.area != null) t.area.cancel();
        if (t.survival != null) t.survival.cancel();
        if (t.recipe != null) t.recipe.cancel();
        Map<String,Object> evidence = new java.util.LinkedHashMap<>(t.recipe != null ? t.recipe.evidence() : t.survival != null ? t.survival.evidence() : t.area == null ? Map.of("pos", pos(body.position())) : t.area.evidence());
        if (code.equals("no_path") && t.action.op().equals("mc.goto")) {
            Vec3 target=target(t.action);
            if(target!=null && target.distance(body.position())<=16) {
                var cell=new StructureQuery.Cell((int)Math.floor(target.x()),(int)Math.floor(target.y()),(int)Math.floor(target.z()));
                evidence.put("nearest_open",LocalGeometryQuery.nearestOpen(body,cell,3));
                if(body.blocks()!=null && !body.blocks().unsupportedQuery("blocks")) {
                    // Advisory evidence must never swallow the terminal navigation receipt.
                    try {
                        var grid=body.blocks().query("blocks",Map.of("min",cell.wire(),"max",cell.wire()));
                        var palette=(java.util.List<?>)grid.get("palette");
                        var cells=(java.util.List<?>)grid.get("cells");
                        evidence.put("target_block",palette.get(((Number)cells.get(0)).intValue()));
                    } catch (IllegalArgumentException unavailable) {
                        evidence.put("target_block","unknown");
                    }
                }
            }
        }
        t.done.accept(new Result(status, code, note, evidence));
    }
}
