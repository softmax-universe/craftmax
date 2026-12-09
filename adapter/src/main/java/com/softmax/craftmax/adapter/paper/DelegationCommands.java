package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.OwnerDelegation;
import java.io.IOException;
import java.util.*;
import java.util.function.*;
import org.bukkit.Bukkit;
import org.bukkit.entity.Player;

/** Main-thread command/policy bridge; persistence never runs on the server tick. */
final class DelegationCommands implements AutoCloseable {
    private final AdapterPlugin plugin;
    private final OwnerDelegation authority;
    private final Function<UUID,String> classification;
    private final Consumer<UUID> changed;
    private final Map<UUID,String> epochs=new HashMap<>();
    DelegationCommands(AdapterPlugin plugin, Function<UUID,String> classification, Consumer<UUID> changed) throws IOException {
        this.plugin=plugin; this.classification=classification; this.changed=changed;
        authority=new OwnerDelegation(plugin.getDataFolder().toPath().resolve("delegates.txt"),
            plugin.getConfig().getBoolean("delegation.enabled",false),
            plugin.getConfig().getBoolean("delegation.allow-minors",false));
    }
    boolean allowed(UUID owner, UUID player) { return owner.equals(player) || authority.allowed(owner,classification.apply(owner),player); }
    String epoch(UUID owner) { return epochs.computeIfAbsent(owner,k->UUID.randomUUID().toString()); }
    void rotate(UUID owner) { epochs.put(owner,UUID.randomUUID().toString()); }
    boolean valid(UUID owner, Map<String,String> grant, Function<UUID,String> id) {
        return grant.isEmpty() || epoch(owner).equals(grant.get("epoch"))
            && roster(owner,id).contains(grant.get("player"));
    }
    List<String> roster(UUID owner, Function<UUID,String> id) {
        return authority.delegates(owner,classification.apply(owner)).stream().map(id).sorted().toList();
    }
    boolean command(Player owner, String[] args) {
        if(args.length!=3 || !Set.of("add","remove").contains(args[1])) return false;
        Player target=Bukkit.getPlayerExact(args[2]);
        // Removal also accepts a canonical UUID, so offline grants can always be revoked.
        UUID delegate=target==null ? uuid(args[2]) : target.getUniqueId();
        if(delegate==null) { owner.sendMessage("helper: player must be online (or use UUID for removal)"); return true; }
        boolean add=args[1].equals("add");
        if(add && target==null) { owner.sendMessage("helper: delegate must be online"); return true; }
        var future=authority.change(owner.getUniqueId(),classification.apply(owner.getUniqueId()),delegate,add);
        if(!add) { rotate(owner.getUniqueId()); changed.accept(owner.getUniqueId()); } // Fence before any asynchronous completion.
        owner.sendMessage(add ? "helper: delegation pending durable confirmation" : "helper: delegate revoked; persistence pending");
        future.thenAccept(ok -> {
            if(!plugin.isEnabled()) return;
            plugin.getServer().getScheduler().runTask(plugin,()->{
                // Failed writes may poison every grant; publish the current authoritative roster.
                rotate(owner.getUniqueId()); changed.accept(owner.getUniqueId());
                owner.sendMessage(ok ? "helper: delegation saved" : "helper: delegation denied or storage failed; check host policy and logs");
                if(!ok) plugin.getLogger().warning("Delegation change denied or not durable; inspect delegates.txt.poison before restart");
            });
        });
        return true;
    }
    private UUID uuid(String s) {
        try { UUID id=UUID.fromString(s); return id.toString().equals(s)?id:null; }
        catch(IllegalArgumentException e) { return null; }
    }
    public void close() { authority.close(); }
}
