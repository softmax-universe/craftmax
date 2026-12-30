package com.softmax.craftmax.adapter.paper;

import java.util.*;
import com.softmax.craftmax.adapter.core.StackSlots;
import org.bukkit.*;
import org.bukkit.entity.*;
import org.bukkit.inventory.*;
import org.bukkit.persistence.PersistentDataType;

/** Slot zero is real equipment; the reserve slots are component-preserving entity PDC.
 * A golem has eight reserves; an allay has `allay-inventory-stacks` minus one (none by default).
 * Read fresh on every snapshot so protection callbacks cannot hide reserve edits. */
final class HelperInventory {
    private final Mob body;
    private final NamespacedKey[] reserves;
    HelperInventory(AdapterPlugin plugin, Mob body) {
        this.body=body;
        // Vanilla must not drop (and unequip) a golem's held stack by chance: HelperBelongings drops it.
        if(body instanceof IronGolem && body.getEquipment()!=null) body.getEquipment().setItemInMainHandDropChance(0);
        reserves=new NamespacedKey[stacks(body instanceof IronGolem,plugin.getConfig().getInt("allay-inventory-stacks",1))-1];
        for(int i=0;i<reserves.length;i++) reserves[i]=new NamespacedKey(plugin,"inventory_"+(i+1));
    }
    /** Host policy: a walker always carries nine stacks; an allay one to nine, one unless configured. */
    static int stacks(boolean walker,int configuredAllay) { return walker?9:Math.max(1,Math.min(9,configuredAllay)); }
    int size() { return reserves.length+1; }
    static boolean empty(ItemStack s) { return s==null || s.getType().isAir() || s.getAmount()<=0; }
    static ItemStack copy(ItemStack s) { return empty(s)?null:s.clone(); }
    ItemStack[] snapshot() {
        ItemStack[] slots=new ItemStack[reserves.length+1];
        slots[0]=copy(body.getEquipment().getItemInMainHand());
        for(int i=0;i<reserves.length;i++) {
            byte[] bytes=body.getPersistentDataContainer().get(reserves[i],PersistentDataType.BYTE_ARRAY);
            slots[i+1]=bytes==null?null:copy(ItemStack.deserializeBytes(bytes));
        }
        return slots;
    }
    void write(ItemStack[] slots) {
        if(slots.length!=reserves.length+1) throw new IllegalArgumentException("inventory capacity mismatch");
        body.getEquipment().setItemInMainHand(copy(slots[0]));
        for(int i=0;i<reserves.length;i++) {
            if(empty(slots[i+1])) body.getPersistentDataContainer().remove(reserves[i]);
            else body.getPersistentDataContainer().set(reserves[i],PersistentDataType.BYTE_ARRAY,slots[i+1].serializeAsBytes());
        }
        for(Player p:body.getWorld().getPlayers()) if(p.getLocation().distanceSquared(body.getLocation())<64*64)
            p.sendEquipmentChange(body,EquipmentSlot.HAND,body.getEquipment().getItemInMainHand());
    }
    static ItemStack[] cloneSlots(ItemStack[] slots) { return Arrays.stream(slots).map(HelperInventory::copy).toArray(ItemStack[]::new); }
    private static final StackSlots.Items<ItemStack> ITEMS=new StackSlots.Items<>() {
        public boolean empty(ItemStack item) { return HelperInventory.empty(item); }
        public boolean similar(ItemStack a,ItemStack b) { return a.isSimilar(b); }
        public int count(ItemStack item) { return item.getAmount(); }
        public int maximum(ItemStack item) { return item.getMaxStackSize(); }
        public ItemStack amount(ItemStack item,int count) { if(count<=0) return null; ItemStack next=item.clone(); next.setAmount(count); return next; }
    };
    static StackSlots.Transfer<ItemStack> give(ItemStack[] from, ItemStack[] to, Material material, int count) {
        return StackSlots.transfer(from, to, count, s -> s.getType() == material, ITEMS);
    }
    static int room(ItemStack held,ItemStack item) { return StackSlots.room(held,item,ITEMS); }
    static int receive(ItemStack[] slots,ItemStack item,int count) { return StackSlots.receive(slots,item,count,ITEMS); }
    static int find(ItemStack[] slots,Material material,boolean plain) {
        for(int i=0;i<slots.length;i++) if(!empty(slots[i]) && slots[i].getType()==material && (!plain || !slots[i].hasItemMeta())) return i;
        return -1;
    }
    static int remove(ItemStack[] slots,ItemStack item,int count) { return StackSlots.remove(slots,item,count,ITEMS); }
    List<Map<String,Object>> wire() {
        List<Map<String,Object>> result=new ArrayList<>();
        for(ItemStack s:snapshot()) if(!empty(s)) result.add(Map.of("item",s.getType().getKey().toString(),"count",s.getAmount()));
        return result;
    }
    List<String> encoded() {
        return Arrays.stream(snapshot()).map(s->empty(s)?"":Base64.getEncoder().encodeToString(s.serializeAsBytes())).toList();
    }
}
