package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.Result;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.function.BooleanSupplier;
import java.util.function.Predicate;
import java.util.function.Supplier;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.block.BlockFace;
import org.bukkit.block.data.BlockData;
import org.bukkit.block.data.type.Gate;
import org.bukkit.entity.Mob;
import org.bukkit.entity.Player;
import org.bukkit.event.Event;
import org.bukkit.event.block.BlockIgniteEvent;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.Damageable;

/** Optional `mc.interact` (open or close one fence gate) and `mc.ignite` (light one validated
 * nether-portal frame with carried flint and steel). Both are single, stationary acts with the
 * contract's narrow scope: no other block is used and no other fire is lit. Every cell is
 * claim-checked before it is read, and the owner-attributed protection event comes first. */
final class HelperInteractions {
    private final Mob body;
    private final HelperInventory inventory;
    private final Supplier<Player> owner;
    private final Predicate<Location> claimed;
    private final Predicate<Block> reachable;
    HelperInteractions(Mob body, HelperInventory inventory, Supplier<Player> owner, Predicate<Location> claimed, Predicate<Block> reachable) {
        this.body = body; this.inventory = inventory; this.owner = owner; this.claimed = claimed; this.reachable = reachable;
    }
    private static int n(Action a, String key) { return ((Number)a.args().get(key)).intValue(); }
    private static Map<String,Object> pos(Action a) { return Map.of("x", n(a, "x"), "y", n(a, "y"), "z", n(a, "z")); }
    private static Result refused(String code, String note) { return Result.rejected(code, note); }
    /** Null outside the claim, the world height or loaded chunks: never read such a cell. */
    private Block cell(int x, int y, int z) {
        World w = body.getWorld();
        if (y < w.getMinHeight() || y >= w.getMaxHeight() || !claimed.test(new Location(w, x, y, z)) || !w.isChunkLoaded(x >> 4, z >> 4)) return null;
        return w.getBlockAt(x, y, z);
    }
    private Player actor() {
        Player p = owner.get();
        return p != null && p.isOnline() && p.getWorld().equals(body.getWorld()) ? p : null;
    }
    Result commit(Action a, BooleanSupplier active) {
        if (!active.getAsBoolean()) return null;
        return a.op().equals("mc.interact") ? gate(a, active) : portal(a, active);
    }
    private Result gate(Action a, BooleanSupplier active) {
        Block b = cell(n(a, "x"), n(a, "y"), n(a, "z"));
        if (b == null) return refused("not_in_claim", "gate outside the claim or loaded world");
        if (!reachable.test(b)) return refused("out_of_reach", "gate not in sight within reach");
        if (!(b.getBlockData() instanceof Gate gate)) return refused("blocked", "only a fence gate can be opened or closed");
        boolean open = Boolean.TRUE.equals(a.args().get("open"));
        if (gate.isOpen() == open) return new Result("done", "interacted", "", Map.of("pos", pos(a), "open", open, "changed", 0));
        Player p = actor();
        if (p == null) return refused("no_owner_online", "owner unavailable");
        BlockData before = b.getBlockData();
        var event = new PlayerInteractEvent(p, org.bukkit.event.block.Action.RIGHT_CLICK_BLOCK, null, b, BlockFace.UP, EquipmentSlot.HAND);
        Bukkit.getPluginManager().callEvent(event);
        if (event.useInteractedBlock() == Event.Result.DENY) return refused("protected", "protection refused the gate");
        // The callback can stop the task, move the body, revoke the claim or change the gate.
        if (!active.getAsBoolean() || !body.isValid()) return null;
        if (cell(b.getX(), b.getY(), b.getZ()) == null || actor() != p || !b.getBlockData().equals(before) || !reachable.test(b))
            return new Result("failed", "interrupted", "gate changed during protection callback", Map.of());
        gate.setOpen(open);
        b.setBlockData(gate, true);
        return new Result("done", "interacted", "", Map.of("pos", pos(a), "open", open, "changed", 1));
    }
    /** Interior first (six cells), then the ten non-corner frame cells; null if any is unreadable. */
    private List<Block> frame(Action a) {
        int x = n(a, "x"), y = n(a, "y"), z = n(a, "z");
        boolean alongX = "x".equals(a.args().get("axis"));
        List<Block> cells = new ArrayList<>();
        for (int up = 0; up < 3; up++) for (int along = 0; along < 2; along++) cells.add(cell(alongX ? x + along : x, y + up, alongX ? z : z + along));
        for (int along = 0; along < 2; along++) for (int level : new int[] {-1, 3}) cells.add(cell(alongX ? x + along : x, y + level, alongX ? z : z + along));
        for (int up = 0; up < 3; up++) for (int side : new int[] {-1, 2}) cells.add(cell(alongX ? x + side : x, y + up, alongX ? z : z + side));
        return cells.contains(null) ? null : cells;
    }
    private static boolean ready(List<Block> cells) {
        for (int i = 0; i < cells.size(); i++) if (i < 6 ? !cells.get(i).getType().isAir() : cells.get(i).getType() != Material.OBSIDIAN) return false;
        return true;
    }
    private Result portal(Action a, BooleanSupplier active) {
        if (body.getWorld().getEnvironment() != World.Environment.NORMAL) return refused("blocked", "portal lighting is overworld only");
        List<Block> cells = frame(a);
        if (cells == null) return refused("not_in_claim", "portal frame outside the claim or loaded world");
        Block target = cells.getFirst();
        if (!reachable.test(target)) return refused("out_of_reach", "portal interior not in sight within reach");
        if (!ready(cells)) return refused("blocked", "needs a 2 wide, 3 high empty interior framed by obsidian");
        ItemStack[] before = inventory.snapshot();
        int lighter = -1;
        for (int i = 0; i < before.length && lighter < 0; i++) if (before[i] != null && before[i].getType() == Material.FLINT_AND_STEEL && before[i].getAmount() > 0) lighter = i;
        if (lighter < 0) return refused("missing_materials", "no flint and steel carried");
        Player p = actor();
        if (p == null) return refused("no_owner_online", "owner unavailable");
        var event = new BlockIgniteEvent(target, BlockIgniteEvent.IgniteCause.FLINT_AND_STEEL, p);
        Bukkit.getPluginManager().callEvent(event);
        if (event.isCancelled()) return refused("protected", "protection refused the fire");
        if (!active.getAsBoolean() || !body.isValid()) return null;
        List<Block> again = frame(a);
        if (again == null || !ready(again) || actor() != p || !reachable.test(target) || !Arrays.equals(before, inventory.snapshot()))
            return new Result("failed", "interrupted", "frame or inventory changed during protection callback", Map.of());
        // Placing fire with block updates is what flint and steel does: the server itself
        // decides whether a portal forms (and other plugins may veto its portal event).
        target.setType(Material.FIRE, true);
        for (int i = 0; i < 6; i++) if (cells.get(i).getType() != Material.NETHER_PORTAL) {
            if (target.getType() == Material.FIRE) target.setType(Material.AIR, true);
            return new Result("failed", "interrupted", "the server did not form a portal", Map.of());
        }
        ItemStack[] after = HelperInventory.cloneSlots(before);
        after[lighter] = worn(after[lighter]);
        inventory.write(after);
        return new Result("done", "ignited", "", Map.of("pos", pos(a), "axis", a.args().get("axis"), "lit", true));
    }
    private static ItemStack worn(ItemStack tool) {
        int durability = tool.getType().getMaxDurability();
        if (durability <= 0 || !(tool.getItemMeta() instanceof Damageable wear) || wear.isUnbreakable()) return tool;
        if (wear.getDamage() + 1 >= durability) return null;
        wear.setDamage(wear.getDamage() + 1); tool.setItemMeta(wear);
        return tool;
    }
}
