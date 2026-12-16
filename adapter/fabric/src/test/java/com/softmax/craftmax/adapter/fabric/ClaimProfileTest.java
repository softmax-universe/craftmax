package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.nio.file.Path;
import net.minecraft.core.BlockPos;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Exercises the actual native access gate; reach/protection remain independent of plot size. */
class ClaimProfileTest {
    @TempDir Path dir;
    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }

    void check(String profile, String radius, int edge) throws Exception {
        NativePortTest f=new NativePortTest(); f.dir=dir;
        f.config.setProperty("profile",profile);
        if(radius!=null) f.config.setProperty("claim-radius",radius);
        f.setup();
        try {
            assertTrue(f.runtime.enforceClaims);
            assertEquals(edge,f.runtime.state.claimRadius);
            BlockPos inside=new BlockPos(edge-1,64,0), outside=new BlockPos(edge,64,0);
            // A nearby helper must pass the same final access gate outside the old spawn plot.
            var feet=new net.minecraft.world.phys.Vec3(edge-2,64,0);
            assertTrue(f.body.canRoam(new com.softmax.craftmax.adapter.core.Vec3(edge-1,64,0)));
            assertFalse(f.body.canRoam(new com.softmax.craftmax.adapter.core.Vec3(edge+16,64,0)));
            assertNull(f.body.accessFrom(inside,feet));
            assertEquals("not_in_claim",f.body.accessFrom(outside,feet));
            assertEquals("not_in_claim",f.body.accessFrom(new BlockPos(-edge-1,64,0),feet));
            when(f.level.mayInteract(any(),eq(inside))).thenReturn(false);
            assertEquals("not_in_claim",f.body.accessFrom(inside,feet));
        } finally { f.cleanup(); }
    }
    @Test void creativeDefaultAllowsWorkBeyondSixteenAndRefusesAt128SquareEdge() throws Exception { check("creative-sandbox",null,64); }
    @Test void creativeOverrideReaches256SquareEdge() throws Exception { check("creative-sandbox","128",128); }
    @Test void conformanceIgnoresExpandedRadiusAndRefusesOutsideSixteen() throws Exception { check("conformance","128",8); }
    @Test void multiplayerIgnoresExpandedRadiusAndRefusesOutsideSixteen() throws Exception { check("multiplayer","128",8); }
}
