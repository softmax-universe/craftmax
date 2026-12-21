package com.softmax.craftmax.adapter.core;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;

class LocalGeometryQueryTest {
    private static StructureQuery.Cell c(int x) {return new StructureQuery.Cell(x,0,0);}
    @Test void hiddenUnloadedAndUnclaimedAreUnknownNeverAir() {
        var port=mock(LocalGeometryQuery.Port.class);
        when(port.available(c(0))).thenReturn(true);
        when(port.visible(c(0))).thenReturn(true);
        when(port.block(c(0))).thenReturn("minecraft:air");
        when(port.available(c(1))).thenReturn(true); // hidden
        var result=LocalGeometryQuery.blocks(c(0),Map.of("min",c(0).wire(),"max",c(2).wire()),port);
        assertEquals(List.of("unknown","minecraft:air"),result.get("palette"));
        assertEquals(List.of(1,0,0),result.get("cells"));
        verify(port,never()).block(c(1));verify(port,never()).block(c(2));
        verify(port,never()).visible(c(2));
    }
    @Test void boundedPaletteKeepsFullGridBelowReceiptLimit() throws Exception {
        var port=mock(LocalGeometryQuery.Port.class);
        when(port.available(any())).thenReturn(true);when(port.visible(any())).thenReturn(true);
        when(port.block(any())).thenAnswer(i->"minecraft:long_resource_"+i.getArgument(0).hashCode());
        var result=LocalGeometryQuery.blocks(c(0),Map.of("min",Map.of("x",0,"y",0,"z",0),"max",Map.of("x",7,"y",7,"z",7)),port);
        assertEquals(512,((List<?>)result.get("cells")).size());
        assertTrue(new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsBytes(result).length<7000);
    }
    @Test void budgetExhaustionDoesNotTouchWorld() {
        var body=mock(BodyPort.class);long[] clock={0};
        assertNull(LocalGeometryQuery.nearestOpen(body,c(0),6,()->clock[0]+=1_000_000).get("pos"));
        verifyNoInteractions(body);
    }
    @Test void boundsRejectBeforeReading() {
        var port=mock(LocalGeometryQuery.Port.class);
        assertThrows(IllegalArgumentException.class,()->LocalGeometryQuery.blocks(c(0),Map.of("min",c(0).wire(),"max",c(17).wire()),port));
        assertThrows(IllegalArgumentException.class,()->LocalGeometryQuery.blocks(c(0),Map.of("min",Map.of("x",-4,"y",-4,"z",-4),"max",Map.of("x",4,"y",4,"z",4)),port));
        verifyNoInteractions(port);
    }
    @Test void nearestOpenRequiresLoadedClaimRoamAndCollision() {
        var body=mock(BodyPort.class);
        when(body.position()).thenReturn(new Vec3(0,0,0));
        when(body.availableRoamCell(any())).thenReturn(true);
        when(body.claimedBlock(any())).thenReturn(true);
        when(body.canRoam(any())).thenReturn(true);
        when(body.blocked(any())).thenReturn(true);
        when(body.blocked(new Vec3(1.5,0,.5))).thenReturn(false);
        var result=LocalGeometryQuery.nearestOpen(body,c(0),1,()->0L);
        assertEquals(c(1).wire(),result.get("pos"));
        when(body.claimedBlock(any())).thenReturn(false);
        assertNull(LocalGeometryQuery.nearestOpen(body,c(0),1).get("pos"));
        when(body.availableRoamCell(any())).thenReturn(false);
        assertEquals(false,LocalGeometryQuery.nearestOpen(body,c(0),1).get("reachable"));
        assertThrows(IllegalArgumentException.class,()->LocalGeometryQuery.nearestOpen(body,Map.of("near",c(0).wire(),"radius",7)));
    }
}
