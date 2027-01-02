package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.adapter.wire.*;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.function.Consumer;
import java.util.logging.Logger;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EntitySpawnReason;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.world.entity.animal.allay.Allay;

/** The endpoint owns parsing, authentication, deduplication and limits; this host owns native effects. */
final class FabricRuntime implements ActionHandler {
    static final List<String> OPS = List.of("mc.goto","mc.follow","mc.stop","mc.dig","mc.place","mc.take","mc.store","mc.view_container","mc.pickup","mc.query","mc.reply");
    final MinecraftServer server;
    final FabricState state;
    final ActionAudit audit;
    final Endpoint endpoint;
    final Map<String,FabricBody> bodies = new LinkedHashMap<>();
    final FabricChunks chunks=new FabricChunks();
    int protectionCallbackDepth;
    private final Set<Entity> orphanCandidates = Collections.newSetFromMap(new IdentityHashMap<>());
    final Set<Entity> retiredBubbles=Collections.newSetFromMap(new IdentityHashMap<>());
    final Set<FabricGolemRig> retiredRigs=Collections.newSetFromMap(new IdentityHashMap<>());
    final Moderator moderator;
    final CraftmaxHostSpi host;
    final CraftmaxHostSpi.ClaimPolicy defaultClaims;
    final long awayMillis;
    final int awayActions;
    // Host/demo policy, shared with the native ports and owner HUD.
    final boolean creativeHelper, enforceClaims, requireOwnerOnline, awayWorkDefault, flightdeckSpawn;
    final int areaMaxCells;
    final int maxHelpersPerOwner;
    final List<String> operations;
    final FabricMenus menus=new FabricMenus(this);
    final FabricVillagers villagers;
    final FabricChunkRetention retention=new FabricChunkRetention();
    Object connection;
    /** Human-player block edits, coalesced in memory; flushed from tick() at most once per second. */
    final PlayerEditBuffer playerEdits=new PlayerEditBuffer();
    /** Receives each flush (server thread). The wire event lands in a follow-up; default drops. */
    java.util.function.Consumer<List<PlayerEditBuffer.Batch>> playerEditSink=batches->{};
    boolean healthy = true;
    private String sessionId;
    private UUID saveIdentity;
    final String delegationEpoch=UUID.randomUUID().toString();
    private int ticks;
    private boolean stopping;
    FabricRuntime(MinecraftServer server, Path dir, Properties config) throws IOException {
        this(server,dir,config,java.util.function.UnaryOperator.identity());
    }
    FabricRuntime(MinecraftServer server, Path dir, Properties config, java.util.function.UnaryOperator<CraftmaxHostSpi> integration) throws IOException {
        this.server=server;
        try { maxHelpersPerOwner=Integer.parseInt(config.getProperty("max-helpers-per-owner","1").strip()); }
        catch(NumberFormatException e) { throw new IOException("max-helpers-per-owner must be a positive integer",e); }
        if(maxHelpersPerOwner<1) throw new IOException("max-helpers-per-owner must be positive");
        flightdeckSpawn=Boolean.parseBoolean(config.getProperty("flightdeck-spawn","false"));
        state=new FabricState(dir,config);
        creativeHelper=Boolean.parseBoolean(config.getProperty("creative-helper","false"));
        awayWorkDefault=Boolean.parseBoolean(config.getProperty("away-work-default","false"));
        enforceClaims=Boolean.parseBoolean(config.getProperty("enforce-claims","false"));
        requireOwnerOnline=Boolean.parseBoolean(config.getProperty("require-owner-online","true"));
        areaMaxCells=AreaWork.cellLimit(Integer.parseInt(config.getProperty("area-max-cells",Integer.toString(AreaWork.DEFAULT_CELLS))));
        var reference=new CraftmaxHostSpi(
            (owner,world,target)->!enforceClaims || state.claimed(UUID.fromString(owner),world,target.x(),target.z()),
            new DemoModerator(120,300,List.of("badword","fuck","shit","discord.gg")),
            owner->state.dataClass(UUID.fromString(owner)),null,null);
        defaultClaims=reference.claims();
        host=Objects.requireNonNull(integration.apply(reference));
        moderator=host.moderator();
        villagers=new FabricVillagers(this,config);
        awayMillis=Long.parseLong(config.getProperty("away.max-seconds","300"))*1000L;
        awayActions=Integer.parseInt(config.getProperty("away.max-actions","100"));
        if(awayMillis<=0 || awayMillis>86_400_000 || awayActions<1 || awayActions>10000) throw new IOException("invalid away caps");
        var ops=new ArrayList<>(OPS);ops.addAll(List.of("menu.open","mc.claim_subzone"));
        if(creativeHelper) ops.add("mc.spawn_entity");
        if(Boolean.parseBoolean(config.getProperty("optional-area-acts","false"))) ops.addAll(List.of("mc.collect","mc.clear_area","mc.fill_area","mc.blueprint"));
        if(Boolean.parseBoolean(config.getProperty("optional-survival-acts","false"))) ops.addAll(List.of("mc.interact","mc.harvest","mc.seal_liquid","mc.escape_liquid","mc.dig_down","mc.vein_mine","mc.smelt"));
        operations=List.copyOf(ops);
        ActionLog log=new ActionLog(dir.resolve("actions.jsonl"));
        audit=new ActionAudit((a,owner,session,r)->log.record(System.currentTimeMillis(),session,a,owner,r), e->healthy=false);
        String auth=config.getProperty("auth","token"), transport=config.getProperty("transport","ws");
        if(!Set.of("ws","wss","tls").contains(transport) || !Set.of("token","mtls").contains(auth) || transport.equals("ws") && auth.equals("mtls")) throw new IOException("invalid transport/auth");
        Path token=resolve(dir,config.getProperty("token-file","token"));
        String secret=auth.equals("mtls")?"mtls-no-bearer":TokenFile.read(token).getFirst();
        EndpointConfig ec=EndpointConfig.of(config.getProperty("bind","127.0.0.1"),Integer.parseInt(config.getProperty("port","25680")),secret,config.getProperty("server-name","fabric-a"));
        endpoint=new Endpoint(ec,Schemas.load(), r->server.execute(()->{if(!stopping) r.run();}),this,Logger.getLogger("CraftMaxFabric"));
        if(auth.equals("token")) endpoint.tokenVerifier(new TokenFile(token));
        if(!transport.equals("ws")) {
            try { endpoint.secure(TlsConfig.load(resolve(dir,config.getProperty("tls.key-store","")),resolve(dir,config.getProperty("tls.password-file","")),resolve(dir,config.getProperty("tls.trust-store",""))), transport.equals("tls"),auth.equals("mtls")); }
            catch(Exception e) { throw new IOException("cannot initialize TLS",e); }
        }
    }
    static Path resolve(Path base,String value) { Path p=Path.of(value); return p.isAbsolute()?p:base.resolve(p); }
    void ownerLeft(ServerPlayer player) {
        assertThread();villagers.quit(player);
        for(FabricBody b:bodies.values())if(b.helper.owner().equals(player.getUUID())) {b.presenceEpoch=UUID.randomUUID().toString();b.presence.clear();b.hud.clear();}
    }
    final FabricSubzones subzones = new FabricSubzones();
    void assertThread() { if(!server.isSameThread()) throw new IllegalStateException("CraftMax native access off server thread"); }
    String dataClass(UUID owner) { return host.ageClasses().dataClass(owner.toString()); }
    boolean claimed(UUID owner,String dimension,Vec3 target) { return host.claims().allows(owner.toString(),dimension,target); }
    boolean handoff(String helper,String source,String target) {
        assertThread(); FabricBody b=bodies.get(helper);
        return b!=null && visible(b) && b.workRefusal()==null && b.runner.activeId()==null && host.mesh().handoff(helper,source,target);
    }
    void start() throws IOException {
        assertThread();
        saveIdentity=FabricWorldIdentity.load(server.getWorldPath(net.minecraft.world.level.storage.LevelResource.ROOT));
        for(ServerLevel level:server.getAllLevels()) for(Entity e:level.getAllEntities()) adopt(e);
        endpoint.start();
    }
    String worldIdentity(ServerLevel level) {
        return saveIdentity==null ? null : FabricWorldIdentity.dimension(saveIdentity,level.dimension().identifier().toString());
    }
    void away(UUID owner,boolean enabled) throws IOException {
        Boolean previous=state.away.put(owner,enabled);
        try {state.save();} catch(IOException e) {if(previous==null)state.away.remove(owner);else state.away.put(owner,previous);throw e;}
        for(FabricBody b:bodies.values()) if(b.helper.owner().equals(owner)) {
            b.away.setting(enabled);if(requireOwnerOnline && !enabled && b.owner()==null)b.cancel("owner_away");appeared(b);state(b);
        }
    }
    void adopt(Entity e) {
        assertThread();
        if(villagers.adopt(e))return;
        if(e.entityTags().contains("craftmax.rig") || e.entityTags().contains("craftmax.bubble")){orphanCandidates.add(e);return;}
        if(!(e instanceof net.minecraft.world.entity.Mob mob)) return;
        FabricState.Helper h=state.helpers.values().stream().filter(v->v.entity().equals(e.getUUID())).findFirst().orElse(null);
        // A persisted dismissal wins even when the entity's chunk was not loaded.
        // execute() may run inline inside native entity-section tracking iteration.
        // Remove orphan candidates only at the end-of-tick boundary.
        if(h==null) { if(e.entityTags().contains("craftmax.helper")) orphanCandidates.add(e); return; }
        if(h.kind().equals("golem") ? !(mob instanceof net.minecraft.world.entity.animal.golem.IronGolem) : !(mob instanceof Allay)) throw new IllegalStateException("helper kind/entity mismatch");
        FabricBody previous=bodies.get(h.id()); if(previous!=null && previous.entity==e) return;
        if(previous!=null) {previous.cancel("body_gone");previous.removeRig();}
        FabricBody b=new FabricBody(this,h,mob); bodies.put(h.id(),b); appeared(b);
    }
    void unloaded(Entity e) {
        assertThread();
        villagers.unload(e);
        orphanCandidates.remove(e);
        for(FabricBody b:List.copyOf(bodies.values())) if(b.entity==e) {
            b.cancel("body_gone"); b.removeRig(); bodies.remove(b.helper.id()); emit("body.gone",b,Map.of("reason",goneReason(e)));
            if(e.getRemovalReason()!=null && e.getRemovalReason().shouldDestroy()) {
                state.helpers.remove(b.helper.id());
                try { state.save(); } catch(IOException failure) { healthy=false; throw new IllegalStateException("cannot retire removed helper",failure); }
            }
        }
    }
    static String goneReason(Entity e) { return e.getRemovalReason()==Entity.RemovalReason.KILLED?"died":"removed"; }
    void checkHelperCapacity(UUID owner) {
        assertThread();
        // Unloaded/missing persisted helpers still consume slots. Count live IDs once,
        // including any body not present in the index, just as Paper HelperBodies does.
        Set<String> owned=new HashSet<>();
        state.helpers.values().stream().filter(h->h.owner().equals(owner)).forEach(h->owned.add(h.id()));
        bodies.values().stream().filter(b->b.helper.owner().equals(owner)).forEach(b->owned.add(b.helper.id()));
        if(owned.size()>=maxHelpersPerOwner) throw new IllegalArgumentException("helper: already has a helper (limit "+maxHelpersPerOwner+"); use /helper dismiss <name> to retire an unloaded or missing helper before replacing it");
    }
    void spawn(ServerPlayer owner,String name) throws IOException {
        spawn(owner,name,"allay");
    }
    String spawn(ServerPlayer owner,String name,String kind) throws IOException {
        return spawn(owner,name,kind,()->true);
    }
    String spawn(ServerPlayer owner,String name,String kind,java.util.function.BooleanSupplier admit) throws IOException {
        assertThread();
        if(!Set.of("allay","golem").contains(kind))throw new IllegalArgumentException("spawn <name> [allay|golem]");
        if(!FabricState.validName(name)) throw new IllegalArgumentException("name must be 1..24 ASCII letters/digits (start with a letter)");
        if(!state.opening.allows(owner.getUUID()) || state.kills.global() || !healthy || !audit.healthy()) throw new IllegalArgumentException("helpers switched off");
        checkHelperCapacity(owner.getUUID());
        ServerLevel level=(ServerLevel)owner.level();
        if(!claimed(owner.getUUID(),level.dimension().identifier().toString(),new Vec3(owner.getX(),owner.getY(),owner.getZ()))) throw new IllegalArgumentException("claim here first");
        if(!admit.getAsBoolean()) throw new IllegalArgumentException("helper: spawn unavailable");
        net.minecraft.world.entity.Mob allay=kind.equals("golem")?EntityTypes.IRON_GOLEM.create(level,EntitySpawnReason.COMMAND):EntityTypes.ALLAY.create(level,EntitySpawnReason.COMMAND);
        if(allay==null) throw new IllegalStateException("cannot create helper");
        String id="h_"+UUID.randomUUID().toString().replace("-","");
        var unplaced=new FabricState.Helper(id,owner.getUUID(),name,allay.getUUID(),level.dimension().identifier().toString(),kind);
        FabricBody body=new FabricBody(this,unplaced,allay);
        // The body just set a golem's scale; apply it now, not at the first tick, to measure its real size.
        if(body.walks()) allay.refreshDimensions();
        Vec3 spot=HelperSpawnSpot.find(body,new Vec3(owner.getX(),owner.getY(),owner.getZ()));
        if(spot==null) throw new IllegalArgumentException("helper: no room to spawn here; move to open space and try again");
        allay.snapTo(spot.x(),spot.y(),spot.z());
        var h=new FabricState.Helper(id,owner.getUUID(),name,allay.getUUID(),unplaced.dimension(),kind,allay.chunkPosition().x(),allay.chunkPosition().z());
        if(!admit.getAsBoolean()) throw new IllegalArgumentException("helper: spawn unavailable");
        state.helpers.put(id,h);
        try { state.save(); } catch(IOException e) { state.helpers.remove(id); throw e; }
        // The endpoint can replace the session while the server thread saves.
        if(!admit.getAsBoolean()) {
            state.helpers.remove(id);
            try { state.save(); }
            catch(IOException e) { healthy=false; throw e; }
            throw new IllegalArgumentException("helper: spawn unavailable");
        }
        // ENTITY_LOAD may run inline during addFreshEntity. Publish one body/runner
        // before insertion so adoption cannot replace it or announce it twice.
        bodies.put(id,body);
        if(!level.addFreshEntity(allay)) { bodies.remove(id); state.helpers.remove(id); state.save(); throw new IllegalStateException("entity spawn refused"); }
        appeared(body); state(body);
        return id;
    }
    private List<FabricState.Helper> matching(String name) {
        return state.helpers.values().stream().filter(h->h.name().equalsIgnoreCase(name) || h.id().equals(name)).toList();
    }
    FabricState.Helper resolveHelper(UUID owner,String name) {
        var found=matching(name).stream().filter(h->h.owner().equals(owner)).toList();
        if(found.size()>1) throw new IllegalArgumentException("ambiguous helper name; use an id: "+String.join(", ",found.stream().map(FabricState.Helper::id).toList()));
        if(found.isEmpty()) throw new IllegalArgumentException("unknown helper"); return found.getFirst();
    }
    List<String> helperIds(String name) {
        var ids=matching(name).stream().map(FabricState.Helper::id).toList();
        if(ids.isEmpty()) throw new IllegalArgumentException("unknown helper"); return ids;
    }
    void dismiss(FabricState.Helper h) throws IOException {
        assertThread(); FabricBody b=bodies.get(h.id());
        if(b!=null) b.cancel("body_gone"); state.helpers.remove(h.id());
        try { state.save(); } catch(IOException e) { state.helpers.put(h.id(),h); throw e; }
        bodies.remove(h.id());
        if(b!=null) {
            // Retire work custody first, but keep the native carrier until delivery completes.
            if(dropCargo(b.entity)) b.entity.discard();
            else orphanCandidates.add(b.entity);
            b.removeRig(); emit("body.gone",b,Map.of("reason","removed"));
        }
    }
    private final Set<Entity> drainingCargo=Collections.newSetFromMap(new IdentityHashMap<>());
    private boolean dropCargo(net.minecraft.world.entity.Mob mob) {
        // Native insertion callbacks can synchronously dismiss or run orphan cleanup.
        // An empty in-flight carrier is not an empty, disposable carrier.
        if(!drainingCargo.add(mob)) return false;
        try { return new FabricCargo(mob,mob instanceof net.minecraft.world.entity.animal.golem.IronGolem).dropCarried(); }
        finally { drainingCargo.remove(mob); }
    }
    void kill(String id,boolean value) throws IOException { kill(List.of(id),value); }
    /** One persisted change for all ids, so a multi-helper kill cannot commit partially. */
    void kill(List<String> ids,boolean value) throws IOException {
        assertThread();
        Map<String,Boolean> before=visibility();
        // A failed persistence attempt locks this process, never resumes uncertain work.
        try { state.kill(ids,value); } catch(IOException e) { healthy=false; bodies.values().forEach(b->b.cancel("killed")); throw e; }
        if(value)ids.forEach(villagers::killed);
        for(FabricBody b:bodies.values()) if(ids.contains("all") || ids.contains(b.helper.id())) {
            b.clearSelection();
            if(value) { b.cancel("killed"); menus.closeBody(b.helper.id()); }
            visibilityChanged(b,before.getOrDefault(b.helper.id(),false),"killed");
        }
        // Failure reports notification loss but never rolls back a persisted kill.
        ids.forEach(id->host.killSwitchListener().changed(id,value));
    }
    Map<String,Boolean> visibility() {
        Map<String,Boolean> result=new HashMap<>(); bodies.forEach((id,b)->result.put(id,visible(b))); return result;
    }
    void visibilityChanged(FabricBody b,boolean before,String reason) {
        boolean after=visible(b); if(before==after) return;
        if(after) { appeared(b); state(b); }
        else {b.presence.clear();emit("body.gone",b,Map.of("reason",reason));}
    }
    void opening(StagedOpening next) throws IOException {
        assertThread(); Map<String,Boolean> before=visibility(); state.opening(next);
        villagers.killed("all");
        for(FabricBody b:bodies.values()) {
            b.clearSelection();
            if(!next.allows(b.helper.owner())) { b.cancel("switched_off"); menus.closeBody(b.helper.id()); }
            visibilityChanged(b,before.getOrDefault(b.helper.id(),false),"switched_off");
        }
    }
    boolean visible(FabricBody b) { return healthy && audit.healthy() && !state.kills.killed(b.helper.id()) && state.opening.allows(b.helper.owner()); }
    void emit(String method,FabricBody b,Map<String,Object> data) { if(connection!=null) endpoint.event(method,b.helper.id(),data); }
    void appeared(FabricBody b) {
        if(!visible(b)) return;
        Map<String,Object> caps=new LinkedHashMap<>();
        caps.put("moves",b.walks()?"walk":"fly");caps.put("inventory_stacks",b.cargo.capacity());
        caps.put("ops",operations);caps.put("handoff",false);caps.put("data_class",true);
        if(creativeHelper) caps.put("creative",true);
        if(b.autoApproachBlock()) caps.put("auto_approach_block",true);
        if(flightdeckSpawn) caps.put("max_helpers_per_owner",maxHelpersPerOwner);
        emit("body.appeared",b,Map.of("kind",b.helper.kind(),"name","[AI] "+b.helper.name(),"owner",Map.of("player",b.ownerId(),"data_class",dataClass(b.helper.owner()),"online",b.owner()!=null,"away_work",b.away.setting(),"delegates",List.of(),"delegation_epoch",delegationEpoch,"presence_epoch",b.presenceEpoch,"stop_epoch",b.stopEpoch),"pos",TaskRunner.pos(b.position()),"capabilities",caps));
    }
    boolean current(FabricBody b) {
        var h=state.helpers.get(b.helper.id());
        return bodies.get(b.helper.id())==b && !b.entity.isRemoved() && h!=null && h.entity().equals(b.helper.entity());
    }
    void state(FabricBody b) {
        if(connection != null && endpoint.connected(connection) && visible(b) && current(b)) b.statePending = !b.cadence.publish(endpoint.statePerSMax(), () -> {
            Object origin=connection; long generation=b.generation();
            var snapshot=b.state(); // Host age-class callbacks can retire this body.
            if(connection==origin && b.generation()==generation && current(b) && visible(b)) emit("mc.state",b,snapshot);
        });
    }
    @Override public void opened(Object c) {
        assertThread(); menus.closeAll(); villagers.disconnected(); for(FabricBody b:bodies.values()) {b.clearSelection();b.presence.clear();b.cancel("disconnected");}
        connection=c; sessionId=UUID.randomUUID().toString(); for(FabricBody b:bodies.values()) { b.cadence.reset(); appeared(b); state(b); }
    }
    @Override public void closed(Object c) {
        assertThread(); if(connection!=c) return; connection=null; menus.disconnected(); villagers.disconnected();
        for(FabricBody b:bodies.values()) {
            b.clearSelection(); b.presence.clear(); b.cancel("disconnected");
            if(visible(b) && b.owner()!=null) b.owner().sendSystemMessage(Component.literal("[AI] "+b.helper.name()+": resting while disconnected."));
        }
    }
    @Override public void handle(Action a,Consumer<Result> done) {
        assertThread(); FabricBody b=bodies.get(a.body()); String session=sessionId;
        Consumer<Result> terminal=r->audit.finish(a,b==null?null:b.ownerId(),session,r,done);
        if(FabricVillagers.OPS.contains(a.op())){villagers.act(a,terminal);return;}
        if(b==null) { terminal.accept(Result.rejected(state.kills.killed(a.body())?"killed":"unknown_body","helper unavailable")); return; }
        String gate=b.workRefusal();
        if("disconnected".equals(gate)) { terminal.accept(new Result("cancelled","disconnected","transport custody lost",Map.of())); return; }
        if(gate!=null && !(a.op().equals("mc.stop") && Set.of("owner_away","away_cap").contains(gate))
            && !(a.op().equals("mc.reply") && Set.of("owner_away","away_cap").contains(gate))) {
            terminal.accept(Result.rejected("body_gone".equals(gate)?"unknown_body":gate,"host policy refused")); return;
        }
        // Delivery refusal is read-only: an undeliverable reply must not spend the
        // owner's physical-work allowance, including cold/expired away states.
        if(a.op().equals("mc.reply") && b.owner()==null) { terminal.accept(Result.rejected("no_owner_online","owner unavailable")); return; }
        if(b.admitting() && !a.op().equals("mc.stop")) { terminal.accept(Result.rejected("busy","submission already in admission")); return; }
        if(!operations.contains(a.op())) { terminal.accept(Result.rejected("unsupported","not advertised")); return; }
        if(a.op().equals("menu.open")) {terminal.accept(menus.open(a,b));return;}
        if(!a.op().equals("mc.stop")) {
            if(b.runner.activeId()!=null && !Set.of("mc.reply","mc.query").contains(a.op())){terminal.accept(Result.rejected("busy","one task per body"));return;}
            b.refreshOwner(); String refusal=requireOwnerOnline ? (a.op().equals("mc.query") && "owner".equals(a.args().get("what")) ? b.away.admitObservation() : b.away.admit()) : null;
            if(refusal!=null) {terminal.accept(Result.rejected(refusal,"away budget exhausted"));return;}
        }
        if(a.op().equals("mc.claim_subzone")) { terminal.accept(subzones.claim(b,a)); return; }
        if(a.op().equals("mc.spawn_entity")) { terminal.accept(FabricEntitySpawn.spawn(b,a)); return; }
        if(a.op().equals("mc.reply")) {
            ServerPlayer owner=b.owner(); if(owner==null) { terminal.accept(Result.rejected("no_owner_online","owner unavailable")); return; }
            long originGeneration=b.generation();Object originSession=connection;
            Moderator.Decision decision;
            try { decision=moderator.moderate((String)a.args().get("text"),dataClass(b.helper.owner())); }
            catch(RuntimeException e) { terminal.accept(Result.rejected("moderation_dropped","moderator unavailable")); return; }
            if(decision==null || decision.dropped()) { terminal.accept(Result.rejected("moderation_dropped","line refused")); return; }
            if(!b.custody(originGeneration,originSession) || b.owner()!=owner || a.args().containsKey("owner_presence_epoch") && !b.presenceEpoch.equals(a.args().get("owner_presence_epoch")) || a.args().containsKey("owner_stop_epoch") && !b.stopEpoch.equals(a.args().get("owner_stop_epoch"))){terminal.accept(Result.rejected("no_owner_online","custody lost during moderation"));return;}
            // Private system message only; never broadcast helper replies.
            owner.sendSystemMessage(Component.literal("[AI] "+b.helper.name()+": "+decision.text()));
            terminal.accept(new Result("done","shown","",Map.of("shown",decision.text(),"moderation",decision.status()))); return;
        }
        if(a.op().equals("mc.stop") && a.args().containsKey("owner_stop_epoch") && !b.stopEpoch.equals(a.args().get("owner_stop_epoch"))){terminal.accept(Result.rejected("authority_revoked","owner Stop epoch changed"));return;}
        if(a.op().equals("mc.stop"))menus.closeBody(b.helper.id());
        b.submit(a,terminal);
        if(a.id().equals(b.runner.activeId()))b.hud.action(a);
    }
    @Override public void refused(Action a,Result refusal,Consumer<Result> done) {
        FabricBody b=bodies.get(a.body()); audit.finish(a,b==null?null:b.ownerId(),sessionId,refusal,done);
    }
    @Override public void afterResult(Action a) { FabricBody b=bodies.get(a.body()); if(b!=null && a.delegation().isEmpty()) state(b); }
    /** Human BlockItem placement or break. Helpers, fake players and no-op edits are ignored. */
    void playerEdit(net.minecraft.world.entity.player.Player who,net.minecraft.world.level.Level level,net.minecraft.core.BlockPos pos,
                    net.minecraft.world.level.block.state.BlockState from,net.minecraft.world.level.block.state.BlockState to) {
        if(!(who instanceof ServerPlayer player) || player instanceof net.fabricmc.fabric.api.entity.FakePlayer || stopping) return;
        assertThread();
        playerEdits.record(player.getUUID(),level.dimension().identifier().toString(),pos.getX(),pos.getY(),pos.getZ(),
            from,to);
    }
    void flushPlayerEdits(long nowMs) {
        var batches=playerEdits.drain(nowMs);
        if(!batches.isEmpty()) playerEditSink.accept(batches);
    }
    void tick() {
        assertThread(); ticks++;
        flushPlayerEdits(System.nanoTime()/1_000_000);
        for(Entity bubble:List.copyOf(retiredBubbles)){retiredBubbles.remove(bubble);bubble.discard();}
        for(FabricGolemRig rig:List.copyOf(retiredRigs)){retiredRigs.remove(rig);rig.close();}
        villagers.tick();
        var candidates=List.copyOf(orphanCandidates); orphanCandidates.clear();
        for(Entity orphan:candidates) {
            if(!orphan.isRemoved() && (orphan.entityTags().contains("craftmax.rig") && bodies.values().stream().noneMatch(b->b.rig!=null && b.rig.owns(orphan))
                || orphan.entityTags().contains("craftmax.bubble") && bodies.values().stream().noneMatch(b->b.hud.owns(orphan))
                || orphan.entityTags().contains("craftmax.helper") && state.helpers.values().stream().noneMatch(h->h.entity().equals(orphan.getUUID())))) {
                if(orphan.entityTags().contains("craftmax.helper") && orphan instanceof net.minecraft.world.entity.Mob mob
                    && !dropCargo(mob)) {
                    orphanCandidates.add(orphan);
                    continue;
                }
                orphan.discard();
            }
        }
        for(FabricBody b:List.copyOf(bodies.values())) {
            if(b.entity.isRemoved()) { unloaded(b.entity); continue; }
            b.refreshOwner(); b.configure(); b.tickTasks();
            // Native protection callbacks may synchronously dismiss/replace this body.
            // Never resurrect its durable roster after the callback retired custody.
            var current=state.helpers.get(b.helper.id());
            if(bodies.get(b.helper.id())!=b || b.entity.isRemoved() || current==null || !current.entity().equals(b.helper.entity())) continue;
            b.tickBody();
            if(bodies.get(b.helper.id())!=b || b.entity.isRemoved() || !state.helpers.containsKey(b.helper.id())) continue;
            if((b.statePending || ticks%20==0) && connection!=null) state(b);
            if(!current(b)) continue;
            b.hud.tick(ticks);
            if(!current(b)) continue; // Cosmetic claim checks may synchronously retire the body too.
            if(b.owner()==null) b.clearSelection();
            var h=b.helper; var pos=b.entity.chunkPosition();
            state.helpers.put(h.id(),new FabricState.Helper(h.id(),h.owner(),h.name(),h.entity(),h.dimension(),h.kind(),pos.x(),pos.z()));
        }
        // Bootstrap missing native entities, but do not let roster restoration
        // tickets bypass the independently capped offline-work retention policy.
        chunks.refresh(server,restorationHelpers());
        retention.update(bodies.values());
    }
    List<FabricState.Helper> restorationHelpers() {
        return state.helpers.values().stream().filter(h->{
            var owner=server.getPlayerList().getPlayer(h.owner());
            return healthy && audit.healthy() && !state.kills.killed(h.id()) && state.opening.allows(h.owner())
                && owner!=null && owner.level().dimension().identifier().toString().equals(h.dimension());
        }).toList();
    }
    static Map<String,Object> lookingAt(ServerPlayer player) {
        var ray=FabricOwnerSnapshot.trace(player,net.minecraft.world.level.ClipContext.Block.COLLIDER,
            net.minecraft.world.phys.shapes.CollisionContext.of(player));
        if(ray.hit()==null) return null;
        return FabricOwnerSnapshot.block(player,ray.hit().getBlockPos());
    }
    void heard(ServerPlayer player,String text) {
        heard(player,null,text);
    }
    boolean whisper(ServerPlayer player,String name,String text) {
        assertThread();
        boolean addressed=state.helpers.values().stream().anyMatch(h->h.owner().equals(player.getUUID()) && h.name().equalsIgnoreCase(name));
        Object origin=connection;
        if(addressed && origin!=null && endpoint.connected(origin)) server.execute(()->{
            if(connection==origin && endpoint.connected(origin)) heard(player,name,text);
        });
        return addressed;
    }
    private void heard(ServerPlayer player,String whisper,String text) {
        assertThread(); if(text==null || text.length()>256) return;
        for(FabricBody b:List.copyOf(bodies.values())) {
            // Addressed owner instructions are not ambient hearing: a helper
            // working at a distant build receives its owner's call within 64 blocks.
            if(!visible(b) || b.owner()!=player || !b.entity.level().equals(player.level()) || !(b.entity.distanceToSqr(player)<=64*64)) continue;
            if(whisper!=null ? !b.helper.name().equalsIgnoreCase(whisper) : !text.matches("(?is).*\\b"+java.util.regex.Pattern.quote(b.helper.name())+"\\b.*")) continue;
            Object origin=connection;long generation=b.generation();
            String age=dataClass(player.getUUID());
            if(origin==null || connection!=origin || !endpoint.connected(origin) || b.generation()!=generation || !current(b) || !visible(b) || b.owner()!=player || !b.entity.level().equals(player.level()) || !(b.entity.distanceToSqr(player)<=64*64)) continue;
            var snapshot=b.ownerSnapshot();if(snapshot==null)continue;
            Map<String,Object> data=new LinkedHashMap<>(); data.put("player",b.ownerId()); data.put("data_class",age); data.put("text",text); data.put("owner_pos",FabricBody.pos(player.blockPosition())); data.put("looking_at",lookingAt(player)); data.put("owner_snapshot",snapshot);
            if(b.region!=null) data.put("region",b.region.wire());
            emit("mc.heard",b,data);
            b.region=null;
        }
    }
    void clearSelection(UUID owner) {for(var b:bodies.values())if(b.helper.owner().equals(owner))b.clearSelection();}
    void clicked(ServerPlayer player,Entity entity) {
        assertThread();
        for(var b:List.copyOf(bodies.values())) if(b.entity==entity && b.owner()==player && visible(b) && b.entity.distanceToSqr(player)<=16*16) {
            Object origin=connection;long generation=b.generation();
            String age=dataClass(player.getUUID());
            if(origin==null || connection!=origin || !endpoint.connected(origin) || b.generation()!=generation || !current(b) || !visible(b) || b.owner()!=player || !b.entity.level().equals(player.level()) || b.entity.distanceToSqr(player)>16*16) continue;
            var snapshot=b.ownerSnapshot();if(snapshot==null)continue;
            Map<String,Object> data=new LinkedHashMap<>();data.put("player",b.ownerId());data.put("data_class",age);
            data.put("owner_pos",FabricBody.pos(player.blockPosition()));data.put("looking_at",lookingAt(player)); data.put("owner_snapshot",snapshot);emit("mc.clicked",b,data);
        }
    }
    boolean select(ServerPlayer player,net.minecraft.core.BlockPos pos) {
        assertThread();
        if(protectionCallbackDepth!=0) return false;
        for(var b:bodies.values()) if(b.owner()==player && visible(b) && connection!=null) {
            var c=state.claims.get(player.getUUID()); if(c==null)return false;
            var point=new RegionSelection.Point(pos.getX(),pos.getY(),pos.getZ());
            if(b.corner==null) {b.region=null;b.corner=point;player.sendSystemMessage(Component.literal("helper: first corner selected"));}
            else {b.region=RegionSelection.clip(b.corner,point,new RegionSelection.Box(new RegionSelection.Point(c.x()-state.claimRadius,b.level().getMinY(),c.z()-state.claimRadius),new RegionSelection.Point(c.x()+state.claimRadius-1,b.level().getMaxY(),c.z()+state.claimRadius-1)));b.corner=null;
                player.sendSystemMessage(Component.literal(b.region==null?"helper: region empty or exceeds 96 blocks":"helper: region selected"));}
            return true;
        }
        return false;
    }
    void stop() {
        assertThread(); stopping=true; playerEdits.clear(); connection=null; retention.close(); menus.closeAll(); villagers.disconnected(); villagers.windows.clear(); bodies.values().forEach(b->{b.cancel("disconnected");b.removeRig();});
        chunks.close();
        for(Entity bubble:List.copyOf(retiredBubbles))bubble.discard();retiredBubbles.clear();
        for(FabricGolemRig rig:List.copyOf(retiredRigs))rig.close();retiredRigs.clear();
        try { state.save(); }
        catch(IOException e) { throw new IllegalStateException("cannot save Fabric state",e); }
        finally {
            try { endpoint.shutdown(); }
            catch(InterruptedException e) { Thread.currentThread().interrupt(); }
        }
    }
}
