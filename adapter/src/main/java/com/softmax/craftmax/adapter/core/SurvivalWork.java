package com.softmax.craftmax.adapter.core;

import java.util.Map;
import java.util.Set;
import java.util.function.BooleanSupplier;

/** Optional body mechanics; host ports own protection, inventory and visible world reads. */
public final class SurvivalWork {
    public static final Set<String> OPS = Set.of("mc.interact", "mc.torch", "mc.harvest", "mc.till_sow", "mc.explore", "mc.vein_mine");
    /** Further host-ticked body acts: the port's commit is called every tick until it returns a result. */
    public static final Set<String> ACTS = Set.of("mc.attack", "mc.interact", "mc.ignite");
    public static final Set<String> HAZARDS = Set.of("mc.seal_liquid", "mc.escape_liquid", "mc.dig_down");
    public static boolean supports(String op) { return OPS.contains(op) || ACTS.contains(op) || HAZARDS.contains(op) || EscapeWork.OPS.contains(op); }
    public interface Port {
        /** Must check active before reads/effects and again after every protection callback.
         * Null means not finished: the same action is committed again on the next tick. */
        Result commit(Action action, BooleanSupplier active);
        default Result commit(Action action, long now, BooleanSupplier active) { return commit(action, active); }
        default void cancel(Action action) {}
        /** Ordinary, claim-filtered perception only. No hidden target search. */
        boolean found(Action action, BooleanSupplier active);
        default Map<String,Object> evidence(Action action) { return Map.of(); }
        default HazardWork.Port hazards() { return null; }
        default boolean enabled(String op) { return !EscapeWork.OPS.contains(op); }
        default EscapeWork.Port escapes() { return null; }
    }
    private final BodyPort body;
    private final Action action;
    private final Vec3 origin, target;
    private final long until;
    private FlightStepper flight;
    private HazardWork hazard;
    private EscapeWork escape;
    public SurvivalWork(BodyPort body, Action action, long now) {
        this.body = body; this.action = action;
        origin = body.position();
        int distance = ((Number)action.args().getOrDefault("distance", 16)).intValue();
        String dir = (String)action.args().getOrDefault("dir", "north");
        target = switch(dir) {
            case "south" -> new Vec3(origin.x(), origin.y(), origin.z()+distance);
            case "east" -> new Vec3(origin.x()+distance, origin.y(), origin.z());
            case "west" -> new Vec3(origin.x()-distance, origin.y(), origin.z());
            default -> new Vec3(origin.x(), origin.y(), origin.z()-distance);
        };
        until = now + ((Number)action.args().getOrDefault("seconds", 1)).longValue()*1000L;
    }
    public Result tick(long now, BooleanSupplier active) {
        if(!active.getAsBoolean()) return null;
        if(EscapeWork.OPS.contains(action.op())) {
            if(!body.survival().enabled(action.op()) || body.survival().escapes()==null) return Result.rejected("unsupported","escape operation disabled");
            if(escape==null) escape=new EscapeWork(body,body.survival().escapes(),action);
            return escape.tick(now,active);
        }
        if(HAZARDS.contains(action.op())) {
            if(body.survival().hazards()==null) return Result.rejected("unsupported","hazard port unavailable");
            if(hazard==null) hazard=new HazardWork(body,action);
            return hazard.tick(now,active);
        }
        if(!action.op().equals("mc.explore")) return body.survival().commit(action, now, active);
        boolean search = action.args().containsKey("block") || action.args().containsKey("entity");
        boolean found = search && body.survival().found(action, active);
        if(!active.getAsBoolean()) return null;
        if(found) return complete(true);
        if(body.position().distance(target)<=1 || now>=until) {
            if(search) return new Result("failed","none_found","no requested target perceived during bounded outing",Map.of("pos",TaskRunner.pos(body.position())));
            return complete(false);
        }
        // Every intermediate move is fenced by the existing body roam authority.
        if(!body.canRoam(target)) return Result.rejected("not_in_claim", "outing leaves authorized roam area");
        if(body.walks()) body.navigate(target, 1, now, active);
        else {
            if(flight==null) flight=new FlightStepper(target,.4,1,60);
            Vec3 next=flight.step(body.position(),body::blocked);
            if(active.getAsBoolean() && body.canRoam(next)) body.move(next,active);
        }
        if(!active.getAsBoolean()) return null;
        if(body.position().distance(target)<=1 && !search) return complete(false);
        return null;
    }
    private Result complete(boolean found) {
        body.stopNavigation();
        return new Result("done","explored","",Map.of("pos",TaskRunner.pos(body.position()),"found",found));
    }
    public Map<String,Object> evidence() { return escape!=null ? escape.evidence() : hazard==null ? body.survival().evidence(action) : hazard.evidence(); }
    public void resume() { flight = null; }
    public void cancel() { if(escape!=null) escape.cancel(); if(hazard!=null) hazard.cancel(); body.survival().cancel(action); body.stopNavigation(); }
}
