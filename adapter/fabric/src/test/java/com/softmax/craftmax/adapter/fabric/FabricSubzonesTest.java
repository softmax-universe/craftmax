package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import com.softmax.craftmax.adapter.wire.*;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.Blocks;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Two real Fabric bodies and task/writer ports on a mocked native server, not live-world proof. */
class FabricSubzonesTest {
    @TempDir Path dir;
    NativePortTest f;
    FabricBody pip, dot;
    @BeforeAll static void bootstrap(){NativePortTest.bootstrap();}
    @BeforeEach void setup() throws Exception {
        f=new NativePortTest();f.dir=dir;f.config.setProperty("creative-helper","true");f.setup();
        pip=f.body;
        originalEndpoint=f.runtime.endpoint;
        var endpoint=mock(Endpoint.class);
        var field=FabricRuntime.class.getDeclaredField("endpoint");field.setAccessible(true);field.set(f.runtime,endpoint);
        f.runtime.connection=new Object();when(endpoint.connected(any())).thenReturn(true);
        var helper=new FabricState.Helper("h_dot",pip.helper.owner(),"Dot",UUID.randomUUID(),pip.dimension());
        dot=spy(new FabricBody(f.runtime,helper,f.entity));
        doReturn(null).when(dot).workRefusal();doReturn(pip.owner()).when(dot).owner();
        f.runtime.bodies.put(pip.helper.id(),pip);f.runtime.bodies.put(dot.helper.id(),dot);
        doReturn(true).when(pip).useAllowed(any(),any());doReturn(true).when(dot).useAllowed(any(),any());
        when(f.level.getBlockState(any())).thenReturn(Blocks.AIR.defaultBlockState());
    }
    @AfterEach void cleanup() throws Exception {originalEndpoint.shutdown();}
    Endpoint originalEndpoint;
    Map<String,Object> pos(int x,int y,int z){return Map.of("x",x,"y",y,"z",z);}
    Action zone(FabricBody b,String name,int x,int x2) {
        return new Action(UUID.randomUUID().toString(),"mc.claim_subzone",b.helper.id(),10,
            Map.of("name",name,"min",pos(x,64,0),"max",pos(x2,64,0)));
    }
    Result claim(FabricBody b,String name,int x,int x2){return f.runtime.subzones.claim(b,zone(b,name,x,x2));}
    Action place(FabricBody b,int x){return new Action("place","mc.place",b.helper.id(),10,
        Map.of("x",x,"y",64,"z",0,"block","minecraft:dirt"));}
    @Test void disjointInclusiveBoundsIdempotenceNamesAndOwnerIsolation() {
        assertEquals("done",claim(pip,"left",1,2).status());
        assertEquals("done",claim(dot,"right",3,4).status());
        assertEquals("done",claim(pip,"left",1,2).status());
        assertEquals("subzone_conflict",claim(dot,"overlap",2,3).code());
        assertEquals("subzone_conflict",claim(dot,"left",5,5).code());
        assertEquals("subzone_conflict",f.runtime.subzones.fence(dot,new BlockPos(2,64,0)));
        assertNull(f.runtime.subzones.fence(pip,new BlockPos(2,64,0)));
        var other=spy(new FabricBody(f.runtime,new FabricState.Helper("h_other",UUID.randomUUID(),"Other",UUID.randomUUID(),pip.dimension()),f.entity));
        assertNull(f.runtime.subzones.fence(other,new BlockPos(2,64,0)));
    }
    @Test void nativeWriterFencesSiblingButAllowsOwnAndUnreservedCells() {
        assertEquals("done",claim(pip,"left",1,1).status());
        assertEquals("subzone_conflict",dot.commit(place(dot,1),null,()->true).note());
        verify(f.level,never()).setBlock(any(),any(),anyInt());
        assertEquals("done",pip.commit(place(pip,1),null,()->true).status());
        assertEquals("done",dot.commit(place(dot,3),null,()->true).status());
    }
    @Test void siblingCannotRemoveSupportAtReservationBoundary() {
        assertEquals("done",claim(pip,"torch",1,1).status());
        BlockPos support=new BlockPos(1,63,0);
        when(f.level.getBlockState(support)).thenReturn(Blocks.DIRT.defaultBlockState());
        Action dig=new Action("dig","mc.dig",dot.helper.id(),10,Map.of("x",1,"y",63,"z",0));
        assertNotEquals("done",dot.commit(dig,null,()->true).status());
        verify(f.level,never()).setBlock(any(),any(),anyInt());
        assertNull(f.runtime.subzones.blockFence(dot,new BlockPos(3,64,0)));
    }
    @Test void doubleChestFencesUnaddressedReservedHalfAndLateCallbackClaim() {
        BlockPos target=new BlockPos(1,64,0);
        var right=Blocks.CHEST.defaultBlockState().setValue(net.minecraft.world.level.block.ChestBlock.TYPE,
            net.minecraft.world.level.block.state.properties.ChestType.RIGHT);
        BlockPos other=net.minecraft.world.level.block.ChestBlock.getConnectedBlockPos(target,right);
        var left=right.setValue(net.minecraft.world.level.block.ChestBlock.TYPE,
            net.minecraft.world.level.block.state.properties.ChestType.LEFT);
        when(f.level.getBlockState(target)).thenReturn(right);when(f.level.getBlockState(other)).thenReturn(left);
        var first=new net.minecraft.world.level.block.entity.ChestBlockEntity(target,right);
        var second=new net.minecraft.world.level.block.entity.ChestBlockEntity(other,left);
        second.setItem(0,new net.minecraft.world.item.ItemStack(Blocks.DIRT,12));
        when(f.level.getBlockEntity(target)).thenReturn(first);when(f.level.getBlockEntity(other)).thenReturn(second);
        when(f.level.getEntitiesOfClass(eq(net.minecraft.world.entity.animal.feline.Cat.class),any(net.minecraft.world.phys.AABB.class))).thenReturn(List.of());
        Action take=new Action("take","mc.take",dot.helper.id(),10,
            Map.of("x",1,"y",64,"z",0,"item","minecraft:dirt","count",8));
        Action reserve=new Action("reserve","mc.claim_subzone",pip.helper.id(),10,
            Map.of("name","other","min",pos(other.getX(),64,other.getZ()),"max",pos(other.getX(),64,other.getZ())));
        assertEquals("done",f.runtime.subzones.claim(pip,reserve).status());
        assertEquals("subzone_conflict",dot.commit(take,()->true).code());
        assertEquals(12,second.getItem(0).getCount());
        f.runtime.subzones.release(pip);
        doAnswer(i->{assertEquals("done",f.runtime.subzones.claim(pip,reserve).status());return true;}).when(dot).useAllowed(any(),any());
        assertNotEquals("done",dot.commit(take,()->true).status());
        assertEquals(12,second.getItem(0).getCount());
    }
    @Test void callbackReservationIsRecheckedBeforeWrite() {
        doAnswer(i->{assertEquals("done",claim(pip,"late",1,1).status());return true;}).when(dot).useAllowed(any(),any());
        assertNotEquals("done",dot.commit(place(dot,1),null,()->true).status());
        verify(f.level,never()).setBlock(any(),any(),anyInt());
    }
    @Test void stopCancelAndUnloadReleaseOnlyThatBody() {
        assertEquals("done",claim(pip,"left",1,1).status());
        assertEquals("done",claim(dot,"right",2,2).status());
        pip.submit(new Action("stop","mc.stop",pip.helper.id(),10,Map.of()),r->assertEquals("done",r.status()));
        assertNull(f.runtime.subzones.fence(dot,new BlockPos(1,64,0)));
        assertEquals("subzone_conflict",f.runtime.subzones.fence(pip,new BlockPos(2,64,0)));
        dot.cancel("disconnected");assertNull(f.runtime.subzones.fence(pip,new BlockPos(2,64,0)));
        assertEquals("done",claim(pip,"again",1,1).status());
        f.runtime.bodies.remove(dot.helper.id()); // separate entity in production
        f.runtime.unloaded(f.entity);
        assertNull(f.runtime.subzones.fence(dot,new BlockPos(1,64,0)));
    }
    @Test void terminalAreaTaskReleasesBeforeReceiptAndRejectedBusyDoesNot() {
        assertEquals("done",claim(pip,"left",1,2).status());
        var action=new Action("fill","mc.fill_area",pip.helper.id(),10,
            Map.of("x",1,"y",64,"z",0,"x2",2,"y2",64,"z2",0,"block","minecraft:dirt"));
        var result=new AtomicReference<Result>();pip.submit(action,result::set);
        pip.submit(action,r->assertEquals("busy",r.code()));
        assertEquals("subzone_conflict",f.runtime.subzones.fence(dot,new BlockPos(1,64,0)));
        for(int i=0;i<10 && result.get()==null;i++)pip.tickTasks();
        assertNotNull(result.get());assertEquals("done",result.get().status(),result.get().toString());
        assertNull(f.runtime.subzones.fence(dot,new BlockPos(1,64,0)));
    }
    @Test void invalidUnclaimedAndCallbackCancelledAdmissionsNeverReserve() {
        assertEquals("invalid_region",claim(pip,"reverse",2,1).code());
        assertEquals("invalid_region",claim(pip,"huge",Integer.MIN_VALUE,Integer.MAX_VALUE).code());
        doReturn(false).when(pip).claimed(new BlockPos(2,64,0));
        assertEquals("not_in_claim",claim(pip,"hole",1,2).code());
        doAnswer(i->{pip.cancel("stopped");return true;}).when(pip).claimed(any());
        assertEquals("authority_revoked",claim(pip,"cancelled",1,1).code());
        assertNull(f.runtime.subzones.fence(dot,new BlockPos(1,64,0)));
    }
    @Test void explicitReleaseAndWireSchemasAgree() throws Exception {
        var schemas=Schemas.load();var mapper=new com.fasterxml.jackson.databind.ObjectMapper();
        var action=zone(pip,"left",1,1);
        assertTrue(schemas.validate("ops/mc.claim_subzone.json",mapper.valueToTree(Map.of("body",action.body(),"deadline_s",10,"args",action.args()))).isEmpty());
        Result result=claim(pip,"left",1,1);
        var errors=schemas.validate("result.schema.json",mapper.valueToTree(Map.of("status",result.status(),"code",result.code(),"note",result.note(),"evidence",result.evidence())));
        assertTrue(errors.isEmpty(),errors.toString());
        var release=new Action("release","mc.claim_subzone",pip.helper.id(),10,Map.of("name","left","release",true));
        assertEquals(true,f.runtime.subzones.claim(pip,release).evidence().get("released"));
        assertNull(f.runtime.subzones.fence(dot,new BlockPos(1,64,0)));
        assertTrue(f.runtime.operations.contains("mc.claim_subzone"));
    }
}
