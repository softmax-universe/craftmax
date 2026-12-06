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
