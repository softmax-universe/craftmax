package com.softmax.craftmax.fixture;

import org.bukkit.*;
import org.bukkit.command.*;
import org.bukkit.event.*;
import org.bukkit.event.inventory.*;
import org.bukkit.event.entity.EntityPickupItemEvent;
import org.bukkit.inventory.ItemStack;
import org.bukkit.plugin.java.JavaPlugin;

/** Disposable conformance-only plugin, never packaged in the reference adapter. */
public final class ProtectionFixture extends JavaPlugin implements Listener, CommandExecutor {
    private String mode="off", last="none";
    private boolean nativeRevoked, nativePickupNotified;
    public void onEnable() {
        getServer().getPluginManager().registerEvents(this,this); getCommand("cmprotect").setExecutor(this);
        CustodyEventProbe.schedule(this);
    }
    public boolean onCommand(CommandSender sender, Command cmd, String label, String[] args) {
        if (!sender.hasPermission("craftmax.fixture")) return true;
        if(args.length==1 && args[0].equals("outline-proof")) {
            OutlineProof.run(this,sender); return true;
        }
        if(args.length==2 && args[0].equals("refresh-item")) {
            // Observation-only: re-publish this item's CURRENT server stack.
            // Paper can retain a pre-partial-pickup tracker snapshot even for a
            // newly tracking viewer. No item/count/position is changed here.
            var entity=getServer().getEntity(java.util.UUID.fromString(args[1]));
            if(entity instanceof org.bukkit.entity.Item item) {
                item.setItemStack(item.getItemStack().clone());
                sender.sendMessage("native item tracker refreshed");
            } else sender.sendMessage("native item tracker missing");
            return true;
        }
        if(args.length==1 && !args[0].equals("status")) {
            nativeRevoked=false; nativePickupNotified=false;
            mode=args[0];last="none";
        }
        sender.sendMessage("protection mode="+mode+" last="+last+" native_revoked="+nativeRevoked);return true;
    }
    private boolean fixtureView(InventoryEvent e) {
        // Preserve the owner-attributed reference path and also exercise ordinary
        // native player events. Only the disposable, explicitly named actor is
        // eligible: an independent observer must never consume an armed callback.
        return e.getView().getClass().getName().endsWith(".ContainerView")
            || e.getView().getPlayer().getName().equals("ClientProof");
    }
    private final java.util.Map<org.bukkit.inventory.Inventory, Boolean> nativeReplacements = new java.util.HashMap<>();
    private void replace(InventoryEvent e, boolean otherHalf) {
        if (e instanceof InventoryClickEvent && e.getView().getPlayer().getName().equals("ClientProof")) {
            // A native menu is a multi-click transaction: it retains the old
            // block inventory and possibly a carried stack between clicks.
            // Defer the destructive block swap until that menu releases custody.
            // Snapshot AFTER default click processing, never before it, so only
            // ONE inventory owns each item throughout the native transaction.
            nativeReplacements.put(e.getInventory(), otherHalf);
            return;
        }
        replaceInventory(e.getInventory(), otherHalf);
    }
    @EventHandler public void close(InventoryCloseEvent e) {
        // The closing viewer is still listed while the callback runs. Preserve
        // custody until EVERY other native viewer has also left this inventory.
        if(e.getInventory().getViewers().stream().anyMatch(v->!v.getUniqueId().equals(e.getPlayer().getUniqueId()))) return;
        Boolean otherHalf = nativeReplacements.remove(e.getInventory());
        if (otherHalf != null) {
            replaceInventory(e.getInventory(), otherHalf);
            last += ":replacement-committed";
        }
    }
    void replaceInventory(org.bukkit.inventory.Inventory inventory, boolean otherHalf) {
        replaceInventory(inventory, otherHalf, () -> {});
    }
    void replaceInventory(org.bukkit.inventory.Inventory inventory, boolean otherHalf, Runnable beforeWrite) {
        org.bukkit.inventory.InventoryHolder holder=inventory.getHolder();
        if(holder instanceof org.bukkit.block.DoubleChest doubleChest)
            holder=otherHalf?doubleChest.getRightSide():doubleChest.getLeftSide();
        org.bukkit.block.Container container=(org.bukkit.block.Container)holder;
        org.bukkit.block.Block block=container.getBlock();
        var data=block.getBlockData().clone();
        var inv=container instanceof org.bukkit.block.Chest chest?chest.getBlockInventory():container.getInventory();
        ItemStack[] items=java.util.Arrays.stream(inv.getStorageContents()).map(i->i==null?null:i.clone()).toArray(ItemStack[]::new);
        beforeWrite.run(); // test arm point: snapshots are detached, not the replacement writer
        block.setType(Material.AIR,false);block.setBlockData(data,false);
        var current=(org.bukkit.block.Container)block.getState();
        (current instanceof org.bukkit.block.Chest chest?chest.getBlockInventory():current.getInventory()).setStorageContents(items);
    }
    @EventHandler public void open(InventoryOpenEvent e) {
        if(nativeRevoked && e.getPlayer().getName().equals("ClientProof")) { e.setCancelled(true);return; }
        if (!fixtureView(e) || !(mode.equals("open-deny") || mode.startsWith("open-replace"))) return;
        String current=mode;last="open:"+e.getPlayer().getName();mode="off";
        if(current.equals("open-deny")) {
            e.setCancelled(true);
            if(e.getPlayer().getName().equals("ClientProof")) e.getPlayer().sendMessage("blocked: owner-only conformance container open denied");
        } else replace(e,current.endsWith("other"));
    }
    @EventHandler public void click(InventoryClickEvent e) {
        if(nativeRevoked && e.getWhoClicked().getName().equals("ClientProof")) { e.setCancelled(true);return; }
        if (!fixtureView(e) || mode.equals("off") || mode.equals("pickup-deny")) return;
        String current=mode;mode="off";last="click:"+e.getWhoClicked().getName()+":"+e.getAction();
        switch(current) {
            case "stone-deny" -> {
                ItemStack item=e.getCurrentItem();
                last += ":"+(item==null?"empty":item.getType())+":"+e.getSlot();
                if (item!=null && item.getType()==Material.STONE) e.setCancelled(true);
            }
            case "reserve-mutate" -> e.getView().getBottomInventory().setItem(1,new ItemStack(Material.GLASS,7));
            case "click-deny" -> e.setCancelled(true);
            case "click-replace", "click-replace-other" -> replace(e,current.endsWith("other"));
            case "mutate" -> e.getInventory().setItem(0,new ItemStack(Material.STONE,7));
            case "kill" -> {
                if(e.getWhoClicked().getName().equals("ClientProof")) {
                    // Revoke the actual native actor on this tick, not the
                    // unrelated reference helper. Keep its real attribution.
                    e.setCancelled(true);
                    nativeRevoked=true;
                    e.getWhoClicked().sendMessage("blocked: frozen conformance native actor revoked");
                } else Bukkit.dispatchCommand(Bukkit.getConsoleSender(),"helper kill Pip");
            }
            case "slow" -> { try {Thread.sleep(1200);} catch(InterruptedException ex) {Thread.currentThread().interrupt();} }
            default -> throw new IllegalArgumentException(current);
        }
    }
    @EventHandler public void pickup(EntityPickupItemEvent e) {
        if(nativeRevoked && e.getEntity().getName().equals("ClientProof")) {e.setCancelled(true);return;}
        if(!mode.equals("pickup-deny")) return;
        // Native callbacks retain the actual entity identity; the synthetic
        // reference callback still retains its original owner attribution.
        last="pickup:"+e.getEntity().getName();e.setCancelled(true);
        // Native item collision repeats independently of a wire task. Keep its
        // denial armed until the operator clears the policy, rather than letting
        // the next passive tick collect an item after the task was cancelled.
        if(!e.getEntity().getName().equals("ClientProof")) mode="off";
        if(!nativePickupNotified && e.getEntity() instanceof org.bukkit.entity.Player p && p.getName().equals("ClientProof")) {
            nativePickupNotified=true;
            p.sendMessage("blocked: owner-only conformance pickup denied");
        }
    }
    @EventHandler public void move(org.bukkit.event.player.PlayerMoveEvent e) {
        if(nativeRevoked && e.getPlayer().getName().equals("ClientProof") && e.hasChangedPosition()) e.setCancelled(true);
    }
    private boolean survivalCallback(String kind) {
        if(!mode.startsWith("survival-"+kind+"-")) return false;
        String action=mode.substring(("survival-"+kind+"-").length());mode="off";last="survival:"+kind+":"+action;
        if(action.equals("kill")) Bukkit.dispatchCommand(Bukkit.getConsoleSender(),"helper kill Pip");
        if(action.equals("slow")) { try { Thread.sleep(1200); } catch(InterruptedException e) { Thread.currentThread().interrupt(); } }
        return action.equals("deny");
    }
    @EventHandler public void till(org.bukkit.event.player.PlayerInteractEvent e) {
        if(survivalCallback("till")) e.setCancelled(true);
    }
    @EventHandler public void breakBlock(org.bukkit.event.block.BlockBreakEvent e) {
        if(mode.equals("forestry-break-marker")) {
            mode="off";last="forestry:break:marker";
            e.getBlock().getRelative(1,0,0).setType(Material.GLASS,false);
            return; // Deliberately NOT cancelled: the adapter's final guard must reject.
        }
        if(survivalCallback("break")) e.setCancelled(true);
        if(nativeRevoked && e.getPlayer().getName().equals("ClientProof")) e.setCancelled(true);
    }
    @EventHandler public void placeBlock(org.bukkit.event.block.BlockPlaceEvent e) {
        if(mode.equals("survival-place-plant-obstruct") && e.getBlockPlaced().getType()==Material.FARMLAND) {
            mode="off";last="survival:place:plant-obstruct";
            e.getBlockPlaced().getRelative(0,1,0).setType(Material.STONE,false);
            return;
        }
        if(mode.equals("survival-place-occupy") && e.getBlockPlaced().getType()==Material.TORCH) {
            mode="off";last="survival:place:occupy";
            var stand=e.getBlockPlaced().getWorld().spawn(e.getBlockPlaced().getLocation().add(.5,0,.5),org.bukkit.entity.ArmorStand.class);
            stand.setGravity(false);stand.addScoreboardTag("SurvivalCallbackProof");
            return;
        }
        if(survivalCallback("place")) e.setCancelled(true);
        if(nativeRevoked && e.getPlayer().getName().equals("ClientProof")) e.setCancelled(true);
    }
}
