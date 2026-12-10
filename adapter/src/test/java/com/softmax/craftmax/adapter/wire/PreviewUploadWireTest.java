package com.softmax.craftmax.adapter.wire;

import static org.junit.jupiter.api.Assertions.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.softmax.craftmax.adapter.core.BuildPreview;
import com.softmax.craftmax.adapter.core.BuildPreview.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class PreviewUploadWireTest {
    final Codec codec = SpecExamplesTest.CODEC;
    final ObjectMapper json = new ObjectMapper();
    Map<String,Object> point = Map.of("x", 29999968, "y", 2045, "z", 29999968);
    String frame(Map<String,Object> args) throws Exception {
        return json.writeValueAsString(Map.of("jsonrpc","2.0","id","preview-upload",
                "method","mc.preview","params",Map.of("body","h_preview", "deadline_s",60,"args",args)));
    }
    List<Map<String,Object>> cells(int start, int count, String block) {
        return IntStream.range(start,start+count).mapToObj(x -> Map.<String,Object>of(
                "x",-29999968+x,"y",-2047,"z",-29999968,"block",block)).toList();
    }
    @Test void worstBoundedChunkAndSmallShowStayBelowUnchangedFrameCap() throws Exception {
        assertEquals(65536, EndpointConfig.MAX_FRAME_BYTES);
        String longest = "minecraft:" + "a".repeat(54);
        for (String op : List.of("show","append")) {
            var args = new HashMap<String,Object>();args.put("op",op);args.put("placements",cells(0,256,longest));
            if (op.equals("show")) {args.put("source",point);args.put("revision","r".repeat(128));}
            else {args.put("upload","u".repeat(128));args.put("offset",3840);}
            String wire = frame(args);
            assertTrue(wire.getBytes(StandardCharsets.UTF_8).length < EndpointConfig.MAX_FRAME_BYTES);
            assertInstanceOf(Inbound.Call.class,codec.decode(wire));
            args.put("placements",cells(0,257,longest));
            assertInstanceOf(Inbound.Refused.class,codec.decode(frame(args)));
            args.put("placements",cells(0,1,longest+"a"));
            assertInstanceOf(Inbound.Refused.class,codec.decode(frame(args)));
        }
    }
    @Test void realCodecAcceptsAll4096CellsAsBoundedFramesBeforeSingleNativeRender() throws Exception {
        AtomicInteger spawns = new AtomicInteger();
        BuildPreview core = new BuildPreview(new Port() {
            public void spawn(Preview p) { spawns.incrementAndGet();assertEquals(4096,p.cells().size()); }
            public void remove(Preview p) {}
        },()->1000L,32,8192);
        Binding binding = new Binding("h_preview","owner","session","claim");
        var begin = assertInstanceOf(Inbound.Call.class,codec.decode(frame(Map.of("op","begin","source",point,"revision","r1","count",4096))));
        assertEquals("begin",codec.action(begin).args().get("op"));
        Upload u = core.begin(binding,new Pos(29999968,2045,29999968),"r1",4096,120000);
        for (int offset=0;offset<4096;offset+=256) {
            String wire=frame(Map.of("op","append","upload",u.id(),"offset",offset,"placements",cells(offset,256,"minecraft:stone")));
            assertTrue(wire.getBytes(StandardCharsets.UTF_8).length < EndpointConfig.MAX_FRAME_BYTES);
            var call=assertInstanceOf(Inbound.Call.class,codec.decode(wire));
            var args=codec.action(call).args();
            @SuppressWarnings("unchecked") var raw=(List<Map<String,Object>>)args.get("placements");
            List<Cell> chunk=raw.stream().map(c->new Cell(((Number)c.get("x")).intValue(),((Number)c.get("y")).intValue(),((Number)c.get("z")).intValue(),(String)c.get("block"))).toList();
            u=core.append(binding,(String)args.get("upload"),((Number)args.get("offset")).intValue(),chunk);
            assertEquals(0,spawns.get());
        }
        assertInstanceOf(Inbound.Call.class,codec.decode(frame(Map.of("op","commit","upload",u.id()))));
        core.commit(binding,u.id(),u.cells(),"server-canonical-digest");
        assertEquals(1,spawns.get());
    }
    @Test void wireAllowsSourceOmissionButNotExplicitNullOrCallerCreativeAuthority() throws Exception {
        for (var args : List.of(
                Map.<String,Object>of("op","show","revision","r1","placements",cells(0,1,"minecraft:stone")),
                Map.<String,Object>of("op","begin","revision","r1","count",1))) {
            assertInstanceOf(Inbound.Call.class,codec.decode(frame(args)));
            var invalid=new HashMap<>(args);invalid.put("source",null);
            assertInstanceOf(Inbound.Refused.class,codec.decode(frame(invalid)));
            invalid.remove("source");invalid.put("creative",true);
            assertInstanceOf(Inbound.Refused.class,codec.decode(frame(invalid)));
        }
    }
    @Test void operationSpecificFieldsAndRequiredBoundsFailClosed() throws Exception {
        for (Map<String,Object> args : List.<Map<String,Object>>of(
                Map.of("op","begin","source",point,"revision","r1","count",4097),
                Map.of("op","begin","source",point,"revision","r1","count",0),
                Map.of("op","commit"),
                Map.of("op","append","upload","u","placements",cells(0,1,"minecraft:stone")),
                Map.of("op","commit","upload","u","placements",cells(0,1,"minecraft:stone")))) {
            assertInstanceOf(Inbound.Refused.class,codec.decode(frame(args)));
        }
        assertInstanceOf(Inbound.Call.class,codec.decode(frame(Map.of("op","cancel","upload","u"))));
    }
}
