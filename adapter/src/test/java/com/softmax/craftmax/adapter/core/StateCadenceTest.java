package com.softmax.craftmax.adapter.core;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.*;

class StateCadenceTest {
    @Test void slowSnapshotCannotConsumeTheOnePerSecondPublicationInterval() {
        AtomicLong clock=new AtomicLong(); StateCadence gate=new StateCadence(clock::get);
        List<Long> sent=new ArrayList<>();
        assertTrue(gate.publish(1,()-> {clock.addAndGet(250_000_000);sent.add(clock.get());}));
        clock.set(1_000_000_000);assertFalse(gate.publish(1,()->fail("too early after slow snapshot")));
        clock.set(1_249_999_999);assertFalse(gate.publish(1,()->fail("one ns early")));
        clock.set(1_250_000_000);assertTrue(gate.publish(1,()-> {clock.addAndGet(20_000_000);sent.add(clock.get());}));
        assertTrue(sent.get(1)-sent.get(0)>=1_000_000_000);
    }
    @Test void variableCostsKeepDefaultCadenceAndResetAllowsANewSession() {
        AtomicLong clock=new AtomicLong(-5_000_000_000L); StateCadence gate=new StateCadence(clock::get);
        List<Long> sent=new ArrayList<>();
        for(int i=0;i<500;i++) {
            final int cost=i%7;
            gate.publish(20,()-> {clock.addAndGet(cost*10_000_000L);sent.add(clock.get());});
            clock.addAndGet(1_000_000);
        }
        assertTrue(sent.size()>2);
        for(int i=1;i<sent.size();i++)assertTrue(sent.get(i)-sent.get(i-1)>=50_000_000);
        clock.set(sent.get(sent.size()-1)+49_999_999);assertFalse(gate.publish(20,()->fail("early")));gate.reset();assertTrue(gate.publish(20,()->{}));
    }
}
