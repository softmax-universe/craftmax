package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class BlockWorkTest {
    static class World implements BodyPort, BlockWork.Port {
        long now; int changes, count; String block="minecraft:dirt", denied; float crack;
        TaskRunner runner=new TaskRunner(this,()->now,(id,pos)->fail("blocks cannot emit stuck"));
        List<Result> results=new ArrayList<>();
        public Vec3 position(){return new Vec3(0,80,0);}
        public void move(Vec3 to){fail("block task cannot move");}
        public boolean blocked(Vec3 to){return false;}
        public String ownerId(){return "p_owner";}
        public Vec3 ownerPosition(){return new Vec3(0,80,0);}
        public boolean canRoam(Vec3 to){return true;}
        public BlockWork.Port blocks(){return this;}
        public String check(Action a,String original){
            if(denied!=null)return denied;
            if(original!=null && !block.equals(original))return "target_changed";
            return null;
        }
        public String block(Action a){assertNull(denied,"must gate before reading target");return block;}
        public long breakMillis(Action a){return 750;}
        public void progress(Action a,float f){crack=f;}
        public Result commit(Action a,String original,java.util.function.BooleanSupplier active){
            if(!active.getAsBoolean() || check(a,original)!=null)return new Result("failed","interrupted","",Map.of());
            changes++; boolean dig=a.op().equals("mc.dig"); block=dig?"minecraft:air":"minecraft:dirt";count+=dig?1:-1;
            return new Result("done",dig?"broken":"placed","",Map.of());
        }
        public Map<String,Object> query(String what){return Map.of("what",what,"inventory",List.of());}
        void submit(String id,String op,int deadline){runner.submit(new Action(id,op,"h_one",deadline,op.equals("mc.query") ? Map.of("what","inventory") : Map.of("x",1,"y",80,"z",0)),results::add);}
        void tick(long time){now=time;runner.tick();}
    }
    @Test void digUsesMonotonicHardnessTimeAndCommitsExactlyOnce(){
        World w=new World();w.submit("dig","mc.dig",10);w.tick(500);
        assertTrue(w.results.isEmpty());assertTrue(w.crack>0);assertEquals(0,w.changes);
        w.tick(749);assertTrue(w.results.isEmpty());w.tick(750);w.tick(10000);
        assertEquals(1,w.changes);assertEquals(1,w.count);assertEquals(0,w.crack);
        assertEquals("broken",w.results.getFirst().code());assertNull(w.runner.activeId());
    }
    @Test void placeTakesOneTickAndSharesMovementBusySlot(){
        World w=new World();w.block="minecraft:air";w.count=1;w.submit("place","mc.place",10);
        w.submit("move","mc.goto",10);assertEquals("busy",w.results.getFirst().code());
        assertEquals(0,w.changes);w.tick(50);assertEquals(1,w.changes);assertEquals(0,w.count);
        assertEquals("placed",w.results.getLast().code());
    }
    @Test void rulesGateBeforeSnapshotOrTimingAndPreserveTheWorld(){
        for(String gate:List.of("not_in_claim","out_of_reach","inventory_full","no_item","occupied","no_support","unbreakable","target_changed")){
            World w=new World();w.denied=gate;w.submit("dig","mc.dig",10);w.tick(2000);
            assertEquals(gate,w.results.getFirst().code());assertEquals("rejected",w.results.getFirst().status());assertEquals(0,w.changes);
        }
    }
    @Test void changingTargetOrLosingClaimReachOrCapacityInterruptsWithoutMutation(){
        for(String gate:List.of("not_in_claim","out_of_reach","inventory_full","no_owner_online")){
            World w=new World();w.submit("dig","mc.dig",10);w.denied=gate;w.tick(800);
            assertEquals("interrupted",w.results.getFirst().code());assertEquals(0,w.changes);assertEquals(0,w.crack);
        }
        World w=new World();w.submit("dig","mc.dig",10);w.block="minecraft:gold_block";w.tick(800);
        assertEquals("interrupted",w.results.getFirst().code());assertEquals("minecraft:gold_block",w.block);assertEquals(0,w.count);
    }
    @Test void stopDisconnectAndDeadlineClearCracksAndCannotCommitLater(){
        for(String reason:List.of("stopped","disconnected","killed","body_gone")){
            World w=new World();w.submit("dig","mc.dig",10);w.tick(500);w.runner.cancel(reason);w.tick(20000);
            assertEquals(1,w.results.size());assertEquals(reason,w.results.getFirst().code());assertEquals(0,w.crack);assertEquals(0,w.changes);
        }
        World w=new World(){public long breakMillis(Action a){return 11250;}};
        w.submit("dig","mc.dig",1);w.tick(999);w.tick(1000);w.tick(20000);
        assertEquals("timed_out",w.results.getFirst().status());assertEquals(0,w.changes);assertEquals(0,w.crack);
    }
    @Test void instantQueryDoesNotReplaceOrAccelerateTheTask(){
        World w=new World();w.submit("dig","mc.dig",10);w.submit("q","mc.query",10);
        assertEquals("queried",w.results.getFirst().code());assertEquals("dig",w.runner.activeId());assertEquals(0,w.changes);
        w.tick(750);assertEquals(1,w.changes);assertEquals(2,w.results.size());
    }
    @Test void reentrantProtectionCancellationFencesMutationAndCannotCompleteTwice(){
        World w=new World(){
            public Result commit(Action a,String original,java.util.function.BooleanSupplier active){
                runner.cancel("body_gone"); // synchronous Paper listener dismisses the helper
                return super.commit(a,original,active);
            }
        };
        Session s=new Session(w.runner::submit);List<Result> results=new ArrayList<>();
        s.submit(new Action("dig","mc.dig","h_one",10,Map.of("x",1,"y",80,"z",0)),results::add);
        w.tick(750);w.tick(2000);
        assertEquals(1,results.size());assertEquals("body_gone",results.getFirst().code());
        assertEquals(0,w.changes);assertEquals(0,w.count);assertEquals("minecraft:dirt",w.block);
        assertNull(w.runner.activeId());
    }
    @Test void slowProtectionCallbackCannotCommitPastDeadline(){
        World w=new World(){
            public Result commit(Action a,String original,java.util.function.BooleanSupplier active){
                now=20000; // listener stalls the server thread past the monotonic deadline
                return super.commit(a,original,active);
            }
        };
        w.submit("dig","mc.dig",10);w.tick(750);
        assertEquals("timed_out",w.results.getFirst().status());assertEquals(0,w.changes);
    }
    @Test void sessionIdempotencyAlsoFencesBlockCommits(){
        World w=new World();List<Result> results=new ArrayList<>();
        ActionHandler handler=(a,done)->w.runner.submit(a,done);
        Session session=new Session(handler);
        Action a=new Action("once","mc.dig","h_one",10,Map.of("x",1,"y",80,"z",0));
        session.submit(a,results::add);session.submit(a,results::add);w.tick(750);session.submit(a,results::add);
        assertEquals(1,w.changes);assertEquals(2,results.size());assertEquals(results.getFirst(),results.getLast());
    }
}
