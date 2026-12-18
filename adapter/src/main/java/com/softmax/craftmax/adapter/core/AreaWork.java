package com.softmax.craftmax.adapter.core;

import java.util.*;
import java.util.function.BooleanSupplier;

/** Bounded composite of the same protected BlockWork used by single-step actions. */
public final class AreaWork {
    public static final int DEFAULT_CELLS = 96;
    public static final int MAX_CELLS = 2000;
    public static int cellLimit(int configured) { return Math.max(1, Math.min(MAX_CELLS, configured)); }
    public record Cell(int x, int y, int z) {
        public Map<String,Object> wire() { return Map.of("x",x,"y",y,"z",z); }
    }
    public static boolean supports(String op) {
        return Set.of("mc.clear_area","mc.fill_area","mc.blueprint","mc.collect").contains(op);
    }
    private static int n(Map<String,Object> a,String k) { return ((Number)a.get(k)).intValue(); }
    public static List<Cell> plan(Action action) { return plan(action, DEFAULT_CELLS); }
    public static List<Cell> plan(Action action, int maxCells) {
        int cap = cellLimit(maxCells);
        Map<String,Object> a=action.args();
        long x=n(a,"x"),y=n(a,"y"),z=n(a,"z"),xx,yy,zz;
        boolean hollow=Boolean.TRUE.equals(a.get("hollow"));
        if(action.op().equals("mc.blueprint")) {
            @SuppressWarnings("unchecked") Map<String,Object> s=(Map<String,Object>)a.get("size");
            int sx=n(s,"x"),sy=n(s,"y"),sz=n(s,"z"); String shape=(String)a.get("shape");
            if(sx<1 || sy<1 || sz<1 || (shape.equals("floor") && sy!=1)
                || (shape.equals("wall") && sz!=1) || (shape.equals("pillar") && (sx!=1 || sz!=1)))
                throw new IllegalArgumentException("invalid shape dimensions");
            xx=x+sx-1L; yy=y+sy-1L; zz=z+sz-1L; hollow=shape.equals("hut");
        } else { xx=n(a,"x2"); yy=n(a,"y2"); zz=n(a,"z2"); }
        long minX=Math.min(x,xx),minY=Math.min(y,yy),minZ=Math.min(z,zz);
        long maxX=Math.max(x,xx),maxY=Math.max(y,yy),maxZ=Math.max(z,zz);
        // Check each extent before multiplying; hostile coordinates cannot overflow volume.
        long dx=maxX-minX+1,dy=maxY-minY+1,dz=maxZ-minZ+1;
        if(dx>cap || dy>cap || dz>cap || dx*dy*dz>cap || maxX>30000000 || maxZ>30000000 || maxY>2047)
            throw new IllegalArgumentException("invalid " + cap + "-cell envelope");
        // Keep the original volume bound; a floor cannot admit an oversized request.
        // Exclude protected cells before reads, approaches, or primitive creation.
        if(action.op().equals("mc.clear_area") && a.containsKey("floor_y"))
            minY=Math.max(minY,(long)n(a,"floor_y")+1);
        List<Cell> cells=new ArrayList<>();
        for(long cy=minY;cy<=maxY;cy++) for(long cx=minX;cx<=maxX;cx++) for(long cz=minZ;cz<=maxZ;cz++)
            if(!hollow || cx==minX || cx==maxX || cy==minY || cy==maxY || cz==minZ || cz==maxZ)
                cells.add(new Cell((int)cx,(int)cy,(int)cz));
        return snake(cells, action.op().equals("mc.clear_area"), new Vec3(x,y,z));
    }
    /** Each layer starts at its nearest corner; the next layer retraces the snake. */
    public static List<Cell> snake(List<Cell> cells, boolean clear, Vec3 start) {
        Map<Integer,List<Cell>> layers=new TreeMap<Integer,List<Cell>>(clear?Comparator.reverseOrder():Comparator.naturalOrder());
        for(Cell c:cells) layers.computeIfAbsent(c.y(),k->new ArrayList<>()).add(c);
        List<Cell> ordered=new ArrayList<>(); Vec3 at=start;
        for(List<Cell> layer:layers.values()) {
            int minX=layer.stream().mapToInt(Cell::x).min().orElseThrow(), maxX=layer.stream().mapToInt(Cell::x).max().orElseThrow();
            int minZ=layer.stream().mapToInt(Cell::z).min().orElseThrow(), maxZ=layer.stream().mapToInt(Cell::z).max().orElseThrow();
            int sx=Math.abs(at.x()-(minX+.5))<=Math.abs(at.x()-(maxX+.5))?1:-1;
            int sz=Math.abs(at.z()-(minZ+.5))<=Math.abs(at.z()-(maxZ+.5))?1:-1;
            layer.sort(Comparator.<Cell>comparingInt(c->sx*c.x()).thenComparingInt(c->
                (((sx==1?c.x()-minX:maxX-c.x())&1)==0?sz:-sz)*c.z()));
            ordered.addAll(layer); Cell last=layer.getLast(); at=new Vec3(last.x()+.5,last.y()+.5,last.z()+.5);
        }
        return List.copyOf(ordered);
    }
    private final BodyPort body;
    private final Action action;
    private List<Cell> cells;
    private final List<Object> changed=new ArrayList<>(),skipped=new ArrayList<>();
    private int cursor;
    private int pass = 1, passChanged;
    private final List<Cell> deferred = new ArrayList<>();
    /** Only temporary support failures are retried; all other refusals stay terminal. */
    private Result deferSupport(Cell cell) {
        if (pass >= 3) return new Result("failed","interrupted","no_support",evidence());
        deferred.add(cells.remove(cursor));
        selectedCursor = frontierCursor = approachedCursor = -1;
        return null;
    }
    private Result nextPass() {
        if (cursor != cells.size() || deferred.isEmpty()) return null;
        if (changed.size() == passChanged) return new Result("failed","interrupted","no_support",evidence());
        cells.addAll(snake(deferred, false, body.position()));
        deferred.clear(); pass++; passChanged = changed.size();
        selectedCursor = frontierCursor = approachedCursor = -1;
        return null;
    }
    private BlockWork block;
    private FlightStepper approach;
    private Vec3 walkingApproach;
    private double walkingDistance;
    private long walkingProgress;
    private int approachedCursor = -1;
    private final Set<Vec3> attemptedSpots = new HashSet<>();
    private Object held;
    private boolean hasHeld;
    public AreaWork(BodyPort body,Action action) {
        this.body=body;this.action=action;
        cells=action.op().equals("mc.collect")?null:new ArrayList<>(snake(
            plan(action, body.maxAreaCells()), action.op().equals("mc.clear_area"), body.position()));
        if(action.op().equals("mc.clear_area")) {
            int x=n(action.args(),"x"),xx=n(action.args(),"x2"),z=n(action.args(),"z"),zz=n(action.args(),"z2");
            cells.sort(Comparator.<Cell>comparingInt(c->-c.y()).thenComparingInt(c->
                Math.min(Math.min(c.x()-Math.min(x,xx),Math.max(x,xx)-c.x()),
                    Math.min(c.z()-Math.min(z,zz),Math.max(z,zz)-c.z()))));
        }
    }
    /** Same visible, bounded snapshot as required mc.query; no hidden search/navigation. */
    @SuppressWarnings("unchecked")
    private void collectSnapshot() {
        List<Map<String,Object>> blocks=(List<Map<String,Object>>)body.blocks().query("nearest_blocks").get("blocks");
        cells=blocks.stream().filter(b->action.args().get("block").equals(b.get("block")))
            .map(b->{var p=(Map<String,Object>)b.get("pos");return new Cell(n(p,"x"),n(p,"y"),n(p,"z"));})
            .distinct().sorted(Comparator.comparingInt(Cell::y).reversed().thenComparingInt(Cell::x).thenComparingInt(Cell::z))
            .limit(cellLimit(body.maxAreaCells())).toList();
    }
    /** Keep committed cells; discard uncommitted work and approaches after a reflex. */
    public void resume() {
        if (block != null) block.cancel();
        block = null; stopApproach(); attemptedSpots.clear(); approachedCursor = -1;
    }
    public Map<String,Object> evidence() {
        Map<String,Object> e=new LinkedHashMap<>();
        e.put("changed",List.copyOf(changed)); e.put("skipped",List.copyOf(skipped));e.put("completed",changed.size());
        if(hasHeld) e.put("held",held);
        return e;
    }
    public void cancel() { if(block!=null) block.cancel(); stopApproach(); }
    private boolean approaching() { return approach != null || walkingApproach != null; }
    private void stopApproach() {
        if (walkingApproach != null) body.stopNavigation();
        approach = null; walkingApproach = null;
    }
    private Result completion() {
        Result retry = nextPass();
        if (retry != null) return retry;
        boolean collect=action.op().equals("mc.collect");
        int requested=collect?n(action.args(),"count"):Integer.MAX_VALUE;
        return cursor==cells.size() || changed.size()>=requested ? new Result("done",switch(action.op()) {
            case "mc.collect" -> "collected";
            case "mc.clear_area" -> "area_cleared";case "mc.fill_area" -> "area_filled";default -> "blueprint_built";
        },collect && changed.size()<requested?"Collected "+changed.size()+" of "+requested+" visible blocks; snapshot exhausted.":"",evidence()) : null;
    }
    private Result skip(Cell c,String code,BooleanSupplier active) {
        if(!active.getAsBoolean()) return new Result("failed","interrupted","task inactive",evidence());
        skipped.add(Map.of("pos",c.wire(),"code",code));cursor++;
        return completion();
    }
    private int selectedCursor = -1, frontierCursor = -1;
    private final Set<Cell> unsupported = new HashSet<>();
    /** Drain observable cells at the current hover before paying for another hop.
     * Never inspect foreign blocks, cross a layer, or retarget an in-flight dig. */
    private void selectCell() {
        if(action.op().equals("mc.collect") || selectedCursor==cursor) return;
        selectedCursor=cursor;
        if(frontierCursor!=cursor) {unsupported.clear();frontierCursor=cursor;}
        int best=-1, unresolved=-1;
        int y=cells.get(cursor).y();
        boolean dig=action.op().equals("mc.clear_area");
        for(int i=cursor;i<cells.size() && cells.get(i).y()==y;i++) {
            Cell c=cells.get(i);
            if(!body.claimedBlock(c)) continue;
            Map<String,Object> args=new LinkedHashMap<>(c.wire());
            if(!dig) args.put("block",action.args().get("block"));
            Action probe=new Action(action.id(),dig?"mc.dig":"mc.place",action.body(),action.deadlineS(),args);
            if(dig && body.blocks().clearAir(probe)) {best=i;break;}
            String observation=body.blocks().observeCheck(probe);
            if(observation!=null) {
                if("out_of_reach".equals(observation) && unresolved<0 && !unsupported.contains(c)) unresolved=i;
                continue;
            }
            // Observation alone cannot authorize a placement frontier. Defer
            // visible unsupported air to a supported neighbor in this layer;
            // never hide other refusals or bypass the commit-time recheck.
            if(!dig && "no_support".equals(body.blocks().check(probe,null))) {unsupported.add(c);continue;}
            best=i;break;
        }
        // Unknown support is not permission to read or place: approach through
        // the ordinary bounded observation path. Do not bounce between already
        // observed unsupported cells until a commit/skip advances the frontier.
        if(best<0) best=unresolved<0?cursor:unresolved;
        if(best!=cursor) {
            cells.add(cursor,cells.remove(best));
            approachedCursor=-1; // Approach offsets belong to the selected cell.
        }
    }
    private static boolean overlapsCell(Vec3 p, Cell cell) {
        return p.x() >= cell.x() - 0.5 && p.x() <= cell.x() + 1.5
            && p.y() >= cell.y() - 0.8 && p.y() <= cell.y() + 1.2
            && p.z() >= cell.z() - 0.5 && p.z() <= cell.z() + 1.5;
    }
    private boolean selfOverlaps(Cell cell) {
        return overlapsCell(body.position(), cell);
    }
    private Vec3 findApproachSpot(Cell cell) {
        int[][] offsets = body.walks() ? new int[][] {
            {2,0,0},{-2,0,0},{0,0,2},{0,0,-2},
            {2,-1,0},{-2,-1,0},{0,-1,2},{0,-1,-2},
            {2,1,0},{-2,1,0},{0,1,2},{0,1,-2}
        } : new int[][] {
            {0,1,0},{2,0,0},{-2,0,0},{0,0,2},{0,0,-2},
            {0,2,0},{1,1,0},{-1,1,0},{0,1,1},{0,1,-1},
            {2,1,0},{-2,1,0},{0,1,2},{0,1,-2},{1,2,0},{-1,2,0},{0,2,1},{0,2,-1},
            // Enclosed upper floors may have no above/level hover. Include
            // lower side stances when furniture blocks the centre underneath;
            // all candidates still pass roam, collision and LOS checks below.
            {0,-2,0},{2,-1,0},{-2,-1,0},{0,-1,2},{0,-1,-2},
            {2,-2,0},{-2,-2,0},{0,-2,2},{0,-2,-2},
            // In a one-wide enclosed passage the two-block side stance is
            // inside the opposite wall. Probe adjacent lower stances too;
            // retain the same collision, roam, LOS and self-overlap guards.
            {1,-1,0},{-1,-1,0},{0,-1,1},{0,-1,-1},
            {1,-2,0},{-1,-2,0},{0,-2,1},{0,-2,-1}
        };
        // A visible endpoint need not have a traversable route. Try each finite
        // candidate at most once per cell; never retry the same failed flight.
        if (approachedCursor != cursor) attemptedSpots.clear();
        approachedCursor = cursor;
        boolean dig=action.op().equals("mc.clear_area") || action.op().equals("mc.collect");
        Vec3 best=null; int bestCount=-1; boolean bestClearOfBox=false; boolean bestElevated=false; double bestDistance=Double.MAX_VALUE;
        for (int[] o : offsets) {
            Vec3 p = new Vec3(cell.x() + 0.5 + o[0], cell.y() + (body.walks() ? 0 : 0.1) + o[1], cell.z() + 0.5 + o[2]);
            if (attemptedSpots.contains(p) || (!dig && overlapsCell(p, cell)) || !body.canRoam(p) || body.blocked(p)
                || body.blocks().observeCheckFrom(probe(cell),p)!=null) continue;
            int count=0; boolean clearOfBox=true;
            for(int i=cursor;i<cells.size();i++) {
                Cell remaining=cells.get(i);
                if (!dig && overlapsCell(p, remaining)) clearOfBox = false;
                if(body.claimedBlock(remaining) && body.blocks().observeCheckFrom(probe(remaining),p)==null) count++;
            }
            boolean elevated=!body.walks() && p.y()>cell.y()+.5;
            double distance=body.position().distance(p);
            if((!dig && clearOfBox && !bestClearOfBox)
                || ((dig || clearOfBox==bestClearOfBox) && (count>bestCount || (count==bestCount && (elevated && !bestElevated
                || elevated==bestElevated && distance<bestDistance))))) {
                best=p;bestCount=count;bestClearOfBox=clearOfBox;bestElevated=elevated;bestDistance=distance;
            }
        }
        return best;
    }
    private Action probe(Cell cell) {
        boolean dig=action.op().equals("mc.clear_area") || action.op().equals("mc.collect");
        return new Action(action.id(),dig?"mc.dig":"mc.place",action.body(),action.deadlineS(),cell.wire());
    }
    private boolean startApproach(Cell cell, long now) {
        Vec3 spot = findApproachSpot(cell);
        if (spot == null) return false;
        attemptedSpots.add(spot);
        if (body.walks()) {
            walkingApproach = spot; walkingDistance = body.position().distance(spot); walkingProgress = now;
        } else approach = new FlightStepper(spot, 0.8, 0.001, 40);
        return true;
    }
    public Result tick(long now,BooleanSupplier active) {
        if(cells==null) collectSnapshot();
        if(!active.getAsBoolean()) return new Result("failed","interrupted","task inactive",evidence());
        if(completion()!=null) return completion();
        boolean creativeClear=action.op().equals("mc.clear_area") && body.blocks().creativeClear();
        boolean creativePlace=Set.of("mc.fill_area","mc.blueprint").contains(action.op())
            && body.blocks().creativeAreaPlace();
        int commits=0, fastSkips=0, airSkips=0;
        int airLimit = AreaWork.cellLimit(body.maxAreaCells());
        while (true) {
        if(!active.getAsBoolean()) return new Result("failed","interrupted","task inactive",evidence());
        if (block != null && !body.claimedBlock(cells.get(cursor))) {
            block.cancel(); block = null;
            return skip(cells.get(cursor), "not_in_claim", active);
        }
        // Drain directly-ready cursor air cells in O(1) without O(N^2) selectCell() rescans;
        // keep non-air / reordered fastSkips capped at 64 to bound per-tick server work.
        while (block == null && fastSkips < 64) {
            if (completion() != null) return completion();
            if (action.op().equals("mc.clear_area") && !approaching() && airSkips < airLimit) {
                Cell fastCell = cells.get(cursor);
                if (body.claimedBlock(fastCell) && body.blocks().clearAir(probe(fastCell))) {
                    Result r = skip(fastCell, "already_air", active);
                    if (r != null) return r;
                    airSkips++; continue;
                }
            }
            if(!approaching()) selectCell();
            Cell cell = cells.get(cursor);
            // Recheck authorization on every tick, before any block read (including skip decisions).
            if(!body.claimedBlock(cell)) {
                stopApproach();
                Result r = skip(cell,"not_in_claim",active);
                if (r != null) return r;
                fastSkips++; continue;
            }
            boolean dig=action.op().equals("mc.clear_area") || action.op().equals("mc.collect");
            Map<String,Object> args=new LinkedHashMap<>(cell.wire());
            Action primitive=new Action(action.id(),dig?"mc.dig":"mc.place",action.body(),action.deadlineS(),args);
            // Air is a native no-op, not a block-identity observation. Probe only
            // through the loaded/authorized platform guard, including mid-flight
            // when another actor may have removed the target since the last tick.
            if(action.op().equals("mc.clear_area") && body.blocks().clearAir(primitive)) {
                stopApproach();
                Result r=skip(cell,"already_air",active);
                if(r!=null) return r;
                fastSkips++; continue;
            }
            // The endpoint is only a planning hint. Stop approaching as soon as the
            // actual pose passes reach/LOS (and placement won't overlap us).
            if (approaching() && body.blocks().observeCheck(primitive)==null
                && (dig || !selfOverlaps(cell))) {
                stopApproach();selectedCursor=-1;continue;
            }
            if (walkingApproach != null) {
                if (!active.getAsBoolean()) return new Result("failed","interrupted","task inactive",evidence());
                double distance = body.position().distance(walkingApproach);
                if (distance < walkingDistance - .05) { walkingDistance = distance; walkingProgress = now; }
                if (distance <= .2 || now - walkingProgress >= 3000) {
                    stopApproach(); selectedCursor=-1; continue;
                }
                body.navigate(walkingApproach, .2, now, active);
                return null;
            }
            if (approach != null) {
                Vec3 at = body.position();
                Vec3 next = approach.step(at, p -> !body.canRoam(p) || body.blocked(p));
                // Reach/collision probes may cross the deadline or cancel the
                // task. Revalidate at the physical writer, not just tick entry.
                if (!active.getAsBoolean()) return new Result("failed","interrupted","task inactive",evidence());
                if (!next.equals(at)) body.move(next,active);
                if (approach.phase() == FlightStepper.Phase.MOVING) return null;
                approach = null;
                // Reselect only after arrival: drain newly observable cells.
                selectedCursor=-1;
                continue;
            }
            String observationGate=body.blocks().observeCheck(primitive);
            // Preflight hypothetical LOS, then recheck the actual arrival pose.
            if ("out_of_reach".equals(observationGate) && startApproach(cell, now)) return null;
            if(observationGate!=null) return new Result("failed","interrupted",observationGate,evidence());
            String current=body.blocks().block(primitive);
            if(action.op().equals("mc.collect") && !action.args().get("block").equals(current))
                return new Result("failed","interrupted","target_changed",evidence());
            boolean air=Set.of("minecraft:air","minecraft:cave_air","minecraft:void_air").contains(current);
            if(dig && air) {
                Result r = skip(cell,"already_air",active);
                if (r != null) return r;
                fastSkips++; continue;
            }
            // Filter only after the ordinary claim/reach/visibility observation
            // gate; excluded structures are observed, never damaged or credited as digs.
            if(action.op().equals("mc.clear_area") && action.args().get("blocks") instanceof List<?> filter && !filter.contains(current)) {
                Result r = skip(cell,"filtered",active);
                if (r != null) return r;
                fastSkips++; continue;
            }
            // Flowing basin water is not a completed source-water fill. Let the
            // creative native writer normalize it (or confirm an existing source)
            // with the same reach, protection and commit-time checks as air.
            boolean sourceWater = creativePlace && "minecraft:water".equals(action.args().get("block"))
                && "minecraft:water".equals(current);
            if(!dig && !air && !sourceWater) {
                Result r = skip(cell,"occupied",active);
                if (r != null) return r;
                fastSkips++; continue;
            }
            args.put(dig?"expectedBlock":"block",dig?current:action.args().get("block"));
            // Only a creative, explicitly block-filtered clear may demolish crafted blocks;
            // survival and unfiltered/level_area clears stay natural-only.
            if(dig && !(creativeClear && action.args().get("blocks") instanceof List<?> filter && !filter.isEmpty())) args.put("naturalOnly",true);
            primitive=new Action(action.id(),primitive.op(),action.body(),action.deadlineS(),args);
            String gate=body.blocks().check(primitive,null);
            if (("out_of_reach".equals(gate) || (!dig && "occupied".equals(gate) && selfOverlaps(cell))) && startApproach(cell, now)) return null;
            if (!dig && "no_support".equals(gate)) {
                Result retry = deferSupport(cell);
                if (retry != null) return retry;
                fastSkips++; continue;
            }
            if(gate!=null) return new Result("failed","interrupted",gate,evidence());
            // Opt-in area primitives only; retain the same guarded atomic writer.
            block=new BlockWork(body.blocks(),primitive,now,creativeClear || creativePlace);
        }
        if (block == null) return null;
        Result result=block.tick(now,active);
        if(result==null) return null;
        if(!result.status().equals("done")) {
            if (Set.of("mc.fill_area","mc.blueprint").contains(action.op()) && "no_support".equals(result.note())) {
                block = null;
                Result retry = deferSupport(cells.get(cursor));
                if (retry != null) return retry;
                return completion();
            }
            return new Result("failed","interrupted",result.note(),evidence());
        }
        changed.addAll((List<?>)result.evidence().get("changed"));
        if(result.evidence().containsKey("held")) {held=result.evidence().get("held");hasHeld=true;}
        block=null;cursor++;
        Result done=completion();
        if(done!=null) return done;
        if((creativeClear || creativePlace) && ++commits >= (creativePlace ? 2 : 8)) return null;
        // Two placements/tick caps creative writes at 40/sec at 20 TPS.
        // Every cell still rechecks reach, claims, protection and task liveness.
        }
    }
}