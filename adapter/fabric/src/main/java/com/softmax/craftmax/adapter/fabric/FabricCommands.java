package com.softmax.craftmax.adapter.fabric;

import com.mojang.brigadier.CommandDispatcher;
import net.minecraft.commands.arguments.StringArgument;
import com.softmax.craftmax.adapter.core.StagedOpening;
import com.softmax.craftmax.adapter.core.HelperMood;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.function.Supplier;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.permissions.Permissions;
import net.minecraft.server.permissions.PermissionCheck;

/** All native reads, authorization and mutation execute synchronously on the server thread. */
final class FabricCommands {
    static boolean staff(CommandSourceStack s) { return s.permissions().hasPermission(Permissions.COMMANDS_GAMEMASTER); }
    static final Set<String> STAFF=Set.of("open","class","kill","release","hud","mood","spawn-for");
    static boolean whisper(CommandSourceStack source,String command,Supplier<FabricRuntime> supplier) {
        String[] words=Commands.trimOptionalPrefix(command).strip().split("\\s+",3);
        if(words.length!=3 || !Set.of("msg","tell","w","minecraft:msg","minecraft:tell","minecraft:w").contains(words[0].toLowerCase(Locale.ROOT))) return false;
        FabricRuntime r=supplier.get(); ServerPlayer player=source.getPlayer();
        return r!=null && source.getServer()==r.server && player!=null && r.whisper(player,words[1],words[2]);
    }
    static void register(CommandDispatcher<CommandSourceStack> dispatcher,Supplier<FabricRuntime> runtime) {
        var root=Commands.literal("helper").executes(c->execute(c.getSource(),"help","",runtime));
        for(String op:List.of("claim","spawn","dismiss","status","away","open","class","kill","release","hud","mood","spawn-for","help")) {
            // Staff literals remain parseable so denied chat commands receive an explicit refusal.
            // Authorization is checked at execution, never inferred from command-tree visibility.
            var node=Commands.literal(op)
                .executes(c->execute(c.getSource(),op,"",runtime));
            if(!Set.of("claim","help","status").contains(op)) node.then(Commands.argument("args",StringArgument.greedyString()).executes(c->execute(c.getSource(),op,StringArgument.getString(c,"args"),runtime)));
            root.then(node);
        }
        dispatcher.register(root);
        dispatcher.register(Commands.literal("villager").requires(Commands.hasPermission(new PermissionCheck.Require(Permissions.COMMANDS_GAMEMASTER)))
            .then(Commands.argument("args",StringArgument.greedyString()).executes(c->{
                var source=c.getSource();var r=runtime.get();if(r==null || !staff(source))return 0;
                source.getServer().execute(()->{
                    try {
                        String raw=StringArgument.getString(c,"args").strip();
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
        FabricRuntime r=supplier.get(); if(r==null) return reject(source,op,"CraftMax runtime unavailable");
        if(source.getServer()!=r.server) return reject(source,op,"CraftMax server mismatch");
        if(STAFF.contains(op) && !staff(source)) return reject(source,op,"helper: operator only");
            try {
                r.assertThread(); String[] a=args.isBlank()?new String[0]:args.strip().split("\\s+");
                ServerPlayer p=source.getPlayer(); UUID owner=p==null?null:p.getUUID();
                String message;
                switch(op) {
                    case "help" -> message="/helper claim | spawn [name] [allay|golem] | dismiss [name] | status | away on|off"+(staff(source)?" | open all|none|share <percent>|list <player|uuid...>|status | class <player|uuid> minor|adult | kill|release <name|id|all> | hud <bodyId> [--mood idle|listening|thinking|revising|working|snag|done] <text|clear|off>":"");
                    case "claim" -> {
                        if(p==null) throw new IllegalArgumentException("player required");
                        r.state.claim(owner,new FabricState.Claim(p.level().dimension().identifier().toString(),p.blockPosition().getX(),p.blockPosition().getZ()));
                        r.clearSelection(owner);
                        message="helper: claimed "+(2*r.state.claimRadius)+" x "+(2*r.state.claimRadius)+" plot, full world height. Existing claims cannot be moved.";
                    }
                    case "spawn" -> {
                        if(p==null || a.length>2 || a.length==2 && !Set.of("allay","golem").contains(a[1])) throw new IllegalArgumentException("spawn [name] [allay|golem]");
                        r.checkHelperCapacity(owner);
                        String name=r.state.spawnName(owner,a.length==0?null:a[0]);
                        if(a.length==2 && a[1].equals("golem")) r.spawn(p,name,"golem"); else r.spawn(p,name);
                        message="helper: spawned [AI] "+name;
                    }
                    case "spawn-for" -> {
                        if (!r.flightdeckSpawn || source.getEntity()!=null ||
                            !source.permissions().hasPermission(Permissions.COMMANDS_OWNER) ||
                            a.length<5 || a.length>6 || !a[0].matches("p_[A-Za-z0-9_-]{1,70}") ||
                            !a[1].matches("h_[A-Za-z0-9_-]{1,70}") ||
                            !Set.of("allay","golem").contains(a[4]) || a.length==6 && !a[5].matches("[A-Za-z0-9]{1,16}"))
                            throw new IllegalArgumentException("helper: spawn unavailable");
                        var owners=r.server.getPlayerList().getPlayers().stream()
                            .filter(player->a[0].equals(r.state.playerId(player.getUUID()))).limit(2).toList();
                        if (owners.size()!=1) throw new IllegalArgumentException("helper: spawn unavailable");
                        var player=owners.getFirst();
                        var anchor=r.bodies.get(a[1]);
                        java.util.function.BooleanSupplier admit=()->anchor!=null && r.bodies.get(a[1])==anchor
                            && anchor.owner()==player && a[3].equals(anchor.presenceEpoch)
                            && r.endpoint.connected(r.connection,a[2]);
                        if (!admit.getAsBoolean()) throw new IllegalArgumentException("helper: spawn unavailable");
                        r.checkHelperCapacity(player.getUUID()); // A full roster says so before any name refusal.
                        String name=r.state.spawnName(player.getUUID(),a.length==6?a[5]:null);
                        message="helper: spawned "+r.spawn(player,name,a[4],admit);
                    }
                    case "dismiss" -> {
                        if(p==null || a.length>1) throw new IllegalArgumentException("dismiss [name]");
                        // Dismiss is always owner-scoped, including for operators. Missing/unloaded
                        // records are deliberately selected from persisted state, not live bodies.
                        var owned=r.state.helpers.values().stream().filter(h->h.owner().equals(owner)).toList();
                        if(a.length==0) {
                            if(owned.isEmpty()) throw new IllegalArgumentException("helper: you have no helper to dismiss");
                            if(owned.size()>1) throw new IllegalArgumentException("helper: use /helper dismiss <name>; you have several helpers: "
                                +String.join(", ",owned.stream().map(FabricState.Helper::name).toList()));
                            r.dismiss(owned.getFirst());
                        }
                        else r.dismiss(r.resolveHelper(owner,a[0]));
                        message="helper: dismissed";
                    }

                    case "hud", "mood" -> {
                        var request=FabricHud.parse(args);var body=r.bodies.get(request.body());
                        var recipient=body==null?null:body.owner();
                        if(body==null)throw new IllegalArgumentException("helper: HUD body not found");
                        if(recipient==null)throw new IllegalArgumentException("helper: HUD owner offline");
                        if(!r.current(body))throw new IllegalArgumentException("helper: HUD body is not current");
                        // Owner subtitles do not depend on the in-world projection gate.
                        if(op.equals("hud"))body.hud.renderSubtitle(recipient,request.text());
                        if(r.visible(body)) {
                            if(op.equals("hud"))body.hud.set(request);
                            body.presence.status(request.text(),HelperMood.parse(request.mood().isEmpty()?FabricHud.inferMood(request.text()):request.mood()),op.equals("hud"));
                        } else if(op.equals("mood"))throw new IllegalArgumentException("helper: HUD in-world projection unavailable");
                        message="helper: HUD updated";
                    }
                    case "status" -> message="CraftMax: "+(r.endpoint.connected()?"connected":"disconnected")+", safety="+(r.healthy && r.audit.healthy()?"healthy":"locked")+", helpers="+r.state.helpers.values().stream().filter(h->staff(source) || h.owner().equals(owner)).map(h->h.name()+" ("+h.id()+")"+(r.state.kills.killed(h.id())?" killed":"")).toList();
                    case "away" -> {if(p==null || a.length!=1 || !Set.of("on","off").contains(a[0])) throw new IllegalArgumentException("away on|off");r.away(owner,a[0].equals("on"));message="Away work "+a[0];}
                    case "kill", "release" -> {
                        if(a.length!=1) throw new IllegalArgumentException(op+" <name|id|all>");
                        // Staff act on every owner's match: default names repeat across players.
                        var ids=a[0].equals("all") || r.villagers.villagers.containsKey(a[0])?List.of(a[0]):r.helperIds(a[0]);
                        r.kill(ids,op.equals("kill"));message=op+" persisted";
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
            } catch(Exception e) {return reject(source,op,e instanceof java.io.IOException?"Persistence failed; do not assume a change committed":Objects.toString(e.getMessage(),"command failed"));}
        return 1;
    }
    private static int reject(CommandSourceStack source,String op,String reason) {
        if(op.equals("hud"))java.util.logging.Logger.getLogger("CraftMaxFabric").warning("helper hud rejected: "+reason);
        source.sendFailure(Component.literal(reason));
        return 0;
    }
    record HudStatus(String body,String text,HelperMood mood) {}
    static HudStatus parseHud(String raw) {
        var request=FabricHud.parse(raw);
        return new HudStatus(request.body(),request.text(),HelperMood.parse(request.mood().isEmpty()?FabricHud.inferMood(request.text()):request.mood()));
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
