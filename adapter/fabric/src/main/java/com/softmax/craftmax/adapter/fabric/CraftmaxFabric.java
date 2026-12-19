package com.softmax.craftmax.adapter.fabric;

import java.nio.file.*;
import java.util.Properties;
import net.fabricmc.api.DedicatedServerModInitializer;
import net.fabricmc.loader.api.FabricLoader;
import net.fabricmc.fabric.api.command.v2.CommandRegistrationCallback;
import net.fabricmc.fabric.api.event.lifecycle.v1.*;
import net.fabricmc.fabric.api.message.v1.ServerMessageEvents;

/** Dedicated-server entrypoint: no client entrypoints, custom packets or resource packs. */
public final class CraftmaxFabric implements DedicatedServerModInitializer {
    private static FabricRuntime runtime;
    /** Host call on the server thread only. No retry, spawn, removal or implicit mesh authority. */
    public static boolean handoff(String helper,String source,String target) {
        return runtime!=null && runtime.handoff(helper,source,target);
    }
    /** Called before vanilla target resolution, since helpers are not player entities. */
    public static boolean routeWhisper(net.minecraft.commands.CommandSourceStack source,String command) {
        return FabricCommands.whisper(source,command,()->runtime);
    }
    /** Server-thread hook from BlockItemMixin and the break event. */
    public static void playerEdit(net.minecraft.world.entity.player.Player player,net.minecraft.world.level.Level level,net.minecraft.core.BlockPos pos,
                                  net.minecraft.world.level.block.state.BlockState from,net.minecraft.world.level.block.state.BlockState to) {
        if(runtime!=null) runtime.playerEdit(player,level,pos,from,to);
    }
    @Override public void onInitializeServer() {
        net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents.AFTER.register((level,player,pos,state,entity)->
            playerEdit(player,level,pos,state,level.getBlockState(pos)));
        FabricCargo.register();
        FabricChunkRetention.register();
        net.minecraft.core.Registry.register(net.minecraft.core.registries.BuiltInRegistries.TICKET_TYPE,
            net.minecraft.resources.Identifier.parse("craftmax:helper"),FabricChunks.TYPE);
        net.fabricmc.fabric.api.event.player.UseEntityCallback.EVENT.register((player,world,hand,entity,hit)-> {
            if(entity.entityTags().contains("craftmax.helper")) {
                if(runtime!=null && player instanceof net.minecraft.server.level.ServerPlayer p && hand==net.minecraft.world.InteractionHand.MAIN_HAND) runtime.clicked(p,entity);
                return net.minecraft.world.InteractionResult.FAIL;
            }
            if(entity.entityTags().contains(FabricVillagers.TAG)) return runtime!=null && player instanceof net.minecraft.server.level.ServerPlayer p?runtime.villagers.click(p,hand,entity):net.minecraft.world.InteractionResult.FAIL;
            return net.minecraft.world.InteractionResult.PASS;
        });
        net.fabricmc.fabric.api.event.player.UseBlockCallback.EVENT.register((player,world,hand,hit)-> {
            if(runtime!=null && player instanceof net.minecraft.server.level.ServerPlayer p && hand==net.minecraft.world.InteractionHand.MAIN_HAND
                && p.getItemInHand(hand).is(net.minecraft.world.item.Items.STICK) && runtime.select(p,hit.getBlockPos())) return net.minecraft.world.InteractionResult.FAIL;
            return net.minecraft.world.InteractionResult.PASS;
        });
        net.fabricmc.fabric.api.entity.event.v1.ServerEntityLevelChangeEvents.AFTER_PLAYER_CHANGE_LEVEL.register((player,origin,destination)-> {
            if(runtime!=null) runtime.clearSelection(player.getUUID());
        });

        CommandRegistrationCallback.EVENT.register((dispatcher,registries,environment)->FabricCommands.register(dispatcher,()->runtime));
        net.fabricmc.fabric.api.networking.v1.ServerPlayConnectionEvents.DISCONNECT.register((handler,server)->{if(runtime!=null)runtime.ownerLeft(handler.player);});
        ServerLifecycleEvents.SERVER_STARTED.register(server -> server.execute(() -> {
            try {
                Path dir=FabricLoader.getInstance().getConfigDir().resolve("craftmax"); Files.createDirectories(dir);
                Path file=dir.resolve("adapter.properties");
                if(!Files.exists(file)) Files.writeString(file,"bind=127.0.0.1\nport=25680\nserver-name=fabric-a\nauth=token\ntransport=ws\ntoken-file=token\nmax-helpers-per-owner=1\n");
                Properties config=new Properties(); try(var in=Files.newInputStream(file)) { config.load(in); }
                runtime=new FabricRuntime(server,dir,config,FabricHostIntegration::resolve); runtime.start();
            } catch(Exception e) { throw new IllegalStateException("CraftMax Fabric initialization failed closed (configure config/craftmax/token)",e); }
        }));
        ServerTickEvents.END_SERVER_TICK.register(server -> server.execute(()->{if(runtime!=null) runtime.tick();}));
        ServerEntityEvents.ENTITY_LOAD.register((entity,level)->level.getServer().execute(()->{if(runtime!=null) runtime.adopt(entity);}));
        ServerEntityEvents.ENTITY_UNLOAD.register((entity,level)->level.getServer().execute(()->{if(runtime!=null) runtime.unloaded(entity);}));
        ServerMessageEvents.CHAT_MESSAGE.register((message,sender,params)->sender.level().getServer().execute(()->{if(runtime!=null) runtime.heard(sender,message.signedContent());}));
        ServerLifecycleEvents.SERVER_STOPPING.register(server -> {if(runtime!=null) {runtime.stop(); runtime=null;}});
    }
}
