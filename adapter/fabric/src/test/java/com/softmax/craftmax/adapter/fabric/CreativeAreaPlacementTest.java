package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Real Fabric writer and native types on mocked server ports, not a live TPS measurement. */
class CreativeAreaPlacementTest {
    @TempDir Path dir;
    NativePortTest f;
    @BeforeAll static void bootstrap(){NativePortTest.bootstrap();}
    @BeforeEach void setup() throws Exception {
        f=new NativePortTest();f.dir=dir;f.config.setProperty("creative-helper","true");f.setup();
        f.allowed(true);
    }
    @AfterEach void cleanup() throws Exception {f.cleanup();}
    Action area(String op) {
        var args=new LinkedHashMap<String,Object>(Map.of("x",1,"y",64,"z",0,"block","minecraft:dirt"));
        if(op.equals("mc.blueprint")){args.put("shape","floor");args.put("size",Map.of("x",2,"y",1,"z",1));}
        else {args.put("x2",2);args.put("y2",64);args.put("z2",0);}
        return new Action("creative",op,f.body.helper.id(),30,args);
    }
    Map<BlockPos,BlockState> world(AtomicBoolean active, boolean cancelAfterFirst) {
        Map<BlockPos,BlockState> cells=new HashMap<>();
        when(f.level.getBlockState(any(BlockPos.class))).thenAnswer(i->cells.getOrDefault(i.getArgument(0),Blocks.AIR.defaultBlockState()));
        doAnswer(i->{
            cells.put(((BlockPos)i.getArgument(0)).immutable(),i.getArgument(1));
            if(cancelAfterFirst)active.set(false);
            return true;
        }).when(f.level).setBlock(any(),any(),anyInt());
        return cells;
    }
    @Test void fillAndBlueprintUseTwoNativeProtectedPlacementsInOneTickWithoutStock() {
        for(String op:List.of("mc.fill_area","mc.blueprint")) {
            var active=new AtomicBoolean(true);var cells=world(active,false);
            var work=new AreaWork(f.body,area(op));
            var result=work.tick(0,active::get);
            assertNotNull(result);assertEquals("done",result.status());
            assertEquals(2,result.evidence().get("completed"));assertEquals(2,cells.size());
            assertTrue(cells.values().stream().allMatch(s->s.is(Blocks.DIRT)));
            assertTrue(f.hand.get().isEmpty());
        }
    }
    @Test void cancellationAfterFirstNativeWritePreventsSecondAndRetainsReceipt() {
        var active=new AtomicBoolean(true);var cells=world(active,true);
        var result=new AreaWork(f.body,area("mc.fill_area")).tick(0,active::get);
        assertEquals("failed",result.status());assertEquals(1,result.evidence().get("completed"));
        assertEquals(1,cells.size());assertTrue(f.hand.get().isEmpty());
    }
    @Test void panesConnectToSolidAndEachOtherAndDisconnectAfterDig() {
        var active=new AtomicBoolean(true);
        var cells=world(active,false);
        var first=new BlockPos(1,64,0);var second=first.east();
        cells.put(first.west(),Blocks.SPRUCE_PLANKS.defaultBlockState());
        // Model the native setBlock boundary with real Minecraft shape resolution.
        // Do not silently supply neighbor notifications if the writer omits them.
        doAnswer(i->{
            BlockPos pos=((BlockPos)i.getArgument(0)).immutable();
            BlockState state=i.getArgument(1);int flags=i.getArgument(2);
            if(state.is(Blocks.GLASS_PANE)) {
                assertTrue(state.getValue(net.minecraft.world.level.block.CrossCollisionBlock.WEST),
                    "new pane must arrive at setBlock already connected to its west neighbor");
            }
            cells.put(pos,state);
            assertEquals(net.minecraft.world.level.block.Block.UPDATE_ALL,flags);
            if((flags & net.minecraft.world.level.block.Block.UPDATE_NEIGHBORS)!=0) {
                for(var direction:net.minecraft.core.Direction.values()) {
                    var neighbor=pos.relative(direction);
                    cells.computeIfPresent(neighbor,(p,s)->
                        net.minecraft.world.level.block.Block.updateFromNeighbourShapes(s,f.level,p));
                }
            }
            return true;
        }).when(f.level).setBlock(any(),any(),anyInt());
        for(var pos:List.of(first,second)) {
            var action=new Action("pane","mc.place",f.body.helper.id(),10,
                Map.of("x",pos.getX(),"y",pos.getY(),"z",pos.getZ(),"block","minecraft:glass_pane"));
            var result=f.body.commit(action,f.body.snapshot(action),active::get);
            assertEquals("done",result.status(),result.toString());
        }
        var west=net.minecraft.world.level.block.CrossCollisionBlock.WEST;
        var east=net.minecraft.world.level.block.CrossCollisionBlock.EAST;
        assertTrue(cells.get(first).getValue(west));assertTrue(cells.get(first).getValue(east));
        assertTrue(cells.get(second).getValue(west));assertFalse(cells.get(second).getValue(east));
        var dig=new Action("dig","mc.dig",f.body.helper.id(),10,
            Map.of("x",2,"y",64,"z",0));
        var result=f.body.commit(dig,f.body.snapshot(dig),active::get);
        assertEquals("done",result.status(),result.toString());
        assertFalse(cells.get(first).getValue(east));assertTrue(cells.get(first).getValue(west));
    }
    @Test void survivalPortDoesNotOptIn(){
        assertTrue(f.body.creativeAreaPlace());
        assertFalse(new BlockWork.Port(){
            public String check(Action a,String old){return null;}
            public String block(Action a){return "minecraft:air";}
            public long breakMillis(Action a){return 1;}
            public void progress(Action a,float n){}
            public Result commit(Action a,String old,java.util.function.BooleanSupplier active){return null;}
            public Map<String,Object> query(String what){return Map.of();}
        }.creativeAreaPlace());
    }
}
