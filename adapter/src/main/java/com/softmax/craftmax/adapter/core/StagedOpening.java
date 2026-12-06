package com.softmax.craftmax.adapter.core;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.util.*;

/** Operator-owned, immutable opening snapshot. No runtime wire operation can modify it. */
public record StagedOpening(String mode, int percent, Set<UUID> owners) {
    public StagedOpening {
        if (!Set.of("all", "none", "list", "share").contains(mode) || percent < 0 || percent > 100)
            throw new IllegalArgumentException("invalid opening");
        owners = Set.copyOf(owners);
        if ((!mode.equals("list") && !owners.isEmpty()) || (!mode.equals("share") && percent != 0))
            throw new IllegalArgumentException("noncanonical opening");
    }
    public static StagedOpening all() { return new StagedOpening("all", 0, Set.of()); }
    public boolean allows(UUID owner) {
        return switch (mode) {
            case "all" -> true;
            case "none" -> false;
            case "list" -> owners.contains(owner);
            case "share" -> bucket(owner) < percent * 100;
            default -> throw new IllegalStateException();
        };
    }
    /** Stable, nested cohorts, independent of JVM hashing or online player order. */
    public static int bucket(UUID owner) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(owner.toString().getBytes(StandardCharsets.UTF_8));
            return (int)(Integer.toUnsignedLong(java.nio.ByteBuffer.wrap(digest).getInt()) % 10000);
        } catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
    public static StagedOpening load(Path path) throws IOException {
        if (!Files.exists(path)) return all(); // Existing reference worlds keep their previous open behavior.
        try {
            List<String> lines = Files.readAllLines(path);
            if (lines.size() < 2) throw new IllegalArgumentException();
            Set<UUID> owners = new HashSet<>();
            for (String line : lines.subList(2, lines.size())) {
                UUID id = UUID.fromString(line);
                if (!id.toString().equals(line) || !owners.add(id)) throw new IllegalArgumentException();
            }
            return new StagedOpening(lines.get(0), Integer.parseInt(lines.get(1)), owners);
        } catch (IllegalArgumentException e) { throw new IOException("invalid opening snapshot; refusing to start", e); }
    }
    /** Commit before publishing. A failed write never opens or closes an in-memory cohort. */
    public void save(Path target) throws IOException {
        Path temporary = target.resolveSibling(target.getFileName() + ".tmp");
        String text = mode + "\n" + percent + "\n" + owners.stream().map(UUID::toString).sorted().map(s -> s + "\n").reduce("", String::concat);
        Files.writeString(temporary, text);
        try (var channel = java.nio.channels.FileChannel.open(temporary, StandardOpenOption.WRITE)) { channel.force(true); }
        Files.move(temporary, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
    }
}
