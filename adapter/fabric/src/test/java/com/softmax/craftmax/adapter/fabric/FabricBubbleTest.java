package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.HelperMood;
import com.softmax.craftmax.adapter.fabric.mixin.TextDisplayAccess;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.game.*;
import net.minecraft.network.syncher.*;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.network.ServerGamePacketListenerImpl;
import net.minecraft.world.entity.Display;
import net.minecraft.world.entity.PositionPath;
import net.minecraft.world.phys.Vec3;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Exercises real native packet objects at the owner connection boundary. */
class FabricBubbleTest {
    @TempDir Path dir;
    NativePortTest fixture;
    FabricBubble bubble;
    ServerPlayer owner, stranger;
    Display.TextDisplay display;
    List<Packet<?>> packets;
    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception {
        fixture=new NativePortTest();fixture.dir=dir;fixture.setup();
        owner=fixture.body.owner();owner.connection=mock(ServerGamePacketListenerImpl.class);
        stranger=mock(ServerPlayer.class);stranger.connection=mock(ServerGamePacketListenerImpl.class);
        packets=new ArrayList<>();doAnswer(i->{packets.add(i.getArgument(0));return null;}).when(owner.connection).send(any());
        display=mock(Display.TextDisplay.class,withSettings().extraInterfaces(TextDisplayAccess.class));
        when(display.getId()).thenReturn(9876);when(display.getUUID()).thenReturn(UUID.randomUUID());
        when(display.level()).thenReturn(fixture.level);
        when(display.position()).thenReturn(new Vec3(0,66.25,0));
        var data=mock(SynchedEntityData.class);when(display.getEntityData()).thenReturn(data);
        var value=new SynchedEntityData.DataValue<>(23,EntityDataSerializers.COMPONENT,Component.literal("native metadata"));
        when(data.getNonDefaultValues()).thenReturn(List.of(value));when(data.packDirty()).thenReturn(List.of(value));
        bubble=spy(new FabricBubble(fixture.body));doReturn(display).when(bubble).create();
    }
    @AfterEach void cleanup() throws Exception {fixture.cleanup();}

    @Test void spawnMetadataMoveRemoveAreOnlySentToOwnerAndNeverWorldInserted() {
        bubble.show(owner,"Thinking about the next step",HelperMood.THINKING);
        assertEquals(2,packets.size());
        var add=assertInstanceOf(ClientboundAddEntityPacket.class,packets.get(0));assertEquals(9876,add.getId());
        assertEquals(66.25,add.getY(),1e-9);
        assertInstanceOf(ClientboundSetEntityDataPacket.class,packets.get(1));
        verify((TextDisplayAccess)display).craftmax$background(HelperMood.THINKING.backgroundArgb());
        verify((TextDisplayAccess)display).craftmax$text(argThat(text->text.getString().equals(FabricBubble.compact("Thinking about the next step"))));
        when(fixture.entity.getEyePosition()).thenReturn(new Vec3(1,66,2));
        bubble.show(owner,"Revising the route",HelperMood.REVISING);
        assertTrue(packets.stream().anyMatch(p->p instanceof ClientboundEntityPositionSyncPacket));
        verify(display).snapTo(1,67.25,2);
        bubble.close();assertInstanceOf(ClientboundRemoveEntitiesPacket.class,packets.getLast());
        assertNull(bubble.display);
        verify(stranger.connection,never()).send(any());
        verify(fixture.level,never()).addFreshEntity(any());
        verify(fixture.runtime.server.getPlayerList(),never()).broadcastAll(any());
    }

    @Test void reconnectRemovesOldClientEntityBeforeSpawningForNewConnection() {
        bubble.show(owner,"Thinking",HelperMood.THINKING);var previous=owner.connection;
        owner.connection=mock(ServerGamePacketListenerImpl.class);
        bubble.show(owner,"Thinking",HelperMood.THINKING);
        verify(previous).send(isA(ClientboundRemoveEntitiesPacket.class));
        verify(owner.connection).send(isA(ClientboundAddEntityPacket.class));
        verify(owner.connection).send(isA(ClientboundSetEntityDataPacket.class));
    }

    @Test void compactUnicodeBudgetTwoLinesAndNoBrokenSurrogates() {
        for(String text:List.of("short","🐝".repeat(50),"long status words ".repeat(10),"one\ntwo\r\nthree\tfour")) {
            String compact=FabricBubble.compact(text);
            assertTrue(compact.codePointCount(0,compact.length())<=28);
            assertTrue(compact.lines().count()<=2);
            compact.lines().forEach(line->assertTrue(line.codePointCount(0,line.length())<=14));
            assertFalse(compact.codePoints().anyMatch(p->p>=0xd800 && p<=0xdfff));
        }
        assertEquals("short",FabricBubble.compact(" short "));
        assertTrue(FabricBubble.compact("x".repeat(40)).endsWith("…"));
    }
}
