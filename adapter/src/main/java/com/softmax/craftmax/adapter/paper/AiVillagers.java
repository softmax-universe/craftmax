package com.softmax.craftmax.adapter.paper;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.adapter.wire.Endpoint;
import java.util.*;
import java.util.function.*;
import net.kyori.adventure.text.Component;
import org.bukkit.*;
import org.bukkit.command.*;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.*;
import org.bukkit.event.*;
import org.bukkit.event.player.*;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.persistence.PersistentDataType;

/** Disposable staff-defined NPC fixture, not a quest system or a helper mind. */
final class AiVillagers implements Listener, CommandExecutor {
    private final AdapterPlugin plugin;
    private final DemoModerator moderator;
    private final Function<UUID,String> playerId, dataClass;
    private final Predicate<String> allowed;
    private final NamespacedKey idKey, nameKey, mobileKey, helperKey;
    private final VillageBounds bounds;
    private final Map<String,Walker> walkers = new HashMap<>();
    private final ActionLimits ambientLimits = new ActionLimits(4, 1, ()->System.nanoTime()/1_000_000L);
    private final int speechRadius;
    private final VillagerWindows windows;
    private final String scripted;
    private final List<String> names;
    private final Map<String,Map<String,Object>> quests = new HashMap<>();
    private final Map<UUID,Long> chatTimes = new HashMap<>();
    private boolean addressedChat;
    private final ObjectMapper json = new ObjectMapper();
    private Endpoint endpoint;
    private Object session;
    private String observationSession;

    AiVillagers(AdapterPlugin plugin, DemoModerator moderator, Function<UUID,String> playerId,
                Function<UUID,String> dataClass, Predicate<String> allowed) {
        this.plugin=plugin; this.moderator=moderator; this.playerId=playerId; this.dataClass=dataClass; this.allowed=allowed;
        idKey=new NamespacedKey(plugin,"villager_id"); nameKey=new NamespacedKey(plugin,"villager_name");
        mobileKey=new NamespacedKey(plugin,"villager_mobile"); helperKey=new NamespacedKey(plugin,"helper_id");
        java.io.File file=new java.io.File(plugin.getDataFolder(),"villagers.yml");
        if (!file.exists()) plugin.saveResource("villagers.yml",false);
        var cfg=YamlConfiguration.loadConfiguration(file);
        bounds=new VillageBounds(cfg.getInt("bounds.min-x",-32),cfg.getInt("bounds.min-y",76),cfg.getInt("bounds.min-z",-32),
            cfg.getInt("bounds.max-x",32),cfg.getInt("bounds.max-y",86),cfg.getInt("bounds.max-z",32));
        speechRadius=cfg.getInt("speech-radius",16);
        if(speechRadius<1 || speechRadius>32) throw new IllegalArgumentException("speech-radius must be 1..32");
        int millis=cfg.getInt("window-ms",3000);
        if (millis<100 || millis>30000) throw new IllegalArgumentException("villager window-ms must be 100..30000");
        scripted=cfg.getString("scripted-line", "Welcome to the village.");
        names=List.copyOf(cfg.getStringList("names"));
        if (names.isEmpty() || names.stream().anyMatch(n -> !n.matches("[A-Za-z]{1,24}"))
            || moderator.moderate(scripted,"minor").dropped()) throw new IllegalArgumentException("invalid villager fixture config");
        windows=new VillagerWindows(System::nanoTime,()->UUID.randomUUID().toString(),millis*1_000_000L);
    }
    void start(Endpoint endpoint) { this.endpoint=endpoint; plugin.getServer().getPluginManager().registerEvents(this,plugin); }
    void opened(Object session) {
        closed(); this.session=session;
        observationSession=((Session)session).nonce();
    }
    void closed() { session=null; observationSession=null; cancelWalks("disconnected"); }
    void shutdown() { closed(); windows.clear(); quests.clear(); walkers.clear(); chatTimes.clear(); addressedChat=false; }
    void killed() { windows.clear(); cancelWalks("killed"); }
    private void cancelWalks(String code) { for(Walker w:List.copyOf(walkers.values())) w.runner.cancel(code); }
    @EventHandler public void quit(PlayerQuitEvent e) {
        String player=playerId.apply(e.getPlayer().getUniqueId());
        quests.remove(player); windows.cancelPlayer(player); chatTimes.remove(e.getPlayer().getUniqueId());
    }
    void tick() {
        windows.expire();
        for(var entry:List.copyOf(walkers.entrySet())) {
            Walker w=entry.getValue(); w.runner.tick();
            if(!w.entity.isValid()) { w.runner.cancel("body_gone"); walkers.remove(entry.getKey()); }
        }
    }
    private final class Walker implements BodyPort {
        final Villager entity;
        final GroundNavigation navigation;
        final TaskRunner runner;
        Walker(Villager entity) {
            this.entity=entity; navigation=new GroundNavigation(entity,this::canRoam);
            runner=new TaskRunner(this,()->System.nanoTime()/1_000_000L,(task,pos)->{});
        }
        public Vec3 position() { return new Vec3(entity.getX(),entity.getY(),entity.getZ()); }
        public void move(Vec3 to) { throw new UnsupportedOperationException("ground navigation only"); }
        public boolean walks() { return true; }
        public void navigate(Vec3 to,double radius,long now,BooleanSupplier active) { navigation.tick(to,radius,now,active); }
        public void stopNavigation() { navigation.stop(); }
        public boolean blocked(Vec3 at) { return true; }
        public String ownerId() { return ""; }
        public Vec3 ownerPosition() { return null; }
        public boolean canRoam(Vec3 to) { return bounds.contains(to,entity.getWidth()/2); }
        public String workRefusal() {
            if(!entity.isValid()) return "body_gone";
            if(session==null) return "disconnected";
            return allowed.test(id(entity))?null:"killed";
        }
    }
    void act(Action a, Consumer<Result> done) {
        if(a.op().equals("villager.say")) { say(a,done); return; }
        Villager v=find(a.body());
        if(v==null) { done.accept(Result.rejected("unknown_body","no such villager")); return; }
        if(!allowed.test(a.body())) { done.accept(Result.rejected("killed","safety lock is latched")); return; }
        switch(a.op()) {
            case "villager.move" -> {
                if(!v.getPersistentDataContainer().has(mobileKey,PersistentDataType.BYTE)) {
                    done.accept(Result.rejected("unsupported","stationary legacy villager")); return;
                }
                // Translate only after validation; retain the original action for audit/replay.
                var w=walkers.computeIfAbsent(a.body(),key->new Walker(v));
                w.runner.submit(new Action(a.id(),"mc.goto",a.body(),a.deadlineS(),a.args()),done);
            }
            case "villager.look" -> {
                String target=(String)a.args().get("target"); Entity other=null;
                for(Entity e:v.getWorld().getEntities()) {
                    if(target.equals(id(e)) || target.equals(e.getPersistentDataContainer().get(helperKey,PersistentDataType.STRING))
                        || e instanceof Player p && target.equals(playerId.apply(p.getUniqueId()))) { other=e; break; }
                }
                if(other==null || other==v || !other.isValid() || v.getLocation().distanceSquared(other.getLocation())>speechRadius*speechRadius) {
                    done.accept(Result.rejected("out_of_reach","target unavailable or not nearby")); return;
                }
                var direction=other.getLocation().add(0,other.getHeight()*.85,0).toVector().subtract(v.getEyeLocation().toVector());
                var facing=v.getLocation().setDirection(direction);
                v.setRotation(facing.getYaw(),facing.getPitch());
                done.accept(new Result("done","looked","",Map.of()));
            }
            case "villager.say_local" -> {
                Result limited=ambientLimits.admit(a);
                if(limited!=null) { done.accept(limited); return; }
                // Broadcast is never adult-only. One conservative minor decision applies to every listener.
                var decision=moderator.moderate((String)a.args().get("text"),"minor");
                if(decision.dropped()) { done.accept(Result.rejected("moderation_dropped","line refused")); return; }
                var listeners=v.getWorld().getPlayers().stream().filter(p->p.getLocation().distanceSquared(v.getLocation())<=speechRadius*speechRadius).toList();
                if(listeners.isEmpty()) { done.accept(Result.rejected("no_owner_online","no nearby listeners")); return; }
                for(Player p:listeners) p.sendMessage(Component.text("[AI] "+v.getPersistentDataContainer().get(nameKey,PersistentDataType.STRING)+": "+decision.text()));
                done.accept(new Result("done","shown","",Map.of("shown",decision.text(),"moderation",decision.status())));
            }
            default -> done.accept(Result.rejected("unsupported","unknown villager operation"));
        }
    }
    private String id(Entity e) { return e instanceof Villager ? e.getPersistentDataContainer().get(idKey,PersistentDataType.STRING) : null; }
    private Villager find(String id) {
        for (World w:Bukkit.getWorlds()) for (Villager v:w.getEntitiesByClass(Villager.class)) if (id.equals(id(v))) return v;
        return null;
    }
    private void show(Villager v, Player p, String text) {
        if (!v.isValid() || !p.isOnline() || !p.getWorld().equals(v.getWorld()) || !allowed.test(id(v))) return;
        var decision=moderator.moderate(text,dataClass.apply(p.getUniqueId()));
        if (!decision.dropped()) p.sendMessage(Component.text("[AI] "+v.getPersistentDataContainer().get(nameKey,PersistentDataType.STRING)+": "+decision.text()));
    }
    @EventHandler(priority=EventPriority.HIGHEST, ignoreCancelled=true)
    public void click(PlayerInteractEntityEvent e) {
        String id=id(e.getRightClicked()); if (id==null) return;
        e.setCancelled(true); // No trades, naming, lead or item interactions, including off-hand.
        if (e.getHand()!=EquipmentSlot.HAND || !allowed.test(id)) return;
        Villager v=(Villager)e.getRightClicked(); Player p=e.getPlayer();
        if (p.getLocation().distanceSquared(v.getLocation())>36) return;
        interact(v,p,null);
    }
    // The legacy chat callback may be async. All Bukkit reads, proximity checks,
    // cooldowns and window mutation happen in one bounded main-thread callback.
    @EventHandler(priority=EventPriority.MONITOR, ignoreCancelled=true)
    public void chat(AsyncPlayerChatEvent e) {
        String text=e.getMessage();
        if(text.isBlank() || text.codePointCount(0,text.length())>256) return;
        UUID uuid=e.getPlayer().getUniqueId();
        plugin.getServer().getScheduler().runTask(plugin,()->{
            if(!addressedChat || session==null) return;
            Player p=Bukkit.getPlayer(uuid); if(p==null || !p.isOnline()) return;
            long now=System.nanoTime();
            if(now-chatTimes.getOrDefault(uuid,now-2_000_000_000L)<1_500_000_000L) return;
            for(Villager v:p.getWorld().getEntitiesByClass(Villager.class)) {
                String name=v.getPersistentDataContainer().get(nameKey,PersistentDataType.STRING);
                if(name==null || !allowed.test(id(v)) || p.getLocation().distanceSquared(v.getLocation())>36) continue;
                if(!addressedTo(text,name)) continue;
                chatTimes.put(uuid,now); interact(v,p,text); break;
            }
        });
    }
    static boolean addressedTo(String text,String name) {
        return text.length()>name.length() && text.regionMatches(true,0,name,0,name.length())
            && (text.charAt(name.length())==',' || text.charAt(name.length())==':' || text.charAt(name.length())==' ');
    }
    private void interact(Villager v,Player p,String text) {
        String id=id(v);
        Walker walker=walkers.get(id); if(walker!=null) walker.runner.cancel("stopped");
        Runnable fallback=()->show(v,p,scripted);
        // Bounded live state; on overload use the already moderated script, never queue runtime work.
        if (windows.size()>=4096) { fallback.run(); return; }
        String player=playerId.apply(p.getUniqueId());
        String click=windows.open(id,player,session,fallback);
        if (session!=null) {
            Map<String,Object> data=new HashMap<>(Map.of("villager",id,"player",player,
                "data_class",dataClass.apply(p.getUniqueId()),"quest_state",quests.getOrDefault(player,Map.of()),"click",click));
            if(text!=null) data.put("text",text);
            endpoint.event("villager.clicked",id,data);
        }
    }
    void say(Action a, Consumer<Result> done) {
        String id=(String)a.args().get("villager"), player=(String)a.args().get("player"), click=(String)a.args().get("click");
        if (!a.body().equals(id)) { done.accept(Result.rejected("unknown_body","villager/body mismatch")); return; }
        Villager v=find(id);
        if (v==null) { done.accept(Result.rejected("unknown_body","no such villager")); return; }
        if (!allowed.test(id)) { done.accept(Result.rejected("killed","safety lock is latched")); return; }
        if (!windows.eligible(click,id,player,session)) { done.accept(Result.rejected("too_late","no eligible click")); return; }
        Player p=Bukkit.getOnlinePlayers().stream().filter(x->playerId.apply(x.getUniqueId()).equals(player)).findFirst().orElse(null);
        if (p==null || !p.getWorld().equals(v.getWorld())) { done.accept(Result.rejected("no_owner_online","clicker unavailable")); return; }
        var decision=moderator.moderate((String)a.args().get("text"),dataClass.apply(p.getUniqueId()));
        if (decision.dropped()) { done.accept(Result.rejected("moderation_dropped","line refused")); return; }
        if (!windows.consume(click,id,player,session)) { done.accept(Result.rejected("too_late","click expired during moderation")); return; }
        p.sendMessage(Component.text("[AI] "+v.getPersistentDataContainer().get(nameKey,PersistentDataType.STRING)+": "+decision.text()));
        done.accept(new Result("done","shown","",Map.of("shown",decision.text(),"moderation",decision.status())));
    }
    @Override public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (!sender.hasPermission("craftmax.staff")) { sender.sendMessage("villager: operator only"); return true; }
        try {
            switch (args.length==0?"":args[0]) {
                // Trusted staff read for the owned local demo, NOT a new action
                // or public player API. Request-start time bounds freshness in
                // the host; no guessed spawn/intent position is returned here.
                case "observe" -> {
                    if(args.length!=2 || !args[1].matches("h_[A-Za-z0-9_-]{1,126}")) return false;
                    Villager v=find(args[1]);
                    if(session==null || v==null || !v.isValid() || !allowed.test(args[1])) {
                        sender.sendMessage("villager-observation: unavailable"); return true;
                    }
                    var players=v.getWorld().getPlayers().stream()
                        .filter(p->p.isOnline() && p.getLocation().distanceSquared(v.getLocation())<=144)
                        .limit(257).toList();
                    if(players.size()>256) { sender.sendMessage("villager-observation: unavailable"); return true; }
                    var present=players.stream().map(this::observedPlayer).toList();
                    sender.sendMessage("villager-observation: "+json.writeValueAsString(Map.of(
                        "session",observationSession,"body",args[1],"generation",v.getUniqueId().toString(),
                        "location",observedLocation(v),"players",present)));
                }
                case "chat" -> {
                    if(args.length!=2 || !List.of("on","off").contains(args[1])) return false;
                    addressedChat=args[1].equals("on"); chatTimes.clear();
                    sender.sendMessage("villager: addressed chat "+args[1]);
                }
                case "spawn" -> {
                    if ((args.length!=5 && args.length!=6) || !names.contains(args[1])) return false;
                    Villager.Profession profession=args.length==6?Villager.Profession.valueOf(args[5].toUpperCase(Locale.ROOT)):Villager.Profession.NONE;
                    World w=sender instanceof Player p?p.getWorld():Bukkit.getWorlds().getFirst();
                    double x=Double.parseDouble(args[2]),y=Double.parseDouble(args[3]),z=Double.parseDouble(args[4]);
                    if (!Double.isFinite(x)||!Double.isFinite(y)||!Double.isFinite(z)||Math.abs(x)>10000||Math.abs(z)>10000||y<w.getMinHeight()||y>=w.getMaxHeight()) return false;
                    if(args.length==6 && !bounds.contains(new Vec3(x,y,z),.3)) return false;
                    if(Bukkit.getWorlds().stream().mapToInt(world->(int)world.getEntitiesByClass(Villager.class).stream().filter(v->id(v)!=null).count()).sum()>=256) return false;
                    String id="h_"+UUID.randomUUID();
                    w.spawn(new Location(w,x,y,z),Villager.class,v->{
                        v.setAI(false); v.setSilent(true); v.setInvulnerable(true); v.setCollidable(false);
                        v.setGravity(false); v.setPersistent(true); v.setRemoveWhenFarAway(false);
                        v.setRecipes(List.of()); v.customName(Component.text("[AI] "+args[1])); v.setCustomNameVisible(true);
                        v.setProfession(profession);
                        if(args.length==6) v.getPersistentDataContainer().set(mobileKey,PersistentDataType.BYTE,(byte)1);
                        v.getPersistentDataContainer().set(idKey,PersistentDataType.STRING,id);
                        v.getPersistentDataContainer().set(nameKey,PersistentDataType.STRING,args[1]);
                    });
                    sender.sendMessage("villager: spawned "+id);
                }
                case "quest" -> {
                    if (args.length<3) return false;
                    Player p=Bukkit.getPlayerExact(args[1]); if(p==null) return false;
                    String text=String.join(" ",Arrays.copyOfRange(args,2,args.length));
                    if(text.length()>8192) return false;
                    Map<String,Object> value=json.readValue(text,new TypeReference<Map<String,Object>>(){});
                    if(value==null || value.size()>32) return false;
                    quests.put(playerId.apply(p.getUniqueId()),value); sender.sendMessage("villager: quest state set");
                }
                case "clear" -> {
                    cancelWalks("body_gone"); walkers.clear();
                    for(World w:Bukkit.getWorlds()) for(Villager v:w.getEntitiesByClass(Villager.class)) if(id(v)!=null) v.remove();
                    windows.clear(); quests.clear(); chatTimes.clear(); addressedChat=false; sender.sendMessage("villager: cleared");
                }
                default -> { return false; }
            }
        } catch (Exception e) { sender.sendMessage("villager: invalid fixture arguments"); }
        return true;
    }
    private Map<String,Object> observedPlayer(Player p) {
        // Staff-only fresh gaze: block occlusion and same-world range are physical,
        // never a browser claim. Body IDs must still match the enrolled host roster.
        var ray=p.getWorld().rayTrace(p.getEyeLocation(),p.getEyeLocation().getDirection(),12,
            FluidCollisionMode.NEVER,true,0.2,e->e!=p && (id(e)!=null || e.getPersistentDataContainer().has(helperKey,PersistentDataType.STRING)));
        Entity hit=ray==null?null:ray.getHitEntity();
        String looking=hit==null?null:hit.getPersistentDataContainer().get(helperKey,PersistentDataType.STRING);
        if(looking==null && hit!=null) looking=id(hit);
        var helpers=p.getNearbyEntities(12,12,12).stream()
            .filter(e->e.isValid() && e.getPersistentDataContainer().has(helperKey,PersistentDataType.STRING))
            .limit(4).map(e->Map.of("body",e.getPersistentDataContainer().get(helperKey,PersistentDataType.STRING),
                "location",observedLocation(e))).toList();
        var blockRay=p.rayTraceBlocks(12,FluidCollisionMode.NEVER);
        var block=blockRay==null?null:blockRay.getHitBlock();
        Map<String,Object> target=block==null?Map.of():Map.of("x",block.getX(),"y",block.getY(),"z",block.getZ());
        return Map.of("id",playerId.apply(p.getUniqueId()),"name",p.getName(),"data_class",dataClass.apply(p.getUniqueId()),
            "online",true,"location",observedLocation(p),"looking_at",looking==null?"":looking,"helpers",helpers,"looking_block",target);
    }
    private Map<String,Object> observedLocation(Entity entity) {
        return Map.of("world",entity.getWorld().getUID().toString(),
            "pos",Map.of("x",entity.getX(),"y",entity.getY(),"z",entity.getZ()));
    }
}
