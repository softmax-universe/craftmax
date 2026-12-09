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
    record Host(Binding binding, Player owner, World world, Map<String,Object> context,
                java.util.function.Predicate<Pos> claimed) {}
    private final AdapterPlugin plugin;
    private final Function<String,Host> hosts;
    private final Map<String,List<BlockDisplay>> displays = new HashMap<>();
    private final Map<String,Approval> approvals = new HashMap<>();
    private final Map<String,Lease> leases = new HashMap<>();
    private final BuildPreview core;
    private final long lifetime;
    private final int maxCells;
    GhostPreviews(AdapterPlugin plugin, Function<String,Host> hosts) {
        this.plugin=plugin; this.hosts=hosts;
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
    private static Pos pos(Map<?,?> p) { return new Pos(((Number)p.get("x")).intValue(),((Number)p.get("y")).intValue(),((Number)p.get("z")).intValue()); }
    private static Map<String,Object> point(Pos p) {return Map.of("x",p.x(),"y",p.y(),"z",p.z());}
    private static Map<String,Object> cell(Cell c) {var m=new LinkedHashMap<String,Object>();m.put("x",c.x());m.put("y",c.y());m.put("z",c.z());m.put("block",c.block());return m;}
    private void validate(Host h,Pos source,List<Cell> cells) {
        if(cells.size()>maxCells || !h.claimed().test(source))throw new IllegalArgumentException("preview bounds");
        for(Cell c:cells) {
            if(c.y()<h.world().getMinHeight()||c.y()>=h.world().getMaxHeight()||!h.claimed().test(c.pos()))throw new IllegalArgumentException("preview claim");
            if(!Set.of("dirt","stone","cobblestone","oak_planks","glass","grass_block","iron_block","deepslate","netherrack","diamond_block","gold_block","emerald_block").contains(c.block().replace("minecraft:","")) || !c.block().startsWith("minecraft:"))throw new IllegalArgumentException("preview palette");
        }
    }
    private static List<Cell> order(Pos source,List<Cell> cells) {
        var pending=new ArrayList<>(cells);var out=new ArrayList<Cell>();Pos at=source;
        while(!pending.isEmpty()) {
            final Pos from=at;
            pending.sort(Comparator.comparingInt(Cell::y).thenComparingDouble(c->distance(c.pos(),from)).thenComparingInt(Cell::x).thenComparingInt(Cell::z));
            Cell c=pending.removeFirst();out.add(c);at=c.pos();
        }return out;
    }
    private static double distance(Pos a,Pos b) {double x=(double)a.x()-b.x(),y=(double)a.y()-b.y(),z=(double)a.z()-b.z();return x*x+y*y+z*z;}
    private static String digest(Pos source,List<Cell> cells,String revision) {
        try {
            var root=new LinkedHashMap<String,Object>();var s=new LinkedHashMap<String,Object>();s.put("x",source.x());s.put("y",source.y());s.put("z",source.z());root.put("source",s);
            root.put("placements",cells.stream().map(GhostPreviews::cell).toList());root.put("revision",revision);
            byte[] bytes=new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsBytes(root);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        }catch(Exception e){throw new IllegalStateException(e);}
    }
    private Preview show(Host h,Pos source,List<Cell> cells,String revision) {
        validate(h,source,cells);cells=order(source,cells);bodies.add(h.binding().body());
        Preview p=core.show(h.binding(),source,cells,revision,digest(source,cells,revision),lifetime);
        approvals.remove(h.binding().body());leases.remove(h.binding().body());return p;
    }
    Result act(Action a) {
        Host h=hosts.apply(a.body());
        if(h==null || !a.delegation().isEmpty())return Result.rejected("authority_revoked","preview owner/session unavailable");
        try {
            String op=(String)a.args().get("op");
            if(op.equals("cancel")){
                Lease l=leases.get(a.body());Approval grant=approvals.get(a.body());
                if(a.args().containsKey("lease")&&(l==null||!l.id().equals(a.args().get("lease"))))return Result.rejected("authority_revoked","stale lease");
                if(a.args().containsKey("approval")&&(grant==null||!grant.token().equals(a.args().get("approval"))))return Result.rejected("authority_revoked","stale approval");
                cancel(a.body());return result(Map.of("state","cancelled"));
            }
            if(op.equals("show")) {
                Pos source=pos((Map<?,?>)a.args().get("source"));
                var cells=((List<?>)a.args().get("placements")).stream().map(v->{var p=(Map<?,?>)v;Pos at=pos(p);return new Cell(at.x(),at.y(),at.z(),(String)p.get("block"));}).toList();
                show(h,source,cells,(String)a.args().get("revision"));
            }
            Preview p=core.current(a.body()).orElse(null);
            if(p==null || !p.binding().equals(h.binding())){cancel(a.body());return Result.rejected("authority_revoked","preview expired or replaced");}
            if(op.equals("consume")) {
                String token=(String)a.args().get("approval"),hash=(String)a.args().get("digest");
                Lease l=core.consume(token,h.binding(),hash,3600000).orElse(null);
                if(l==null)return Result.rejected("authority_revoked","exact owner approval required");
                leases.put(a.body(),l);
            }
            if(op.equals("check")) {
                Lease l=leases.get(a.body());
                if(l==null || !l.id().equals(a.args().get("lease")) || !core.valid(l,h.binding(),(String)a.args().get("digest")))return Result.rejected("authority_revoked","lease revoked");
            }
            var e=new LinkedHashMap<String,Object>();e.put("state",leases.containsKey(a.body())?"leased":approvals.containsKey(a.body())?"confirmed":"draft");
            e.put("id",p.id());e.put("digest",p.digest());e.put("revision",p.revision());e.put("source",point(p.source()));e.put("count",p.cells().size());
            // Status cells are paged to bound the wire result.
            int cursor=((Number)a.args().getOrDefault("cursor",0)).intValue();if(cursor>p.cells().size())throw new IllegalArgumentException();
            e.put("cells",p.cells().subList(cursor,Math.min(cursor+64,p.cells().size())).stream().map(GhostPreviews::cell).toList());e.put("cursor",cursor);e.put("next_cursor",cursor+64<p.cells().size()?cursor+64:null);
            if(!leases.containsKey(a.body())&&approvals.containsKey(a.body()))e.put("approval",approvals.get(a.body()).token());
            if(leases.containsKey(a.body())){e.put("lease",leases.get(a.body()).id());e.put("context",h.context());}
            return result(e);
        }catch(IllegalArgumentException|IllegalStateException e){return Result.rejected("invalid_region","invalid or over-cap preview");}
    }
    private static Result result(Map<String,Object> e){return new Result("done","previewed","",Map.of("preview",e));}
    boolean command(Player player,String[] args) {
        if(args.length<3)return false;
        for(String body:new ArrayList<>(knownBodies())) {
            Preview p=core.current(body).orElse(null);Host h=hosts.apply(body);
            if(p==null||!p.id().equals(args[1])||h==null||!h.owner().equals(player)||!p.binding().equals(h.binding()))continue;
            try {
                if(args[2].equals("confirm")&&args.length==3){core.confirm(player.getUniqueId().toString(),p.id()).ifPresent(a->approvals.put(body,a));player.sendMessage("helper: preview confirmed");return true;}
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
        return h!=null&&l!=null&&l.id().equals(id)&&core.valid(l,h.binding(),l.digest());
    }
    boolean permits(Action a) {
        if(!valid(a.body(),a.previewLease()))return false;
        if(a.previewLease().isEmpty())return true;
        Preview p=core.current(a.body()).orElse(null);if(p==null)return false;
        if(a.op().equals("mc.place"))return p.cells().stream().anyMatch(c->cell(c).equals(a.args()));
        if(Set.of("mc.take","mc.store","mc.view_container").contains(a.op()))return p.source().equals(pos(a.args()));
        return true;
    }
    void cancelOwner(UUID owner){for(String body:new ArrayList<>(bodies)){Preview p=core.current(body).orElse(null);if(p!=null&&p.binding().owner().equals(owner.toString()))cancel(body);}}
    void stopDraft(String body){if(!leases.containsKey(body))cancel(body);}
    void cancel(String body){core.cancel(body);approvals.remove(body);leases.remove(body);bodies.remove(body);}
    void tick(){core.tick();for(String body:new ArrayList<>(bodies)){Host h=hosts.apply(body);Preview p=core.current(body).orElse(null);if(h==null||p==null||!p.binding().equals(h.binding()))cancel(body);}}
    void clear(){core.clear();approvals.clear();leases.clear();bodies.clear();}
}
