package com.softmax.craftmax.adapter.paper;

import java.util.UUID;
import org.bukkit.Bukkit;
import org.bukkit.NamespacedKey;
import org.bukkit.World;
import org.bukkit.configuration.ConfigurationSection;
import org.bukkit.entity.Allay;
import org.bukkit.entity.IronGolem;
import org.bukkit.entity.Mob;
import org.bukkit.entity.Player;
import org.bukkit.event.entity.EntityDeathEvent;
import org.bukkit.inventory.ItemStack;
import org.bukkit.persistence.PersistentDataType;

/** What a helper carries when it leaves the world for good. A mesh crossing is not that:
 * HelperBodies transfers the inventory there and never calls this class. */
final class HelperBelongings {
    private HelperBelongings() {}

    /** A helper leaves only its carried stacks: no mob loot, no experience. */
    static void died(AdapterPlugin plugin, EntityDeathEvent event) {
        if (!(event.getEntity() instanceof Mob mob) || !(mob instanceof Allay || mob instanceof IronGolem)) return;
        if (!mob.getPersistentDataContainer().has(new NamespacedKey(plugin, "helper_id"), PersistentDataType.STRING)) return;
        ItemStack[] carried = take(plugin, mob);
        // Allays move their hand into death drops before this event. Golems keep theirs
        // because HelperInventory disables the equipment-drop lottery for that slot.
        if (mob instanceof Allay && carried[0] == null && !event.getDrops().isEmpty())
            carried[0] = HelperInventory.copy(event.getDrops().getFirst());
        event.getDrops().clear();
        event.setDroppedExp(0);
        for (ItemStack stack : carried) if (stack != null) event.getDrops().add(stack);
    }

    /** Drop everything where the helper stands; call before removing the entity. */
    static void drop(AdapterPlugin plugin, Mob mob) {
        for (ItemStack stack : take(plugin, mob))
            if (stack != null) mob.getWorld().dropItemNaturally(mob.getLocation(), stack);
    }

    /** Empty the helper before its stacks go anywhere else, so that they exist only once. */
    private static ItemStack[] take(AdapterPlugin plugin, Mob mob) {
        HelperInventory inventory = new HelperInventory(plugin, mob);
        ItemStack[] carried = inventory.snapshot();
        inventory.write(new ItemStack[carried.length]);
        return carried;
    }

    static void nothingToDismiss(Player player, ConfigurationSection known) {
        UUID owner = player.getUniqueId();
        if (known != null) for (String id : known.getKeys(false)) {
            if (!owner.toString().equals(known.getString(id + ".owner"))) continue;
            World world = Bukkit.getWorld(UUID.fromString(known.getString(id + ".world")));
            player.sendMessage("helper: " + known.getString(id + ".name") + " is not loaded, so it cannot be dismissed; go near x "
                + (known.getInt(id + ".cx") * 16 + 8) + ", z " + (known.getInt(id + ".cz") * 16 + 8)
                + (world == null ? "" : " in " + world.getName()) + " and try again");
            return;
        }
        player.sendMessage("helper: you have no helper to dismiss");
    }
}
