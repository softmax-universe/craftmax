package com.softmax.craftmax.custody;

import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;
import com.softmax.craftmax.custody.ExactWriterProvenance.Frame;
import java.io.InputStream;
import java.util.*;
import org.junit.jupiter.api.*;

/** Executes transformed stores through direct dispatch, not simulated stack frames. */
public class ExactWriterProvenanceTest {
    public interface Writer {
        void write();
        void write(int value);
        void detour();
        void callback(Runnable callback);
    }
    private CustodyLedger ledger;
    private WriteBoundary boundary;
    private Writer writer;
    private Class<?> writerClass;
    private Lease lease;
    private final Resource resource = new Resource("test", "exact-writer");

    private Object previousBoundary;
    @BeforeEach void setup() throws Exception {
        var hook = BoundaryHooks.class.getDeclaredField("boundary");
        hook.setAccessible(true); previousBoundary = hook.get(null); hook.set(null, null);
        ledger = new CustodyLedger(() -> true, 64);
        boundary = new WriteBoundary(ledger, 64);
        BoundaryHooks.install(boundary);
        writerClass = loadWriter();
        writer = (Writer)writerClass.getConstructor().newInstance();
        boundary.bind(writer, List.of(resource));
        lease = ledger.acquire("test-helper", List.of(resource));
    }
    @AfterEach void restoreBoundary() throws Exception {
        var hook = BoundaryHooks.class.getDeclaredField("boundary");
        hook.setAccessible(true); hook.set(null, previousBoundary);
    }
    private static Class<?> loadWriter() throws Exception {
        byte[] original;
        try (InputStream in = ExactWriterProvenanceTest.class.getResourceAsStream("fixture/ExactStorageWriter.class")) {
            original = Objects.requireNonNull(in).readAllBytes();
        }
        byte[] transformed = new StoreTransformer().transform(original);
        return new ClassLoader(ExactWriterProvenanceTest.class.getClassLoader()) {
            Class<?> define() { return defineClass(null, transformed, 0, transformed.length); }
        }.define();
    }
    private Frame frame(String method, String descriptor) { return new Frame(writerClass, method, descriptor); }
    private Frame anchor() { return new Frame(ExactWriterProvenanceTest.class, "commit", "(I)V"); }
    private ExactWriterProvenance policy(Frame... frames) {
        return new ExactWriterProvenance(List.of(List.of(frames)));
    }
    private void commit(int mode) {
        switch (mode) {
            case 0 -> writer.write();
            case 1 -> writer.write(1);
            case 2 -> writer.detour();
            case 3 -> writer.callback(writer::write);
            case 4 -> {
                try { writerClass.getMethod("write").invoke(writer); }
                catch (ReflectiveOperationException failure) { throw new AssertionError(failure); }
            }
            default -> throw new AssertionError(mode);
        }
    }
    private void execute(ExactWriterProvenance policy, int mode) {
        assertDoesNotThrow(() -> ledger.helperWrite(lease, List.of(resource), policy, () -> commit(mode)));
    }
    private void lost() { assertEquals(State.LOST, ledger.receipt(lease).state()); }

    @Test void exactDirectPathConsumesOriginalReceiptAndRejectsStaleReuse() throws Exception {
        Receipt original = ledger.receipt(lease);
        ExactWriterProvenance policy = policy(frame("write", "()V"), anchor());
        ledger.helperWrite(lease, original, List.of(resource), policy, () -> commit(0));
        Receipt acknowledged = ledger.receipt(lease);
        assertEquals(State.HELD, acknowledged.state());
        assertTrue(ledger.validate(acknowledged));
        assertEquals(original.helperWrites() + 1, acknowledged.helperWrites());
        assertFalse(ledger.validate(original));
        assertThrows(IllegalStateException.class,
            () -> ledger.helperWrite(lease, original, List.of(resource), policy, () -> commit(0)));
    }
    @Test void otherOverloadInSameDefiningClassCannotBorrowPath() {
        execute(policy(frame("write", "()V"), anchor()), 1); lost();
    }
    @Test void extraMethodInSameDefiningClassCannotBorrowPath() {
        execute(policy(frame("write", "()V"), anchor()), 2); lost();
    }
    @Test void hiddenMethodReferenceCallbackCannotBorrowPath() {
        execute(policy(frame("write", "()V"), anchor()), 3); lost();
    }
    @Test void bootstrapReflectionFramesAreNotImplicitlyTrusted() {
        execute(policy(frame("write", "()V"), anchor()), 4); lost();
    }
    @Test void sameNameAndBytesInAnotherLoaderCannotBorrowPath() throws Exception {
        Class<?> other = loadWriter();
        execute(policy(new Frame(other, "write", "()V"), anchor()), 0); lost();
    }
    @Test void completeAlternativePathCanAuthorizeAnExplicitDetour() {
        execute(policy(frame("write", "()V"), frame("detour", "()V"), anchor()), 2);
        assertTrue(ledger.validate(ledger.receipt(lease)));
    }
    @Test void allowedCoordinatesCannotBeReorderedOrMixedBetweenPaths() {
        ExactWriterProvenance policy = new ExactWriterProvenance(List.of(
            List.of(frame("detour", "()V"), frame("write", "()V"), anchor()),
            List.of(frame("write", "()V"), frame("callback", "(Ljava/lang/Runnable;)V"), anchor())));
        execute(policy, 2); lost();
    }
    @Test void pathConfigurationIsCopiedBeforeUse() {
        List<Frame> path = new ArrayList<>(List.of(frame("write", "()V"), anchor()));
        List<List<Frame>> paths = new ArrayList<>(List.of(path));
        ExactWriterProvenance policy = new ExactWriterProvenance(paths);
        path.clear(); paths.clear();
        execute(policy, 0); assertTrue(ledger.validate(ledger.receipt(lease)));
    }
    @Test void missingBoundaryNeverAuthorizesEvenWithAnAnchorOnStack() {
        assertFalse(policy(anchor()).authorized());
    }
    @Test void arbitraryPublicCallbackEntryIsNotAWriterAnchor() {
        assertThrows(IllegalArgumentException.class,
            () -> policy(frame("callback", "(Ljava/lang/Runnable;)V")));
    }
    @Test void emptyOrUnboundedPoliciesRefuse() {
        assertThrows(IllegalArgumentException.class, () -> new ExactWriterProvenance(List.of()));
        assertThrows(IllegalArgumentException.class, () -> new ExactWriterProvenance(List.of(List.of())));
        assertThrows(IllegalArgumentException.class,
            () -> new ExactWriterProvenance(Collections.nCopies(257, List.of(anchor()))));
        assertThrows(IllegalArgumentException.class,
            () -> new ExactWriterProvenance(List.of(Collections.nCopies(129, anchor()))));
    }
}
