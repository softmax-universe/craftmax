package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;

/** Actual maximum-size composite receipts cross the real connector socket/parser. */
class AreaReceiptTransportTest {
    @Test void maximumSkippedChangedAndCancelledProgressCrossConnector() throws Exception {
        for(String mode:List.of("skipped","changed","cancelled")) {
            AreaWorkTest.World w=new AreaWorkTest.World() {
                public int maxAreaCells(){return 2000;}
            };
            w.boundary=mode.equals("skipped")?0:3000;
            var args=new LinkedHashMap<String,Object>(AreaWorkTest.box(0,1,0,1999,1,0));
            args.put("block","minecraft:dirt");
            Action action=new Action("max-area","mc.fill_area","h_one",600,args);
            AreaWork work=new AreaWork(w,action);Result result=null;
            for(int tick=0;result==null && tick<10000;tick++) {
                result=work.tick(tick*50L,()->true);
                if(mode.equals("cancelled") && ((Number)work.evidence().get("completed")).intValue()==1500) {
                    work.cancel();result=new Result("failed","interrupted","stopped",work.evidence());
                }
            }
            assertNotNull(result);
            assertEquals(mode.equals("skipped")?2000:0,((List<?>)result.evidence().get("skipped")).size());
            assertEquals(mode.equals("skipped")?0:mode.equals("cancelled")?1500:2000,result.evidence().get("completed"));
            var frame=new ObjectMapper().writeValueAsString(Map.of("jsonrpc","2.0","id",action.id(),"result",result));
            assertTrue(frame.getBytes(java.nio.charset.StandardCharsets.UTF_8).length>65536);
            Path root=Path.of("..").toAbsolutePath().normalize();
            Process p=new ProcessBuilder("node",root.resolve("connector/test-support/area-receipt.mjs").toString())
                .directory(root.toFile()).redirectErrorStream(true).start();
            try(var out=p.getOutputStream()){out.write(frame.getBytes(java.nio.charset.StandardCharsets.UTF_8));}
            String output=new String(p.getInputStream().readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);
            assertEquals(0,p.waitFor(),output);assertTrue(output.contains("receipt delivered"),output);
        }
    }
}
