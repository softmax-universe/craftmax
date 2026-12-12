package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.Comparator;
import java.util.function.*;
import org.bukkit.*;
import org.bukkit.block.*;
import org.bukkit.entity.*;
import org.bukkit.event.entity.EntityPickupItemEvent;
import org.bukkit.event.inventory.*;
import org.bukkit.inventory.*;
import org.bukkit.util.RayTraceResult;
import org.bukkit.util.Vector;

/** Bounded, server-thread transfers. No inventory data is read before claim/reach
 * gates; all protection callbacks precede a snapshot-checked atomic commit. */
final class ContainerWorld implements ContainerWork.Port {
    private final Mob body;
    private final HelperInventory inventory;
    private final Supplier<Player> owner;
    private final Predicate<Location> claimed;
    ContainerWorld(Mob body, HelperInventory inventory, Supplier<Player> owner, Predicate<Location> claimed) {
        this.body=body; this.inventory=inventory; this.owner=owner; this.claimed=claimed;
    }
    private ItemStack hand() { return body.getEquipment().getItemInMainHand(); }
    private static boolean empty(ItemStack s) { return s==null || s.getType().isAir() || s.getAmount()==0; }
    private static ItemStack copy(ItemStack s) { return empty(s) ? null : s.clone(); }
    private Map<String,Object> held() { return empty(hand()) ? null : Map.of("item", hand().getType().getKey().toString(), "count", hand().getAmount()); }
    private static int room(ItemStack h, ItemStack item) {
        return empty(h) ? Math.min(64,item.getMaxStackSize()) : h.isSimilar(item) ? Math.max(0,Math.min(64,h.getMaxStackSize())-h.getAmount()) : 0;
    }
    private Block at(Action a) { return body.getWorld().getBlockAt(((Number)a.args().get("x")).intValue(),((Number)a.args().get("y")).intValue(),((Number)a.args().get("z")).intValue()); }
    private boolean visible(Location to, Block target, double radius) {
        Location eye=body.getEyeLocation();
        if (!eye.getWorld().equals(to.getWorld()) || body.getLocation().distanceSquared(to)>radius*radius || eye.distanceSquared(to)>radius*radius) return false;
        Vector delta=to.toVector().subtract(eye.toVector()); double length=delta.length();
        if (length<.001) return true;
        // Grass, flowers and other blocks a body passes through do not hide a chest or a dropped item.
        RayTraceResult hit=eye.getWorld().rayTraceBlocks(eye,delta.normalize(),length,FluidCollisionMode.ALWAYS,true);
        return hit==null || target!=null && target.equals(hit.getHitBlock());
    }
    private static boolean supported(BlockState s) { return s instanceof Chest || s instanceof Barrel || s instanceof ShulkerBox; }
    private List<Block> parts(Inventory inv, Block block) {
        if (inv.getHolder() instanceof DoubleChest d) {
            return List.of(((Chest)d.getLeftSide()).getBlock(), ((Chest)d.getRightSide()).getBlock());
        }
        return List.of(block);
    }
    private String access(Action a) {
        int y=((Number)a.args().get("y")).intValue();
        if (y<body.getWorld().getMinHeight() || y>=body.getWorld().getMaxHeight()) return "not_in_claim";
        Block b=at(a);
        if (!claimed.test(b.getLocation())) return "not_in_claim";
        if (!visible(b.getLocation().add(.5,.5,.5),b,4)) return "out_of_reach";
        BlockState s=b.getState();
        if (!supported(s)) return "not_a_container";
        Inventory inv=((Container)s).getInventory();
        // Double chests cannot tunnel across the plot boundary through the permitted half.
        for (Block part:parts(inv,b)) {
            if (!claimed.test(part.getLocation())) return "not_in_claim";
            BlockState ps=part.getState();
            if (!(ps instanceof Container c) || !supported(ps)) return "not_a_container";
            if (c.isLocked()) return "not_in_claim"; // Reference fixture never bypasses a lock/key.
            if (ps instanceof Chest chest && chest.isBlocked()) return "out_of_reach";
            if (ps instanceof ShulkerBox && !part.getRelative(((org.bukkit.block.data.Directional)part.getBlockData()).getFacing()).isPassable()) return "out_of_reach";
        }
        Player p=owner.get();
        return p==null || !p.getWorld().equals(body.getWorld()) ? "no_owner_online" : null;
    }
    private String giveAccess() {
        Player player = owner.get();
        if (player == null || !player.isOnline() || !player.isValid()
            || !player.getWorld().equals(body.getWorld())) return "no_owner_online";
        if (!claimed.test(body.getLocation()) || !claimed.test(player.getLocation())) return "not_in_claim";
        if (body.getLocation().distanceSquared(player.getLocation()) > 16) return "out_of_reach";
        return null;
    }
    public String check(Action a) {
        if (a.op().equals("mc.give")) return giveAccess();
        if (a.op().equals("mc.pickup")) {
            if (owner.get()==null || !owner.get().getWorld().equals(body.getWorld())) return "no_owner_online";
            if (!claimed.test(body.getLocation())) return "not_in_claim";
            if (Arrays.stream(inventory.snapshot()).allMatch(s -> !empty(s) && room(s,s)==0)) return "inventory_full";
            return null;
        }
        return access(a);
    }
    private static ItemStack[] snapshot(Inventory inv) { return Arrays.stream(inv.getStorageContents()).map(ContainerWorld::copy).toArray(ItemStack[]::new); }
    private Result refused(String code) { return Result.rejected(code,"container rule refused"); }
    private Result interrupted() { return new Result("failed","interrupted","protection or world changed",Map.of()); }
    private boolean live(BooleanSupplier active) { return active.getAsBoolean() && body.isValid(); }
    private Result moved(String code, ItemStack item, int count) {
        Map<String,Object> evidence=new LinkedHashMap<>(); evidence.put("item",item.getType().getKey().toString()); evidence.put("count",count); evidence.put("held",held());
        return new Result("done",code,"",evidence);
    }
    public Result commit(Action a, BooleanSupplier active) {
        try { return commit(a,active,inventory.transaction()); }
        catch(CustodyGuard.Refused refused) { return interrupted(); }
    }
    private Result commit(Action a,BooleanSupplier active,CustodyTransaction transaction) {
        transaction.requireValid();
        String gate=check(a); if (gate!=null) return refused(gate);
        if (!live(active)) return interrupted();
        if (a.op().equals("mc.pickup")) return pickup(a,active,transaction);
        if (a.op().equals("mc.give")) return give(a,active,transaction);
        Block b=at(a); String blockData=b.getBlockData().getAsString();
        Inventory inv=((Container)b.getState()).getInventory();
        ItemStack[] before=inventory.snapshot(), bodyNext=HelperInventory.cloneSlots(before);
        ItemStack[] original=snapshot(inv), next=snapshot(inv);
        Player player=owner.get();
        ContainerView view=new ContainerView(inv,player,before);
        InventoryOpenEvent open=new InventoryOpenEvent(view); Bukkit.getPluginManager().callEvent(open);
        if (open.isCancelled() || !Arrays.equals(snapshot(view.getBottomInventory()),Arrays.copyOf(before,9))
            || !unchanged(a,active,b,blockData,inv,original,before,player)) return interrupted();
        if (a.op().equals("mc.view_container")) {
            transaction.requireValid();
            List<Map<String,Object>> items=new ArrayList<>();
            for(int i=0;i<original.length;i++) if(!empty(original[i])) items.add(Map.of("slot",i,"item",original[i].getType().getKey().toString(),"count",original[i].getAmount()));
            return new Result("done","container_viewed","",Map.of("items",items));
        }
        boolean take=a.op().equals("mc.take");
        Material requested=Material.matchMaterial((String)a.args().get("item"));
        int count=(int)Math.min(64,((Number)a.args().get("count")).doubleValue()), moved=0;
        int source=HelperInventory.find(before,requested,false);
        ItemStack exemplar=take?null:source<0?null:before[source].clone();
        if (!take && exemplar==null) return refused("no_item");
        if (!take && b.getState() instanceof ShulkerBox && requested.name().endsWith("SHULKER_BOX")) return refused("container_full");
        List<Integer> slots=new ArrayList<>();
        if (take) {
            boolean foundRequested=false;
            for(int i=0;i<next.length && moved<count;i++) {
                ItemStack item=next[i]; if(empty(item) || item.getType()!=requested) continue;
                foundRequested=true;
                if(exemplar!=null && !exemplar.isSimilar(item)) continue;
                int n=HelperInventory.receive(bodyNext,item,Math.min(item.getAmount(),count-moved));
                if(n>0 && exemplar==null) exemplar=item.clone();
                if(n<=0) continue;
                item.setAmount(item.getAmount()-n); next[i]=copy(item); moved+=n; slots.add(i);
            }
            if(exemplar==null) return refused(foundRequested?"inventory_full":"no_item");
            if(moved==0) return refused("inventory_full");
        } else {
            int remaining=HelperInventory.remove(bodyNext,exemplar,count);
            // Fill compatible stacks before empty slots; never change item components.
            for(int pass=0;pass<2;pass++) for(int i=0;i<next.length && remaining>0;i++) {
                ItemStack item=next[i]; if(pass==0?empty(item):!empty(item)) continue;
                int n=Math.min(remaining,Math.min(inv.getMaxStackSize(),room(item,exemplar)));
                if(n<=0) continue;
                ItemStack changed=exemplar.clone(); changed.setAmount((empty(item)?0:item.getAmount())+n);
                next[i]=changed; remaining-=n; moved+=n; slots.add(i);
            }
            if(moved==0) return refused("container_full");
            bodyNext=HelperInventory.cloneSlots(before);
            HelperInventory.remove(bodyNext,exemplar,moved);
        }
        if (!take) {
            slots.clear();
            for (int i=0;i<before.length;i++) if (!Objects.equals(before[i],bodyNext[i])) slots.add(inv.getSize()+i);
        }
        for(int slot:slots) {
            // Attribute each actual source slot to the owner, with detached helper
            // stacks (including reserve components), never the owner's possessions.
            InventoryClickEvent click=new InventoryClickEvent(view,InventoryType.SlotType.CONTAINER,
                slot,ClickType.SHIFT_LEFT,InventoryAction.MOVE_TO_OTHER_INVENTORY);
            Bukkit.getPluginManager().callEvent(click);
            if(click.isCancelled() || !Arrays.equals(snapshot(view.getBottomInventory()),Arrays.copyOf(before,9))
                || !unchanged(a,active,b,blockData,inv,original,before,player)) return interrupted();
        }
        if(!unchanged(a,active,b,blockData,inv,original,before,player)) return interrupted();
        // A leased operation must use its original native inventory, never bless
        // an equal replacement by looking it up again. Legacy non-resume mode
        // retains its historical fresh-resolution behavior.
        transaction.requireValid();
        HelperInventory.Prepared prepared=inventory.prepare(bodyNext);
        if(!unchanged(a,active,b,blockData,inv,original,before,player)) return interrupted();
        Inventory destination=transaction.leased()?inv:((Container)b.getState()).getInventory();
        inventory.commitNative(prepared,transaction,()->applyStorage(destination,next));
        inventory.publishEquipment();
        return moved(take?"taken":"stored",exemplar,moved);
    }
    private boolean unchanged(Action a,BooleanSupplier active,Block b,String blockData,Inventory inv,ItemStack[] contents,ItemStack[] before,Player player) {
        return live(active) && owner.get()==player && check(a)==null && b.getBlockData().getAsString().equals(blockData)
            && Arrays.equals(before,inventory.snapshot())
            // Compare the LIVE tile inventory. A protection callback may replace the tile entity with identical
            // data; Paper 26.x empties the detached old tile's inventory, so the captured `inv` cannot be compared.
            && Arrays.equals(contents,snapshot(((Container)b.getState()).getInventory()));
    }
    /** Marker only suppresses our vanilla-click UI listener, never protection listeners. */
    static final class TransferInteraction extends org.bukkit.event.player.PlayerInteractEntityEvent {
        TransferInteraction(Player player, Mob body) { super(player, body, EquipmentSlot.HAND); }
    }
    private Result give(Action a, BooleanSupplier active,CustodyTransaction transaction) {
        Player player = owner.get();
        Inventory recipient=player.getInventory();
        ItemStack[] before = inventory.snapshot(), original = snapshot(recipient);
        Material requested = Material.matchMaterial((String)a.args().get("item"));
        if (HelperInventory.find(before, requested, false) < 0) return refused("no_item");
        var plan = HelperInventory.give(before, original, requested, ((Number)a.args().get("count")).intValue());
        if (plan.given() == 0) return refused("inventory_full");
        // Both helper interaction and recipient inventory protection get a veto.
        var interaction = new TransferInteraction(player, body);
        Bukkit.getPluginManager().callEvent(interaction);
        if (interaction.isCancelled() || !giveUnchanged(active, player, before, original)) return interrupted();
        ContainerView view = new ContainerView(player.getInventory(), player, before);
        InventoryOpenEvent open = new InventoryOpenEvent(view);
        Bukkit.getPluginManager().callEvent(open);
        if (open.isCancelled() || !giveViewUnchanged(view, before)
            || !giveUnchanged(active, player, before, original)) return interrupted();
        for (int i = 0; i < before.length; i++) {
            if (Objects.equals(before[i], plan.source()[i])) continue;
            InventoryClickEvent click = new InventoryClickEvent(view, InventoryType.SlotType.CONTAINER,
                player.getInventory().getSize() + i, ClickType.SHIFT_LEFT, InventoryAction.MOVE_TO_OTHER_INVENTORY);
            Bukkit.getPluginManager().callEvent(click);
            if (click.isCancelled() || !giveViewUnchanged(view, before)
                || !giveUnchanged(active, player, before, original)) return interrupted();
        }
        if (!giveUnchanged(active, player, before, original)) return interrupted();
        HelperInventory.Prepared prepared=inventory.prepare(plan.source());
        if(!giveUnchanged(active,player,before,original) || player.getInventory()!=recipient) return interrupted();
        inventory.commitNative(prepared,transaction,()->applyStorage(recipient,plan.destination()));
        inventory.publishEquipment();
        return new Result("done", "given", "", Map.of("item", requested.getKey().toString(), "given", plan.given()));
    }
    private boolean giveViewUnchanged(ContainerView view, ItemStack[] before) {
        return Arrays.equals(snapshot(view.getBottomInventory()), Arrays.copyOf(before, 9)) && empty(view.getCursor());
    }
    private boolean giveUnchanged(BooleanSupplier active, Player player, ItemStack[] before, ItemStack[] original) {
        return live(active) && owner.get() == player && giveAccess() == null
            && Arrays.equals(before, inventory.snapshot()) && Arrays.equals(original, snapshot(player.getInventory()));
    }
    private Result pickup(Action a,BooleanSupplier active,CustodyTransaction transaction) {
        ItemStack[] before=inventory.snapshot(), next=HelperInventory.cloneSlots(before);
        ItemStack exemplar=null;
        List<Item> candidates=body.getNearbyEntities(8,8,8).stream().filter(e->e instanceof Item).map(e->(Item)e)
            .sorted(Comparator.comparing(e->e.getUniqueId().toString())).toList();
        List<Item> selected=new ArrayList<>(); List<ItemStack> originals=new ArrayList<>(); List<Integer> amounts=new ArrayList<>();
        int moved=0; Player player=owner.get();
        for(Item item:candidates) {
            if(!eligible(item,player)) continue;
            ItemStack stack=item.getItemStack();
            if(exemplar!=null && !exemplar.isSimilar(stack)) continue;
            int n=HelperInventory.receive(next,stack,Math.min(stack.getAmount(),64-moved)); if(n<=0) continue;
            if(exemplar==null) exemplar=stack.clone();
            selected.add(item); originals.add(stack.clone()); amounts.add(n); moved+=n;
            if(moved>=64) break;
        }
        if(moved==0) return refused("no_item");
        for(int i=0;i<selected.size();i++) {
            EntityPickupItemEvent event=new EntityPickupItemEvent(player,selected.get(i),originals.get(i).getAmount()-amounts.get(i));
            Bukkit.getPluginManager().callEvent(event); if(event.isCancelled()) return interrupted();
        }
        if(!live(active) || owner.get()!=player || check(a)!=null || !Arrays.equals(before,inventory.snapshot())) return interrupted();
        for(int i=0;i<selected.size();i++) if(!eligible(selected.get(i),player) || !originals.get(i).equals(selected.get(i).getItemStack())) return interrupted();
        List<ItemStack> remainders=new ArrayList<>();
        for(int i=0;i<selected.size();i++) {
            ItemStack remainder=originals.get(i).clone(); remainder.setAmount(remainder.getAmount()-amounts.get(i));
            remainders.add(remainder);
        }
        HelperInventory.Prepared prepared=inventory.prepare(next);
        if(!live(active) || owner.get()!=player || check(a)!=null || !Arrays.equals(before,inventory.snapshot())) return interrupted();
        for(int i=0;i<selected.size();i++) if(!eligible(selected.get(i),player) || !originals.get(i).equals(selected.get(i).getItemStack())) return interrupted();
        inventory.commitNative(prepared,transaction,()->applyPickup(selected,remainders));
        inventory.publishEquipment();
        return moved("picked_up",exemplar,moved);
    }
    private static void applyStorage(Inventory destination,ItemStack[] contents) {
        destination.setStorageContents(contents);
    }
    private static void applyPickup(List<Item> items,List<ItemStack> remainders) {
        for(int i=0;i<items.size();i++) {
            ItemStack remainder=remainders.get(i);
            if(remainder.getAmount()==0) items.get(i).remove(); else items.get(i).setItemStack(remainder);
        }
    }
    private boolean eligible(Item item,Player player) {
        return item.isValid() && item.getPickupDelay()<=0 && (item.getOwner()==null || item.getOwner().equals(player.getUniqueId()))
            && claimed.test(item.getLocation()) && visible(item.getLocation(),null,8);
    }
}
