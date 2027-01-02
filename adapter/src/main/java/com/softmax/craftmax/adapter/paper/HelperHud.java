package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.HelperMood;

import com.softmax.craftmax.adapter.core.Action;
import net.kyori.adventure.text.Component;
import org.bukkit.Location;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Entity;
import org.bukkit.entity.Player;

/** Private bubble formatting and `/helper hud` subtitle transport. */
final class HelperHud {
    static void resting(org.bukkit.entity.Player player, org.bukkit.World world, String name) {
        if (player != null && player.getWorld().equals(world))
            player.sendMessage(Component.text("[AI] " + name + ": resting while disconnected."));
    }
    private HelperHud() {}

    /**
     * Whether a helper must ignore its owner's world right now. With {@code tell}, the owner
     * alone gets one private line naming why; delegates pass false and stay unanswered.
     */
    static boolean withheld(Player owner, boolean tell, Entity body, String name, boolean switchedOff, boolean auditHealthy) {
        String reason;
        if (switchedOff) reason = "switched off by staff.";
        else if (!auditHealthy) reason = "unavailable right now.";
        else if (!owner.getWorld().equals(body.getWorld())) {
            Location at = body.getLocation();
            reason = "in another world, " + body.getWorld().getName() + " at x " + at.getBlockX()
                + ", y " + at.getBlockY() + ", z " + at.getBlockZ() + ".";
        } else return false;
        if (tell) owner.sendMessage(Component.text("[AI] " + name + ": " + reason));
        return true;
    }

    static String shortItem(Object raw) {
        if (raw == null) return "";
        String s = String.valueOf(raw);
        int colon = s.indexOf(':');
        return (colon >= 0 ? s.substring(colon + 1) : s).replace('_', ' ');
    }

    /** High-level overhead label: movement is visible already, so it shows nothing. */
    static String describeAction(Action a) {
        return switch (a.op()) {
            case "mc.follow", "mc.goto" -> "";
            // Queries are synchronous observations, not owner-visible tasks. The
            // caller only replaces actionText when the runner accepts an active task.
            case "mc.query" -> "";
            default -> "Working";
        };
    }

    static String status(boolean active, String actionText, String externalStatus) {
        return externalStatus.equalsIgnoreCase("off") ? "" : !externalStatus.isEmpty() ? externalStatus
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

    static void renderSubtitle(Player owner, String text) {
        owner.sendActionBar(text.isEmpty() || text.equalsIgnoreCase("off") ? Component.empty() : Component.text(text));
    }

    static boolean handleCommand(CommandSender sender, String[] args, java.util.function.BiFunction<String, HelperMood, String> setStatus) {
        if (!sender.hasPermission("craftmax.staff") && !sender.isOp()) {
            sender.sendMessage("helper: permission denied");
            return true;
        }
        HelperCommand.HudStatus status;
        try { status = HelperCommand.parseHud(args); }
        catch (IllegalArgumentException e) {
            sender.sendMessage("helper: use hud <bodyId> [--mood idle|listening|thinking|revising|working|snag|done] <text|clear|off>");
            return true;
        }
        String err = setStatus.apply(status.text(), status.mood());
        if (err != null) sender.sendMessage(err);
        return true;
    }
}
