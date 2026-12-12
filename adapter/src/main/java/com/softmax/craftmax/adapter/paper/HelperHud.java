package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.HelperMood;

import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.TaskRunner;
import java.util.Map;
import net.kyori.adventure.text.Component;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Player;

/** ActionBar status HUD formatting and `/helper hud` command handling. */
final class HelperHud {
    static void resting(org.bukkit.entity.Player player, org.bukkit.World world, String name) {
        if (player != null && player.getWorld().equals(world))
            player.sendMessage(Component.text("[AI] " + name + ": resting while disconnected."));
    }
    private HelperHud() {}

    static String shortItem(Object raw) {
        if (raw == null) return "";
        String s = String.valueOf(raw);
        int colon = s.indexOf(':');
        return (colon >= 0 ? s.substring(colon + 1) : s).replace('_', ' ');
    }

    static String describeAction(Action a) {
        Map<String, Object> args = a.args();
        return switch (a.op()) {
            case "mc.follow" -> TaskRunner.targetsOwner(a) ? "Following you" : "Following target";
            case "mc.goto" -> TaskRunner.targetsOwner(a) ? "Coming to you" : "Moving";
            case "mc.blueprint" -> "Building " + (args.get("shape") != null ? args.get("shape") : "structure");
            case "mc.fill_area" -> "Filling area with " + shortItem(args.get("block"));
            case "mc.clear_area" -> "Clearing area";
            case "mc.place" -> "Placing " + shortItem(args.get("block"));
            case "mc.dig" -> "Digging";
            case "mc.collect" -> "Collecting " + shortItem(args.get("block"));
            case "mc.take" -> "Taking " + shortItem(args.get("item"));
            case "mc.store" -> "Storing " + shortItem(args.get("item"));
            case "mc.give" -> "Giving " + shortItem(args.get("item"));
            case "mc.pickup" -> "Picking up items";
            case "mc.torch" -> "Placing torches";
            case "mc.harvest" -> "Harvesting";
            case "mc.till_sow" -> "Farming";
            case "mc.explore" -> "Exploring";
            case "mc.interact" -> Boolean.TRUE.equals(args.get("open")) ? "Opening gate" : "Closing gate";
            case "mc.ignite" -> "Lighting portal";
            case "mc.attack" -> "Fighting " + shortItem(args.get("mob"));
            case "mc.view_container" -> "Checking chest";
            // Queries are synchronous observations, not owner-visible tasks. The
            // caller only replaces actionText when the runner accepts an active task.
            case "mc.query" -> "";
            default -> a.op().replace("mc.", "").replace('_', ' ');
        };
    }

    static String status(boolean active, String actionText, String externalStatus) {
        return !externalStatus.isEmpty() ? externalStatus
            : (active && !actionText.isEmpty() ? actionText : "waiting for orders.");
    }

    /** At most 28 code points including a single optional line break. */
    static String bubbleText(String status) {
        String text = status.replaceAll("[\\p{Cntrl}\\s]+", " ").trim();
        if (text.isEmpty() || text.equalsIgnoreCase("waiting for orders.")) return "";
        int[] points = text.codePoints().toArray();
        if (points.length > 27) text = new String(points, 0, 26).stripTrailing() + "…";
        if (text.codePointCount(0, text.length()) <= 18) return text;
        int end = text.offsetByCodePoints(0, 18);
        int split = text.lastIndexOf(' ', end);
        if (split <= 0) return text.substring(0, end) + "\n" + text.substring(end);
        return text.substring(0, split) + "\n" + text.substring(split + 1);
    }

    static String renderStatus(Player owner, String name, boolean active, String actionText, String externalStatus,
                               String lastHud, long ticks) {
        if (owner == null) return lastHud;
        String statusNow = status(active, actionText, externalStatus);
        if (!statusNow.equals(lastHud) || ticks % 20 == 0) {
            owner.sendActionBar(Component.text("[AI] " + name + ": " + statusNow));
            return statusNow;
        }
        return lastHud;
    }

    static boolean handleCommand(CommandSender sender, String[] args, java.util.function.BiFunction<String, HelperMood, String> setStatus) {
        if (!sender.hasPermission("craftmax.staff") && !sender.isOp()) {
            sender.sendMessage("helper: permission denied");
            return true;
        }
        HelperCommand.HudStatus status;
        try { status = HelperCommand.parseHud(args); }
        catch (IllegalArgumentException e) {
            sender.sendMessage("helper: use hud <bodyId> [--mood idle|listening|thinking|revising|working|snag|done] <text|clear>");
            return true;
        }
        String err = setStatus.apply(status.text(), status.mood());
        if (err != null) sender.sendMessage(err);
        return true;
    }
}
