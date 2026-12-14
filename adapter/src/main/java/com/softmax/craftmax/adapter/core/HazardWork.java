package com.softmax.craftmax.adapter.core;

import java.util.*;
import java.util.function.BooleanSupplier;

/** Bounded Minecraft hazard mechanics. All observations and final effects remain host-fenced. */
public final class HazardWork {
    public static final Set<String> OPS=Set.of("mc.seal_liquid","mc.escape_liquid","mc.dig_down","mc.to_surface","mc.flee");
    public record Cell(int x,int y,int z) {
        public Cell add(int dx,int dy,int dz) { return new Cell(x+dx,y+dy,z+dz); }
        public Vec3 feet() { return new Vec3(x+.5,y,z+.5); }
        public Map<String,Object> wire() { return Map.of("x",x,"y",y,"z",z); }
        public static Cell at(Vec3 p) { return new Cell((int)Math.floor(p.x()),(int)Math.floor(p.y()),(int)Math.floor(p.z())); }
    }
    public record Seen(String block,boolean solid,boolean dry,boolean passable,boolean source) {}
    public interface Port {
        /** Null for unavailable, unauthorized or unseen cells. Never loads chunks. */
        Seen see(Cell cell,BooleanSupplier active);
        boolean sky(Cell cell,BooleanSupplier active);
        Vec3 threat(BooleanSupplier active);
        /** Revalidates the whole swept body, support and authority before moving. */
        boolean step(Cell from,Cell to,BooleanSupplier active);
        /** Safety-only check: adjacent fluid/falling blocks and unsupported drops deny digging. */
        boolean safeDig(Cell cell,BooleanSupplier active);
        /** Protection/inventory/snapshot fenced replacement of one visible liquid cell. */
        Result seal(Cell cell,String liquid,String block,BooleanSupplier active);
    }
    private final BodyPort body;
    private final Port port;
    private final Action action;
    private final Cell origin;
    private final Vec3 originPose;
    private Vec3 threat;
    private BlockWork digging;
    private Cell digCell;
    private Vec3 digPose;
    private int broken,changed,stone;
    private Cell destination;
    private final Map<Cell,Seen> observed=new HashMap<>();
    private final Set<Cell> unavailable=new HashSet<>();
    public HazardWork(BodyPort body,Port port,Action action) {
        this.body=body;this.port=port;this.action=action;originPose=body.position();origin=Cell.at(originPose);
    }
    private Seen see(Cell c,BooleanSupplier active) {
        if(!active.getAsBoolean()||unavailable.contains(c)) return null;
        if(observed.containsKey(c)) return observed.get(c);
        Seen s=port.see(c,active);if(s==null) unavailable.add(c);else observed.put(c,s);return s;
    }
    private boolean dry(Cell c,BooleanSupplier active) {
        Seen a=see(c,active),b=see(c.add(0,1,0),active),floor=see(c.add(0,-1,0),active);
        return a!=null && b!=null && floor!=null && a.passable && b.passable && a.dry && b.dry && floor.solid && floor.dry;
    }
    private boolean wet(Cell c,BooleanSupplier active) { Seen s=see(c,active);return s!=null&&!s.dry; }
    public Result tick(long now,BooleanSupplier active) {
        if(!active.getAsBoolean()) return null;
        observed.clear();unavailable.clear();
        if(action.op().equals("mc.seal_liquid")) return seal(active);
        if(digging!=null) {
            if(body.position().distance(digPose)>.05 || !port.safeDig(digCell,active)) { digging.cancel();digging=null;return fail("hazard"); }
            Result r=digging.tick(now,()->active.getAsBoolean() && body.position().distance(digPose)<=.05 && port.safeDig(digCell,active));
            if(r==null) return null;
            digging=null;
            if(!r.status().equals("done")) return new Result(r.status(),r.code(),r.note(),evidence());
            broken++;return null;
        }
        Cell here=Cell.at(body.position());
        if(action.op().equals("mc.dig_down")) {
            if(wet(here,active)) return fail("hazard");
            if(Math.abs(body.position().y()-here.y())>.05) return move(here,here,active);
            if(origin.y-here.y>=distance()) return dry(here,active)?done("descended"):fail("hazard");
            Cell below=here.add(0,-1,0);
            if(!port.safeDig(below,active)) return fail("hazard");
            if(dry(below,active)) return move(here,below,active);
            Seen s=see(below,active);
            if(s==null||!s.solid) return fail("hazard");
            // A solid second floor is required. Unknown ground is never a promise of safety.
            return dig(below,now,active);
        }
        if(action.op().equals("mc.escape_liquid") && dry(here,active)) return done("escaped");
        if(action.op().equals("mc.to_surface") && dry(here,active) && port.sky(here,active)) return done("surfaced");
        if(action.op().equals("mc.flee")) {
            if(threat==null) {
                Object raw=action.args().get("from");
                if(raw instanceof Map<?,?> m) threat=new Vec3(((Number)m.get("x")).doubleValue(),((Number)m.get("y")).doubleValue(),((Number)m.get("z")).doubleValue());
                else threat=port.threat(active);
                if(threat==null) return fail("none_found");
            }
            if(dry(here,active) && body.position().distance(originPose)>=distance() && body.position().distance(threat)>=originPose.distance(threat)+distance()) return done("fled");
        }
        if(destination!=null && !here.equals(destination)) return move(here,destination,active);
        destination=null;
        // Search only currently observed cells. Replan each edge; no remembered authority.
        Map<Cell,Cell> parent=new LinkedHashMap<>();ArrayDeque<Cell> queue=new ArrayDeque<>();
        queue.add(here);parent.put(here,here);Cell goal=null;
        int bound=action.op().equals("mc.escape_liquid")?8:action.op().equals("mc.flee")?Math.min(40,distance()+8):16;
        while(!queue.isEmpty() && parent.size()<4096 && active.getAsBoolean()) {
            Cell c=queue.remove();
            if(!c.equals(here) && dry(c,active) && switch(action.op()) {
                case "mc.escape_liquid" -> true;
                case "mc.flee" -> c.feet().distance(originPose)>=distance() && c.feet().distance(threat)>=originPose.distance(threat)+distance();
                default -> port.sky(c,active);
            }) { goal=c;break; }
            for(int[] d:List.of(new int[]{1,0},new int[]{-1,0},new int[]{0,1},new int[]{0,-1})) for(int dy:new int[]{0,1,-1}) {
                Cell n=c.add(d[0],dy,d[1]);
                if(parent.containsKey(n)||n.feet().distance(originPose)>bound) continue;
                boolean allowed=dry(n,active);
                if(!allowed && action.op().equals("mc.escape_liquid")) {
                    Seen a=see(n,active),b=see(n.add(0,1,0),active);
                    allowed=a!=null&&b!=null&&a.passable&&b.passable;
                }
                if(allowed) {parent.put(n,c);queue.add(n);}
            }
        }
        if(!active.getAsBoolean()) return null;
        if(goal==null && action.op().equals("mc.flee")) {
            goal=parent.keySet().stream().filter(c->c.feet().distance(threat)>here.feet().distance(threat)+.25)
                .max(Comparator.comparingDouble(c->c.feet().distance(threat))).orElse(null);
        }
        if(goal!=null) {
            while(!parent.get(goal).equals(here)) goal=parent.get(goal);
            destination=goal;return move(here,goal,active);
        }
        if(action.op().equals("mc.to_surface")) {
            Cell higher=parent.keySet().stream().filter(c->c.y()>here.y()).max(Comparator.comparingInt(Cell::y)).orElse(null);
            if(higher!=null) { while(!parent.get(higher).equals(here)) higher=parent.get(higher);return move(here,higher,active); }
            if(here.feet().distance(originPose)>=16) return fail("no_exit");
        }
        if(action.op().equals("mc.to_surface") && !action.args().getOrDefault("strategy","walk").equals("walk")) {
            // Only expose a short ascending stair, never a blind vertical shaft or scaffold.
            for(int[] d:List.of(new int[]{1,0},new int[]{0,1},new int[]{-1,0},new int[]{0,-1})) {
                Cell step=here.add(d[0],1,d[1]);Seen support=see(step.add(0,-1,0),active);
                if(support==null||!support.solid||!support.dry) continue;
                for(Cell c:List.of(step,step.add(0,1,0))) {
                    Seen s=see(c,active);if(s==null) break;
                    if(s.passable&&s.dry) continue;
                    boolean rock=Set.of("minecraft:stone","minecraft:cobblestone","minecraft:deepslate").contains(s.block);
                    boolean soft=Set.of("minecraft:dirt","minecraft:grass_block","minecraft:netherrack").contains(s.block);
                    if(!soft && !(rock && action.args().getOrDefault("strategy","walk").equals("stair") && stone<6)) break;
                    if(!port.safeDig(c,active)) return fail("hazard");
                    Result result=dig(c,now,active);if(digging!=null && rock) stone++;return result;
                }
            }
        }
        return fail(action.op().equals("mc.flee")?"unreachable":"no_exit");
    }
    private int distance() { return ((Number)action.args().getOrDefault("dist",1)).intValue(); }
    private Result move(Cell here,Cell to,BooleanSupplier active) {
        if(!active.getAsBoolean()) return null;
        if(!port.step(here,to,active)) return active.getAsBoolean()?fail("unsafe"):null;
        return null;
    }
    private Result dig(Cell c,long now,BooleanSupplier active) {
        if(!active.getAsBoolean()) return null;
        Map<String,Object> args=new LinkedHashMap<>(c.wire());
        Action sub=new Action(action.id(),"mc.dig",action.body(),action.deadlineS(),args,action.delegation(),action.previewLease());
        String refusal=body.blocks().observeCheck(sub);
        if(refusal==null) refusal=body.blocks().check(sub,null);
        if(refusal!=null) return new Result(broken>0?"failed":"rejected",broken>0?"interrupted":refusal,"hazard dig refused: "+refusal,evidence());
        if(!active.getAsBoolean()) return null;
        digPose=body.position();digging=new BlockWork(body.blocks(),sub,now);digCell=c;return null;
    }
    private Result seal(BooleanSupplier active) {
        if(!dry(Cell.at(body.position()),active)) return fail("unsafe");
        int radius=((Number)action.args().get("radius")).intValue();String liquid=(String)action.args().get("liquid");
        List<Cell> cells=new ArrayList<>();
        for(int x=-radius;x<=radius;x++) for(int y=-radius;y<=radius;y++) for(int z=-radius;z<=radius;z++) {
            Cell c=origin.add(x,y,z);Seen s=see(c,active);
            if(s!=null&&s.block.equals("minecraft:"+liquid)&&c.feet().distance(originPose)<=radius) cells.add(c);
        }
        Map<Cell,Boolean> sources=new HashMap<>();
        for(Cell c:cells) { Seen s=see(c,active);sources.put(c,s!=null&&s.source); }
        cells.sort(Comparator.comparing((Cell c)->!sources.get(c)).thenComparingDouble(c->c.feet().distance(originPose)));
        if(!active.getAsBoolean()) return null;
        if(cells.isEmpty()) return changed>0?done("sealed"):fail("none_found");
        if(changed>=64) return fail("unsafe");
        Result r=port.seal(cells.getFirst(),liquid,(String)action.args().get("block"),active);
        if(r!=null && r.status().equals("done")) {changed++;return null;}
        return r==null?null:new Result(changed>0?"failed":r.status(),changed>0?"interrupted":r.code(),r.code()+": "+r.note(),evidence());
    }
    public Map<String,Object> evidence() {
        return switch(action.op()) {
            case "mc.seal_liquid" -> Map.of("changed",changed);
            case "mc.to_surface","mc.dig_down" -> Map.of("pos",TaskRunner.pos(body.position()),"broken",broken);
            default -> Map.of("pos",TaskRunner.pos(body.position()));
        };
    }
    private Result done(String code) { return new Result("done",code,"",evidence()); }
    private Result fail(String code) { return new Result("failed",code,"no safe observed continuation",evidence()); }
    public void cancel() { if(digging!=null) digging.cancel();body.stopNavigation(); }
}
