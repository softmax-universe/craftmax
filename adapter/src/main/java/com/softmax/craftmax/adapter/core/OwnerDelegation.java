package com.softmax.craftmax.adapter.core;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Host-neutral, delegation-only authority; the host authenticates the owner making changes.
 * Direct owner authority is deliberately NOT provided by {@link #allowed}.
 * Only the exact data class "adult" escapes the conservative minor policy. Grants are off
 * unless explicitly enabled; policy never prevents revocation, including of hidden grants.
 * Rosters are owner-scoped, not age-class-scoped: changing class cannot bypass revocation.
 *
 * <p>One instance/process must exclusively own a file and its sibling {@code .poison} file.
 * Startup may read synchronously; all mutation I/O uses a serialized background drain.
 * Reads never wait for disk. Revocation hides both active and pending grants immediately;
 * grants become visible only after their write and directory fsync finish, and only if not
 * superseded. A true future means durable success; false means policy/capacity denial,
 * supersession, closure, or I/O failure. Revocation futures report durability, not whether
 * the delegate previously existed. Cancelling a future does not cancel the mutation.
 *
 * <p>Every write first durably installs a poison marker, and clears it only after the new
 * roster is durable. A failed/uncertain write permanently denies this instance and leaves
 * that marker for restart. Later queued writes can only persist an empty roster and never
 * clear the marker. Recovery requires an operator, while stopped, to replace the roster
 * with an empty valid file before deleting the marker. Do not merely delete the marker.
 * Corrupt/unreadable unpoisoned files fail startup with IOException, never partial grants.
 *
 * <p>No software can guarantee crash-safe revocation if the disk cannot persist even the
 * poison marker (or crashes before the asynchronous revocation starts). Such failures
 * return false and deny this running instance, but an old on-disk roster may survive a
 * restart. The host must treat a false revocation future as an operational incident and
 * disable delegation until storage is repaired. Atomic replacement and directory fsync
 * are mandatory; unsupported filesystems fail closed rather than silently weakening them.
 */
public final class OwnerDelegation implements AutoCloseable {
    public static final int MAX_DELEGATES_PER_OWNER = 32;
    public static final int MAX_DELEGATES = 4096;
    static final int MAX_PENDING_CHANGES = 256;
    private static final int MAX_FILE_BYTES = 400_000;
    private static final String HEADER = "craftmax-owner-delegation-v1\n";

    @FunctionalInterface
    interface Writer {
        /** Must return only after atomic replacement, file fsync and parent-directory fsync. */
        void write(Path target, byte[] bytes) throws IOException;
    }

    private record Key(UUID owner, UUID delegate) {}
    private record Change(Key key, boolean grant, Set<Key> snapshot,
                          CompletableFuture<Boolean> result) {}

    private final Object lock = new Object();
    private final Path file;
    private final Path poisonFile;
    private final boolean enabled;
    private final boolean allowMinors;
    private final Executor executor;
    private final ExecutorService ownedExecutor;
    private final Writer writer;
    private final Set<Key> desired = new HashSet<>();
    private final Set<Key> active = new HashSet<>();
    private final Map<Key, Change> latest = new HashMap<>();
    private final ArrayDeque<Change> queue = new ArrayDeque<>();
    private boolean draining;
    private boolean poisoned;
    private boolean closed;

    /** Disabled by default, including delegation for minors. */
    public OwnerDelegation(Path file) throws IOException {
        this(file, false, false);
    }

    public OwnerDelegation(Path file, boolean enabled, boolean allowMinors) throws IOException {
        this(file, enabled, allowMinors, null, OwnerDelegation::atomicWrite);
    }

    /** Test seam: caller owns the injected executor; even a concurrent executor is serialized. */
    OwnerDelegation(Path file, boolean enabled, boolean allowMinors, Executor executor,
                    Writer writer) throws IOException {
        this.file = Objects.requireNonNull(file, "file").toAbsolutePath().normalize();
        this.poisonFile = this.file.resolveSibling(this.file.getFileName() + ".poison");
        this.enabled = enabled;
        this.allowMinors = allowMinors;
        this.writer = Objects.requireNonNull(writer, "writer");
        // The host supplies an existing data directory; no un-fsynced directory creation.
        if (!Files.isDirectory(this.file.getParent())) throw new IOException("Missing delegation directory");
        poisoned = Files.exists(poisonFile, LinkOption.NOFOLLOW_LINKS);
        if (!poisoned) load();
        if (executor == null) {
            ownedExecutor = Executors.newSingleThreadExecutor(task -> {
                Thread thread = new Thread(task, "craftmax-owner-delegation");
                thread.setDaemon(true);
                return thread;
            });
            this.executor = ownedExecutor;
        } else {
            ownedExecutor = null;
            this.executor = executor;
        }
    }

    private boolean policy(String dataClass) {
        return enabled && ("adult".equals(dataClass) || allowMinors);
    }

    /** Delegated authority only. Null identities, self-delegation and closed/poisoned state deny. */
    public boolean allowed(UUID owner, String dataClass, UUID player) {
        synchronized (lock) {
            return !closed && !poisoned && policy(dataClass) && owner != null && player != null
                && !owner.equals(player) && active.contains(new Key(owner, player));
        }
    }

    /** Immutable snapshot of currently effective (not pending) delegates. */
    public Set<UUID> delegates(UUID owner, String dataClass) {
        synchronized (lock) {
            if (closed || poisoned || owner == null || !policy(dataClass)) return Set.of();
            Set<UUID> result = new HashSet<>();
            for (Key key : active) if (key.owner.equals(owner)) result.add(key.delegate);
            return Set.copyOf(result);
        }
    }

    public CompletableFuture<Boolean> change(UUID owner, String dataClass, UUID delegate, boolean grant) {
        Change change;
        boolean start;
        synchronized (lock) {
            if (closed || owner == null || delegate == null || owner.equals(delegate)) {
                return CompletableFuture.completedFuture(false);
            }
            Key key = new Key(owner, delegate);
            if (grant && (poisoned || !policy(dataClass))) return CompletableFuture.completedFuture(false);
            Change previous = latest.get(key);
            if (previous != null && previous.grant == grant) return previous.result;
            if (!grant && !poisoned && previous == null && !desired.contains(key) && !active.contains(key)) {
                return CompletableFuture.completedFuture(!poisoned);
            }
            if (grant && previous == null && active.contains(key)) return CompletableFuture.completedFuture(true);
            if (queue.size() >= MAX_PENDING_CHANGES) {
                if (!grant) {
                    // No capacity may defer revocation. Fence all authority; the
                    // already scheduled drain persists poison and an empty roster.
                    poisoned = true;
                    desired.clear();
                    active.clear();
                }
                return CompletableFuture.completedFuture(false);
            }
            if (grant) {
                if (poisoned || !policy(dataClass)) return CompletableFuture.completedFuture(false);
                if (!desired.contains(key) && (desired.size() >= MAX_DELEGATES
                    || desired.stream().filter(k -> k.owner.equals(owner)).count() >= MAX_DELEGATES_PER_OWNER)) {
                    return CompletableFuture.completedFuture(false);
                }
                desired.add(key);
            } else {
                // This occurs before scheduling and is independent of enablement/age policy.
                desired.remove(key);
                active.remove(key);
            }
            change = new Change(key, grant, Set.copyOf(desired), new CompletableFuture<>());
            latest.put(key, change);
            queue.add(change);
            start = !draining;
            draining = true;
        }
        if (start) {
            try { executor.execute(this::drain); }
            catch (RuntimeException rejected) { rejectQueue(); }
        }
        return change.result;
    }

    private void drain() {
        while (true) {
            Change change;
            Set<Key> snapshot;
            boolean wasPoisoned;
            synchronized (lock) {
                change = queue.poll();
                if (change == null) {
                    draining = false;
                    if (closed && ownedExecutor != null) ownedExecutor.shutdown();
                    return;
                }
                wasPoisoned = poisoned;
                snapshot = poisoned ? Set.of() : change.snapshot;
            }
            boolean durable = false;
            try {
                writer.write(poisonFile, "deny\n".getBytes(StandardCharsets.UTF_8));
                writer.write(file, encode(snapshot));
                if (!wasPoisoned) {
                    Files.delete(poisonFile);
                    forceDirectory(file.getParent());
                }
                durable = true;
            } catch (IOException | RuntimeException failure) {
                synchronized (lock) {
                    poisoned = true;
                    active.clear();
                    desired.clear();
                }
                // Best effort re-establishes poison even if marker deletion/fsync was uncertain.
                try { writer.write(poisonFile, "deny\n".getBytes(StandardCharsets.UTF_8)); }
                catch (IOException | RuntimeException ignored) { /* See the disk-failure contract. */ }
            }
            boolean success;
            synchronized (lock) {
                boolean current = latest.get(change.key) == change;
                if (current) latest.remove(change.key);
                success = durable && (!change.grant || (current && !poisoned && !closed));
                if (success && change.grant) active.add(change.key);
            }
            // Never run caller continuations under the authority monitor.
            change.result.complete(success);
        }
    }

    private void rejectQueue() {
        ArrayDeque<Change> rejected;
        synchronized (lock) {
            poisoned = true;
            desired.clear();
            active.clear();
            latest.clear();
            rejected = new ArrayDeque<>(queue);
            queue.clear();
            draining = false;
        }
        // No caller-thread disk fallback. Rejection has the same uncertainty as disk failure.
        rejected.forEach(change -> change.result.complete(false));
    }

    /** Nonblocking: fence reads/new changes immediately; drain accepted writes before executor exit. */
    @Override public void close() {
        synchronized (lock) {
            closed = true;
            active.clear();
            if (!draining && ownedExecutor != null) ownedExecutor.shutdown();
        }
    }

    private void load() throws IOException {
        if (Files.notExists(file)) return;
        if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS) || Files.size(file) > MAX_FILE_BYTES) {
            throw new IOException("Invalid delegation file");
        }
        String text = Files.readString(file, StandardCharsets.UTF_8);
        if (!text.startsWith(HEADER)) throw new IOException("Invalid delegation header");
        Map<UUID, Integer> counts = new HashMap<>();
        for (String line : text.substring(HEADER.length()).split("\n")) {
            if (line.isEmpty()) continue;
            String[] parts = line.split(" ", -1);
            try {
                if (parts.length != 2) throw new IllegalArgumentException();
                UUID owner = canonicalUuid(parts[0]);
                UUID delegate = canonicalUuid(parts[1]);
                Key key = new Key(owner, delegate);
                if (owner.equals(delegate) || !desired.add(key) || desired.size() > MAX_DELEGATES
                    || counts.merge(owner, 1, Integer::sum) > MAX_DELEGATES_PER_OWNER) {
                    throw new IllegalArgumentException();
                }
            } catch (IllegalArgumentException invalid) {
                throw new IOException("Invalid delegation roster", invalid);
            }
        }
        active.addAll(desired);
    }

    private static UUID canonicalUuid(String value) {
        UUID result = UUID.fromString(value);
        if (!result.toString().equals(value)) throw new IllegalArgumentException("Noncanonical UUID");
        return result;
    }

    private static byte[] encode(Set<Key> entries) {
        StringBuilder text = new StringBuilder(HEADER);
        entries.stream().map(key -> key.owner + " " + key.delegate + "\n").sorted().forEach(text::append);
        return text.toString().getBytes(StandardCharsets.UTF_8);
    }

    /** Package-visible for deterministic fault-injection tests wrapping the real durable writer. */
    static void atomicWrite(Path target, byte[] bytes) throws IOException {
        Path temp = Files.createTempFile(target.getParent(), ".owner-delegation-", ".tmp");
        try {
            try (FileChannel channel = FileChannel.open(temp, StandardOpenOption.WRITE)) {
                ByteBuffer buffer = ByteBuffer.wrap(bytes);
                while (buffer.hasRemaining()) channel.write(buffer);
                channel.force(true);
            }
            Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            forceDirectory(target.getParent());
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    private static void forceDirectory(Path directory) throws IOException {
        try (FileChannel channel = FileChannel.open(directory, StandardOpenOption.READ)) {
            channel.force(true);
        }
    }
}
