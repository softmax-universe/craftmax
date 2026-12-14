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
    private CustodyGuard custody;
    private CustodyTransaction taskTransaction;
    private CustodyGuard custody() {
        custody=CustodyGuard.current(body,custody);
        return custody;
    }
    /** Only the registered Body's explicit selected-region instruction calls
     * this. Ordinary operations and reconnects never acquire or refresh custody. */
    boolean beginInstruction() { return CustodyGuard.beginInstruction(this); }
    /** Original server receipt, never a refreshed live snapshot. Null cannot resume. */
    Object custodyReceipt() { CustodyGuard guard=custody(); return guard==null?null:guard.expected(); }
    boolean resumeCustody(Object receipt) {
        CustodyGuard guard=custody(); return guard!=null && guard.resume(receipt);
    }
    CustodyTransaction transaction() {
        return taskTransaction==null?new CustodyTransaction(this,this::custody):taskTransaction;
    }
    CustodyTransaction beginTask() {
        if(taskTransaction!=null) throw new IllegalStateException("custody task already active");
        taskTransaction=new CustodyTransaction(this,this::custody);
        return taskTransaction;
    }
    boolean taskValid(CustodyTransaction original) { return taskTransaction==original && original.valid(); }
    void endTask(CustodyTransaction original) {
        original.close();
        if(taskTransaction==original) taskTransaction=null;
    }
    HelperInventory(AdapterPlugin plugin, Mob body) {
        this.body=body;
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
        Prepared prepared=prepare(slots);
        commitNative(prepared);
        publishEquipment();
    }
    /** Copy/serialization may run Bukkit/plugin code. Never run this phase under
     * a native-write permit. Capture the destination wrappers now rather than
     * silently resolving equal replacements after a protection callback. */
    Prepared prepare(ItemStack[] slots) {
        if(slots==null || slots.length!=reserves.length+1) throw new IllegalArgumentException("inventory capacity mismatch");
        CustodyTransaction originalTask=taskTransaction;
        CustodyGuard guard=custody(); Object expected=guard==null?null:guard.expected();
        ItemStack[] copies=cloneSlots(slots);
        byte[][] bytes=new byte[reserves.length][];
        for(int i=0;i<bytes.length;i++) if(copies[i+1]!=null)
            bytes[i]=Objects.requireNonNull(copies[i+1].serializeAsBytes(),"serialized reserve").clone();
        return new Prepared(body.getEquipment(),body.getPersistentDataContainer(),copies[0],bytes,guard,expected,originalTask);
    }
    /** Single-use exact-receipt consumer. No cloning, serialization or packets
     * run under the permit. This method cannot create a custody grant. A failed
     * native setter may have partial effects; consume before the first setter
     * so callers cannot replay the proposal after any failure or reentrancy. */
    void commitNative(Prepared prepared) {
        commitNative(prepared,transaction(),()->{});
    }
    /** The world/container and equipment/PDC setters share ONE expected-receipt
     * commit. Do not nest an inventory commit inside a world permit. */
    void commitNative(Prepared prepared,CustodyTransaction transaction,Runnable worldMutation) {
        Objects.requireNonNull(prepared,"prepared inventory");
        Objects.requireNonNull(transaction,"custody transaction").requireOwner(this);
        Objects.requireNonNull(worldMutation,"world mutation");
        if(prepared.owner!=this) throw new IllegalArgumentException("foreign prepared inventory");
        if(prepared.consumed) throw new IllegalStateException("prepared inventory already consumed");
        prepared.consumed=true;
        if(prepared.task!=taskTransaction || (prepared.task!=null && !taskValid(prepared.task)))
            throw new CustodyGuard.Refused("prepared inventory belongs to a retired or different task");
        if(custody()!=prepared.custody || (prepared.custody!=null && !prepared.custody.resume(prepared.expected)))
            throw new CustodyGuard.Refused("inventory custody changed during preparation");
        transaction.commit(()->{
            worldMutation.run();
            applyPrepared(prepared);
        });
    }
    /** Exact private native anchor for the binder's WriterProvenance policy. */
    private void applyPrepared(Prepared prepared) {
        prepared.equipment.setItemInMainHand(prepared.hand);
        for(int i=0;i<reserves.length;i++) {
            if(prepared.bytes[i]==null) prepared.pdc.remove(reserves[i]);
            else prepared.pdc.set(reserves[i],PersistentDataType.BYTE_ARRAY,prepared.bytes[i]);
        }
    }
    void publishEquipment() {
        for(Player p:body.getWorld().getPlayers()) if(p.getLocation().distanceSquared(body.getLocation())<64*64)
            p.sendEquipmentChange(body,EquipmentSlot.HAND,body.getEquipment().getItemInMainHand());
    }
    final class Prepared {
        private final HelperInventory owner=HelperInventory.this;
        private final EntityEquipment equipment;
        private final org.bukkit.persistence.PersistentDataContainer pdc;
        private final ItemStack hand;
        private final byte[][] bytes;
        private final CustodyGuard custody;
        private final Object expected;
        private final CustodyTransaction task;
        private boolean consumed;
        private Prepared(EntityEquipment equipment,org.bukkit.persistence.PersistentDataContainer pdc,ItemStack hand,byte[][] bytes,CustodyGuard custody,Object expected,CustodyTransaction task) {
            this.equipment=Objects.requireNonNull(equipment,"helper equipment");
            this.pdc=Objects.requireNonNull(pdc,"helper PDC");
            this.hand=hand; this.bytes=bytes;
            this.custody=custody; this.expected=expected;
            this.task=task;
        }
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
