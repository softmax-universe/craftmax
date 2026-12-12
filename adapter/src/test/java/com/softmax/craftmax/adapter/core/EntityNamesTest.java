package com.softmax.craftmax.adapter.core;
import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;
import java.util.*;
import com.fasterxml.jackson.databind.ObjectMapper;
class EntityNamesTest {
 @Test void denseEscapedAndMultibyteNamesFitTerminalWireFrame() throws Exception {
  for(String value:List.of("😀".repeat(128),"\"\\".repeat(128))) {
   String name=EntityNames.observed(value);
   assertTrue(name.getBytes(java.nio.charset.StandardCharsets.UTF_8).length<=64);
   var row=Map.of("kind","minecraft:allay","entity","e_00000000-0000-0000-0000-000000000001","pos",Map.of("x",30000000,"y",320,"z",30000000),"name",name);
   var rows=Collections.nCopies(128,row);
   byte[] wire=new ObjectMapper().writeValueAsBytes(Map.of("jsonrpc","2.0","id","a".repeat(128),"result",Map.of("status","done","code","queried","evidence",Map.of("what","entities","entities",rows))));
   assertTrue(wire.length<65536,"bytes="+wire.length);
  }
  assertEquals("[AI] Dot",EntityNames.observed("[AI] Dot\n"));
 }
}
