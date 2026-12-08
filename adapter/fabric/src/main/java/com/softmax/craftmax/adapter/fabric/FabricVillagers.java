package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.function.*;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.*;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.entity.*;
import net.minecraft.world.entity.npc.villager.Villager;

/** Staff-enrolled vanilla NPCs. Tokens expire on a monotonic clock and bind to socket identity. */
final class FabricVillagers {
    static final String TAG="craftmax.villager", ID="craftmax.villager.id=", NAME="craftmax.villager.name=", MOBILE="craftmax.villager.mobile";
    static final Set<String> OPS=Set.of("villager.say","villager.say_local","villager.look","villager.move");
    final FabricRuntime runtime;
    final Map<String,Walker> villagers=new LinkedHashMap<>();
    final FabricVillagerWindows windows;
    final ActionLimits ambient=new ActionLimits(4,1,()->System.nanoTime()/1_000_000);
    final VillageBounds bounds;
    final int radius;
    final String scripted;
    private long token;
    FabricVillagers(FabricRuntime runtime,Properties config){
        this.runtime=runtime;
        bounds=new VillageBounds(Integer.parseInt(config.getProperty("villagers.min-x","-32")),Integer.parseInt(config.getProperty("villagers.min-y","48")),Integer.parseInt(config.getProperty("villagers.min-z","-32")),
            Integer.parseInt(config.getProperty("villagers.max-x","32")),Integer.parseInt(config.getProperty("villagers.max-y","96")),Integer.parseInt(config.getProperty("villagers.max-z","32")));
        radius=Integer.parseInt(config.getProperty("villagers.speech-radius","16"));
        long ms=Long.parseLong(config.getProperty("villagers.window-ms","3000"));
        if(radius<1 || radius>32 || ms<100 || ms>30000)throw new IllegalArgumentException("invalid villager bounds/window");
        scripted=config.getProperty("villagers.scripted-line","Welcome to the village.");
        windows=new FabricVillagerWindows(System::nanoTime,()->"click_"+UUID.randomUUID()+"_"+Long.toUnsignedString(++token),ms*1_000_000);
    }
    static String tag(Entity e,String prefix){return e.entityTags().stream().filter(t->t.startsWith(prefix)).map(t->t.substring(prefix.length())).findFirst().orElse(null);}
    boolean adopt(Entity e){
        if(!(e instanceof Villager v) || !e.entityTags().contains(TAG))return false;
        String id=tag(v,ID),name=tag(v,NAME);
        if(id==null || !id.matches("h_[A-Za-z0-9_-]{1,126}") || !FabricState.validName(name))throw new IllegalStateException("invalid enrolled villager");
        Walker previous=villagers.get(id);if(previous!=null && previous.entity==v)return true;
        if(previous!=null){previous.cancel("body_gone");windows.cancelVillager(id);}
        villagers.put(id,new Walker(id,name,v));return true;
    }
    void unload(Entity e){for(var entry:List.copyOf(villagers.entrySet()))if(entry.getValue().entity==e){entry.getValue().cancel("body_gone");villagers.remove(entry.getKey());windows.cancelVillager(entry.getKey());}}
    boolean live(Walker w){return villagers.get(w.id)==w && !w.entity.isRemoved();}
    boolean allowed(String id){return runtime.healthy && runtime.audit.healthy() && !runtime.state.kills.killed(id) && !runtime.state.opening.mode().equals("none");}
    boolean connected(Object session){return session!=null && runtime.connection==session && runtime.endpoint.connected(session);}
    void disconnected(){villagers.values().forEach(w->w.cancel("disconnected"));}
    void killed(String id){windows.clear();villagers.values().stream().filter(w->id.equals("all") || w.id.equals(id)).forEach(w->w.cancel("killed"));}
    private final Map<UUID,com.fasterxml.jackson.databind.JsonNode> quests=new HashMap<>();
    void quest(ServerPlayer player,String text) throws java.io.IOException {
        runtime.assertThread();
        if(player==null || player.hasDisconnected() || runtime.server.getPlayerList().getPlayer(player.getUUID())!=player)
            throw new IllegalArgumentException("online player required");
        if(text.length()>8192)throw new IllegalArgumentException("quest snapshot exceeds 8192 characters");
        var value=FabricState.JSON.reader().with(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS).readTree(text);
        if(value==null || !value.isObject() || value.size()>32 || !boundedQuest(value,0))
            throw new IllegalArgumentException("quest snapshot must be an object with at most 32 keys and depth 16");
        if(!quests.containsKey(player.getUUID()) && quests.size()>=4096)throw new IllegalArgumentException("quest snapshot capacity reached");
        quests.put(player.getUUID(),value);
    }
    private static boolean boundedQuest(com.fasterxml.jackson.databind.JsonNode node,int depth) {
        if(depth>16)return false;
        for(var child:node)if(!boundedQuest(child,depth+1))return false;
        return true;
    }
    Map<String,Object> questSnapshot(UUID player) {
        var value=quests.get(player);
        return value==null?Map.of():FabricState.JSON.convertValue(value,new com.fasterxml.jackson.core.type.TypeReference<Map<String,Object>>(){});
    }
    void quit(ServerPlayer player){quests.remove(player.getUUID());windows.cancelPlayer(runtime.state.playerId(player.getUUID()));}
    void tick(){windows.expire();for(Walker w:List.copyOf(villagers.values())){if(w.entity.isRemoved()){unload(w.entity);continue;}w.configure();w.runner.tick();Object session=runtime.connection;w.navigation.fall(()->connected(session) && w.workRefusal()==null);}}
    void clear(){quests.clear();windows.clear();for(Walker w:List.copyOf(villagers.values())){w.cancel("body_gone");w.entity.discard();}villagers.clear();}
    String spawn(ServerLevel level,String name,double x,double y,double z,boolean mobile){
        runtime.assertThread();
        if(!FabricState.validName(name) || villagers.size()>=256 || !Double.isFinite(x)||!Double.isFinite(y)||!Double.isFinite(z)
            || !bounds.contains(new Vec3(x,y,z),.3) || !level.hasChunkAt(BlockPos.containing(x,y,z)))throw new IllegalArgumentException("villager name/location outside configured bounds");
        Villager v=EntityTypes.VILLAGER.create(level,EntitySpawnReason.COMMAND);if(v==null)throw new IllegalStateException("villager spawn unavailable");
        String id="h_"+UUID.randomUUID();v.addTag(TAG);v.addTag(ID+id);v.addTag(NAME+name);if(mobile)v.addTag(MOBILE);
        v.snapTo(x,y,z);Walker w=new Walker(id,name,v);if(!level.addFreshEntity(v))throw new IllegalStateException("villager spawn refused");villagers.put(id,w);return id;
    }
    InteractionResult click(ServerPlayer player,InteractionHand hand,Entity entity){
        runtime.assertThread();
        if(!entity.entityTags().contains(TAG))return InteractionResult.PASS;
        Walker w=villagers.get(tag(entity,ID));
        if(hand!=InteractionHand.MAIN_HAND || w==null || w.entity!=entity || !live(w) || !allowed(w.id) || !near(w,player) || entity.distanceToSqr(player)>36)return InteractionResult.FAIL;
        w.cancel("stopped");Object session=runtime.connection;String pid=runtime.state.playerId(player.getUUID());
        Runnable fallback=()->showFallback(w,player);
        if(windows.size()>=4096){fallback.run();return InteractionResult.FAIL;}
        String click=windows.open(w.id,pid,session,fallback);
        var data=Map.<String,Object>of("villager",w.id,"player",pid,"data_class",runtime.dataClass(player.getUUID()),"quest_state",questSnapshot(player.getUUID()),"click",click);
        if(connected(session) && live(w) && allowed(w.id) && near(w,player))runtime.endpoint.event("villager.clicked",w.id,data);
        return InteractionResult.FAIL; // Including off-hand: never open vanilla trades or apply items.
    }
    private void showFallback(Walker w,ServerPlayer player){
        if(!live(w) || !allowed(w.id) || !near(w,player))return;
        long generation=w.generation;
        var d=runtime.moderator.moderate(scripted,runtime.dataClass(player.getUUID()));
        if(!d.dropped() && w.generation==generation && live(w) && allowed(w.id) && near(w,player))show(w,player,d.text());
    }
    private void show(Walker w,ServerPlayer p,String text){p.sendSystemMessage(Component.literal("[AI] "+w.name+": "+text));}
    void act(Action a,Consumer<Result> done){
        Walker w=villagers.get(a.body());Object session=runtime.connection;
        if(w==null || !live(w)){done.accept(Result.rejected("unknown_body","villager unavailable"));return;}
        if(!connected(session)){done.accept(new Result("cancelled","disconnected","transport unavailable",Map.of()));return;}
        if(!allowed(w.id)){done.accept(Result.rejected("killed","villager switched off"));return;}
        switch(a.op()){
            case "villager.move" -> {
                if(!w.entity.entityTags().contains(MOBILE)){done.accept(Result.rejected("unsupported","stationary villager"));return;}
                w.runner.submit(new Action(a.id(),"mc.goto",a.body(),a.deadlineS(),a.args()),done);
            }
            case "villager.look" -> {
                Entity target=null;String id=(String)a.args().get("target");
                Walker other=villagers.get(id);FabricBody helper=runtime.bodies.get(id);
                if(other!=null)target=other.entity;else if(helper!=null)target=helper.entity;
                else if(runtime.server.getPlayerList()!=null)for(ServerPlayer p:runtime.server.getPlayerList().getPlayers())if(runtime.state.playerId(p.getUUID()).equals(id)){target=p;break;}
                if(target==null || target==w.entity || target.isRemoved() || target.level()!=w.entity.level() || w.entity.distanceToSqr(target)>radius*radius){done.accept(Result.rejected("out_of_reach","target unavailable"));return;}
                w.entity.lookAt(net.minecraft.commands.arguments.EntityAnchorArgument.Anchor.EYES,target.getEyePosition());
                done.accept(new Result("done","looked","",Map.of()));
            }
            case "villager.say_local" -> {
                Result limited=ambient.admit(a);if(limited!=null){done.accept(limited);return;}
                long generation=w.generation;
                var d=runtime.moderator.moderate((String)a.args().get("text"),"minor");
                if(d.dropped()){done.accept(Result.rejected("moderation_dropped","line refused"));return;}
                var listeners=((ServerLevel)w.entity.level()).players().stream().filter(p->!p.hasDisconnected() && w.entity.distanceToSqr(p)<=radius*radius && runtime.state.opening.allows(p.getUUID())).toList();
                if(w.generation!=generation||!connected(session)||!live(w)||!allowed(w.id)){done.accept(Result.rejected("killed","custody lost during moderation"));return;}
                if(listeners.isEmpty()){done.accept(Result.rejected("no_owner_online","no nearby listeners"));return;}
                listeners.forEach(p->show(w,p,d.text()));done.accept(shown(d));
            }
            case "villager.say" -> say(w,a,session,done);
            default -> done.accept(Result.rejected("unsupported","villager operation unavailable"));
        }
    }
    private void say(Walker w,Action a,Object session,Consumer<Result> done){
        String id=(String)a.args().get("villager"),pid=(String)a.args().get("player"),click=(String)a.args().get("click");
        if(!w.id.equals(id)){done.accept(Result.rejected("unknown_body","villager/body mismatch"));return;}
        if(!windows.eligible(click,id,pid,session)){done.accept(Result.rejected("too_late","click expired or wrong session"));return;}
        ServerPlayer player=runtime.server.getPlayerList().getPlayers().stream().filter(p->runtime.state.playerId(p.getUUID()).equals(pid)).findFirst().orElse(null);
        if(!near(w,player)){done.accept(Result.rejected("no_owner_online","clicker unavailable"));return;}
        var d=runtime.moderator.moderate((String)a.args().get("text"),runtime.dataClass(player.getUUID()));
        if(d.dropped()){done.accept(Result.rejected("moderation_dropped","line refused"));return;}
        if(!connected(session)||!live(w)||!allowed(w.id)||!near(w,player)||!windows.consume(click,id,pid,session)
            ||!connected(session)||!live(w)||!allowed(w.id)||!near(w,player)){done.accept(Result.rejected("too_late","click custody lost during moderation"));return;}
        show(w,player,d.text());done.accept(shown(d));
    }
    private boolean near(Walker w,ServerPlayer p){return p!=null && !p.hasDisconnected() && runtime.server.getPlayerList().getPlayer(p.getUUID())==p && p.level()==w.entity.level() && w.entity.distanceToSqr(p)<=radius*radius && runtime.state.opening.allows(p.getUUID());}
    private Result shown(Moderator.Decision d){return new Result("done","shown","",Map.of("shown",d.text(),"moderation",d.status()));}
    final class Walker implements BodyPort {
        final String id,name;final Villager entity;final FabricGroundNavigation navigation;final TaskRunner runner;
        long generation;
        void cancel(String reason){generation++;runner.cancel(reason);}
        Walker(String id,String name,Villager entity){this.id=id;this.name=name;this.entity=entity;navigation=new FabricGroundNavigation(entity,this::canRoam);runner=new TaskRunner(this,()->System.nanoTime()/1_000_000,(task,pos)->{});configure();}
        void configure(){entity.setNoAi(true);entity.setNoGravity(true);entity.setSilent(true);entity.setCanPickUpLoot(false);entity.setPersistenceRequired();entity.setPermanentlyInvulnerable(true);entity.getNavigation().stop();entity.setDeltaMovement(net.minecraft.world.phys.Vec3.ZERO);entity.setCustomName(Component.literal("[AI] "+name));entity.setCustomNameVisible(true);}
        public Vec3 position(){return new Vec3(entity.getX(),entity.getY(),entity.getZ());}
        public void move(Vec3 p){throw new UnsupportedOperationException("ground only");}
        public boolean walks(){return true;}
        public void navigate(Vec3 p,double radius,long now,BooleanSupplier active){navigation.tick(p,radius,now,active);}
        public void stopNavigation(){navigation.stop();}
        public boolean blocked(Vec3 p){return !navigation.clear(p);}
        public String ownerId(){return "";}
        public Vec3 ownerPosition(){return null;}
        public boolean canRoam(Vec3 p){BlockPos at=BlockPos.containing(p.x(),p.y(),p.z());var level=(ServerLevel)entity.level();return bounds.contains(p,entity.getBbWidth()/2) && level.hasChunkAt(at) && level.isInWorldBounds(at) && level.getWorldBorder().isWithinBounds(at);}
        public String workRefusal(){return !live(this)?"body_gone":!connected(runtime.connection)?"disconnected":!allowed(id)?"killed":null;}
    }
}
