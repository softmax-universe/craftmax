package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.adapter.core.BuildPreview.*;
import java.util.*;
import java.util.function.Function;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import org.bukkit.*;
import org.bukkit.entity.*;
import org.bukkit.util.Transformation;
import org.joml.Vector3f;
import org.joml.Quaternionf;

/** Optional reference ghost UI. All entry points run on Paper's server thread. */
final class GhostPreviews {
    record Host(Binding binding, Player owner, World world, String stopEpoch, Map<String,Object> context,
                java.util.function.Predicate<Pos> claimed) {
        boolean creative() { return Boolean.TRUE.equals(context.get("creative")); }
    }
    private final AdapterPlugin plugin;
    private final Function<String,Host> hosts;
    private final Map<String,List<BlockDisplay>> displays = new HashMap<>();
    private final Map<String,Approval> approvals = new HashMap<>();
    private final Map<String,Lease> leases = new HashMap<>();
    private final Map<String,Map<String,Integer>> withdrawn = new HashMap<>();
    private final BuildPreview core;
    private final long lifetime;
    private final int maxCells;
    GhostPreviews(AdapterPlugin plugin, Function<String,Host> hosts) {
        this.plugin=plugin;
        this.hosts=body->{
            Host h=hosts.apply(body);if(h==null)return null;Binding b=h.binding();
            Binding bound=new Binding(b.body(),b.owner(),b.session(),b.claimRevision()+":"+h.world().getUID());
            return new Host(bound,h.owner(),h.world(),h.stopEpoch(),h.context(),h.claimed());
        };
        maxCells=Math.max(1,Math.min(4096,plugin.getConfig().getInt("preview.max-cells",4096)));
        lifetime=Math.max(1,Math.min(120000,plugin.getConfig().getLong("preview.lifetime-ms",120000)));
        core=new BuildPreview(new BuildPreview.Port() {
            public void spawn(Preview p) { render(p); }
            public void remove(Preview p) { var ds=displays.remove(p.id()); if(ds!=null)ds.forEach(Entity::remove); }
        },()->System.nanoTime()/1_000_000L,32,8192);
    }
    private void render(Preview p) {
        Host h=Objects.requireNonNull(hosts.apply(p.binding().body()));
        List<BlockDisplay> ds=new ArrayList<>(); displays.put(p.id(),ds);
        for(Cell c:p.cells()) {
            BlockDisplay d=h.world().spawn(new Location(h.world(),c.x()+.03,c.y()+.03,c.z()+.03),BlockDisplay.class,e->{
                e.setVisibleByDefault(false); e.setPersistent(false); e.setInvulnerable(true);
                e.addScoreboardTag("craftmax_preview");
                // Vanilla solid block displays have no alpha. Glass is an honest translucent voxel mask.
                e.setBlock(Material.LIGHT_BLUE_STAINED_GLASS.createBlockData());
                e.setTransformation(new Transformation(new Vector3f(),new Quaternionf(),new Vector3f(.94f),new Quaternionf()));
            });
            ds.add(d); h.owner().showEntity(plugin,d);
        }
        var bill=new TreeMap<String,Integer>();for(Cell c:p.cells())bill.merge(c.block(),1,Integer::sum);
        h.owner().sendMessage("Ghost draft (glass mask, not placed blocks): "+p.cells().size()+" cells; desired materials (stock unobserved): "+bill+". /helper preview "+p.id()+" confirm|cancel|move dx dy dz|rotate turns|scale 1..4. Confirm exact revision; safety/material checks still apply.");
    }
    private static Pos pos(Map<?,?> p) { if(p==null)return null;return new Pos(((Number)p.get("x")).intValue(),((Number)p.get("y")).intValue(),((Number)p.get("z")).intValue()); }
    private static Map<String,Object> point(Pos p) {if(p==null)return null;return Map.of("x",p.x(),"y",p.y(),"z",p.z());}
    private static Map<String,Object> cell(Cell c) {var m=new LinkedHashMap<String,Object>();m.put("x",c.x());m.put("y",c.y());m.put("z",c.z());m.put("block",c.block());return m;}
    private void validate(Host h,Pos source,List<Cell> cells) {
        if(cells.size()>maxCells || (source==null ? !h.creative() : !h.claimed().test(source)))throw new IllegalArgumentException("preview bounds");
        for(Cell c:cells) {
            if(c.y()<h.world().getMinHeight()||c.y()>=h.world().getMaxHeight()||!h.claimed().test(c.pos()))throw new IllegalArgumentException("preview claim");
            if(!c.block().startsWith("minecraft:")||!BuildPalette.allows(Material.matchMaterial(c.block())))throw new IllegalArgumentException("preview palette");
        }
    }
    private static boolean sourceReady(Host h,Preview p) {
        if(h.creative())return true;
        if(p.source()==null)return false;
        Material m=GhostPreviewSupport.visibleMaterial(h.owner(),h.world(),p.source());
        return m==Material.CHEST||m==Material.TRAPPED_CHEST||m==Material.BARREL;
    }
    private static boolean supported(Host h,Preview p) {
        return GhostPreviewSupport.supported(p.cells(),at -> GhostPreviewSupport.visibleMaterial(h.owner(),h.world(),at));
    }
    private static List<Cell> order(Pos source,List<Cell> cells) {
        var pending=new ArrayList<>(cells);var out=new ArrayList<Cell>();Pos at=source==null?new Pos(0,0,0):source;
        while(!pending.isEmpty()) {
            final Pos from=at;
            pending.sort(Comparator.comparingInt(Cell::y).thenComparingDouble(c->distance(c.pos(),from)).thenComparingInt(Cell::x).thenComparingInt(Cell::z));
            Cell c=pending.removeFirst();out.add(c);at=c.pos();
        }return out;
    }
    private static double distance(Pos a,Pos b) {double x=(double)a.x()-b.x(),y=(double)a.y()-b.y(),z=(double)a.z()-b.z();return x*x+y*y+z*z;}
    private static String digest(Pos source,List<Cell> cells,String revision) {
        try {
            var root=new LinkedHashMap<String,Object>();
            var s=source==null?null:new LinkedHashMap<String,Object>();
            if(s!=null){s.put("x",source.x());s.put("y",source.y());s.put("z",source.z());}root.put("source",s);
            root.put("placements",cells.stream().map(GhostPreviews::cell).toList());root.put("revision",revision);
            var origin=new LinkedHashMap<String,Object>();var dimensions=new LinkedHashMap<String,Object>();
            int[] xs=cells.stream().mapToInt(Cell::x).toArray(),ys=cells.stream().mapToInt(Cell::y).toArray(),zs=cells.stream().mapToInt(Cell::z).toArray();
            int[][] axes={xs,ys,zs};String[] keys={"x","y","z"};
            for(int i=0;i<3;i++){int min=Arrays.stream(axes[i]).min().orElseThrow(),max=Arrays.stream(axes[i]).max().orElseThrow();origin.put(keys[i],min);dimensions.put(keys[i],(long)max-min+1);}
            root.put("origin",origin);root.put("dimensions",dimensions);
            byte[] bytes=new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsBytes(root);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        }catch(Exception e){throw new IllegalStateException(e);}
    }
    private Preview show(Host h,Pos source,List<Cell> cells,String revision) {
        validate(h,source,cells);cells=order(source,cells);bodies.add(h.binding().body());
        Preview p=core.show(h.binding(),source,cells,revision,digest(source,cells,revision),lifetime);
        approvals.remove(h.binding().body());leases.remove(h.binding().body());withdrawn.remove(h.binding().body());return p;
    }
    private static List<Cell> placements(Action a) {
        return ((List<?>)a.args().get("placements")).stream().map(v->{var p=(Map<?,?>)v;Pos at=pos(p);
            return new Cell(at.x(),at.y(),at.z(),(String)p.get("block"));}).toList();
    }
    private static Result uploading(Upload u) {
        var e=new LinkedHashMap<String,Object>();e.put("state","uploading");e.put("upload",u.id());e.put("revision",u.revision());
        e.put("source",point(u.source()));e.put("count",u.count());e.put("received",u.cells().size());return result(e);
    }
    Result act(Action a) {
        Host h=hosts.apply(a.body());
        if(h==null || !a.delegation().isEmpty())return Result.rejected("authority_revoked","preview owner/session unavailable");
        try {
            String op=(String)a.args().get("op");
            if((op.equals("show")||op.equals("begin"))&&(approvals.containsKey(a.body())||leases.containsKey(a.body())))
                return Result.rejected("authority_revoked","owner must cancel the confirmed preview before replacement");
            if(op.equals("cancel")){
                if(a.args().containsKey("preview_id")) {
                    if(!h.stopEpoch().equals(a.args().get("owner_stop_epoch"))
                            || !core.cancelDraft(h.binding(), (String)a.args().get("preview_id"), (String)a.args().get("digest")))
                        return Result.rejected("authority_revoked","exact draft no longer current");
                    bodies.remove(a.body());
                    return result(Map.of("state","cancelled"));
                }
                if(!a.args().containsKey("upload")&&!a.args().containsKey("approval")&&!a.args().containsKey("lease")
                        &&(approvals.containsKey(a.body())||leases.containsKey(a.body())))
                    return Result.rejected("authority_revoked","confirmed preview requires scoped cleanup or owner cancel");
                Lease l=leases.get(a.body());Approval grant=approvals.get(a.body());
                Upload u=core.upload(a.body()).orElse(null);
                // A scoped cancellation proves this exact grant is absent, not that
                // the body's current draft is absent. Never touch a successor.
                if(a.args().containsKey("upload")&&(u==null||!u.binding().equals(h.binding())||!u.id().equals(a.args().get("upload"))))return result(Map.of("state","cancelled"));
                if(a.args().containsKey("lease")&&(l==null||!l.binding().equals(h.binding())||!l.id().equals(a.args().get("lease"))))return result(Map.of("state","cancelled"));
                if(a.args().containsKey("approval")&&(grant==null||!grant.binding().equals(h.binding())||!grant.token().equals(a.args().get("approval"))))return result(Map.of("state","cancelled"));
                cancel(a.body());return result(Map.of("state","cancelled"));
            }
            if(op.equals("begin")) {
                Pos source=pos((Map<?,?>)a.args().get("source"));
                int count=((Number)a.args().get("count")).intValue();
                if(count>maxCells)throw new IllegalArgumentException("preview cap");
                validate(h,source,List.of());
                Upload u=core.begin(h.binding(),source,(String)a.args().get("revision"),count,lifetime);
                bodies.add(a.body());approvals.remove(a.body());leases.remove(a.body());withdrawn.remove(a.body());
                return uploading(u);
            }
            if(op.equals("append")||op.equals("commit")) {
                Upload u=core.upload(a.body()).orElse(null);
                if(u==null||!u.binding().equals(h.binding())||!u.id().equals(a.args().get("upload")))
                    return Result.rejected("authority_revoked","stale upload");
                if(op.equals("append")) {
                    List<Cell> chunk=placements(a);validate(h,u.source(),chunk);
                    return uploading(core.append(h.binding(),u.id(),((Number)a.args().get("offset")).intValue(),chunk));
                }
                // Revalidate the complete geometry with current world/claim custody BEFORE spawning any display.
                validate(h,u.source(),u.cells());List<Cell> cells=order(u.source(),u.cells());
                core.commit(h.binding(),u.id(),cells,digest(u.source(),cells,u.revision()));
            }
            if(op.equals("show")) {
                List<Cell> cells=placements(a);
                if(cells.size()>BuildPreview.MAX_CHUNK_CELLS)throw new IllegalArgumentException("use staged upload");
                show(h,pos((Map<?,?>)a.args().get("source")),cells,(String)a.args().get("revision"));
            }
            Upload upload=core.upload(a.body()).orElse(null);
            if(op.equals("status")&&upload!=null&&upload.binding().equals(h.binding()))return uploading(upload);
            Preview p=core.current(a.body()).orElse(null);
            if(p==null || !p.binding().equals(h.binding())){cancel(a.body());return Result.rejected("authority_revoked","preview expired or replaced");}
            if(p.source()==null&&!h.creative()){cancel(a.body());return Result.rejected("authority_revoked","creative capability revoked");}
            if(op.equals("consume")) {
                String token=(String)a.args().get("approval"),hash=(String)a.args().get("digest");
                if(!core.approved(token,h.binding(),hash))return Result.rejected("authority_revoked","exact owner approval required");
                if(!sourceReady(h,p))return Result.rejected("invalid_region","source chest unavailable or not visible");
                // Approval is not a support snapshot: terrain may change after the owner clicks.
                if(!supported(h,p))return Result.rejected("no_support","unsupported or obstructed draft; edit the preview before building");
                Lease l=core.consume(token,h.binding(),hash,3600000).orElse(null);
                if(l==null)return Result.rejected("authority_revoked","exact owner approval required");
                leases.put(a.body(),l);
                withdrawn.put(a.body(),new HashMap<>());
            }
            if(op.equals("check")) {
                Lease l=leases.get(a.body());
                if(l==null || !l.id().equals(a.args().get("lease")) || !core.valid(l,h.binding(),(String)a.args().get("digest")))return Result.rejected("authority_revoked","lease revoked");
            }
            var e=new LinkedHashMap<String,Object>();e.put("state",leases.containsKey(a.body())?"leased":approvals.containsKey(a.body())?"confirmed":"draft");
            e.put("id",p.id());e.put("digest",p.digest());e.put("revision",p.revision());e.put("source",point(p.source()));e.put("count",p.cells().size());
            Lease lease=leases.get(a.body());
            e.put("expires_at",epochDeadline(lease==null?p.expiresAt():lease.expiresAt(),System.nanoTime()/1_000_000L,System.currentTimeMillis()));
            e.put("owner_stop_epoch",h.stopEpoch());e.put("bbox",bounds(p.cells()));
            // Status cells are paged to bound the wire result.
            int cursor=((Number)a.args().getOrDefault("cursor",0)).intValue();if(cursor>p.cells().size())throw new IllegalArgumentException();
            e.put("cells",p.cells().subList(cursor,Math.min(cursor+64,p.cells().size())).stream().map(GhostPreviews::cell).toList());e.put("cursor",cursor);e.put("next_cursor",cursor+64<p.cells().size()?cursor+64:null);
            if(!leases.containsKey(a.body())&&approvals.containsKey(a.body()))e.put("approval",approvals.get(a.body()).token());
            if(leases.containsKey(a.body())){e.put("lease",leases.get(a.body()).id());e.put("context",h.context());}
            return result(e);
        }catch(IllegalArgumentException|IllegalStateException e){return Result.rejected("invalid_region","invalid or over-cap preview");}
    }
    // Core deadlines remain monotonic; only the wire projection uses Unix milliseconds.
    static long epochDeadline(long deadline, long monotonicNow, long epochNow) {
        return epochNow + Math.max(0,deadline-monotonicNow);
    }
    private static Map<String,Object> bounds(List<Cell> cells) {
        Pos first=cells.getFirst().pos();
        int x=first.x(),y=first.y(),z=first.z(),maxX=x,maxY=y,maxZ=z;
        for(Cell c:cells) {
            x=Math.min(x,c.x());y=Math.min(y,c.y());z=Math.min(z,c.z());
            maxX=Math.max(maxX,c.x());maxY=Math.max(maxY,c.y());maxZ=Math.max(maxZ,c.z());
        }
        return Map.of("min",point(new Pos(x,y,z)),"max",point(new Pos(maxX,maxY,maxZ)));
    }
    private static Result result(Map<String,Object> e){return new Result("done","previewed","",Map.of("preview",e));}
    boolean command(Player player,String[] args) {
        if(args.length<3)return false;
        for(String body:new ArrayList<>(knownBodies())) {
            Preview p=core.current(body).orElse(null);Host h=hosts.apply(body);
            if(p==null||!p.id().equals(args[1])||h==null||!h.owner().equals(player)||!p.binding().equals(h.binding()))continue;
            try {
                if(args[2].equals("confirm")&&args.length==3){
                    if(!sourceReady(h,p)){player.sendMessage("helper: source chest unavailable; draft cannot be confirmed");return true;}
                    if(!supported(h,p)){player.sendMessage("helper: unsupported draft; preview remains viewable but cannot be confirmed");return true;}
                    var approval=core.confirm(player.getUniqueId().toString(),p.id());
                    approval.ifPresent(a->approvals.put(body,a));
                    player.sendMessage(approval.isPresent()?"helper: preview confirmed":"helper: preview already confirmed or expired");return true;
                }
                if(args[2].equals("cancel")&&args.length==3){cancel(body);player.sendMessage("helper: preview cancelled");return true;}
                if(leases.containsKey(body))return false;
                List<Cell> cells;
                Pos pivot=p.cells().getFirst().pos();
                if(args[2].equals("move")&&args.length==6)cells=BuildPreview.move(p.cells(),Integer.parseInt(args[3]),Integer.parseInt(args[4]),Integer.parseInt(args[5]),p.source());
                else if(args[2].equals("rotate")&&args.length==4)cells=BuildPreview.rotate(p.cells(),pivot,Integer.parseInt(args[3]),p.source());
                else if(args[2].equals("scale")&&args.length==4)cells=BuildPreview.scale(p.cells(),pivot,Integer.parseInt(args[3]),p.source());
                else return false;
                // Even a refused edit invalidates the old grant; never preserve stale consent.
                cancel(body);show(h,p.source(),cells,UUID.randomUUID().toString());return true;
            }catch(IllegalArgumentException|IllegalStateException|ArithmeticException e){cancel(body);player.sendMessage("helper: preview edit refused; request a new draft");return true;}
        }
        player.sendMessage("helper: stale or foreign preview");return true;
    }
    private final Set<String> bodies=new HashSet<>();
    Set<String> knownBodies(){return Set.copyOf(bodies);}
    void track(String body){bodies.add(body);}
    boolean valid(String body,String id) {
        if(id.isEmpty())return true;
        Host h=hosts.apply(body);Lease l=leases.get(body);
        Preview p=core.current(body).orElse(null);
        return h!=null&&p!=null&&(p.source()!=null||h.creative())&&l!=null&&l.id().equals(id)&&core.valid(l,h.binding(),l.digest());
    }
    boolean permits(Action a) {
        if(!valid(a.body(),a.previewLease()))return false;
        if(a.previewLease().isEmpty())return true;
        Preview p=core.current(a.body()).orElse(null);if(p==null)return false;
        if(a.op().equals("mc.place"))return p.cells().stream().anyMatch(c->cell(c).equals(a.args()));
        if(Set.of("mc.take","mc.store","mc.view_container").contains(a.op())) {
            if(p.source()==null||!p.source().equals(pos(a.args())))return false;
            if(a.op().equals("mc.take")) {
                String item=(String)a.args().get("item");
                long bill=p.cells().stream().filter(c->c.block().equals(item)).count();
                int used=withdrawn.getOrDefault(a.body(),Map.of()).getOrDefault(item,0);
                return ((Number)a.args().get("count")).intValue()<=bill-used;
            }
        }
        return true;
    }
    // Commit accounting only from native successful transfers, never requested
    // counts or caller receipts. Returning stock can restore this lease's budget;
    // unloading unrelated pre-existing inventory must not mint withdrawal credit.
    void settled(Action a,Result r) {
        if(a.previewLease().isEmpty()||!valid(a.body(),a.previewLease())||!r.status().equals("done"))return;
        if(!(a.op().equals("mc.take")&&r.code().equals("taken"))&&!(a.op().equals("mc.store")&&r.code().equals("stored")))return;
        var counts=withdrawn.get(a.body());if(counts==null)return;
        String item=(String)r.evidence().get("item");int count=((Number)r.evidence().get("count")).intValue();
        counts.compute(item,(k,n)->Math.max(0,(n==null?0:n)+(a.op().equals("mc.take")?count:-count)));
    }
    void cancelOwner(UUID owner){for(String body:new ArrayList<>(bodies)){
        Preview p=core.current(body).orElse(null);Upload u=core.upload(body).orElse(null);
        if((p!=null&&p.binding().owner().equals(owner.toString()))||(u!=null&&u.binding().owner().equals(owner.toString())))cancel(body);
    }}
    void stopDraft(String body){cancel(body);}
    void stop(Action a){if(a.previewLease().isEmpty())cancel(a.body());}
    void cancel(String body){core.cancel(body);approvals.remove(body);leases.remove(body);withdrawn.remove(body);bodies.remove(body);}
    void tick(){core.tick();for(String body:new ArrayList<>(bodies)){
        Host h=hosts.apply(body);Preview p=core.current(body).orElse(null);Upload u=core.upload(body).orElse(null);
        Binding binding=p!=null?p.binding():u!=null?u.binding():null;
        if(h==null||binding==null||!binding.equals(h.binding())
                ||((p!=null?p.source():u.source())==null&&!h.creative()))cancel(body);
    }}
    void clear(){core.clear();approvals.clear();leases.clear();withdrawn.clear();bodies.clear();}
}
