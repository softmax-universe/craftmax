package com.softmax.craftmax.adapter.paper;

import java.util.ArrayList;
import java.util.List;
import org.bukkit.configuration.ConfigurationSection;

/** The operations one body advertises in `body.capabilities.ops`: the baseline every helper
 * accepts, plus each optional act the host switched on that this body can actually perform.
 * Anything absent here is refused `unsupported` before it reads the world. */
final class HelperOps {
    private HelperOps() {}
    static final List<String> BASELINE = List.of("mc.goto", "mc.follow", "mc.stop", "mc.dig", "mc.place", "mc.query", "mc.reply",
        "mc.take", "mc.store", "mc.give", "mc.view_container", "mc.pickup", "menu.open", "mc.preview");
    static final List<String> OPTIONAL = List.of("mc.clear_area", "mc.fill_area", "mc.blueprint", "mc.collect", "mc.torch",
        "mc.harvest", "mc.till_sow", "mc.explore", "mc.craft", "mc.smelt", "mc.attack", "mc.interact", "mc.ignite", "mc.seal_liquid", "mc.escape_liquid", "mc.dig_down", "mc.to_surface", "mc.flee");
    /** `stacks` is the body's carrying capacity: tilling needs a hoe and a seed, so two stacks. */
    static List<String> advertised(ConfigurationSection config, int stacks) {
        List<String> ops = new ArrayList<>(BASELINE);
        for (String op : OPTIONAL)
            if (config.getBoolean("optional-acts." + op.substring(3), false) && (!op.equals("mc.till_sow") || stacks > 1)) ops.add(op);
        return List.copyOf(ops);
    }
}
