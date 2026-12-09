package com.softmax.craftmax.adapter.wire;

import static org.junit.jupiter.api.Assertions.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;

class BundledSchemasTest {
    @Test void endpointsShareClassloaderBoundCompiledSchemasWithoutMutableCodeAliases() {
        Schemas schemas = Schemas.load();
        for(int i=0;i<100;i++) assertSame(schemas,Schemas.load());
        var codes = (ObjectNode)schemas.codes();
        codes.removeAll();
        assertFalse(schemas.codes().isEmpty());
        assertFalse(schemas.ops().isEmpty());
        assertThrows(UnsupportedOperationException.class,()->schemas.ops().clear());
    }
}
