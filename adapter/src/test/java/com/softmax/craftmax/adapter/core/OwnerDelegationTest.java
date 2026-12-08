package com.softmax.craftmax.adapter.core;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

@Timeout(15)
class OwnerDelegationTest {
    @TempDir Path directory;
    private final UUID owner = UUID.randomUUID();
    private final UUID delegate = UUID.randomUUID();
    private Path file() { return directory.resolve("delegates.txt"); }
    private Path poison() { return directory.resolve("delegates.txt.poison"); }

    private static final class ManualExecutor implements Executor {
        final ArrayDeque<Runnable> tasks = new ArrayDeque<>();
        @Override public void execute(Runnable task) { tasks.add(task); }
        void run() { while (!tasks.isEmpty()) tasks.remove().run(); }
    }

    private OwnerDelegation manual(ManualExecutor executor) throws IOException {
        return new OwnerDelegation(file(), true, false, executor, OwnerDelegation::atomicWrite);
    }

    private static boolean result(CompletableFuture<Boolean> future) throws Exception {
        return future.get(5, TimeUnit.SECONDS);
    }

    @Test void defaultDisabledAndNoImplicitOwnerAuthority() throws Exception {
        try (OwnerDelegation authority = new OwnerDelegation(file())) {
            assertFalse(result(authority.change(owner, "adult", delegate, true)));
            assertFalse(authority.allowed(owner, "adult", delegate));
            assertFalse(authority.allowed(owner, "adult", owner));
            assertTrue(authority.delegates(owner, "adult").isEmpty());
            assertFalse(Files.exists(file()));
        }
    }

    @Test void conservativeMinorClassificationRequiresExplicitHostOptIn() throws Exception {
        try (OwnerDelegation authority = new OwnerDelegation(file(), true, false)) {
            for (String age : new String[]{"minor", "ADULT", "", "unknown", null}) {
                assertFalse(result(authority.change(owner, age, delegate, true)));
            }
            assertTrue(result(authority.change(owner, "adult", delegate, true)));
            assertFalse(authority.allowed(owner, "minor", delegate));
            assertFalse(authority.allowed(owner, null, delegate));
            assertTrue(authority.delegates(owner, "minor").isEmpty());
        }
        try (OwnerDelegation optedIn = new OwnerDelegation(file(), true, true)) {
            assertTrue(optedIn.allowed(owner, "minor", delegate));
            assertTrue(result(optedIn.change(owner, "minor", UUID.randomUUID(), true)));
        }
    }

    @Test void enabledIsStillRequiredWhenMinorsAllowedAndStateExists() throws Exception {
        seedGrant();
        try (OwnerDelegation disabled = new OwnerDelegation(file(), false, true)) {
            assertFalse(disabled.allowed(owner, "adult", delegate));
            assertFalse(disabled.allowed(owner, "minor", delegate));
            assertFalse(result(disabled.change(owner, "adult", UUID.randomUUID(), true)));
        }
    }

    @Test void nullsAndSelfDelegationFailClosed() throws Exception {
        try (OwnerDelegation authority = new OwnerDelegation(file(), true, true)) {
            assertFalse(result(authority.change(owner, "adult", owner, true)));
            assertFalse(result(authority.change(owner, "adult", owner, false)));
            assertFalse(result(authority.change(null, "adult", delegate, true)));
            assertFalse(result(authority.change(owner, "adult", null, false)));
            assertFalse(authority.allowed(null, "adult", delegate));
            assertFalse(authority.allowed(owner, "adult", null));
            assertEquals(Set.of(), authority.delegates(null, "adult"));
        }
    }

    @Test void grantWaitsForDurableWriteAndSnapshotsAreImmutable() throws Exception {
        ManualExecutor executor = new ManualExecutor();
        try (OwnerDelegation authority = manual(executor)) {
            CompletableFuture<Boolean> future = authority.change(owner, "adult", delegate, true);
            assertFalse(future.isDone());
            assertFalse(authority.allowed(owner, "adult", delegate));
            assertTrue(authority.delegates(owner, "adult").isEmpty());
            executor.run();
            assertTrue(result(future));
            assertTrue(authority.allowed(owner, "adult", delegate));
            assertFalse(authority.allowed(UUID.randomUUID(), "adult", delegate));
            Set<UUID> snapshot = authority.delegates(owner, "adult");
            assertEquals(Set.of(delegate), snapshot);
            assertThrows(UnsupportedOperationException.class, snapshot::clear);
            CompletableFuture<Boolean> remove = authority.change(owner, "adult", delegate, false);
            assertFalse(authority.allowed(owner, "adult", delegate));
            assertEquals(Set.of(delegate), snapshot);
            executor.run();
            assertTrue(result(remove));
        }
        try (OwnerDelegation restarted = new OwnerDelegation(file(), true, false)) {
            assertFalse(restarted.allowed(owner, "adult", delegate));
        }
    }

    @Test void grantSurvivesRestartButIsNotEnabledByPersistence() throws Exception {
        seedGrant();
        assertFalse(Files.exists(poison()));
        try (OwnerDelegation restarted = new OwnerDelegation(file(), true, false)) {
            assertEquals(Set.of(delegate), restarted.delegates(owner, "adult"));
        }
        try (OwnerDelegation defaults = new OwnerDelegation(file())) {
            assertFalse(defaults.allowed(owner, "adult", delegate));
        }
    }

    @Test void revocationPersistsWhileDisabledAndMinorPolicyDenies() throws Exception {
        seedGrant();
        ManualExecutor executor = new ManualExecutor();
        try (OwnerDelegation disabled = new OwnerDelegation(file(), false, false, executor,
                OwnerDelegation::atomicWrite)) {
            CompletableFuture<Boolean> remove = disabled.change(owner, "minor", delegate, false);
            assertFalse(remove.isDone());
            executor.run();
            assertTrue(result(remove));
        }
        try (OwnerDelegation restarted = new OwnerDelegation(file(), true, true)) {
            assertTrue(restarted.delegates(owner, "adult").isEmpty());
            assertTrue(result(restarted.change(owner, null, delegate, false)));
        }
    }

    @Test void pendingGrantCannotResurrectAfterImmediateRemoval() throws Exception {
        ManualExecutor executor = new ManualExecutor();
        try (OwnerDelegation authority = manual(executor)) {
            CompletableFuture<Boolean> grant = authority.change(owner, "adult", delegate, true);
            CompletableFuture<Boolean> remove = authority.change(owner, "minor", delegate, false);
            executor.run();
            assertFalse(result(grant));
            assertTrue(result(remove));
            assertFalse(authority.allowed(owner, "adult", delegate));
        }
        try (OwnerDelegation restarted = new OwnerDelegation(file(), true, false)) {
            assertFalse(restarted.allowed(owner, "adult", delegate));
        }
    }

    @Test void removeThenRegrantRequiresNewestDurableCompletion() throws Exception {
        seedGrant();
        ManualExecutor executor = new ManualExecutor();
        try (OwnerDelegation authority = manual(executor)) {
            CompletableFuture<Boolean> remove = authority.change(owner, "minor", delegate, false);
            CompletableFuture<Boolean> regrant = authority.change(owner, "adult", delegate, true);
            assertFalse(authority.allowed(owner, "adult", delegate));
            executor.run();
            assertTrue(result(remove));
            assertTrue(result(regrant));
            assertTrue(authority.allowed(owner, "adult", delegate));
        }
        try (OwnerDelegation restarted = new OwnerDelegation(file(), true, false)) {
            assertTrue(restarted.allowed(owner, "adult", delegate));
        }
    }

    @Test void inFlightGrantAndRevokeRaceIsFencedAndDiskWritesAreOffCallerThread() throws Exception {
        CountDownLatch writing = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        Thread caller = Thread.currentThread();
        AtomicBoolean offThread = new AtomicBoolean();
        OwnerDelegation.Writer writer = (path, bytes) -> {
            offThread.set(Thread.currentThread() != caller);
            if (path.equals(file()) && writing.getCount() != 0) {
                writing.countDown();
                await(release);
            }
            OwnerDelegation.atomicWrite(path, bytes);
        };
        try (OwnerDelegation authority = new OwnerDelegation(file(), true, false, null, writer)) {
            CompletableFuture<Boolean> grant = authority.change(owner, "adult", delegate, true);
            try {
                assertTrue(writing.await(5, TimeUnit.SECONDS));
                assertTrue(Files.exists(poison()));
                assertFalse(authority.allowed(owner, "adult", delegate));
                CompletableFuture<Boolean> remove = authority.change(owner, "adult", delegate, false);
                assertFalse(authority.allowed(owner, "adult", delegate));
                release.countDown();
                assertFalse(result(grant));
                assertTrue(result(remove));
                assertTrue(offThread.get());
            } finally { release.countDown(); }
        }
        try (OwnerDelegation restarted = new OwnerDelegation(file(), true, false)) {
            assertFalse(restarted.allowed(owner, "adult", delegate));
        }
    }

    @Test void eachStageOfGrantRemoveRegrantRaceWaitsForItsOwnDurability() throws Exception {
        ManualExecutor manual = new ManualExecutor();
        CountDownLatch[] writing = {new CountDownLatch(1), new CountDownLatch(1), new CountDownLatch(1)};
        CountDownLatch[] release = {new CountDownLatch(1), new CountDownLatch(1), new CountDownLatch(1)};
        AtomicInteger stateWrite = new AtomicInteger();
        OwnerDelegation.Writer writer = (path, bytes) -> {
            if (path.equals(file())) {
                int stage = stateWrite.getAndIncrement();
                writing[stage].countDown();
                await(release[stage]);
            }
            OwnerDelegation.atomicWrite(path, bytes);
        };
        ExecutorService worker = Executors.newSingleThreadExecutor();
        try (OwnerDelegation authority = new OwnerDelegation(file(), true, false, manual, writer)) {
            CompletableFuture<Boolean> first = authority.change(owner, "adult", delegate, true);
            CompletableFuture<Boolean> remove = authority.change(owner, "minor", delegate, false);
            CompletableFuture<Boolean> last = authority.change(owner, "adult", delegate, true);
            var drain = worker.submit(manual::run);
            for (int stage = 0; stage < 3; stage++) {
                assertTrue(writing[stage].await(5, TimeUnit.SECONDS));
                assertFalse(authority.allowed(owner, "adult", delegate));
                assertFalse(last.isDone());
                if (stage >= 1) assertFalse(result(first));
                if (stage == 2) assertTrue(result(remove));
                release[stage].countDown();
            }
            drain.get(5, TimeUnit.SECONDS);
            assertTrue(result(last));
            assertTrue(authority.allowed(owner, "adult", delegate));
        } finally {
            for (CountDownLatch latch : release) latch.countDown();
            worker.shutdown();
            assertTrue(worker.awaitTermination(5, TimeUnit.SECONDS));
        }
        try (OwnerDelegation restarted = new OwnerDelegation(file(), true, false)) {
            assertEquals(Set.of(delegate), restarted.delegates(owner, "adult"));
        }
    }

    @Test void failedRemovePoisonsRestartAndLaterQueuedWritesCannotRestoreOldGrant() throws Exception {
        seedGrant();
        ManualExecutor executor = new ManualExecutor();
        AtomicBoolean fail = new AtomicBoolean(true);
        OwnerDelegation.Writer writer = (path, bytes) -> {
            if (path.equals(file()) && fail.getAndSet(false)) throw new IOException("remove disk failure");
            OwnerDelegation.atomicWrite(path, bytes);
        };
        UUID other = UUID.randomUUID();
        try (OwnerDelegation authority = new OwnerDelegation(file(), true, false, executor, writer)) {
            CompletableFuture<Boolean> remove = authority.change(owner, "minor", delegate, false);
            CompletableFuture<Boolean> staleGrant = authority.change(owner, "adult", other, true);
            executor.run();
            assertFalse(result(remove));
            assertFalse(result(staleGrant));
            assertFalse(authority.allowed(owner, "adult", delegate));
            assertFalse(authority.allowed(owner, "adult", other));
            assertTrue(Files.exists(poison()));
            assertFalse(Files.readString(file()).contains(delegate.toString()));
            assertFalse(Files.readString(file()).contains(other.toString()));
            assertFalse(result(authority.change(owner, "adult", delegate, true)));
        }
        try (OwnerDelegation restarted = new OwnerDelegation(file(), true, true)) {
            assertTrue(restarted.delegates(owner, "adult").isEmpty());
            assertFalse(result(restarted.change(owner, "adult", delegate, true)));
            assertTrue(result(restarted.change(owner, "minor", delegate, false)));
            assertTrue(Files.exists(poison()));
        }
    }

    @Test void failedRemoveWithNoLaterWriteStillDeniesOldGrantAcrossRestart() throws Exception {
        seedGrant();
        ManualExecutor executor = new ManualExecutor();
        OwnerDelegation.Writer writer = (path, bytes) -> {
            if (path.equals(file())) throw new IOException("state unavailable");
            OwnerDelegation.atomicWrite(path, bytes);
        };
        try (OwnerDelegation authority = new OwnerDelegation(file(), true, false, executor, writer)) {
            CompletableFuture<Boolean> remove = authority.change(owner, "adult", delegate, false);
            assertFalse(authority.allowed(owner, "adult", delegate));
            executor.run();
            assertFalse(result(remove));
            assertTrue(Files.readString(file()).contains(delegate.toString()));
        }
        try (OwnerDelegation restarted = new OwnerDelegation(file(), true, true)) {
            assertFalse(restarted.allowed(owner, "adult", delegate));
        }
    }

    @Test void failureAfterAtomicReplacementNeverPublishesGrant() throws Exception {
        ManualExecutor executor = new ManualExecutor();
        OwnerDelegation.Writer writer = (path, bytes) -> {
            OwnerDelegation.atomicWrite(path, bytes);
            if (path.equals(file())) throw new IOException("uncertain directory fsync");
        };
        try (OwnerDelegation authority = new OwnerDelegation(file(), true, false, executor, writer)) {
            CompletableFuture<Boolean> grant = authority.change(owner, "adult", delegate, true);
            executor.run();
            assertFalse(result(grant));
            assertFalse(authority.allowed(owner, "adult", delegate));
        }
        try (OwnerDelegation restarted = new OwnerDelegation(file(), true, false)) {
            assertFalse(restarted.allowed(owner, "adult", delegate));
        }
    }

    @Test void totalDiskFailureDeniesRuntimeAndNeverRestoresOldGrantInLaterWrites() throws Exception {
        seedGrant();
        ManualExecutor executor = new ManualExecutor();
        AtomicBoolean diskDown = new AtomicBoolean(true);
        OwnerDelegation.Writer writer = (path, bytes) -> {
            if (diskDown.get()) throw new IOException("all disk I/O fails, including poison");
            OwnerDelegation.atomicWrite(path, bytes);
        };
        try (OwnerDelegation authority = new OwnerDelegation(file(), true, false, executor, writer)) {
            CompletableFuture<Boolean> remove = authority.change(owner, "adult", delegate, false);
            executor.run();
            assertFalse(result(remove));
            assertFalse(authority.allowed(owner, "adult", delegate));
            // This is the explicitly documented impossibility window: no marker was durable.
            assertFalse(Files.exists(poison()));
            diskDown.set(false);
            CompletableFuture<Boolean> retry = authority.change(owner, "minor", delegate, false);
            executor.run();
            assertTrue(result(retry));
            assertTrue(Files.exists(poison()));
            assertFalse(Files.readString(file()).contains(delegate.toString()));
        }
    }

    @Test void injectedParallelExecutorStillSerializesEveryDiskWrite() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(4);
        ExecutorService callers = Executors.newFixedThreadPool(4);
        AtomicInteger inWrite = new AtomicInteger();
        AtomicInteger maxWrites = new AtomicInteger();
        OwnerDelegation.Writer writer = (path, bytes) -> {
            int count = inWrite.incrementAndGet();
            maxWrites.accumulateAndGet(count, Math::max);
            try { OwnerDelegation.atomicWrite(path, bytes); }
            finally { inWrite.decrementAndGet(); }
        };
        Set<UUID> players = new java.util.HashSet<>();
        for (int i = 0; i < 16; i++) players.add(UUID.randomUUID());
        try (OwnerDelegation authority = new OwnerDelegation(file(), true, false, pool, writer)) {
            List<CompletableFuture<Boolean>> futures = new ArrayList<>();
            for (UUID player : players) {
                futures.add(CompletableFuture.supplyAsync(
                    () -> authority.change(owner, "adult", player, true), callers).thenCompose(f -> f));
            }
            for (CompletableFuture<Boolean> future : futures) assertTrue(result(future));
            assertEquals(players, authority.delegates(owner, "adult"));
            assertEquals(1, maxWrites.get());
        } finally {
            callers.shutdown();
            pool.shutdown();
            assertTrue(callers.awaitTermination(5, TimeUnit.SECONDS));
            assertTrue(pool.awaitTermination(5, TimeUnit.SECONDS));
        }
        try (OwnerDelegation restarted = new OwnerDelegation(file(), true, false)) {
            assertEquals(players, restarted.delegates(owner, "adult"));
        }
    }

    @Test void pendingGrantsCountAgainstRosterCapAndRemovalFreesCapacity() throws Exception {
        ManualExecutor executor = new ManualExecutor();
        try (OwnerDelegation authority = manual(executor)) {
            List<UUID> players = new ArrayList<>();
            for (int i = 0; i < OwnerDelegation.MAX_DELEGATES_PER_OWNER; i++) {
                UUID player = UUID.randomUUID();
                players.add(player);
                authority.change(owner, "adult", player, true);
            }
            UUID extra = UUID.randomUUID();
            assertFalse(result(authority.change(owner, "adult", extra, true)));
            CompletableFuture<Boolean> remove = authority.change(owner, "minor", players.getFirst(), false);
            CompletableFuture<Boolean> grant = authority.change(owner, "adult", extra, true);
            executor.run();
            assertTrue(result(remove));
            assertTrue(result(grant));
            assertEquals(OwnerDelegation.MAX_DELEGATES_PER_OWNER, authority.delegates(owner, "adult").size());
            assertFalse(authority.allowed(owner, "adult", players.getFirst()));
        }
    }

    @Test void globalRosterCapAlsoAppliesToLoadedStateAndNewGrants() throws Exception {
        StringBuilder state = new StringBuilder("craftmax-owner-delegation-v1\n");
        for (int i = 0; i < OwnerDelegation.MAX_DELEGATES; i++) {
            state.append(new UUID(0, i + 1L)).append(' ').append(delegate).append('\n');
        }
        Files.writeString(file(), state);
        try (OwnerDelegation authority = new OwnerDelegation(file(), true, false)) {
            assertFalse(result(authority.change(owner, "adult", delegate, true)));
            assertTrue(result(authority.change(new UUID(0, 1), "minor", delegate, false)));
            assertTrue(result(authority.change(owner, "adult", delegate, true)));
        }
        state.append(owner).append(' ').append(delegate).append('\n');
        Files.writeString(file(), state);
        assertThrows(IOException.class, () -> new OwnerDelegation(file(), true, false));
    }

    @Test void corruptAndOverCapacityRostersFailStartupWithoutPartialAuthority() throws Exception {
        String header = "craftmax-owner-delegation-v1\n";
        String goodRow = owner + " " + delegate + "\n";
        for (String bad : List.of("garbage", header + goodRow + "bad\n", header + goodRow + goodRow,
                header + owner + " " + owner + "\n", header + "1-1-1-1-1 " + delegate + "\n")) {
            Files.writeString(file(), bad);
            assertThrows(IOException.class, () -> new OwnerDelegation(file(), true, false));
        }
        StringBuilder oversizedRoster = new StringBuilder(header);
        for (int i = 0; i <= OwnerDelegation.MAX_DELEGATES_PER_OWNER; i++) {
            oversizedRoster.append(owner).append(' ').append(UUID.randomUUID()).append('\n');
        }
        Files.writeString(file(), oversizedRoster);
        assertThrows(IOException.class, () -> new OwnerDelegation(file(), true, false));
        Files.writeString(file(), "x".repeat(400_001));
        assertThrows(IOException.class, () -> new OwnerDelegation(file(), true, false));
    }

    @Test void poisonMarkerDeniesEvenWhenRosterCannotBeParsed() throws Exception {
        Files.writeString(file(), "invalid");
        Files.writeString(poison(), "interrupted transaction");
        try (OwnerDelegation authority = new OwnerDelegation(file(), true, true)) {
            assertFalse(authority.allowed(owner, "adult", delegate));
            assertFalse(result(authority.change(owner, "adult", delegate, true)));
        }
    }

    @Test void executorRejectionFailsClosedWithoutCallerThreadDiskFallback() throws Exception {
        seedGrant();
        Executor reject = task -> { throw new RejectedExecutionException("closed test executor"); };
        try (OwnerDelegation authority = new OwnerDelegation(file(), true, false, reject,
                (path, bytes) -> fail("No caller thread I/O"))) {
            assertFalse(result(authority.change(owner, "adult", delegate, false)));
            assertFalse(authority.allowed(owner, "adult", delegate));
            assertFalse(result(authority.change(owner, "adult", delegate, true)));
        }
    }

    @Test void closeIsNonblockingFencesAuthorityAndDrainsAcceptedRemovals() throws Exception {
        seedGrant();
        ManualExecutor executor = new ManualExecutor();
        OwnerDelegation authority = manual(executor);
        CompletableFuture<Boolean> removal = authority.change(owner, "minor", delegate, false);
        authority.close();
        authority.close();
        assertFalse(removal.isDone());
        assertFalse(authority.allowed(owner, "adult", delegate));
        assertFalse(result(authority.change(owner, "adult", delegate, true)));
        executor.run();
        assertTrue(result(removal));
        try (OwnerDelegation restarted = new OwnerDelegation(file(), true, false)) {
            assertFalse(restarted.allowed(owner, "adult", delegate));
        }
    }

    @Test void cancelledFutureDoesNotCancelDurableRevocation() throws Exception {
        seedGrant();
        ManualExecutor executor = new ManualExecutor();
        try (OwnerDelegation authority = manual(executor)) {
            CompletableFuture<Boolean> remove = authority.change(owner, "adult", delegate, false);
            assertTrue(remove.cancel(false));
            executor.run();
            assertFalse(authority.allowed(owner, "adult", delegate));
        }
        try (OwnerDelegation restarted = new OwnerDelegation(file(), true, false)) {
            assertFalse(restarted.allowed(owner, "adult", delegate));
        }
    }

    @Test void successfulAtomicWritesLeaveNoTemporaryFiles() throws Exception {
        seedGrant();
        try (var paths = Files.list(directory)) {
            assertEquals(List.of(file()), paths.toList());
        }
        assertTrue(Files.readString(file(), StandardCharsets.UTF_8)
            .startsWith("craftmax-owner-delegation-v1\n"));
    }

    private void seedGrant() throws Exception {
        try (OwnerDelegation authority = new OwnerDelegation(file(), true, false)) {
            assertTrue(result(authority.change(owner, "adult", delegate, true)));
        }
    }

    private static void await(CountDownLatch latch) throws IOException {
        try {
            if (!latch.await(5, TimeUnit.SECONDS)) throw new IOException("test latch timed out");
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new IOException(interrupted);
        }
    }
}
