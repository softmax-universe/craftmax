package com.softmax.craftmax.fixture;

import com.mojang.brigadier.arguments.StringArgumentType;
import com.softmax.craftmax.adapter.fabric.FabricContainerEvents;
import java.util.*;
import net.fabricmc.api.DedicatedServerModInitializer;
import net.fabricmc.fabric.api.command.v2.CommandRegistrationCallback;
import net.minecraft.commands.Commands;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.server.permissions.Permissions;
import net.minecraft.world.Container;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.ChestBlock;
import net.minecraft.world.level.block.state.properties.ChestType;

/** Disposable opt-in protection adversary. Never included in the production adapter jar. */
public final class ProtectionFixture implements DedicatedServerModInitializer {
    private String mode="off",last="none";
    private static final Set<String> MODES=Set.of("off","open-deny","click-deny","open-replace","click-replace",
        "open-replace-other","click-replace-other","mutate","kill","slow");
    @Override public void onInitializeServer() {
        CommandRegistrationCallback.EVENT.register((dispatcher,registries,environment)->dispatcher.register(
            Commands.literal("cmprotect").requires(s->s.permissions().hasPermission(Permissions.COMMANDS_GAMEMASTER))
                .then(Commands.argument("mode",StringArgumentType.word()).executes(context->{
                    String requested=StringArgumentType.getString(context,"mode");
                    if(!requested.equals("status")) {
                        if(!MODES.contains(requested)) {context.getSource().sendFailure(Component.literal("unsupported protection mode"));return 0;}
                        mode=requested;last="none";
                    }
                    context.getSource().sendSuccess(()->Component.literal("protection mode="+mode+" last="+last),false);return 1;
                }))));
        FabricContainerEvents.BEFORE.register((phase,owner,level,pos,container,action)->{
            if(mode.equals("off")) return true;
            boolean open=phase==FabricContainerEvents.Phase.OPEN;
            if(mode.startsWith("open-")!=open) return true;
            String current=mode;mode="off";
            last=(open?"open:":"click:")+owner.getName().getString()+(open?"":":MOVE_TO_OTHER_INVENTORY");
            switch(current) {
                case "open-deny","click-deny" -> {return false;}
                case "mutate" -> {container.setItem(0,new ItemStack(Items.STONE,7));container.setChanged();}
                case "kill" -> level.getServer().getCommands().performPrefixedCommand(level.getServer().createCommandSourceStack(),"helper kill "+action.body());
                case "slow" -> {try {Thread.sleep(1200);} catch(InterruptedException e) {Thread.currentThread().interrupt();return false;}}
                default -> {
                    BlockPos target=pos;var state=level.getBlockState(pos);
                    if(current.endsWith("other") && state.getBlock() instanceof ChestBlock && state.getValue(ChestBlock.TYPE)!=ChestType.SINGLE) target=ChestBlock.getConnectedBlockPos(pos,state);
                    if(!(level.getBlockEntity(target) instanceof Container original)) return false;
                    var block=level.getBlockState(target);ItemStack[] snapshot=new ItemStack[original.getContainerSize()];
                    for(int i=0;i<snapshot.length;i++) snapshot[i]=original.getItem(i).copy();
                    level.setBlock(target,Blocks.AIR.defaultBlockState(),Block.UPDATE_CLIENTS);
                    level.setBlock(target,block,Block.UPDATE_CLIENTS);
                    if(!(level.getBlockEntity(target) instanceof Container replacement)) return false;
                    for(int i=0;i<snapshot.length;i++) replacement.setItem(i,snapshot[i]);replacement.setChanged();
                }
            }
            return true;
        });
    }
}
