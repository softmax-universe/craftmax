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
    static void register(CommandDispatcher<CommandSourceStack> dispatcher,Supplier<FabricRuntime> runtime) {
        var root=Commands.literal("helper").executes(c->execute(c.getSource(),"help","",runtime));
        for(String op:List.of("claim","spawn","dismiss","status","away","open","class","kill","release","help")) {
            var node=Commands.literal(op).requires(s->STAFF.contains(op)?staff(s):s.isPlayer() || op.equals("help") || op.equals("status"))
                .executes(c->execute(c.getSource(),op,"",runtime));
            if(!Set.of("claim","help","status").contains(op)) node.then(Commands.argument("args",StringArgumentType.greedyString()).executes(c->execute(c.getSource(),op,StringArgumentType.getString(c,"args"),runtime)));
            root.then(node);
        }
        dispatcher.register(root);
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
                    case "spawn" -> {if(p==null || a.length!=1) throw new IllegalArgumentException("spawn <name>");r.spawn(p,a[0]);message="Spawned [AI] "+a[0];}
                    case "dismiss" -> {if(p==null || a.length!=1) throw new IllegalArgumentException("dismiss <name>");r.dismiss(r.resolveHelper(owner,a[0],staff(source)));message="Dismissed";}
                    case "status" -> message="CraftMax: "+(r.endpoint.connected()?"connected":"disconnected")+", safety="+(r.healthy && r.audit.healthy()?"healthy":"locked")+", helpers="+r.state.helpers.values().stream().filter(h->staff(source) || h.owner().equals(owner)).map(h->h.name()+" ("+h.id()+")"+(r.state.kills.killed(h.id())?" killed":"")).toList();
                    case "away" -> {if(p==null || a.length!=1 || !a[0].equals("off")) throw new IllegalArgumentException("Allay MVP supports away off only; offline work is disabled");message="Away work off";}
                    case "kill", "release" -> {
                        if(a.length!=1) throw new IllegalArgumentException(op+" <name|id|all>");
                        String id=a[0].equals("all")?"all":r.resolveHelper(owner,a[0],true).id();r.kill(id,op.equals("kill"));message=op+" persisted";
                    }
                    case "class" -> {
                        if(a.length!=2 || !Set.of("minor","adult").contains(a[1])) throw new IllegalArgumentException("class <uuid> minor|adult");
                        UUID id=UUID.fromString(a[0]); String previous=r.state.classes.put(id,a[1]);
                        try {r.state.save();} catch(java.io.IOException e) {if(previous==null)r.state.classes.remove(id);else r.state.classes.put(id,previous);throw e;}
                        for(FabricBody b:r.bodies.values()) if(b.helper.owner().equals(id)) {b.runner.cancel("interrupted");r.appeared(b);r.state(b);}
                        message="Data class persisted";
                    }
                    case "open" -> {
                        if(a.length==0) throw new IllegalArgumentException("open all|none|share <percent>|list <uuid...>");
                        StagedOpening next;
                        if(a[0].equals("share") && a.length==2) next=new StagedOpening("share",Integer.parseInt(a[1]),Set.of());
                        else if(a[0].equals("list")) {Set<UUID> ids=new HashSet<>();for(int i=1;i<a.length;i++)ids.add(UUID.fromString(a[i]));next=new StagedOpening("list",0,ids);}
                        else if(Set.of("all","none").contains(a[0]) && a.length==1) next=new StagedOpening(a[0],0,Set.of());
                        else throw new IllegalArgumentException("invalid opening");
                        r.state.opening(next);
                        for(FabricBody b:r.bodies.values()) if(!next.allows(b.helper.owner())) {b.runner.cancel("switched_off");r.emit("body.gone",b,Map.of("reason","switched_off"));} else {r.appeared(b);r.state(b);}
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
