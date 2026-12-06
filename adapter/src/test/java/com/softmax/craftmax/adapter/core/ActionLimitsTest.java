package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;

class ActionLimitsTest {
    private Action action(String id, String body) { return new Action(id,"mc.stop",body,10,Map.of()); }
    @Test void rollingBoundaryConnectionAndBodyAreIndependent() {
        AtomicLong now = new AtomicLong(); ActionLimits limits = new ActionLimits(3,2,now::get);
        assertNull(limits.admit(action("1","h_a"))); assertNull(limits.admit(action("2","h_a")));
        assertEquals(1000L,limits.admit(action("3","h_a")).evidence().get("retry_after_ms"));
        assertNull(limits.admit(action("4","h_b")));
        now.set(999); assertEquals(1L,limits.admit(action("5","h_c")).evidence().get("retry_after_ms"));
        now.set(1000); assertNull(limits.admit(action("6","h_a")));
    }
    @Test void duplicateAcceptedAndRefusedIdsDoNotChargeOrExecuteAgain() {
        AtomicLong now=new AtomicLong(); ActionLimits limits=new ActionLimits(2,1,now::get);
        List<Action> changed=new ArrayList<>(); List<Result> replies=new ArrayList<>();
        Session s=new Session((a,done)-> {changed.add(a);done.accept(new Result("done","stopped","",Map.of("cancelled", "task")));},limits::admit);
        s.submit(action("1","h_a"),replies::add); s.submit(action("2","h_a"),replies::add);
        assertEquals("rate_limited",replies.get(1).code());
        now.set(1000);
        s.submit(action("2","h_a"),replies::add); assertEquals(replies.get(1),replies.get(2));
        s.submit(action("1","h_a"),replies::add); s.submit(action("3","h_a"),replies::add);
        assertEquals(2,changed.size()); assertEquals("done",replies.get(4).status());
    }
    @Test void pacedTenThousandAcrossOneHundredBodies() {
        AtomicLong now=new AtomicLong(); ActionLimits limits=new ActionLimits(200,20,now::get);
        for(int i=0;i<10000;i++) { now.set(i*10L); assertNull(limits.admit(action("a"+i,"h_"+(i%100)))); }
    }
}
