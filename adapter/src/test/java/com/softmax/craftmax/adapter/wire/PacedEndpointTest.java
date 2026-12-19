package com.softmax.craftmax.adapter.wire;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import com.softmax.craftmax.adapter.core.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.logging.Logger;

@Tag("slow")
class PacedEndpointTest {
    @Test @Timeout(240) void actualConnectorSendsTenThousandActionsAcrossOneHundredBodies() throws Exception {
        int port; try(var s=new ServerSocket(0)) {port=s.getLocalPort();}
        AtomicInteger changed=new AtomicInteger(); Set<String> bodies=ConcurrentHashMap.newKeySet();
        var server=Executors.newSingleThreadExecutor();
        Endpoint e=new Endpoint(EndpointConfig.of("127.0.0.1",port,"fixture-token","paced-fixture"), Schemas.load(),server,
            (a,done)-> {bodies.add(a.body());changed.incrementAndGet(); Map<String,Object> evidence=new HashMap<>();evidence.put("cancelled",null);done.accept(new Result("done","stopped","",evidence));},Logger.getLogger("paced-fixture"));
        Process node=null;
        try {
            e.start();
            boolean ready=false;
            for(int i=0;i<100;i++) { try(var s=new Socket("127.0.0.1",port)) {ready=true;break;} catch(java.io.IOException ignored) {Thread.sleep(25);} }
            assertTrue(ready);
            var root=java.nio.file.Path.of("..").toAbsolutePath().normalize();
            node=new ProcessBuilder("node",root.resolve("driver/conformance/paced-endpoint.mjs").toString(),"ws://127.0.0.1:"+port)
                .directory(root.toFile()).redirectErrorStream(true).start();
            assertTrue(node.waitFor(210,TimeUnit.SECONDS),"paced connector timed out");
            String output=new String(node.getInputStream().readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);
            System.out.println(output); assertEquals(0,node.exitValue(),output);
            assertEquals(10000,changed.get()); assertEquals(100,bodies.size());
        } finally {if(node!=null && node.isAlive())node.destroyForcibly();e.shutdown();server.shutdownNow();}
    }
}
