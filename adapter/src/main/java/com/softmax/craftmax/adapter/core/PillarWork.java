package com.softmax.craftmax.adapter.core;

import java.util.*;
import java.util.function.BooleanSupplier;

/**
 * Bounded pillar: the body climbs one cell, then places one carried block into the cell it just left,
 * {@code height} times, in its own column. Composed in SurvivalWork's single task slot.
 * Every cell is authorized by the host port before it is read; changes are counted only once confirmed.
 */
public final class PillarWork {
    /** What the host may reveal about an authorized, loaded, visible cell. Foreign means another human's build. */
    public record View(boolean air,boolean solid,boolean foreign) {}
    public interface Port {
        boolean enabled(String op);
        /** Null for unauthorized, unloaded or invisible cells; authorization precedes any block read. */
        View observe(HazardWork.Cell cell,BooleanSupplier active);
        /** Places one carried block into an empty cell through claim, protection and inventory rails. Null: not finished. */
        Result place(HazardWork.Cell cell,String block,BooleanSupplier active);
    }
    private final BodyPort body;
    private final Action action;
    private final Port port;
    private final HazardWork.Cell origin;
    private final int height;
    private final List<Map<String,Object>> changed=new ArrayList<>();
    private boolean checked;
    public PillarWork(BodyPort body,Action action) {
        this.body=body; this.action=action; port=body.survival().pillars();
        Vec3 p=body.position();
        origin=new HazardWork.Cell((int)Math.floor(p.x()),(int)Math.floor(p.y()),(int)Math.floor(p.z()));
        height=((Number)action.args().get("height")).intValue();
    }
    public Map<String,Object> evidence() {
        return Map.of("pos",TaskRunner.pos(body.position()),"changed",List.copyOf(changed),"height",changed.size());
    }
    private Result refuse(String code,String note) {
        return changed.isEmpty() ? Result.rejected(code,note) : new Result("failed","interrupted",note,evidence());
    }
    public Result tick(long now,BooleanSupplier active) {
        // Also fences dynamic config changes before any perception.
        if(!port.enabled(action.op())) return Result.rejected("unsupported","pillar operation disabled");
        if(!active.getAsBoolean()) return null;
        if(!checked) {
            Result r=preflight(active);
            if(r!=null || !active.getAsBoolean()) return r;
            checked=true;
        }
        int i=changed.size();
        if(i>=height) return new Result("done","pillared","",evidence());
        Vec3 stand=new HazardWork.Cell(origin.x(),origin.y()+i+1,origin.z()).feet();
        if(body.position().distance(stand)>.25) {
            climb(stand,active);
            return null;
        }
        HazardWork.Cell cell=origin.add(0,i,0);
        Result r=port.place(cell,(String)action.args().get("block"),active);
        if(r==null || !active.getAsBoolean()) return null;
        if(!r.status().equals("done")) return refuse(r.code(),r.note());
        changed.add(Map.of("pos",cell.wire(),"from","minecraft:air","to",action.args().get("block")));
        return null;
    }
    /** Whole column, headroom and floor are authorized and free before the first effect. */
    private Result preflight(BooleanSupplier active) {
        View floor=port.observe(origin.add(0,-1,0),active);
        if(!active.getAsBoolean()) return null;
        if(floor==null) return Result.rejected("not_in_claim","pillar cell outside authorized area");
        if(!floor.solid()) return Result.rejected("no_support","pillar needs solid support");
        // Column plus two cells of headroom for the body standing on the finished top.
        for(int y=0;y<height+2;y++) {
            View v=port.observe(origin.add(0,y,0),active);
            if(!active.getAsBoolean()) return null;
            if(v==null) return Result.rejected("not_in_claim","pillar cell outside authorized area");
            if(v.foreign()) return Result.rejected("protected","pillar would enter another owner's build");
            if(!v.air()) return Result.rejected("occupied","pillar cell is occupied");
        }
        // Another owner's build within a few cells above means the column would stand under it.
        for(int y=height+2;y<=height+4;y++) {
            View roof=port.observe(origin.add(0,y,0),active);
            if(!active.getAsBoolean()) return null;
            if(roof!=null && roof.foreign()) return Result.rejected("protected","pillar would stand under another owner's build");
        }
        return null;
    }
    private void climb(Vec3 goal,BooleanSupplier active) {
        if(!active.getAsBoolean() || !body.canRoam(goal) || !active.getAsBoolean()) return;
        Vec3 p=body.position(); double d=p.distance(goal),scale=d<=.3?1:.3/d;
        Vec3 next=p.add((goal.x()-p.x())*scale,(goal.y()-p.y())*scale,(goal.z()-p.z())*scale);
        if(body.canRoam(next) && active.getAsBoolean() && !body.blocked(next) && active.getAsBoolean()) body.move(next,active);
    }
}
