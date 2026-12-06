package com.softmax.craftmax.adapter.paper;

import org.bukkit.Bukkit;
import org.bukkit.entity.HumanEntity;
import org.bukkit.entity.Player;
import org.bukkit.event.inventory.InventoryType;
import org.bukkit.inventory.*;

/** Protection-event view, not a UI: the owner is responsible, the bottom is a
 * detached helper inventory. Never substitute or mutate the owner's inventory/cursor. */
final class ContainerView implements InventoryView {
    private final Inventory top, bottom;
    private final Player owner;
    private ItemStack cursor;
    ContainerView(Inventory top, Player owner, ItemStack[] slots) {
        this.top = top; this.owner = owner;
        bottom = Bukkit.createInventory(null, 9, "Helper inventory");
        bottom.setStorageContents(java.util.Arrays.copyOf(HelperInventory.cloneSlots(slots), 9));
    }
    public Inventory getTopInventory() { return top; }
    public Inventory getBottomInventory() { return bottom; }
    public HumanEntity getPlayer() { return owner; }
    public InventoryType getType() { return top.getType(); }
    public Inventory getInventory(int slot) {
        if (slot < 0 || slot >= countSlots()) return null;
        return slot < top.getSize() ? top : bottom;
    }
    public int convertSlot(int slot) { return slot < top.getSize() ? slot : slot - top.getSize(); }
    public ItemStack getItem(int slot) { Inventory i = getInventory(slot); return i == null ? null : i.getItem(convertSlot(slot)); }
    public void setItem(int slot, ItemStack item) { Inventory i = getInventory(slot); if (i != null) i.setItem(convertSlot(slot), item); }
    public ItemStack getCursor() { return cursor; }
    public void setCursor(ItemStack item) { cursor = item; }
    public InventoryType.SlotType getSlotType(int slot) { return getInventory(slot) == null ? InventoryType.SlotType.OUTSIDE : InventoryType.SlotType.CONTAINER; }
    public int countSlots() { return top.getSize() + bottom.getSize(); }
    public void open() { throw new UnsupportedOperationException("event-only view"); }
    public void close() { }
    public boolean setProperty(Property property, int value) { return false; }
    public String getTitle() { return "Helper container"; }
    public String getOriginalTitle() { return getTitle(); }
    public void setTitle(String title) { throw new UnsupportedOperationException("event-only view"); }
    public MenuType getMenuType() { return null; }
}
