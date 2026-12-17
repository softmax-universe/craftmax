package com.softmax.craftmax.adapter.wire;

import static org.junit.jupiter.api.Assertions.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;

class BundledSchemasTest {
    @Test void jacksonMaintenanceReleaseIsAligned() {
        // The schema validator shades all three into both qualification variants.
        assertEquals("2.18.13", new com.fasterxml.jackson.core.JsonFactory().version().toString());
        assertEquals("2.18.13", new com.fasterxml.jackson.databind.ObjectMapper().version().toString());
        assertEquals("2.18.13", com.fasterxml.jackson.annotation.JsonProperty.class
                .getPackage().getImplementationVersion());
    }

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
