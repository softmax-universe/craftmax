package com.softmax.craftmax.custody;

import java.io.InputStream;
import java.lang.reflect.Field;
import java.util.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;

/** Pinned-byte layout tests ONLY, not native Holder admission or grants. */
class PaperSoundEventPlanTest {
    static final CustodyLedger.Resource A=new CustodyLedger.Resource("sound","a"), B=new CustodyLedger.Resource("sound","b");
    PaperSoundEventPlan plan;
    Object sound, location, priorHooks, writer;
    Class<?> writerType;
    CustodyLedger ledger;
    WriteBoundary boundary;
    public static class Writer {
        public void equal(Field field,Object owner) throws Exception { field.set(owner,field.get(owner)); }
    }
    @BeforeAll static void inputs() throws Exception { PaperItemGraphTest.inputs(); }
    @AfterAll static void close() throws Exception { PaperItemGraphTest.close(); }
    static Field field(Class<?> type,String name) throws Exception {
        Field f=type.getDeclaredField(name); f.setAccessible(true); return f;
    }
    @BeforeEach void setup() throws Exception {
        location=PaperItemGraphTest.node("resources.ResourceLocation");
        PaperItemGraphTest.set(location,"namespace",new String("minecraft".toCharArray()));
        PaperItemGraphTest.set(location,"path",new String("block.stone.break".toCharArray()));
        sound=PaperItemGraphTest.node("sounds.SoundEvent");
        PaperItemGraphTest.set(sound,"location",location);
        PaperItemGraphTest.set(sound,"fixedRange",Optional.empty());
        plan=new PaperSoundEventPlan(PaperItemGraphTest.loader,4,8192);
        priorHooks=field(BoundaryHooks.class,"boundary").get(null);
        field(BoundaryHooks.class,"boundary").set(null,null);
        ledger=new CustodyLedger(()->true,32); boundary=new WriteBoundary(ledger,2048); BoundaryHooks.install(boundary);
        byte[] raw;
        try(InputStream in=Writer.class.getResourceAsStream("/"+Writer.class.getName().replace('.','/')+".class")) { raw=in.readAllBytes(); }
        byte[] transformed=new StoreTransformer().transform(raw);
        writerType=new ClassLoader(getClass().getClassLoader()) { Class<?> define(){return defineClass(null,transformed,0,transformed.length);} }.define();
        writer=writerType.getConstructor().newInstance();
    }
    @AfterEach void restore() throws Exception { field(BoundaryHooks.class,"boundary").set(null,priorHooks); }
    void equal(Object owner,String name) throws Exception {
        writerType.getMethod("equal",Field.class,Object.class).invoke(writer,field(owner.getClass(),name),owner);
    }
    @Test void emptyAndPresentRangeKeepAllOriginalInterpretationAndConsumers() throws Exception {
        for(Optional<?> range:List.of(Optional.empty(),Optional.of(0.0f),Optional.of(16.0f))) {
            PaperItemGraphTest.set(sound,"fixedRange",range);
            var projection=plan.read(List.of(sound,sound),Set.of(A,B));
            List<Object> required=new ArrayList<>(List.of(sound,range,location));
            range.ifPresent(required::add);
            for(String name:List.of("namespace","path")) {
                Object text=PaperItemGraphTest.get(location,name); required.add(text); required.add(field(String.class,"value").get(text));
            }
            for(Object root:required) assertTrue(projection.fixedStorage().stream().anyMatch(s->s.root()==root));
            assertTrue(projection.fixedStorage().stream().allMatch(s->s.resources().equals(Set.of(A,B))));
            assertFalse(projection.edges().isEmpty());
            assertTrue(projection.edges().stream().allMatch(e->e.resources().equals(Set.of(A,B))));
            assertTrue(projection.storage().isEmpty());
        }
    }
    @Test void malformedRangesLocationsAndBoundsRefuse() throws Exception {
        for(Object range:Arrays.asList(null,Optional.of(-1.0f),Optional.of(Float.NaN),Optional.of(Float.POSITIVE_INFINITY),Optional.of(Float.NEGATIVE_INFINITY),Optional.of(1.0d),new Object())) {
            PaperItemGraphTest.set(sound,"fixedRange",range instanceof Optional<?> || range==null?range:Optional.of(range));
            assertThrows(IllegalArgumentException.class,()->plan.read(List.of(sound),Set.of(A)));
        }
        PaperItemGraphTest.set(sound,"fixedRange",Optional.empty());
        PaperItemGraphTest.set(sound,"location",null);
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(sound),Set.of(A)));
        PaperItemGraphTest.set(sound,"location",location);
        assertThrows(IllegalArgumentException.class,()->plan.read(Collections.nCopies(5,sound),Set.of(A)));
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(sound),Set.of()));
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(),Set.of(A)));
        assertThrows(IllegalArgumentException.class,()->plan.read(Arrays.asList((Object)null),Set.of(A)));
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(new Object()),Set.of(A)));
        assertThrows(IllegalArgumentException.class,()->new PaperSoundEventPlan(PaperItemGraphTest.loader,0,8192));
        assertThrows(IllegalArgumentException.class,()->new PaperSoundEventPlan(PaperItemGraphTest.loader,4,1).read(List.of(sound),Set.of(A)));
    }
    @Test void transformedEqualWritesIncludingHelperAttemptsInvalidateBothConsumers() throws Exception {
        Optional<Float> range=Optional.of(12.0f); PaperItemGraphTest.set(sound,"fixedRange",range);
        for(String coordinate:List.of("location","fixedRange","optional","float","path","string")) for(boolean helper:List.of(false,true)) {
            var a=boundary.bindAndAcquire("a",()->plan.read(List.of(sound),Set.of(A)));
            var b=boundary.bindAndAcquire("b",()->plan.read(List.of(sound),Set.of(B)));
            var oldA=ledger.receipt(a); var oldB=ledger.receipt(b);
            CustodyLedger.Mutation attempt=()-> {
                switch(coordinate) {
                    case "optional" -> equal(range,"value");
                    case "float" -> equal(range.orElseThrow(),"value");
                    case "path" -> equal(location,"path");
                    case "string" -> equal(PaperItemGraphTest.get(location,"path"),"value");
                    default -> equal(sound,coordinate);
                }
            };
            if(helper) ledger.helperWrite(a,oldA,Set.of(A),()->true,attempt); else attempt.run();
            assertEquals(CustodyLedger.State.LOST,ledger.receipt(a).state());
            assertEquals(CustodyLedger.State.LOST,ledger.receipt(b).state());
            assertFalse(ledger.validate(oldA)); assertFalse(ledger.validate(oldB));
            assertThrows(IllegalStateException.class,()->ledger.helperWrite(a,oldA,Set.of(A),()->true,()->fail("stale write")));
            ledger.release(a); ledger.release(b);
        }
    }
}
