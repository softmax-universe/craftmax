package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.BreakTime;
import java.util.Collection;
import java.util.List;
import org.bukkit.Material;
import org.bukkit.block.Block;
import org.bukkit.block.BlockState;
import org.bukkit.block.Campfire;
import org.bukkit.block.EntityBlockStorage;
import org.bukkit.entity.Entity;
import org.bukkit.inventory.BlockInventoryHolder;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.Damageable;

/** Opt-in `survival-breaking`: a helper breaks what a survival player could, with the best tool
 * it carries, in a player's time, for a player's drops. Claim, reach, sight and protection
 * callbacks stay in BlockWorld; this class only answers the four vanilla questions. */
final class SurvivalBreak {
    private SurvivalBreak() {}
    /** Never air, a fluid or an indestructible block (bedrock, barrier, portal frame). A block
     * still holding items or bees is refused too: the helper could not carry what spills. */
    static boolean breakable(Block b) {
        Material m = b.getType();
        if (m.isAir() || b.isLiquid() || m.getHardness() < 0) return false;
        BlockState state = b.getState(false);
        if (state instanceof BlockInventoryHolder holder && !holder.getInventory().isEmpty()) return false;
        if (state instanceof Campfire fire) for (int i = 0; i < fire.getSize(); i++) if (!HelperInventory.empty(fire.getItem(i))) return false;
        return !(state instanceof EntityBlockStorage<?> hive && hive.getEntityCount() > 0);
    }
    /** Slot of the carried item that breaks this block best, or -1 for the bare hand. An item
     * that makes the block drop at all beats any that does not; then the faster one wins. */
    static int tool(Block b, ItemStack[] slots) {
        boolean needed = b.getBlockData().requiresCorrectToolForDrops();
        int best = -1; boolean bestHarvests = !needed; float bestSpeed = 1;
        for (int i = 0; i < slots.length; i++) {
            if (HelperInventory.empty(slots[i])) continue;
            boolean harvests = !needed || b.isPreferredTool(slots[i]);
            float speed = b.getDestroySpeed(slots[i], true);
            if (harvests && !bestHarvests || harvests == bestHarvests && speed > bestSpeed) { best = i; bestHarvests = harvests; bestSpeed = speed; }
        }
        return best;
    }
    static long millis(Block b, ItemStack[] slots, double multiplier) {
        int tool = tool(b, slots);
        boolean harvests = !b.getBlockData().requiresCorrectToolForDrops() || tool >= 0 && b.isPreferredTool(slots[tool]);
        return BreakTime.millis(b.getType().getHardness(), tool < 0 ? 1 : b.getDestroySpeed(slots[tool], true), harvests, multiplier);
    }
    /** The inventory after breaking: the server's own loot for the chosen tool added, and that
     * tool worn by one use. Null when the drops do not all fit, so nothing is ever left behind. */
    static ItemStack[] proposal(Block b, ItemStack[] before, Entity breaker) {
        ItemStack[] after = HelperInventory.cloneSlots(before);
        int tool = tool(b, before);
        // A null tool would mean "ignore the tool requirement" to the server, so a bare hand
        // on a block that needs a tool is answered here: it drops nothing, as for a player.
        Collection<ItemStack> drops = tool >= 0 ? b.getDrops(before[tool], breaker)
            : b.getBlockData().requiresCorrectToolForDrops() ? List.of() : b.getDrops(null, breaker);
        for (ItemStack drop : drops)
            if (!HelperInventory.empty(drop) && HelperInventory.receive(after, drop, drop.getAmount()) != drop.getAmount()) return null;
        if (tool >= 0 && b.getType().getHardness() > 0) after[tool] = worn(after[tool]);
        return after;
    }
    /** One use of durability; null when that use breaks the tool. */
    static ItemStack worn(ItemStack tool) {
        int durability = tool.getType().getMaxDurability();
        if (durability <= 0 || !(tool.getItemMeta() instanceof Damageable damage) || damage.isUnbreakable()) return tool;
        if (damage.getDamage() + 1 >= durability) return null;
        damage.setDamage(damage.getDamage() + 1); tool.setItemMeta(damage);
        return tool;
    }
}
