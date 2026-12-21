package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.wire.Endpoint;
import java.nio.file.Path;
import java.util.List;
import net.minecraft.world.level.storage.LevelResource;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Real Fabric server API wiring on mocked ports; not real-game acceptance. */
class FabricWorkspaceTest {
    @TempDir Path dir;
    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @Test void startedRuntimePublishesIdentityFromActualSaveNotConfig() throws Exception {
        var fixture=new NativePortTest(); fixture.dir=dir; fixture.setup();
        try {
            var runtime=fixture.runtime;
            assertNull(runtime.worldIdentity(fixture.level));
            when(runtime.server.getWorldPath(LevelResource.ROOT)).thenReturn(dir);
            when(runtime.server.getAllLevels()).thenReturn(List.of());
            var endpoint=mock(Endpoint.class);
            var field=FabricRuntime.class.getDeclaredField("endpoint");field.setAccessible(true);field.set(runtime,endpoint);
            runtime.start();
            verify(endpoint).start();
            String expected=FabricWorldIdentity.dimension(FabricWorldIdentity.load(dir),"minecraft:overworld");
            assertEquals(expected,runtime.worldIdentity(fixture.level));
            assertEquals(expected,fixture.body.state().get("world_id"));
            when(fixture.level.dimension()).thenReturn(net.minecraft.world.level.Level.NETHER);
            assertNotEquals(expected,runtime.worldIdentity(fixture.level));
        } finally { fixture.cleanup(); }
    }
}
