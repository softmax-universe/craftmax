package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import static com.softmax.craftmax.adapter.core.AreaWorkTest.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;

class AreaCreativeWorkTest {
    static class CreativeWorld extends World {
        public boolean creativeClear() { return true; }
    }
    @Test void clearsAtMostEightPerTickFromSteadyHoverAndAccountsForAll96Cells() {
        CreativeWorld w=new CreativeWorld();w.boundary=100;
        for(int x=0;x<96;x++)w.world.put(new AreaWork.Cell(x,1,0),"minecraft:dirt");
        w.submit(action("mc.clear_area",box(0,1,0,95,1,0)));
        for(int tick=1;tick<=12;tick++) {
            w.tick(1);assertEquals(tick*8,w.count);
            assertEquals(tick==12?1:0,w.results.size());
        }
        assertEquals("area_cleared",w.results.getFirst().code());
        assertEquals(96,w.results.getFirst().evidence().get("completed"));
        assertEquals(96,new HashSet<>(w.commits).size());
        assertEquals(List.of(),w.results.getFirst().evidence().get("skipped"));
    }
    @Test void creativeBatchFencesFloorFilterAndForeignCellsBeforeReadsAndEffects() {
        CreativeWorld w=new CreativeWorld(){
            public String observeCheck(Action a){
                assertTrue(cell(a).y()>0);assertTrue(claimedBlock(cell(a)));return null;
            }
            public String block(Action a){assertTrue(cell(a).y()>0);return super.block(a);}
        };
        for(int x=0;x<3;x++)for(int y=0;y<3;y++)
            w.world.put(new AreaWork.Cell(x,y,0),x==1?"minecraft:stone":"minecraft:dirt");
        var args=new LinkedHashMap<String,Object>(box(2,2,0,0,0,0));
        args.put("floor_y",0);args.put("blocks",List.of("minecraft:dirt"));
        w.submit(action("mc.clear_area",args));w.tick(1);
        assertEquals(2,w.count);assertEquals("done",w.results.getFirst().status());
        var skipped=(List<?>)w.results.getFirst().evidence().get("skipped");
        assertEquals(2,skipped.stream().filter(s->((Map<?,?>)s).get("code").equals("filtered")).count());
        assertEquals(2,skipped.stream().filter(s->((Map<?,?>)s).get("code").equals("not_in_claim")).count());
        for(int x=0;x<3;x++)assertNotEquals("minecraft:air",w.world.get(new AreaWork.Cell(x,0,0)));
        for(int y=1;y<3;y++) {
            assertEquals("minecraft:stone",w.world.get(new AreaWork.Cell(1,y,0)));
            assertEquals("minecraft:dirt",w.world.get(new AreaWork.Cell(2,y,0)));
        }
    }
    @Test void claimRevokedAfterFirstCommitPreventsRemainingBatchReads() {
        CreativeWorld w=new CreativeWorld(){
            public Result commit(Action a,String old,BooleanSupplier active){
                Result r=super.commit(a,old,active);boundary=1;return r;
            }
        };
        for(int x=0;x<2;x++)w.world.put(new AreaWork.Cell(x,1,0),"minecraft:dirt");
        w.submit(action("mc.clear_area",box(0,1,0,1,1,0)));w.tick(1);
        assertEquals(1,w.count);assertEquals("done",w.results.getFirst().status());
        assertEquals(List.of(Map.of("pos",Map.of("x",1,"y",1,"z",0),"code","not_in_claim")),
            w.results.getFirst().evidence().get("skipped"));
    }
    @Test void protectionFailureKeepsConfirmedPrefixAndDoesNotAdvanceToThirdCell() {
        CreativeWorld w=new CreativeWorld(){
            public Result commit(Action a,String old,BooleanSupplier active){
                if(count==1)return new Result("failed","interrupted","protection refused",Map.of());
                return super.commit(a,old,active);
            }
        };
        w.boundary=4;
        for(int x=0;x<3;x++)w.world.put(new AreaWork.Cell(x,1,0),"minecraft:dirt");
        w.submit(action("mc.clear_area",box(0,1,0,2,1,0)));w.tick(1);
        assertEquals(1,w.count);assertEquals("failed",w.results.getFirst().status());
        assertEquals(1,w.results.getFirst().evidence().get("completed"));
        assertEquals("minecraft:dirt",w.world.get(new AreaWork.Cell(2,1,0)));
    }
    @Test void inactiveCallbackCannotCommitCreativeCell() {
        for(boolean slow:List.of(false,true)) {
            CreativeWorld w=new CreativeWorld();w.slow=slow;w.kill=!slow;
            w.world.put(new AreaWork.Cell(0,1,0),"minecraft:dirt");
            w.submit(action("mc.clear_area",box(0,1,0,0,1,0)));w.tick(1);
            assertEquals(0,w.count);assertEquals(slow?"deadline":"killed",w.results.getFirst().code());
        }
    }
    @Test void creativePolicyDoesNotAccelerateCollectFillOrSingleDig() {
        for(String op:List.of("mc.collect","mc.fill_area","mc.dig")) {
            CreativeWorld w=new CreativeWorld(){
                public Map<String,Object> query(String what){return Map.of("blocks",List.of(
                    Map.of("pos",Map.of("x",0,"y",1,"z",0),"block","minecraft:dirt")));}
            };
            Map<String,Object> args;
            if(op.equals("mc.collect"))args=Map.of("block","minecraft:dirt","count",1);
            else if(op.equals("mc.dig"))args=Map.of("x",0,"y",1,"z",0);
            else {args=new LinkedHashMap<>(box(0,1,0,0,1,0));args.put("block","minecraft:dirt");}
            if(!op.equals("mc.fill_area"))w.world.put(new AreaWork.Cell(0,1,0),"minecraft:dirt");
            w.submit(action(op,args));w.tick(1);assertEquals(0,w.count,op);
            w.tick(op.equals("mc.fill_area")?1:2);assertEquals(1,w.count,op);
        }
    }
    @Test void clearKeepsEveryLayerOutsideInBeforeNextLayer() {
        CreativeWorld w=new CreativeWorld();w.boundary=10;
        for(int x=0;x<5;x++)for(int z=0;z<5;z++)for(int y=1;y<=2;y++)
            w.world.put(new AreaWork.Cell(x,y,z),"minecraft:dirt");
        w.submit(new Action("rings","mc.clear_area","h_one",10,box(0,1,0,4,2,4)));w.tick(7);
        assertEquals(50,w.count);
        int previousY=2,previousDepth=0;
        for(AreaWork.Cell c:w.commits) {
            assertTrue(c.y()<=previousY);
            if(c.y()!=previousY)previousDepth=0;
            int depth=Math.min(Math.min(c.x(),4-c.x()),Math.min(c.z(),4-c.z()));
            assertTrue(depth>=previousDepth,"outer rings must clear before occluded interiors");
            previousY=c.y();previousDepth=depth;
        }
    }
    @Test void drainsTwoThousandAirCellsInOneTickWithoutQuadraticClaimScans() {
        CreativeWorld airWorld=new CreativeWorld(){
            @Override public int maxAreaCells(){return 2000;}
            @Override public boolean clearAir(Action a){return true;}
        };
        airWorld.boundary=2000;
        airWorld.submit(action("mc.clear_area",box(0,1,0,1999,1,0)));
        airWorld.tick(1);
        assertEquals(1,airWorld.results.size());
        assertEquals("area_cleared",airWorld.results.getFirst().code());
        assertEquals(2000,((List<?>)airWorld.results.getFirst().evidence().get("skipped")).size());

        int[] claimChecks={0};
        CreativeWorld unclaimed=new CreativeWorld(){
            @Override public int maxAreaCells(){return 2000;}
            @Override public boolean claimedBlock(AreaWork.Cell c){claimChecks[0]++;return false;}
        };
        unclaimed.submit(action("mc.clear_area",box(0,1,0,1999,1,0)));
        unclaimed.tick(1);
        assertEquals(0,unclaimed.results.size());
        assertTrue(claimChecks[0]<150_000,"unclaimed layer scans must stay bounded at fastLimit=64, got "+claimChecks[0]);
    }
    /** Records the naturalOnly flag carried by every dig primitive the clear issues. */
    static class FlagWorld extends CreativeWorld {
        final boolean creative; final List<Boolean> flags=new ArrayList<>();
        FlagWorld(boolean creative){this.creative=creative;}
        public boolean creativeClear(){return creative;}
        public String check(Action a,String old){
            if(a.op().equals("mc.dig"))flags.add(Boolean.TRUE.equals(a.args().get("naturalOnly")));
            return super.check(a,old);
        }
    }
    @Test void creativeBlocksFilteredClearDemolishesCraftedBlocksButEveryOtherShapeStaysNaturalOnly() {
        record Case(boolean creative,Object blocks,boolean crafted){}
        for(Case c:List.of(new Case(true,List.of("minecraft:oak_planks","minecraft:oak_log"),true),
                new Case(false,List.of("minecraft:oak_planks","minecraft:oak_log"),false),
                new Case(true,null,false),new Case(true,List.of(),false))) {
            FlagWorld w=new FlagWorld(c.creative());w.boundary=100;
            w.world.put(new AreaWork.Cell(0,1,0),"minecraft:oak_planks");
            w.world.put(new AreaWork.Cell(1,1,0),"minecraft:oak_log");
            var args=new LinkedHashMap<String,Object>(box(0,1,0,1,1,0));
            if(c.blocks()!=null)args.put("blocks",c.blocks());
            w.submit(action("mc.clear_area",args));w.tick(3);
            // An empty filter matches nothing, so it may issue no digs; any dig must stay natural-only.
            if(!(c.blocks() instanceof List<?> l && l.isEmpty()))assertFalse(w.flags.isEmpty(),c.toString());
            assertTrue(w.flags.stream().allMatch(f->f==!c.crafted()),c.toString()+w.flags);
        }
    }
    @Test void includeCraftedOptsCreativeClearIntoCraftedBlocksOnlyWhenTrueAndCreative() {
        record Case(boolean creative,Object flag,boolean crafted){}
        for(Case c:List.of(new Case(true,true,true),new Case(true,false,false),new Case(true,"true",false),
                new Case(false,true,false))) {
            FlagWorld w=new FlagWorld(c.creative());w.boundary=100;
            w.world.put(new AreaWork.Cell(0,1,0),"minecraft:oak_planks");
            var args=new LinkedHashMap<String,Object>(box(0,1,0,0,1,0));args.put("include_crafted",c.flag());
            w.submit(action("mc.clear_area",args));w.tick(3);
            assertFalse(w.flags.isEmpty(),c.toString());
            assertTrue(w.flags.stream().allMatch(f->f==!c.crafted()),c.toString()+w.flags);
        }
    }
    @Test void areaPrimitivesAreMarkedSoDoorAndBedCompanionsNeverExpandInsideAreas() {
        List<Object> marks=new ArrayList<>();
        CreativeWorld w=new CreativeWorld(){
            @Override public String check(Action a,String old){marks.add(a.args().get("areaPrimitive"));return super.check(a,old);}
        };w.boundary=100;
        w.world.put(new AreaWork.Cell(0,1,0),"minecraft:oak_planks");
        w.submit(action("mc.clear_area",box(0,1,0,1,1,0)));w.tick(3);
        var fill=new LinkedHashMap<String,Object>(box(0,2,0,0,2,0));fill.put("block","minecraft:dirt");
        w.submit(action("mc.fill_area",fill));w.tick(3);
        assertFalse(marks.isEmpty());assertTrue(marks.stream().allMatch(Boolean.TRUE::equals),marks.toString());
    }
}
