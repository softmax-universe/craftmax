package com.softmax.craftmax.adapter.paper;
import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.adapter.wire.Endpoint;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.util.*;
import java.util.function.Consumer;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import net.kyori.adventure.text.Component;
import org.bukkit.*;
import org.bukkit.command.*;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.*;
import org.bukkit.event.*;
import org.bukkit.event.world.EntitiesLoadEvent;
import org.bukkit.event.player.PlayerInteractEntityEvent;
import org.bukkit.event.player.AsyncPlayerChatEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.util.BoundingBox;
import org.bukkit.util.Vector;
/** Persistent demo bodies. Paper owns entities; core owns the ticked task lifecycle. */
final class HelperBodies implements ActionHandler, CommandExecutor, Listener {
    private final AdapterPlugin plugin;
    private final int maxHelpersPerOwner;
    private final NamespacedKey idKey, ownerKey, nameKey, partKey;
    private final GolemVisual.Mode golemVisual;
    private final Map<String, Body> bodies = new LinkedHashMap<>();
    private final YamlConfiguration index;
    private final java.io.File indexFile;
    private final byte[] playerKey;
    private final java.io.File safetyFile, classesFile;
    private final YamlConfiguration safety, classes;
    private final KillSwitch kills;
    private StagedOpening opening;
    private final Path openingFile;
    private final DemoModerator moderator;
    private final JobMenus menus;
    private final AiVillagers villagers;
    private final ServerEvidence serverEvidence;
    private VoiceBridge voice;
    private GhostPreviews previews;
    private final HelperBubbles bubbles;
    private final DelegationCommands delegation;
    private String sessionId;
    private Endpoint endpoint;
    private volatile Object connection;
    private int ticks;
    private long authorityRevision;
    private final MeshRegistry mesh;
    private final FixtureTerrain terrain;
    private final FixtureTerrain.Port terrainPort;
    private boolean terrainHealthy = true; private final StartupHold startup;
    private final String serverName, meshPeer, meshSide;
    HelperBodies(AdapterPlugin plugin) throws IOException {
        this.plugin = plugin;
        this.startup = new StartupHold(plugin);
        bubbles = new HelperBubbles(plugin);
        maxHelpersPerOwner = plugin.getConfig().getInt("max-helpers-per-owner", 1);
        if (maxHelpersPerOwner < 1) throw new IllegalArgumentException("max-helpers-per-owner must be positive");
        golemVisual = GolemVisual.Mode.parse(plugin.getConfig().getString("golem.visual", "display"));
        partKey = new NamespacedKey(plugin, "golem_part");
        idKey = new NamespacedKey(plugin, "helper_id");
        ownerKey = new NamespacedKey(plugin, "owner");
        nameKey = new NamespacedKey(plugin, "helper_name");
        indexFile = new java.io.File(plugin.getDataFolder(), "bodies.yml");
        index = YamlConfiguration.loadConfiguration(indexFile);
        openingFile = plugin.getDataFolder().toPath().resolve("opening.txt");
        opening = StagedOpening.load(openingFile);
        serverName = plugin.getConfig().getString("server-name", "demo-a");
        meshPeer = plugin.getConfig().getString("mesh.peer", "");
        meshSide = plugin.getConfig().getString("mesh.side", "");
        String registry = plugin.getConfig().getString("mesh.registry", "");
        mesh = registry.isBlank() ? null : new MeshRegistry(Path.of(registry));
        String terrainFile = plugin.getConfig().getString("mesh.fixture-terrain", "");
        if (!terrainFile.isBlank() && mesh == null) throw new IOException("fixture terrain requires disposable mesh");
        terrain = terrainFile.isBlank() ? null : new FixtureTerrain(Path.of(terrainFile), serverName, meshPeer);
        World fixtureWorld = terrain == null ? null : Bukkit.getWorlds().getFirst();
        terrainPort = terrain == null ? null : new FixtureTerrain.Port() {
            private org.bukkit.block.Block at(FixtureTerrain.Cell c) {
                if (!fixtureWorld.isChunkLoaded(c.x() >> 4, c.z() >> 4)) throw new IllegalStateException("fixture terrain chunk unloaded");
                return fixtureWorld.getBlockAt(c.x(), c.y(), c.z());
            }
            public String block(FixtureTerrain.Cell c) { return at(c).getType().getKey().toString(); }
            public void clear(FixtureTerrain.Cell c) { at(c).setType(Material.AIR, false); }
        };
        if (mesh != null && (!Set.of("west", "east").contains(meshSide) || meshPeer.isBlank() || meshPeer.equals(serverName)))
            throw new IOException("invalid mesh identity");
        Path keyFile = mesh == null ? plugin.getDataFolder().toPath().resolve("player-key")
            : Path.of(plugin.getConfig().getString("mesh.player-key", ""));
        if (mesh != null && (!Files.isRegularFile(keyFile) || Files.size(keyFile) != 32)) throw new IOException("mesh requires shared player-key");
        if (!Files.exists(keyFile)) {
            byte[] key = new byte[32]; new SecureRandom().nextBytes(key);
            Files.createFile(keyFile, java.nio.file.attribute.PosixFilePermissions.asFileAttribute(
                java.nio.file.attribute.PosixFilePermissions.fromString("rw-------")));
            Files.write(keyFile, key);
        }
        playerKey = Files.readAllBytes(keyFile);
        safetyFile = new java.io.File(plugin.getDataFolder(), "safety.yml");
        classesFile = new java.io.File(plugin.getDataFolder(), "classes.yml");
        safety = new YamlConfiguration();
        if (safetyFile.exists()) {
            try { safety.load(safetyFile); }
            catch (org.bukkit.configuration.InvalidConfigurationException e) { throw new IOException("invalid safety file", e); }
            if (!(safety.get("global") instanceof Boolean) || !(safety.get("helpers") instanceof List<?> ids)
                || ids.stream().anyMatch(id -> !(id instanceof String s) || !s.startsWith("h_")))
                throw new IOException("invalid safety snapshot; refusing to start unlocked");
        }
        classes = YamlConfiguration.loadConfiguration(classesFile);
        delegation = new DelegationCommands(plugin, this::dataClass, owner -> {
            for (Body b : bodies.values()) if (b.owner.equals(owner)) {
                if (!b.delegatedAction.isEmpty()) b.runner.cancel("authority_revoked"); state(b);
            }
        });
        kills = new KillSwitch(safety.getBoolean("global"), new HashSet<>(safety.getStringList("helpers")));
        java.io.File moderationFile = new java.io.File(plugin.getDataFolder(), "moderation.yml");
        if (!moderationFile.exists()) plugin.saveResource("moderation.yml", false);
        var moderation = YamlConfiguration.loadConfiguration(moderationFile);
        moderator = new DemoModerator(moderation.getInt("reply-chars.minor", 120),
            moderation.getInt("reply-chars.adult", 300), moderation.getStringList("blocked-words"));
        menus = new JobMenus(plugin, moderator, new JobMenus.Port() {
            public java.util.function.BooleanSupplier custody(String id) {
                Object c=connection; Body b=bodies.get(id); return () -> c!=null && connection==c && endpoint.connected(c) && bodies.get(id)==b;
            }
            public boolean valid(String id, UUID owner) {
                Body b = bodies.get(id);
                return b != null && b.owner.equals(owner) && b.entity.isValid() && !kills.killed(id)
                    && opening.allows(b.owner) && auditHealthy() && connection != null && endpoint.connected(connection) && b.player() != null
                    && b.player().getWorld().equals(b.entity.getWorld());
            }
            public String dataClass(UUID owner) { return HelperBodies.this.dataClass(owner); }
            public void chosen(String id, String job, Map<String,Object> params) {
                Body b = bodies.get(id);
                if (b == null || !valid(id, b.owner)) return;
                Map<String,Object> data = grounding(b); data.put("job", job); data.put("params", params);
                if (b.region != null) { data.put("region", b.region.wire()); b.region = null; }
                emit("menu.chosen", b, data);
            }
            public void stop(String id) {
                Body b = bodies.get(id);
                if (b == null) return;
                if (previews!=null) previews.cancel(id);
                b.clearSelection(); b.stopEpoch = UUID.randomUUID().toString();
                // Fence the controller before cancellation can deliver its task receipt.
                emit("body.stopped", b, Map.of("reason", "owner_stop", "stop_epoch", b.stopEpoch));
                b.runner.cancel("stopped"); state(b);
            }
        });
        villagers = new AiVillagers(plugin, moderator, this::playerId, this::dataClass, id -> !kills.killed(id) && auditHealthy());
        ActionLog log = new ActionLog(plugin.getDataFolder().toPath().resolve("actions.jsonl"));
        serverEvidence = ServerEvidence.create(plugin, log);
    }
    private boolean auditHealthy() { return serverEvidence.audit.healthy(); }
    private boolean terrainReady() {
        if (!terrainHealthy) return false;
        if (terrain == null) return true;
        try { terrain.synchronize(terrainPort); return true; }
        catch (RuntimeException e) { terrainFailed(e); return false; }
    }
    private void terrainFailed(RuntimeException e) {
        if (!terrainHealthy) return;
        terrainHealthy = false;
        for (Body b : bodies.values()) { b.runner.cancel("killed"); b.stopNavigation(); }
        plugin.getLogger().log(java.util.logging.Level.SEVERE, "disposable terrain fixture failed; discard this run", e);
    }
    void start(Endpoint endpoint) {
        this.endpoint = endpoint;
        previews = new GhostPreviews(plugin, id -> {
            Body b=bodies.get(id); if(b==null||!b.entity.isValid()||b.player()==null||connection==null||!endpoint.connected(connection)||kills.killed(id)||!opening.allows(b.owner)||!auditHealthy()||b.claimBox()==null||!b.player().getWorld().equals(b.entity.getWorld()))return null;
            var box=b.claimBox();var binding=new BuildPreview.Binding(id,b.owner.toString(),sessionId,box.toString()+b.entity.getUniqueId()+":"+b.stopEpoch); var at=b.entity.getLocation();Map<String,Object> context=new LinkedHashMap<>();context.put("moves",b.walker()?"walk":"fly");context.put("inventory_stacks",b.inventory.size());context.put("reach",4);context.put("claim",Map.of("min",box.min().wire(),"max",box.max().wire()));context.put("pos",point(at).wire());context.put("creative",plugin.getConfig().getBoolean("creative-helper",false));
            return new GhostPreviews.Host(binding,b.player(),b.entity.getWorld(),b.stopEpoch,context,p -> b.claimedBlock(new AreaWork.Cell(p.x(),p.y(),p.z())));
        });
        villagers.start(endpoint);
        if (plugin.getConfig().getBoolean("voice.enabled", false)) {
            try {
                voice = new VoiceBridge(plugin, voicePort());
            } catch (IOException | IllegalArgumentException e) {
                throw new IllegalStateException("cannot initialize opt-in voice", e);
            }
        }
        plugin.getCommand("cmvillager").setExecutor(villagers);
        // Register after initial chunk loading: load callbacks must not create rigs
        // that the startup stale-part sweep would immediately remove.
        plugin.getServer().getPluginManager().registerEvents(menus, plugin);
        serverEvidence.start(plugin);
        var section = index.getConfigurationSection("helpers");
        if (section != null) for (String id : section.getKeys(false)) {
            String path = "helpers." + id;
            World w = Bukkit.getWorld(UUID.fromString(index.getString(path + ".world")));
            if (w == null) continue;
            Chunk c = w.getChunkAt(index.getInt(path + ".cx"), index.getInt(path + ".cz"));
            startup.hold(c); // Paper 26.x unloads an unticketed chunk before its entities are adopted
        }
        plugin.getServer().getPluginManager().registerEvents(this, plugin);
        bubbles.start();
        for (World w : Bukkit.getWorlds()) sweepParts(w.getEntities());
        for (World w : Bukkit.getWorlds()) for (Entity e : w.getEntities()) adopt(e);
    }
    VoiceBridge.Port voicePort() {
        return new VoiceBridge.Port() {
            public VoiceAuthority.Context context(UUID player, String body) { return voiceContext(player, body); }
            public void heard(UUID player, String body, String text) {
                Body b = bodies.get(body);
                if (voiceContext(player, body).allowed()) HelperBodies.this.heard(player, b.name, text, body);
            }
            public void notice(UUID owner, String text) {
                Player p = Bukkit.getPlayer(owner); if (p != null) p.sendMessage(text);
            }
        };
    }
    private VoiceAuthority.Context voiceContext(UUID player, String body) {
        Body b = bodies.get(body);
        Player p = Bukkit.getPlayer(player);
        return new VoiceAuthority.Context(player, b == null ? null : b.owner, body,
            Bukkit.getOnlineMode() && p != null && p.isOnline(), "adult".equals(dataClass(player)),
            plugin.getConfig().getBoolean("voice.enabled", false) && plugin.getConfig().getBoolean("voice.allow-adults", false),
            b != null && b.entity.isValid() && !kills.killed(b.id) && opening.allows(b.owner)
                && serverEvidence.audit.healthy() && connection != null && p != null && p.getWorld().equals(b.entity.getWorld()));
    }
    private void save() {
        try { index.save(indexFile); } catch (IOException e) { throw new IllegalStateException("cannot save body index", e); }
    }
    int replyCharsMinor() { return moderator.limit("minor"); }
    int replyCharsAdult() { return moderator.limit("adult"); }
    private String dataClass(UUID uuid) { return "adult".equals(classes.getString(uuid.toString())) ? "adult" : "minor"; }
    private void saveSafety() {
        safety.set("global", kills.global()); safety.set("helpers", new ArrayList<>(kills.helpers()));
        Path target = safetyFile.toPath(), temporary = target.resolveSibling("safety.yml.tmp");
        try {
            Files.writeString(temporary, safety.saveToString());
            try (var channel = java.nio.channels.FileChannel.open(temporary, java.nio.file.StandardOpenOption.WRITE)) { channel.force(true); }
            Files.move(temporary, target, java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) { throw new IllegalStateException("cannot save kill switches", e); }
    }
    static final int WORLD_RADIUS = 30_000_000; // vanilla world border: the default claim-radius, so a plot is the whole world
    private int claimRadius() { return Math.max(8, Math.min(WORLD_RADIUS, plugin.getConfig().getInt("claim-radius", WORLD_RADIUS))); }
    String playerId(UUID uuid) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256"); mac.init(new SecretKeySpec(playerKey, "HmacSHA256"));
            return "p_" + HexFormat.of().formatHex(mac.doFinal(uuid.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        } catch (java.security.GeneralSecurityException e) { throw new IllegalStateException(e); }
    }
    private void sweepParts(List<Entity> entities) {
        for (Entity e : entities) if (GolemVisual.isPart(e, partKey)) e.remove();
    }
    @EventHandler public void loaded(EntitiesLoadEvent event) {
        sweepParts(event.getEntities());
        for (Entity e : event.getEntities()) adopt(e); startup.loaded(event.getChunk());
    }
    @EventHandler public void unloaded(org.bukkit.event.world.EntitiesUnloadEvent event) {
        for (Entity e : event.getEntities()) {
            String id = e.getPersistentDataContainer().get(idKey, PersistentDataType.STRING);
            Body b = id == null ? null : bodies.get(id);
            if (b == null || b.entity != e) continue;
            menus.closeBody(id); b.runner.cancel("body_gone"); b.closeVisual(); b.untrack(); bodies.remove(id);
            // Entity and index remain persistent. The next chunk load adopts the same ID.
            emit("body.gone", b, Map.of("reason", "removed"));
        }
    }
    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true) public void died(org.bukkit.event.entity.EntityDeathEvent event) { HelperBelongings.died(plugin, event); }
    private void adopt(Entity e) {
        if (!terrainReady()) return;
        if (!(e instanceof Mob allay) || !(allay instanceof Allay || allay instanceof IronGolem)) return;
        var data = e.getPersistentDataContainer();
        String id = data.get(idKey, PersistentDataType.STRING);
        if (id == null) return;
        Body previous = bodies.get(id);
        if (previous != null && previous.entity.isValid()) return;
        if (previous != null) { previous.runner.cancel("body_gone"); previous.closeVisual(); previous.untrack(); bodies.remove(id); }
        if (mesh != null) {
            var custody = mesh.get(id);
            if (custody == null || !serverName.equals(custody.path("server").asText())) { allay.remove(); return; }
        }
        UUID owner = UUID.fromString(data.get(ownerKey, PersistentDataType.STRING));
        String name = data.get(nameKey, PersistentDataType.STRING);
        configure(allay, name);
        Body body = new Body(id, owner, name, allay);
        bodies.put(id, body);
        body.trackChunk();
        appeared(body);
    }
    private void configure(Mob al, String name) {
        al.customName(Component.text("[AI] " + name)); al.setCustomNameVisible(true);
        al.setAware(false); al.setGravity(al instanceof IronGolem); al.setCanPickupItems(false);
        if(al instanceof Allay allay) allay.setCanDuplicate(false);
        if(al instanceof IronGolem golem) GolemVisual.configure(golem, golemVisual);
        al.setInvulnerable(al instanceof Allay); al.setPersistent(true); al.setRemoveWhenFarAway(false); al.setSilent(true);
    }
    private void emit(String op, Body b, Map<String, Object> data) {
        if (connection != null && endpoint != null) endpoint.event(op, b.id, data);
    }
    private List<String> advertisedOps(Body body) { return HelperOps.advertised(plugin.getConfig(), body.inventory.size()); }
    private boolean flightdeckSpawn() { return plugin.getConfig().getBoolean("flightdeck-spawn", false); }
    private void appeared(Body b) {
        if (!terrainReady()) return;
        if (kills.killed(b.id) || !opening.allows(b.owner) || !serverEvidence.audit.healthy()) return;
        Map<String, Object> caps = new LinkedHashMap<>();
        caps.put("moves", b.walker() ? "walk" : "fly"); caps.put("inventory_stacks", b.inventory.size());
        caps.put("ops", advertisedOps(b)); caps.put("handoff", mesh != null); caps.put("data_class", true);
        if (plugin.getConfig().getBoolean("creative-helper", false)) caps.put("creative", true);
        if (flightdeckSpawn()) caps.put("max_helpers_per_owner", maxHelpersPerOwner);
        emit("body.appeared", b, Map.of("kind", b.kind(), "name", "[AI] " + b.name,
            "owner", Map.of("player", b.ownerId(), "data_class", dataClass(b.owner), "online", b.away.online(), "away_work", b.away.setting(), "delegates", delegation.roster(b.owner,this::playerId), "delegation_epoch", delegation.epoch(b.owner), "stop_epoch", b.stopEpoch), "pos", b.wirePos(),
            "capabilities", caps));
    }
    private void state(Body b) { state(b, true); }
    private void state(Body b, boolean observeOwner) {
        if (!terrainReady()) return;
        if (kills.killed(b.id) || !opening.allows(b.owner) || !serverEvidence.audit.healthy() || connection == null || !endpoint.connected(connection)) return;
        // Retain owner-observation cause across cadence retries.
        b.ownerStatePending |= observeOwner;
        b.statePending = !b.stateCadence.publish(endpoint.statePerSMax(), () -> {
            Map<String, Object> state = b.state(b.ownerStatePending);
            emit("mc.state", b, state); b.lastState = state; b.ownerStatePending = false;
        });
    }
    void authorityChanged() { for (Body b : bodies.values()) b.authority.invalidate(); }
    @Override public void opened(Object c) {
        authorityChanged(); menus.closeAll(); if (previews!=null) previews.clear();
        if (connection != null && connection != c) for (Body b : bodies.values()) b.runner.cancel("disconnected");
        for (Body b : bodies.values()) b.clearSelection();
        if (voice != null) voice.clear();
        connection = c; sessionId = UUID.randomUUID().toString();
        CloseDiagnostic.record("paper-opened", c, "session=" + sessionId);
        villagers.opened(c);
        for (Body b : bodies.values()) { b.stateCadence.reset(); appeared(b); state(b); }
        startup.attached();
    }
    @Override public void closed(Object c) {
        CloseDiagnostic.record("paper-close-entry", c, "session=" + sessionId + " current=" + (connection == c));
        if (connection != c) return;
        authorityChanged(); connection = null; if (previews!=null) previews.clear();
        if (voice != null) voice.clear();
        villagers.closed();
        menus.disconnected();
        for (Body b : bodies.values()) {
            CloseDiagnostic.record("paper-cancel", c, "session=" + sessionId + " helper=" + b.id + " task=" + b.runner.activeId());
            b.clearSelection(); b.runner.cancel("disconnected"); b.clearPresence();
            if (!kills.killed(b.id) && b.player() != null) b.player().sendMessage(Component.text("[AI] " + b.name + ": resting while disconnected."));
        }
    }
    @Override public void handle(Action a, Consumer<Result> done) {
        Body b = bodies.get(a.body());
        String auditSession = sessionId;
        Consumer<Result> audited = r -> { if(previews!=null)previews.settled(a,r); serverEvidence.audit.finish(a, b == null ? null : b.ownerId(), auditSession, r, done); };
        if (!terrainReady() && !a.op().equals("mc.stop")) { audited.accept(Result.rejected("killed", "disposable fixture unavailable")); return; }
        if (terrain != null && (a.op().equals("mc.place") || HelperOps.OPTIONAL.contains(a.op()))) {
            audited.accept(Result.rejected("unsupported", "terrain fixture supports ordinary dirt digs only")); return;
        }
        if (a.op().startsWith("villager.") && !a.delegation().isEmpty()) { audited.accept(Result.rejected("authority_revoked","villager delegation unsupported")); return; }
        if (a.op().startsWith("villager.")) { villagers.act(a, r -> serverEvidence.audit.finish(a, (String)a.args().get("player"), auditSession, r, done)); return; }
        if (mesh != null) {
            var custody = mesh.get(a.body());
            if (custody != null && (!serverName.equals(custody.path("server").asText()) || custody.path("pending").asBoolean())) {
                audited.accept(Result.rejected("not_here", "helper belongs to another server")); return;
            }
        }
        if (b == null) {
            String persistedOwner = index.getString("helpers." + a.body() + ".owner");
            if (persistedOwner != null && (kills.killed(a.body()) || !serverEvidence.audit.healthy())) {
                audited.accept(Result.rejected("killed", "safety lock is latched"));
            } else if (persistedOwner != null && !opening.allows(UUID.fromString(persistedOwner))) {
                audited.accept(Result.rejected("switched_off", "owner outside staged opening"));
            } else if (persistedOwner != null && a.op().equals("mc.stop")) {
                audited.accept(a.previewLease().isEmpty() && !a.args().containsKey("owner_stop_epoch") ? new Result("done", "stopped", "", Collections.singletonMap("cancelled", null)) : Result.rejected("authority_revoked","unloaded helper has no current Stop scope"));
            } else if (persistedOwner != null && Bukkit.getPlayer(UUID.fromString(persistedOwner)) == null) {
                if (Set.of("mc.reply", "menu.open").contains(a.op())) {
                    audited.accept(Result.rejected("no_owner_online", "owner offline")); return;
                }
                String code = "on".equals(index.getString("owners." + persistedOwner + ".away-work", "off")) ? "away_cap" : "owner_away";
                audited.accept(Result.rejected(code, "offline helper is unloaded"));
            } else audited.accept(Result.rejected("unknown_body", "no such helper"));
            return;
        }
        b.authorityGeneration(); // Record observed owner/policy changes even when admission refuses.
        if (!a.op().equals("mc.stop") && (!b.entity.isValid() || !b.owner.toString().equals(b.entity.getPersistentDataContainer().get(ownerKey, PersistentDataType.STRING)))) { audited.accept(Result.rejected(b.entity.isValid() ? "authority_revoked" : "body_gone", "live helper custody changed")); return; }
        if (!delegation.valid(b.owner,a.delegation(),this::playerId)) { audited.accept(Result.rejected("authority_revoked", "delegation revoked")); return; }
        if (!a.delegation().isEmpty() && b.runner.activeId()!=null && b.delegatedAction.isEmpty()) {
            audited.accept(Result.rejected("busy", "owner has priority")); return;
        }
        // Refuse private owner context before preview/world reads or admission bookkeeping.
        if (!a.delegation().isEmpty() && (a.op().equals("mc.preview") || a.op().equals("mc.query") && "owner".equals(a.args().get("what")))) {
            audited.accept(Result.rejected("authority_revoked", "owner context is not delegated")); return;
        }
        if (kills.killed(b.id) || !serverEvidence.audit.healthy()) { audited.accept(Result.rejected("killed", "safety lock is latched")); return; }
        if (!opening.allows(b.owner)) { audited.accept(Result.rejected("switched_off", "owner outside staged opening")); return; }
        if (HelperOps.OPTIONAL.contains(a.op()) && !advertisedOps(b).contains(a.op())) { audited.accept(Result.rejected("unsupported", "operation disabled")); return; }
        // Private delivery is unavailable even when physical away work is enabled.
        if (b.player() == null && Set.of("mc.reply", "menu.open").contains(a.op())) {
            audited.accept(Result.rejected("no_owner_online", "owner offline")); return;
        }
        if (!a.op().equals("mc.stop")) {
            boolean reqOwner = plugin.getConfig().getBoolean("require-owner-online", true);
            String gate = reqOwner ? b.away.runningRefusal() : null;
            if (gate == null && b.runner.activeId() != null && !Set.of("mc.query", "mc.preview", "mc.reply", "menu.open").contains(a.op())) gate = "busy";
            if (gate == null && reqOwner) gate = a.op().equals("mc.query") && "owner".equals(a.args().get("what")) ? b.away.admitObservation() : b.away.admit();
            if (gate != null) { audited.accept(Result.rejected(gate, "away work or task admission refused")); return; }
        }
        if (a.op().equals("mc.stop") && a.args().containsKey("owner_stop_epoch") && !b.stopEpoch.equals(a.args().get("owner_stop_epoch"))) { audited.accept(Result.rejected("authority_revoked","owner Stop epoch changed")); return; }
        if (a.op().equals("mc.preview")) { previews.track(b.id); audited.accept(previews.act(a)); return; }
        if (previews!=null&&!previews.permits(a)) { audited.accept(Result.rejected("authority_revoked","preview lease revoked or different cells")); return; }
        if (a.op().equals("mc.stop")&&!a.previewLease().isEmpty()&&b.runner.activeId()!=null&&!a.previewLease().equals(b.previewLease)) { audited.accept(Result.rejected("authority_revoked","Stop belongs to a different task lease")); return; }
        if (a.op().equals("menu.open")) { menus.open(a, b.player(), audited); return; }
        if (a.op().equals("mc.reply")) {
            Player owner = b.player(); Object replySession=connection; long replyAuthority=b.authorityGeneration();
            if (owner == null) { audited.accept(Result.rejected("no_owner_online", "owner offline")); return; }
            Moderator.Decision decision = moderator.moderate((String) a.args().get("text"), dataClass(b.owner));
            if (decision.dropped()) { audited.accept(Result.rejected("moderation_dropped", "line refused")); return; }
            if(b.authorityGeneration()!=replyAuthority || connection!=replySession || replySession==null || !endpoint.connected(replySession) || bodies.get(b.id)!=b || b.player()!=owner || a.args().containsKey("owner_presence_epoch") && !b.presenceEpoch.equals(a.args().get("owner_presence_epoch")) || a.args().containsKey("owner_stop_epoch") && !b.stopEpoch.equals(a.args().get("owner_stop_epoch"))) {audited.accept(Result.rejected("no_owner_online","owner custody changed"));return;} owner.sendMessage(Component.text("[AI] " + b.name + ": " + decision.text()));
            audited.accept(new Result("done", "shown", "", Map.of("shown", decision.text(), "moderation", decision.status())));
            return;
        }
        // A runtime's confirmed Stop is also a menu replacement barrier. A
        // still-open old Stop button must not cancel one step of a newer job
        // while leaving its external multi-step continuation alive.
        if (a.op().equals("mc.stop")) { menus.closeBody(b.id); if (previews!=null) previews.stop(a); }
        // Never relabel an executing task with a rejected incoming action.
        if (a.op().equals("mc.stop") || b.runner.activeId()==null) { b.delegatedAction=a.delegation(); b.previewLease=a.previewLease(); }
        b.runner.submit(a, audited);
        if (a.id().equals(b.runner.activeId())) {
            b.visualAction = a.op();
            b.statusText = HelperHud.describeAction(a);
            // Publish accepted task identity on the next tick (after runner.tick),
            // through the existing cadence cap, not the one-second background diff.
            b.statePending = true;
            b.ownerStatePending |= a.delegation().isEmpty();
        }
    }
    @Override public void refused(Action action, Result refusal, Consumer<Result> done) {
        Body b = bodies.get(action.body());
        serverEvidence.audit.finish(action, b == null ? null : b.ownerId(), sessionId, refusal, done);
    }
    @Override public void afterResult(Action action) {
        Body b = bodies.get(action.body());
        if (b != null && action.delegation().isEmpty()) state(b); // Delegates cannot trigger private owner observations; periodic state is independent.
    }
    void tick() {
        if (previews != null) previews.tick();
        if (voice != null) voice.prune();
        if (!terrainReady()) return;
        villagers.tick();
        if (mesh != null) arrivals();
        ticks++;
        for (Body b : List.copyOf(bodies.values())) {
            // Unloaded persistent entities are not dead. Never erase their index.
            if (!b.entity.isValid() && !b.entity.isDead()) { b.closeVisual(); continue; }
            if (b.entity.isDead()) {
                menus.closeBody(b.id); b.runner.cancel("body_gone"); emit("body.gone", b, Map.of("reason", "died"));
                b.closeVisual(); bodies.remove(b.id); index.set("helpers." + b.id, null); b.untrack(); if (mesh != null) mesh.remove(b.id, serverName); save(); continue;
            }
            if (b.walker()) b.ground.fall();
            boolean working = b.runner.activeId() != null && Set.of("mc.dig", "mc.place").contains(b.visualAction);
            if (!serverEvidence.audit.healthy()) b.runner.cancel("killed");
            else if (!opening.allows(b.owner)) b.runner.cancel("switched_off");
            else if (b.workRefusal() != null) b.runner.cancel(b.workRefusal());
            else b.runner.tick();
            if (b.visual != null && bodies.containsKey(b.id)) b.visual.tick(working && b.workRefusal() == null && !kills.killed(b.id) && opening.allows(b.owner) && serverEvidence.audit.healthy());
            if (!bodies.containsKey(b.id)) continue;
            b.presence.present(b, b.presentable(b.player()), plugin.getConfig().getBoolean("status-hud", true), ticks, bubbles);
            b.entity.setVelocity(new Vector());
            b.trackChunk();
            if (connection != null && endpoint.connected(connection) && ticks % 20 == 0 && !OwnerSnapshot.sameState(b.state(),b.lastState)) state(b);
            else if (b.statePending) state(b, false);
        }
    }
    private void cross(Body b, Vec3 to) {
        if (!terrainReady()) return;
        String claim = "claims." + b.owner;
        Map<String,Object> snapshot = new LinkedHashMap<>();
        snapshot.put("owner", b.owner.toString()); snapshot.put("name", b.name);
        if (terrain != null) {
            try { snapshot.put("terrainFixture", terrain.fixture()); snapshot.put("terrainPrefix", terrain.watermark(terrainPort)); }
            catch (RuntimeException e) { terrainFailed(e); return; }
        }
        snapshot.put("kind",b.kind()); snapshot.put("inventory",b.inventory.encoded());
        snapshot.put("dataClass", dataClass(b.owner));
        snapshot.put("awayWork", b.away.setting());
        snapshot.put("claimX", index.getInt(claim + ".x")); snapshot.put("claimZ", index.getInt(claim + ".z"));
        snapshot.put("x", to.x()); snapshot.put("y", to.y()); snapshot.put("z", to.z());
        var hand = b.entity.getEquipment().getItemInMainHand();
        // Paper deliberately refuses serializeAsBytes() on an empty stack.
        snapshot.put("hand", hand.getType().isAir() ? "" : Base64.getEncoder().encodeToString(hand.serializeAsBytes()));
        // Publish custody first. This thread cannot execute another action during the
        // following cancellation/removal; the peer can act only on its own entity.
        mesh.transfer(b.id, serverName, meshPeer, snapshot);
        b.runner.cancel("crossing"); b.clearSelection(); menus.closeBody(b.id);
        b.closeVisual(); b.entity.remove(); bodies.remove(b.id); b.untrack();
        index.set("helpers." + b.id, null); save();
        emit("body.departed", b, Map.of("server", meshPeer));
        mesh.release(b.id, serverName);
    }
    private void arrivals() {
        for (var entry : mesh.pending(serverName).entrySet()) {
            String id = entry.getKey(); var row = entry.getValue();
            // Tick-start sync alone races a source commit + transfer arriving
            // later in this pass. Reconcile the transfer's exact required prefix
            // BEFORE any destination entity, claim, inventory or arrival exists.
            if (terrain != null) {
                try {
                    if (!row.path("terrainPrefix").isInt()) throw new IllegalStateException("missing transfer terrain prefix");
                    terrain.requirePrefix(row.path("terrainFixture").asText(), row.path("terrainPrefix").intValue(), terrainPort);
                } catch (RuntimeException e) { terrainFailed(e); return; }
            }
            Body b = bodies.get(id);
            if (b == null) {
                World w = Bukkit.getWorlds().getFirst();
                UUID owner = UUID.fromString(row.path("owner").asText());
                String name = row.path("name").asText();
                authorityChanged(); String claim = "claims." + owner;
                index.set(claim + ".world", w.getUID().toString());
                index.set(claim + ".x", row.path("claimX").asInt()); index.set(claim + ".z", row.path("claimZ").asInt());
                index.set("owners." + owner + ".away-work", row.path("awayWork").asText("off"));
                classes.set(owner.toString(), row.path("dataClass").asText());
                try { classes.save(classesFile); } catch (IOException e) { throw new IllegalStateException(e); }
                Location at = new Location(w, row.path("x").asDouble(), row.path("y").asDouble(), row.path("z").asDouble());
                w.getChunkAt(at);
                Mob entity = HelperCommand.spawnMob(at, row.path("kind").asText("allay"), al -> {
                    configure(al, name);
                    al.getPersistentDataContainer().set(idKey, PersistentDataType.STRING, id);
                    al.getPersistentDataContainer().set(ownerKey, PersistentDataType.STRING, owner.toString());
                    al.getPersistentDataContainer().set(nameKey, PersistentDataType.STRING, name);
                    String hand = row.path("hand").asText();
                    al.getEquipment().setItemInMainHand(hand.isEmpty() ? new org.bukkit.inventory.ItemStack(Material.AIR)
                        : org.bukkit.inventory.ItemStack.deserializeBytes(Base64.getDecoder().decode(hand)));
                });
                b = new Body(id, owner, name, entity);
                if(row.path("inventory").isArray()) {
                    var encoded=row.path("inventory");
                    var slots=b.inventory.snapshot();
                    if(encoded.size()!=slots.length) throw new IllegalStateException("mesh inventory capacity mismatch");
                    for(int i=0;i<slots.length;i++) slots[i]=encoded.get(i).asText().isEmpty()?null:org.bukkit.inventory.ItemStack.deserializeBytes(Base64.getDecoder().decode(encoded.get(i).asText()));
                    b.inventory.write(slots);
                }
                bodies.put(id, b); b.trackChunk(); save();
            }
            mesh.arrived(id, serverName, row.path("generation").asLong());
            emit("body.arrived", b, Map.of("server", serverName));
            appeared(b); state(b);
        }
    }
    void shutdown() {
        delegation.close(); if (previews != null) previews.clear();
        if (voice != null) voice.shutdown();
        villagers.shutdown();
        bubbles.shutdown();
        menus.closeAll();
        connection = null;
        for (Body b : bodies.values()) { b.runner.cancel("disconnected"); b.closeVisual(); b.untrack(); }
        save(); // Never remove persistent helper entities on shutdown.
    }
    List<String> ownedHelperNames(UUID owner) { return List.copyOf(HelperCommand.ownedHelpers(index.getConfigurationSection("helpers"), owner, bodies).values()); }
    @Override public boolean onCommand(CommandSender sender, Command cmd, String label, String[] args) {
        if (args.length == 0) return false;
        if (args[0].equals("spawn-for")) return HelperCommand.spawnFor(sender, args, flightdeckSpawn(), this::playerId,
                (owner, anchor, nonce, epoch) -> {
                    Body b = bodies.get(anchor);
                    return b != null && b.player() == owner && owner.isOnline() && b.presenceEpoch.equals(epoch) && endpoint != null && endpoint.connected(connection, nonce);
                }, this::spawnHelper);
        if (args[0].equals("hud") || args[0].equals("mood")) {
            return HelperHud.handleCommand(sender, args, (normalized, mood) -> {
                Body target = bodies.get(args[1]);
                if (target == null) return "helper: unknown body";
                target.externalStatus = normalized; target.externalMood = mood;
                if (normalized.equalsIgnoreCase("off")) bubbles.remove(target.entity);
                if (args[0].equals("hud")) target.presence.subtitle(target, terrainHealthy && plugin.getConfig().getBoolean("status-hud", true), normalized);
                return null;
            });
        }
        if (Set.of("kill", "release", "class", "status", "open").contains(args[0])) return staffCommand(sender, args);
        if (!(sender instanceof Player player)) { sender.sendMessage("helper: player command"); return true; }
        switch (args[0]) {
            case "preview" -> { return previews.command(player,args); }
            case "delegate" -> { return delegation.command(player,args); }
            case "unpair" -> {
                if (args.length != 1) return false;
                if (voice != null) voice.unpair(player.getUniqueId());
                player.sendMessage("helper: voice unpaired");
            }
            case "pair" -> {
                if (args.length < 2 || args.length > 3) return false;
                List<Body> owned = bodies.values().stream().filter(b -> b.owner.equals(player.getUniqueId())
                    && (args.length == 2 || b.name.equalsIgnoreCase(args[2]))).toList();
                if (voice == null || owned.size() != 1 || !voice.pair(player.getUniqueId(), owned.getFirst().id, args[1]))
                    player.sendMessage("helper: voice denied; select one owned helper and check host adult voice policy");
                else player.sendMessage("helper: voice pairing pending durable confirmation");
            }
            case "away" -> {
                if (args.length != 2 || !Set.of("on", "off").contains(args[1])) {
                    player.sendMessage("helper: use away on|off"); break;
                }
                String path = "owners." + player.getUniqueId() + ".away-work";
                Object before = index.get(path); index.set(path, args[1]);
                try { save(); }
                catch (RuntimeException e) { index.set(path, before); throw e; }
                for (Body b : bodies.values()) if (b.owner.equals(player.getUniqueId())) { b.away.setting(args[1].equals("on")); state(b); }
                player.sendMessage("helper: away " + args[1]);
            }
            case "claim" -> {
                if (previews!=null) previews.cancelOwner(player.getUniqueId());
                for (Body b : bodies.values()) if (b.owner.equals(player.getUniqueId())) { b.authority.invalidate(); b.clearSelection(); menus.closeBody(b.id); }
                Location l = player.getLocation(); String path = "claims." + player.getUniqueId();
                index.set(path + ".world", l.getWorld().getUID().toString());
                index.set(path + ".x", l.getBlockX()); index.set(path + ".z", l.getBlockZ()); save();
                int width = 2 * claimRadius();
                player.sendMessage(claimRadius() >= WORLD_RADIUS ? "helper: claimed this world" : "helper: claimed " + width + " x " + width + " plot");
            }
            case "spawn", "spawn-team" -> spawnHelper(player, args.length > 3 ? "" : args.length > 2 ? args[2] : "allay",
                args.length > 1 ? args[1] : null, player, () -> true);
            case "dismiss" -> {
                Body existing = HelperCommand.dismissTarget(player, args, index.getConfigurationSection("helpers"), bodies);
                if (existing == null) break;
                menus.closeBody(existing.id); existing.runner.cancel("body_gone"); emit("body.gone", existing, Map.of("reason", "removed"));
                existing.closeVisual(); HelperBelongings.drop(plugin, existing.entity); existing.entity.remove(); existing.untrack(); bodies.remove(existing.id);
                index.set("helpers." + existing.id, null); if (mesh != null) mesh.remove(existing.id, serverName); save(); player.sendMessage("helper: dismissed");
            }
            default -> { return false; }
        }
        return true;
    }
    private void spawnHelper(Player player, String kind, String requested, CommandSender reply, java.util.function.BooleanSupplier admit) {
        if (!opening.allows(player.getUniqueId()) || reply != player && (!terrainReady() || kills.global() || !serverEvidence.audit.healthy())) { reply.sendMessage("helper: switched_off"); return; }
        UUID owner = player.getUniqueId();
        var live = bodies.values().stream().filter(b -> b.owner.equals(owner)).map(b -> b.id).toList();
        if (HelperCommand.ownedCount(index.getConfigurationSection("helpers"), owner, live) >= maxHelpersPerOwner)
            { reply.sendMessage("helper: already has a helper (limit " + maxHelpersPerOwner + ")"); return; }
        String name = HelperCommand.spawnName(plugin.getConfig().getStringList("names"), requested, ownedHelperNames(owner), reply);
        if (name == null) return;
        if (!Set.of("allay", "golem").contains(kind)) { reply.sendMessage("helper: spawn <name> [allay|golem]"); return; }
        Location at = HelperSpawnSpot.find(player, kind, reply); if (at == null) return;
        String id = "h_" + UUID.randomUUID();
        if (!admit.getAsBoolean()) { reply.sendMessage("helper: spawn unavailable"); return; }
        Mob al = HelperCommand.spawnMob(at, kind, e -> {
            configure(e, name);
            var data = e.getPersistentDataContainer();
            data.set(idKey, PersistentDataType.STRING, id);
            data.set(ownerKey, PersistentDataType.STRING, player.getUniqueId().toString());
            data.set(nameKey, PersistentDataType.STRING, name);
        });
        if (!al.isValid()) { reply.sendMessage("helper: spawn unavailable"); return; }
        if (mesh != null && !mesh.register(id, serverName)) throw new IllegalStateException("duplicate mesh id");
        adopt(al); save(); HelperCommand.spawned(player, reply, name, id, al, index, plugin.getConfig());
    }
    private boolean staffCommand(CommandSender sender, String[] args) {
        if (!sender.hasPermission("craftmax.staff")) { sender.sendMessage("helper: operator only"); return true; }
        if (args[0].equals("open")) return openingCommand(sender, args);
        if (args[0].equals("status")) {
            sender.sendMessage("helper: connected=" + (connection != null) + " helpers=" + bodies.size()
                + " tasks=" + bodies.values().stream().filter(b -> b.runner.activeId() != null).count()
                + " tickets=" + Bukkit.getWorlds().stream().mapToInt(w -> w.getPluginChunkTickets().getOrDefault(plugin, List.of()).size()).sum()); return true;
        }
        if (args[0].equals("class")) {
            if (args.length != 3 || !Set.of("minor", "adult").contains(args[2])) return false;
            Player player = Bukkit.getPlayerExact(args[1]);
            if (player == null) { sender.sendMessage("helper: player must be online"); return true; }
            if (voice != null) voice.unpair(player.getUniqueId());
            classes.set(player.getUniqueId().toString(), args[2]);
            delegation.rotate(player.getUniqueId());
            for (Body b : bodies.values()) if (b.owner.equals(player.getUniqueId())) {
                if (!b.delegatedAction.isEmpty()) b.runner.cancel("authority_revoked"); state(b);
            }
            try { classes.save(classesFile); } catch (IOException e) { throw new IllegalStateException("cannot save classes", e); }
            sender.sendMessage("helper: class " + args[2]); return true;
        }
        if (args.length != 2) return false;
        boolean kill = args[0].equals("kill"), all = args[1].equals("all");
        Set<String> selectedIds = new HashSet<>();
        for (Body b : bodies.values()) if (all || b.id.equals(args[1]) || b.name.equalsIgnoreCase(args[1])) selectedIds.add(b.id);
        var known = index.getConfigurationSection("helpers");
        if (known != null) for (String id : known.getKeys(false))
            if (all || id.equals(args[1]) || args[1].equalsIgnoreCase(index.getString("helpers." + id + ".name"))) selectedIds.add(id);
        if (!all && selectedIds.isEmpty()) { sender.sendMessage("helper: no such helper"); return true; }
        // Release loads the body immediately. An offline body still gains no ticket or work authority.
        if (!kill) for (String id : selectedIds) if (!bodies.containsKey(id)) {
            String path = "helpers." + id;
            World w = Bukkit.getWorld(UUID.fromString(index.getString(path + ".world")));
            if (w != null) w.getChunkAt(index.getInt(path + ".cx"), index.getInt(path + ".cz"));
        }
        List<Body> selected = bodies.values().stream().filter(b -> selectedIds.contains(b.id)).toList();
        Map<String,Boolean> before = new HashMap<>();
        for (Body b : selected) before.put(b.id, kills.killed(b.id));
        if (all) kills.set("all", kill); else for (String id : selectedIds) kills.set(id, kill);
        if (all && kill) villagers.killed(); if (previews != null) for (Body b : selected) if (kills.killed(b.id)) previews.cancel(b.id);
        try { saveSafety(); }
        catch (RuntimeException e) {
            if (!kill) {
                if (all) kills.set("all", true); else for (String id : selectedIds) kills.set(id, true);
            }
            for (Body b : selected) if (kills.killed(b.id)) { if (previews != null) previews.cancel(b.id); b.runner.cancel("killed"); }
            throw e;
        }
        for (Body b : selected) {
            boolean now = kills.killed(b.id);
            if (now && !before.get(b.id)) {
                menus.closeBody(b.id); b.clearSelection(); b.runner.cancel("killed"); b.clearPresence(); if (opening.allows(b.owner)) emit("body.gone", b, Map.of("reason", "killed"));
            } else if (!now && before.get(b.id)) { appeared(b); state(b); }
        }
        sender.sendMessage("helper: " + (kill ? "killed " : "released ") + args[1]); return true;
    }
    private boolean openingCommand(CommandSender sender, String[] args) {
        StagedOpening next;
        try {
            next = HelperCommand.parseOpening(args, Bukkit::getPlayerExact);
        } catch (IllegalArgumentException e) {
            sender.sendMessage("helper: invalid opening; use open all|none|share <0..100>|list <online names or UUIDs>"); return true;
        }
        try { next.save(openingFile); }
        catch (IOException e) { sender.sendMessage("helper: opening not changed: save failed"); plugin.getLogger().log(java.util.logging.Level.SEVERE, "cannot save opening", e); return true; }
        StagedOpening before = opening;
        opening = next; // All transitions and cancellation run on the Paper server thread.
        for (Body b : bodies.values()) {
            if (before.allows(b.owner) && !next.allows(b.owner)) {
                if (previews != null) previews.cancel(b.id); menus.closeBody(b.id); b.clearSelection(); b.runner.cancel("switched_off"); b.clearPresence();
                if (!kills.killed(b.id) && serverEvidence.audit.healthy()) emit("body.gone", b, Map.of("reason", "switched_off"));
            } else if (!before.allows(b.owner) && next.allows(b.owner)) { appeared(b); state(b); }
        }
        sender.sendMessage("helper: opening " + next.mode() + (next.mode().equals("share") ? " " + next.percent() : ""));
        return true;
    }
    @EventHandler public void select(org.bukkit.event.player.PlayerInteractEvent event) {
        if (event.getHand() != EquipmentSlot.HAND || event.getAction() != org.bukkit.event.block.Action.RIGHT_CLICK_BLOCK
            || event.getItem() == null || event.getItem().getType() != Material.STICK) return;
        Player player = event.getPlayer();
        Body b = bodies.values().stream().filter(body -> body.owner.equals(player.getUniqueId())).findFirst().orElse(null);
        if (b == null) return;
        event.setCancelled(true); // Never open a container/use a block as a side effect of selection.
        if (kills.killed(b.id) || !opening.allows(b.owner) || !serverEvidence.audit.healthy() || connection == null) { b.clearSelection(); return; }
        Location at = event.getClickedBlock().getLocation();
        if (!player.getWorld().equals(b.entity.getWorld()) || player.getEyeLocation().distanceSquared(at.clone().add(.5,.5,.5)) > 49) {
            b.clearSelection(); return;
        }
        RegionSelection.Box claim = b.claimBox();
        if (claim == null) { b.clearSelection(); player.sendMessage("helper: claim a plot first"); return; }
        RegionSelection.Point p = point(at);
        if (b.corner == null) {
            b.region = null; b.corner = p; player.sendMessage("helper: first corner selected");
        } else {
            b.region = RegionSelection.clip(b.corner, p, claim); b.corner = null;
            player.sendMessage(b.region == null ? "helper: region empty or exceeds 96 blocks" : "helper: region selected (clipped to claim)");
        }
    }
    private static RegionSelection.Point point(Location l) { return new RegionSelection.Point(l.getBlockX(), l.getBlockY(), l.getBlockZ()); }
    private Map<String, Object> grounding(Body b) { return OwnerSnapshot.command(b.player(),b.ownerId(),dataClass(b.owner),b.ownerSnapshot()); }
    @EventHandler public void quit(org.bukkit.event.player.PlayerQuitEvent event) {
        for(Body b:bodies.values())if(b.owner.equals(event.getPlayer().getUniqueId())) {b.actor=event.getPlayer();b.presenceEpoch=UUID.randomUUID().toString();b.away.left(b.runner.activeId()!=null);}
        if (voice != null) voice.unpair(event.getPlayer().getUniqueId());
        clearSelection(event.getPlayer());
        for (Body b : bodies.values()) if (b.owner.equals(event.getPlayer().getUniqueId())) {
            b.clearPresence();
            String refusal = b.workRefusal();
            if (refusal != null) b.runner.cancel(refusal);
            b.trackChunk(); state(b);
        }
    }
    @EventHandler public void joined(org.bukkit.event.player.PlayerJoinEvent event) {
        UUID owner = event.getPlayer().getUniqueId();
        var helpers = index.getConfigurationSection("helpers");
        if (helpers != null) for (String id : helpers.getKeys(false)) {
            String path = "helpers." + id;
            if (!owner.toString().equals(index.getString(path + ".owner"))) continue;
            World w = Bukkit.getWorld(UUID.fromString(index.getString(path + ".world")));
            if (w != null) w.getChunkAt(index.getInt(path + ".cx"), index.getInt(path + ".cz"));
        }
        for (Body b : bodies.values()) if (b.owner.equals(owner)) {
            b.actor = event.getPlayer(); b.away.returned(); b.trackChunk(); state(b);
        }
    }
    @EventHandler public void worldChanged(org.bukkit.event.player.PlayerChangedWorldEvent event) { clearSelection(event.getPlayer()); }
    private void clearSelection(Player p) { if (previews!=null) previews.cancelOwner(p.getUniqueId()); menus.close(p.getUniqueId()); for (Body b : bodies.values()) if (b.owner.equals(p.getUniqueId())) b.clearSelection(); }
    @EventHandler(ignoreCancelled = true) public void clicked(PlayerInteractEntityEvent event) {
        if (event instanceof ContainerWorld.TransferInteraction) return;
        for (Body b : bodies.values()) if (b.entity.equals(event.getRightClicked())) {
            event.setCancelled(true); // Both hands: never give/take an item through vanilla interaction.
            if (event.getHand() == EquipmentSlot.HAND && b.owner.equals(event.getPlayer().getUniqueId()) && !HelperHud.withheld(event.getPlayer(), true, b.entity, b.name, kills.killed(b.id) || !opening.allows(b.owner), auditHealthy())) {
                if (connection == null || !endpoint.connected(connection)) resting(b);
                else emit("mc.clicked", b, grounding(b));
            }
            return;
        }
    }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void heard(AsyncPlayerChatEvent event) {
        Player speaker=event.getPlayer(); UUID owner = speaker.getUniqueId(); String text = event.getMessage(); Object origin = connection;
        // Pin both ingress sessions; neither replacement may inherit queued speech.
        plugin.getServer().getScheduler().runTask(plugin, () -> { if (connection == origin && Bukkit.getPlayer(owner)==speaker && speaker.isOnline()) heard(owner, null, text); });
    }
    @EventHandler(ignoreCancelled = true) public void whisper(PlayerCommandPreprocessEvent event) {
        String[] words = event.getMessage().split("\\s+", 3);
        if (words.length != 3 || !Set.of("/msg", "/tell", "/w").contains(words[0].toLowerCase(Locale.ROOT))) return;
        UUID owner = event.getPlayer().getUniqueId();
        boolean addressed = bodies.values().stream().anyMatch(b -> delegation.allowed(b.owner,owner) && b.name.equalsIgnoreCase(words[1]));
        if (addressed) { event.setCancelled(true); heard(owner, words[1], words[2]); }
    }
    private void heard(UUID owner, String whisper, String text) { heard(owner, whisper, text, null); }
    private void heard(UUID owner, String whisper, String text, String onlyBody) {
        for (Body b : bodies.values()) {
            if (onlyBody != null && !onlyBody.equals(b.id)) continue;
            if (!delegation.allowed(b.owner,owner) || b.player() == null) continue;
            if (whisper == null && !text.matches("(?is).*\\b" + java.util.regex.Pattern.quote(b.name) + "\\b.*")) continue;
            if (whisper != null && !b.name.equalsIgnoreCase(whisper)) continue;
            if (text.isBlank()) continue;
            String bounded = text.substring(0, Math.min(text.length(), 256));
            if (HelperHud.withheld(b.player(), b.owner.equals(owner), b.entity, b.name, kills.killed(b.id) || !opening.allows(b.owner), auditHealthy())) continue;
            // Fixed adapter-owned text only. Do not retain the utterance or an
            // interaction for a future connection, even when this is a whisper.
            if (connection == null || !endpoint.connected(connection)) { resting(b); continue; }
            Player speaker = Bukkit.getPlayer(owner);
            if (speaker == null || !speaker.getWorld().equals(b.entity.getWorld())) continue;
            // Do not capture the owner's private gaze for a delegated utterance.
            Map<String, Object> data = b.owner.equals(owner) ? grounding(b) : new LinkedHashMap<>();
            data.put("data_class",dataClass(b.owner)); data.put("text",bounded);
            data.put("player", playerId(owner));
            data.put("owner_pos", point(speaker.getLocation()).wire());
            // Delegates retain legacy speaker grounding, never receive the owner's gaze.
            if (!b.owner.equals(owner)) data.put("looking_at",OwnerSnapshot.legacyLookingAt(speaker));
            if (b.owner.equals(owner) && b.region != null) { data.put("region", b.region.wire()); b.region = null; }
            emit("mc.heard", b, data);
        }
    }
    private void resting(Body b) { HelperHud.resting(b.player(),b.entity.getWorld(),b.name); }
    final class Body implements BodyPort {
        final String id, name;
        final UUID owner;
        final TaskAuthority authority;
        String stopEpoch = UUID.randomUUID().toString(), presenceEpoch = UUID.randomUUID().toString();
        final Mob entity;
        final HelperInventory inventory;
        final GolemVisual visual;
        String visualAction = "";
        String statusText = "waiting for orders.";
        String externalStatus = "";
        HelperMood externalMood;
        final HelperPresence presence = new HelperPresence();
        boolean presentable(Player player) {
            return !kills.killed(id) && opening.allows(owner) && serverEvidence.audit.healthy() && HelperPresence.sameWorldOwner(entity, player);
        }
        void clearPresence() {
            externalStatus = ""; externalMood = null;
            presence.mood(HelperMood.IDLE, ticks);
            bubbles.remove(entity);
        }
        void closeVisual() { clearPresence(); if (visual != null) visual.close(); }
        final GroundNavigation ground;
        boolean walker() { return entity instanceof IronGolem; }
        String kind() { return walker()?"golem":"allay"; }
        final TaskRunner runner;
        Map<String,String> delegatedAction=Map.of(); String previewLease="";
        final AwayWork away;
        Player actor; // attribution only: never use this retained offline reference for UI/presence.
        final BlockWorld blockWorld;
        Location anchor;
        Chunk chunk;
        Map<String, Object> lastState;
        final StateCadence stateCadence = new StateCadence(System::nanoTime);
        boolean statePending;
        boolean ownerStatePending;
        RegionSelection.Point corner;
        RegionSelection.Box region;
        void clearSelection() { corner = null; region = null; }
        RegionSelection.Box claimBox() { return BodyClaims.box(entity, index, owner, claimRadius()); }
        Body(String id, UUID owner, String name, Mob entity) {
            this.id = id; this.owner = owner; this.name = name; this.entity = entity; anchor = entity.getLocation();
            inventory=new HelperInventory(plugin,entity);
            authority = new TaskAuthority(() -> TaskAuthority.policy(plugin.getConfig(), index, owner, entity, ownerKey), () -> authorityRevision = Math.incrementExact(authorityRevision));
            ground=entity instanceof IronGolem?new GroundNavigation(entity,this::canRoam):null;
            String path = "helpers." + id;
            index.set(path + ".owner", owner.toString()); index.set(path + ".name", name); index.set(path + ".world", entity.getWorld().getUID().toString());
            index.set(path + ".cx", anchor.getBlockX() >> 4); index.set(path + ".cz", anchor.getBlockZ() >> 4); save(); PlayerClasses.recordAtCreation(plugin, classes, classesFile, owner);
            actor = Bukkit.getPlayer(owner);
            away = new AwayWork("on".equals(index.getString("owners." + owner + ".away-work", plugin.getConfig().getString("away-work.default", "off"))), actor != null,
                Math.max(1, (long)(plugin.getConfig().getDouble("away-work.minutes", 15) * 60000)),
                Math.max(1, plugin.getConfig().getInt("away-work.actions", 100)), () -> System.nanoTime() / 1_000_000L);
            blockWorld = new BlockWorld(plugin, entity, inventory, this::protectionActor, this::claimed, HelperBodies.this::playerId, HelperBodies.this::dataClass,
                terrain, terrainPort, HelperBodies.this::terrainFailed, serverEvidence, () -> ServerEvidence.binding(id, connection), plugin.provenance(), id);
            runner = new TaskRunner(this, () -> System.nanoTime() / 1_000_000L,
                (task, pos) -> emit("mc.stuck", this, Map.of("task", task, "pos", pos, "reason", "no_progress")));
            visual = entity instanceof IronGolem golem ? new GolemVisual(plugin, golem, id, golemVisual) : null;
        }
        public Vec3 position() { Location l = entity.getLocation(); return new Vec3(l.getX(), l.getY(), l.getZ()); }
        public boolean walks() { return walker(); }
        public void navigate(Vec3 target,double radius,long now,java.util.function.BooleanSupplier active) {
            ground.tick(target,radius,now,active);
            if(!active.getAsBoolean()) return;
            Vec3 at=position();
            if(mesh!=null && (meshSide.equals("west")?at.x()>=0:at.x()<0)) cross(this,at);
            else anchor=entity.getLocation();
        }
        public void stopNavigation() { if(ground!=null) ground.stop(); }
        public void move(Vec3 to) {
            if (mesh != null && (meshSide.equals("west") ? to.x() >= 0 : to.x() < 0)) {
                cross(this, to); return;
            }
            Location l = new Location(entity.getWorld(), to.x(), to.y(), to.z());
            if (entity.teleport(l)) anchor = l;
        }
        public boolean blocked(Vec3 p) {
            World w = entity.getWorld(); double hw = entity.getWidth() / 2, h = entity.getHeight();
            return p.y() < w.getMinHeight() || p.y() + h >= w.getMaxHeight() || !canRoam(p)
                || w.hasCollisionsIn(new BoundingBox(p.x()-hw, p.y(), p.z()-hw, p.x()+hw, p.y()+h, p.z()+hw));
        }
        public String ownerId() { return playerId(owner); }
        public Map<String,Object> ownerSnapshot() {
            Player p = player();
            if (p == null || !p.isOnline() || !p.getWorld().equals(entity.getWorld())) return null;
            var snapshot=new LinkedHashMap<>(OwnerSnapshot.capture(p,e -> e instanceof Player target ? playerId(target.getUniqueId())
                : bodies.values().stream().filter(b -> b.entity.equals(e)).map(b -> b.id).findFirst().orElse("e_"+e.getUniqueId()))); snapshot.put("presence_epoch",presenceEpoch);snapshot.put("stop_epoch",stopEpoch);return snapshot;
        }
        Player player() { return away.online() ? Bukkit.getPlayer(owner) : null; }
        Player protectionActor() { return workRefusal() == null ? (player() != null ? player() : actor) : null; }
        public long authorityGeneration() { return authority.generation(); }
        public String workRefusal() {
            authority.generation();
            if (!entity.isValid()) return "body_gone";
            if (!owner.toString().equals(entity.getPersistentDataContainer().get(ownerKey, PersistentDataType.STRING))) return "authority_revoked";
            if (kills.killed(id) || !auditHealthy()) return "killed";
            if (!opening.allows(owner)) return "switched_off";
            if (previews!=null&&!previews.valid(id,previewLease))return "authority_revoked";
            if (!delegation.valid(owner,delegatedAction,HelperBodies.this::playerId)) return "authority_revoked";
            if (!terrainHealthy) return "killed";
            return plugin.getConfig().getBoolean("require-owner-online", true) ? away.runningRefusal() : null;
        }
        public Vec3 ownerPosition() {
            Player p = player();
            if (p == null || !p.getWorld().equals(entity.getWorld())) return null;
            Location l = p.getLocation(); return new Vec3(l.getX(), l.getY(), l.getZ());
        }
        public Vec3 targetPosition(String id) { return MovementTargets.resolve(entity, id, HelperBodies.this::playerId, key -> bodies.containsKey(key) ? bodies.get(key).entity : null); }
        public boolean fastTravel() { return plugin.getConfig().getBoolean("creative-helper", false) && !plugin.getConfig().getBoolean("enforce-claims", true); }
        public void prepareTravel(Vec3 to) { if (fastTravel() && !walker() && canRoam(to)) entity.getWorld().getChunkAt(((int)Math.floor(to.x())) >> 4, ((int)Math.floor(to.z())) >> 4); }
        public boolean canRoam(Vec3 to) {
            if (!entity.getWorld().getWorldBorder().isInside(new Location(entity.getWorld(), to.x(), to.y(), to.z()))) return false;
            boolean inHeight = to.y() >= entity.getWorld().getMinHeight() && to.y() < entity.getWorld().getMaxHeight(); if (!plugin.getConfig().getBoolean("enforce-claims", true)) return inHeight;
            String path = "claims." + owner;
            if (!entity.getWorld().getUID().toString().equals(index.getString(path + ".world"))) return false;
            int x = index.getInt(path + ".x"), z = index.getInt(path + ".z");
            int margin = away.online() ? plugin.getConfig().getInt("roam-margin", 16) : 0;
            int r = claimRadius();
            return to.x() >= x-r-margin && to.x() < x+r+margin && to.z() >= z-r-margin && to.z() < z+r+margin && inHeight;
        }
        public boolean claimedBlock(AreaWork.Cell cell) {
            World w = entity.getWorld();
            return cell.y() >= w.getMinHeight() && cell.y() < w.getMaxHeight()
                && claimed(new Location(w, cell.x(), cell.y(), cell.z()));
        }
        @Override public int maxAreaCells() { return AreaWork.cellLimit(plugin.getConfig().getInt("area-max-cells", AreaWork.DEFAULT_CELLS)); }
        public BlockWork.Port blocks() { return blockWorld; }
        public SurvivalWork.Port survival() { return blockWorld; }
        public RecipeWork.Port recipes() { return new RecipeWorld(entity, inventory, this::protectionActor, this::claimed, serverEvidence, () -> ServerEvidence.binding(id, connection)); }
        public ContainerWork.Port containers() { return new ContainerWorld(entity, inventory, this::protectionActor, this::claimed, serverEvidence, () -> ServerEvidence.binding(id, connection)); }
        boolean claimed(Location l) { return BodyClaims.contains(entity, index, owner, claimRadius(), plugin.getConfig().getBoolean("enforce-claims", true), l); }
        Map<String, Object> wirePos() { return TaskRunner.pos(position()); }
        Map<String, Object> state() { return state(true); }
        Map<String, Object> state(boolean observeOwner) {
            Map<String, Object> state = new LinkedHashMap<>(); state.put("pos", wirePos()); state.put("hp", entity.getHealth());
            state.put("world_id", entity.getWorld().getUID().toString());
            var hand = entity.getEquipment().getItemInMainHand();
            state.put("inventory", inventory.wire());
            Map<String, Object> ownerState = new LinkedHashMap<>(); ownerState.put("player", ownerId()); ownerState.put("online", away.online()); ownerState.put("away_work", away.setting());
            ownerState.put("delegates", delegation.roster(owner,HelperBodies.this::playerId));
            ownerState.put("delegation_epoch", delegation.epoch(owner));
            ownerState.put("stop_epoch", stopEpoch); ownerState.put("presence_epoch", presenceEpoch);
            // Task-only state also skips entity visibility scans: a nearby owner
            // would otherwise be sampled through visible(Entity)'s eye lookup.
            boolean observe = observeOwner && retainChunk();
            Vec3 op = observe ? ownerPosition() : null;
            if (observe && op != null && blockWorld.visible(player())) ownerState.put("pos", TaskRunner.pos(op));
            if (observe && op != null) { var snapshot = ownerSnapshot(); if (snapshot != null) ownerState.put("snapshot",snapshot); }
            state.put("owner", ownerState);
            var claim = plugin.getConfig().getBoolean("enforce-claims", true) ? claimBox() : null; state.put("claim", claim == null ? null : claim.wire());
            // Read-only block scans can acquire temporary Paper chunk tickets.
            // Once work is disallowed, even observations must stop refreshing chunks.
            state.put("near", observe ? blockWorld.near() : List.of());
            state.put("scan", observe ? blockWorld.stateScan() : List.of());
            state.put("entities", observe ? blockWorld.entities() : List.of());
            state.put("task", runner.activeId()); return state;
        }
        boolean retainChunk() {
            return away.keepLoaded(runner.activeId() != null) && !kills.killed(id) && opening.allows(owner) && auditHealthy();
        }
        void trackChunk() {
            if (!retainChunk()) { untrack(); return; }
            Chunk next = entity.getLocation().getChunk();
            if (chunk != null && chunk.equals(next)) return;
            plugin.chunkTickets().acquire(next);
            Chunk old = chunk; chunk = next;
            if (old != null) plugin.chunkTickets().release(old);
            String path = "helpers." + id;
            index.set(path + ".owner", owner.toString());
            index.set(path + ".world", next.getWorld().getUID().toString());
            index.set(path + ".cx", next.getX()); index.set(path + ".cz", next.getZ()); save();
        }
        void untrack() {
            Chunk old = chunk; chunk = null;
            if (old != null) plugin.chunkTickets().release(old);
        }
    }
}
