package com.softmax.craftmax.adapter.fabric;

import com.mojang.brigadier.CommandDispatcher;
import com.mojang.brigadier.arguments.StringArgumentType;
import com.softmax.craftmax.adapter.core.StagedOpening;
import java.util.*;
import java.util.function.Supplier;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.permissions.Permissions;

/** Permission checks exist both in Brigadier visibility and at the execution boundary. */
final class FabricCommands {
    static boolean staff(CommandSourceStack s) { return s.permissions().hasPermission(Permissions.COMMANDS_GAMEMASTER); }
    static final Set<String> STAFF=Set.of("open","class","kill","release");
    static boolean whisper(CommandSourceStack source,String command,Supplier<FabricRuntime> supplier) {
        String[] words=Commands.trimOptionalPrefix(command).strip().split("\\s+",3);
        if(words.length!=3 || !Set.of("msg","tell","w","minecraft:msg","minecraft:tell","minecraft:w").contains(words[0].toLowerCase(Locale.ROOT))) return false;
        FabricRuntime r=supplier.get(); ServerPlayer player=source.getPlayer();
        return r!=null && source.getServer()==r.server && player!=null && r.whisper(player,words[1],words[2]);
    }
    static void register(CommandDispatcher<CommandSourceStack> dispatcher,Supplier<FabricRuntime> runtime) {
        var root=Commands.literal("helper").executes(c->execute(c.getSource(),"help","",runtime));
        for(String op:List.of("claim","spawn","dismiss","status","away","open","class","kill","release","help")) {
            var node=Commands.literal(op).requires(s->STAFF.contains(op)?staff(s):s.isPlayer() || op.equals("help") || op.equals("status"))
                .executes(c->execute(c.getSource(),op,"",runtime));
            if(!Set.of("claim","help","status").contains(op)) node.then(Commands.argument("args",StringArgumentType.greedyString()).executes(c->execute(c.getSource(),op,StringArgumentType.getString(c,"args"),runtime)));
            root.then(node);
        }
        dispatcher.register(root);
        dispatcher.register(Commands.literal("villager").requires(FabricCommands::staff)
            .then(Commands.argument("args",StringArgumentType.greedyString()).executes(c->{
                var source=c.getSource();var r=runtime.get();if(r==null || !staff(source))return 0;
                source.getServer().execute(()->{
                    try {
                        String raw=StringArgumentType.getString(c,"args").strip();
                        String[] quest=raw.split("\\s+",3);
                        if(quest.length==3 && quest[0].equals("quest")) {
                            var player=r.server.getPlayerList().getPlayerByName(quest[1]);
                            r.villagers.quest(player,quest[2]);source.sendSuccess(()->Component.literal("villager: quest state set"),false);return;
                        }
                        String[] a=raw.split("\\s+");
                        if(a.length==1 && a[0].equals("clear")){r.villagers.clear();source.sendSuccess(()->Component.literal("villager: cleared"),false);return;}
                        if((a.length!=5 && a.length!=6)||!a[0].equals("spawn") || a.length==6 && !a[5].equals("mobile"))throw new IllegalArgumentException("villager spawn <name> <x> <y> <z> [mobile] | clear");
                        String id=r.villagers.spawn(source.getLevel(),a[1],Double.parseDouble(a[2]),Double.parseDouble(a[3]),Double.parseDouble(a[4]),a.length==6);
                        source.sendSuccess(()->Component.literal("villager: spawned "+id),false);
                    }catch(Exception e){source.sendFailure(Component.literal(Objects.toString(e.getMessage(),"villager command failed")));}
                });return 1;
            })));
    }
    static int execute(CommandSourceStack source,String op,String args,Supplier<FabricRuntime> supplier) {
        FabricRuntime r=supplier.get(); if(r==null) {source.sendFailure(Component.literal("CraftMax unavailable"));return 0;}
        if(STAFF.contains(op) && !staff(source)) {source.sendFailure(Component.literal("Operator permission required"));return 0;}
        // Even console and chat entry paths marshal mutations through MinecraftServer#execute.
        source.getServer().execute(()->{
            try {
                r.assertThread(); String[] a=args.isBlank()?new String[0]:args.strip().split("\\s+");
                ServerPlayer p=source.getPlayer(); UUID owner=p==null?null:p.getUUID();
                String message;
                switch(op) {
                    case "help" -> message="/helper claim | spawn <name> | dismiss <name> | status | away off"+(staff(source)?" | open all|none|share <percent>|list <uuid...> | class <uuid> minor|adult | kill|release <name|id|all>":"");
                    case "claim" -> {
                        if(p==null) throw new IllegalArgumentException("player required");
                        r.state.claim(owner,new FabricState.Claim(p.level().dimension().identifier().toString(),p.blockPosition().getX(),p.blockPosition().getZ()));
                        message="Claimed 32x32 plot, full world height. Existing claims cannot be moved.";
                    }
                    case "spawn" -> {if(p==null || a.length<1 || a.length>2) throw new IllegalArgumentException("spawn <name> [allay|golem]");r.spawn(p,a[0],a.length==2?a[1]:"allay");message="Spawned [AI] "+a[0];}
                    case "dismiss" -> {if(p==null || a.length!=1) throw new IllegalArgumentException("dismiss <name>");r.dismiss(r.resolveHelper(owner,a[0],staff(source)));message="Dismissed";}
                    case "status" -> message="CraftMax: "+(r.endpoint.connected()?"connected":"disconnected")+", safety="+(r.healthy && r.audit.healthy()?"healthy":"locked")+", helpers="+r.state.helpers.values().stream().filter(h->staff(source) || h.owner().equals(owner)).map(h->h.name()+" ("+h.id()+")"+(r.state.kills.killed(h.id())?" killed":"")).toList();
                    case "away" -> {if(p==null || a.length!=1 || !Set.of("on","off").contains(a[0])) throw new IllegalArgumentException("away on|off");r.away(owner,a[0].equals("on"));message="Away work "+a[0];}
                    case "kill", "release" -> {
                        if(a.length!=1) throw new IllegalArgumentException(op+" <name|id|all>");
                        String id=a[0].equals("all")?"all":r.villagers.villagers.containsKey(a[0])?a[0]:r.resolveHelper(owner,a[0],true).id();r.kill(id,op.equals("kill"));message=op+" persisted";
                    }
                    case "class" -> {
                        if(a.length!=2 || !Set.of("minor","adult").contains(a[1])) throw new IllegalArgumentException("class <uuid> minor|adult");
                        UUID id=UUID.fromString(a[0]); String oldClass=r.state.dataClass(id); String previous=r.state.classes.put(id,a[1]);
                        try {r.state.save();} catch(java.io.IOException e) {if(previous==null)r.state.classes.remove(id);else r.state.classes.put(id,previous);throw e;}
                        if(!oldClass.equals(a[1])) for(FabricBody b:r.bodies.values()) if(b.helper.owner().equals(id)) {b.runner.cancel("switched_off");r.appeared(b);r.state(b);}
                        message="Data class persisted";
                    }
                    case "open" -> {
                        if(a.length==0) throw new IllegalArgumentException("open all|none|share <percent>|list <uuid...>");
                        StagedOpening next;
                        if(a[0].equals("share") && a.length==2) next=new StagedOpening("share",Integer.parseInt(a[1]),Set.of());
                        else if(a[0].equals("list")) {Set<UUID> ids=new HashSet<>();for(int i=1;i<a.length;i++)ids.add(UUID.fromString(a[i]));next=new StagedOpening("list",0,ids);}
                        else if(Set.of("all","none").contains(a[0]) && a.length==1) next=new StagedOpening(a[0],0,Set.of());
                        else throw new IllegalArgumentException("invalid opening");
                        r.opening(next);
                        message="Opening persisted";
                    }
                    default -> throw new IllegalArgumentException("unknown command");
                }
                source.sendSuccess(()->Component.literal(message),false);
            } catch(Exception e) {source.sendFailure(Component.literal(e instanceof java.io.IOException?"Persistence failed; do not assume a change committed":Objects.toString(e.getMessage(),"command failed")));}
        });
        return 1;
    }
}
