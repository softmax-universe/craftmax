package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import java.io.IOException;
import java.nio.file.*;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class FabricWorldIdentityTest {
    @TempDir Path save;
    @Test void persistsAcrossRestartsAndSeparatesDimensionsAndSaves() throws Exception {
        UUID first=FabricWorldIdentity.load(save);
        assertEquals(first,FabricWorldIdentity.load(save));
        String overworld=FabricWorldIdentity.dimension(first,"minecraft:overworld");
        assertEquals(overworld,FabricWorldIdentity.dimension(FabricWorldIdentity.load(save),"minecraft:overworld"));
        assertNotEquals(overworld,FabricWorldIdentity.dimension(first,"minecraft:the_nether"));
        Path other=Files.createDirectory(save.resolve("other"));
        assertNotEquals(first,FabricWorldIdentity.load(other));
        assertNotEquals(overworld,FabricWorldIdentity.dimension(FabricWorldIdentity.load(other),"minecraft:overworld"));
    }
    @Test void refusesCorruptIdentityWithoutReplacingOrEditingWorld() throws Exception {
        Files.writeString(save.resolve("level.dat"),"untouched");
        Files.writeString(save.resolve("craftmax-world-id"),"broken");
        assertThrows(IOException.class,()->FabricWorldIdentity.load(save));
        assertEquals("broken",Files.readString(save.resolve("craftmax-world-id")));
        assertEquals("untouched",Files.readString(save.resolve("level.dat")));
        assertThrows(IOException.class,()->FabricWorldIdentity.load(save.resolve("absent")));
        assertFalse(Files.exists(save.resolve("absent")));
    }
}
