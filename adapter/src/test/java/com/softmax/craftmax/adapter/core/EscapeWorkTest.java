package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;
import com.softmax.craftmax.adapter.core.EscapeWork.Cell;
import com.softmax.craftmax.adapter.core.EscapeWork.Seen;

class EscapeWorkTest {
    static final Seen AIR=new Seen("minecraft:air",false,true,true,false);
    static final Seen STONE=new Seen("minecraft:stone",true,true,false,false);
    static final Seen LAVA=new Seen("minecraft:lava",false,false,true,true);
    static final Seen FLOW=new Seen("minecraft:lava",false,false,true,false);
    class World extends TaskRunnerTest.World implements EscapeWork.Port,SurvivalWork.Port,BlockWork.Port {
        boolean enabled=true,safe=true,sky,allowStep=true;
        int reads,effects,positionReads,commits;
        Runnable callback=()->{};
        Map<Cell,Seen> cells=new HashMap<>();
        List<Cell> sealed=new ArrayList<>();
        World() {pos=new Vec3(.5,80,.5);}
        public Vec3 position() {positionReads++;return super.position();}
        public SurvivalWork.Port survival() {return this;}
        public BlockWork.Port blocks() {return this;}
        public boolean enabled(String op) {return enabled;}
        public EscapeWork.Port escapes() {return this;}
        public Seen see(Cell c,BooleanSupplier active) {if(!active.getAsBoolean())return null;reads++;return cells.getOrDefault(c,c.y()<80?STONE:AIR);}
        public boolean sky(Cell c,BooleanSupplier active) {return sky;}
        public Vec3 threat(BooleanSupplier active) {return new Vec3(-5,80,.5);}
        public boolean step(Cell from,Cell to,BooleanSupplier active) {callback.run();if(!active.getAsBoolean()||!allowStep)return false;pos=to.feet();effects++;return true;}
        public boolean safeDig(Cell c,BooleanSupplier active) {return active.getAsBoolean()&&safe;}
        public Result seal(Cell c,String liquid,String block,BooleanSupplier active) {callback.run();if(!active.getAsBoolean())return null;sealed.add(c);cells.put(c,STONE);effects++;return new Result("done","sealed","",Map.of("changed",1));}
        public String check(Action a,String original) {return null;}
        public String block(Action a) {return "minecraft:stone";}
        public long breakMillis(Action a) {return 100;}
        public void progress(Action a,float f) {}
        public Result commit(Action a,String original,BooleanSupplier active) {callback.run();if(!active.getAsBoolean())return null;cells.put(new Cell(((Number)a.args().get("x")).intValue(),((Number)a.args().get("y")).intValue(),((Number)a.args().get("z")).intValue()),AIR);effects++;commits++;return new Result("done","broken","",Map.of());}
        public Result commit(Action a,BooleanSupplier active) {throw new AssertionError("hazards must use dedicated work");}
        public boolean found(Action a,BooleanSupplier active) {return false;}
        public Map<String,Object> query(String what) {throw new AssertionError("no query");}
    }
    World world=new World();long now;
    List<Result> results=new ArrayList<>();
    TaskRunner runner=new TaskRunner(world,()->now,(id,p)->{});
    Action act(String op,Map<String,Object> args) {return new Action(op,op,"h_1",10,args);}
    void tick() {now+=50;runner.tick();}
    @Test void disabledDispatchHasZeroWorldOrPositionReadsAndNoSlot() {
        world.enabled=false;
        for(String op:EscapeWork.OPS) runner.submit(act(op,Map.of()),results::add);
        assertEquals(2,results.size());assertTrue(results.stream().allMatch(r->r.status().equals("rejected")&&r.code().equals("unsupported")));
        assertEquals(0,world.reads);assertEquals(0,world.positionReads);assertEquals(0,world.effects);assertNull(runner.activeId());
    }
    @Test void fleeMeasuresActualSubBlockOriginInsteadOfRoundedCellDistance() {
        world.pos=new Vec3(.9,80,.5);Vec3 start=world.pos;
        runner.submit(act("mc.flee",Map.of("dist",3,"from",Map.of("x",-5,"y",80,"z",0))),results::add);
        for(int i=0;i<12&&runner.activeId()!=null;i++)tick();
        assertEquals("fled",results.getLast().code());assertTrue(world.pos.distance(start)>=3);
    }
    @Test void stairStoneBudgetNeverExceedsSixAndWalkNeverDigs() {
        for(int x=1;x<=5;x++) for(int dy=-1;dy<=1;dy++) world.cells.put(new Cell(x,80+x+dy,0),STONE);
        runner.submit(act("mc.to_surface",Map.of("strategy","walk")),results::add);tick();
        assertEquals("no_exit",results.getLast().code());assertEquals(0,world.commits);
        runner.submit(act("mc.to_surface",Map.of("strategy","stair")),results::add);
        for(int i=0;i<120&&runner.activeId()!=null;i++) tick();
        assertEquals("no_exit",results.getLast().code());assertEquals(6,world.commits);
        assertEquals(6,results.getLast().evidence().get("broken"));
    }
    @Test void onlyObservedSkyCompletesSurfaceAndRevocationStopsMovement() {
        world.sky=true;runner.submit(act("mc.to_surface",Map.of()),results::add);tick();assertEquals("surfaced",results.getLast().code());
        world.callback=()->runner.cancel("authority_revoked");runner.submit(act("mc.flee",Map.of("dist",2)),results::add);tick();assertEquals("authority_revoked",results.getLast().code());assertEquals(0,world.effects);
    }
}