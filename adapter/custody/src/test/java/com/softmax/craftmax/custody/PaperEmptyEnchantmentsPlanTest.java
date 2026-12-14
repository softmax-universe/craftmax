package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import java.util.function.Function;
import it.unimi.dsi.fastutil.objects.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;

/** Pinned-byte layout tests; real Paper execution is the separate native probe. */
class PaperEmptyEnchantmentsPlanTest {
    PaperEmptyEnchantmentsPlan plan;
    Object component;
    Object2IntAVLTreeMap<Object> map;
    final Set<CustodyLedger.Resource> resources=Set.of(new CustodyLedger.Resource("item","enchantments"));
    @BeforeAll static void inputs() throws Exception { PaperItemGraphTest.inputs(); }
    @AfterAll static void close() throws Exception { PaperItemGraphTest.close(); }
    @BeforeEach @SuppressWarnings("unchecked") void setup() throws Exception {
        Class<?> type=PaperItemGraphTest.type("world.item.enchantment.ItemEnchantments");
        Function<Object,String> fn=(Function<Object,String>)type.getMethod("extractor").invoke(null);
        map=new Object2IntAVLTreeMap<>(Comparator.comparing(fn)); map.object2IntEntrySet();
        component=type.getConstructor().newInstance(); PaperItemGraphTest.set(component,"enchantments",map);
        plan=new PaperEmptyEnchantmentsPlan(PaperItemGraphTest.loader,32);
    }
    static Field field(Class<?> type,String name) throws Exception {
        Field f=type.getDeclaredField(name); f.setAccessible(true); return f;
    }
    @Test void originalStorageAndCachedCycleFixedForEveryConsumer() throws Exception {
        var second=new CustodyLedger.Resource("other","enchantments");
        var fixed=plan.read(List.of(component),Set.of(resources.iterator().next(),second)).fixedStorage();
        assertEquals(7,fixed.size());
        for(Object node:plan.nodes(component)) assertTrue(fixed.stream().anyMatch(s->s.root()==node && s.resources().contains(second)));
        for(Object node:plan.nodes(component)) {
            var ledger=new CustodyLedger(()->true,8); var boundary=new WriteBoundary(ledger,128);
            var lease=boundary.bindAndAcquire("helper",()->plan.read(List.of(component),resources));
            var old=ledger.receipt(lease);
            try(var ignored=boundary.before(node,null,"identical retained alias")) { assertFalse(ledger.validate(old)); }
        }
    }
    @Test void zeroViewsAllowedButMaterializedUnknownViewsRefuse() throws Exception {
        field(map.getClass(),"entries").set(map,null); assertEquals(5,plan.nodes(component).size());
        map.keySet(); assertThrows(IllegalArgumentException.class,()->plan.read(List.of(component),resources));
    }
    @Test void everyMalformedEmptyLayoutRefuses() throws Exception {
        for(String name:List.of("count","dirPath","storedComparator","actualComparator","entries")) {
            Field f=field(map.getClass(),name); Object old=f.get(map);
            Object bad=switch(name) { case "count"->1; case "dirPath"->new boolean[47]; default->null; };
            if(name.equals("entries")) {
                Object foreign=new Object2IntAVLTreeMap<>().object2IntEntrySet(); f.set(map,foreign);
            } else f.set(map,bad);
            try { assertThrows(IllegalArgumentException.class,()->plan.read(List.of(component),resources),name); }
            finally { f.set(map,old); }
        }
        map.defaultReturnValue(1); assertThrows(IllegalArgumentException.class,()->plan.read(List.of(component),resources));
        map.defaultReturnValue(0); map.put(new Object(),1);
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(component),resources));
    }
    @Test void boundsUnknownAndConsumersFailClosed() throws Exception {
        assertThrows(IllegalArgumentException.class,()->new PaperEmptyEnchantmentsPlan(PaperItemGraphTest.loader,0));
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(component),Set.of()));
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(new Object()),resources));
        assertThrows(IllegalArgumentException.class,()->plan.read(List.of(),resources));
        var small=new PaperEmptyEnchantmentsPlan(PaperItemGraphTest.loader,6);
        assertThrows(IllegalArgumentException.class,()->small.read(List.of(component),resources));
    }
    @Test @SuppressWarnings("unchecked") void itemPrototypeAndPatchComposeWithoutReplacement() throws Exception {
        var item=new PaperItemGraphTest(); item.setup();
        var prototype=(Reference2ObjectMap<Object,Object>)PaperItemGraphTest.get(item.prototype,"map");
        Object key=PaperItemGraphTest.constant("core.component.DataComponents","ENCHANTMENTS");
        prototype.put(key,component);
        var projection=item.graph.project(item.stack,resources);
        assertTrue(projection.dependencies().storage().stream().anyMatch(s->s.root()==map));
        assertSame(component,prototype.get(key));
        ((Reference2ObjectMap<Object,Object>)item.patch).put(key,Optional.of(component));
        assertDoesNotThrow(()->item.graph.project(item.stack,resources));
        map.defaultReturnValue(9);
        assertThrows(IllegalArgumentException.class,()->item.graph.project(item.stack,resources));
    }
}
