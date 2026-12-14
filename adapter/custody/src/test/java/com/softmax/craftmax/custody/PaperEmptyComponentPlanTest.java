package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import it.unimi.dsi.fastutil.objects.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;

/** Pinned input-layout controls, not native execution or production admission. */
class PaperEmptyComponentPlanTest {
    PaperEmptyComponentPlan plan;
    Object attributes, tooltip, list, hidden;
    static final CustodyLedger.Resource A=new CustodyLedger.Resource("item","a"), B=new CustodyLedger.Resource("item","b");
    @BeforeAll static void inputs() throws Exception { PaperItemGraphTest.inputs(); }
    @AfterAll static void close() throws Exception { PaperItemGraphTest.close(); }
    @BeforeEach void setup() throws Exception {
        for(String name:List.of("ReferenceSortedSets$EmptySet","ReferenceSets$EmptySet","ReferenceCollections$EmptyCollection","AbstractReferenceCollection")) {
            Class<?> type=Class.forName("it.unimi.dsi.fastutil.objects."+name);
            try(var in=type.getResourceAsStream("/"+type.getName().replace('.','/')+".class")) {
                NativeInputs.record(type.getClassLoader(),type.getName().replace('.','/'),in.readAllBytes());
            }
        }
        attributes=PaperItemGraphTest.node("world.item.component.ItemAttributeModifiers");
        tooltip=PaperItemGraphTest.node("world.item.component.TooltipDisplay");
        Constructor<?> ctor=Class.forName("java.util.ImmutableCollections$ListN").getDeclaredConstructor(Object[].class,boolean.class);
        ctor.setAccessible(true); list=ctor.newInstance(new Object[0],false);
        ctor=ReferenceSortedSets.EmptySet.class.getDeclaredConstructor(); ctor.setAccessible(true); hidden=ctor.newInstance();
        PaperItemGraphTest.set(attributes,"modifiers",list); PaperItemGraphTest.set(tooltip,"hiddenComponents",hidden);
        plan=new PaperEmptyComponentPlan(PaperItemGraphTest.loader,16);
    }
    @Test void originalEmptyStorageIsComposedWithoutCallbacksOrReplacingDefaults() throws Exception {
        BindingPlan p=plan.read(List.of(attributes,tooltip),Set.of(A,B));
        Field f=list.getClass().getDeclaredField("elements"); f.setAccessible(true);
        for(Object root:List.of(attributes,tooltip,list,hidden,f.get(list)))
            assertTrue(p.fixedStorage().stream().anyMatch(s->s.root()==root && s.resources().equals(Set.of(A,B))));
        assertTrue(p.storage().isEmpty()); assertTrue(p.edges().isEmpty());
        assertSame(list,PaperItemGraphTest.get(attributes,"modifiers"));
        assertSame(hidden,PaperItemGraphTest.get(tooltip,"hiddenComponents"));
        assertEquals(5,p.fixedStorage().size());
    }
    @Test void everyFixedAliasLosesBothIndependentConsumersEvenWithHelperAuthority() throws Exception {
        BindingPlan p=plan.read(List.of(attributes,tooltip),Set.of(A,B));
        for(var root:p.fixedStorage()) for(boolean helper:List.of(false,true)) {
            var ledger=new CustodyLedger(()->true,16); var boundary=new WriteBoundary(ledger,32);
            var leaseA=boundary.bindAndAcquire("a",()->plan.read(List.of(attributes,tooltip),Set.of(A)));
            var leaseB=boundary.bindAndAcquire("b",()->plan.read(List.of(attributes,tooltip),Set.of(B)));
            var oldA=ledger.receipt(leaseA); var oldB=ledger.receipt(leaseB);
            Runnable attempt=()-> { try(var ignored=boundary.before(root.root(),null,"equal fixed empty-default attempt")) {} };
            if(helper) ledger.helperWrite(leaseA,oldA,Set.of(A),()->true,attempt::run); else attempt.run();
            assertEquals(CustodyLedger.State.LOST,ledger.receipt(leaseA).state());
            assertEquals(CustodyLedger.State.LOST,ledger.receipt(leaseB).state());
            assertFalse(ledger.validate(oldA)); assertFalse(ledger.validate(oldB));
        }
    }
    @Test void noRootsPublishedForNonemptyUnknownNullOrBoundedOutDefaults() throws Exception {
        for(Object bad:List.of(new ArrayList<>(),List.of("not empty"),new AbstractList<>() {
            @Override public int size(){throw new AssertionError("callback");}
            @Override public Object get(int i){throw new AssertionError("callback");}
        })) {
            PaperItemGraphTest.set(attributes,"modifiers",bad);
            assertThrows(IllegalArgumentException.class,()->plan.read(List.of(attributes,tooltip),Set.of(A)));
        }
        PaperItemGraphTest.set(attributes,"modifiers",null);
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(attributes),Set.of(A)));
        PaperItemGraphTest.set(attributes,"modifiers",list);
        PaperItemGraphTest.set(tooltip,"hiddenComponents",new ReferenceLinkedOpenHashSet<>());
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(attributes,tooltip),Set.of(A)));
        PaperItemGraphTest.set(tooltip,"hiddenComponents",hidden);
        assertThrows(IllegalArgumentException.class,()->new PaperEmptyComponentPlan(PaperItemGraphTest.loader,4).read(List.of(attributes,tooltip),Set.of(A)));
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(new Object()),Set.of(A)));
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(attributes),Set.of()));
        assertThrows(IllegalArgumentException.class,()->new PaperEmptyComponentPlan(PaperItemGraphTest.loader,0));
    }
    @Test void malformedListNAndNullableModeRefuseEvenWhenLogicalSizeIsZero() throws Exception {
        Field f=list.getClass().getDeclaredField("allowNulls"); f.setAccessible(true); f.setBoolean(list,true);
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(attributes),Set.of(A)));
        f.setBoolean(list,false); f=list.getClass().getDeclaredField("elements"); f.setAccessible(true);
        f.set(list,new Object[]{new Object()});
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(attributes),Set.of(A)));
        f.set(list,null); assertThrows(IllegalArgumentException.class,()->plan.read(List.of(attributes),Set.of(A)));
    }
    @SuppressWarnings("unchecked")
    @Test void itemGraphAdmissionAndHelperPublicationComposeFixedDefaults() throws Exception {
        var item=new PaperItemGraphTest(); item.setup();
        var key=PaperItemGraphTest.constant("core.component.DataComponents","ATTRIBUTE_MODIFIERS");
        var tooltipKey=PaperItemGraphTest.constant("core.component.DataComponents","TOOLTIP_DISPLAY");
        var patch=(Reference2ObjectMap<Object,Object>)item.patch;
        patch.put(key,Optional.of(attributes));
        patch.put(tooltipKey,Optional.of(tooltip));
        var projection=item.graph.project(item.stack,Set.of(A));
        assertEquals(5,projection.dependencies().storage().size());
        var ledger=new CustodyLedger(()->true,16); var boundary=new WriteBoundary(ledger,1024);
        var lease=boundary.bindAndAcquire("item",()->new BindingPlan(List.of(new BindingPlan.Storage(item.stack,Set.of(A),item.graph)),List.of()));
        var original=ledger.receipt(lease);
        Object replacement=PaperItemGraphTest.node("world.item.component.ItemAttributeModifiers");
        // A distinct immutable list/array, not an alias of the old root.
        Constructor<?> ctor=list.getClass().getDeclaredConstructor(Object[].class,boolean.class); ctor.setAccessible(true);
        Object nextList=ctor.newInstance(new Object[0],false); PaperItemGraphTest.set(replacement,"modifiers",nextList);
        ledger.helperWrite(lease,original,Set.of(A),()->true,()->{
            try(var ignored=boundary.before(patch,replacement,"helper component publication")) { patch.put(key,Optional.of(replacement)); }
        });
        var current=ledger.receipt(lease); assertTrue(ledger.validate(current)); assertFalse(ledger.validate(original));
        assertThrows(IllegalStateException.class,()->ledger.helperWrite(lease,original,Set.of(A),()->true,()->fail("stale mutation")));
        try(var ignored=boundary.before(nextList,null,"newly published list equal field attempt")) {}
        assertEquals(CustodyLedger.State.LOST,ledger.receipt(lease).state());
        var fresh=ledger.acquire("fresh",Set.of(A)); var before=ledger.receipt(fresh);
        try(var ignored=boundary.before(list,null,"removed original list alias")) {}
        assertFalse(ledger.validate(before));
    }
    @Test void mixedCustomDataStringAndEmptyDefaultsComposeInOneProjection() throws Exception {
        var item=new PaperItemGraphTest(); item.setup();
        @SuppressWarnings("unchecked") var patch=(Reference2ObjectMap<Object,Object>)item.patch;
        patch.put(PaperItemGraphTest.constant("core.component.DataComponents","ATTRIBUTE_MODIFIERS"),Optional.of(attributes));
        patch.put(PaperItemGraphTest.constant("core.component.DataComponents","TOOLTIP_DISPLAY"),Optional.of(tooltip));
        String key=new String("mixed-key".toCharArray()), text=new String("mixed-value".toCharArray());
        Object tag=PaperItemGraphTest.node("nbt.StringTag"); PaperItemGraphTest.set(tag,"value",text);
        Object compound=PaperItemGraphTest.node("nbt.CompoundTag"); Map<String,Object> tags=new HashMap<>(); tags.put(key,tag); PaperItemGraphTest.set(compound,"tags",tags);
        Object custom=PaperItemGraphTest.node("world.item.component.CustomData"); PaperItemGraphTest.set(custom,"tag",compound);
        patch.put(PaperItemGraphTest.constant("core.component.DataComponents","CUSTOM_DATA"),Optional.of(custom));
        var p=item.graph.project(item.stack,Set.of(A,B));
        assertEquals(3,p.dependencies().edges().size()); assertEquals(9,p.dependencies().storage().size());
        Field bytes=String.class.getDeclaredField("value"); bytes.setAccessible(true);
        for(Object root:List.of(attributes,tooltip,list,hidden,bytes.get(key),bytes.get(text)))
            assertTrue(p.dependencies().storage().stream().anyMatch(s->s.root()==root && s.resources().equals(Set.of(A,B))));
        for(Object target:List.of(bytes.get(text),list,hidden)) {
            var ledger=new CustodyLedger(()->true,16); var boundary=new WriteBoundary(ledger,1024);
            var a=boundary.bindAndAcquire("a",()->new BindingPlan(List.of(new BindingPlan.Storage(item.stack,Set.of(A),item.graph)),List.of()));
            var b=boundary.bindAndAcquire("b",()->new BindingPlan(List.of(new BindingPlan.Storage(item.stack,Set.of(B),item.graph)),List.of()));
            var oldA=ledger.receipt(a); var oldB=ledger.receipt(b);
            try(var ignored=boundary.before(target,null,"mixed interpretation attempt")) {}
            assertFalse(ledger.validate(oldA)); assertFalse(ledger.validate(oldB));
        }
    }
    @Test void itemGraphRefusesIncompleteDefaultAtomically() throws Exception {
        var item=new PaperItemGraphTest(); item.setup();
        @SuppressWarnings("unchecked") var patch=(Reference2ObjectMap<Object,Object>)item.patch;
        patch.put(PaperItemGraphTest.constant("core.component.DataComponents","ATTRIBUTE_MODIFIERS"),Optional.of(attributes));
        patch.put(PaperItemGraphTest.constant("core.component.DataComponents","TOOLTIP_DISPLAY"),Optional.of(tooltip));
        PaperItemGraphTest.set(tooltip,"hiddenComponents",null);
        var ledger=new CustodyLedger(()->true,16); var boundary=new WriteBoundary(ledger,1024);
        assertThrows(IllegalArgumentException.class,()->boundary.bindAndAcquire("bad",()->new BindingPlan(List.of(new BindingPlan.Storage(item.stack,Set.of(A),item.graph)),List.of())));
        var lease=ledger.acquire("unbound",Set.of(A)); var before=ledger.receipt(lease);
        try(var ignored=boundary.before(attributes,null,"refused item root")) {}
        assertTrue(ledger.validate(before));
    }
    @Test void atomicRefusalDoesNotWatchEarlierValidDefaults() throws Exception {
        var ledger=new CustodyLedger(()->true,16); var boundary=new WriteBoundary(ledger,32);
        PaperItemGraphTest.set(tooltip,"hiddenComponents",null);
        assertThrows(IllegalArgumentException.class,()->boundary.bindAndAcquire("bad",()->plan.read(List.of(attributes,tooltip),Set.of(A))));
        // A subsequent unrelated lease must not inherit a partially published attribute root.
        var lease=ledger.acquire("unbound",Set.of(A)); var old=ledger.receipt(lease);
        try(var ignored=boundary.before(attributes,null,"refused plan root")) {}
        assertTrue(ledger.validate(old));
    }
}
