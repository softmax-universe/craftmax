package com.softmax.craftmax.adapter.fabric;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.softmax.craftmax.adapter.core.KillSwitch;
import com.softmax.craftmax.adapter.core.StagedOpening;
import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.security.SecureRandom;
import java.util.*;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** Server-thread snapshots. Malformed safety/claim data never becomes an unlocked default. */
final class FabricState {
    static final ObjectMapper JSON = new ObjectMapper();
    record Claim(String dimension, int x, int z) {
        boolean contains(String world, double px, double pz, int radius) {
            return dimension.equals(world) && px >= (long)x - radius && px < (long)x + radius && pz >= (long)z - radius && pz < (long)z + radius;
        }
        boolean overlaps(Claim other, int radius) {
            return dimension.equals(other.dimension) && Math.abs((long)x - other.x) < 2L * radius && Math.abs((long)z - other.z) < 2L * radius;
        }
    }
    record Helper(String id, UUID owner, String name, UUID entity, String dimension, String kind, int chunkX, int chunkZ) {
        Helper(String id, UUID owner, String name, UUID entity, String dimension) {this(id,owner,name,entity,dimension,"allay",0,0);}
        Helper(String id, UUID owner, String name, UUID entity, String dimension, String kind) {this(id,owner,name,entity,dimension,kind,0,0);}
        Helper(String id, UUID owner, String name, UUID entity, String dimension, int chunkX, int chunkZ) {this(id,owner,name,entity,dimension,"allay",chunkX,chunkZ);}
        Helper {if(kind==null)kind="allay";if(!Set.of("allay","golem").contains(kind))throw new IllegalArgumentException("invalid helper kind");}
    }
    record Snapshot(Map<UUID, Claim> claims, Map<String, Helper> helpers, Map<UUID, String> classes,
                    boolean globalKill, Set<String> killed, Map<UUID,Boolean> away) {}
    private final Path directory;
    private final boolean demoOverlappingClaims;
    final int claimRadius;
    private final byte[] key;
    final List<String> approvedNames;
    final Map<UUID, Claim> claims = new LinkedHashMap<>();
    final Map<String, Helper> helpers = new LinkedHashMap<>();
    final Map<UUID, String> classes = new LinkedHashMap<>();
    final Map<UUID, Boolean> away = new LinkedHashMap<>();
    KillSwitch kills = new KillSwitch(false, Set.of());
    StagedOpening opening;
    FabricState(Path directory) throws IOException { this(directory, loadConfig(directory)); }
    private static Properties loadConfig(Path directory) throws IOException {
        Properties config = new Properties();
        Path properties = directory.resolve("adapter.properties");
        if (Files.exists(properties)) try (var in = Files.newInputStream(properties)) { config.load(in); }
        return config;
    }
    FabricState(Path directory, Properties config) throws IOException {
        this.directory = directory;
        Files.createDirectories(directory);
        // Radius is host policy, not saved claim authority: changing back to conformance
        // immediately restores 16x16 bounds, including claims saved by a creative demo.
        claimRadius = claimRadius(config);
        demoOverlappingClaims=Boolean.parseBoolean(config.getProperty("demo-overlapping-claims","false"));
        approvedNames = Arrays.stream(config.getProperty("names", "Pip,Dot,Zip").split(","))
            .map(String::strip).filter(n -> !n.isEmpty()).toList();
        if (approvedNames.stream().anyMatch(n -> !validName(n))) throw new IOException("invalid approved helper name");
        Path keyFile = directory.resolve("player-key");
        if (!Files.exists(keyFile)) {
            byte[] random = new byte[32]; new SecureRandom().nextBytes(random);
            atomic(keyFile, random);
        }
        key = Files.readAllBytes(keyFile);
        if (key.length != 32) throw new IOException("invalid player-key");
        Path file = directory.resolve("state.json");
        if (Files.exists(file)) {
            try {
                var root = JSON.readTree(file.toFile());
                if (!root.isObject() || !root.path("globalKill").isBoolean()
                    || !root.path("claims").isObject() || !root.path("helpers").isObject()
                    || !root.path("classes").isObject() || !root.path("killed").isArray()) throw new IllegalArgumentException();
                for (var claim : root.path("claims")) {
                    if (!claim.isObject() || !claim.path("dimension").isTextual()
                        || !claim.path("x").isIntegralNumber() || !claim.path("x").canConvertToInt()
                        || !claim.path("z").isIntegralNumber() || !claim.path("z").canConvertToInt()) throw new IllegalArgumentException();
                }
                Snapshot s = JSON.treeToValue(root, Snapshot.class);
                if (s.claims == null || s.helpers == null || s.classes == null || s.killed == null) throw new IllegalArgumentException();
                for (var e : s.claims.entrySet()) {
                    Claim c = e.getValue();
                    if (e.getKey() == null || c == null || c.dimension == null || c.dimension.isBlank()
                        || Math.abs((long)c.x) > 30_000_000 || Math.abs((long)c.z) > 30_000_000) throw new IllegalArgumentException();
                    if (!demoOverlappingClaims && s.claims.entrySet().stream().anyMatch(other -> !other.getKey().equals(e.getKey()) && c.overlaps(other.getValue(), claimRadius))) throw new IllegalArgumentException();
                }
                for (var e : s.helpers.entrySet()) {
                    Helper h = e.getValue();
                    if (h == null || !e.getKey().equals(h.id) || !h.id.matches("h_[a-zA-Z0-9_-]+") || h.owner == null || h.entity == null
                        || h.dimension == null || !validName(h.name)) throw new IllegalArgumentException();
                }
                if (s.classes.values().stream().anyMatch(v -> !Set.of("minor", "adult").contains(v))
                    || s.killed.stream().anyMatch(v -> !v.matches("h_[a-zA-Z0-9_-]+"))) throw new IllegalArgumentException();
                claims.putAll(s.claims); helpers.putAll(s.helpers); classes.putAll(s.classes);
                if(s.away!=null) {
                    if(s.away.containsKey(null) || s.away.containsValue(null)) throw new IllegalArgumentException();
                    away.putAll(s.away);
                }
                kills = new KillSwitch(s.globalKill, s.killed);
            } catch (RuntimeException e) { throw new IOException("invalid state; refusing to unlock", e); }
        }
        opening = StagedOpening.load(directory.resolve("opening.txt"));
    }
    static int claimRadius(Properties config) throws IOException {
        if (!config.getProperty("profile", "conformance").equals("creative-sandbox")) return 8;
        try {
            int radius = Integer.parseInt(config.getProperty("claim-radius", "64").strip());
            if (radius < 8 || radius > 4096) throw new NumberFormatException();
            return radius;
        } catch (NumberFormatException e) { throw new IOException("claim-radius must be an integer from 8 to 4096", e); }
    }
    static boolean validName(String name) { return name != null && name.matches("[A-Za-z][A-Za-z0-9_-]{0,23}"); }
    String approvedName(String requested) {
        return approvedNames.stream().filter(n -> requested == null || n.equalsIgnoreCase(requested)).findFirst().orElse(null);
    }
    String dataClass(UUID owner) { return classes.getOrDefault(owner, "minor"); }
    String playerId(UUID owner) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256"); mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return "p_" + HexFormat.of().formatHex(mac.doFinal(owner.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8)), 0, 16);
        } catch (java.security.GeneralSecurityException e) { throw new IllegalStateException(e); }
    }
    boolean claimed(UUID owner, String dimension, double x, double z) {
        Claim c = claims.get(owner); return c != null && c.contains(dimension, x, z, claimRadius);
    }
    void claim(UUID owner, Claim proposed) throws IOException {
        Objects.requireNonNull(owner, "owner"); Objects.requireNonNull(proposed, "claim");
        if (proposed.dimension == null || proposed.dimension.isBlank()
            || Math.abs((long)proposed.x) > 30_000_000 || Math.abs((long)proposed.z) > 30_000_000)
            throw new IllegalArgumentException("invalid claim");
        Claim existing = claims.get(owner);
        if (proposed.equals(existing)) return;
        if (existing != null) throw new IllegalArgumentException("claim already exists; existing claims cannot be moved");
        if (!demoOverlappingClaims && claims.values().stream().anyMatch(c -> proposed.overlaps(c, claimRadius))) throw new IllegalArgumentException("claim overlaps another owner");
        claims.put(owner, proposed);
        try { save(); } catch (IOException e) { claims.remove(owner); throw e; }
    }
    void kill(String id, boolean value) throws IOException {
        KillSwitch next = new KillSwitch(kills.global(), kills.helpers()); next.set(id, value);
        save(next); kills = next;
    }
    void opening(StagedOpening next) throws IOException { next.save(directory.resolve("opening.txt")); opening = next; }
    void save() throws IOException { save(kills); }
    private void save(KillSwitch snapshot) throws IOException {
        atomic(directory.resolve("state.json"), JSON.writeValueAsBytes(new Snapshot(claims, helpers, classes, snapshot.global(), snapshot.helpers(), away)));
    }
    static void atomic(Path path, byte[] data) throws IOException {
        Path tmp = path.resolveSibling(path.getFileName() + ".tmp");
        Files.write(tmp, data, StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING);
        try (FileChannel f = FileChannel.open(tmp, StandardOpenOption.WRITE)) { f.force(true); }
        Files.move(tmp, path, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
    }
}
