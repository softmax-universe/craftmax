package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.Result;
import java.util.Map;
import java.util.UUID;
import java.util.function.BooleanSupplier;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Mob;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Protect the two independently implemented interaction contracts after base integration. */
class InteractionRoutingTest {
    @Test void modernLegacyAndPortalActionsKeepTheirOwnPorts() throws Exception {
        var plugin=mock(AdapterPlugin.class);
        var config=new YamlConfiguration();
        config.set("optional-acts.interact",true);
        when(plugin.getConfig()).thenReturn(config);
        var port=new BlockWorld(plugin,mock(Mob.class),null,()->null,p->true,
            UUID::toString,id->"adult",null,null,null);
        var modern=mock(InteractWorld.class);
        var legacy=mock(HelperInteractions.class);
        var modernField=BlockWorld.class.getDeclaredField("blockInteractions");
        modernField.setAccessible(true); modernField.set(port,modern);
        var legacyField=BlockWorld.class.getDeclaredField("interactions");
        legacyField.setAccessible(true); legacyField.set(port,legacy);
        BooleanSupplier active=()->true;
        var modernResult=new Result("done","interacted","",Map.of());
        var legacyResult=new Result("done","interacted","",Map.of("open",true));
        var portalResult=new Result("done","ignited","",Map.of());
        var toggle=action("mc.interact",Map.of("action","toggle"));
        var gate=action("mc.interact",Map.of("open",true));
        var ignite=action("mc.ignite",Map.of("axis","x"));
        when(modern.commit(toggle,active)).thenReturn(modernResult);
        when(legacy.commit(gate,active)).thenReturn(legacyResult);
        when(legacy.commit(ignite,active)).thenReturn(portalResult);
        assertSame(modernResult,port.commit(toggle,active));
        assertSame(legacyResult,port.commit(gate,active));
        assertSame(portalResult,port.commit(ignite,active));
        verify(modern).commit(toggle,active);
        verify(legacy).commit(gate,active);
        verify(legacy).commit(ignite,active);
        verifyNoMoreInteractions(modern,legacy);
        config.set("optional-acts.interact",false);
        assertEquals("unsupported",port.commit(toggle,active).code());
        assertEquals("unsupported",port.commit(gate,active).code());
        verifyNoMoreInteractions(modern,legacy);
    }
    private static Action action(String op,Map<String,Object> extra) {
        var args=new java.util.HashMap<String,Object>(extra);
        args.put("x",0); args.put("y",64); args.put("z",0);
        return new Action(op+extra,op,"h_one",10,args);
    }
}
