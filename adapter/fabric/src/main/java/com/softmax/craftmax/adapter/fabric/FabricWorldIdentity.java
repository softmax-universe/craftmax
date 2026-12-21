package com.softmax.craftmax.adapter.fabric;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.UUID;

/** Adapter-owned identity stored in the actual server save, never adapter config.
 * The dedicated server already owns the vanilla save lock. Copies retain identity,
 * as Paper world copies do; this identifies a save, not exclusive process ownership.
 */
final class FabricWorldIdentity {
    private FabricWorldIdentity() {}
    static UUID load(Path save) throws IOException {
        if (save == null || !Files.isDirectory(save)) throw new IOException("Missing server save directory");
        Path file = save.resolve("craftmax-world-id");
        try {
            Files.writeString(file, UUID.randomUUID() + "\n", StandardCharsets.UTF_8, StandardOpenOption.CREATE_NEW);
        } catch (FileAlreadyExistsException existing) { /* Never replace existing identity. */ }
        String value = Files.readString(file, StandardCharsets.UTF_8).strip();
        try {
            UUID id = UUID.fromString(value);
            if (!id.toString().equals(value)) throw new IllegalArgumentException("noncanonical UUID");
            return id;
        } catch (IllegalArgumentException invalid) {
            throw new IOException("Invalid saved CraftMax world identity; refusing replacement", invalid);
        }
    }
    static String dimension(UUID save, String dimension) {
        return UUID.nameUUIDFromBytes((save + "\n" + dimension).getBytes(StandardCharsets.UTF_8)).toString();
    }
}
