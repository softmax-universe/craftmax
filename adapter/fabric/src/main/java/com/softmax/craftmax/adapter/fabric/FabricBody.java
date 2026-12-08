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
import net.minecraft.world.entity.animal.allay.Allay;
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

/** Native Allay world ports; all callers are fenced by the server-thread runtime. */
final class FabricBody implements BodyPort, BlockWork.Port, ContainerWork.Port {
    static final Set<String> SIMPLE = Set.of("dirt", "stone", "cobblestone", "grass_block", "oak_log", "oak_planks", "glass",
        "diamond_block", "gold_block", "iron_block", "emerald_block", "deepslate", "netherrack");
    final FabricRuntime runtime;
    final FabricState.Helper helper;
    final Allay entity;
    final TaskRunner runner;
    final StateCadence cadence = new StateCadence(System::nanoTime);
    RegionSelection.Point corner;
    RegionSelection.Box region;
    void clearSelection() {corner=null;region=null;}
    FabricBody(FabricRuntime runtime, FabricState.Helper helper, Allay entity) {
        this.runtime = runtime; this.helper = helper; this.entity = entity;
        runner = new TaskRunner(this, () -> System.nanoTime() / 1_000_000, (task, pos) -> runtime.emit("mc.stuck", this, Map.of("task", task, "pos", pos, "reason", "no_progress")));
        configure();
    }
    void configure() {
        entity.addTag("craftmax.helper"); entity.setNoAi(true); entity.setNoGravity(true);
        entity.setCanPickUpLoot(false); entity.setPersistenceRequired(); entity.setPermanentlyInvulnerable(true); entity.setSilent(true);
        entity.setCustomName(net.minecraft.network.chat.Component.literal("[AI] " + helper.name())); entity.setCustomNameVisible(true);
        entity.getNavigation().stop(); entity.setDeltaMovement(net.minecraft.world.phys.Vec3.ZERO);
    }
    ServerLevel level() { return (ServerLevel)entity.level(); }
    String dimension() { return level().dimension().identifier().toString(); }
    ServerPlayer owner() {
        ServerPlayer p = runtime.server.getPlayerList().getPlayer(helper.owner());
        return p != null && p.level() == level() ? p : null;
    }
    @Override public Vec3 position() { return new Vec3(entity.getX(), entity.getY(), entity.getZ()); }
    @Override public String ownerId() { return runtime.state.playerId(helper.owner()); }
    @Override public Vec3 ownerPosition() { ServerPlayer p = owner(); return p == null ? null : new Vec3(p.getX(), p.getY(), p.getZ()); }
    @Override public String workRefusal() {
        if (entity.isRemoved() || !entity.isAlive()) return "body_gone";
        if (runtime.connection == null || !runtime.endpoint.connected(runtime.connection)) return "disconnected";
        if (runtime.state.kills.killed(helper.id()) || !runtime.audit.healthy() || !runtime.healthy) return "killed";
        if (!runtime.state.opening.allows(helper.owner())) return "switched_off";
        if (owner() == null) return "owner_away";
        return null;
    }
    boolean claimed(BlockPos pos) {
        return runtime.state.claimed(helper.owner(), dimension(), pos.getX(), pos.getZ()) && level().isInWorldBounds(pos)
            && level().hasChunkAt(pos) && level().getWorldBorder().isWithinBounds(pos);
    }
    @Override public boolean claimedBlock(AreaWork.Cell c) { return claimed(new BlockPos(c.x(), c.y(), c.z())); }
    @Override public boolean canRoam(Vec3 to) {
        FabricState.Claim c=runtime.state.claims.get(helper.owner());
        if(to==null || c==null || !c.dimension().equals(dimension())) return false;
        int margin=owner()==null?0:16;
        BlockPos p=BlockPos.containing(to.x(),to.y(),to.z());
        return to.x()>=c.x()-8-margin && to.x()<c.x()+8+margin && to.z()>=c.z()-8-margin && to.z()<c.z()+8+margin
            && level().isInWorldBounds(p) && level().hasChunkAt(p) && level().getWorldBorder().isWithinBounds(p);
    }
    @Override public boolean blocked(Vec3 at) {
        if (!canRoam(at)) return true;
        return !level().noCollision(entity, entity.getBoundingBox().move(at.x()-entity.getX(), at.y()-entity.getY(), at.z()-entity.getZ()));
    }
    @Override public void move(Vec3 to) {
        runtime.assertThread();
        if (workRefusal() == null && !blocked(to)) entity.snapTo(to.x(), to.y(), to.z());
    }
    @Override public BlockWork.Port blocks() { return this; }
    @Override public ContainerWork.Port containers() { return this; }
    @Override public void stopNavigation() { entity.getNavigation().stop(); entity.setDeltaMovement(net.minecraft.world.phys.Vec3.ZERO); }
    static BlockPos at(Action a) { return new BlockPos(((Number)a.args().get("x")).intValue(), ((Number)a.args().get("y")).intValue(), ((Number)a.args().get("z")).intValue()); }
    static Map<String,Object> pos(BlockPos p) { return Map.of("x",p.getX(),"y",p.getY(),"z",p.getZ()); }
    static String blockId(BlockState s) { return BuiltInRegistries.BLOCK.getKey(s.getBlock()).toString(); }
    static String itemId(ItemStack s) { return BuiltInRegistries.ITEM.getKey(s.getItem()).toString(); }
    ItemStack hand() { return entity.getItemBySlot(EquipmentSlot.MAINHAND); }
    void hand(ItemStack next) { entity.setItemSlot(EquipmentSlot.MAINHAND, next); }
    Map<String,Object> held() { ItemStack h = hand(); return h.isEmpty() ? null : Map.of("item", itemId(h), "count", h.getCount()); }
    List<Map<String,Object>> inventory() { Map<String,Object> h = held(); return h == null ? List.of() : List.of(h); }
    boolean visible(net.minecraft.world.phys.Vec3 to, BlockPos target, double radius) {
        if (entity.position().distanceToSqr(to) > radius*radius || entity.getEyePosition().distanceToSqr(to) > radius*radius) return false;
        BlockHitResult hit = level().clip(new ClipContext(entity.getEyePosition(), to, ClipContext.Block.COLLIDER, ClipContext.Fluid.ANY, entity));
        return hit.getType() == HitResult.Type.MISS || target != null && target.equals(hit.getBlockPos());
    }
    boolean nativeInteraction(BlockPos p) {
        ServerPlayer player = owner();
        // Fabric callbacks supplement, not replace, vanilla spawn protection.
        return player != null && (player.gameMode()==net.minecraft.world.level.GameType.SURVIVAL || player.gameMode()==net.minecraft.world.level.GameType.CREATIVE)
            && level().mayInteract(player, p);
    }
    String access(BlockPos p) {
        String policy = workRefusal(); if (policy != null) return policy;
        if (!claimed(p) || !nativeInteraction(p)) return "not_in_claim";
        return visible(net.minecraft.world.phys.Vec3.atCenterOf(p), p, 4) ? null : "out_of_reach";
    }
    static boolean simple(BlockState s) { Identifier id = BuiltInRegistries.BLOCK.getKey(s.getBlock()); return id.getNamespace().equals("minecraft") && SIMPLE.contains(id.getPath()); }
    static Block requested(Action a) {
        Identifier id = Identifier.tryParse((String)a.args().get("block"));
        return id == null ? Blocks.AIR : BuiltInRegistries.BLOCK.getValue(id);
    }
    BlockPos support(Action a) {
        BlockPos p = at(a);
        List<Direction> directions = switch ((String)a.args().getOrDefault("face", "side")) {
            case "top" -> List.of(Direction.DOWN); case "bottom" -> List.of(Direction.UP);
            case "north" -> List.of(Direction.SOUTH); case "south" -> List.of(Direction.NORTH);
            case "east" -> List.of(Direction.WEST); case "west" -> List.of(Direction.EAST);
            default -> List.of(Direction.values());
        };
        for (Direction d : directions) {
            BlockPos s = p.relative(d);
            if (claimed(s) && level().getBlockState(s).isFaceSturdy(level(), s, d.getOpposite())) return s;
        }
        return null;
    }
    @Override public String observeCheck(Action a) { return access(at(a)); }
    @Override public String block(Action a) { return claimed(at(a)) ? blockId(level().getBlockState(at(a))) : "minecraft:air"; }
    @Override public String snapshot(Action a) { return claimed(at(a)) ? level().getBlockState(at(a)).toString() : "unclaimed"; }
    @Override public String check(Action a, String original) {
        BlockPos p = at(a); String refusal = access(p); if (refusal != null) return refusal;
        BlockState current = level().getBlockState(p);
        if (original != null && !current.toString().equals(original)) return "target_changed";
        if (a.op().equals("mc.dig")) {
            if (a.args().containsKey("expectedBlock") && !a.args().get("expectedBlock").equals(blockId(current))) return "target_changed";
            if (!simple(current) || current.hasBlockEntity()) return "unbreakable";
            ItemStack item = new ItemStack(current.getBlock());
            if (!hand().isEmpty() && (!ItemStack.isSameItemSameComponents(hand(), item) || hand().getCount() >= Math.min(64, hand().getMaxStackSize()))) return "inventory_full";
        } else {
            Block b = requested(a);
            if (b == null || !simple(b.defaultBlockState()) || hand().isEmpty() || hand().getItem() != b.asItem()) return "no_item";
            if (!current.isAir() || !level().getEntities(entity, new AABB(p)).isEmpty() || entity.getBoundingBox().intersects(new AABB(p))) return "occupied";
            BlockPos supporting = support(a);
            if (supporting == null) return "no_support";
            if (!nativeInteraction(supporting)) return "not_in_claim";
        }
        return null;
    }
    @Override public long breakMillis(Action a) {
        BlockState block=level().getBlockState(at(a));
        return Math.max(1,(long)(block.getDestroySpeed(level(),at(a))*1500*(block.requiresCorrectToolForDrops()?5:1)));
    }
    @Override public void progress(Action a, float fraction) { if (claimed(at(a))) level().destroyBlockProgress(entity.getId(), at(a), fraction <= 0 ? -1 : Math.min(9,(int)(fraction*10))); }
    boolean useAllowed(BlockPos p, Direction face) {
        runtime.protectionCallbackDepth++;
        try {
            return net.fabricmc.fabric.api.event.player.UseBlockCallback.EVENT.invoker().interact(
                owner(), level(), net.minecraft.world.InteractionHand.MAIN_HAND,
                new BlockHitResult(net.minecraft.world.phys.Vec3.atCenterOf(p), face, p, false)) == net.minecraft.world.InteractionResult.PASS;
        } finally {runtime.protectionCallbackDepth--;}
    }
    @Override public Result commit(Action a, String original, BooleanSupplier active) {
        runtime.assertThread(); String gate = check(a, original); if (gate != null) return interrupted(gate);
        if (!active.getAsBoolean()) return interrupted("cancelled");
        BlockPos p = at(a); BlockState before = level().getBlockState(p); ItemStack oldHand = hand().copy();
        boolean dig = a.op().equals("mc.dig");
        // Fabric's player break hook attributes the native protection veto to the owner.
        if (dig && !net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents.BEFORE.invoker().beforeBlockBreak(level(), owner(), p, before, level().getBlockEntity(p))) return interrupted("protected");
        BlockPos supporting = dig ? null : support(a);
        BlockState supportBefore = supporting == null ? null : level().getBlockState(supporting);
        if (!dig && (supporting == null || !useAllowed(supporting, Direction.getApproximateNearest(p.getX()-supporting.getX(), p.getY()-supporting.getY(), p.getZ()-supporting.getZ())))) return interrupted("protected");
        if (!active.getAsBoolean() || check(a, original) != null || !ItemStack.matches(oldHand,hand())
            || !level().getBlockState(p).equals(before)
            || supporting != null && (!nativeInteraction(supporting) || !level().getBlockState(supporting).equals(supportBefore))) return interrupted("world changed during callback");
        BlockState after = dig ? Blocks.AIR.defaultBlockState() : requested(a).defaultBlockState();
        if (!level().setBlock(p, after, Block.UPDATE_CLIENTS)) return interrupted("world refused change");
        ItemStack next = dig ? oldHand.isEmpty() ? new ItemStack(before.getBlock()) : oldHand.copyWithCount(oldHand.getCount()+1) : oldHand.copyWithCount(oldHand.getCount()-1);
        hand(next);
        Map<String,Object> evidence = new LinkedHashMap<>(); evidence.put("changed", List.of(Map.of("pos",pos(p),"from",blockId(before),"to",blockId(after)))); evidence.put("held",held());
        return new Result("done",dig?"broken":"placed","",evidence);
    }
    static Result interrupted(String why) { return new Result("failed","interrupted",why,Map.of()); }
    List<Map<String,Object>> scan(int radius, int max) {
        List<Map<String,Object>> out = new ArrayList<>(); BlockPos origin = entity.blockPosition();
        for (BlockPos p : BlockPos.betweenClosed(origin.offset(-radius,-radius,-radius), origin.offset(radius,radius,radius))) {
            // Observation is bounded by loaded chunks and actual sight, not mutation claims.
            if (!level().isInWorldBounds(p) || !level().hasChunkAt(p) || entity.position().distanceToSqr(net.minecraft.world.phys.Vec3.atCenterOf(p)) > radius*radius) continue;
            BlockState s = level().getBlockState(p);
            if (!s.isAir() && visible(net.minecraft.world.phys.Vec3.atCenterOf(p),p,radius)) out.add(Map.of("pos",pos(p),"block",blockId(s)));
            if (out.size() == max) break;
        }
        return out;
    }
    List<Map<String,Object>> entities() {
        return level().getEntities(entity, entity.getBoundingBox().inflate(16), e -> visible(e.getEyePosition(), null,16))
            .stream().sorted(Comparator.comparing(e -> e.getUUID().toString())).limit(128).map(e -> {
                Map<String,Object> row = new LinkedHashMap<>(); row.put("kind",BuiltInRegistries.ENTITY_TYPE.getKey(e.getType()).toString()); row.put("pos",pos(e.blockPosition()));
                if (e instanceof ServerPlayer p) { row.put("player",runtime.state.playerId(p.getUUID())); row.put("data_class",runtime.state.dataClass(p.getUUID())); }
                return row;
            }).toList();
    }
    @Override public Map<String,Object> query(String what) {
        return switch (what) {
            case "inventory" -> Map.of("what",what,"inventory",inventory());
            case "nearest_blocks" -> Map.of("what",what,"blocks",scan(16,256));
            case "entities" -> Map.of("what",what,"entities",entities());
            case "clear_path" -> Map.of("what",what,"clear",owner()!=null && visible(owner().getEyePosition(),null,16));
            default -> throw new IllegalArgumentException("unknown query");
        };
    }
    Map<String,Object> state() {
        Map<String,Object> result = new LinkedHashMap<>(); result.put("pos",TaskRunner.pos(position())); result.put("hp",entity.getHealth()); result.put("inventory",inventory());
        Map<String,Object> owner = new LinkedHashMap<>(); owner.put("online",owner()!=null); owner.put("away_work","off");
        if(owner()!=null && visible(owner().getEyePosition(),null,16)) owner.put("pos",TaskRunner.pos(ownerPosition()));
        boolean online=owner()!=null;
        owner.put("delegates",List.of()); owner.put("delegation_epoch",runtime.delegationEpoch);
        result.put("owner",owner); result.put("near",online?scan(4,128):List.of()); result.put("scan",online?scan(16,Integer.MAX_VALUE):List.of()); result.put("entities",online?entities():List.of()); result.put("task",runner.activeId()); return result;
    }
    private BaseContainerBlockEntity container(BlockPos p) {
        BlockEntity be = level().getBlockEntity(p);
        if (!(be instanceof ChestBlockEntity || be instanceof BarrelBlockEntity || be instanceof ShulkerBoxBlockEntity)) return null;
        return (BaseContainerBlockEntity)be;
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
            if(!canRoam(position())) return "not_in_claim";
            return !hand().isEmpty() && hand().getCount()>=Math.min(64,hand().getMaxStackSize())?"inventory_full":null;
        }
        BlockPos p=at(a); String gate=access(p); if(gate!=null) return gate;
        List<BlockPos> positions=containerPositions(p);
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
        if(!claimed(p) || !nativeInteraction(p)) return "not_in_claim";
        BaseContainerBlockEntity c = container(p); if(c == null) return "not_a_container";
        // getItem/isEmpty can generate pending loot, even while merely snapshotting.
        // Leave unopened loot containers untouched rather than impersonating a player open.
        if(c instanceof RandomizableContainerBlockEntity random && random.getLootTable()!=null) return "not_in_claim";
        if(c.isLocked() || !c.canOpen(owner())) return "not_in_claim";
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
    @Override public Result commit(Action a, BooleanSupplier active) {
        runtime.assertThread(); String gate = check(a); if(gate != null) return Result.rejected(gate,"container refused");
        if(!active.getAsBoolean()) return interrupted("cancelled");
        if(a.op().equals("mc.pickup")) return pickup(active);
        BlockPos p=at(a); ContainerAccess original=containerAccess(p); Container c=original.contents();
        ItemStack originalHand=hand().copy();
        ItemStack[] originalItems=new ItemStack[c.getContainerSize()];
        for(int i=0;i<originalItems.length;i++) originalItems[i]=c.getItem(i).copy();
        for(BlockPos part:original.positions()) {
            if(!useAllowed(part, Direction.UP)) return Result.rejected("not_in_claim", "protected container");
            if(!active.getAsBoolean() || check(a)!=null || !unchanged(p,original)) return interrupted("container changed during callback");
        }
        for(BlockPos part:original.positions()) {
            if(!FabricContainerEvents.OPEN.invoker().allow(owner(),part)) return interrupted("protected open");
            if(!active.getAsBoolean() || check(a)!=null || !unchanged(p,original)
                || !ItemStack.matches(originalHand,hand()) || !sameContents(containerAccess(p).contents(),originalItems)) return interrupted("container changed during open");
        }
        if(!active.getAsBoolean() || check(a)!=null || !unchanged(p,original)
            || !ItemStack.matches(originalHand,hand()) || !sameContents(containerAccess(p).contents(),originalItems)) return interrupted("container changed during open");
        c=containerAccess(p).contents();
        if(!active.getAsBoolean() || check(a)!=null || !unchanged(p,original)
            || !ItemStack.matches(originalHand,hand()) || !sameContents(c,originalItems)) return interrupted("container changed during callback");
        for(ItemStack item:originalItems) if(item.getCount()>64) return Result.rejected("unsupported","container stack exceeds wire limit");
        if(a.op().equals("mc.view_container")) {
            List<Map<String,Object>> items=new ArrayList<>();
            for(int i=0;i<c.getContainerSize();i++) { ItemStack s=c.getItem(i); if(!s.isEmpty()) items.add(Map.of("slot",i,"item",itemId(s),"count",s.getCount())); }
            return new Result("done","container_viewed","",Map.of("items",items));
        }
        boolean take=a.op().equals("mc.take"); String requested=(String)a.args().get("item");
        int wanted=(int)Math.min(64,((Number)a.args().get("count")).doubleValue());
        ItemStack nextHand=hand().copy(); ItemStack[] next=new ItemStack[c.getContainerSize()];
        for(int i=0;i<next.length;i++) next[i]=c.getItem(i).copy();
        ItemStack exemplar=take?ItemStack.EMPTY:nextHand.copy(); int moved=0;
        if(!take && (nextHand.isEmpty() || !itemId(nextHand).equals(requested))) return Result.rejected("no_item","not held");
        if(!take && original.parts().getFirst() instanceof ShulkerBoxBlockEntity && !nextHand.getItem().canFitInsideContainerItems()) return Result.rejected("container_full","nested container refused");
        if(take) {
            boolean found=false;
            for(int i=0;i<next.length && moved<wanted;i++) {
                ItemStack s=next[i]; if(s.isEmpty() || !itemId(s).equals(requested)) continue;
                found=true; if(!nextHand.isEmpty() && !ItemStack.isSameItemSameComponents(nextHand,s)) continue;
                int room=nextHand.isEmpty()?Math.min(64,s.getMaxStackSize()):Math.min(64,nextHand.getMaxStackSize())-nextHand.getCount();
                int n=Math.min(Math.min(room,s.getCount()),wanted-moved); if(n<=0) continue;
                exemplar=s.copy(); nextHand=nextHand.isEmpty()?s.copyWithCount(n):nextHand.copyWithCount(nextHand.getCount()+n); s.shrink(n); moved+=n;
            }
            if(moved==0) return Result.rejected(found?"inventory_full":"no_item","nothing transferable");
        } else {
            for(int pass=0;pass<2;pass++) for(int i=0;i<next.length && moved<Math.min(wanted,hand().getCount());i++) {
                ItemStack s=next[i]; if(pass==0?s.isEmpty():!s.isEmpty()) continue;
                if(!s.isEmpty() && !ItemStack.isSameItemSameComponents(s,nextHand)) continue;
                if(!c.canPlaceItem(i,nextHand)) continue;
                int n=Math.min(Math.min(wanted-moved,hand().getCount()-moved),Math.min(64,Math.min(c.getMaxStackSize(),nextHand.getMaxStackSize()))-s.getCount());
                if(n<=0) continue;
                next[i]=nextHand.copyWithCount(s.getCount()+n); moved+=n;
            }
            if(moved==0) return Result.rejected("container_full","nothing transferable");
            nextHand.shrink(moved);
        }
        for(BlockPos part:original.positions()) {
            if(!FabricContainerEvents.TRANSFER.invoker().allow(owner(),part)) return interrupted("protected transfer");
            if(!active.getAsBoolean() || check(a)!=null || !unchanged(p,original) || !ItemStack.matches(originalHand,hand())
                || !sameContents(containerAccess(p).contents(),originalItems)) return interrupted("container changed during transfer");
        }
        if(!active.getAsBoolean() || check(a)!=null || !unchanged(p,original) || !ItemStack.matches(originalHand,hand())
            || !sameContents(containerAccess(p).contents(),originalItems)) return interrupted("container changed");
        c=containerAccess(p).contents();
        for(int i=0;i<next.length;i++) c.setItem(i,next[i]); c.setChanged(); hand(nextHand);
        Map<String,Object> evidence=new LinkedHashMap<>(); evidence.put("item",itemId(exemplar)); evidence.put("count",moved); evidence.put("held",held());
        return new Result("done",take?"taken":"stored","",evidence);
    }
    private boolean eligible(net.minecraft.world.entity.item.ItemEntity item, ServerPlayer player) {
        UUID target=((com.softmax.craftmax.adapter.fabric.mixin.ItemEntityAccessor)item).craftmax$target();
        return item.isAlive() && !item.hasPickUpDelay() && (target==null || target.equals(player.getUUID()))
            && claimed(item.blockPosition()) && visible(item.position(),null,8);
    }
    private Result pickup(BooleanSupplier active) {
        ServerPlayer player=owner(); ItemStack before=hand().copy(), next=before.copy(), exemplar=ItemStack.EMPTY;
        var candidates=level().getEntitiesOfClass(net.minecraft.world.entity.item.ItemEntity.class,entity.getBoundingBox().inflate(8))
            .stream().sorted(Comparator.comparing(e->e.getUUID().toString())).toList();
        var selected=new ArrayList<net.minecraft.world.entity.item.ItemEntity>(); var originals=new ArrayList<ItemStack>(); var amounts=new ArrayList<Integer>();
        int moved=0;
        for(var item:candidates) {
            if(!eligible(item,player)) continue;
            ItemStack stack=item.getItem();
            if(!next.isEmpty() && !ItemStack.isSameItemSameComponents(next,stack)) continue;
            int room=(next.isEmpty()?Math.min(64,stack.getMaxStackSize()):Math.min(64,next.getMaxStackSize())-next.getCount());
            int n=Math.min(room,Math.min(stack.getCount(),64-moved)); if(n<=0) continue;
            if(exemplar.isEmpty()) exemplar=stack.copy();
            next=next.isEmpty()?stack.copyWithCount(n):next.copyWithCount(next.getCount()+n);
            selected.add(item); originals.add(stack.copy()); amounts.add(n); moved+=n; if(moved==64) break;
        }
        if(moved==0) return Result.rejected("no_item","nothing eligible");
        for(var item:selected) if(!FabricContainerEvents.PICKUP.invoker().allow(player,item)) return interrupted("protected pickup");
        if(!active.getAsBoolean() || workRefusal()!=null || owner()!=player || !ItemStack.matches(before,hand())) return interrupted("pickup custody changed");
        for(int i=0;i<selected.size();i++) if(!eligible(selected.get(i),player) || !ItemStack.matches(originals.get(i),selected.get(i).getItem())) return interrupted("drop changed");
        for(int i=0;i<selected.size();i++) {
            ItemStack rest=originals.get(i).copyWithCount(originals.get(i).getCount()-amounts.get(i));
            if(rest.isEmpty()) selected.get(i).discard(); else selected.get(i).setItem(rest);
        }
        hand(next);
        return new Result("done","picked_up","",Map.of("item",itemId(exemplar),"count",moved,"held",held()));
    }
}
