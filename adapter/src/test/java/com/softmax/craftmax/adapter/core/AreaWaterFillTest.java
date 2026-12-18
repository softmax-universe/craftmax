package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import static com.softmax.craftmax.adapter.core.AreaWorkTest.*;
import java.util.*;
import org.junit.jupiter.api.Test;

/** Source-water fill must not mistake flowing water for completed placement. */
class AreaWaterFillTest {
    @Test void creativeBasinFillCommitsWaterCellsButPreservesStonePedestal() {
        World w = new World() {
            public boolean creativeAreaPlace() { return true; }
        };
        w.boundary = 10;
        w.world.put(new AreaWork.Cell(0,1,0), "minecraft:water");
        w.world.put(new AreaWork.Cell(1,1,0), "minecraft:stone_bricks");
        var args = new LinkedHashMap<String,Object>(box(0,1,0,2,1,0));
        args.put("block", "minecraft:water");
        w.submit(new Action("basin", "mc.fill_area", "h_one", 30, args));
        w.tick(10);
        assertEquals("done", w.results.getFirst().status());
        assertEquals(List.of(new AreaWork.Cell(0,1,0), new AreaWork.Cell(2,1,0)), w.commits);
        assertEquals("minecraft:stone_bricks", w.world.get(new AreaWork.Cell(1,1,0)));
        assertEquals(List.of(Map.of("pos", Map.of("x",1,"y",1,"z",0), "code","occupied")),
            w.results.getFirst().evidence().get("skipped"));
    }

    @Test void survivalAndNonWaterFillsStillSkipOccupiedWater() {
        for (boolean creative : List.of(false,true)) for (String material : List.of("minecraft:water","minecraft:stone")) {
            if (creative && material.equals("minecraft:water")) continue;
            World w = new World() {
                public boolean creativeAreaPlace() { return creative; }
            };
            w.world.put(new AreaWork.Cell(0,1,0), "minecraft:water");
            var args = new LinkedHashMap<String,Object>(box(0,1,0,0,1,0));
            args.put("block", material);
            w.submit(new Action("preserve", "mc.fill_area", "h_one", 30, args));
            w.tick(10);
            assertEquals("done", w.results.getFirst().status());
            assertEquals(0,w.count);
            assertEquals("minecraft:water",w.world.get(new AreaWork.Cell(0,1,0)));
        }
    }
}
