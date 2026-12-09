package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.*;
import java.util.*;
import it.unimi.dsi.fastutil.objects.Reference2ObjectMap;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;

/** Pinned layout plus actual transformed writer controls; not native admission. */
class PaperResourceLocationPlanTest {
    static final CustodyLedger.Resource A=new CustodyLedger.Resource("item","model-a"), B=new CustodyLedger.Resource("item","model-b");
    PaperResourceLocationPlan plan;
    Object model, hooks, writer;
    String namespace, path;
    Class<?> writerType;
    CustodyLedger ledger;
    WriteBoundary boundary;
    public static class Writer {
        public void field(Field field,Object owner,Object value) throws Exception { field.set(owner,value); }
        public void bytes(byte[] value) { value[0]=value[0]; }
    }
    @BeforeAll static void inputs() throws Exception { PaperItemGraphTest.inputs(); }
    @AfterAll static void close() throws Exception { PaperItemGraphTest.close(); }
    static Field field(Class<?> owner,String name) throws Exception { Field f=owner.getDeclaredField(name); f.setAccessible(true); return f; }
    static String fresh(String text) { return new String(text.toCharArray()); }
    Object location(String ns,String value) throws Exception {
        Object root=PaperItemGraphTest.node("resources.ResourceLocation");
        PaperItemGraphTest.set(root,"namespace",ns); PaperItemGraphTest.set(root,"path",value); return root;
    }
    @BeforeEach void setup() throws Exception {
        namespace=fresh("minecraft"); path=fresh("stone"); model=location(namespace,path);
        plan=new PaperResourceLocationPlan(PaperItemGraphTest.loader,16,1024);
        Field f=field(BoundaryHooks.class,"boundary"); hooks=f.get(null); f.set(null,null);
        ledger=new CustodyLedger(()->true,32); boundary=new WriteBoundary(ledger,2048); BoundaryHooks.install(boundary);
        byte[] raw;
        try(InputStream in=Writer.class.getResourceAsStream("/"+Writer.class.getName().replace('.','/')+".class")) { raw=in.readAllBytes(); }
        byte[] transformed=new StoreTransformer().transform(raw);
        writerType=new ClassLoader(getClass().getClassLoader()) { Class<?> define(){return defineClass(null,transformed,0,transformed.length);} }.define();
        writer=writerType.getConstructor().newInstance();
    }
    @AfterEach void restore() throws Exception { field(BoundaryHooks.class,"boundary").set(null,hooks); }
    void equalField(Object owner,String name) throws Exception {
        Field f=field(owner.getClass(),name); writerType.getMethod("field",Field.class,Object.class,Object.class).invoke(writer,f,owner,f.get(owner));
    }
    void equalBytes(String value) throws Exception {
        writerType.getMethod("bytes",byte[].class).invoke(writer,field(String.class,"value").get(value));
    }
    CustodyLedger.Lease acquire(CustodyLedger.Resource resource) { return boundary.bindAndAcquire("model",()->plan.read(List.of(model),Set.of(resource))); }
    void held(CustodyLedger.Lease lease) { assertTrue(ledger.validate(ledger.receipt(lease))); }
    @Test void canonicalOriginalReferencesAndFullStringStorageAreFixed() throws Exception {
        for(String name:List.of("stone","dirt","cobblestone","oak_planks","block/stone_1")) {
            Object root=location(namespace,fresh(name));
            BindingPlan p=plan.read(List.of(root,root),Set.of(A,B));
            assertEquals(5,p.fixedStorage().size()); assertEquals(3,p.edges().size()); assertTrue(p.storage().isEmpty());
            for(Object expected:List.of(root,namespace,PaperItemGraphTest.get(root,"path"),field(String.class,"value").get(namespace)))
                assertTrue(p.fixedStorage().stream().anyMatch(s->s.root()==expected && s.resources().equals(Set.of(A,B))));
        }
        var lease=acquire(A); var old=ledger.receipt(lease);
        namespace.hashCode(); path.hashCode(); assertEquals("stone",path); equalBytes(fresh("unrelated"));
        held(lease); assertTrue(ledger.validate(old));
    }
    @Test void transformedIdenticalFieldsBytesAndHelperAttemptsLoseBothIndependentConsumers() throws Exception {
        for(String coordinate:List.of("namespace","path","namespace-bytes","path-bytes","hash","coder")) for(boolean helper:List.of(false,true)) {
            var a=acquire(A); var b=acquire(B); var oldA=ledger.receipt(a); var oldB=ledger.receipt(b);
            CustodyLedger.Mutation attempt=()-> {
                if(coordinate.equals("namespace-bytes")) equalBytes(namespace);
                else if(coordinate.equals("path-bytes")) equalBytes(path);
                else if(coordinate.equals("hash") || coordinate.equals("coder")) equalField(path,coordinate);
                else equalField(model,coordinate);
            };
            if(helper) ledger.helperWrite(a,oldA,Set.of(A),()->true,attempt); else attempt.run();
            assertEquals(CustodyLedger.State.LOST,ledger.receipt(a).state()); assertEquals(CustodyLedger.State.LOST,ledger.receipt(b).state());
            assertFalse(ledger.validate(oldA)); assertFalse(ledger.validate(oldB)); ledger.release(a); ledger.release(b);
        }
    }
    @Test void malformedUnknownAndBoundedOutPlansPublishNothingOrConsumeNoGeneration() throws Exception {
        for(String bad:List.of("","UPPER","bad:namespace","a/b","with space","\u4e16")) {
            PaperItemGraphTest.set(model,"namespace",fresh(bad)); refused();
        }
        PaperItemGraphTest.set(model,"namespace",namespace);
        for(String bad:List.of("","UPPER","a:b","bad space","\u4e16")) { PaperItemGraphTest.set(model,"path",fresh(bad)); refused(); }
        PaperItemGraphTest.set(model,"path",path);
        PaperItemGraphTest.set(model,"namespace",null); refused(); PaperItemGraphTest.set(model,"namespace",namespace);
        plan=new PaperResourceLocationPlan(PaperItemGraphTest.loader,16,1); refused();
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(new Object()),Set.of(A)));
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(model),Set.of()));
        assertThrows(IllegalArgumentException.class,()->new PaperResourceLocationPlan(PaperItemGraphTest.loader,0,1));
        assertThrows(IllegalArgumentException.class,()->new PaperResourceLocationPlan(PaperItemGraphTest.loader,Integer.MAX_VALUE,1));
    }
    int grants;
    void refused() throws Exception {
        assertThrows(IllegalArgumentException.class,()->acquire(A));
        var bare=ledger.acquire("bare",Set.of(A)); assertEquals(++grants,ledger.receipt(bare).leaseGeneration());
        equalField(model,"namespace"); equalField(model,"path"); equalBytes(namespace); equalBytes(path); held(bare); ledger.release(bare);
    }
    @Test void inputCountAndMalformedStringCacheRefuseAtomically() throws Exception {
        assertThrows(IllegalArgumentException.class,()->boundary.bindAndAcquire("bad",()->plan.read(Collections.nCopies(17,model),Set.of(A))));
        field(String.class,"hash").setInt(path,123); refused(); field(String.class,"hash").setInt(path,0);
        var lease=acquire(A); held(lease);
    }
    @Test void loaderShadowWithInheritedResourcesIsNotPinned() throws Exception {
        try(var shadow=new PaperItemGraphTest.FixtureLoader(java.nio.file.Path.of(System.getProperty("custody.paperJar",System.getenv("CUSTODY_PAPER_JAR"))))) {
            shadow.record=false;
            assertThrows(IllegalArgumentException.class,()->new PaperResourceLocationPlan(shadow,16,1024));
        }
    }
    @Test void itemModelPublicationConsumesOriginalReceiptAndKeepsRemovedAliases() throws Exception {
        var item=new PaperItemGraphTest(); item.setup();
        @SuppressWarnings("unchecked") var patch=(Reference2ObjectMap<Object,Object>)item.patch;
        Object key=PaperItemGraphTest.constant("core.component.DataComponents","ITEM_MODEL"); patch.put(key,Optional.of(model));
        var lease=boundary.bindAndAcquire("item",()->new BindingPlan(List.of(new BindingPlan.Storage(item.stack,Set.of(A),item.graph)),List.of()));
        var original=ledger.receipt(lease); Object next=location(fresh("minecraft"),fresh("dirt"));
        ledger.helperWrite(lease,original,Set.of(A),()->true,()->{
            try(var ignored=boundary.before(patch,next,"helper model publication")) { patch.put(key,Optional.of(next)); }
        });
        var current=ledger.receipt(lease); assertTrue(ledger.validate(current)); assertFalse(ledger.validate(original));
        assertThrows(IllegalStateException.class,()->ledger.helperWrite(lease,original,Set.of(A),()->true,()->fail("stale model mutation")));
        equalField(next,"path"); assertEquals(CustodyLedger.State.LOST,ledger.receipt(lease).state()); ledger.release(lease);
        var fresh=boundary.bindAndAcquire("next",()->new BindingPlan(List.of(new BindingPlan.Storage(item.stack,Set.of(A),item.graph)),List.of()));
        assertTrue(ledger.receipt(fresh).leaseGeneration()>original.leaseGeneration());
        equalBytes(path); assertEquals(CustodyLedger.State.LOST,ledger.receipt(fresh).state());
    }
    @Test void invalidNewModelPublicationLosesWithoutPublishingMetadata() throws Exception {
        var item=new PaperItemGraphTest(); item.setup();
        @SuppressWarnings("unchecked") var patch=(Reference2ObjectMap<Object,Object>)item.patch;
        Object key=PaperItemGraphTest.constant("core.component.DataComponents","ITEM_MODEL"); patch.put(key,Optional.of(model));
        var lease=boundary.bindAndAcquire("item",()->new BindingPlan(List.of(new BindingPlan.Storage(item.stack,Set.of(A),item.graph)),List.of()));
        Object invalid=location(fresh("minecraft"),fresh("INVALID"));
        assertThrows(IllegalArgumentException.class,()->ledger.helperWrite(lease,ledger.receipt(lease),Set.of(A),()->true,()->{
            try(var ignored=boundary.before(patch,invalid,"invalid publication")) { fail("must refuse before native publication"); }
        }));
        assertEquals(CustodyLedger.State.LOST,ledger.receipt(lease).state());
        assertSame(model,((Optional<?>)patch.get(key)).orElseThrow());
        // Unclassifiable publication is an epoch-level enforcement failure, not
        // merely a lost item lease. No new grant may certify the failed epoch.
        ledger.release(lease);
        assertThrows(IllegalStateException.class,()->ledger.acquire("bare",Set.of(A)));
    }
}
