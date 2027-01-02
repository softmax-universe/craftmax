package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.HelperMood;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.Predicate;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.command.ConsoleCommandSender;
import org.bukkit.command.RemoteConsoleCommandSender;
import org.bukkit.configuration.ConfigurationSection;
import org.bukkit.entity.Allay;
import org.bukkit.entity.IronGolem;
import org.bukkit.entity.Mob;
import org.bukkit.entity.Player;
import java.util.Locale;
import java.util.function.Supplier;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.command.TabCompleter;

/** Player-facing command hints; execution and authorization stay with HelperBodies. */
final class HelperCommand implements CommandExecutor, TabCompleter {
    private final CommandExecutor executor;
    private final Supplier<List<String>> names;
    private final Supplier<List<String>> players;

    HelperCommand(CommandExecutor executor, Supplier<List<String>> names, Supplier<List<String>> players) {
        this.executor = executor;
        this.names = names;
        this.players = players;
    }

    @Override public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (args.length == 0 || args[0].equalsIgnoreCase("help")) {
            sender.sendMessage("Helper commands:");
            sender.sendMessage("/helper claim - claim a plot here");
            sender.sendMessage("/helper spawn [name] [allay|golem] - summon your helper");
            sender.sendMessage("/helper dismiss [name] - remove your helper; name required if you have several");
            sender.sendMessage("/helper preview <id> confirm|cancel|move dx dy dz|rotate turns|scale 1..4 - exact ghost revision");
            sender.sendMessage("/helper delegate add|remove <player> - host-gated trusted friend control");
            sender.sendMessage("/helper away <on|off> - allow work while away");
            sender.sendMessage("/helper pair <ABCD-EFGH> [helperName] | unpair - opt-in adult browser voice");
            sender.sendMessage("/helper help - show this help; Tab completes names and options");
            if (sender.hasPermission("craftmax.staff")) {
                sender.sendMessage("Staff: /helper status | class <player> <minor|adult>");
                sender.sendMessage("/helper kill <name|all> | release <name|all>");
                sender.sendMessage("/helper open <all|none|share percent|list players>");
                sender.sendMessage("/helper hud <bodyId> [--mood idle|listening|thinking|revising|working|snag|done] <text|clear>");
            }
            return true;
        }
        return executor.onCommand(sender, command, label, args);
    }

    @Override public List<String> onTabComplete(CommandSender sender, Command command, String alias, String[] args) {
        if (args.length == 0) return List.of();
        boolean staff = sender.hasPermission("craftmax.staff");
        List<String> options = List.of();
        if (args.length == 1) {
            options = new ArrayList<>(List.of("spawn", "dismiss", "claim", "away", "help", "pair", "unpair", "delegate"));
            if (staff) options.addAll(List.of("status", "class", "kill", "release", "open", "hud"));
        } else {
            switch (args[0]) {
                case "spawn" -> {
                    if (args.length == 2) options = names.get();
                    else if (args.length == 3) options = List.of("allay", "golem");
                }
                case "delegate" -> {
                    if (args.length == 2) options = List.of("add", "remove");
                    else if (args.length == 3) options = players.get();
                }
                case "dismiss" -> {
                    if (args.length == 2 && sender instanceof Player player && executor instanceof HelperBodies helpers)
                        options = helpers.ownedHelperNames(player.getUniqueId());
                }
                case "pair" -> { if (args.length == 3) options = names.get(); }
                case "away" -> { if (args.length == 2) options = List.of("on", "off"); }
                case "hud" -> {
                    if (staff && args.length == 3) options = List.of("--mood", "clear");
                    else if (staff && args.length == 4 && args[2].equals("--mood"))
                        options = java.util.Arrays.stream(HelperMood.values()).map(m -> m.name().toLowerCase(Locale.ROOT)).toList();
                }
                case "class" -> {
                    if (staff && args.length == 2) options = players.get();
                    else if (staff && args.length == 3) options = List.of("minor", "adult");
                }
                default -> { }
            }
        }
        String prefix = args[args.length - 1].toLowerCase(Locale.ROOT);
        // Empty, rather than null: never fall back to Bukkit's unrelated player-name suggestions.
        return options.stream().filter(s -> s.toLowerCase(Locale.ROOT).startsWith(prefix)).toList();
    }

    record HudStatus(String text, HelperMood mood) {}

    static HudStatus parseHud(String[] args) {
        if (args.length < 2) throw new IllegalArgumentException();
        int start = 2;
        HelperMood mood = null;
        if (args.length > 2 && args[2].equals("--mood")) {
            if (args.length < 5) throw new IllegalArgumentException();
            mood = HelperMood.parse(args[3]);
            start = 4;
        }
        String text = String.join(" ", java.util.Arrays.copyOfRange(args, start, args.length)).trim();
        if (text.equalsIgnoreCase("clear") || text.isEmpty()) return new HudStatus("", null);
        return new HudStatus(text.substring(0, Math.min(text.length(), 100)), mood);
    }

    /** Parse syntax only; authorization and durable mutation remain with HelperBodies. */
    static com.softmax.craftmax.adapter.core.StagedOpening parseOpening(String[] args,
            java.util.function.Function<String, org.bukkit.entity.Player> onlinePlayer) {
        if (args.length == 2 && java.util.Set.of("all", "none").contains(args[1]))
            return new com.softmax.craftmax.adapter.core.StagedOpening(args[1], 0, java.util.Set.of());
        if (args.length == 3 && args[1].equals("share"))
            return new com.softmax.craftmax.adapter.core.StagedOpening("share", Integer.parseInt(args[2]), java.util.Set.of());
        if (args.length < 3 || !args[1].equals("list")) throw new IllegalArgumentException();
        java.util.Set<java.util.UUID> owners = new java.util.HashSet<>();
        for (String name : java.util.Arrays.copyOfRange(args, 2, args.length)) {
            var player = onlinePlayer.apply(name);
            if (player != null) owners.add(player.getUniqueId());
            else {
                var id = java.util.UUID.fromString(name);
                if (!id.toString().equals(name)) throw new IllegalArgumentException();
                owners.add(id);
            }
        }
        return new com.softmax.craftmax.adapter.core.StagedOpening("list", 0, owners);
    }

    @FunctionalInterface
    interface OwnerSpawn {
        void spawn(Player player, String kind, String name, CommandSender reply, BooleanSupplier admit);
    }

    @FunctionalInterface
    interface SpawnCustody {
        boolean current(Player owner, String anchor, String session, String presence);
    }

    static boolean spawnFor(CommandSender sender, String[] args, boolean enabled,
                            Function<UUID, String> playerId, SpawnCustody custody,
                            OwnerSpawn spawn) {
        // spawn-for <owner> <anchor helper> <hello nonce> <presence epoch> <kind> [name]
        if (!enabled || !(sender instanceof ConsoleCommandSender || sender instanceof RemoteConsoleCommandSender)
                || !sender.hasPermission("craftmax.staff") || args.length < 6 || args.length > 7
                || !args[1].matches("p_[A-Za-z0-9_-]{1,70}") || !args[2].matches("h_[A-Za-z0-9_-]{1,70}")
                || !Set.of("allay", "golem").contains(args[5])
                || args.length == 7 && !args[6].matches("[A-Za-z0-9]{1,16}")) {
            sender.sendMessage("helper: spawn unavailable"); return true;
        }
        var owners = Bukkit.getOnlinePlayers().stream()
            .filter(p -> p.isOnline() && args[1].equals(playerId.apply(p.getUniqueId()))).limit(2).toList();
        if (owners.size() != 1) {
            sender.sendMessage("helper: spawn unavailable"); return true;
        }
        Player owner = owners.getFirst();
        BooleanSupplier admit = () -> custody.current(owner, args[2], args[3], args[4]);
        if (!admit.getAsBoolean()) { sender.sendMessage("helper: spawn unavailable"); return true; }
        spawn.spawn(owner, args[5], args.length == 7 ? args[6] : null, sender, admit);
        return true;
    }

    static Mob spawnMob(Location at, String kind, Consumer<Mob> configure) {
        if (kind.equals("golem")) return at.getWorld().spawn(at, IronGolem.class, configure::accept);
        return at.getWorld().spawn(at, Allay.class, configure::accept);
    }

    /** Merge durable and loaded records by ID; names are never global identifiers. */
    static java.util.Map<String, String> ownedHelpers(ConfigurationSection known, UUID owner,
            java.util.Map<String, HelperBodies.Body> live) {
        var owned = new java.util.LinkedHashMap<String, String>();
        if (known != null) for (String id : known.getKeys(false))
            if (owner.toString().equals(known.getString(id + ".owner")))
                owned.put(id, known.getString(id + ".name", ""));
        live.values().stream().filter(b -> b.owner.equals(owner)).forEach(b -> owned.put(b.id, b.name));
        return owned;
    }

    static HelperBodies.Body dismissTarget(Player player, String[] args, ConfigurationSection known,
            java.util.Map<String, HelperBodies.Body> live) {
        if (args.length > 2) { player.sendMessage("helper: use /helper dismiss [name]"); return null; }
        var owned = ownedHelpers(known, player.getUniqueId(), live);
        var matches = owned.entrySet().stream()
            .filter(e -> args.length == 1 || e.getKey().equals(args[1]) || e.getValue().equalsIgnoreCase(args[1])).toList();
        if (matches.size() > 1) {
            player.sendMessage(args.length == 1 ? "helper: use /helper dismiss <name>; you have several helpers"
                : "helper: ambiguous helper name; nothing dismissed. Use /helper dismiss <id> with one of: "
                    + String.join(", ", matches.stream().map(java.util.Map.Entry::getKey).toList()));
            return null;
        }
        if (matches.isEmpty()) {
            player.sendMessage(args.length == 1 ? "helper: you have no helper to dismiss"
                : "helper: no owned helper named " + args[1]);
            return null;
        }
        String id = matches.getFirst().getKey();
        HelperBodies.Body body = live.get(id);
        if (body == null) HelperBelongings.notLoaded(player, known, id);
        return body;
    }

    static int ownedCount(ConfigurationSection known, UUID owner, List<String> live) {
        // Unloaded persistent helpers still occupy slots.
        Set<String> owned = new HashSet<>(live);
        if (known != null) for (String id : known.getKeys(false))
            if (owner.toString().equals(known.getString(id + ".owner"))) owned.add(id);
        return owned.size();
    }

    /** Return the configured spelling, not the player's spelling; an empty allowlist approves nothing. */
    static String approvedName(List<String> names, String requested) {
        return names.stream().filter(name -> requested == null || name.equalsIgnoreCase(requested)).findFirst().orElse(null);
    }

    /** Confirm a spawn, and tell an owner with no plot in the helper's world why it will stay idle. */
    static void spawned(Player owner, CommandSender reply, String name, String id, Mob helper,
            ConfigurationSection index, ConfigurationSection config) {
        reply.sendMessage("helper: spawned " + (reply == owner ? name : id));
        if (config.getBoolean("enforce-claims", true) && !helper.getWorld().getUID().toString()
                .equals(index.getString("claims." + owner.getUniqueId() + ".world")))
            owner.sendMessage("helper: run /helper claim so " + name + " can move and work");
    }

    /** A new helper's name, unused by this owner's helpers (loaded or not); null after telling why. */
    static String spawnName(List<String> names, String requested, List<String> owned, CommandSender reply) {
        Predicate<String> free = name -> owned.stream().noneMatch(name::equalsIgnoreCase);
        String approved = approvedName(requested == null ? names.stream().filter(free).toList() : names, requested);
        if (approved == null) reply.sendMessage(requested != null ? refusedName(requested, names, names.stream().filter(free).toList())
            : names.isEmpty() ? "helper: name not approved"
            : "helper: you already use every approved name; dismiss a helper first");
        else if (!free.test(approved)) {
            reply.sendMessage("helper: you already have a helper named " + approved + "; choose another name or dismiss it first");
            return null;
        }
        return approved;
    }

    /** Say what the owner can type instead, also when a kind was typed where the name goes. */
    private static String refusedName(String requested, List<String> names, List<String> free) {
        if (names.isEmpty()) return "helper: name not approved";
        if (free.isEmpty()) return "helper: name not approved; you already use every approved name; dismiss a helper first";
        String text = "helper: name not approved; free names: " + String.join(", ", free);
        String kind = requested.toLowerCase(Locale.ROOT);
        if (Set.of("allay", "golem").contains(kind))
            text += ". The name goes first: /helper spawn " + free.getFirst() + " " + kind;
        return text;
    }
}
