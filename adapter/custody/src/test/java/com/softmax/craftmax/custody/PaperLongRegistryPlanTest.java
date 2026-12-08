package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.jar.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Real unmodified pinned concurrentutil implementation, not layout stubs.
 * Manual boundary entry here; actual transformed call sites run in Paper. */
class PaperLongRegistryPlanTest {
    static final String NAME = "ca.spottedleaf.concurrentutil.map.ConcurrentLong2ReferenceChainedHashTable";
    static final class Loader extends ClassLoader implements AutoCloseable {
        final JarFile jar; boolean record = true;
        Loader(Path path) throws IOException { super(ClassLoader.getPlatformClassLoader()); jar = new JarFile(path.toFile()); }
        @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
            String internal = name.replace('.','/'); JarEntry entry = jar.getJarEntry(internal+".class");
            if (entry == null) throw new ClassNotFoundException(name);
            try (InputStream in = jar.getInputStream(entry)) {
                byte[] bytes = in.readAllBytes();
                if (record) NativeInputs.record(this,internal,bytes);
                return defineClass(name,bytes,0,bytes.length);
            } catch (IOException e) { throw new ClassNotFoundException(name,e); }
        }
        public void close() throws IOException { jar.close(); }
    }
    static Path path; static Loader loader; static Class<?> type, entryType;
    Object map, expected; PaperLongRegistryPlan reader;
    final Resource resource = new Resource("registry-test","world/3/-2");
    @BeforeAll static void open() throws Exception {
        String jar = System.getenv("CUSTODY_CONCURRENTUTIL_JAR");
        Assumptions.assumeTrue(jar!=null,"opt-in pinned concurrentutil input required");
        path = Path.of(jar); loader = new Loader(path);
        type = Class.forName(NAME,true,loader); entryType = Class.forName(NAME+"$TableEntry",true,loader);
    }
    @AfterAll static void close() throws Exception { if (loader!=null) loader.close(); }
    static Field field(Class<?> type,String name) throws Exception { Field f=type.getDeclaredField(name); f.setAccessible(true); return f; }
    static Object get(Object owner,String name) throws Exception { return field(owner.getClass(),name).get(owner); }
    static void set(Object owner,String name,Object value) throws Exception { field(owner.getClass(),name).set(owner,value); }
    static Object entry(long key,Object value) throws Exception { return entryType.getConstructor(long.class,Object.class).newInstance(key,value); }
    Object[] buckets() throws Exception { return (Object[])get(map,"table"); }
    Object node(long key) throws Exception {
        for (Object n=buckets()[PaperLongRegistryPlan.bucket(key,buckets().length)];n!=null;n=get(n,"next"))
            if ((Long)get(n,"key")==key) return n;
        throw new AssertionError("missing node");
    }
    void put(long key,Object value) throws Exception { type.getMethod("put",long.class,Object.class).invoke(map,key,value); }
    @BeforeEach void setup() throws Exception {
        map=type.getConstructor().newInstance();
        expected=new Object() { @Override public boolean equals(Object other) { throw new AssertionError("value equality callback"); }
            @Override public int hashCode() { throw new AssertionError("value hash callback"); }};
        put(3L,expected); reader=new PaperLongRegistryPlan(map,1024,1024);
    }
    BindingPlan read() { return reader.read(map,3L,expected,resource); }
    Lease bind(CustodyLedger ledger,WriteBoundary boundary) { return boundary.bindAndAcquire("helper",this::read); }

    @Test void realLookupAndProjectionAgreeIncludingSignedExtremesAndCollisionChains() throws Exception {
        for (long k : new long[]{0,1,-1,Long.MIN_VALUE,Long.MAX_VALUE,7,16,19,32,48,64,80,96,112}) put(k,new Object());
        BindingPlan plan=read(); assertEquals(Set.of(resource),plan.resources());
        assertEquals(1,plan.fixedStorage().size()); assertSame(buckets(),plan.fixedStorage().getFirst().root());
        assertSame(expected,type.getMethod("get",long.class).invoke(map,3L));
        assertTrue(plan.edges().stream().noneMatch(e -> e.owner()==expected));
        for (long k : new long[]{0,1,-1,Long.MIN_VALUE,Long.MAX_VALUE}) {
            Object v=type.getMethod("get",long.class).invoke(map,k);
            assertNotNull(reader.read(map,k,v,resource));
        }
    }
    @Test void equalValueButDifferentRegisteredIdentityIsNotCustody() throws Exception {
        assertThrows(IllegalArgumentException.class,() -> reader.read(map,3L,new Object(),resource));
        assertThrows(IllegalArgumentException.class,() -> reader.read(map,4L,expected,resource));
        assertThrows(IllegalArgumentException.class,() -> reader.read(map,3L,null,resource));
    }
    @Test void everyExactEntryFieldRevokesIncludingSameNullAndPrimitiveValues() throws Exception {
        Object n=node(3L);
        for (String name : List.of("key","value","next","resize")) {
            CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary b=new WriteBoundary(ledger,64);
            Lease lease=bind(ledger,b); Receipt old=ledger.receipt(lease); Field f=field(entryType,name);
            Object reference=f.getType().isPrimitive()?null:f.get(n);
            try (Write ignored=b.beforeField(n,entryType,name,f.getType().descriptorString(),reference,"identical entry field")) {}
            assertFalse(ledger.validate(old),name); assertEquals(State.LOST,ledger.receipt(lease).state(),name);
        }
    }
    @Test void sameTableReferenceThresholdAndEmptyBucketAttemptsRevoke() throws Exception {
        for (String name : List.of("table","threshold")) {
            CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary b=new WriteBoundary(ledger,64);
            Lease lease=bind(ledger,b); Field f=field(type,name);
            try (Write ignored=b.beforeField(map,type,name,f.getType().descriptorString(),name.equals("table")?buckets():null,"same map edge")) {}
            assertEquals(State.LOST,ledger.receipt(lease).state());
        }
        CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary b=new WriteBoundary(ledger,64);
        Lease lease=bind(ledger,b);
        try (Write ignored=b.before(buckets(),null,"write null into empty bucket")) {}
        assertEquals(State.LOST,ledger.receipt(lease).state());
    }
    @Test void fixedRegistrationCannotBorrowHelperTerminalPermit() throws Exception {
        CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary b=new WriteBoundary(ledger,64);
        Lease lease=bind(ledger,b); Receipt old=ledger.receipt(lease); Object n=node(3L);
        ledger.helperWrite(lease,old,Set.of(resource),() -> true,() -> {
            try (Write ignored=b.beforeField(n,entryType,"value","Ljava/lang/Object;",expected,"same registration under permit")) {}
        });
        assertFalse(ledger.validate(old)); assertEquals(State.LOST,ledger.receipt(lease).state());
    }
    @Test void unrelatedSizeAndViewCacheDoNotBindValuesOrPoisonRegistration() throws Exception {
        CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary b=new WriteBoundary(ledger,64);
        Lease lease=bind(ledger,b); Receipt old=ledger.receipt(lease);
        try (Write ignored=b.beforeField(map,type,"values",field(type,"values").getType().descriptorString(),null,"view cache")) {}
        try (Write ignored=b.before(expected,null,"unrelated value contents")) {}
        assertTrue(ledger.validate(old));
    }
    @Test void retainedTableAndNodeAliasesStayFencedAfterReplacement() throws Exception {
        CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary b=new WriteBoundary(ledger,64);
        Lease first=bind(ledger,b); Object[] original=buckets(); Object n=node(3L);
        try (Write ignored=b.beforeField(map,type,"table",field(type,"table").getType().descriptorString(),original.clone(),"table replaced")) {
            set(map,"table",original.clone());
        }
        assertEquals(State.LOST,ledger.receipt(first).state()); ledger.release(first);
        Lease later=bind(ledger,b);
        try (Write ignored=b.before(original,null,"retained old table")) {}
        assertEquals(State.LOST,ledger.receipt(later).state());
        ledger.release(later); later=bind(ledger,b);
        try (Write ignored=b.before(n,null,"retained old node")) {}
        assertEquals(State.LOST,ledger.receipt(later).state());
    }
    @Test void activeResizeBeforeDuringAndAfterTablePublicationIsRefused() throws Exception {
        Object[] original=buckets(); Object n=node(3L);
        set(map,"threshold",-2); assertThrows(IllegalArgumentException.class,this::read);
        set(map,"threshold",12); set(n,"resize",true); assertThrows(IllegalArgumentException.class,this::read);
        set(n,"resize",false); set(map,"table",original.clone()); set(map,"threshold",-2);
        assertThrows(IllegalArgumentException.class,this::read);
        set(map,"threshold",-1); assertNotNull(read()); // legitimate non-resizable state
        for (int invalid : new int[]{0,-3,Integer.MIN_VALUE}) {
            set(map,"threshold",invalid); assertThrows(IllegalArgumentException.class,this::read);
        }
    }
    @Test void malformedChainsAndHashPlacementAreRefusedBeforePublishingBindings() throws Exception {
        Object n=node(3L); Object[] a=buckets(); int slot=PaperLongRegistryPlan.bucket(3L,a.length);
        a[slot]=null; a[(slot+1)&(a.length-1)]=n; assertThrows(IllegalArgumentException.class,this::read);
        a[(slot+1)&(a.length-1)]=null; a[slot]=n;
        set(n,"next",n); assertThrows(IllegalArgumentException.class,this::read);
        set(n,"next",entry(3L,expected)); assertThrows(IllegalArgumentException.class,this::read);
        set(n,"next",null); set(n,"value",null); assertThrows(IllegalArgumentException.class,this::read);
        CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary b=new WriteBoundary(ledger,64);
        assertThrows(IllegalArgumentException.class,() -> bind(ledger,b)); assertEquals(0,b.boundObjects());
    }
    @Test void markerInsideChainSharedTailAndCapacityBoundsAreRefused() throws Exception {
        Object n=node(3L); Object marker=entry(19L,new Object()); set(marker,"resize",true); set(n,"next",marker);
        assertThrows(IllegalArgumentException.class,this::read); set(n,"next",null);
        Object[] a=buckets(); int slot=PaperLongRegistryPlan.bucket(3L,a.length);
        a[(slot+1)&(a.length-1)]=n; assertThrows(IllegalArgumentException.class,this::read); a[(slot+1)&(a.length-1)]=null;
        PaperLongRegistryPlan small=new PaperLongRegistryPlan(map,8,1);
        assertThrows(IllegalArgumentException.class,() -> small.read(map,3L,expected,resource));
        Object[] invalid=(Object[])Array.newInstance(entryType,3); set(map,"table",invalid);
        assertThrows(IllegalArgumentException.class,this::read);
    }
    @Test void randomSignedKeysAgreeWithPinnedLookupAcrossResizes() throws Exception {
        Random random=new Random(314159L);
        List<Long> keys=new ArrayList<>(); List<Object> values=new ArrayList<>();
        for (int i=0;i<1000;i++) {
            long key=random.nextLong(); Object value=new Object(); keys.add(key); values.add(value); put(key,value);
        }
        PaperLongRegistryPlan large=new PaperLongRegistryPlan(map,4096,2048);
        for (int i=0;i<keys.size();i++) {
            assertSame(values.get(i),type.getMethod("get",long.class).invoke(map,keys.get(i)));
            assertNotNull(large.read(map,keys.get(i),values.get(i),resource));
        }
    }
    @Test void corruptionInUnselectedBucketAndInitiallyUnboundInflightWriterDenyAcquisition() throws Exception {
        long other=0;
        while (PaperLongRegistryPlan.bucket(other,buckets().length)==PaperLongRegistryPlan.bucket(3L,buckets().length)) other++;
        put(other,new Object()); Object corrupt=node(other); set(corrupt,"next",corrupt);
        assertThrows(IllegalArgumentException.class,this::read); set(corrupt,"next",null);
        CustodyLedger ledger=new CustodyLedger(() -> true,8); WriteBoundary b=new WriteBoundary(ledger,64);
        try (Write ignored=b.before(buckets(),null,"unbound writer paused before native store")) {
            assertThrows(IllegalStateException.class,() -> bind(ledger,b)); assertEquals(0,b.boundObjects());
        }
        Lease lease=bind(ledger,b); assertTrue(ledger.validate(ledger.receipt(lease)));
    }
    @Test void entryBudgetAndUnobservedDefiningLoaderCannotBorrowInputProvenance() throws Exception {
        put(7L,new Object()); PaperLongRegistryPlan small=new PaperLongRegistryPlan(map,1024,1);
        assertThrows(IllegalArgumentException.class,() -> small.read(map,3L,expected,resource));
        try (Loader other=new Loader(path)) {
            other.record=false; Object unseen=Class.forName(NAME,true,other).getConstructor().newInstance();
            assertThrows(IllegalArgumentException.class,() -> new PaperLongRegistryPlan(unseen,64,64));
        }
    }
}
