package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.players.PlayerList;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.border.WorldBorder;
import net.minecraft.world.phys.AABB;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;

/** Native helper entities in a mocked level made of solid boxes; not a live server. */
// behavior: helpers.fabric-spawn-needs-room
class FabricSpawnTest {
    private static final String NO_ROOM="helper: no room to spawn here; move to open space and try again";
    @TempDir Path dir;
    FabricRuntime runtime;
    ServerLevel level;
    ServerPlayer owner;
    WorldBorder border;
    final List<AABB> solid=new ArrayList<>();

    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception {
        Files.writeString(dir.resolve("token"),"test-only-token\n");
        Files.setPosixFilePermissions(dir.resolve("token"),PosixFilePermissions.fromString("rw-------"));
        var server=mock(MinecraftServer.class);when(server.isSameThread()).thenReturn(true);
        var players=mock(PlayerList.class);when(server.getPlayerList()).thenReturn(players);
        when(server.debugSubscribers()).thenReturn(mock(net.minecraft.util.debug.ServerDebugSubscribers.class));
        var config=new Properties();config.setProperty("port","0");
        runtime=new FabricRuntime(server,dir,config);
        level=mock(ServerLevel.class);
        when(level.dimension()).thenReturn(Level.OVERWORLD);
        when(level.enabledFeatures()).thenReturn(net.minecraft.world.flag.FeatureFlags.DEFAULT_FLAGS);
        when(level.getServer()).thenReturn(server);
        when(level.isInWorldBounds(any(BlockPos.class))).thenReturn(true);
        when(level.hasChunkAt(any(BlockPos.class))).thenReturn(true);
        border=mock(WorldBorder.class);when(level.getWorldBorder()).thenReturn(border);
        when(border.isWithinBounds(any(BlockPos.class))).thenReturn(true);
        when(level.noCollision(any(Entity.class),any(AABB.class))).thenAnswer(i->
            solid.stream().noneMatch(box->box.intersects((AABB)i.getArgument(1))));
        when(level.addFreshEntity(any())).thenReturn(true);
        owner=mock(ServerPlayer.class);UUID id=UUID.randomUUID();
        when(owner.getUUID()).thenReturn(id);when(owner.level()).thenReturn(level);
        when(owner.getX()).thenReturn(.5);when(owner.getY()).thenReturn(64.0);when(owner.getZ()).thenReturn(.5);
        when(players.getPlayer(id)).thenReturn(owner);
        solid(-20,63,-20,20,64,20); // floor
    }
    @AfterEach void close() throws Exception { runtime.endpoint.shutdown(); }

    void solid(double x1,double y1,double z1,double x2,double y2,double z2) { solid.add(new AABB(x1,y1,z1,x2,y2,z2)); }
    /** Fill the block column the usual spot is in. */
    void blockUsualSpot() { solid(1,64,0,2,67,1); }
    Entity spawn(String kind) throws Exception {
        runtime.spawn(owner,"Pip",kind);
        var entity=ArgumentCaptor.forClass(Entity.class);
        verify(level).addFreshEntity(entity.capture());
        return entity.getValue();
    }
    void assertAt(double x,double y,double z,Entity entity) {
        assertEquals(List.of(x,y,z),List.of(entity.getX(),entity.getY(),entity.getZ()));
    }
    void assertRefused(String kind) throws Exception {
        var refusal=assertThrows(IllegalArgumentException.class,()->runtime.spawn(owner,"Pip",kind));
        assertEquals(NO_ROOM,refusal.getMessage());
        verify(level,never()).addFreshEntity(any());
        assertTrue(runtime.bodies.isEmpty());assertTrue(runtime.state.helpers.isEmpty());
        assertTrue(new FabricState(dir).helpers.isEmpty());
    }

    @Test void freeUsualSpotIsKept() throws Exception {
        assertAt(1.5,65,.5,spawn("allay"));
    }
    @Test void golemKeepsTheFreeUsualSpotAndHasItsScaledSize() throws Exception {
        var golem=spawn("golem");
        assertAt(1.5,64,.5,golem);
        assertTrue(golem.getBoundingBox().getXsize()<1);
    }
    @Test void blockedUsualSpotSpawnsNearby() throws Exception {
        blockUsualSpot();
        var allay=spawn("allay");
        assertAt(-.5,65,.5,allay);
        var saved=new FabricState(dir).helpers.values().iterator().next();
        assertEquals(allay.getUUID(),saved.entity());
        assertEquals(allay.chunkPosition().x(),saved.chunkX());assertEquals(allay.chunkPosition().z(),saved.chunkZ());
    }
    @Test void golemFitsBesideAPlayerStandingAgainstAWall() throws Exception {
        solid(.8,64,-3,2,67,4); // the player's box reaches x=0.8
        assertAt(-.5,64,.5,spawn("golem"));
    }
    @Test void enclosedPlayerIsRefusedAndNoSlotIsUsed() throws Exception {
        // Thin walls around the player's own block; the air beyond them is free.
        blockUsualSpot();
        solid(-.1,64,-.1,0,67,1.1);solid(1,64,-.1,1.1,67,1.1);
        solid(-.1,64,-.1,1.1,67,0);solid(-.1,64,1,1.1,67,1.1);
        assertRefused("allay");
        assertRefused("golem");
        solid.subList(1,solid.size()).clear();
        spawn("allay"); // the refusals left the only slot free
    }
    @Test void spotBehindAWallIsNotChosen() throws Exception {
        // Walls on -X, -Z and +X; only +Z is open. The spots behind the walls come first in the search.
        blockUsualSpot();
        solid(-.1,64,-.1,0,67,1);solid(-.1,64,-.1,1.1,67,0);solid(1,64,-.1,1.1,67,1);
        assertAt(.5,65,1.5,spawn("allay"));
    }
    @Test void golemIsNotMovedOverADrop() throws Exception {
        blockUsualSpot();
        solid.removeFirst();
        solid(0,63,0,1,64,2); // floor only under the player's block and the one at +Z
        assertAt(.5,64,1.5,spawn("golem"));
    }
    @Test void unloadedChunksAreNotUsed() throws Exception {
        blockUsualSpot();
        when(level.hasChunkAt(any(BlockPos.class))).thenAnswer(i->((BlockPos)i.getArgument(0)).getX()>=0);
        assertAt(.5,65,-.5,spawn("allay"));
    }
    @Test void spotsOutsideTheWorldBorderAreNotUsed() throws Exception {
        blockUsualSpot();
        when(border.isWithinBounds(any(BlockPos.class))).thenAnswer(i->((BlockPos)i.getArgument(0)).getX()>=0);
        assertAt(.5,65,-.5,spawn("allay"));
    }
}
