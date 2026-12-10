package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;

import java.util.List;
import org.bukkit.configuration.file.YamlConfiguration;
import org.junit.jupiter.api.Test;

class HelperOpsTest {
    private final YamlConfiguration config = new YamlConfiguration();

    @Test void nothingOptionalIsAdvertisedUntilTheHostEnablesIt() {
        assertEquals(HelperOps.BASELINE, HelperOps.advertised(config, 1));
        assertEquals(HelperOps.BASELINE, HelperOps.advertised(config, 9));
        config.set("optional-acts.harvest", true);
        assertEquals(List.of("mc.harvest"), optional(1));
    }

    @Test void tillingIsOfferedOnlyToABodyThatCanCarryHoeAndSeed() {
        for (String op : HelperOps.OPTIONAL) config.set("optional-acts." + op.substring(3), true);
        List<String> oneStack = optional(1);
        assertFalse(oneStack.contains("mc.till_sow"));
        assertEquals(HelperOps.OPTIONAL.size() - 1, oneStack.size());
        assertEquals(HelperOps.OPTIONAL, optional(2));
        assertEquals(HelperOps.OPTIONAL, optional(9));
    }

    @Test void attackIsItsOwnSwitchAndOffByDefault() {
        assertFalse(HelperOps.advertised(config, 9).contains("mc.attack"));
        config.set("optional-acts.attack", true);
        assertEquals(List.of("mc.attack"), optional(1));
    }

    private List<String> optional(int stacks) {
        List<String> ops = HelperOps.advertised(config, stacks);
        return ops.subList(HelperOps.BASELINE.size(), ops.size());
    }
}
