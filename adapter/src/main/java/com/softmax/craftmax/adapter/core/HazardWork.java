package com.softmax.craftmax.adapter.core;

import java.util.*;
import java.util.function.BooleanSupplier;

/** Bounded hazard plans, composed in SurvivalWork's existing single task slot. */
public final class HazardWork {
    public record Cell(int x,int y,int z) {
        public Cell add(int dx,int dy,int dz) { return new Cell(x+dx,y+dy,z+dz); }
        public Vec3 feet() { return new Vec3(x+.5,y,z+.5); }
        public Map<String,Object> wire() { return Map.of("x",x,"y",y,"z",z); }
    }
    public record View(String block,boolean source,boolean air,boolean solid) {
        public boolean liquid() { return block.equals("minecraft:water") || block.equals("minecraft:lava"); }
    }
    public interface Port {
        boolean enabled(String op);
        /** Null for unauthorized, unloaded or invisible cells; authorization precedes reads. */
        View observe(Cell cell,BooleanSupplier active);
        /** Restrictive safety predicate, never discloses hidden block identities. */
        boolean safeDig(Cell cell,BooleanSupplier active);
        boolean dryStand(Cell cell,BooleanSupplier active);
        /** Replaces only the exact visible liquid through normal protection/inventory rails. */
        Result seal(Cell cell,String liquid,String block,BooleanSupplier active);
    }
    private final BodyPort body;
    private final Action action;
    private final Port port;
    private final Cell origin;
    private final List<Map<String,Object>> changed=new ArrayList<>();
    private BlockWork dig;
    private Cell digging, destination;
    private int descended;
    private String digOriginal;
    public HazardWork(BodyPort body,Action action) {
        this.body=body; this.action=action; port=body.survival().hazards(); origin=cell(body.position());
    }
    private static Cell cell(Vec3 p) { return new Cell((int)Math.floor(p.x()),(int)Math.floor(p.y()),(int)Math.floor(p.z())); }
    public Map<String,Object> evidence() {
        return Map.of("pos",TaskRunner.pos(body.position()),"changed",List.copyOf(changed),"descended",descended);
    }
    private Result refuse(String code) { return new Result(changed.isEmpty()?"rejected":"failed",changed.isEmpty()?code:"interrupted",code,evidence()); }
    public Result tick(long now,BooleanSupplier active) {
        // Also fence dynamic config changes before any hazard perception.
        if(!port.enabled(action.op())) return Result.rejected("unsupported","hazard operation disabled");
        if(!active.getAsBoolean()) return null;
        return switch(action.op()) {
            case "mc.seal_liquid" -> seal(active);
            case "mc.dig_down" -> descend(now,active);
            default -> escape(now,active);
        };
    }
    private Result seal(BooleanSupplier active) {
        if(!port.dryStand(cell(body.position()),active)) return refuse("unsafe");
        int radius=((Number)action.args().get("radius")).intValue();
        String liquid=(String)action.args().get("liquid");
        List<Cell> sources=new ArrayList<>(),flows=new ArrayList<>();
        for(int x=-radius;x<=radius;x++) for(int y=-radius;y<=radius;y++) for(int z=-radius;z<=radius;z++) {
            if(!active.getAsBoolean()) return null;
            if(x*x+y*y+z*z>radius*radius) continue;
            Cell c=origin.add(x,y,z); View v=port.observe(c,active);
            if(v!=null && v.block().equals(liquid)) (v.source()?sources:flows).add(c);
        }
        if(!active.getAsBoolean()) return null;
        sources.addAll(flows);
        if(sources.isEmpty()) return changed.isEmpty()?refuse("none_found"):new Result("done","sealed","visible reachable liquid sealed",evidence());
        if(changed.size()>=96) return new Result("failed","interrupted","96-cell seal budget exhausted",evidence());
        Cell c=sources.getFirst();
        Result r=port.seal(c,liquid,(String)action.args().get("block"),active);
        if(r!=null && r.status().equals("done")) changed.add(Map.of("pos",c.wire(),"from",liquid,"to",action.args().get("block")));
        else if(r!=null) return new Result(changed.isEmpty()?r.status():"failed",changed.isEmpty()?r.code():"interrupted",r.note(),evidence());
        return null;
    }
    private Result descend(long now,BooleanSupplier active) {
        int distance=((Number)action.args().get("dist")).intValue();
        if(destination!=null) {
            if(!port.dryStand(destination,active)) return refuse("hazard");
            move(destination,now,active);
            if(!active.getAsBoolean()) return null;
            if(body.position().distance(destination.feet())>.25) return null;
            descended++; destination=null;
        }
        if(descended>=distance) return new Result("done","descended","",evidence());
        Cell below=cell(body.position()).add(0,-1,0);
        BooleanSupplier safe=()->active.getAsBoolean() && port.safeDig(below,active) && active.getAsBoolean();
        if(!safe.getAsBoolean()) return refuse("hazard");
        View view=port.observe(below,active);
        if(view==null) return refuse("unsafe");
        if(view.air()) { destination=below; return null; }
        if(dig==null) {
            digging=below; digOriginal=view.block();
            Action primitive=new Action(action.id()+"/dig", "mc.dig",action.body(),action.deadlineS(),below.wire());
            String code=body.blocks().observeCheck(primitive);
            if(code!=null) return refuse(code);
            if(!safe.getAsBoolean()) return null;
            dig=new BlockWork(body.blocks(),primitive,now);
        }
        if(!below.equals(digging)) return refuse("unsafe");
        Result r=dig.tick(now,safe);
        if(r==null) return null;
        if(!r.status().equals("done")) return new Result("failed","interrupted",r.note(),evidence());
        changed.add(Map.of("pos",below.wire(),"from",digOriginal,"to","minecraft:air")); dig=null; destination=below;
        return null;
    }
    private Result escape(long now,BooleanSupplier active) {
        // Search only ordinary visible cells, nearest first, within eight of the admission origin.
        List<Cell> cells=new ArrayList<>();
        for(int x=-8;x<=8;x++) for(int y=-8;y<=8;y++) for(int z=-8;z<=8;z++)
            if(x*x+y*y+z*z<=64) cells.add(origin.add(x,y,z));
        cells.sort(Comparator.comparingDouble(c->c.feet().distance(origin.feet())));
        if(destination==null) for(Cell c:cells) {
            if(!active.getAsBoolean()) return null;
            if(port.observe(c,active)!=null && port.dryStand(c,active) && body.canRoam(c.feet())) { destination=c; break; }
        }
        if(!active.getAsBoolean()) return null;
        if(destination==null) return refuse("no_exit");
        if(!port.dryStand(destination,active)) return refuse("unsafe");
        move(destination,now,active);
        if(!active.getAsBoolean()) return null;
        return body.position().distance(destination.feet())<=.25 && port.dryStand(cell(body.position()),active)
            ? new Result("done","escaped","",evidence()) : null;
    }
    private void move(Cell to,long now,BooleanSupplier active) {
        if(!active.getAsBoolean() || !body.canRoam(to.feet()) || !active.getAsBoolean()) return;
        if(body.walks()) body.navigate(to.feet(),.2,now,active);
        else {
            Vec3 p=body.position(),goal=to.feet(); double d=p.distance(goal),scale=d<=.3?1:.3/d;
            Vec3 next=p.add((goal.x()-p.x())*scale,(goal.y()-p.y())*scale,(goal.z()-p.z())*scale);
            if(body.canRoam(next) && active.getAsBoolean() && !body.blocked(next) && active.getAsBoolean()) body.move(next,active);
        }
    }
    public void cancel() { if(dig!=null) dig.cancel(); }
}
