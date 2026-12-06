package com.softmax.craftmax.adapter.core;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

class MeshRegistryTest {
    @TempDir Path dir;
    @Test void custodyAndInventorySurviveFourCrossings() throws Exception {
        Path path = dir.resolve("registry.json");
        var a = new MeshRegistry(path); var b = new MeshRegistry(path);
        assertTrue(a.register("h_one", "a")); assertFalse(b.register("h_one", "b"));
        String source="a", target="b";
        for (int i=1;i<=4;i++) {
            var inventory=java.util.stream.IntStream.range(0,9).mapToObj(slot->"exact-component-bytes-"+slot).toList();
            var snapshot=Map.<String,Object>of("hand","exact-item-bytes","owner","uuid","name","Pip","kind","golem","inventory",inventory);
            a.transfer("h_one",source,target,snapshot);
            assertTrue(b.pending(target).isEmpty(), "peer cannot arrive before old cancellation/departure");
            a.release("h_one",source);
            var row=b.pending(target).get("h_one");
            assertEquals("exact-item-bytes",row.path("hand").asText());
            assertEquals("golem",row.path("kind").asText());
            assertEquals(9,row.path("inventory").size());
            for(int slot=0;slot<9;slot++) assertEquals(inventory.get(slot),row.path("inventory").get(slot).asText());
            assertEquals(i,row.path("generation").asInt());
            String old=source, next=target;
            assertThrows(IllegalStateException.class,()->b.transfer("h_one",old,next,snapshot));
            b.arrived("h_one",target,i);
            assertTrue(a.pending(target).isEmpty());
            assertThrows(IllegalStateException.class,()->a.arrived("h_one",old,0));
            a.remove("h_one",source); assertNotNull(b.get("h_one"));
            source=target;target=old;
        }
        b.remove("h_one",source);assertNull(a.get("h_one"));
    }
    @Test void corruptCustodyFailsClosedAndIsNotRecreated() throws Exception {
        Path path=dir.resolve("registry.json");Files.writeString(path,"not json");
        var registry=new MeshRegistry(path);
        assertThrows(IllegalStateException.class,()->registry.register("h_one","a"));
        assertEquals("not json",Files.readString(path));
    }
    @Test void residentRecordIsNotARespawnOrReplayInstruction() throws Exception {
        var registry=new MeshRegistry(dir.resolve("registry.json"));
        registry.register("h_one","a");assertTrue(registry.pending("a").isEmpty());
        registry.transfer("h_one","a","b",Map.of("hand","serialized"));
        registry.release("h_one","a");
        registry.arrived("h_one","b",1);
        assertTrue(new MeshRegistry(dir.resolve("registry.json")).pending("b").isEmpty());
    }
}
