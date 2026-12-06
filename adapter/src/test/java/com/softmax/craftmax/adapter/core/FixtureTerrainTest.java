package com.softmax.craftmax.adapter.core;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class FixtureTerrainTest {
    @TempDir Path dir;
    static final FixtureTerrain.Cell C=new FixtureTerrain.Cell(0,74,0),D=new FixtureTerrain.Cell(-1,74,0);
    final ObjectMapper json=new ObjectMapper();
    Path setup() throws Exception {
        Path f=dir.resolve("terrain.json");
        Files.writeString(f,"""
            {"version":1,"fixture":"fresh-run","servers":["a","b"],"cells":[[0,74,0],[-1,74,0]],
             "poison":false,"started":{"a":false,"b":false},"ack":{"a":0,"b":0},"rows":[]}
            """);return f;
    }
    static class World implements FixtureTerrain.Port {
        Map<FixtureTerrain.Cell,String> blocks=new HashMap<>(Map.of(C,"minecraft:dirt",D,"minecraft:dirt"));
        int shadows,items;boolean deny;
        public String block(FixtureTerrain.Cell c){return blocks.get(c);}
        public void clear(FixtureTerrain.Cell c){shadows++;if(!deny)blocks.put(c,"minecraft:air");}
        Result dig(FixtureTerrain.Cell c){blocks.put(c,"minecraft:air");items++;return new Result("done","broken","",Map.of());}
    }
    Action action(String id,FixtureTerrain.Cell c){return new Action(id,"mc.dig","h_fixture",30,Map.of("x",c.x(),"y",c.y(),"z",c.z(),"expectedBlock","minecraft:dirt"));}
    @Test void realCommitsAndShadowsAreDistinctAndExactlyOnce() throws Exception {
        Path f=setup();var a=new FixtureTerrain(f,"a","b");var b=new FixtureTerrain(f,"b","a");var wa=new World();var wb=new World();
        assertEquals("broken",a.commit(action("one",C),wa,()->wa.dig(C)).code());
        assertEquals(1,wa.items);assertEquals(0,wb.items);assertEquals("minecraft:dirt",wb.block(C));
        b.requirePrefix("fresh-run",1,wb);b.synchronize(wb);
        assertEquals(1,wb.shadows);assertEquals(0,wa.shadows);
        b.commit(action("two",D),wb,()->wb.dig(D));a.requirePrefix("fresh-run",2,wa);
        assertEquals(1,wa.shadows);assertEquals(1,wb.items);assertEquals(2,a.watermark(wa));
        var r=json.readTree(Files.readString(f));assertEquals(2,r.path("rows").size());assertEquals(2,r.path("ack").path("a").intValue());assertEquals(2,r.path("ack").path("b").intValue());
    }
    @Test void watermarkClosesSyncThenArrivalRace() throws Exception {
        Path f=setup();var a=new FixtureTerrain(f,"a","b");var b=new FixtureTerrain(f,"b","a");var wa=new World();var wb=new World();
        assertEquals(0,b.synchronize(wb));a.commit(action("one",C),wa,()->wa.dig(C));
        int transfer=a.watermark(wa);assertEquals(1,transfer);
        b.requirePrefix(a.fixture(),transfer,wb);assertEquals("minecraft:air",wb.block(C));assertEquals(1,wb.shadows);
        assertThrows(IllegalStateException.class,()->b.requirePrefix("wrong-run",1,wb));
        assertThrows(IllegalStateException.class,()->a.synchronize(wa));
    }
    @Test void duplicateExtractionChecksBeforeMutationEvenIfSomeoneRestoresDirt() throws Exception {
        Path f=setup();var a=new FixtureTerrain(f,"a","b");var w=new World();
        a.commit(action("one",C),w,()->w.dig(C));w.blocks.put(C,"minecraft:dirt");
        assertThrows(IllegalStateException.class,()->a.commit(action("two",C),w,()->w.dig(C)));assertEquals(1,w.items);
        assertTrue(json.readTree(Files.readString(f)).path("poison").booleanValue());
    }
    @Test void mismatchedOrAlreadyAirUnacknowledgedPeerFailsPermanently() throws Exception {
        Path f=setup();var a=new FixtureTerrain(f,"a","b");var b=new FixtureTerrain(f,"b","a");var wa=new World();var wb=new World();
        a.commit(action("one",C),wa,()->wa.dig(C));wb.blocks.put(C,"minecraft:air");
        assertThrows(IllegalStateException.class,()->b.synchronize(wb));assertEquals(0,wb.shadows);
        wb.blocks.put(C,"minecraft:dirt");assertThrows(IllegalStateException.class,()->b.synchronize(wb));assertThrows(IllegalStateException.class,()->a.synchronize(wa));
    }
    @Test void failedShadowAndMutationExceptionsNeverBecomeSuccess() throws Exception {
        Path f=setup();var a=new FixtureTerrain(f,"a","b");var b=new FixtureTerrain(f,"b","a");var wa=new World();var wb=new World();
        a.commit(action("one",C),wa,()->wa.dig(C));wb.deny=true;
        assertThrows(IllegalStateException.class,()->b.synchronize(wb));assertEquals(0,wb.items);
    }
    @Test void mutationAfterEffectExceptionPoisonsAndDoesNotCreditRow() throws Exception {
        Path f=setup();var a=new FixtureTerrain(f,"a","b");var w=new World();
        assertThrows(IllegalStateException.class,()->a.commit(action("one",C),w,()->{w.dig(C);throw new IllegalStateException("inventory uncertain");}));
        assertEquals(1,w.items);assertEquals(0,json.readTree(Files.readString(f)).path("rows").size());assertThrows(IllegalStateException.class,()->a.synchronize(w));
    }
    @Test void ordinaryRefusalPreservesWorldAndPublishesNothing() throws Exception {
        Path f=setup();var a=new FixtureTerrain(f,"a","b");var w=new World();
        assertEquals("interrupted",a.commit(action("one",C),w,()->new Result("failed","interrupted","protection refused",Map.of())).code());
        assertEquals(0,a.watermark(w));assertEquals(0,w.items);
    }
    @Test void wrongCellIdOrBodyCannotCreateSecondItem() throws Exception {
        Path f=setup();var a=new FixtureTerrain(f,"a","b");var w=new World();a.commit(action("one",C),w,()->w.dig(C));
        assertThrows(IllegalStateException.class,()->a.commit(action("one",D),w,()->w.dig(D)));assertEquals(1,w.items);
    }
    @Test void restartMissingCorruptOrOutOfRangeAcknowledgmentFailsClosed() throws Exception {
        Path f=setup();new FixtureTerrain(f,"a","b");assertThrows(IllegalStateException.class,()->new FixtureTerrain(f,"a","b"));
        Files.delete(f);assertThrows(IllegalStateException.class,()->new FixtureTerrain(f,"b","a"));
        Files.writeString(f,"{}");assertThrows(IllegalStateException.class,()->new FixtureTerrain(f,"b","a"));
        setup();var r=(com.fasterxml.jackson.databind.node.ObjectNode)json.readTree(Files.readString(f));((com.fasterxml.jackson.databind.node.ObjectNode)r.get("ack")).put("a",2);Files.writeString(f,r.toString());assertThrows(IllegalStateException.class,()->new FixtureTerrain(f,"a","b"));
    }
    @Test void missingFileDuringActiveRunLatchesEvenIfReplaced() throws Exception {
        Path f=setup();var a=new FixtureTerrain(f,"a","b");var w=new World();Files.delete(f);
        assertThrows(IllegalStateException.class,()->a.synchronize(w));setup();assertThrows(IllegalStateException.class,()->a.synchronize(w));
    }
    @Test void inRangeAckForgeryCannotAuthorizeAnUnappliedPrefix() throws Exception {
        Path f=setup();var a=new FixtureTerrain(f,"a","b");var b=new FixtureTerrain(f,"b","a");var wa=new World();var wb=new World();
        a.commit(action("one",C),wa,()->wa.dig(C));
        var r=(com.fasterxml.jackson.databind.node.ObjectNode)json.readTree(Files.readString(f));((com.fasterxml.jackson.databind.node.ObjectNode)r.get("ack")).put("b",1);Files.writeString(f,r.toString());
        assertThrows(IllegalStateException.class,()->b.requirePrefix("fresh-run",1,wb));assertEquals("minecraft:dirt",wb.block(C));assertEquals(0,wb.shadows);
    }
    @Test void historyRollbackAndAcknowledgedWorldChangesInvalidateRun() throws Exception {
        Path f=setup();var a=new FixtureTerrain(f,"a","b");var w=new World();a.commit(action("one",C),w,()->w.dig(C));
        var r=(com.fasterxml.jackson.databind.node.ObjectNode)json.readTree(Files.readString(f));r.putArray("rows");((com.fasterxml.jackson.databind.node.ObjectNode)r.get("ack")).put("a",0);Files.writeString(f,r.toString());
        assertThrows(IllegalStateException.class,()->a.watermark(w));
        setup();var b=new FixtureTerrain(f,"b","a");var wb=new World();b.commit(action("one",C),wb,()->wb.dig(C));wb.blocks.put(C,"minecraft:dirt");assertThrows(IllegalStateException.class,()->b.requirePrefix("fresh-run",1,wb));
    }
    @Test void caughtReentrantCallbackStillPoisonsOuterMutationAndPeer() throws Exception {
        Path f=setup();var a=new FixtureTerrain(f,"a","b");var b=new FixtureTerrain(f,"b","a");var wa=new World();var wb=new World();
        assertThrows(IllegalStateException.class,()->a.commit(action("one",C),wa,()->{
            assertThrows(IllegalStateException.class,()->a.synchronize(wa));return wa.dig(C);
        }));
        assertTrue(json.readTree(Files.readString(f)).path("poison").asBoolean());assertThrows(IllegalStateException.class,()->b.synchronize(wb));
    }
    @Test void publicationFailureAfterActualMutationIsUncertainNotRetryable() throws Exception {
        Path f=setup();var a=new FixtureTerrain(f,"a","b");var w=new World();
        assertThrows(IllegalStateException.class,()->a.commit(action("one",C),w,()->{
            Result result=w.dig(C);try {Files.delete(f);Files.createDirectory(f);} catch(Exception e){throw new RuntimeException(e);}return result;
        }));
        assertEquals(1,w.items);assertThrows(IllegalStateException.class,()->a.commit(action("two",D),w,()->w.dig(D)));assertEquals(1,w.items);
    }
}
