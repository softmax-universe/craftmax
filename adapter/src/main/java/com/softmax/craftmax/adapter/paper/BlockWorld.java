package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.function.*;
import org.bukkit.*;
import org.bukkit.block.*;
import org.bukkit.entity.*;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.block.BlockPlaceEvent;
import com.softmax.craftmax.adapter.core.Provenance;
import com.softmax.craftmax.adapter.core.Action;
import java.util.Comparator;
import org.bukkit.util.Vector;
import org.bukkit.inventory.*;
import org.bukkit.util.*;

/** Server-thread world port. Only this platform layer knows blocks, rays or equipment. */
final class BlockWorld implements BlockWork.Port, SurvivalWork.Port {
    private static final int SCAN_RADIUS = 16;
    private static final int QUERY_LIMIT = 256;
    private static final int RECENT_TARGET_LIMIT = 32;
    private static final List<BlockFace> FACES = List.of(
        BlockFace.DOWN, BlockFace.UP, BlockFace.NORTH, BlockFace.SOUTH, BlockFace.EAST, BlockFace.WEST);
    private final Set<Location> recentTargets = new LinkedHashSet<>();
    private InteractWorld blockInteractions;
    private final AdapterPlugin plugin;
    private final Mob entity;
    private final HelperInventory inventory;
    private final Supplier<Player> owner;
    private final Predicate<Location> claimed;
    private final Function<UUID, String> playerId;
    private final Function<UUID, String> dataClass;
    private final ServerEvidence evidence;
    private final Supplier<AuditEvents.Binding> binding;
    private final FixtureTerrain terrain;
    private final FixtureTerrain.Port terrainPort;
    private final java.util.function.Consumer<RuntimeException> terrainFailure;
    private final ProvenanceLedger provenance;
    private final String bodyId;
    BlockWorld(AdapterPlugin plugin, Mob entity, HelperInventory inventory, Supplier<Player> owner,
               Predicate<Location> claimed, Function<UUID, String> playerId, Function<UUID, String> dataClass,
               FixtureTerrain terrain, FixtureTerrain.Port terrainPort, java.util.function.Consumer<RuntimeException> terrainFailure) {
        this(plugin, entity, inventory, owner, claimed, playerId, dataClass, terrain, terrainPort, terrainFailure, null, () -> null, null, null);
    }
    BlockWorld(AdapterPlugin plugin, Mob entity, HelperInventory inventory, Supplier<Player> owner,
               Predicate<Location> claimed, Function<UUID, String> playerId, Function<UUID, String> dataClass,
               FixtureTerrain terrain, FixtureTerrain.Port terrainPort, java.util.function.Consumer<RuntimeException> terrainFailure,
               ProvenanceLedger provenance, String bodyId) {
        this(plugin, entity, inventory, owner, claimed, playerId, dataClass, terrain, terrainPort, terrainFailure, null, () -> null, provenance, bodyId);
    }
    BlockWorld(AdapterPlugin plugin, Mob entity, HelperInventory inventory, Supplier<Player> owner,
               Predicate<Location> claimed, Function<UUID, String> playerId, Function<UUID, String> dataClass,
               FixtureTerrain terrain, FixtureTerrain.Port terrainPort, java.util.function.Consumer<RuntimeException> terrainFailure,
               ServerEvidence evidence, Supplier<AuditEvents.Binding> binding, ProvenanceLedger provenance, String bodyId) {
        this.evidence = evidence; this.binding = binding;
        this.provenance=provenance; this.bodyId=bodyId;
        this.plugin=plugin; this.entity=entity; this.inventory=inventory; this.owner=owner; this.claimed=claimed; this.playerId=playerId; this.dataClass=dataClass;
        this.terrain=terrain; this.terrainPort=terrainPort; this.terrainFailure=terrainFailure;
        combat=new HelperCombat(plugin,entity,inventory,owner,claimed,this::visible);
        interactions=new HelperInteractions(entity,inventory,owner,claimed,
            b->entity.getLocation().distanceSquared(b.getLocation().add(.5,.5,.5))<=reach()*reach() && survivalVisible(b,reach()));
    }
    private final HelperCombat combat;
    private final HelperInteractions interactions;
    private Block at(Action a) {
        return entity.getWorld().getBlockAt(((Number)a.args().get("x")).intValue(),
            ((Number)a.args().get("y")).intValue(), ((Number)a.args().get("z")).intValue());
    }
    private boolean validHeight(Action a) {
        int y=((Number)a.args().get("y")).intValue();
        return y>=entity.getWorld().getMinHeight() && y<entity.getWorld().getMaxHeight();
    }
    public String block(Action a) { return validHeight(a) ? at(a).getType().getKey().toString() : "minecraft:air"; }
    public String snapshot(Action a) { return validHeight(a) ? at(a).getBlockData().getAsString() : "minecraft:air"; }
    private ItemStack hand() { return entity.getEquipment().getItemInMainHand(); }
    private Map<String,Object> held() {
        ItemStack h=hand(); return h.getType().isAir() ? null : Map.of("item",h.getType().getKey().toString(),"count",h.getAmount());
    }
    List<Map<String,Object>> inventory() { return inventory.wire(); }
    private boolean visible(Location to, Block target, double radius) {
        return visibleFrom(entity.getEyeLocation(), to, target, radius);
    }
    private boolean visibleFrom(Location eye, Location to, Block target, double radius) {
        if (!eye.getWorld().equals(to.getWorld()) || eye.distanceSquared(to)>radius*radius) return false;
        Vector delta=to.toVector().subtract(eye.toVector()); double d=delta.length();
        if (d<0.001) return true;
        RayTraceResult hit=eye.getWorld().rayTraceBlocks(eye,delta.normalize(),d,FluidCollisionMode.ALWAYS,false);
        return hit==null || (target!=null && target.equals(hit.getHitBlock()));
    }
    boolean visible(Entity e) {
        Location at=e instanceof LivingEntity living ? living.getEyeLocation() : e.getLocation().add(0,e.getHeight()/2,0);
        return visible(at,null,16);
    }
    private boolean creative() { return plugin.getConfig().getBoolean("creative-helper", false); }
    public boolean creativeClear() { return creative(); }
    /** Host opt-in: break like a survival player (SurvivalBreak) instead of the fixed allowlist. Placement is unchanged. */
    private boolean survivalBreaking() { return !creative() && plugin.getConfig().getBoolean("survival-breaking", false); }
    static org.bukkit.block.data.BlockData orientedData(Material material, Action a) {
        org.bukkit.block.data.BlockData data = material.createBlockData();
        String face = String.valueOf(a.args().getOrDefault("face", ""));
        if (data instanceof org.bukkit.block.data.Directional dir) {
            BlockFace bf = switch (face) {
                case "north" -> BlockFace.NORTH; case "south" -> BlockFace.SOUTH;
                case "east" -> BlockFace.EAST; case "west" -> BlockFace.WEST;
                case "top" -> BlockFace.UP; case "bottom" -> BlockFace.DOWN;
                default -> null;
            };
            if (bf != null && dir.getFaces().contains(bf)) dir.setFacing(bf);
        } else if (data instanceof org.bukkit.block.data.Orientable orient) {
            Axis axis = switch (face) {
                case "north", "south" -> Axis.Z;
                case "east", "west" -> Axis.X;
                case "top", "bottom" -> Axis.Y;
                default -> null;
            };
            if (axis != null && orient.getAxes().contains(axis)) orient.setAxis(axis);
        } else if (data instanceof org.bukkit.block.data.type.Slab slab) {
            if (face.equals("top")) slab.setType(org.bukkit.block.data.type.Slab.Type.TOP);
            else if (face.equals("bottom")) slab.setType(org.bukkit.block.data.type.Slab.Type.BOTTOM);
        }
        if (!a.args().containsKey("state")) return data;
        Object raw = a.args().get("state");
        if (!(raw instanceof String state) || state.isEmpty() || state.length() > 512)
            throw new IllegalArgumentException("invalid block state");
        if (state.startsWith("[")) state = material.getKey() + state;
        // Bukkit owns the vocabulary; reject duplicate assignments explicitly.
        int start = state.indexOf('[');
        if (start >= 0) {
            if (!state.endsWith("]")) throw new IllegalArgumentException("invalid block state");
            Set<String> keys = new HashSet<>();
            String properties = state.substring(start + 1, state.length() - 1);
            if (!properties.isEmpty()) for (String property : properties.split(",", -1)) {
                String[] pair = property.split("=", -1);
                if (pair.length != 2 || pair[0].isEmpty() || pair[1].isEmpty() || !keys.add(pair[0]))
                    throw new IllegalArgumentException("invalid block state property");
            }
        }
        var explicit = Bukkit.createBlockData(state);
        if (explicit.getMaterial() != material) throw new IllegalArgumentException("state material differs from block");
        // Explicit properties win; omitted properties retain legacy face orientation.
        return data.merge(explicit);
    }
    private double reach() { return Math.max(0.1,Math.min(4,plugin.getConfig().getDouble("reach",4))); }
    private Block support(Action a, Block b) {
        String face=(String)a.args().getOrDefault("face","side");
        List<BlockFace> faces=switch(face) {
            case "top" -> List.of(BlockFace.DOWN); case "bottom" -> List.of(BlockFace.UP);
            case "north" -> List.of(BlockFace.SOUTH); case "south" -> List.of(BlockFace.NORTH);
            case "east" -> List.of(BlockFace.WEST); case "west" -> List.of(BlockFace.EAST);
            default -> List.of(BlockFace.DOWN,BlockFace.UP,BlockFace.NORTH,BlockFace.SOUTH,BlockFace.EAST,BlockFace.WEST);
        };
        for (BlockFace f:faces) if(b.getRelative(f).getType().isSolid()) return b.getRelative(f);
        return null;
    }
    // The reference's one-stack subset transports the plain block item, not tool loot.
    // Exclude tile entities, multi-block/gravity/stateful mechanics: no hidden storage may be destroyed.
    private boolean simple(Material m) {
        return Set.of(Material.DIRT,Material.STONE,Material.COBBLESTONE,Material.GRASS_BLOCK,
            Material.OAK_LOG,Material.SPRUCE_LOG,Material.BIRCH_LOG,Material.JUNGLE_LOG,
            Material.ACACIA_LOG,Material.DARK_OAK_LOG,Material.CHERRY_LOG,
            Material.OAK_PLANKS,Material.GLASS,Material.DIAMOND_BLOCK,Material.GOLD_BLOCK,
            Material.IRON_BLOCK,Material.EMERALD_BLOCK,Material.DEEPSLATE,Material.NETHERRACK).contains(m);
    }
    public boolean clearAir(Action a) {
        if (!validHeight(a)) return false;
        World world=entity.getWorld();
        int x=((Number)a.args().get("x")).intValue(),y=((Number)a.args().get("y")).intValue(),z=((Number)a.args().get("z")).intValue();
        // Authorization and loadedness precede getBlockAt: this optimization must
        // neither inspect foreign claims nor generate/load distant empty chunks.
        if (!claimed.test(new Location(world,x,y,z)) || !world.isChunkLoaded(x>>4,z>>4)) return false;
        Player p=owner.get();
        if (p==null ? plugin.getConfig().getBoolean("require-owner-online",true) : !p.getWorld().equals(world)) return false;
        Material type=world.getBlockAt(x,y,z).getType();
        return type==Material.AIR || type==Material.CAVE_AIR || type==Material.VOID_AIR;
    }
    public String observeCheck(Action a) {
        Location feet=entity.getLocation();
        return observeCheckFrom(a, new Vec3(feet.getX(),feet.getY(),feet.getZ()));
    }
    public String observeCheckFrom(Action a, Vec3 feet) {
        String access = LiveAccess.block(entity, a, claimed);
        if (access != null) return access;
        Location pose=new Location(entity.getWorld(),feet.x(),feet.y(),feet.z());
        Location target=new Location(entity.getWorld(),((Number)a.args().get("x")).intValue(),
            ((Number)a.args().get("y")).intValue(),((Number)a.args().get("z")).intValue());
        if(!claimed.test(target)) return "not_in_claim";
        Location center=target.clone().add(.5,.5,.5);
        if(pose.distanceSquared(center)>reach()*reach()) return "out_of_reach";
        Block b=at(a);
        if(!visibleFrom(pose.clone().add(0,entity.getEyeHeight(),0),center,b,reach())) return "out_of_reach";
        Player p=owner.get();
        if (!plugin.getConfig().getBoolean("require-owner-online", true) && p == null) return null;
        return p==null || !p.getWorld().equals(entity.getWorld()) ? "no_owner_online" : null;
    }
    // A restrictive reference-adapter guard, not a hidden-block observation.
    // check() runs at admission, each dig tick and again AFTER protection callbacks
    // on the server thread, immediately before mutation. Multi-view clients cannot
    // make this atomic safety decision from stale ray-visible scans alone.
    static boolean protectedLog(Block block) {
        if (!block.getType().name().endsWith("_LOG")) return false;
        for (BlockFace face : FACES) {
            String name = block.getRelative(face).getType().name();
            if (name.matches(".*(_PLANKS|_SLAB|_STAIRS|_DOOR|_TRAPDOOR|TORCH|GLASS(_PANE)?)$")
                || name.matches(".*(WATER|LAVA|CHEST|BARREL|SHULKER|HOPPER|FURNACE).*")) return true;
        }
        return false;
    }
    private String ownerPlayerId() { Player p=owner.get(); return p==null ? null : playerId.apply(p.getUniqueId()); }
    /** A block a human other than the owner placed is never damaged by a helper, even inside the claim. */
    boolean griefs(Block b) {
        return provenance!=null && !b.isEmpty() && Provenance.protectedFrom(provenance.by(b),ownerPlayerId());
    }
    private void record(Block b,boolean dig) {
        if(provenance==null) return;
        if(dig) provenance.cleared(b);
        else { String o=ownerPlayerId(); if(o!=null && bodyId!=null) provenance.placedByHelper(b,bodyId,o); }
    }
    private void callEvent(org.bukkit.event.Event event) {
        if(provenance!=null) provenance.fire(event); else Bukkit.getPluginManager().callEvent(event);
    }
    public String check(Action a,String original) {
        if (a.op().equals("mc.place") && a.args().containsKey("orient")) return "unsupported";
        if (a.op().equals("mc.place") && !"replace_air".equals(a.args().getOrDefault("mode", "replace_air"))) return "unsupported";
        String access = LiveAccess.block(entity, a, claimed);
        if (access != null) return access;
        Block b=at(a); Location center=b.getLocation().add(.5,.5,.5);
        if(!claimed.test(b.getLocation())) return "not_in_claim";
        if(entity.getLocation().distanceSquared(center)>reach()*reach() || !visible(center,b,reach())) return "out_of_reach";
        if(a.op().equals("mc.dig") && griefs(b)) return "protected";
        if(original!=null && !snapshot(a).equals(original)) return "target_changed";
        if(a.args().containsKey("expectedBlock") && !a.args().get("expectedBlock").equals(block(a))) return "target_changed";
        ItemStack h=hand();
        boolean creativeMode = creative();
        if(a.op().equals("mc.dig")) {
            if(creativeMode) {
                if(b.getType().isAir() || b.getType()==Material.BEDROCK || b.getState() instanceof TileState) return "unbreakable";
            } else if(survivalBreaking()) {
                // Drops are rolled once, at commit; whether they fit is decided there.
                if(!SurvivalBreak.breakable(b)) return "unbreakable";
            } else {
                if(!simple(b.getType()) || protectedLog(b)) return "unbreakable";
                if(HelperInventory.receive(inventory.snapshot(),new ItemStack(b.getType()),1)!=1) return "inventory_full";
            }
        } else {
            Material requested=Material.matchMaterial((String)a.args().get("block"));
            if (a.args().containsKey("state")) {
                if (requested == null || !requested.isBlock() || requested.isAir()) return "bad_args";
                try { orientedData(requested, a); }
                catch (IllegalArgumentException e) { return "bad_args"; }
            }
            boolean sapling=requested!=null && Set.of(Material.OAK_SAPLING,Material.SPRUCE_SAPLING,
                Material.BIRCH_SAPLING,Material.JUNGLE_SAPLING,Material.ACACIA_SAPLING,
                Material.DARK_OAK_SAPLING,Material.CHERRY_SAPLING).contains(requested);
            if(creativeMode) {
                if(requested==null || !requested.isBlock() || requested.isAir()) return "no_item";
            } else {
                if(requested==null || (!BuildPalette.allows(requested) && !simple(requested) && !sapling)) return "no_item";
                if(HelperInventory.find(inventory.snapshot(),requested,true)<0) return "no_item";
            }
            if(!b.getType().isAir()) return "occupied";
            if(sapling && (!a.args().getOrDefault("face","top").equals("top") || !Set.of(
                Material.DIRT,Material.GRASS_BLOCK,Material.PODZOL,Material.MOSS_BLOCK,Material.ROOTED_DIRT)
                .contains(b.getRelative(BlockFace.DOWN).getType()))) return "no_support";
            BoundingBox box=new BoundingBox(b.getX(),b.getY(),b.getZ(),b.getX()+1,b.getY()+1,b.getZ()+1);
            if(entity.getWorld().getNearbyEntities(box,e->!(e instanceof org.bukkit.entity.Display) && e.getBoundingBox().overlaps(box)).size()>0) return "occupied";
            if(!creativeMode && support(a,b)==null) return "no_support";
        }
        if(owner.get()==null && plugin.getConfig().getBoolean("require-owner-online", true)) return "no_owner_online";
        return null;
    }
    public long breakMillis(Action a) {
        // Like placement's 1ms duration, this commits on the next server tick.
        // Admission and commit still enforce bedrock/tile, claim and protection gates.
        if(creative()) return 1;
        if(!validHeight(a)) return 1;
        if(survivalBreaking()) return SurvivalBreak.millis(at(a),inventory.snapshot(),plugin.getConfig().getDouble("break-time-multiplier",1));
        Material m=at(a).getType();
        boolean tool=m==Material.STONE || m==Material.COBBLESTONE || m==Material.DEEPSLATE || m==Material.NETHERRACK
            || m==Material.DIAMOND_BLOCK || m==Material.GOLD_BLOCK || m==Material.IRON_BLOCK || m==Material.EMERALD_BLOCK;
        double multiplier=Math.max(.01,plugin.getConfig().getDouble("break-time-multiplier",1));
        return Math.max(1,(long)Math.ceil(m.getHardness()*1500*(tool?5:1)*multiplier));
    }
    public void progress(Action a,float fraction) {
        if(LiveAccess.block(entity, a, claimed) != null) return;
        for(Player p:entity.getWorld().getPlayers())
            if(p.getLocation().distanceSquared(entity.getLocation())<64*64)
                p.sendBlockDamage(at(a).getLocation(),fraction,entity.getEntityId());
    }
    public Result commit(Action a,String original, BooleanSupplier active) {
        if (terrain == null) return commitLocal(a, original, active);
        try { return terrain.commit(a, terrainPort, () -> commitLocal(a, original, active)); }
        catch (RuntimeException e) {
            terrainFailure.accept(e);
            return new Result("failed", "interrupted", "disposable terrain uncertainty; discard run", Map.of());
        }
    }
    private Result commitLocal(Action a,String original, BooleanSupplier active) {
        if (!active.getAsBoolean()) return new Result("failed","interrupted","authority changed",Map.of());
        String refusal=check(a,original);
        if(refusal!=null) return new Result("failed","interrupted",refusal,Map.of());
        Block b=at(a); Player p=owner.get();
        boolean dig=a.op().equals("mc.dig");
        boolean creativeMode = creative();
        ItemStack[] before=inventory.snapshot(); BlockState old=b.getState();
        int cobbleBefore = cobblestone(before);
        Material material=dig ? Material.AIR : Material.matchMaterial((String)a.args().get("block"));
        var placement = dig ? null : (creativeMode || a.args().containsKey("state") ? orientedData(material, a) : material.createBlockData());
        // Survival breaking: the whole post-break inventory (vanilla drops, worn tool), or a refusal before any callback.
        ItemStack[] broken=dig && survivalBreaking() ? SurvivalBreak.proposal(b,before,entity) : null;
        if(dig && survivalBreaking() && broken==null) return Result.rejected("inventory_full","drops do not fit");
        // A waterlogged block leaves its water behind, as it does for a player.
        if(broken!=null && b.getBlockData() instanceof org.bukkit.block.data.Waterlogged wet && wet.isWaterlogged()) material=Material.WATER;
        ItemStack used=dig ? null
            : (creativeMode ? new ItemStack(material, 1) : before[HelperInventory.find(before, material, true)].clone());
        if(p != null) {
            if(dig) {
                BlockBreakEvent event=new BlockBreakEvent(b,p); event.setDropItems(false); event.setExpToDrop(0);
                callEvent(event);
                if(event.isCancelled()) return new Result("failed","interrupted","protection refused",Map.of());
            } else {
                // Normal placement listeners inspect the proposed block during their callback.
                Block against = support(a, b);
                if (against == null) against = b.getRelative(BlockFace.DOWN);
                b.setBlockData(placement, false);
                var proposed=b.getBlockData();
                BlockPlaceEvent event=new BlockPlaceEvent(b,old,against,used,p,true,EquipmentSlot.HAND);
                try { callEvent(event); }
                finally { if(b.getBlockData().equals(proposed)) old.update(true,false); }
                if(event.isCancelled() || !event.canBuild()) return new Result("failed","interrupted","protection refused",Map.of());
            }
        }
        // Protection callbacks can move the owner/body, edit claims, blocks or the hand.
        if (!active.getAsBoolean()) return new Result("failed","interrupted","authority changed",Map.of());
        refusal=check(a,original);
        if(!active.getAsBoolean() || !entity.isValid() || refusal!=null || !Arrays.equals(before,inventory.snapshot())) return new Result("failed","interrupted","world changed during callback",Map.of());
        // Snapshot attribution only after callback/custody fences, before mutation clears the ledger.
        String dugProvenance = dig && provenance != null ? receiptProvenance(provenance.by(b)) : null;
        // Survival breaking updates neighbours, so sand falls and the other half of a door goes too.
        if(dig) b.setType(material,broken!=null);
        else b.setBlockData(placement, false);
        if(broken!=null) inventory.write(broken);
        else if(!creativeMode) {
            if(dig) HelperInventory.receive(before,new ItemStack(old.getType()),1);
            else HelperInventory.remove(before,used,1);
            inventory.write(before);
        }
        if (evidence != null && dig) evidence.mined(binding.get(), b, old.getType(), Math.max(0, cobblestone(inventory.snapshot()) - cobbleBefore));
        else if (evidence != null) evidence.place(binding.get(), b);
        rememberMutation(b); record(b,dig);
        // Vanilla equipment detection ignores count-only differences. Publish the actual
        // hand so the independent client agrees with inventory/state even on 63 -> 64.
        for(Player viewer:entity.getWorld().getPlayers())
            if(viewer.getLocation().distanceSquared(entity.getLocation())<64*64)
                viewer.sendEquipmentChange(entity,EquipmentSlot.HAND,hand());
        Map<String,Object> evidence=new LinkedHashMap<>();
        evidence.put("changed",List.of(Map.of("pos",Map.of("x",b.getX(),"y",b.getY(),"z",b.getZ()),"from",old.getType().getKey().toString(),"to",material.getKey().toString())));
        if (dugProvenance != null) evidence.put("provenance", dugProvenance);
        evidence.put("held",held()); return new Result("done",dig?"broken":"placed","",evidence);
    }
    private String receiptProvenance(String by) {
        if (by == null) return "unknown";
        String ownerId = ownerPlayerId();
        if (ownerId != null && by.equals(Provenance.human(ownerId))) return "owner";
        if (by.startsWith("human:")) return "human";
        if (by.startsWith("helper:"))
            return bodyId != null && ownerId != null && by.equals(Provenance.helper(bodyId, ownerId)) ? "self" : "helper";
        return "unknown";
    }
    private static int cobblestone(ItemStack[] slots) {
        return Arrays.stream(slots).filter(s -> s != null && s.getType() == Material.COBBLESTONE).mapToInt(ItemStack::getAmount).sum();
    }
    void rememberMutation(Block block) {
        Location target = block.getLocation();
        recentTargets.remove(target);
        recentTargets.add(target);
        if (recentTargets.size() > RECENT_TARGET_LIMIT) {
            recentTargets.remove(recentTargets.iterator().next());
        }
    }
    private static boolean scanAir(Material material) {
        return material == Material.AIR || material == Material.CAVE_AIR || material == Material.VOID_AIR;
    }
    private void addVisibleAir(Location eye, Location target, Set<Block> air) {
        World world = eye.getWorld();
        int x = target.getBlockX(), y = target.getBlockY(), z = target.getBlockZ();
        if (!world.equals(target.getWorld()) || y < world.getMinHeight() || y >= world.getMaxHeight()) return;
        Location center = target.clone().add(.5, .5, .5);
        if (eye.distanceSquared(center) > SCAN_RADIUS * SCAN_RADIUS || !world.isChunkLoaded(x >> 4, z >> 4)
            || !visible(center, null, SCAN_RADIUS)) return;
        Block block = world.getBlockAt(x, y, z);
        if (scanAir(block.getType())) air.add(block);
    }
    private List<Map<String,Object>> blocks(boolean near, int max, boolean explicitAir, boolean includeState) {
        Location eye=entity.getEyeLocation(); int radius=near?(int)Math.ceil(reach()):SCAN_RADIUS;
        List<Block> candidates=new ArrayList<>(); World w=entity.getWorld();
        for(int x=eye.getBlockX()-radius;x<=eye.getBlockX()+radius;x++)
            for(int y=Math.max(w.getMinHeight(),eye.getBlockY()-radius);y<=Math.min(w.getMaxHeight()-1,eye.getBlockY()+radius);y++)
                for(int z=eye.getBlockZ()-radius;z<=eye.getBlockZ()+radius;z++) {
                    if(!w.isChunkLoaded(x>>4,z>>4)) continue;
                    Block b=w.getBlockAt(x,y,z);
                    if(scanAir(b.getType())) continue;
                    Location center=b.getLocation().add(.5,.5,.5);
                    if(near && entity.getLocation().distanceSquared(center)>reach()*reach()) continue;
                    // A low-eye walker can see a floor's exposed top even when
                    // its centre ray hits the preceding floor voxel. Observe a
                    // surface point too; the same first-hit ray still fences
                    // occluded blocks. Action reach/centre checks stay unchanged.
                    if(visible(center,b,near?reach():SCAN_RADIUS) ||
                        visible(b.getLocation().add(.5,.999,.5),b,near?reach():SCAN_RADIUS)) candidates.add(b);
                }
        // Bound the frame, favour points of interest over the ubiquitous terrain floor.
        // Supported air and terrain share a distance tier: putting all air first
        // can evict every stone support from a dense floor's bounded frame.
        Comparator<Block> scanOrder = Comparator.<Block>comparingInt(b->
            b.getType()==Material.STONE || scanAir(b.getType()) ? 1 : 0)
            .thenComparingDouble(b->b.getLocation().add(.5,.5,.5).distanceSquared(eye))
            .thenComparingInt(Block::getX).thenComparingInt(Block::getY).thenComparingInt(Block::getZ);
        candidates.sort(scanOrder);
        if (!near) {
            // Sparse, explicit air witnesses for bounded creative compositions.
            // Absence from a scan is never air; observe only above visible inert
            // support, with the same loaded-chunk, height and eye-ray fences.
            Set<Block> supportedAir = new LinkedHashSet<>();
            for (Block support : candidates.subList(0, Math.min(4096, candidates.size()))) {
                Material type = support.getType();
                if (type == Material.STONE || type == Material.QUARTZ_BLOCK ||
                    type == Material.BRICKS || type == Material.DIRT) {
                    addVisibleAir(eye, support.getLocation().add(0, 1, 0), supportedAir);
                }
            }
            candidates.addAll(supportedAir);
            candidates.sort(scanOrder);
        }
        if (explicitAir) {
            Set<Block> recentAir = new LinkedHashSet<>();
            for (Location target : recentTargets) addVisibleAir(eye, target, recentAir);
            Set<Block> logAir = new LinkedHashSet<>();
            for (Block log : candidates.subList(0, Math.min(max, candidates.size()))) {
                if (!log.getType().name().endsWith("_LOG")) continue;
                for (BlockFace face : FACES) {
                    addVisibleAir(eye, log.getLocation().add(face.getModX(), face.getModY(), face.getModZ()), logAir);
                }
            }
            logAir.removeAll(recentAir);
            candidates.addAll(logAir);
            candidates.sort(scanOrder);
            // Retain visible evidence of our own recent writes even near dense terrain.
            candidates.addAll(0, recentAir);
        }
        // Deduplicate overlapping recent/support/log air before truncation.
        return candidates.stream().map(b -> observation(b, includeState)).distinct().limit(max).toList();
    }
    static Map<String,Object> observation(Block block, boolean includeState) {
        String id = scanAir(block.getType()) ? "minecraft:air" : block.getType().getKey().toString();
        Map<String,Object> result = new LinkedHashMap<>();
        result.put("pos", Map.of("x", block.getX(), "y", block.getY(), "z", block.getZ()));
        result.put("block", id);
        if (includeState && !scanAir(block.getType())) {
            String state = block.getBlockData().getAsString(true);
            if (!state.equals(id)) result.put("state", state);
        }
        return result;
    }
    List<Map<String,Object>> near() { return blocks(true, 128, false, false); }
    List<Map<String,Object>> stateScan() { return blocks(false, Integer.MAX_VALUE, false, false); }
    List<Map<String,Object>> entities() {
        return entity.getNearbyEntities(16,16,16).stream()
            .filter(e -> !GolemVisual.isPart(e, new NamespacedKey(plugin, "golem_part")))
            .filter(e->e!=entity && visible(e))
            .sorted(Comparator.comparing(e->e.getUniqueId().toString())).limit(128).map(e->{
                Map<String,Object> data=new LinkedHashMap<>(); data.put("kind",e.getType().getKey().toString());
                Location l=e.getLocation(); data.put("pos",Map.of("x",l.getBlockX(),"y",l.getBlockY(),"z",l.getBlockZ()));
                if (!(e instanceof Player)) data.put("entity", "e_" + e.getUniqueId());
                if (!(e instanceof Player) && e.customName() != null) data.put("name", com.softmax.craftmax.adapter.core.EntityNames.observed(
                    net.kyori.adventure.text.serializer.plain.PlainTextComponentSerializer.plainText().serialize(e.customName())));
                if(e instanceof Player p) { data.put("player",playerId.apply(p.getUniqueId())); data.put("data_class",dataClass.apply(p.getUniqueId())); }
                return data;
            }).toList();
    }
    private Map<String,Object> ground() {
        Location feet = entity.getLocation();
        World world = entity.getWorld();
        return GroundQuery.observe(feet.getBlockX(), feet.getBlockY(), feet.getBlockZ(), new GroundQuery.Port() {
            public boolean available(int x, int y, int z) {
                return y >= world.getMinHeight() && y < world.getMaxHeight()
                    && world.isChunkLoaded(x >> 4, z >> 4) && claimed.test(new Location(world, x, y, z));
            }
            public String solidBlock(int x, int y, int z) {
                Material material = world.getBlockAt(x, y, z).getType();
                return material.isSolid() ? material.getKey().toString() : null;
            }
            public boolean visible(int x, int y, int z) {
                Block block = world.getBlockAt(x, y, z);
                return BlockWorld.this.visible(block.getLocation().add(.5, .999, .5), block, SCAN_RADIUS);
            }
        });
    }
    @Override public Map<String,Object> query(String what, Map<String,Object> args) {
        if (what.equals("nearest_blocks")) {
            return Map.of("what", what, "blocks", blocks(false, QUERY_LIMIT, true, Boolean.TRUE.equals(args.get("include_state"))));
        }
        if (!what.equals("structure")) return query(what);
        Location feet=entity.getLocation(); World world=entity.getWorld();
        return StructureQuery.observe(new StructureQuery.Cell(feet.getBlockX(),feet.getBlockY(),feet.getBlockZ()), args,
            new StructureQuery.Port() {
                public boolean available(int x,int y,int z) {
                    return y>=world.getMinHeight() && y<world.getMaxHeight()
                        && world.isChunkLoaded(x>>4,z>>4) && claimed.test(new Location(world,x,y,z))
                        && world.isChunkLoaded(x>>4,z>>4);
                }
                public String solidBlock(int x,int y,int z) {
                    Material material=world.getBlockAt(x,y,z).getType();
                    return material.isSolid()?material.getKey().toString():null;
                }
            });
    }
    @Override public boolean unsupportedQuery(String what) {
        return what.equals("heightmap") || what.equals("can_reach") || what.equals("voxel_projection");
    }
    public Map<String,Object> query(String what) {
        if (what.equals("structure") || what.equals("nearest_blocks")) return query(what,Map.of());
        return switch(what) {
            case "ground" -> ground();
            case "inventory" -> Map.of("what",what,"inventory",inventory());
            case "entities" -> Map.of("what",what,"entities",entities());
            case "clear_path" -> Map.of("what",what,"clear",owner.get()!=null && owner.get().isOnline() && visible(owner.get()));
            default -> throw new IllegalArgumentException("schema allowed unknown question");
        };
    }

    // Optional helpers: all coordinates are claim-checked before their first world read.
    private Block survivalBlock(int x,int y,int z,BooleanSupplier active) {
        World w=entity.getWorld();
        if(!active.getAsBoolean() || y<w.getMinHeight() || y>=w.getMaxHeight() ||
           !claimed.test(new Location(w,x,y,z)) || !active.getAsBoolean() || !w.isChunkLoaded(x>>4,z>>4)) return null;
        return w.getBlockAt(x,y,z);
    }
    private boolean survivalVisible(Block b,double radius) {
        return b!=null && visible(b.getLocation().add(.5,.5,.5),b,radius);
    }
    private List<Block> survivalNearby(BooleanSupplier active) {
        Location at=entity.getLocation(); List<Block> out=new ArrayList<>(); int radius=(int)Math.ceil(reach());
        for(int x=at.getBlockX()-radius;x<=at.getBlockX()+radius;x++)
            for(int y=at.getBlockY()-radius;y<=at.getBlockY()+radius;y++)
                for(int z=at.getBlockZ()-radius;z<=at.getBlockZ()+radius;z++) {
                    Block b=survivalBlock(x,y,z,active);
                    if(survivalVisible(b,reach())) out.add(b);
                }
        out.sort(Comparator.comparingDouble((Block b)->b.getLocation().distanceSquared(at))
            .thenComparingInt(Block::getY).thenComparingInt(Block::getX).thenComparingInt(Block::getZ));
        return out;
    }
    private Result survivalRefusal(String code) { return code.equals("interrupted") ? new Result("failed","interrupted","optional work interrupted",Map.of()) : Result.rejected(code,"optional body precondition refused"); }
    private Material cropFor(Material seed) {
        if(seed==null) return null;
        return switch(seed) { case WHEAT_SEEDS -> Material.WHEAT; case CARROT -> Material.CARROTS;
            case POTATO -> Material.POTATOES; case BEETROOT_SEEDS -> Material.BEETROOTS; default -> null; };
    }
    private Material seedFor(Material crop) {
        return switch(crop) { case WHEAT -> Material.WHEAT_SEEDS; case CARROTS -> Material.CARROT;
            case POTATOES -> Material.POTATO; case BEETROOTS -> Material.BEETROOT_SEEDS; default -> null; };
    }
    /** Standard protection events see the proposed block, then exact snapshots are rechecked. */
    private String survivalChange(Block b, org.bukkit.block.data.BlockData desired, ItemStack used,
                                  ItemStack[] before, ItemStack[] after, boolean dig, BooleanSupplier active) {
        if(!active.getAsBoolean()) return "interrupted";
        Block current=survivalBlock(b.getX(),b.getY(),b.getZ(),active);
        Player p=owner.get();
        if(current==null) return "not_in_claim";
        if(p==null || !p.isOnline() || p.getWorld()!=entity.getWorld()) return "no_owner_online";
        if(!survivalVisible(b,reach())) return "out_of_reach";
        BlockState old=b.getState(); var original=b.getBlockData();
        if(dig) {
            if(griefs(b)) return "protected";
            BlockBreakEvent event=new BlockBreakEvent(b,p); event.setDropItems(false); event.setExpToDrop(0);
            callEvent(event);
            if(event.isCancelled()) return "protected";
        } else {
            Block support=survivalBlock(b.getX(),b.getY()-1,b.getZ(),active);
            if(support==null) return "not_in_claim";
            b.setBlockData(desired,false);
            BlockPlaceEvent event=new BlockPlaceEvent(b,old,support,used,p,true,EquipmentSlot.HAND);
            try { callEvent(event); }
            finally { if(b.getBlockData().equals(desired)) old.update(true,false); }
            if(event.isCancelled() || !event.canBuild()) return "protected";
        }
        // Callbacks can stop/kill, edit either cell, revoke the claim or change inventory.
        if(!active.getAsBoolean() || !entity.isValid()) return "interrupted";
        current=survivalBlock(b.getX(),b.getY(),b.getZ(),active);
        if(current==null) return "not_in_claim";
        if(owner.get()!=p || !p.isOnline() || p.getWorld()!=entity.getWorld() ||
           !b.getBlockData().equals(original) || !survivalVisible(b,reach()) ||
           !Arrays.equals(before,inventory.snapshot())) return "target_changed";
        if(dig && griefs(b)) return "protected";
        if(!active.getAsBoolean()) return "interrupted";
        b.setBlockData(desired,false); inventory.write(after);
        if (evidence != null) {
            if (desired.getMaterial().isAir()) evidence.mined(binding.get(), b, old.getType(), 0);
            else evidence.place(binding.get(), b);
        }
        rememberMutation(b); record(b,dig);
        return null;
    }
    public HazardWork.Port hazards() { return new HazardWork.Port() {
        public boolean enabled(String op) { return plugin.getConfig().getBoolean("optional-acts."+op.substring(3),false); }
        private Block read(HazardWork.Cell c,BooleanSupplier active) { return survivalBlock(c.x(),c.y(),c.z(),active); }
        public HazardWork.View observe(HazardWork.Cell c,BooleanSupplier active) {
            Block b=read(c,active);
            if(b==null || !active.getAsBoolean() || !survivalVisible(b,8)) return null;
            Material m=b.getType();
            return new HazardWork.View(m.getKey().toString(),b.getBlockData() instanceof org.bukkit.block.data.Levelled l && l.getLevel()==0,m.isAir(),m.isSolid());
        }
        private boolean dry(Block b) {
            return b!=null && b.getType().isAir();
        }
        public boolean dryStand(HazardWork.Cell c,BooleanSupplier active) {
            Block feet=read(c,active),head=read(c.add(0,1,0),active),floor=read(c.add(0,-1,0),active);
            return active.getAsBoolean() && dry(feet) && dry(head) && floor!=null && floor.getType().isSolid()
                && !Set.of(Material.MAGMA_BLOCK,Material.CACTUS,Material.CAMPFIRE,Material.SOUL_CAMPFIRE).contains(floor.getType());
        }
        public boolean safeDig(HazardWork.Cell c,BooleanSupplier active) {
            // Restrictive local safety check: never expose hidden materials to the caller.
            // Fence all six neighbours (including the layer above) before inspecting liquids.
            for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) for(int z=-1;z<=1;z++) {
                if(Math.abs(x)+Math.abs(y)+Math.abs(z)>1) continue;
                Block b=read(c.add(x,y,z),active);
                if(b==null || !active.getAsBoolean() || b.isLiquid()
                    || b.getBlockData() instanceof org.bukkit.block.data.Waterlogged wet && wet.isWaterlogged()) return false;
            }
            // Require an immediate dry support: conservative subset of the <=3 drop limit.
            Block floor=read(c.add(0,-1,0),active);
            return active.getAsBoolean() && floor!=null && floor.getType().isSolid()
                && !Set.of(Material.MAGMA_BLOCK,Material.CACTUS,Material.CAMPFIRE,Material.SOUL_CAMPFIRE).contains(floor.getType());
        }
        public Result seal(HazardWork.Cell c,String liquid,String block,BooleanSupplier active) {
            if(!enabled("mc.seal_liquid")) return survivalRefusal("unsupported");
            Location at=entity.getLocation();
            HazardWork.Cell standing=new HazardWork.Cell(at.getBlockX(),at.getBlockY(),at.getBlockZ());
            if(!dryStand(standing,active)) return survivalRefusal("unsafe");
            Block b=read(c,active); Material material=Material.matchMaterial(block);
            if(b==null) return survivalRefusal("not_in_claim");
            if(!active.getAsBoolean()) return null;
            if(!b.getType().getKey().toString().equals(liquid)) return survivalRefusal("target_changed");
            if(material==null || !Set.of(Material.DIRT,Material.COBBLESTONE,Material.STONE).contains(material)) return survivalRefusal("no_blocks");
            ItemStack[] before=inventory.snapshot(),after=HelperInventory.cloneSlots(before);
            if(HelperInventory.remove(after,new ItemStack(material),1)!=1) return survivalRefusal("no_blocks");
            BoundingBox box=new BoundingBox(c.x(),c.y(),c.z(),c.x()+1,c.y()+1,c.z()+1);
            if(entity.getWorld().getNearbyEntities(box,e->!(e instanceof Display) && e.getBoundingBox().overlaps(box)).size()>0) return survivalRefusal("unsafe");
            String refusal=survivalChange(b,material.createBlockData(),new ItemStack(material),before,after,false,
                ()->active.getAsBoolean() && dryStand(new HazardWork.Cell(entity.getLocation().getBlockX(),entity.getLocation().getBlockY(),entity.getLocation().getBlockZ()),active)
                    && active.getAsBoolean() && entity.getWorld().getNearbyEntities(box,e->!(e instanceof Display) && e.getBoundingBox().overlaps(box)).isEmpty());
            return refusal==null ? new Result("done","sealed","",Map.of()) : survivalRefusal(refusal);
        }
    }; }
    private Action survivalAction;
    private int survivalHarvested, survivalReplanted;
    public Map<String,Object> evidence(Action a) {
        if(a.op().equals("mc.interact")) return blockInteractions==null?Map.of():blockInteractions.evidence(a);
        if(a.op().equals("mc.attack")) return combat.evidence(a);
        return a==survivalAction && a.op().equals("mc.harvest") ? Map.of("changed",survivalHarvested,"replanted",survivalReplanted) : Map.of();
    }
    public Result commit(Action a,BooleanSupplier active) {
        if(a.op().equals("mc.interact")) {
            if(!plugin.getConfig().getBoolean("optional-acts.interact",false)) return survivalRefusal("unsupported");
            if(a.args().containsKey("open")) return interactions.commit(a,active);
            if(blockInteractions==null) blockInteractions=new InteractWorld(this::observeCheck,this::at,owner,this::creative,
                event->Bukkit.getPluginManager().callEvent(event),plugin.pulses()::start,()->new ItemStack(Material.FLINT_AND_STEEL));
            return blockInteractions.commit(a,active);
        }
        if(a.op().equals("mc.attack")) return combat.tick(a,active);
        if(a.op().equals("mc.ignite")) return interactions.commit(a,active);
        survivalAction=a; survivalHarvested=0; survivalReplanted=0;
        if(!active.getAsBoolean()) return null;
        if(a.op().equals("mc.torch")) {
            List<Block> nearby=survivalNearby(active);
            if(!active.getAsBoolean()) return null;
            boolean creativeMode = creative();
            ItemStack[] before=inventory.snapshot(); int slot=HelperInventory.find(before,Material.TORCH,true);
            if(!creativeMode && slot<0) return survivalRefusal("missing_materials");
            if(!Boolean.TRUE.equals(a.args().get("force")) && nearby.stream().anyMatch(b->b.getType()==Material.TORCH || b.getType()==Material.WALL_TORCH))
                return new Result("done","lit","visible torch already nearby",Map.of("placed",false));
            Location feet=entity.getLocation();
            for(int[] offset:List.of(new int[]{1,0},new int[]{-1,0},new int[]{0,1},new int[]{0,-1},new int[]{1,1},new int[]{-1,-1})) {
                Block b=survivalBlock(feet.getBlockX()+offset[0],feet.getBlockY(),feet.getBlockZ()+offset[1],active);
                Block floor=survivalBlock(feet.getBlockX()+offset[0],feet.getBlockY()-1,feet.getBlockZ()+offset[1],active);
                if(b==null || floor==null || !b.getType().isAir() || !floor.getType().isSolid() || !survivalVisible(b,reach())) continue;
                BoundingBox box=new BoundingBox(b.getX(),b.getY(),b.getZ(),b.getX()+1,b.getY()+1,b.getZ()+1);
                if(!entity.getWorld().getNearbyEntities(box,e->!(e instanceof org.bukkit.entity.Display) && e.getBoundingBox().overlaps(box)).isEmpty()) continue;
                var floorData=floor.getBlockData();
                ItemStack[] after=HelperInventory.cloneSlots(before);
                if(!creativeMode) HelperInventory.remove(after,new ItemStack(Material.TORCH),1);
                String refusal=survivalChange(b,Material.TORCH.createBlockData(),new ItemStack(Material.TORCH),before,after,false,
                    ()->active.getAsBoolean() && survivalBlock(floor.getX(),floor.getY(),floor.getZ(),active)!=null && floor.getBlockData().equals(floorData) &&
                        entity.getWorld().getNearbyEntities(box,e->!(e instanceof org.bukkit.entity.Display) && e.getBoundingBox().overlaps(box)).isEmpty());
                if(refusal!=null) return survivalRefusal(refusal);
                return new Result("done","lit","",Map.of("placed",true,"pos",Map.of("x",b.getX(),"y",b.getY(),"z",b.getZ())));
            }
            return active.getAsBoolean()?survivalRefusal("blocked"):null;
        }
        if(a.op().equals("mc.till_sow")) {
            int x=((Number)a.args().get("x")).intValue(), y=((Number)a.args().get("y")).intValue(), z=((Number)a.args().get("z")).intValue();
            Block soil=survivalBlock(x,y,z,active), plant=survivalBlock(x,y+1,z,active);
            if(soil==null || plant==null) return survivalRefusal("not_in_claim");
            if(!survivalVisible(soil,reach()) || !survivalVisible(plant,reach())) return survivalRefusal("out_of_reach");
            if(!Set.of(Material.DIRT,Material.GRASS_BLOCK,Material.FARMLAND).contains(soil.getType()) || !plant.getType().isAir()) return survivalRefusal("blocked");
            Material seed=Material.matchMaterial((String)a.args().get("seed")), crop=cropFor(seed);
            ItemStack[] before=inventory.snapshot(); int slot=seed==null?-1:HelperInventory.find(before,seed,true);
            int hoe=-1;
            for(int i=0;i<before.length;i++) if(!HelperInventory.empty(before[i]) && before[i].getType().name().endsWith("_HOE") &&
                !before[i].getItemMeta().hasEnchants()) { hoe=i; break; }
            if(crop==null || slot<0 || hoe<0) return survivalRefusal("missing_materials");
            if(soil.getType()!=Material.FARMLAND) {
                var soilBefore=soil.getBlockData(); var plantBefore=plant.getBlockData();
                Player actor=owner.get();
                if(actor==null) return survivalRefusal("no_owner_online");
                var interact=new org.bukkit.event.player.PlayerInteractEvent(actor,org.bukkit.event.block.Action.RIGHT_CLICK_BLOCK,
                    before[hoe].clone(),soil,BlockFace.UP,EquipmentSlot.HAND);
                Bukkit.getPluginManager().callEvent(interact);
                if(interact.useInteractedBlock()==org.bukkit.event.Event.Result.DENY || interact.useItemInHand()==org.bukkit.event.Event.Result.DENY)
                    return survivalRefusal("protected");
                if(!active.getAsBoolean()) return null;
                if(survivalBlock(x,y,z,active)==null || survivalBlock(x,y+1,z,active)==null || owner.get()!=actor ||
                   !soil.getBlockData().equals(soilBefore) || !plant.getBlockData().equals(plantBefore) || !Arrays.equals(before,inventory.snapshot()))
                    return survivalRefusal("target_changed");
                ItemStack[] worn=HelperInventory.cloneSlots(before);
                var meta=worn[hoe].getItemMeta();
                if(meta instanceof org.bukkit.inventory.meta.Damageable damage) {
                    int next=damage.getDamage()+1;
                    if(next>=worn[hoe].getType().getMaxDurability()) worn[hoe]=null;
                    else { damage.setDamage(next); worn[hoe].setItemMeta(damage); }
                }
                String refusal=survivalChange(soil,Material.FARMLAND.createBlockData(),before[hoe],before,worn,false,
                    ()->active.getAsBoolean() && survivalBlock(x,y+1,z,active)!=null && plant.getBlockData().equals(plantBefore));
                if(refusal!=null) return survivalRefusal(refusal);
                before=inventory.snapshot();
            }
            if(!plant.getType().isAir()) return survivalRefusal("target_changed");
            ItemStack[] after=HelperInventory.cloneSlots(before); HelperInventory.remove(after,new ItemStack(seed),1);
            String refusal=survivalChange(plant,crop.createBlockData(),new ItemStack(seed),before,after,false,
                ()->active.getAsBoolean() && survivalBlock(x,y,z,active)!=null && soil.getType()==Material.FARMLAND && plant.getType().isAir());
            if(refusal!=null) return new Result("failed","interrupted",refusal,Map.of());
            return new Result("done","sown","",Map.of("pos",Map.of("x",x,"y",y,"z",z),"seed",seed.getKey().toString()));
        }
        if(a.op().equals("mc.harvest")) {
            Material crop=Material.matchMaterial((String)a.args().get("crop")),seed=crop==null?null:seedFor(crop);
            if(seed==null) return survivalRefusal("unsupported");
            int changed=0,replanted=0, count=((Number)a.args().get("count")).intValue();
            for(Block b:survivalNearby(active)) {
                if(!active.getAsBoolean()) return null;
                if(changed>=count) break;
                Block current=survivalBlock(b.getX(),b.getY(),b.getZ(),active);
                if(current==null || b.getType()!=crop || !(b.getBlockData() instanceof org.bukkit.block.data.Ageable age) || age.getAge()!=age.getMaximumAge()) continue;
                Block soil=survivalBlock(b.getX(),b.getY()-1,b.getZ(),active);
                if(soil==null || soil.getType()!=Material.FARMLAND) continue;
                ItemStack[] before=inventory.snapshot(), after=HelperInventory.cloneSlots(before);
                // Use vanilla's actual loot table, not a guessed crop/drop count.
                for(ItemStack drop:b.getDrops(new ItemStack(Material.AIR),entity)) {
                    if(HelperInventory.receive(after,drop,drop.getAmount())!=drop.getAmount())
                        return new Result(changed==0?"rejected":"failed",changed==0?"inventory_full":"interrupted","crop drops do not fit",Map.of("changed",changed,"replanted",replanted));
                }
                String refusal=survivalChange(b,Material.AIR.createBlockData(),new ItemStack(Material.AIR),before,after,true,active);
                if(refusal!=null) return new Result(changed==0?"rejected":"failed",changed==0?refusal:"interrupted","harvest refused",Map.of("changed",changed,"replanted",replanted));
                changed++; survivalHarvested=changed;
                if(!active.getAsBoolean()) return null;
                before=inventory.snapshot(); after=HelperInventory.cloneSlots(before);
                if(HelperInventory.remove(after,new ItemStack(seed),1)!=1)
                    return new Result("failed","interrupted","harvested but missing seed for replant",Map.of("changed",changed,"replanted",replanted));
                refusal=survivalChange(b,crop.createBlockData(),new ItemStack(seed),before,after,false,
                    ()->active.getAsBoolean() && survivalBlock(soil.getX(),soil.getY(),soil.getZ(),active)!=null && soil.getType()==Material.FARMLAND);
                if(refusal!=null) return new Result("failed","interrupted","harvested but replant refused",Map.of("changed",changed,"replanted",replanted));
                replanted++; survivalReplanted=replanted;
            }
            if(changed==0) return survivalRefusal("none_found");
            return new Result("done","harvested","",Map.of("changed",changed,"replanted",replanted));
        }
        return survivalRefusal("unsupported");
    }
    public boolean found(Action a,BooleanSupplier active) {
        if(a.args().containsKey("block")) {
            String wanted=(String)a.args().get("block");
            for(Block b:survivalNearby(active)) if(active.getAsBoolean() && b.getType().getKey().toString().equals(wanted)) return true;
        }
        if(a.args().containsKey("entity")) {
            for(Entity e:entity.getNearbyEntities(16,16,16)) {
                Location p=e.getLocation();
                if(active.getAsBoolean() && claimed.test(p) && active.getAsBoolean() && visible(e) && e.getType().getKey().toString().equals(a.args().get("entity"))) return true;
            }
        }
        return false;
    }}
