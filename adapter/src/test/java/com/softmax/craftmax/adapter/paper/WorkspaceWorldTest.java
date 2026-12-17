package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.Map;
import org.junit.jupiter.api.Test;

class WorkspaceWorldTest extends HelperBodiesFixture {
    @Test @SuppressWarnings("unchecked") void worldIdentityComesFromHelperEntityNotConfig() throws Exception {
        config.set("world", "configured-label-is-not-identity");
        var helpers = new HelperBodies(plugin);
        command(helpers,owner,"spawn","Pip");
        var index = org.bukkit.configuration.file.YamlConfiguration.loadConfiguration(directory.resolve("bodies.yml").toFile());
        String id = index.getConfigurationSection("helpers").getKeys(false).iterator().next();
        var bodies = HelperBodies.class.getDeclaredField("bodies"); bodies.setAccessible(true);
        Object body = ((Map<String,Object>)bodies.get(helpers)).get(id);
        when(spawned.getFirst().getEquipment()).thenReturn(mock(org.bukkit.inventory.EntityEquipment.class));
        var state = body.getClass().getDeclaredMethod("state",boolean.class); state.setAccessible(true);
        Map<String,Object> value = (Map<String,Object>)state.invoke(body,false);
        assertEquals(world.getUID().toString(),value.get("world_id"));
    }
}
