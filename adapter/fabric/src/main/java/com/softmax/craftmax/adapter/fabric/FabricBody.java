package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.Identifier;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.Container;
import net.minecraft.world.entity.EquipmentSlot;

import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.ClipContext;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.ChestBlock;
import net.minecraft.world.level.block.entity.*;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.ChestType;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.HitResult;

/** Native helper world ports; all callers are fenced by the server-thread runtime. */
final class FabricBody implements BodyPort, BlockWork.Port, ContainerWork.Port {
    static final Set<String> SIMPLE = Set.of("dirt", "stone", "cobblestone", "grass_block", "oak_log", "oak_planks", "glass",
        "diamond_block", "gold_block", "iron_block", "emerald_block", "deepslate", "netherrack");
    final FabricRuntime runtime;
    final FabricState.Helper helper;
    final net.minecraft.world.entity.Mob entity;
    final FabricCargo cargo;
    final FabricNaturalResources resources = new FabricNaturalResources(this);
    final FabricGroundNavigation navigation;
    final FabricSurvival survivalPort;
    final FabricReflexes reflexes;
    FabricGolemRig rig;
    final FabricHud hud;
    final TaskRunner runner;
    final FabricPresence presence;
    final AwayWork away;
    String presenceEpoch=UUID.randomUUID().toString(),stopEpoch=UUID.randomUUID().toString();
    // Admission can invoke third-party claim/protection callbacks before TaskRunner
    // installs its task. Idle Stop must invalidate that pending submission too.
    private long generation;
    private boolean admitting;
    private String admissionCancellation;
    private BooleanSupplier tickCustody;
    private ServerPlayer protectionActor;
    final StateCadence cadence = new StateCadence(System::nanoTime);
    final FabricState.Perception perception = new FabricState.Perception();
    boolean statePending;
    RegionSelection.Point corner;
    RegionSelection.Box region;
    void clearSelection() {corner=null;region=null;}
    FabricBody(FabricRuntime runtime, FabricState.Helper helper, net.minecraft.world.entity.Mob entity) {
        this.runtime = runtime; this.helper = helper; this.entity = entity;
        cargo=new FabricCargo(entity,helper.kind().equals("golem"));
        survivalPort=new FabricSurvival(this);
        navigation=new FabricGroundNavigation(entity,this::canRoam,survivalPort::autoOpen);
        protectionActor=owner();
        away=new AwayWork(runtime.state.away.getOrDefault(helper.owner(),runtime.awayWorkDefault),protectionActor!=null,
            runtime.awayMillis,runtime.awayActions,()->System.nanoTime()/1_000_000);
        runner = new TaskRunner(this, () -> System.nanoTime() / 1_000_000, (task, pos) -> runtime.emit("mc.stuck", this, Map.of("task", task, "pos", pos, "reason", "no_progress")));
        reflexes = new FabricReflexes(this);
        presence = new FabricPresence(this);
        hud=new FabricHud(this);
        configure();
    }
    void cancel(String reason) {
        cancel(reason,false);
    }
    void ownerStop() {
        clearSelection();
        cancel("stopped",true);
        runtime.state(this);
    }
    private void cancel(String reason,boolean ownerStop) {
        presence.clear();
        hud.clear();
        generation++;
        // Transport/runtime cancellation fences tasks, not explicit owner intent.
        if(ownerStop)stopEpoch=UUID.randomUUID().toString();
        if(admitting) admissionCancellation=reason;
        // Publish the owner fence before cancellation can deliver a task receipt.
        if(ownerStop) runtime.emit("body.stopped",this,Map.of("reason","owner_stop","stop_epoch",stopEpoch));
        runtime.subzones.release(this);
        runner.cancel(reason);
    }
    long generation() { return generation; }
    // For effects outside TaskRunner, retain both the originating socket and the
    // monotonic cancellation generation; a kill/release ABA never renews custody.
    boolean custody(long originGeneration,Object originSession) {
        return runtime.bodies.get(helper.id())==this && generation==originGeneration
            && runtime.connection==originSession && workRefusal()==null;
    }
    boolean admitting() { return admitting; }
    void tickTasks() {
        if(admitting || tickCustody!=null)return;
        long originGeneration=generation;Object originSession=runtime.connection;
        tickCustody=()->custody(originGeneration,originSession);
        boolean hadTask=runner.activeId()!=null;
        try {runner.tick();} finally {tickCustody=null;if(hadTask || runner.activeId()!=null)presence.anchor();}
    }
    void submit(Action action,java.util.function.Consumer<Result> done) {
        if(action.op().equals("mc.place") && (action.args().containsKey("state") || action.args().containsKey("orient"))) {
            try { FabricPlacementState.resolve(requested(action).defaultBlockState(), action); }
            catch (IllegalArgumentException e) { done.accept(Result.rejected("bad_args", "invalid placement state")); return; }
        }
        if(action.op().equals("mc.stop")) {
            presence.clear();
            hud.clear();
            generation++;
            if(admitting) admissionCancellation="stopped";
            runtime.subzones.release(this);
            runner.submit(action,done);
            return;
        }
        if(admitting) { done.accept(Result.rejected("busy","submission already in admission")); return; }
        if(runner.activeId()==null)resources.reset();
        long admittedGeneration=generation;
        admitting=true; admissionCancellation=null;
        try {
            runner.submit(action,result->{
                if(Set.of("mc.fill_area","mc.clear_area","mc.blueprint").contains(action.op())
                    && !result.status().equals("rejected")) runtime.subzones.release(this);
                if(admitting && generation!=admittedGeneration)
                    done.accept(new Result("cancelled",admissionCancellation,"admission invalidated",Map.of()));
                else done.accept(result);
            });
            // No ticks or nested submissions may run while admitting. Invalidate
            // a task installed after a synchronous idle Stop before it can execute.
            if(generation!=admittedGeneration) runner.cancel(admissionCancellation);
        } finally { admitting=false; admissionCancellation=null; }
    }
    void configure() {
        entity.addTag("craftmax.helper"); entity.setNoAi(true); entity.setNoGravity(true);
        entity.setCanPickUpLoot(false); entity.setPersistenceRequired(); entity.setPermanentlyInvulnerable(true); entity.setSilent(true);
        entity.setCustomName(net.minecraft.network.chat.Component.literal("[AI] " + helper.name())); entity.setCustomNameVisible(true);
        entity.getNavigation().stop(); entity.setDeltaMovement(net.minecraft.world.phys.Vec3.ZERO);
        if(walks()) {
            var scale=entity.getAttribute(net.minecraft.world.entity.ai.attributes.Attributes.SCALE);
            if(scale!=null)scale.setBaseValue(.5);
        }
    }
    @Override public boolean walks(){return helper.kind().equals("golem");}
    @Override public int maxAreaCells() { return runtime.areaMaxCells; }
    @Override public boolean creativeClear() { return runtime.creativeHelper; }
    @Override public boolean creativeAreaPlace() { return runtime.creativeHelper; }
    @Override public boolean autoApproachBlock() { return runtime.creativeHelper; }
    @Override public String reflex() { return reflexes.observe(); }
    @Override public void reflexStep(String reason,long now,BooleanSupplier active) { reflexes.reflex(reason,now,active); }
    @Override public void recoverNavigation(String rung,Vec3 target,long now,BooleanSupplier active) { reflexes.start(rung,target,now,active); }
    @Override public void navigate(Vec3 target,double radius,long now,BooleanSupplier active){
        if(!reflexes.tick(now,active))navigation.tick(target,radius,now,active);
    }
    void tickBody(){
        presence.tick();
        if(walks()){
            long originGeneration=generation;Object originSession=runtime.connection;
            long movement=runner.movementOwner();
            if(!runner.suspended())navigation.fall(()->custody(originGeneration,originSession) && runner.ownsMovement(movement) && !runner.suspended());
            if(rig==null)rig=new FabricGolemRig(this);rig.tick();
        }
    }
    void removeRig(){presence.clear();hud.clear();if(rig!=null){runtime.retiredRigs.add(rig);rig=null;}}
    ServerLevel level() { return (ServerLevel)entity.level(); }
    String dimension() { return level().dimension().identifier().toString(); }
    ServerPlayer owner() {
        var players=runtime.server.getPlayerList();
        ServerPlayer p = players==null?null:players.getPlayer(helper.owner());
        return p != null && p.level() == level() ? p : null;
    }
    @Override public Vec3 position() { return new Vec3(entity.getX(), entity.getY(), entity.getZ()); }
    @Override public String ownerId() { return runtime.state.playerId(helper.owner()); }
    @Override public Map<String,Object> ownerSnapshot() {
        var p=owner(); if(p==null || !p.level().equals(entity.level()))return null;
        var snapshot=new LinkedHashMap<>(FabricOwnerSnapshot.capture(p,e -> e instanceof ServerPlayer target ? runtime.state.playerId(target.getUUID())
            : runtime.bodies.values().stream().filter(b->b.entity==e).map(b->b.helper.id()).findFirst().orElse("e_"+e.getUUID())));
        snapshot.put("presence_epoch",presenceEpoch);snapshot.put("stop_epoch",stopEpoch);return snapshot;
    }
    @Override public Vec3 ownerPosition() { ServerPlayer p = owner(); return p == null ? null : new Vec3(p.getX(), p.getY(), p.getZ()); }
    @Override public String workRefusal() {
        if (entity.isRemoved() || !entity.isAlive()) return "body_gone";
        if (runtime.connection == null || !runtime.endpoint.connected(runtime.connection)) return "disconnected";
        if (runtime.state.kills.killed(helper.id()) || !runtime.audit.healthy() || !runtime.healthy) return "killed";
        if (!runtime.state.opening.allows(helper.owner())) return "switched_off";
        refreshOwner();
        return runtime.requireOwnerOnline ? away.runningRefusal() : null;
    }
    void refreshOwner() {
        ServerPlayer current=owner();
        if(current!=null) {protectionActor=current;if(!away.online()) away.returned();}
        else if(away.online()) away.left(runner.activeId()!=null);
    }
    ServerPlayer actor() {refreshOwner();return owner()!=null?owner():!runtime.requireOwnerOnline || away.runningRefusal()==null?protectionActor:null;}
    boolean claimed(BlockPos pos) {
        return level().isInWorldBounds(pos) && level().getWorldBorder().isWithinBounds(pos) && level().hasChunkAt(pos)
            && runtime.claimed(helper.owner(), dimension(), new Vec3(pos.getX(),pos.getY(),pos.getZ()));
    }
    @Override public boolean claimedBlock(AreaWork.Cell c) { return claimed(new BlockPos(c.x(), c.y(), c.z())); }
    @Override public boolean availableRoamCell(StructureQuery.Cell cell) {
        BlockPos p=new BlockPos(cell.x(),cell.y(),cell.z());
        // Native collision iteration includes neighboring cells for overhanging shapes.
        // Fence the entire read footprint, not merely the candidate feet cell.
        var box=entity.getBoundingBox();
        int margin=(int)Math.ceil(Math.max(box.getXsize(),box.getZsize())/2)+1;
        int height=(int)Math.ceil(box.getYsize())+1;
        for(int x=p.getX()-margin;x<=p.getX()+margin;x++) for(int z=p.getZ()-margin;z<=p.getZ()+margin;z++) {
            if(level().getChunkSource().getChunkNow(x>>4,z>>4)==null) return false;
            for(int y=p.getY()-2;y<=p.getY()+height;y++)
                if(!claimed(new BlockPos(x,y,z))) return false;
        }
        return true;
    }
    @Override public Vec3 targetPosition(String id) { return FabricMovementTargets.resolve(this, id); }
    @Override public boolean fastTravel() { return runtime.creativeHelper && !runtime.enforceClaims; }
    @Override public void prepareTravel(Vec3 target) {
        if (fastTravel() && workRefusal() == null && runtime.claimed(helper.owner(), dimension(), target)) {
            BlockPos p = BlockPos.containing(target.x(), target.y(), target.z());
            if (level().isInWorldBounds(p) && level().getWorldBorder().isWithinBounds(p)) level().getChunkAt(p);
        }
    }
    @Override public boolean canRoam(Vec3 to) {
        if(to==null) return false;
        if(runtime.host.claims()!=runtime.defaultClaims || !runtime.enforceClaims) return claimed(BlockPos.containing(to.x(),to.y(),to.z()));
        FabricState.Claim c=runtime.state.claims.get(helper.owner());
        if(to==null || c==null || !c.dimension().equals(dimension())) return false;
        int margin=owner()==null?0:16;
        BlockPos p=BlockPos.containing(to.x(),to.y(),to.z());
        if(owner()==null) return claimed(p);
        return to.x()>=c.x()-runtime.state.claimRadius-margin && to.x()<c.x()+runtime.state.claimRadius+margin && to.z()>=c.z()-runtime.state.claimRadius-margin && to.z()<c.z()+runtime.state.claimRadius+margin
            && level().isInWorldBounds(p) && level().hasChunkAt(p) && level().getWorldBorder().isWithinBounds(p);
    }
    @Override public boolean blocked(Vec3 at) {
        if (!canRoam(at)) return true;
        return !level().noCollision(entity, entity.getBoundingBox().move(at.x()-entity.getX(), at.y()-entity.getY(), at.z()-entity.getZ()));
    }
    @Override public void move(Vec3 to,BooleanSupplier active) {
        BooleanSupplier previous=tickCustody;
        long movement=runner.movementOwner();
        tickCustody=()->(previous==null || previous.getAsBoolean()) && active.getAsBoolean() && runner.ownsMovement(movement);
        try { move(to); } finally {tickCustody=previous;}
    }
    @Override public void move(Vec3 to) {
        runtime.assertThread();
        long originGeneration=generation;Object originSession=runtime.connection;
        BooleanSupplier active=tickCustody!=null?tickCustody:()->custody(originGeneration,originSession);
        // FlightStepper and target validation can invoke claim policy before move;
        // keep the whole tick's generation, not merely a new one at the final hop.
        if (active.getAsBoolean() && !blocked(to) && active.getAsBoolean()) {
            Vec3 from = position();
            double dx = to.x()-from.x(), dy = to.y()-from.y(), dz = to.z()-from.z();
            if (dx*dx + dz*dz > 1e-6) {
                float yaw = (float)Math.toDegrees(Math.atan2(-dx, dz));
                float pitch = Math.max(-35f, Math.min(35f, (float)-Math.toDegrees(Math.atan2(dy, Math.hypot(dx, dz)))));
                entity.snapTo(to.x(), to.y(), to.z(), yaw, pitch);
                orient(yaw, pitch);
            } else entity.snapTo(to.x(), to.y(), to.z());
        }
    }
    @Override public void faceTravelTarget(Vec3 target, BooleanSupplier active) {
        runtime.assertThread();
        if (walks() || !active.getAsBoolean()) return;
        long originGeneration=generation; Object originSession=runtime.connection;
        if (!custody(originGeneration,originSession) || !active.getAsBoolean()) return;
        Vec3 from=position();
        double dx=target.x()-from.x(), dz=target.z()-from.z();
        if (dx*dx + dz*dz <= 1e-6) return;
        // Use the shortest equivalent yaw so vanilla client interpolation does not
        // spin through a full turn when the owner crosses the +/-180 seam.
        float yaw=(float)Math.toDegrees(Math.atan2(-dx,dz));
        yaw=entity.getYRot()+net.minecraft.util.Mth.wrapDegrees(yaw-entity.getYRot());
        orient(yaw,0);
    }
    private void orient(float yaw,float pitch) {
        entity.setYRot(yaw); entity.setYHeadRot(yaw); entity.setYBodyRot(yaw); entity.setXRot(pitch);
    }
    @Override public SurvivalWork.Port survival() { return survivalPort.enabled() ? survivalPort : null; }
    @Override public RecipeWork.Port recipes() { return runtime.operations.contains("mc.smelt") ? new FabricSmelting(this) : null; }
    @Override public BlockWork.Port blocks() { return this; }
    @Override public ContainerWork.Port containers() { return this; }
    @Override public void stopNavigation() { navigation.stop(); if(reflexes!=null)reflexes.clear(); entity.setDeltaMovement(net.minecraft.world.phys.Vec3.ZERO); }
    static BlockPos at(Action a) { return new BlockPos(((Number)a.args().get("x")).intValue(), ((Number)a.args().get("y")).intValue(), ((Number)a.args().get("z")).intValue()); }
    static Map<String,Object> pos(BlockPos p) { return Map.of("x",p.getX(),"y",p.getY(),"z",p.getZ()); }
    static String blockId(BlockState s) { return BuiltInRegistries.BLOCK.getKey(s.getBlock()).toString(); }
    static String itemId(ItemStack s) { return BuiltInRegistries.ITEM.getKey(s.getItem()).toString(); }
    ItemStack hand() { return entity.getItemBySlot(EquipmentSlot.MAINHAND); }
    void hand(ItemStack next) { entity.setItemSlot(EquipmentSlot.MAINHAND, next); }
    Map<String,Object> held() { ItemStack h = hand(); return h.isEmpty() ? null : Map.of("item", itemId(h), "count", h.getCount()); }
    List<Map<String,Object>> inventory() {
        List<Map<String,Object>> items=new ArrayList<>();
        for(ItemStack s:cargo.snapshot())if(!s.isEmpty())items.add(Map.of("item",itemId(s),"count",s.getCount()));
        return items;
    }
    boolean visible(net.minecraft.world.phys.Vec3 to, BlockPos target, double radius) {
        return visibleFrom(entity.position(), to, target, radius, false);
    }
    private boolean visibleFrom(net.minecraft.world.phys.Vec3 feet, net.minecraft.world.phys.Vec3 to, BlockPos target, double radius, boolean work) {
        double eyeOffset = entity.getEyePosition().y - entity.position().y;
        net.minecraft.world.phys.Vec3 eye = feet.add(0, eyeOffset, 0);
        if (feet.distanceToSqr(to) > radius*radius || eye.distanceToSqr(to) > radius*radius) return false;
        BlockHitResult hit = level().clip(work ? new WorkClip(eye, to, entity) : new ClipContext(eye, to, ClipContext.Block.COLLIDER, ClipContext.Fluid.ANY, entity));
        return hit.getType() == HitResult.Type.MISS || target != null && target.equals(hit.getBlockPos());
    }
    boolean nativeInteraction(BlockPos p) {
        ServerPlayer player = actor();
        // Fabric callbacks supplement, not replace, vanilla spawn protection.
        return player != null && (player.gameMode()==net.minecraft.world.level.GameType.SURVIVAL || player.gameMode()==net.minecraft.world.level.GameType.CREATIVE)
            && level().mayInteract(player, p);
    }
    String access(BlockPos p) {
        return accessFrom(p,entity.position());
    }
    // Candidate feet and actual feet must use identical policy, eye-offset,
    // distance and first-hit LOS checks. A flight endpoint is not authorization.
    String accessFrom(BlockPos p,net.minecraft.world.phys.Vec3 feet) {
        String policy = workRefusal(); if (policy != null) return policy;
        if (!claimed(p) || !nativeInteraction(p)) return "not_in_claim";
        String subzone=runtime.subzones.fence(this,p); if(subzone!=null)return subzone;
        return visibleFrom(feet,net.minecraft.world.phys.Vec3.atCenterOf(p), p, 4, true) ? null : "out_of_reach";
    }
    static boolean simple(BlockState s) { Identifier id = BuiltInRegistries.BLOCK.getKey(s.getBlock()); return id.getNamespace().equals("minecraft") && SIMPLE.contains(id.getPath()); }
    static Block requested(Action a) {
        Identifier id = Identifier.tryParse((String)a.args().get("block"));
        return id == null ? Blocks.AIR : BuiltInRegistries.BLOCK.getValue(id);
    }
    FabricAutoAttach.Placement placement(Action a) {
        return FabricAutoAttach.resolve(this, a, FabricPlacementState.resolve(requested(a).defaultBlockState(), a));
    }
    BlockPos support(Action a) {
        BlockPos p = at(a);
        List<Direction> directions = switch ((String)a.args().getOrDefault("face", "side")) {
            case "top" -> List.of(Direction.DOWN); case "bottom" -> List.of(Direction.UP);
            case "north" -> List.of(Direction.SOUTH); case "south" -> List.of(Direction.NORTH);
            case "east" -> List.of(Direction.WEST); case "west" -> List.of(Direction.EAST);
            default -> List.of(Direction.values());
        };
        Direction resolved = placement(a).support();
        if (resolved != null) directions = List.of(resolved);
        BlockPos fallback = null;
        for (Direction d : directions) {
            BlockPos s = p.relative(d);
            if (!claimed(s)) continue;
            BlockState state = level().getBlockState(s);
            if (!state.isFaceSturdy(level(), s, d.getOpposite())) continue;
            if (!interactive(state)) return s;
            if (fallback == null) fallback = s;
        }
        return fallback;
    }
    static boolean interactive(BlockState state) {
        String id = blockId(state);
        return state.hasBlockEntity() || id.matches(".*(?:door|gate|button|lever|crafting_table|anvil|loom|grindstone|stonecutter|cartography_table|smithing_table|note_block|jukebox|bed)$");
    }
    @Override public boolean selfOverlap(Action a) {
        return entity.getBoundingBox().intersects(new AABB(at(a)));
    }
    @Override public boolean clearAir(Action a) {
        BlockPos p = at(a);
        // A clear no-op is not a remote block-identity observation or dig.
        // Keep policy, loadedness and native protection ahead of the read;
        // non-air still takes the ordinary reach/LOS and guarded writer path.
        if (workRefusal() != null || !claimed(p) || !nativeInteraction(p)) return false;
        var chunk = level().getChunkSource().getChunkNow(p.getX() >> 4, p.getZ() >> 4);
        return chunk != null && chunk.getBlockState(p).isAir();
    }
    @Override public String observeCheck(Action a) { return access(at(a)); }
    @Override public String observeCheckFrom(Action a, Vec3 feet) {
        return accessFrom(at(a),new net.minecraft.world.phys.Vec3(feet.x(),feet.y(),feet.z()));
    }
    @Override public String block(Action a) { return claimed(at(a)) ? blockId(level().getBlockState(at(a))) : "minecraft:air"; }
    @Override public String snapshot(Action a) { return claimed(at(a)) ? level().getBlockState(at(a)).toString() : "unclaimed"; }
    static boolean blocksPlacement(net.minecraft.world.entity.Entity e) {
        return !(e instanceof net.minecraft.world.entity.Display
            || e instanceof net.minecraft.world.entity.item.ItemEntity
            || e instanceof net.minecraft.world.entity.ExperienceOrb
            || e instanceof net.minecraft.world.entity.AreaEffectCloud
            || e instanceof net.minecraft.world.entity.Marker);
    }
    @Override public String check(Action a, String original) {
        if (a.op().equals("mc.place")) {
            String mode = String.valueOf(a.args().getOrDefault("mode", "replace_air"));
            if (!Set.of("replace_air", "replace_natural", "overwrite").contains(mode)) return "bad_args";
            if (!mode.equals("replace_air") && !runtime.creativeHelper) return "unsupported";
            try { FabricPlacementState.resolve(requested(a).defaultBlockState(), a); }
            catch (IllegalArgumentException e) { return "bad_args"; }
        }
        BlockPos p = at(a); String refusal = access(p); if (refusal != null) return refusal;
        BlockState current = level().getBlockState(p);
        if (original != null && !current.toString().equals(original)) return "target_changed";
        if (a.args().containsKey("expectedBlock") && !a.args().get("expectedBlock").equals(blockId(current))) return "target_changed";
        if (a.op().equals("mc.dig")) {
            if(Boolean.TRUE.equals(a.args().get("naturalOnly")) && !FabricNaturalResources.natural(current))return "protected";
            if (!runtime.creativeHelper || Boolean.TRUE.equals(a.args().get("naturalOnly"))) {
                String rail = resources.check(a.id(),p,current);
                if (rail != null) return rail;
            }
            if (runtime.creativeHelper) {
                if(!current.isAir()) { String guard = creativeContainerGuard(p); if (guard != null) return guard; }
                if(current.isAir() || current.getDestroySpeed(level(),p) < 0) return "unbreakable";
            } else {
                if (!simple(current) || current.hasBlockEntity()) return "unbreakable";
                ItemStack item = new ItemStack(current.getBlock());
                if (FabricCargo.insert(cargo.snapshot(),item,1)!=1) return "inventory_full";
            }
        } else {
            Block b = requested(a);
            if (b == null || b.defaultBlockState().isAir()) return "no_item";
            if (!runtime.creativeHelper && (!simple(b.defaultBlockState()) || FabricCargo.select(cargo.snapshot(),BuiltInRegistries.ITEM.getKey(b.asItem()).toString())<0)) return "no_item";
            // Water has no solid placement collision: an owner standing in the
            // basin must not interrupt its creative fill. Keep the occupied-block
            // gate and every authorization/protection check; only exempt water
            // from entity overlap, not arbitrary non-solid or survival blocks.
            boolean water = runtime.creativeHelper && b == Blocks.WATER;
            if (!current.isAir()) {
                String mode = String.valueOf(a.args().getOrDefault("mode", "replace_air"));
                if (mode.equals("replace_air")) {
                    // Preserve standalone creative placement and source-water normalization.
                    if (!runtime.creativeHelper || current.getDestroySpeed(level(),p) < 0) return "occupied";
                } else {
                    if (current.getDestroySpeed(level(),p) < 0) return "protected";
                    String guard = creativeContainerGuard(p); if (guard != null) return "protected";
                    if (mode.equals("overwrite")) {
                        if (current.hasBlockEntity()) return "protected";
                    } else if (!current.canBeReplaced()) {
                        if (!FabricNaturalResources.natural(current) || resources.check(a.id(),p,current) != null) return "protected";
                    }
                }
            }
            if (!water && (level().getEntities(entity, new AABB(p)).stream().anyMatch(FabricBody::blocksPlacement)
                    || entity.getBoundingBox().intersects(new AABB(p)))) return "occupied";
            BlockPos supporting = support(a);
            if (supporting == null && !runtime.creativeHelper) return "no_support";
            if (supporting != null && !nativeInteraction(supporting)) return "not_in_claim";
            if (runtime.creativeHelper && !current.isAir()) { String guard = creativeContainerGuard(p); if (guard != null) return guard; }
        }
        if (FabricMultiPart.standalone(a)) {
            String part = a.op().equals("mc.dig") ? FabricMultiPart.checkDig(this, p, current)
                : FabricMultiPart.checkPlace(this, p, placement(a).state());
            if (part != null) return part;
        }
        return null;
    }
    @Override public long breakMillis(Action a) {
        if(runtime.creativeHelper) return 1; // BlockWork commits on the next server tick.
        BlockState block=level().getBlockState(at(a));
        return Math.max(1,(long)(block.getDestroySpeed(level(),at(a))*1500*(block.requiresCorrectToolForDrops()?5:1)));
    }
    @Override public void progress(Action a, float fraction) { if (claimed(at(a))) level().destroyBlockProgress(entity.getId(), at(a), fraction <= 0 ? -1 : Math.min(9,(int)(fraction*10))); }
    boolean useAllowed(BlockPos p, Direction face) {
        runtime.protectionCallbackDepth++;
        try {
            return net.fabricmc.fabric.api.event.player.UseBlockCallback.EVENT.invoker().interact(
                actor(), level(), net.minecraft.world.InteractionHand.MAIN_HAND,
                new BlockHitResult(net.minecraft.world.phys.Vec3.atCenterOf(p), face, p, false)) == net.minecraft.world.InteractionResult.PASS;
        } finally {runtime.protectionCallbackDepth--;}
    }
    @Override public Result commit(Action a, String original, BooleanSupplier active) {
        runtime.assertThread(); String gate = check(a, original); if (gate != null) return interrupted(gate);
        if (!active.getAsBoolean()) return interrupted("cancelled");
        BlockPos p = at(a); BlockState before = level().getBlockState(p); ItemStack[] oldCargo = cargo.snapshot();
        boolean dig = a.op().equals("mc.dig");
        FabricAutoAttach.Placement resolved = dig ? null : placement(a);
        // Multipart second cell: resolved once, re-verified after every callback.
        BlockPos companion = null; BlockState companionBefore = null, companionAfter = Blocks.AIR.defaultBlockState();
        if (FabricMultiPart.standalone(a)) {
            if (dig) companion = FabricMultiPart.digCompanion(level(), before, p);
            else {
                BlockState req = resolved.state();
                companion = FabricMultiPart.placeCompanion(req, p);
                if (companion != null) companionAfter = FabricMultiPart.placeCompanionState(req);
            }
            if (companion != null) companionBefore = level().getBlockState(companion);
        }
        // Fabric's player break hook attributes the native protection veto to the owner.
        if ((dig || !before.isAir()) && !net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents.BEFORE.invoker().beforeBlockBreak(level(), actor(), p, before, level().getBlockEntity(p))) return interrupted("protected");
        if (companion != null && (dig || !companionBefore.isAir()) && !net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents.BEFORE.invoker().beforeBlockBreak(level(), actor(), companion, companionBefore, level().getBlockEntity(companion))) return interrupted("protected");
        // Break hooks are reentrant too: do not invoke a second native callback
        // with a revoked actor, changed target or cancelled task.
        if (!active.getAsBoolean() || check(a, original) != null || !cargo.matches(oldCargo)
            || !level().getBlockState(p).equals(before) || !active.getAsBoolean()
            || companion != null && !level().getBlockState(companion).equals(companionBefore)) return interrupted("world changed during break callback");
        BlockPos supporting = dig ? null : support(a);
        // Floating creative placement still invokes owner-attributed protection on
        // the target. Never fabricate an unclaimed/unloaded support block.
        if(!dig && supporting==null && runtime.creativeHelper) supporting=p;
        BlockState supportBefore = supporting == null ? null : level().getBlockState(supporting);
        if (!dig && (supporting == null || !useAllowed(supporting, Direction.getApproximateNearest(p.getX()-supporting.getX(), p.getY()-supporting.getY(), p.getZ()-supporting.getZ())))) return interrupted("protected");
        if (!dig && companion != null && !useAllowed(companion, Direction.getApproximateNearest(companion.getX()-p.getX(), companion.getY()-p.getY(), companion.getZ()-p.getZ()))) return interrupted("protected");
        if (!active.getAsBoolean() || check(a, original) != null || !cargo.matches(oldCargo)
            || !level().getBlockState(p).equals(before)
            || companion != null && !level().getBlockState(companion).equals(companionBefore)
            || supporting != null && (!nativeInteraction(supporting) || !level().getBlockState(supporting).equals(supportBefore))) return interrupted("world changed during callback");
        // check() invokes the host ClaimPolicy. It can cancel/kill this task or
        // spend its remaining deadline, so custody must be checked AFTER it too.
        if (runtime.creativeHelper && !before.isAir()) {
            String guard = creativeContainerGuard(p);
            if (guard != null) return interrupted(guard);
        }
        if (companion != null && runtime.creativeHelper && !companionBefore.isAir()) {
            String guard = creativeContainerGuard(companion);
            if (guard != null) return interrupted(guard);
        }
        if (!active.getAsBoolean()) return interrupted("cancelled during validation");
        BlockState after = Blocks.AIR.defaultBlockState();
        if (!dig) {
            if (!placement(a).equals(resolved)) return interrupted("world changed during callback");
            BlockState base = resolved.state();
            BlockState connected = Block.updateFromNeighbourShapes(base, level(), p);
            // In creative single-cell work an absent door half/support may resolve
            // defaults to air. Do not parse the requested properties against air.
            if (runtime.creativeHelper && connected.isAir()) connected = base;
            after = FabricPlacementState.resolve(connected, a);
        }
        if (!dig && companion != null) {
            if (!FabricMultiPart.placeCompanion(after, p).equals(companion)) return interrupted("world changed during callback");
            companionAfter = FabricMultiPart.placeCompanionState(after);
        }
        if (!dig && !after.isAir() && before.equals(after) && (companion == null || companionBefore.equals(companionAfter))) {
            Map<String,Object> evidence = new LinkedHashMap<>(); evidence.put("changed", List.of()); evidence.put("held", held());
            return new Result("done", "placed", "", evidence);
        }
        if(!runtime.creativeHelper) {
            if(dig) FabricCargo.insert(oldCargo,new ItemStack(before.getBlock()),1);
            else oldCargo[FabricCargo.select(oldCargo,BuiltInRegistries.ITEM.getKey(requested(a).asItem()).toString())].shrink(1);
        }
        String subzone=runtime.subzones.blockFence(this,p);
        if(subzone==null && companion!=null)subzone=runtime.subzones.blockFence(this,companion);
        if(subzone!=null)return interrupted(subzone);
        List<Map<String,Object>> changed = new ArrayList<>();
        if (companion == null) {
            if (!level().setBlock(p, after, Block.UPDATE_ALL)) return interrupted("world refused change");
            changed.add(Map.of("pos",pos(p),"from",blockId(before),"to",blockId(after)));
        } else {
            // Suppress shape updates on the first write so a lone half is not popped before its partner exists.
            int first = Block.UPDATE_CLIENTS | Block.UPDATE_KNOWN_SHAPE | (dig ? Block.UPDATE_SUPPRESS_DROPS : 0);
            BlockPos firstPos = dig ? companion : p, secondPos = dig ? p : companion;
            BlockState firstBefore = dig ? companionBefore : before, firstAfter = dig ? companionAfter : after;
            BlockState secondBefore = dig ? before : companionBefore, secondAfter = dig ? after : companionAfter;
            boolean firstWrote = false;
            if (!firstBefore.equals(firstAfter)) {
                if (!level().setBlock(firstPos, firstAfter, first)) return interrupted("world refused change");
                firstWrote = true;
            }
            if (!secondBefore.equals(secondAfter) && !level().setBlock(secondPos, secondAfter, Block.UPDATE_ALL)) {
                if (firstWrote) level().setBlock(firstPos, firstBefore, Block.UPDATE_ALL);
                return interrupted("world refused change");
            }
            if (!before.equals(after)) changed.add(Map.of("pos",pos(p),"from",blockId(before),"to",blockId(after)));
            if (!companionBefore.equals(companionAfter))
                changed.add(Map.of("pos",pos(companion),"from",blockId(companionBefore),"to",blockId(companionAfter)));
        }
        if(!runtime.creativeHelper) cargo.write(oldCargo);
        Map<String,Object> evidence = new LinkedHashMap<>(); evidence.put("changed", changed); evidence.put("held",held());
        return new Result("done",dig?"broken":"placed","",evidence);
    }
    static Result interrupted(String why) { return new Result("failed","interrupted",why,Map.of()); }
    List<Map<String,Object>> scan(int radius, int max) {
        return scan(radius,max,false);
    }
    private List<Map<String,Object>> scan(int radius, int max, boolean airOnly) {
        return BlockScan.scan(position(),radius,max,c -> {
            BlockPos p=new BlockPos(c.x(),c.y(),c.z());
            // Never load chunks for observation.
            if(!level().isInWorldBounds(p) || !level().hasChunkAt(p)) return null;
            BlockState s=level().getBlockState(p);
            return s.isAir()!=airOnly?null:Map.of("pos",pos(p),"block",blockId(s));
        },c -> {
            BlockPos p=new BlockPos(c.x(),c.y(),c.z());
            return visible(net.minecraft.world.phys.Vec3.atCenterOf(p),p,Math.min(radius,BlockScan.QUERY_RADIUS));
        });
    }
    List<Map<String,Object>> entities() {
        return level().getEntities(entity, entity.getBoundingBox().inflate(16), e -> visible(e.getEyePosition(), null,16))
            .stream().sorted(Comparator.comparing(e -> e.getUUID().toString())).limit(128).map(e -> {
                Map<String,Object> row = new LinkedHashMap<>(); row.put("kind",BuiltInRegistries.ENTITY_TYPE.getKey(e.getType()).toString()); row.put("pos",pos(e.blockPosition()));
                if (!(e instanceof ServerPlayer)) row.put("entity", "e_" + e.getUUID());
                if (!(e instanceof ServerPlayer) && e.getCustomName() != null) row.put("name", EntityNames.observed(e.getCustomName().getString()));
                if (e instanceof ServerPlayer p) { row.put("player",runtime.state.playerId(p.getUUID())); row.put("data_class",runtime.dataClass(p.getUUID())); }
                return row;
            }).toList();
    }
    Map<String,Object> ground() {
        BlockPos feet = entity.blockPosition();
        var evidence = GroundQuery.observe(feet.getX(), feet.getY(), feet.getZ(), new GroundQuery.Port() {
            public boolean available(int x, int y, int z) {
                BlockPos p = new BlockPos(x, y, z);
                return level().isInWorldBounds(p) && level().hasChunkAt(p) && claimed(p);
            }
            public String solidBlock(int x, int y, int z) {
                BlockPos p = new BlockPos(x, y, z);
                BlockState state = level().getBlockState(p);
                return state.isSolid() ? blockId(state) : null;
            }
            public boolean visible(int x, int y, int z) {
                return FabricBody.this.visible(new net.minecraft.world.phys.Vec3(x + .5, y + .999, z + .5),
                    new BlockPos(x, y, z), 16);
            }
        });
        FabricWaterColumn.append(this,feet,evidence);
        return evidence;
    }
    @Override public Map<String,Object> query(String what, Map<String,Object> args) {
        if (what.equals("blocks")) {
            BlockPos feet=entity.blockPosition();
            return LocalGeometryQuery.blocks(new StructureQuery.Cell(feet.getX(),feet.getY(),feet.getZ()),args,
                new LocalGeometryQuery.Port() {
                    public boolean available(StructureQuery.Cell c) {
                        BlockPos p=new BlockPos(c.x(),c.y(),c.z());
                        return level().isInWorldBounds(p) && level().hasChunkAt(p) && claimed(p)
                            && level().getChunkSource().getChunkNow(c.x()>>4,c.z()>>4)!=null;
                    }
                    public boolean visible(StructureQuery.Cell c) {
                        BlockPos p=new BlockPos(c.x(),c.y(),c.z());
                        // Fence every chunk the native ray may traverse, including diagonal corners.
                        var from=entity.getEyePosition();
                        var to=net.minecraft.world.phys.Vec3.atCenterOf(p);
                        // Native BlockGetter traversal extends both endpoints by 1e-7 of the ray.
                        var delta=to.subtract(from).scale(1.0e-7);
                        BlockPos start=BlockPos.containing(from.subtract(delta));
                        BlockPos end=BlockPos.containing(to.add(delta));
                        for(int x=Math.min(start.getX(),end.getX())>>4;x<=Math.max(start.getX(),end.getX())>>4;x++)
                            for(int z=Math.min(start.getZ(),end.getZ())>>4;z<=Math.max(start.getZ(),end.getZ())>>4;z++)
                                if(level().getChunkSource().getChunkNow(x,z)==null) return false;
                        return FabricBody.this.visible(net.minecraft.world.phys.Vec3.atCenterOf(p),p,16);
                    }
                    public String block(StructureQuery.Cell c) {
                        var chunk=level().getChunkSource().getChunkNow(c.x()>>4,c.z()>>4);
                        return chunk==null?null:blockId(chunk.getBlockState(new BlockPos(c.x(),c.y(),c.z())));
                    }
                });
        }
        if (FabricSpatialQueries.supports(what)) return FabricSpatialQueries.query(this,what,args);
        if (!what.equals("structure")) return query(what);
        BlockPos feet=entity.blockPosition();
        return StructureQuery.observe(new StructureQuery.Cell(feet.getX(),feet.getY(),feet.getZ()), args,
            new StructureQuery.Port() {
                public boolean available(int x,int y,int z) {
                    BlockPos p=new BlockPos(x,y,z);
                    return level().isInWorldBounds(p) && level().hasChunkAt(p) && claimed(p)
                        && level().hasChunkAt(p) && level().getChunkSource().getChunkNow(x>>4,z>>4)!=null;
                }
                public String solidBlock(int x,int y,int z) {
                    // getChunkNow is non-loading, even if a host claim callback unloaded a chunk.
                    var chunk=level().getChunkSource().getChunkNow(x>>4,z>>4);
                    if (chunk==null) return null;
                    BlockState state=chunk.getBlockState(new BlockPos(x,y,z));
                    return state.isSolid()?blockId(state):null;
                }
            });
    }
    @Override public Map<String,Object> query(String what) {
        if (what.equals("structure")) return query(what,Map.of());
        return switch (what) {
            case "ground" -> ground();
            case "inventory" -> Map.of("what",what,"inventory",inventory());
            case "nearest_blocks" -> Map.of("what",what,"blocks",scan(16,256));
            case "entities" -> Map.of("what",what,"entities",entities());
            case "clear_path" -> Map.of("what",what,"clear",owner()!=null && visible(owner().getEyePosition(),null,16));
            default -> throw new IllegalArgumentException("unknown query");
        };
    }
    Map<String,Object> perception() {
        var feet=entity.blockPosition();
        var scan=perception.scan(level().dimension().identifier().toString(),
            new FabricState.Perception.Cell(feet.getX(),feet.getY(),feet.getZ()),level().getGameTime(),new FabricState.Perception.Port() {
                public FabricState.Perception.Block block(FabricState.Perception.Cell cell) {
                    BlockPos p=new BlockPos(cell.x(),cell.y(),cell.z());
                    if(!level().isInWorldBounds(p))return null;
                    var chunk=level().getChunkSource().getChunkNow(p.getX()>>4,p.getZ()>>4);if(chunk==null)return null;
                    BlockState b=chunk.getBlockState(p);
                    return new FabricState.Perception.Block(blockId(b),!b.getCollisionShape(level(),p).isEmpty(),
                        b.getCollisionShape(level(),p).isEmpty() && b.getFluidState().isEmpty() && !FabricState.Perception.hazard(blockId(b)));
                }
                public boolean visible(FabricState.Perception.Cell cell) {
                    BlockPos p=new BlockPos(cell.x(),cell.y(),cell.z());
                    return level().hasChunkAt(p) && FabricBody.this.visible(net.minecraft.world.phys.Vec3.atCenterOf(p),p,12);
                }
            });
        Map<String,Object> result=new LinkedHashMap<>(scan);
        // Body sensations and moving mobs are fresh even while terrain candidates are cached.
        result.put("mobs",level().getEntities(entity,entity.getBoundingBox().inflate(10),
            e->e instanceof net.minecraft.world.entity.monster.Enemy && visible(e.getEyePosition(),null,10)).stream()
            .limit(8).map(e->Map.of("pos",pos(e.blockPosition()),"kind",BuiltInRegistries.ENTITY_TYPE.getKey(e.getType()).toString())).toList());
        if(level().hasChunkAt(feet)) {
            result.put("light",level().getMaxLocalRawBrightness(feet));result.put("sky",level().canSeeSky(feet));
        }
        result.put("oxygen",Math.max(0,entity.getAirSupply()));
        // Local contact sensations only: no heightmap scan through unseen terrain.
        result.put("in_fluid",entity.isInWater() || entity.isInLava());
        // The tracked support also handles contact at an edge with the center over air.
        BlockPos support=entity.onGround() && entity.mainSupportingBlockPos!=null
            && entity.mainSupportingBlockPos.isPresent() ? entity.mainSupportingBlockPos.get()
            : BlockPos.containing(entity.getX(),entity.getY()-1.0e-5,entity.getZ());
        var supportChunk=level().getChunkSource().getChunkNow(support.getX()>>4,support.getZ()>>4);
        if(supportChunk!=null && claimed(support)) {
            result.put("standing_on",blockId(supportChunk.getBlockState(support)));
            if(entity.onGround()) result.put("surface_y",entity.getY());
        }
        return result;
    }
    void rememberContainer(List<BlockPos> cells,Container contents) {
        try {
            FabricContainerEvents.remember(runtime.state.containers,helper.owner(),level(),cells,contents,
                p->visible(net.minecraft.world.phys.Vec3.atCenterOf(p),p,8));
        } catch(RuntimeException failure) {
            // Advisory observation failure cannot turn an already committed transfer into a failed receipt.
            System.getLogger(FabricBody.class.getName()).log(System.Logger.Level.WARNING,"container observation failed",failure);
        }
    }
    Map<String,Object> state() {
        Map<String,Object> result = new LinkedHashMap<>(); result.put("pos",TaskRunner.pos(position())); result.put("hp",entity.getHealth()); result.put("inventory",inventory());
        String worldIdentity=runtime.worldIdentity(level());
        if(worldIdentity!=null) result.put("world_id",worldIdentity);
        Map<String,Object> owner = new LinkedHashMap<>(); owner.put("player",ownerId()); owner.put("online",owner()!=null); owner.put("away_work",away.setting());
        if(owner()!=null && visible(owner().getEyePosition(),null,16)) owner.put("pos",TaskRunner.pos(ownerPosition()));
        refreshOwner(); boolean online=owner()!=null || !runtime.requireOwnerOnline || away.runningRefusal()==null;
        owner.put("delegates",List.of()); owner.put("delegation_epoch",runtime.delegationEpoch);owner.put("presence_epoch",presenceEpoch);owner.put("stop_epoch",stopEpoch);
        var snapshot=ownerSnapshot(); if(snapshot!=null)owner.put("snapshot",snapshot);
        if(online) {
            result.put("perception",perception());
            result.put("container_memory",runtime.state.containers.all(helper.owner(),level().dimension().identifier().toString()));
        }
        // One bounded visibility pass serves both state views. Do not raycast
        // the near region again, or build a huge snapshot only to truncate it.
        List<Map<String,Object>> observed=online?scan(BlockScan.RADIUS,BlockScan.MAX_BLOCKS):List.of();
        Vec3 at=position();
        List<Map<String,Object>> near=observed.stream().filter(row -> {
            @SuppressWarnings("unchecked") var p=(Map<String,Object>)row.get("pos");
            return new BlockScan.Cell(((Number)p.get("x")).intValue(),((Number)p.get("y")).intValue(),
                ((Number)p.get("z")).intValue()).distanceSquared(at)<=16;
        }).toList();
        // Positive pre-images for nearby creative work. Keep the existing solid
        // scan, near and nearest_blocks budgets intact. Missing cells stay unknown.
        if (online && runtime.creativeHelper) {
            observed = new ArrayList<>(observed);
            observed.addAll(scan(5, BlockScan.MAX_BLOCKS, true));
        }
        result.put("owner",owner); result.put("near",near); result.put("scan",observed); result.put("entities",online?entities():List.of()); result.put("task",runner.activeId()); return result;
    }
    private BaseContainerBlockEntity container(BlockPos p) {
        BlockEntity be = level().getBlockEntity(p);
        if (!(be instanceof ChestBlockEntity || be instanceof BarrelBlockEntity || be instanceof ShulkerBoxBlockEntity)) return null;
        return (BaseContainerBlockEntity)be;
    }
    /** Creative overwrite/demolition guard: a populated, locked, loot or foreign-half container is never destroyed. */
    private BaseContainerBlockEntity creativeContainer(BlockPos p) {
        return level().getBlockEntity(p) instanceof BaseContainerBlockEntity c ? c : null;
    }
    String creativeContainerGuard(BlockPos p) {
        // Inventory types without the native lock/open contract are unsupported: fail closed.
        if (creativeContainer(p) == null)
            return level().getBlockEntity(p) instanceof net.minecraft.world.Container ? "protected" : null;
        List<BlockPos> parts = containerPositions(p);
        // Phase 1: finish every callback-capable custody check before touching any inventory,
        // since a later half's policy may lock or add pending loot to an earlier half.
        for (BlockPos part : parts) if (!claimed(part)) return "not_in_claim";
        for (BlockPos part : parts) if (!nativeInteraction(part)) return "protected";
        // Phase 2: fail-closed inspection; emptiness last because isEmpty can unpack loot.
        for (BlockPos part : parts) {
            BaseContainerBlockEntity c = creativeContainer(part);
            if (c == null) return "protected";
            if (c instanceof RandomizableContainerBlockEntity random && random.getLootTable() != null) return "protected";
            if (c.isLocked() || actor() == null || !c.canOpen(actor())) return "protected";
        }
        for (BlockPos part : parts) {
            BaseContainerBlockEntity c = creativeContainer(part);
            if (c == null || !c.isEmpty()) return "protected";
        }
        return null;
    }
    List<BlockPos> containerPositions(BlockPos p) {
        BlockState s=level().getBlockState(p);
        if(s.getBlock() instanceof ChestBlock && s.getValue(ChestBlock.TYPE)!=ChestType.SINGLE) {
            BlockPos other=ChestBlock.getConnectedBlockPos(p,s);
            // Stable ordering for either addressed half, matching vanilla RIGHT-first slots.
            return s.getValue(ChestBlock.TYPE)==ChestType.RIGHT ? List.of(p,other) : List.of(other,p);
        }
        return List.of(p);
    }
    @Override public String check(Action a) {
        if(a.op().equals("mc.pickup")) {
            String gate=workRefusal(); if(gate!=null) return gate;
            if(!claimed(entity.blockPosition())) return "not_in_claim";
            for(ItemStack stack:cargo.snapshot()) if(stack.isEmpty() || stack.getCount()<Math.min(64,stack.getMaxStackSize())) return null;
            return "inventory_full";
        }
        BlockPos p=at(a); String gate=access(p); if(gate!=null) return gate;
        List<BlockPos> positions=containerPositions(p);
        // Finish every callback-capable claim before inspecting native inventories.
        // A later half's policy may lock or add pending loot to an earlier half.
        for(BlockPos part:positions) if(!claimed(part)) return "not_in_claim";
        for(BlockPos part:positions) {
            gate=runtime.subzones.fence(this,part); if(gate!=null)return gate;
        }
        for(BlockPos part:positions) {
            gate=containerCheck(part); if(gate!=null) return gate;
            if(positions.size()==2) {
                BlockState s=level().getBlockState(part);
                if(!(s.getBlock() instanceof ChestBlock) || s.getValue(ChestBlock.TYPE)==ChestType.SINGLE
                    || !containerPositions(part).equals(positions) || s.getBlock()!=level().getBlockState(p).getBlock()) return "target_changed";
            }
        }
        return null;
    }
    String containerCheck(BlockPos p) {
        if(!nativeInteraction(p)) return "not_in_claim";
        BaseContainerBlockEntity c = container(p); if(c == null) return "not_a_container";
        // getItem/isEmpty can generate pending loot, even while merely snapshotting.
        // Leave unopened loot containers untouched rather than impersonating a player open.
        if(c instanceof RandomizableContainerBlockEntity random && random.getLootTable()!=null) return "not_in_claim";
        if(c.isLocked() || actor()==null || !c.canOpen(actor())) return "not_in_claim";
        BlockState s = level().getBlockState(p);

        if(c instanceof ChestBlockEntity && ChestBlock.isChestBlockedAt(level(),p)) return "out_of_reach";
        if(c instanceof ShulkerBoxBlockEntity && !level().getBlockState(p.relative(s.getValue(net.minecraft.world.level.block.ShulkerBoxBlock.FACING))).isAir()) return "out_of_reach";
        return null;
    }
    static boolean sameContents(Container c, ItemStack[] expected) {
        if(c.getContainerSize()!=expected.length) return false;
        for(int i=0;i<expected.length;i++) if(!ItemStack.matches(c.getItem(i),expected[i])) return false;
        return true;
    }
    record ContainerAccess(List<BlockPos> positions,List<BaseContainerBlockEntity> parts,List<BlockState> blocks,Container contents) {}
    ContainerAccess containerAccess(BlockPos p) {
        List<BlockPos> positions=containerPositions(p);
        List<BaseContainerBlockEntity> parts=positions.stream().map(this::container).toList();
        Container contents=parts.size()==1?parts.getFirst():new net.minecraft.world.CompoundContainer(parts.get(0),parts.get(1));
        return new ContainerAccess(positions,parts,positions.stream().map(pos->level().getBlockState(pos)).toList(),contents);
    }
    boolean unchanged(BlockPos p,ContainerAccess before) {
        if(!containerPositions(p).equals(before.positions())) return false;
        for(int i=0;i<before.positions().size();i++) {
            BlockPos part=before.positions().get(i);
            if(container(part)==null || !level().getBlockState(part).equals(before.blocks().get(i))) return false;
        }
        return true;
    }
    boolean containerUnchanged(Action a,BlockPos p,ContainerAccess original,ItemStack[] originalCargo,
            ItemStack[] originalItems,BooleanSupplier active) {
        // Equal native tile replacement is allowed, but detached inventories never
        // authorize a commit: compare the live contents and resolve again for writes.
        return active.getAsBoolean() && check(a)==null && unchanged(p,original)
            && cargo.matches(originalCargo) && sameContents(containerAccess(p).contents(),originalItems)
            && active.getAsBoolean();
    }
    @Override public Result commit(Action a, BooleanSupplier active) {
        runtime.assertThread(); String gate = check(a); if(gate != null) return Result.rejected(gate,"container refused");
        if(!active.getAsBoolean()) return interrupted("cancelled");
        if(a.op().equals("mc.pickup")) return pickup(active);
        BlockPos p=at(a); ContainerAccess original=containerAccess(p); Container c=original.contents();
        // Callback targets start at the addressed half; inventory slots retain
        // vanilla RIGHT-first ordering. The fixture's -other mode must replace
        // the actual other half, not accidentally the addressed tile.
        List<BlockPos> callbackPositions=new ArrayList<>();callbackPositions.add(p);
        for(BlockPos part:original.positions())if(!part.equals(p))callbackPositions.add(part);
        ItemStack[] originalCargo=cargo.snapshot();
        ItemStack[] originalItems=new ItemStack[c.getContainerSize()];
        for(int i=0;i<originalItems.length;i++) originalItems[i]=c.getItem(i).copy();
        for(BlockPos part:callbackPositions) {
            if(!useAllowed(part, Direction.UP)) return Result.rejected("not_in_claim", "protected container");
            if(!containerUnchanged(a,p,original,originalCargo,originalItems,active)) return interrupted("container changed during callback");
        }
        for(BlockPos part:callbackPositions) {
            if(!FabricContainerEvents.OPEN.invoker().allow(actor(),part)) return interrupted("protected open");
            if(!containerUnchanged(a,p,original,originalCargo,originalItems,active)) return interrupted("container changed during open");
        }
        c=containerAccess(p).contents();
        if(!FabricContainerEvents.BEFORE.invoker().allow(FabricContainerEvents.Phase.OPEN,actor(),level(),p,c,a)) return interrupted("container open denied");
        if(!containerUnchanged(a,p,original,originalCargo,originalItems,active)) return interrupted("container changed during open");
        c=containerAccess(p).contents();
        if(!a.op().equals("mc.view_container")
            && !FabricContainerEvents.BEFORE.invoker().allow(FabricContainerEvents.Phase.TRANSFER,actor(),level(),p,c,a)) return interrupted("container transfer denied");
        if(!containerUnchanged(a,p,original,originalCargo,originalItems,active)) return interrupted("container changed during callback");
        c=containerAccess(p).contents();
        for(ItemStack item:originalItems) if(item.getCount()>64) return Result.rejected("unsupported","container stack exceeds wire limit");
        if(a.op().equals("mc.view_container")) {
            List<Map<String,Object>> items=new ArrayList<>();
            for(int i=0;i<c.getContainerSize();i++) { ItemStack s=c.getItem(i); if(!s.isEmpty()) items.add(Map.of("slot",i,"item",itemId(s),"count",s.getCount())); }
            rememberContainer(original.positions(),c);
            return new Result("done","container_viewed","",Map.of("items",items));
        }
        boolean take=a.op().equals("mc.take"); String requested=(String)a.args().get("item");
        int wanted=(int)Math.min(64,((Number)a.args().get("count")).doubleValue());
        ItemStack[] nextCargo=cargo.snapshot(); ItemStack[] next=new ItemStack[c.getContainerSize()];
        for(int i=0;i<next.length;i++) next[i]=c.getItem(i).copy();
        int moved=0;
        if(!take && FabricCargo.select(nextCargo,requested)<0) return Result.rejected("no_item","not carried");
        if(take) {
            boolean found=false;
            for(int i=0;i<next.length && moved<wanted;i++) {
                ItemStack s=next[i]; if(s.isEmpty() || !itemId(s).equals(requested)) continue;
                found=true;
                int n=FabricCargo.insert(nextCargo,s,Math.min(s.getCount(),wanted-moved));
                s.shrink(n); moved+=n;
            }
            if(moved==0) return Result.rejected(found?"inventory_full":"no_item","nothing transferable");
        } else {
            for(ItemStack source:nextCargo) {
                if(source.isEmpty() || !itemId(source).equals(requested))continue;
                if(original.parts().getFirst() instanceof ShulkerBoxBlockEntity && !source.getItem().canFitInsideContainerItems())continue;
                for(int pass=0;pass<2;pass++) for(int i=0;i<next.length && moved<wanted && !source.isEmpty();i++) {
                    ItemStack s=next[i]; if(pass==0?s.isEmpty():!s.isEmpty()) continue;
                    if(!s.isEmpty() && !ItemStack.isSameItemSameComponents(s,source)) continue;
                    if(!c.canPlaceItem(i,source)) continue;
                    int n=Math.min(Math.min(wanted-moved,source.getCount()),Math.min(64,Math.min(c.getMaxStackSize(),source.getMaxStackSize()))-s.getCount());
                    if(n<=0) continue;
                    next[i]=source.copyWithCount(s.getCount()+n); source.shrink(n); moved+=n;
                }
            }
            if(moved==0) return Result.rejected("container_full","nothing transferable");
        }
        for(BlockPos part:callbackPositions) {
            if(!FabricContainerEvents.TRANSFER.invoker().allow(actor(),part)) return interrupted("protected transfer");
            if(!containerUnchanged(a,p,original,originalCargo,originalItems,active)) return interrupted("container changed during transfer");
        }
        if(!containerUnchanged(a,p,original,originalCargo,originalItems,active)) return interrupted("container changed");
        c=containerAccess(p).contents();
        // The final policy/snapshot pass is callback-capable, just like OPEN/TRANSFER.
        if(!active.getAsBoolean()) return interrupted("cancelled during validation");
        for(BlockPos part:original.positions()) {
            gate=runtime.subzones.fence(this,part); if(gate!=null)return interrupted(gate);
        }
        for(int i=0;i<next.length;i++) c.setItem(i,next[i]); c.setChanged(); cargo.write(nextCargo);
        rememberContainer(original.positions(),c);
        Map<String,Object> evidence=new LinkedHashMap<>(); evidence.put("item",requested); evidence.put("count",moved); evidence.put("held",held());
        return new Result("done",take?"taken":"stored","",evidence);
    }
    private boolean eligible(net.minecraft.world.entity.item.ItemEntity item, ServerPlayer player) {
        var position=item.position();var world=item.level();ItemStack stack=item.getItem().copy();
        UUID target=((com.softmax.craftmax.adapter.fabric.mixin.ItemEntityAccessor)item).craftmax$target();
        return player!=null && world==level() && item.isAlive() && !item.hasPickUpDelay() && (target==null || target.equals(player.getUUID()))
            && claimed(item.blockPosition()) && visible(position,null,8)
            && dropUnchanged(item,world,position,target,stack);
    }
    private static boolean dropUnchanged(net.minecraft.world.entity.item.ItemEntity item,net.minecraft.world.level.Level world,
            net.minecraft.world.phys.Vec3 position,UUID target,ItemStack stack) {
        return item.isAlive() && !item.hasPickUpDelay() && item.level()==world && item.position().equals(position)
            && Objects.equals(target,((com.softmax.craftmax.adapter.fabric.mixin.ItemEntityAccessor)item).craftmax$target())
            && ItemStack.matches(stack,item.getItem());
    }
    private Result pickup(BooleanSupplier active) {
        var originPosition=entity.position();var originLevel=level();
        ServerPlayer player=actor(); ItemStack[] before=cargo.snapshot(), next=cargo.snapshot(); ItemStack exemplar=ItemStack.EMPTY;
        var candidates=level().getEntitiesOfClass(net.minecraft.world.entity.item.ItemEntity.class,entity.getBoundingBox().inflate(8))
            .stream().sorted(Comparator.comparing(e->e.getUUID().toString())).toList();
        var selected=new ArrayList<net.minecraft.world.entity.item.ItemEntity>(); var originals=new ArrayList<ItemStack>(); var amounts=new ArrayList<Integer>();
        var positions=new ArrayList<net.minecraft.world.phys.Vec3>();var targets=new ArrayList<UUID>();
        int moved=0;
        for(var item:candidates) {
            if(!eligible(item,player)) continue;
            ItemStack stack=item.getItem();
            if(!exemplar.isEmpty() && !ItemStack.isSameItemSameComponents(exemplar,stack)) continue;
            int n=FabricCargo.insert(next,stack,Math.min(stack.getCount(),64-moved)); if(n<=0) continue;
            if(exemplar.isEmpty()) exemplar=stack.copy();
            selected.add(item); originals.add(stack.copy()); positions.add(item.position());
            targets.add(((com.softmax.craftmax.adapter.fabric.mixin.ItemEntityAccessor)item).craftmax$target());
            amounts.add(n); moved+=n; if(moved==64) break;
        }
        if(moved==0) return Result.rejected("no_item","nothing eligible");
        for(var item:selected) if(!FabricContainerEvents.PICKUP.invoker().allow(player,item)) return interrupted("protected pickup");
        if(!active.getAsBoolean() || workRefusal()!=null || actor()!=player || !cargo.matches(before)
            || !claimed(entity.blockPosition())) return interrupted("pickup custody changed");
        for(int i=0;i<selected.size();i++) if(!eligible(selected.get(i),player) || !ItemStack.matches(originals.get(i),selected.get(i).getItem())) return interrupted("drop changed");
        if(!active.getAsBoolean() || actor()!=player || !cargo.matches(before)) return interrupted("pickup custody changed during validation");
        // No more host callbacks after this pass: a later candidate's claim hook
        // can mutate an earlier candidate, so recheck every captured native drop.
        if(level()!=originLevel || !entity.position().equals(originPosition)) return interrupted("body moved during validation");
        for(int i=0;i<selected.size();i++) if(!dropUnchanged(selected.get(i),originLevel,positions.get(i),targets.get(i),originals.get(i))) return interrupted("drop changed during validation");
        for(int i=0;i<selected.size();i++) {
            ItemStack rest=originals.get(i).copyWithCount(originals.get(i).getCount()-amounts.get(i));
            // discard synchronously invokes Fabric ENTITY_UNLOAD listeners. Clearing
            // the native stack defers vanilla removal until the next entity tick,
            // after all drops and cargo have committed without host callbacks.
            selected.get(i).setItem(rest);
        }
        cargo.write(next);
        Map<String,Object> evidence=new LinkedHashMap<>(); evidence.put("item",itemId(exemplar)); evidence.put("count",moved); evidence.put("held",held());
        return new Result("done","picked_up","",evidence);
    }
}
