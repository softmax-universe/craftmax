package com.softmax.craftmax.custody;

import java.io.InputStream;
import java.util.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Real transformed stores/bulk and collection call sites, plus deterministic
 * interleavings at the native admission lock. Not Paper coverage qualification. */
class NativeGraphTest {
    public static final class Hooks {
        static WriteBoundary boundary;
        public static Object before(Object storage, Object reference, String site) { return boundary.before(storage, reference, site); }
        public static Object beforeField(Object storage, Class<?> owner, String name, String desc, Object reference, String site) {
            return boundary.beforeField(storage, owner, name, desc, reference, site);
        }
        public static void after(Object token) { ((Write)token).close(); }
        public static void failed(Object token) { ((Write)token).failed(); }
    }
    private CustodyLedger ledger;
    private WriteBoundary boundary;
    private Class<?> writerClass;
    private Object writer;
    private final Resource resource = new Resource("graph-test", "one");
    private NativeGraph graph;

    static List<Object> children(Object value) {
        Class<?> type = value.getClass();
        if (type == HashMap.class) {
            List<Object> result = new ArrayList<>();
            ((Map<?, ?>)value).forEach((k,v) -> { result.add(k); result.add(v); });
            return result;
        }
        if (type == ArrayList.class) return new ArrayList<>((List<?>)value);
        if (type == Object[].class) return Arrays.asList((Object[])value);
        if (type == byte[].class || type == int[].class || type == long[].class || type == String.class)
            return List.of();
        throw new IllegalArgumentException("unsupported native node: " + type);
    }
    @BeforeEach void setup() throws Exception {
        ledger = new CustodyLedger(() -> true, 16);
        boundary = new WriteBoundary(ledger, 256);
        Hooks.boundary = boundary;
        graph = new NativeGraph(NativeGraphTest::children, 128, 512);
        byte[] bytes;
        try (InputStream in = getClass().getResourceAsStream("fixture/StorageWriter.class")) {
            byte[] transformed = new StoreTransformer().transform(Objects.requireNonNull(in).readAllBytes());
            org.objectweb.asm.ClassWriter output = new org.objectweb.asm.ClassWriter(0);
            new org.objectweb.asm.ClassReader(transformed).accept(new org.objectweb.asm.ClassVisitor(org.objectweb.asm.Opcodes.ASM9, output) {
                @Override public org.objectweb.asm.MethodVisitor visitMethod(int a, String n, String d, String s, String[] e) {
                    return new org.objectweb.asm.MethodVisitor(org.objectweb.asm.Opcodes.ASM9, super.visitMethod(a,n,d,s,e)) {
                        @Override public void visitMethodInsn(int op, String owner, String name, String desc, boolean iface) {
                            if (owner.equals(org.objectweb.asm.Type.getInternalName(BoundaryHooks.class))) owner = org.objectweb.asm.Type.getInternalName(Hooks.class);
                            super.visitMethodInsn(op,owner,name,desc,iface);
                        }
                    };
                }
            },0);
            bytes = output.toByteArray();
        }
        writerClass = new ClassLoader(getClass().getClassLoader()) {
            Class<?> define() { return defineClass(null, bytes, 0, bytes.length); }
        }.define();
        writer = writerClass.getConstructor().newInstance();
    }
    private Lease bind(Object root) {
        boundary.bindGraph(root, List.of(resource), graph);
        return ledger.acquire("helper", List.of(resource));
    }
    private void call(String name, Class<?>[] args, Object... values) throws Exception {
        writerClass.getMethod(name, args).invoke(writer, values);
    }
    private void lost(Lease lease) {
        assertEquals(State.LOST, ledger.receipt(lease).state());
        assertFalse(ledger.validate(ledger.receipt(lease)));
    }
    @Test void nestedByteIntLongAliasesLoseEvenOnIdenticalStores() throws Exception {
        for (Object[] row : List.of(new Object[]{new byte[]{1}, byte.class, (byte)1},
                new Object[]{new int[]{1}, int.class, 1}, new Object[]{new long[]{1}, long.class, 1L})) {
            Object alias = row[0];
            Lease lease = bind(new HashMap<>(Map.of("nested", new Object[]{alias})));
            call("array", new Class<?>[]{alias.getClass(), (Class<?>)row[1]}, alias, row[2]);
            lost(lease);
        }
    }
    @Test void byteAliasAbaNeverRestoresTheOriginalReceipt() throws Exception {
        byte[] alias = {1}; Lease lease = bind(new Object[]{new Object[]{alias}});
        Receipt original = ledger.receipt(lease);
        call("array", new Class<?>[]{byte[].class, byte.class}, alias, (byte)2);
        lost(lease); // synchronous, before the restoring write
        call("array", new Class<?>[]{byte[].class, byte.class}, alias, (byte)1);
        assertArrayEquals(new byte[]{1}, alias);
        assertFalse(ledger.validate(original));
    }
    @Test void helperMapPublicationClosesPrebuiltDescendantsAndFencesReceipts() throws Exception {
        HashMap<String,Object> root = new HashMap<>(); Lease lease = bind(root);
        Receipt old = ledger.receipt(lease);
        byte[] alias = {1}; Object nested = new Object[]{new HashMap<>(Map.of("bytes", alias))};
        ledger.helperWrite(lease, List.of(resource), () -> true,
            () -> call("map", new Class<?>[]{Map.class, Object.class}, root, nested));
        Receipt fresh = ledger.receipt(lease);
        assertEquals(State.HELD, fresh.state()); assertTrue(fresh.sequence() > old.sequence());
        assertFalse(ledger.validate(old)); assertTrue(ledger.validate(fresh));
        call("array", new Class<?>[]{byte[].class, byte.class}, alias, (byte)1);
        lost(lease);
    }
    @Test void foreignMapPublicationRemainsCoveredAfterReacquire() throws Exception {
        HashMap<String,Object> root = new HashMap<>(); Lease lease = bind(root);
        int[] alias = {1};
        call("map", new Class<?>[]{Map.class, Object.class}, root, new Object[]{alias}); lost(lease);
        lease = ledger.acquire("next", List.of(resource));
        call("array", new Class<?>[]{int[].class, int.class}, alias, 1); lost(lease);
    }
    @Test void listAndSystemArraycopyPublicationClosePrebuiltGraphs() throws Exception {
        long[] alias = {1}; ArrayList<Object> list = new ArrayList<>(); list.add(null);
        Lease lease = bind(list);
        ledger.helperWrite(lease, List.of(resource), () -> true,
            () -> call("list", new Class<?>[]{List.class, Object.class}, list, new Object[]{alias}));
        assertTrue(ledger.validate(ledger.receipt(lease)));
        call("array", new Class<?>[]{long[].class, long.class}, alias, 1L); lost(lease);
        Object[] destination = {null}; byte[] second = {2}; lease = bind(destination);
        Lease active = lease;
        ledger.helperWrite(active, List.of(resource), () -> true,
            () -> call("arraycopy", new Class<?>[]{Object.class,Object.class}, new Object[]{new Object[]{second}}, destination));
        assertTrue(ledger.validate(ledger.receipt(active)));
        call("array", new Class<?>[]{byte[].class, byte.class}, second, (byte)2); lost(active);
    }
    @Test void replacedOldAliasesStayBound() throws Exception {
        byte[] old = {1}; Object[] root = {old}; Lease lease = bind(root);
        ledger.helperWrite(lease, List.of(resource), () -> true,
            () -> call("array", new Class<?>[]{Object[].class,Object.class}, root, new byte[]{1}));
        assertTrue(ledger.validate(ledger.receipt(lease)));
        call("array", new Class<?>[]{byte[].class,byte.class}, old, (byte)1); lost(lease);
    }
    @Test void pendingDescendantCannotBeLaunderedThroughHelperPublication() throws Exception {
        Object[] root = {null}; byte[] descendant = {1}; Lease lease = bind(root);
        Write foreign = boundary.before(descendant, null, "pending descendant");
        ledger.helperWrite(lease, List.of(resource), () -> true, () -> {
            try (Write publish = boundary.before(root, new Object[]{descendant}, "nested publication")) {
                lost(lease);
            }
        });
        foreign.close();
        assertNotNull(ledger.acquire("next", List.of(resource)));
    }
    @Test void lateBoundPendingMapPublicationClosesItsFinalGraphBeforeReacquisition() throws Exception {
        Object[] root = {null}; HashMap<String,Object> descendant = new HashMap<>();
        byte[] laterAlias = {1}; Lease lease = bind(root);
        java.util.concurrent.CountDownLatch admitted = new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.CountDownLatch proceed = new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.atomic.AtomicReference<Throwable> failure = new java.util.concurrent.atomic.AtomicReference<>();
        Thread foreign = new Thread(() -> {
            try (Write pending = boundary.before(descendant, null, "initially unbound map put")) {
                admitted.countDown();
                if (!proceed.await(5, java.util.concurrent.TimeUnit.SECONDS)) throw new AssertionError("publication was not released");
                descendant.put("new", laterAlias);
            } catch (Throwable e) { failure.set(e); }
        });
        foreign.start();
        try {
            assertTrue(admitted.await(5, java.util.concurrent.TimeUnit.SECONDS));
            ledger.helperWrite(lease, List.of(resource), () -> true, () -> {
                try (Write publish = boundary.before(root, descendant, "publish pending map")) { root[0] = descendant; }
            });
            lost(lease);
            assertThrows(IllegalStateException.class, () -> ledger.acquire("too-early", List.of(resource)));
        } finally { proceed.countDown(); foreign.join(5000); }
        assertFalse(foreign.isAlive()); assertNull(failure.get());
        Lease next = ledger.acquire("next", List.of(resource));
        Receipt original = ledger.receipt(next);
        call("array", new Class<?>[]{byte[].class, byte.class}, laterAlias, (byte)1);
        lost(next); assertFalse(ledger.validate(original));
    }
    @Test void unknownNodeRejectsInitialGraphWithoutPartialBinding() {
        assertThrows(IllegalArgumentException.class, () -> bind(new Object[]{new byte[]{1}, new Object()}));
        assertEquals(0, boundary.boundObjects());
    }
    @Test void graphNodeAndEdgeBoundsAreFailClosedAndCycleSafe() {
        Object[] cycle = new Object[1]; cycle[0] = cycle;
        assertEquals(1, new NativeGraph(NativeGraphTest::children, 1, 1).closure(cycle).size());
        assertThrows(IllegalStateException.class, () -> new NativeGraph(NativeGraphTest::children, 1, 8).closure(new Object[]{new byte[1]}));
        assertThrows(IllegalStateException.class, () -> new NativeGraph(NativeGraphTest::children, 8, 1).closure(new Object[]{null,null}));
    }
    @Test void initialGraphBindingCapacityIsPreflightedWithoutPartialRegistration() {
        WriteBoundary small = new WriteBoundary(ledger, 2);
        assertThrows(IllegalStateException.class, () -> small.bindGraph(new Object[]{new byte[1],new int[1]}, List.of(resource), graph));
        assertEquals(0, small.boundObjects());
    }
    @Test void initialGraphBindingRefusesAnyAdmittedMutation() {
        try (Write pending = boundary.before(new byte[1], null, "unbound pending")) {
            assertThrows(IllegalStateException.class, () -> bind(new Object[]{new byte[1]}));
            assertEquals(0, boundary.boundObjects());
        }
        assertNotNull(bind(new Object[]{new byte[1]}));
    }
    @Test void unknownPublishedGraphPermanentlyStopsAdmission() {
        Object[] root = {null}; Lease lease = bind(root);
        assertThrows(IllegalArgumentException.class, () -> boundary.before(root, new Object(), "unknown publication"));
        lost(lease);
        assertThrows(IllegalStateException.class, () -> ledger.acquire("next", List.of(resource)));
    }
    private void jdkGraph() throws Exception {
        JdkStorageGraph jdk = new JdkStorageGraph(256);
        graph = new NativeGraph(new NativeGraph.Reader() {
            @Override public Object owner(Object value) { return jdk.owner(value); }
            @Override public List<Object> children(Object value) {
                return jdk.accepts(value) ? jdk.children(value) : NativeGraphTest.children(value);
            }
        }, 1024, 4096);
    }
    @Test void actualJdkIteratorRemoveFindsLeasedMapWithoutPriorViewRegistration() throws Exception {
        jdkGraph(); HashMap<String,Object> root = new HashMap<>(Map.of("key", new byte[]{1}));
        Iterator<?> iterator = root.entrySet().iterator(); iterator.next();
        Lease lease = bind(root); Receipt original = ledger.receipt(lease);
        call("iteratorRemove", new Class<?>[]{Iterator.class}, iterator);
        assertTrue(root.isEmpty()); lost(lease); assertFalse(ledger.validate(original));
    }
    @Test void actualJdkViewNoOpClearRevokesAndOldViewRetainsOwnerBinding() throws Exception {
        jdkGraph(); HashMap<String,Object> root = new HashMap<>(); Collection<?> view = root.values();
        Lease lease = bind(root);
        call("collectionClear", new Class<?>[]{Collection.class}, view); lost(lease);
        ledger.release(lease); lease = ledger.acquire("next", List.of(resource));
        call("collectionClear", new Class<?>[]{Collection.class}, view); lost(lease);
    }
    @Test void actualJdkListIteratorHelperPublicationClosesNestedAliases() throws Exception {
        jdkGraph(); ArrayList<Object> root = new ArrayList<>(); root.add(new byte[]{1});
        ListIterator<Object> iterator = root.listIterator(); iterator.next(); Lease lease = bind(root);
        Receipt prior = ledger.receipt(lease); byte[] published = {2};
        ledger.helperWrite(lease, List.of(resource), () -> true,
            () -> call("listIteratorSet", new Class<?>[]{ListIterator.class,Object.class}, iterator, new Object[]{published}));
        Receipt fresh = ledger.receipt(lease); assertTrue(ledger.validate(fresh)); assertFalse(ledger.validate(prior));
        call("array", new Class<?>[]{byte[].class,byte.class}, published, (byte)2); lost(lease);
    }
    @Test void pendingInitiallyUnboundIteratorTracksItsOwnerThroughPublicationAndReacquire() throws Exception {
        jdkGraph(); Object[] root = {null}; Lease lease = bind(root);
        ArrayList<Object> child = new ArrayList<>(); child.add(null);
        ListIterator<Object> iterator = child.listIterator(); iterator.next(); byte[] alias = {3};
        try (Write pending = boundary.before(iterator, null, "initially unbound iterator set")) {
            ledger.helperWrite(lease, List.of(resource), () -> true, () -> {
                try (Write publish = boundary.before(root, child, "publish iterator owner")) { root[0] = child; }
            });
            lost(lease);
            assertThrows(IllegalStateException.class, () -> ledger.acquire("too early", List.of(resource)));
            iterator.set(new Object[]{alias});
        }
        Lease next = ledger.acquire("next", List.of(resource));
        call("array", new Class<?>[]{byte[].class,byte.class}, alias, (byte)3); lost(next);
    }
}
