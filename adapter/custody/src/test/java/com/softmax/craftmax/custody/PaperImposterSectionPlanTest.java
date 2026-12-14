package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Raw pinned layouts; native getter/alias execution is a separate gate. */
class PaperImposterSectionPlanTest extends PaperChunkSectionPlanTest {
    Object alternative, ownSection, ownPalette;
    Object[] ownSections;
    Class<?> access;

    @Override @BeforeEach void setup() throws Exception {
        super.setup();
        alternative = node(C+"ImposterProtoChunk"); access = type(C+"ChunkAccess");
        set(alternative,"wrapped",chunk); set(alternative,"allowWrites",false);
        ownSection = node(C+"LevelChunkSection"); ownPalette = node(C+"PalettedContainer");
        Object data = node(C+"PalettedContainer$Data"), local = node(C+"LinearPalette"), bits = node(N+"util.SimpleBitStorage");
        Object registry = get(palette,"registry");
        set(ownPalette,"registry",registry); set(ownPalette,"data",data); set(data,"storage",bits); set(data,"palette",local);
        set(local,"registry",registry); set(local,"values",new Object[]{node(N+"world.level.block.state.BlockState")});
        set(bits,"data",new long[]{0}); set(ownSection,"states",ownPalette);
        ownSections = (Object[])Array.newInstance(type(C+"LevelChunkSection"),2); Arrays.fill(ownSections,ownSection);
        for (String name : List.of("chunkPos","locX","locZ","coordinateKey","minSection","maxSection","levelHeightAccessor"))
            field(access,name).set(alternative,field(access,name).get(chunk));
        field(access,"sections").set(alternative,ownSections);
    }
    BindingPlan alternativePlan() { return reader.readAlternative(alternative,chunk,3,-2,List.of(0),resource); }
    BindingPlan combined() {
        BindingPlan full = read(), own = alternativePlan();
        List<BindingPlan.Edge> edges = new ArrayList<>(full.edges()); edges.addAll(own.edges());
        List<BindingPlan.FixedStorage> fixed = new ArrayList<>(full.fixedStorage()); fixed.addAll(own.fixedStorage());
        return new BindingPlan(full.storage(),edges,fixed);
    }
    @Test void ownSuperclassSectionsAndCanonicalSectionsAreBothAdmitted() throws Exception {
        BindingPlan own = alternativePlan();
        assertTrue(own.fixedStorage().stream().anyMatch(s -> s.root()==ownSections));
        assertTrue(own.edges().stream().anyMatch(e -> e.owner()==ownSection && e.field().getName().equals("states") && e.graph()!=null));
        for (Object target : List.of(ownSections,sections,ownPalette,palette)) {
            CustodyLedger ledger = new CustodyLedger(() -> true,8); WriteBoundary boundary = new WriteBoundary(ledger,1024);
            Lease lease = boundary.bindAndAcquire("helper",this::combined); Receipt original = ledger.receipt(lease);
            try (Write ignored = boundary.before(target,null,"same alternate/canonical storage")) { }
            assertFalse(ledger.validate(original)); assertEquals(State.LOST,ledger.receipt(lease).state());
        }
    }
    @Test void ownFixedEdgesDoNotBorrowNativeHelperPermits() throws Exception {
        for (String name : List.of("sections","chunkPos","minSection","maxSection","levelHeightAccessor")) {
            CustodyLedger ledger = new CustodyLedger(() -> true,8); WriteBoundary boundary = new WriteBoundary(ledger,1024);
            Lease lease = boundary.bindAndAcquire("helper",this::combined); Receipt original = ledger.receipt(lease);
            Field f = field(access,name);
            ledger.helperWrite(lease,original,List.of(resource),() -> true,() -> {
                try (Write ignored = boundary.beforeField(alternative,access,name,f.getType().descriptorString(),
                        f.getType().isPrimitive()?null:f.get(alternative),"same inherited edge")) { }
            });
            assertEquals(State.LOST,ledger.receipt(lease).state(),name);
        }
    }
    @Test void ownTerminalWritesCanAdvanceOnlyTheOriginalReceipt() throws Exception {
        CustodyLedger ledger = new CustodyLedger(() -> true,8); WriteBoundary boundary = new WriteBoundary(ledger,1024);
        Lease lease = boundary.bindAndAcquire("helper",this::combined); Receipt original = ledger.receipt(lease);
        ledger.helperWrite(lease,original,List.of(resource),() -> true,() -> {
            try (Write ignored = boundary.beforeField(ownSection,ownSection.getClass(),"nonEmptyBlockCount","S",null,"own count")) { }
        });
        Receipt current = ledger.receipt(lease); assertTrue(ledger.validate(current)); assertFalse(ledger.validate(original));
        assertThrows(IllegalStateException.class,() -> ledger.helperWrite(lease,original,List.of(resource),() -> true,
            () -> fail("stale alternate-section observation executed")));
    }
    @Test void wrongInheritedCoordinatesDimensionsAndCapacityRefuseWholePlan() throws Exception {
        for (String name : List.of("locX","locZ","minSection","maxSection")) {
            Field f = field(access,name); int prior = f.getInt(alternative); f.setInt(alternative,prior+1);
            try { assertThrows(IllegalArgumentException.class,this::combined,name); } finally { f.setInt(alternative,prior); }
        }
        field(access,"sections").set(alternative,Array.newInstance(ownSection.getClass(),1));
        assertThrows(IllegalArgumentException.class,this::combined); field(access,"sections").set(alternative,ownSections);
        set(alternative,"wrapped",node(C+"LevelChunk")); assertThrows(IllegalArgumentException.class,this::combined);
    }
    @Test void unsupportedOwnPaletteRollsBackCanonicalAndAlternativeAdmission() throws Exception {
        set(ownSection,"states",null);
        CustodyLedger ledger = new CustodyLedger(() -> true,8); WriteBoundary boundary = new WriteBoundary(ledger,1024);
        assertThrows(IllegalArgumentException.class,() -> boundary.bindAndAcquire("helper",this::combined));
        assertEquals(0,boundary.boundObjects());
        Lease control = ledger.acquire("control",List.of(resource)); Receipt original = ledger.receipt(control);
        for (Object target : List.of(sections,ownSections,palette,ownPalette)) {
            try (Write ignored = boundary.before(target,null,"unpublished terminal")) { }
            assertTrue(ledger.validate(original));
        }
        ledger.release(control); set(ownSection,"states",ownPalette);
        assertTrue(ledger.validate(ledger.receipt(boundary.bindAndAcquire("helper",this::combined))));
    }
    @Test void unsupportedDescendantFailsDuringStagingWithoutPublishingEarlierEdges() throws Exception {
        Object data = get(ownPalette,"data"), storage = get(data,"storage");
        set(data,"storage",null);
        // Reading succeeds: the unsupported descendant is inspected only when
        // staging the graph, after the canonical palette edges were staged.
        BindingPlan plan = combined();
        CustodyLedger ledger = new CustodyLedger(() -> true,8); WriteBoundary boundary = new WriteBoundary(ledger,1024);
        assertThrows(IllegalArgumentException.class,() -> boundary.bindAndAcquire("helper",plan));
        assertEquals(0,boundary.boundObjects());
        Lease control = ledger.acquire("control",List.of(resource)); Receipt old = ledger.receipt(control);
        for (Object target : List.of(sections,ownSections,palette,ownPalette)) {
            try (Write ignored = boundary.before(target,null,"unpublished staged terminal")) { }
            assertTrue(ledger.validate(old));
        }
        for (BindingPlan.Edge edge : plan.edges()) {
            Field f = edge.field();
            try (Write ignored = boundary.beforeField(edge.owner(),f.getDeclaringClass(),f.getName(),f.getType().descriptorString(),
                    f.getType().isPrimitive()?null:f.get(edge.owner()),"unpublished staged edge")) { }
            assertTrue(ledger.validate(old),f.toString());
        }
        ledger.release(control); set(data,"storage",storage);
        assertTrue(ledger.validate(ledger.receipt(boundary.bindAndAcquire("helper",this::combined))));
    }
}
