package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.Comparator;
import java.util.function.*;
import org.bukkit.*;
import org.bukkit.block.*;
import org.bukkit.block.data.BlockData;
import org.bukkit.entity.*;
import org.bukkit.event.Event;
import org.bukkit.event.block.Action;
import org.bukkit.event.inventory.*;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.inventory.*;
import org.bukkit.util.RayTraceResult;
import org.bukkit.util.Vector;

/** Server-thread, carried-material recipes. Cooking is a timed, detached transaction:
 * no shared furnace slots are borrowed, no unfinished ingredients are left behind,
 * and no effects occur until the full batch and every remainder fit. */
final class RecipeWorld implements RecipeWork.Port {
    private final ServerEvidence evidence;
    private final Supplier<AuditEvents.Binding> binding;
    private final Mob body;
    private final HelperInventory inventory;
    private final Supplier<Player> owner;
    private final Predicate<Location> claimed;
    RecipeWorld(Mob body, HelperInventory inventory, Supplier<Player> owner, Predicate<Location> claimed) {
        this(body, inventory, owner, claimed, null, () -> null);
    }
    RecipeWorld(Mob body, HelperInventory inventory, Supplier<Player> owner, Predicate<Location> claimed, ServerEvidence evidence, Supplier<AuditEvents.Binding> binding) {
        this.evidence = evidence; this.binding = binding;
        this.body = body; this.inventory = inventory; this.owner = owner; this.claimed = claimed;
    }
    public RecipeWork start(com.softmax.craftmax.adapter.core.Action action) { return new Job(action); }
    private String access() {
        if (!body.isValid()) return "target_changed";
        if (!claimed.test(body.getLocation())) return "not_in_claim";
        Player p = owner.get();
        return p == null || !p.isOnline() || !p.getWorld().equals(body.getWorld()) ? "no_owner_online" : null;
    }
    private boolean stationAccess(Block block) {
        World world = body.getWorld();
        if (!block.getWorld().equals(world) || !claimed.test(block.getLocation()) || !world.isChunkLoaded(block.getX() >> 4, block.getZ() >> 4)) return false;
        Location target = block.getLocation().add(.5,.5,.5), eye = body.getEyeLocation();
        if (body.getLocation().distanceSquared(target) > 16 || eye.distanceSquared(target) > 16) return false;
        Vector delta = target.toVector().subtract(eye.toVector()); double length = delta.length();
        if (length < .001) return true;
        // Grass, flowers and other blocks a body passes through do not hide a workstation.
        RayTraceResult hit = world.rayTraceBlocks(eye, delta.normalize(), length, FluidCollisionMode.ALWAYS, true);
        return hit == null || block.equals(hit.getHitBlock());
    }
    private Block station(Material type) {
        Location origin = body.getLocation(); World world = body.getWorld();
        List<Block> found = new ArrayList<>();
        for (int x = origin.getBlockX()-4; x <= origin.getBlockX()+4; x++)
            for (int y = Math.max(world.getMinHeight(),origin.getBlockY()-4); y <= Math.min(world.getMaxHeight()-1,origin.getBlockY()+4); y++)
                for (int z = origin.getBlockZ()-4; z <= origin.getBlockZ()+4; z++) {
                    Location at = new Location(world,x,y,z);
                    // No unclaimed/unloaded block reads, including empty-cell tests.
                    if (!claimed.test(at) || !world.isChunkLoaded(x >> 4,z >> 4) || origin.distanceSquared(at.clone().add(.5,.5,.5)) > 16) continue;
                    Block b = world.getBlockAt(x,y,z);
                    if (b.getType() == type && stationAccess(b) && idle(b)) found.add(b);
                }
        found.sort(Comparator.comparingDouble((Block b) -> origin.distanceSquared(b.getLocation().add(.5,.5,.5)))
            .thenComparingInt(Block::getX).thenComparingInt(Block::getY).thenComparingInt(Block::getZ));
        return found.isEmpty() ? null : found.getFirst();
    }
    private boolean idle(Block block) {
        if (!(block.getState() instanceof Furnace f)) return true;
        return !f.isLocked() && f.getBurnTime() == 0 && f.getCookTime() == 0
            && f.getInventory().getViewers().isEmpty()
            && Arrays.stream(f.getInventory().getContents()).allMatch(HelperInventory::empty);
    }
    private static Material stationType(Recipe recipe) {
        if (recipe instanceof BlastingRecipe) return Material.BLAST_FURNACE;
        if (recipe instanceof SmokingRecipe) return Material.SMOKER;
        if (recipe instanceof FurnaceRecipe) return Material.FURNACE;
        if (recipe instanceof StonecuttingRecipe) return Material.STONECUTTER;
        return RecipePlan.table(recipe) ? Material.CRAFTING_TABLE : null;
    }
    private List<Recipe> recipes(boolean smelt, Material material) {
        List<Recipe> recipes = new ArrayList<>();
        Iterator<Recipe> iterator = Bukkit.recipeIterator();
        while (iterator.hasNext()) {
            Recipe recipe = iterator.next();
            if (!(recipe instanceof Keyed keyed) || !keyed.getKey().getNamespace().equals("minecraft")) continue;
            if (smelt) {
                if (!(recipe instanceof FurnaceRecipe || recipe instanceof BlastingRecipe || recipe instanceof SmokingRecipe)) continue;
                if (!((CookingRecipe<?>)recipe).getInputChoice().test(new ItemStack(material))) continue;
            } else {
                if (!(recipe instanceof ShapedRecipe || recipe instanceof ShapelessRecipe || recipe instanceof StonecuttingRecipe)) continue;
                if (recipe.getResult().getType() != material) continue;
            }
            ItemStack output = recipe.getResult();
            if (output.getAmount() < 1 || output.getAmount() > 64 || output.hasItemMeta()) continue;
            recipes.add(recipe);
        }
        recipes.sort(Comparator.comparingInt((Recipe r) -> stationType(r) == null ? 0 : r instanceof StonecuttingRecipe ? 2 : 1)
            .thenComparing(r -> ((Keyed)r).getKey().toString()));
        return recipes;
    }
    private static Result refused(String code) { return Result.rejected(code, "recipe rule refused"); }
    private static Result interrupted() { return new Result("failed","interrupted","recipe context changed",Map.of()); }

    private final class Job implements RecipeWork {
        final com.softmax.craftmax.adapter.core.Action action;
        final boolean smelt;
        Recipe selected;
        Block workstation;
        BlockData stationData;
        ItemStack[] before;
        RecipePlan.Plan plan;
        Player player;
        long until;
        int ticksRemaining;
        Job(com.softmax.craftmax.adapter.core.Action action) { this.action = action; smelt = action.op().equals("mc.smelt"); }
        public Result tick(long now, BooleanSupplier active) {
            if (!active.getAsBoolean()) return interrupted();
            String gate = access(); if (gate != null) return refused(gate);
            if (selected == null) {
                Material material = Material.matchMaterial((String)action.args().get("item"));
                int count = ((Number)action.args().get("count")).intValue();
                if (material == null || !material.isItem() || count < 1 || count > 64) return refused("missing_materials");
                before = inventory.snapshot(); player = owner.get();
                String failure = "missing_materials";
                for (Recipe recipe : recipes(smelt,material)) {
                    RecipePlan.Plan candidate = smelt ? RecipePlan.smelt(before,(CookingRecipe<?>)recipe,material,count) : RecipePlan.craft(before,recipe,count);
                    if (candidate.refusal() != null) { if (candidate.refusal().equals("inventory_full")) failure = "inventory_full"; continue; }
                    Material type = stationType(recipe); Block block = type == null ? null : station(type);
                    if (type != null && block == null) { failure = "no_workstation"; continue; }
                    selected = recipe; plan = candidate; workstation = block;
                    stationData = block == null ? null : block.getBlockData().clone(); break;
                }
                if (selected == null) return refused(failure);
                if (smelt) {
                    if (!protect(active)) return interrupted();
                    ticksRemaining = Math.multiplyExact(((CookingRecipe<?>)selected).getCookingTime(), count);
                    until = now + ticksRemaining * 50L;
                    return null;
                }
            } else if (!unchanged(active)) return interrupted();
            if (smelt && (--ticksRemaining > 0 || now < until)) return null;
            if (!protect(active) || !unchanged(active)) return interrupted();
            // One server-thread write, no callbacks between last fence and mutation.
            inventory.write(plan.slots());
            if (!smelt && evidence != null) evidence.craft(binding.get(), workstation, selected.getResult().getType().getKey().toString(), plan.produced());
            return new Result("done", smelt ? "smelted" : "crafted", "", Map.of("item", selected.getResult().getType().getKey().toString(), "count", plan.produced()));
        }
        private boolean unchanged(BooleanSupplier active) {
            return active.getAsBoolean() && access() == null && owner.get() == player
                && Arrays.equals(before, inventory.snapshot())
                && (workstation == null || stationAccess(workstation) && workstation.getBlockData().equals(stationData) && idle(workstation));
        }
        private boolean protect(BooleanSupplier active) {
            if (!unchanged(active)) return false;
            if (workstation != null) {
                PlayerInteractEvent use = new PlayerInteractEvent(player, Action.RIGHT_CLICK_BLOCK, null, workstation, org.bukkit.block.BlockFace.UP, EquipmentSlot.HAND);
                Bukkit.getPluginManager().callEvent(use);
                if (use.useInteractedBlock() == Event.Result.DENY || !unchanged(active)) return false;
            }
            // CraftItemEvent gives crafting protection plugins a normal veto, with a
            // detached grid and helper inventory, never the owner's possessions.
            if (!smelt && !(selected instanceof StonecuttingRecipe)) {
                Inventory grid = Bukkit.createInventory(null, InventoryType.WORKBENCH);
                grid.setItem(0, selected.getResult());
                ContainerView view = new ContainerView(grid, player, before);
                CraftItemEvent craft = new CraftItemEvent(selected, view, InventoryType.SlotType.RESULT, 0, ClickType.LEFT, InventoryAction.PICKUP_ALL);
                Bukkit.getPluginManager().callEvent(craft);
                if (craft.isCancelled() || !Objects.equals(grid.getItem(0),selected.getResult())
                    || !Arrays.equals(view.getBottomInventory().getStorageContents(), Arrays.copyOf(before,9))
                    || !HelperInventory.empty(view.getCursor()) || !unchanged(active)) return false;
            }
            return unchanged(active);
        }
        public Map<String,Object> evidence() { return Map.of(); }
    }
}
