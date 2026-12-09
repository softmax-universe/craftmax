package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.function.*;
import org.junit.jupiter.api.Test;

class ContainerWorkTest {
    long now;
    int commits, mutations;
    String gate;
    Runnable callback=()->{};
    final List<Result> results=new ArrayList<>();
    final BodyPort body=new TaskRunnerTest.World() {
        public ContainerWork.Port containers() { return new ContainerWork.Port() {
            public String check(Action a) { return gate; }
            public Result commit(Action a,BooleanSupplier active) {
                commits++; callback.run();
                if (!active.getAsBoolean()) return new Result("failed","interrupted","",Map.of());
                if (gate!=null) return Result.rejected(gate,"");
                mutations++; return new Result("done","taken","",Map.of("item","minecraft:dirt","count",1,"held",Map.of("item","minecraft:dirt","count",1)));
            }
        }; }
    };
    final TaskRunner runner=new TaskRunner(body,()->now,(id,pos)->{});
    Action action(String op) { return new Action(op,op,"h_1",1,Map.of()); }
    @Test void fourOpsGateBeforeCommitAndShareTheTaskSlot() {
        for(String op:List.of("mc.take","mc.store","mc.give","mc.view_container","mc.pickup")) {
            gate="not_in_claim";runner.submit(action(op),results::add);assertEquals("not_in_claim",results.getLast().code());assertEquals(0,commits);
            gate=null;runner.submit(action(op),results::add);assertEquals(op,runner.activeId());
            runner.submit(action("mc.pickup"),results::add);assertEquals("busy",results.getLast().code());
            runner.tick();assertNull(runner.activeId());assertEquals("done",results.getLast().status());
            commits=0;
        }
    }
    @Test void stopDeadlineDisconnectAndKillCannotCommitLater() {
        for(String why:List.of("stopped","disconnected","killed","body_gone")) {
            runner.submit(action("mc.give"),results::add);runner.cancel(why);runner.tick();
            assertEquals("cancelled",results.getLast().status());assertEquals(why,results.getLast().code());
        }
        runner.submit(action("mc.take"),results::add);now=1000;runner.tick();assertEquals("timed_out",results.getLast().status());assertEquals(0,mutations);
    }
    @Test void reentrantProtectionCancellationAndSlowCallbackFenceCommitAndResult() {
        runner.submit(action("mc.give"),results::add);callback=()->runner.cancel("killed");runner.tick();
        assertEquals(1,results.size());assertEquals("cancelled",results.getLast().status());assertEquals(0,mutations);
        callback=()->now=2000;runner.submit(action("mc.give"),results::add);runner.tick();
        assertEquals(2,results.size());assertEquals("timed_out",results.getLast().status());assertEquals(0,mutations);
    }
    @Test void sessionDuplicateIdsCannotTransferTwice() {
        Session session=new Session(runner::submit);Action a=action("mc.give");
        session.submit(a,results::add);session.submit(a,results::add);runner.tick();session.submit(a,results::add);runner.tick();
        assertEquals(1,mutations);assertEquals(2,results.size());assertEquals(results.getFirst(),results.getLast());
    }
}
