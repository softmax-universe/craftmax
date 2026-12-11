package com.softmax.craftmax.fixture;

import com.softmax.craftmax.adapter.fabric.FabricContainerEvents;
import net.minecraft.commands.arguments.StringArgument;
import net.fabricmc.api.DedicatedServerModInitializer;
import net.fabricmc.fabric.api.command.v2.CommandRegistrationCallback;
import net.minecraft.commands.Commands;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.permissions.Permissions;
import net.minecraft.server.permissions.PermissionCheck;
import net.minecraft.world.Container;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.ChestBlock;
import net.minecraft.world.level.block.state.properties.ChestType;

/** Disposable server-only mod, excluded from production adapter packaging. */
public final class FabricProtectionFixture implements DedicatedServerModInitializer {
    private String mode="off", last="none";
    @Override public void onInitializeServer() {
        CommandRegistrationCallback.EVENT.register((dispatcher,registries,environment)->dispatcher.register(
            Commands.literal("cmprotect").requires(Commands.hasPermission(new PermissionCheck.Require(Permissions.COMMANDS_GAMEMASTER)))
                .then(Commands.argument("mode",StringArgument.word()).executes(c->{
                    String next=StringArgument.getString(c,"mode");
                    if(!next.equals("status")) {mode=next;last="none";}
                    c.getSource().sendSuccess(()->Component.literal("protection mode="+mode+" last="+last),false); return 1;
                }))));
        FabricContainerEvents.OPEN.register((owner,pos)->callback("open",owner,pos));
        FabricContainerEvents.TRANSFER.register((owner,pos)->callback("click",owner,pos));
        FabricContainerEvents.PICKUP.register((owner,item)->{
            if(!mode.equals("pickup-deny")) return true;
            mode="off";last="pickup:"+owner.getPlainTextName();return false;
        });
    }
    private boolean callback(String event,ServerPlayer owner,BlockPos pos) {
        if(mode.equals("off") || mode.equals("pickup-deny")) return true;
        if(event.equals("open") && !(mode.equals("open-deny") || mode.startsWith("open-replace"))) return true;
        String current=mode;mode="off";last=event+":"+owner.getPlainTextName()+(event.equals("click")?":MOVE_TO_OTHER_INVENTORY":"");
        if(current.endsWith("-deny")) return false;
        var level=owner.level();
        if(current.contains("replace")) {
            var state=level.getBlockState(pos);
            if(current.endsWith("other") && state.getBlock() instanceof ChestBlock && state.getValue(ChestBlock.TYPE)!=ChestType.SINGLE)
                pos=ChestBlock.getConnectedBlockPos(pos,state);
            last+=":replacement="+pos.getX()+","+pos.getY()+","+pos.getZ();
            var block=level.getBlockState(pos); var old=(Container)level.getBlockEntity(pos);
            ItemStack[] items=new ItemStack[old.getContainerSize()];for(int i=0;i<items.length;i++)items[i]=old.getItem(i).copy();
            // Remove the tile without loot drops; replace it with equal native state.
            level.removeBlockEntity(pos);level.setBlock(pos,Blocks.AIR.defaultBlockState(),Block.UPDATE_CLIENTS);
            level.setBlock(pos,block,Block.UPDATE_CLIENTS);
            var live=(Container)level.getBlockEntity(pos);for(int i=0;i<items.length;i++)live.setItem(i,items[i]);live.setChanged();
        } else if(current.equals("mutate")) {
            ((Container)level.getBlockEntity(pos)).setItem(0,new ItemStack(Items.STONE,7));
        } else if(current.equals("kill")) {
            var server=level.getServer(); server.getCommands().performPrefixedCommand(server.createCommandSourceStack(),"helper kill Pip");
        } else if(current.equals("slow")) {
            try {Thread.sleep(1200);} catch(InterruptedException e) {Thread.currentThread().interrupt();}
        }
        return true;
    }
}
