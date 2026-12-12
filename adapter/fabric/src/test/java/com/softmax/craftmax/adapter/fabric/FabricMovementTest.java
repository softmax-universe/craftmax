package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.nio.file.Path;
import java.util.*;
import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EntityTypes;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

class FabricMovementTest {
    @TempDir Path dir;
    NativePortTest f;
    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception { f=new NativePortTest(); f.dir=dir; f.setup(); }
    @AfterEach void cleanup() throws Exception { f.cleanup(); }
    @Test void playerObservationAndResolutionPreservePseudonyms() {
        var player=mock(net.minecraft.server.level.ServerPlayer.class); UUID uuid=UUID.randomUUID();
        when(player.getUUID()).thenReturn(uuid); when(player.level()).thenReturn(f.level);
        when(player.isAlive()).thenReturn(true); when(player.getType()).thenAnswer(i->EntityTypes.PLAYER);
        when(player.blockPosition()).thenReturn(new net.minecraft.core.BlockPos(12,64,0));
        when(f.level.getEntities(eq(f.entity),any(net.minecraft.world.phys.AABB.class),any(java.util.function.Predicate.class))).thenReturn(List.of(player));
        when(f.level.getEntity(uuid)).thenReturn(player);
        var row=f.body.entities().getFirst(); assertFalse(row.containsKey("entity"));
        assertTrue(row.get("player").toString().startsWith("p_")); assertFalse(row.toString().contains(uuid.toString()));
        assertNull(f.body.targetPosition("e_"+uuid));
    }
    @Test void namedHelperObservationCanBeUsedDirectlyAsFollowTarget() {
        Entity dot=mock(Entity.class); UUID uuid=UUID.randomUUID();
        when(dot.getUUID()).thenReturn(uuid); when(dot.level()).thenReturn(f.level);
        when(dot.isAlive()).thenReturn(true); when(dot.getX()).thenReturn(12.0); when(dot.getY()).thenReturn(64.0);
        when(dot.getEyePosition()).thenReturn(new net.minecraft.world.phys.Vec3(12,65,0));
        when(dot.blockPosition()).thenReturn(new net.minecraft.core.BlockPos(12,64,0));
        when(dot.getType()).thenAnswer(i->EntityTypes.ALLAY); when(dot.getCustomName()).thenReturn(Component.literal("[AI] Dot"));
        when(f.level.getEntity(uuid)).thenReturn(dot);
        when(f.level.getEntities(eq(f.entity),any(net.minecraft.world.phys.AABB.class),any(java.util.function.Predicate.class))).thenReturn(List.of(dot));
        var row=f.body.entities().getFirst();
        assertEquals("[AI] Dot",row.get("name")); assertEquals("e_"+uuid,row.get("entity"));
        assertEquals(new Vec3(12,64,0),f.body.targetPosition((String)row.get("entity")));
        var results=new ArrayList<Result>();
        var runner=new TaskRunner(f.body,()->0L,(id,pos)->{});
        runner.submit(new Action("follow-dot","mc.follow",f.body.helper.id(),30,
            Map.of("entity",row.get("entity"),"dist",2,"seconds",30)),results::add);
        assertTrue(results.isEmpty()); assertEquals("follow-dot",runner.activeId());
        when(dot.isRemoved()).thenReturn(true);runner.tick();
        assertEquals("interrupted",results.getFirst().code());
    }
}
