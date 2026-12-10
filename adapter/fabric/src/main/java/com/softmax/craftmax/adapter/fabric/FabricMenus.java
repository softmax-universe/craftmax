package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import net.minecraft.core.component.DataComponents;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.SimpleContainer;
import net.minecraft.world.SimpleMenuProvider;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.inventory.*;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;

/** Server inventory identity and originating transport authorize choices, never client item data. */
final class FabricMenus {
    record Choice(String job,Map<String,Object> params) {}
    final FabricRuntime runtime;
    final Map<UUID,JobMenu> menus=new HashMap<>();
    final Map<UUID,Object> views=new HashMap<>();
    final Map<UUID,Integer> opening=new HashMap<>();
    final Map<UUID,Long> revisions=new HashMap<>();
    FabricMenus(FabricRuntime runtime) {this.runtime=runtime;}
    boolean valid(FabricBody body,ServerPlayer player,Object session) {
        return session!=null && runtime.connection==session && runtime.endpoint.connected(session)
            && runtime.bodies.get(body.helper.id())==body && !body.entity.isRemoved() && body.entity.isAlive() && runtime.visible(body) && body.owner()==player;
    }
    Result open(Action action,FabricBody body) {
        UUID id=body.helper.owner();opening.merge(id,1,Integer::sum);
        long revision=revisions.merge(id,1L,Long::sum);
        try {return openInner(action,body,revision);} finally {
            int remaining=opening.get(id)-1;
            if(remaining>0)opening.put(id,remaining);
            else {opening.remove(id);if(!menus.containsKey(id)){views.remove(id);revisions.remove(id);}}
        }
    }
    private void releaseView(UUID owner,Object view) {
        if(views.remove(owner,view)) {if(opening.containsKey(owner))revisions.merge(owner,1L,Long::sum);else revisions.remove(owner);}
    }
    @SuppressWarnings("unchecked")
    private Result openInner(Action action,FabricBody body,long revision) {
        ServerPlayer player=body.owner(); Object session=runtime.connection;
        if(player==null || !valid(body,player,session)) return Result.rejected("no_owner_online","owner unavailable");
        long generation=body.generation();Object previous=views.get(player.getUUID());
        var title=runtime.moderator.moderate((String)action.args().get("title"),runtime.dataClass(body.helper.owner()));
        if(title.dropped()) return Result.rejected("moderation_dropped","menu title refused");
        var choices=new HashMap<Integer,Choice>(); SimpleContainer contents=new SimpleContainer(27);
        for(Object value:(List<?>)action.args().get("items")) {
            Map<String,Object> item=(Map<String,Object>)value; int slot=((Number)item.get("slot")).intValue();
            Identifier id=Identifier.tryParse((String)item.get("icon"));
            var icon=id==null?Items.AIR:BuiltInRegistries.ITEM.getValue(id);
            if(slot<0 || slot>=26 || choices.containsKey(slot) || icon==null || icon==Items.AIR) return Result.rejected("unsupported","invalid menu icon or slot");
            var label=runtime.moderator.moderate((String)item.get("label"),runtime.dataClass(body.helper.owner()));
            if(label.dropped()) return Result.rejected("moderation_dropped","menu label refused");
            ItemStack stack=new ItemStack(icon);stack.set(DataComponents.CUSTOM_NAME,Component.literal(label.text()));contents.setItem(slot,stack);
            choices.put(slot,new Choice((String)item.get("job"),Collections.unmodifiableMap(new LinkedHashMap<>((Map<String,Object>)item.get("params")))));
        }
        ItemStack stop=new ItemStack(Items.BARRIER);stop.set(DataComponents.CUSTOM_NAME,Component.literal("Stop"));contents.setItem(26,stop);
        if(!Objects.equals(revisions.get(player.getUUID()),revision) || views.get(player.getUUID())!=previous || body.generation()!=generation || !valid(body,player,session)) return Result.rejected("unsupported","menu custody lost during moderation");
        Object view=new Object();views.put(player.getUUID(),view);
        detach(player.getUUID());
        if(views.get(player.getUUID())!=view || body.generation()!=generation || !valid(body,player,session)) {releaseView(player.getUUID(),view);return Result.rejected("unsupported","menu custody lost during close");}
        var opened=player.openMenu(new SimpleMenuProvider((id,inventory,owner)->{
            if(views.get(player.getUUID())!=view || body.generation()!=generation || !valid(body,player,session))return null;
            JobMenu menu=new JobMenu(id,inventory,contents,body,player,session,Map.copyOf(choices),view);
            menus.put(player.getUUID(),menu);return menu;
        },Component.literal(title.text())));
        JobMenu menu=menus.get(player.getUUID());
        if(opened.isEmpty() || menu==null || menu.view!=view || player.containerMenu!=menu || body.generation()!=generation || !valid(body,player,session)) {
            if(menu!=null && menu.view==view)close(player.getUUID());releaseView(player.getUUID(),view);return Result.rejected("unsupported","menu open refused");
        }
        return new Result("done","menu_opened","",Map.of("slots",choices.size()));
    }
    void close(UUID owner) {
        views.remove(owner);
        if(opening.containsKey(owner))revisions.merge(owner,1L,Long::sum);else revisions.remove(owner);
        detach(owner);
    }
    private void detach(UUID owner) {
        JobMenu menu=menus.remove(owner);
        if(menu!=null) { menu.enabled=false; if(menu.player.containerMenu==menu) menu.player.closeContainer(); }
    }
    void disconnected() {menus.values().forEach(menu->menu.enabled=false);}
    void closeBody(String body){for(JobMenu menu:List.copyOf(menus.values()))if(menu.body.helper.id().equals(body))close(menu.player.getUUID());}
    void closeAll() {for(UUID owner:List.copyOf(menus.keySet()))close(owner);}
    final class JobMenu extends ChestMenu {
        final FabricBody body;
        final ServerPlayer player;
        final Object session;
        final Object view;
        final Map<Integer,Choice> choices;
        boolean consumed,enabled=true;
        JobMenu(int id,net.minecraft.world.entity.player.Inventory inventory,SimpleContainer contents,FabricBody body,ServerPlayer player,Object session,Map<Integer,Choice> choices) {
            this(id,inventory,contents,body,player,session,choices,new Object());views.put(player.getUUID(),view);
        }
        JobMenu(int id,net.minecraft.world.entity.player.Inventory inventory,SimpleContainer contents,FabricBody body,ServerPlayer player,Object session,Map<Integer,Choice> choices,Object view) {
            super(MenuType.GENERIC_9x3,id,inventory,contents,3);
            this.body=body;this.player=player;this.session=session;this.choices=choices;
            this.view=view;
        }
        @Override public boolean stillValid(Player player) {return player==this.player && !body.entity.isRemoved() && runtime.bodies.get(body.helper.id())==body;}
        @Override public ItemStack quickMoveStack(Player player,int slot) {return ItemStack.EMPTY;}
        @Override public void clicked(int slot,int button,ContainerInput input,Player player) {
            runtime.assertThread();
            // Do not call vanilla: every inventory mutation path (including bottom slots/drag/drop) is inert.
            if(player!=this.player || this.player.containerMenu!=this || consumed || input!=ContainerInput.PICKUP || button<0 || button>1) return;
            if(slot==26) {
                consumed=true;body.cancel("stopped");close(this.player.getUUID());return;
            }
            Choice choice=choices.get(slot);
            if(!enabled || choice==null || views.get(this.player.getUUID())!=view || !valid(body,this.player,session)) return;
            long generation=body.generation();
            consumed=true;
            try {
            detach(this.player.getUUID());
            var data=new LinkedHashMap<String,Object>();data.put("job",choice.job());data.put("params",choice.params());
            data.put("player",body.ownerId());data.put("data_class",runtime.dataClass(body.helper.owner()));
            // The class provider may revoke session/body custody synchronously.
            // Fence before private reads, not only before publishing their result.
            if(views.get(this.player.getUUID())!=view || body.generation()!=generation || !valid(body,this.player,session)) return;
            data.put("owner_pos",FabricBody.pos(this.player.blockPosition()));data.put("looking_at",FabricRuntime.lookingAt(this.player));data.put("owner_snapshot",body.ownerSnapshot());
            // AgeClassProvider and native view callbacks may synchronously revoke
            // custody. No callback-derived field may follow this final fence.
            if(views.get(this.player.getUUID())==view && body.generation()==generation && valid(body,this.player,session))
                runtime.emit("menu.chosen",body,data);
            } finally {releaseView(this.player.getUUID(),view);}
        }
        @Override public void removed(Player player) {
            // Contents are UI-only; no vanilla extraction or drop on close.
            if(menus.remove(this.player.getUUID(),this))releaseView(this.player.getUUID(),view);
        }
    }
}
