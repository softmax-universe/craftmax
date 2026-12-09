package com.softmax.craftmax.adapter.paper;

import java.util.ArrayList;
import java.util.List;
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
            sender.sendMessage("/helper claim - claim a 16 x 16 plot here");
            sender.sendMessage("/helper spawn [name] [allay|golem] - summon your helper");
            sender.sendMessage("/helper dismiss - remove your helper");
            sender.sendMessage("/helper preview <id> confirm|cancel|move dx dy dz|rotate turns|scale 1..4 - exact ghost revision");
            sender.sendMessage("/helper delegate add|remove <player> - host-gated trusted friend control");
            sender.sendMessage("/helper away <on|off> - allow work while away");
            sender.sendMessage("/helper pair <ABCD-EFGH> [helperName] | unpair - opt-in adult browser voice");
            sender.sendMessage("/helper help - show this help; Tab completes names and options");
            if (sender.hasPermission("craftmax.staff")) {
                sender.sendMessage("Staff: /helper status | class <player> <minor|adult>");
                sender.sendMessage("/helper kill <name|all> | release <name|all>");
                sender.sendMessage("/helper open <all|none|share percent|list players>");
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
            options = new ArrayList<>(List.of("spawn", "dismiss", "claim", "away", "status", "help", "pair", "unpair", "delegate"));
            if (staff) options.addAll(List.of("class", "kill", "release", "open"));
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
                case "pair" -> { if (args.length == 3) options = names.get(); }
                case "away" -> { if (args.length == 2) options = List.of("on", "off"); }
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

    /** Return the configured spelling, not the player's spelling; an empty allowlist approves nothing. */
    static String approvedName(List<String> names, String requested) {
        return names.stream().filter(name -> requested == null || name.equalsIgnoreCase(requested)).findFirst().orElse(null);
    }
}
