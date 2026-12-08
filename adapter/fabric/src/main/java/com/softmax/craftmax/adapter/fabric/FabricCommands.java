package com.softmax.craftmax.adapter.fabric;

import com.mojang.brigadier.CommandDispatcher;
import com.mojang.brigadier.arguments.StringArgumentType;
import com.softmax.craftmax.adapter.core.StagedOpening;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.function.Supplier;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.permissions.Permissions;

/** All native reads, authorization and mutation execute synchronously on the server thread. */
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
            // Staff literals remain parseable so denied chat commands receive an explicit refusal.
            // Authorization is checked at execution, never inferred from command-tree visibility.
            var node=Commands.literal(op)
                .executes(c->execute(c.getSource(),op,"",runtime));
            if(!Set.of("claim","help","status").contains(op)) node.then(Commands.argument("args",StringArgumentType.greedyString()).executes(c->execute(c.getSource(),op,StringArgumentType.getString(c,"args"),runtime)));
            root.then(node);
        }
        dispatcher.register(root);
    }
    static int execute(CommandSourceStack source,String op,String args,Supplier<FabricRuntime> supplier) {
        if(source.getServer().isSameThread()) return executeOnServer(source,op,args,supplier);
        CompletableFuture<Integer> result=new CompletableFuture<>();
        source.getServer().execute(()->{
            try {result.complete(executeOnServer(source,op,args,supplier));}
            catch(Throwable e) {result.completeExceptionally(e);}
        });
        // RCON reads its captured source output immediately on command return. Do not return
        // before the fenced command (including persistence and its response) has completed.
        return result.join();
    }
    private static int executeOnServer(CommandSourceStack source,String op,String args,Supplier<FabricRuntime> supplier) {
        if(!source.getServer().isSameThread()) throw new IllegalStateException("command off server thread");
        FabricRuntime r=supplier.get(); if(r==null) {source.sendFailure(Component.literal("CraftMax unavailable"));return 0;}
        if(source.getServer()!=r.server) {source.sendFailure(Component.literal("CraftMax unavailable"));return 0;}
        if(STAFF.contains(op) && !staff(source)) {source.sendFailure(Component.literal("helper: operator only"));return 0;}
            try {
                r.assertThread(); String[] a=args.isBlank()?new String[0]:args.strip().split("\\s+");
                ServerPlayer p=source.getPlayer(); UUID owner=p==null?null:p.getUUID();
                String message;
                switch(op) {
                    case "help" -> message="/helper claim | spawn [name] [allay] | dismiss [name] | status | away off"+(staff(source)?" | open all|none|share <percent>|list <player|uuid...>|status | class <player|uuid> minor|adult | kill|release <name|id|all>":"");
                    case "claim" -> {
                        if(p==null) throw new IllegalArgumentException("player required");
                        r.state.claim(owner,new FabricState.Claim(p.level().dimension().identifier().toString(),p.blockPosition().getX(),p.blockPosition().getZ()));
                        r.clearSelection(owner);
                        message="helper: claimed 16 x 16 plot, full world height. Existing claims cannot be moved.";
                    }
                    case "spawn" -> {
                        if(p==null || a.length>2 || a.length==2 && !a[1].equals("allay")) throw new IllegalArgumentException("spawn [name] [allay]");
                        if(r.state.helpers.values().stream().anyMatch(h->h.owner().equals(owner))) throw new IllegalArgumentException("helper: already has a helper (limit 1)");
                        String name=r.state.approvedName(a.length==0?null:a[0]);
                        if(name==null) throw new IllegalArgumentException("helper: name not approved");
                        r.spawn(p,name);message="helper: spawned [AI] "+name;
                    }
                    case "dismiss" -> {
                        if(p==null || a.length>1) throw new IllegalArgumentException("dismiss [name]");
                        // Dismiss is always owner-scoped, including for operators. Missing/unloaded
                        // records are deliberately selected from persisted state, not live bodies.
                        var owned=r.state.helpers.values().stream().filter(h->h.owner().equals(owner)).toList();
                        if(a.length==0) {if(owned.size()>1) throw new IllegalArgumentException("dismiss <name>");if(!owned.isEmpty()) r.dismiss(owned.getFirst());}
                        else r.dismiss(r.resolveHelper(owner,a[0],false));
                        message="helper: dismissed";
                    }
                    case "status" -> message="CraftMax: "+(r.endpoint.connected()?"connected":"disconnected")+", safety="+(r.healthy && r.audit.healthy()?"healthy":"locked")+", helpers="+r.state.helpers.values().stream().filter(h->staff(source) || h.owner().equals(owner)).map(h->h.name()+" ("+h.id()+")"+(r.state.kills.killed(h.id())?" killed":"")).toList();
                    case "away" -> {if(p==null || a.length!=1 || !a[0].equals("off")) throw new IllegalArgumentException("Allay MVP supports away off only; offline work is disabled");message="Away work off";}
                    case "kill", "release" -> {
                        if(a.length!=1) throw new IllegalArgumentException(op+" <name|id|all>");
                        String id=a[0].equals("all")?"all":r.resolveHelper(owner,a[0],true).id();r.kill(id,op.equals("kill"));message=op+" persisted";
                    }
                    case "class" -> {
                        if(a.length!=2 || !Set.of("minor","adult").contains(a[1])) throw new IllegalArgumentException("class <player|uuid> minor|adult");
                        UUID id=playerId(source,a[0]); String oldClass=r.state.dataClass(id); String previous=r.state.classes.put(id,a[1]);
                        try {r.state.save();} catch(java.io.IOException e) {if(previous==null)r.state.classes.remove(id);else r.state.classes.put(id,previous);throw e;}
                        if(!oldClass.equals(a[1])) for(FabricBody b:r.bodies.values()) if(b.helper.owner().equals(id)) {b.runner.cancel("switched_off");r.appeared(b);r.state(b);}
                        message="helper: class "+a[1];
                    }
                    case "open" -> {
                        if(a.length==0 || a.length==1 && a[0].equals("status")) message=openingStatus(r.state.opening);
                        else {StagedOpening next=parseOpening(source,a);r.opening(next);message=openingStatus(next);}
                    }
                    default -> throw new IllegalArgumentException("unknown command");
                }
                source.sendSuccess(()->Component.literal(message),false);
            } catch(Exception e) {source.sendFailure(Component.literal(e instanceof java.io.IOException?"Persistence failed; do not assume a change committed":Objects.toString(e.getMessage(),"command failed")));return 0;}
        return 1;
    }
    static UUID playerId(CommandSourceStack source,String value) {
        ServerPlayer online=source.getServer().getPlayerList().getPlayerByName(value);
        if(online!=null) return online.getUUID();
        UUID id=UUID.fromString(value);
        if(!id.toString().equals(value)) throw new IllegalArgumentException("player must be online or a canonical UUID");
        return id;
    }
    static StagedOpening parseOpening(CommandSourceStack source,String[] args) {
        try {
            if(args.length==1 && Set.of("all","none").contains(args[0])) return new StagedOpening(args[0],0,Set.of());
            if(args.length==2 && args[0].equals("share")) return new StagedOpening("share",Integer.parseInt(args[1]),Set.of());
            if(args.length>=2 && args[0].equals("list")) {
                Set<UUID> ids=new HashSet<>();for(int i=1;i<args.length;i++) ids.add(playerId(source,args[i]));
                return new StagedOpening("list",0,ids);
            }
        } catch(IllegalArgumentException e) {throw new IllegalArgumentException("helper: invalid opening; use open all|none|share <0..100>|list <online names or UUIDs>");}
        throw new IllegalArgumentException("helper: invalid opening; use open all|none|share <0..100>|list <online names or UUIDs>");
    }
    static String openingStatus(StagedOpening opening) {
        return "helper: opening "+opening.mode()+(opening.mode().equals("share")?" "+opening.percent():opening.mode().equals("list")?" "+opening.owners().stream().map(UUID::toString).sorted().toList():"");
    }
}
