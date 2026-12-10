package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.function.Consumer;
import net.kyori.adventure.text.Component;
import org.bukkit.*;
import org.bukkit.entity.Player;
import org.bukkit.event.*;
import org.bukkit.event.inventory.*;
import org.bukkit.inventory.*;

/** Disposable owner-only chest UI. Inventory identity, never client item data, authorizes choices. */
final class JobMenus implements Listener {
    interface Port {
        boolean valid(String body, UUID owner);
        default java.util.function.BooleanSupplier custody(String body) { return () -> true; }
        String dataClass(UUID owner);
        void chosen(String body, String job, Map<String, Object> params);
        void stop(String body);
    }
    private record Choice(String job, Map<String, Object> params) {}
    private static final class Menu {
        final String body;
        final UUID owner;
        final Inventory inventory;
        final Object view;
        final java.util.function.BooleanSupplier live;
        final Map<Integer, Choice> choices;
        boolean enabled = true, consumed;
        Menu(String body, UUID owner, Inventory inventory, Map<Integer, Choice> choices, java.util.function.BooleanSupplier live, Object view) {
            this.body = body; this.owner = owner; this.inventory = inventory; this.choices = choices; this.live = live;
            this.view = view;
        }
    }
    private final AdapterPlugin plugin;
    private final DemoModerator moderator;
    private final Port port;
    private final Map<UUID, Menu> menus = new HashMap<>();
    private final Map<String,Object> custody = new HashMap<>();
    private final Map<UUID,Object> views = new HashMap<>();
    private final Map<UUID,Integer> opening = new HashMap<>();
    private final Map<UUID,Long> revisions = new HashMap<>();
    JobMenus(AdapterPlugin plugin, DemoModerator moderator, Port port) {
        this.plugin = plugin; this.moderator = moderator; this.port = port;
    }
    void open(Action a, Player owner, Consumer<Result> done) {
        if(owner==null){openInner(a,null,done,0);return;}
        UUID id=owner.getUniqueId();opening.merge(id,1,Integer::sum);
        long revision=revisions.merge(id,1L,Long::sum);
        try {openInner(a,owner,done,revision);} finally {
            int remaining=opening.get(id)-1;
            if(remaining>0)opening.put(id,remaining);
            else {opening.remove(id);if(!menus.containsKey(id)){views.remove(id);revisions.remove(id);}}
        }
    }
    private void releaseView(UUID owner,Object view) {
        if(views.remove(owner,view)) {if(opening.containsKey(owner))revisions.merge(owner,1L,Long::sum);else revisions.remove(owner);}
    }
    @SuppressWarnings("unchecked")
    private void openInner(Action a, Player owner, Consumer<Result> done,long revision) {
        if (owner == null || !port.valid(a.body(), owner.getUniqueId())) {
            done.accept(Result.rejected("no_owner_online", "owner unavailable in helper world")); return;
        }
        Object origin=custody.computeIfAbsent(a.body(), ignored->new Object());
        var hostLive=port.custody(a.body());
        Object previous=views.get(owner.getUniqueId()),view=new Object();
        java.util.function.BooleanSupplier live=()->views.get(owner.getUniqueId())==view && custody.get(a.body())==origin && hostLive.getAsBoolean();
        String dataClass = port.dataClass(owner.getUniqueId());
        Moderator.Decision title = moderator.moderate((String)a.args().get("title"), dataClass);
        if (title.dropped()) { done.accept(Result.rejected("moderation_dropped", "menu refused")); return; }
        // Validate and moderate everything before replacing an existing view; never partially display.
        Map<Integer, Choice> choices = new HashMap<>();
        Map<Integer, ItemStack> icons = new HashMap<>();
        for (Object value : (List<?>)a.args().get("items")) {
            Map<String,Object> item = (Map<String,Object>)value;
            int slot = ((Number)item.get("slot")).intValue();
            Material material = Material.matchMaterial((String)item.get("icon"));
            if (choices.containsKey(slot) || material == null || !material.isItem() || material.isAir()) {
                done.accept(Result.rejected("unsupported", "duplicate slot or unavailable item icon")); return;
            }
            Moderator.Decision label = moderator.moderate((String)item.get("label"), dataClass);
            if (label.dropped()) { done.accept(Result.rejected("moderation_dropped", "menu refused")); return; }
            ItemStack icon = new ItemStack(material);
            var meta = icon.getItemMeta(); meta.displayName(Component.text(label.text())); icon.setItemMeta(meta);
            icons.put(slot, icon);
            choices.put(slot, new Choice((String)item.get("job"), Collections.unmodifiableMap(new LinkedHashMap<>((Map<String,Object>)item.get("params")))));
        }
        Inventory inventory = Bukkit.createInventory(null, 27, Component.text(title.text()));
        for (var icon : icons.entrySet()) inventory.setItem(icon.getKey(), icon.getValue());
        ItemStack stop = new ItemStack(Material.BARRIER);
        var meta = stop.getItemMeta(); meta.displayName(Component.text("Stop")); stop.setItemMeta(meta);
        inventory.setItem(26, stop);
        Menu menu = new Menu(a.body(), owner.getUniqueId(), inventory, choices, live, view);
        if(!Objects.equals(revisions.get(menu.owner),revision) || views.get(menu.owner)!=previous) {done.accept(Result.rejected("unsupported","menu replaced during moderation"));return;}
        views.put(menu.owner,view);
        // An inventory-open listener can cancel, replace, kill or disconnect reentrantly.
        Menu old = menus.remove(owner.getUniqueId());
        if (old != null && owner.getOpenInventory().getTopInventory() == old.inventory) owner.closeInventory();
        if (!menu.live.getAsBoolean() || !port.valid(menu.body,menu.owner)) {
            releaseView(menu.owner,view);
            done.accept(Result.rejected("unsupported","menu custody lost during close")); return;
        }
        menus.put(owner.getUniqueId(), menu);
        owner.openInventory(inventory);
        if (!menu.live.getAsBoolean() || menus.get(menu.owner) != menu || !menu.enabled || !port.valid(menu.body, menu.owner)
            || owner.getOpenInventory().getTopInventory() != inventory) {
            if (menus.get(menu.owner) == menu) close(menu.owner);
            releaseView(menu.owner,view);
            done.accept(Result.rejected("unsupported", "menu view refused")); return;
        }
        done.accept(new Result("done", "menu_opened", "", Map.of("slots", choices.size())));
    }
    // On loss of runtime keep Stop usable, but never queue/replay a job to a later session.
    void disconnected() { custody.clear(); for (Menu menu : menus.values()) menu.enabled = false; }
    void close(UUID owner) {
        views.remove(owner);
        if(opening.containsKey(owner))revisions.merge(owner,1L,Long::sum);else revisions.remove(owner);
        detach(owner);
    }
    private void detach(UUID owner) {
        Menu menu = menus.remove(owner);
        Player p = Bukkit.getPlayer(owner);
        if (menu != null && p != null && p.getOpenInventory().getTopInventory() == menu.inventory) p.closeInventory();
    }
    void closeBody(String body) {
        custody.remove(body);
        for (Menu menu : List.copyOf(menus.values())) if (menu.body.equals(body)) close(menu.owner);
    }
    void closeAll() { custody.clear(); for (UUID owner : List.copyOf(menus.keySet())) close(owner); }
    @EventHandler(priority = EventPriority.HIGHEST)
    public void click(InventoryClickEvent event) {
        Menu menu = menus.get(event.getWhoClicked().getUniqueId());
        if (menu == null || event.getView().getTopInventory() != menu.inventory) return;
        boolean denied = event.isCancelled();
        event.setCancelled(true); // Includes bottom inventory, hotbar, shift, drops and double clicks.
        if (denied || menu.consumed || !(event.getWhoClicked() instanceof Player p)
            || !p.getUniqueId().equals(menu.owner) || (event.getClick() != ClickType.LEFT && event.getClick() != ClickType.RIGHT)) return;
        int slot = event.getRawSlot();
        if (slot == 26) {
            menu.consumed = true;
            port.stop(menu.body); // Local server action, deliberately independent of connection.
            p.sendMessage(Component.text("helper: stopped"));
            plugin.getServer().getScheduler().runTask(plugin, () -> { if (menus.get(menu.owner) == menu) close(menu.owner); });
        } else if (menu.enabled && menu.choices.containsKey(slot) && port.valid(menu.body, menu.owner)) {
            menu.consumed = true;
            Choice choice = menu.choices.get(slot);
            plugin.getServer().getScheduler().runTask(plugin, () -> {
                // Closing/replacement, kill, logout or disconnect before this tick invalidates choice.
                if (!menu.live.getAsBoolean() || menus.get(menu.owner) != menu || !menu.enabled || !port.valid(menu.body, menu.owner)
                    || p.getOpenInventory().getTopInventory() != menu.inventory) return;
                try {
                    detach(menu.owner);
                    if (menu.live.getAsBoolean() && port.valid(menu.body,menu.owner)) port.chosen(menu.body, choice.job(), choice.params());
                } finally { releaseView(menu.owner,menu.view); }
            });
        }
    }
    @EventHandler(priority = EventPriority.HIGHEST)
    public void drag(InventoryDragEvent event) {
        Menu menu = menus.get(event.getWhoClicked().getUniqueId());
        if (menu != null && event.getView().getTopInventory() == menu.inventory) event.setCancelled(true);
    }
    @EventHandler public void closed(InventoryCloseEvent event) {
        Menu menu = menus.get(event.getPlayer().getUniqueId());
        if (menu != null && event.getInventory() == menu.inventory) { menus.remove(menu.owner);releaseView(menu.owner,menu.view); }
    }
}
