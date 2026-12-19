package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.Path;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** The body advertises auto_approach_block exactly when the creative helper owns single-block approach. */
class AutoApproachCapabilityTest {
    @TempDir Path dir;
    NativePortTest f;
    @BeforeAll static void bootstrap(){NativePortTest.bootstrap();}
    @AfterEach void cleanup() throws Exception {f.cleanup();}

    @Test void survivalHelperDoesNotAdvertiseAutoApproach() throws Exception {
        f=new NativePortTest();f.dir=dir;f.config.setProperty("creative-helper","false");f.setup();
        assertFalse(f.body.autoApproachBlock());
    }

    @Test void creativeHelperAdvertisesAutoApproach() throws Exception {
        f=new NativePortTest();f.dir=dir;f.config.setProperty("creative-helper","true");f.setup();
        assertTrue(f.body.autoApproachBlock());
    }
}
