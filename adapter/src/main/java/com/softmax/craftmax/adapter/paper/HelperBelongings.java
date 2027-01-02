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
        tellOwner(plugin, mob, !event.getDrops().isEmpty());
    }

    /** One line to the online owner, read from the entity; drops vanish in minutes. */
    private static void tellOwner(AdapterPlugin plugin, Mob mob, boolean items) {
        var data = mob.getPersistentDataContainer();
        String owner = data.get(new NamespacedKey(plugin, "owner"), PersistentDataType.STRING);
        Player player = owner == null ? null : Bukkit.getPlayer(UUID.fromString(owner));
        if (player == null) return;
        var at = mob.getLocation();
        player.sendMessage("helper: " + data.get(new NamespacedKey(plugin, "helper_name"), PersistentDataType.STRING)
            + " died at x " + at.getBlockX() + ", y " + at.getBlockY() + ", z " + at.getBlockZ()
            + " in " + mob.getWorld().getName() + (items ? "; its items are there" : ""));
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

    static void notLoaded(Player player, ConfigurationSection known, String id) {
        World world = Bukkit.getWorld(UUID.fromString(known.getString(id + ".world")));
        player.sendMessage("helper: " + known.getString(id + ".name") + " is not loaded, so it cannot be dismissed; go near x "
            + (known.getInt(id + ".cx") * 16 + 8) + ", z " + (known.getInt(id + ".cz") * 16 + 8)
            + (world == null ? "" : " in " + world.getName()) + " and try again");
    }
}
