package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/** Causal TEST scheduling controls; no Paper or production admission. */
public final class ProbeCommitCheck {
    static CustodyLedger ledger;
    static Object field(String name) throws Exception {
        Field f=NativeProbeSupport.class.getDeclaredField(name); f.setAccessible(true); return f.get(null);
    }
    static void check(boolean condition,String message) { if(!condition)throw new AssertionError(message); }
    static CustodyLedger.Receipt arm() throws Exception {
        NativeProbeSupport.disarm(); NativeProbeSupport.arm(); return (CustodyLedger.Receipt)field("old");
    }
    static List<CustodyLedger.Resource> resources(CustodyLedger.Receipt expected) {
        return expected.resources().stream().map(CustodyLedger.Version::resource).toList();
    }
    static void denied(CustodyLedger.Receipt expected, AtomicInteger mutations) throws Exception {
        try {
            NativeProbeSupport.commitAtQuiescence(expected,resources(expected),()->true,mutations::incrementAndGet);
            throw new AssertionError("unavailable receipt entered setter");
        } catch(IllegalStateException refused) {
            check(refused.getMessage().equals("test helper original receipt unavailable"),"wrong refusal: "+refused);
        }
        check(mutations.get()==0,"setter executed before refusal");
        check(field("old")==expected,"refusal refreshed original receipt");
    }
    public static void main(String[] args) throws Exception {
        NativeProbeSupport.arm(); ledger=(CustodyLedger)field("LEDGER");
        var expected=arm(); AtomicInteger mutations=new AtomicInteger();
        CountDownLatch pending=new CountDownLatch(1); Thread owner=Thread.currentThread();
        FutureTask<Void> unrelated=new FutureTask<>(()->{
            try(var write=ledger.beginWrite(List.of(),"causal unrelated in-flight")) {
                pending.countDown(); long deadline=System.nanoTime()+1_000_000_000L;
                while(Arrays.stream(owner.getStackTrace()).noneMatch(f->f.getClassName().equals(NativeProbeSupport.class.getName())
                        && f.getMethodName().equals("commitAtQuiescence"))) {
                    if(System.nanoTime()>=deadline)throw new AssertionError("helper did not enter scheduling");
                    Thread.yield();
                }
                check(mutations.get()==0,"setter entered during pending write");
            }
            return null;
        });
        new Thread(unrelated).start(); check(pending.await(1,TimeUnit.SECONDS),"unrelated writer did not enter");
        NativeProbeSupport.commitAtQuiescence(expected,resources(expected),()->true,mutations::incrementAndGet);
        unrelated.get(1,TimeUnit.SECONDS); check(mutations.get()==1,"setter did not run exactly once");
        check(field("old")==expected && !ledger.validate(expected),"commit refreshed or retained consumed receipt");
        System.out.println("PASS helper-entry-transient-original-once");

        mutations.set(0); denied(expected,mutations);
        System.out.println("PASS helper-entry-stale-sequence-denied");
        expected=arm(); mutations.set(0);
        try(var write=ledger.beginWrite(resources(expected),"foreign loss before entry")) { denied(expected,mutations); }
        System.out.println("PASS helper-entry-loss-denied");
        expected=arm(); mutations.set(0);
        try(var write=ledger.beginWrite(List.of(),"persistent unrelated contention")) { denied(expected,mutations); }
        check(ledger.validate(expected),"deadline changed original receipt");
        System.out.println("PASS helper-entry-contention-deadline");
        expected=arm(); mutations.set(0);
        try {
            NativeProbeSupport.commitAtQuiescence(expected,resources(expected),()->true,()->{
                mutations.incrementAndGet(); throw new IllegalStateException("native failed once");
            });
            throw new AssertionError("setter failure swallowed");
        } catch(IllegalStateException failure) { check(failure.getMessage().equals("native failed once"),"wrong setter failure"); }
        check(mutations.get()==1,"setter failure retried");
        check(((CustodyLedger.Receipt)ledger.receipt((CustodyLedger.Lease)field("lease"))).state()==CustodyLedger.State.LOST,"setter failure retained custody");
        System.out.println("PASS helper-entry-setter-failure-never-retried");
        NativeProbeSupport.disarm();
    }
}
