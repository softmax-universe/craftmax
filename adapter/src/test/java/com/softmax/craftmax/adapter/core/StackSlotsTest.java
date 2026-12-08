package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class StackSlotsTest {
    record Stack(String material,String component,int count,int max) {}
    static final StackSlots.Items<Stack> ITEMS=new StackSlots.Items<>() {
        public boolean empty(Stack s) { return s==null || s.count()==0; }
        public boolean similar(Stack a,Stack b) { return a.material().equals(b.material()) && a.component().equals(b.component()); }
        public int count(Stack s) { return s.count(); }
        public int maximum(Stack s) { return s.max(); }
        public Stack amount(Stack s,int n) { return n==0?null:new Stack(s.material(),s.component(),n,s.max()); }
    };
    Stack dirt(int n) { return new Stack("dirt","plain",n,64); }
    int total(Stack[] slots) { return Arrays.stream(slots).filter(Objects::nonNull).mapToInt(Stack::count).sum(); }
    @Test void givePreservesEachComponentAndInputsAndAllowsPartialProgress() {
        Stack named = new Stack("dirt", "named", 10, 16);
        Stack[] from = {named, dirt(60)}, to = {new Stack("dirt", "named", 15, 16), dirt(63)};
        var plan = StackSlots.transfer(from, to, 64, s -> s.material().equals("dirt"), ITEMS);
        assertEquals(2, plan.given());
        assertEquals(new Stack("dirt", "named", 9, 16), plan.source()[0]);
        assertEquals(dirt(59), plan.source()[1]);
        assertEquals(16, plan.destination()[0].count());
        assertEquals(dirt(64), plan.destination()[1]);
        assertEquals(named, from[0]); assertEquals(dirt(63), to[1]);
        assertEquals(total(from) + total(to), total(plan.source()) + total(plan.destination()));
    }
    @Test void giveFullWrongItemAndInvalidCountNeverMutateInputs() {
        Stack[] from = {dirt(64)}, to = {dirt(64)};
        assertEquals(0, StackSlots.transfer(from,to,64,s -> true,ITEMS).given());
        assertEquals(0, StackSlots.transfer(from,new Stack[1],64,s -> false,ITEMS).given());
        for(int n : new int[]{0,65,-1}) assertThrows(IllegalArgumentException.class,
            () -> StackSlots.transfer(from,to,n,s -> true,ITEMS));
        assertEquals(dirt(64),from[0]); assertEquals(dirt(64),to[0]);
    }
    @Test void giveAcrossNineSlotsHonorsCountAndNonstackables() {
        Stack[] from = new Stack[9], to = new Stack[36];
        for(int i=0;i<9;i++) from[i]=new Stack("tool","name"+i,1,1);
        var plan=StackSlots.transfer(from,to,8,s -> true,ITEMS);
        assertEquals(8,plan.given()); assertEquals(1,total(plan.source()));
        for(int i=0;i<8;i++) assertEquals(from[i],plan.destination()[i]);
    }
    @Test void nineSlotsFillThenRefuseWithoutCreatingItems() {
        Stack[] slots=new Stack[9];
        for(int i=0;i<9;i++) assertEquals(64,StackSlots.receive(slots,dirt(64),64,ITEMS));
        assertEquals(576,total(slots)); assertEquals(0,StackSlots.receive(slots,dirt(1),1,ITEMS));
        assertEquals(64,StackSlots.remove(slots,dirt(1),64,ITEMS)); assertEquals(512,total(slots));
    }
    @Test void fillsPartialReserveBeforeEmptyHandAndCrossesSlotBoundary() {
        Stack[] slots={null,dirt(63),null};
        assertEquals(64,StackSlots.receive(slots,dirt(64),64,ITEMS));
        assertEquals(dirt(64),slots[1]); assertEquals(dirt(63),slots[0]); assertNull(slots[2]);
        assertEquals(64,StackSlots.remove(slots,dirt(1),64,ITEMS)); assertNull(slots[0]); assertEquals(dirt(63),slots[1]);
    }
    @Test void componentsNeverMergeOrChangeAndStackLimitsAreRespected() {
        Stack named=new Stack("dirt","named",10,16); Stack[] slots={named,null,null};
        assertEquals(20,StackSlots.receive(slots,new Stack("dirt","named",20,16),20,ITEMS));
        assertEquals(new Stack("dirt","named",16,16),slots[0]);
        assertEquals(new Stack("dirt","named",14,16),slots[1]);
        assertEquals(1,StackSlots.receive(slots,dirt(1),1,ITEMS)); assertEquals(dirt(1),slots[2]);
        assertEquals(1,StackSlots.remove(slots,dirt(1),64,ITEMS)); assertEquals(30,total(slots));
    }
    @Test void allayRemainsOneSlotAndProposalsDoNotChangeOriginalSnapshot() {
        Stack[] original={dirt(63)},proposal=original.clone();
        assertEquals(1,StackSlots.receive(proposal,dirt(64),64,ITEMS));
        assertEquals(dirt(63),original[0]); assertEquals(dirt(64),proposal[0]); assertFalse(Arrays.equals(original,proposal));
    }
}
