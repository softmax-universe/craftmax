package com.softmax.craftmax.custody;
import java.lang.reflect.*;
import java.util.*;
import java.util.concurrent.*;
public final class ProbeObservationCheck {
    static Object field(String name) throws Exception {
        Field f = NativeProbeSupport.class.getDeclaredField(name); f.setAccessible(true); return f.get(null);
    }
    static void check(boolean value, String message) { if (!value) throw new AssertionError(message); }
    static void sampling(Thread thread, FutureTask<String> result) throws Exception {
        long deadline=System.nanoTime()+1_000_000_000L;
        while (System.nanoTime()<deadline) {
            if (Arrays.stream(thread.getStackTrace()).anyMatch(f -> f.getClassName().equals(NativeProbeSupport.class.getName()) && f.getMethodName().equals("result"))) return;
            if (result.isDone()) throw new AssertionError("result returned before unrelated in-flight write closed: "+result.get());
            Thread.yield();
        }
        throw new AssertionError("result did not enter sampling");
    }
    public static void main(String[] args) throws Exception {
        NativeProbeSupport.arm();
        CustodyLedger ledger=(CustodyLedger)field("LEDGER");
        Object original=field("old");
        FutureTask<String> result=new FutureTask<>(NativeProbeSupport::result); Thread reader=new Thread(result,"observation-reader");
        try (var write=ledger.beginWrite(List.of(),"unrelated in-flight control")) {
            reader.start(); sampling(reader,result); check(!result.isDone(),"quiescent reporter returned early");
        }
        String held=result.get(1,TimeUnit.SECONDS);
        check(held.contains("state=HELD oldValid=true"),held); check(field("old")==original,"reporter refreshed original observation");
        System.out.println("PASS transient-inflight-preserves-original "+held);
        CustodyLedger.Lease lease=(CustodyLedger.Lease)field("lease");
        try (var write=ledger.beginWrite(ledger.receipt(lease).resources().stream().map(CustodyLedger.Version::resource).toList(),"foreign held resource")) {
            result=new FutureTask<>(NativeProbeSupport::result); reader=new Thread(result); reader.start();
            String lost=result.get(1,TimeUnit.SECONDS); check(lost.contains("state=LOST oldValid=false"),lost);
            System.out.println("PASS loss-reported-without-waiting-for-writer "+lost);
        }
        NativeProbeSupport.disarm(); NativeProbeSupport.arm();
        lease=(CustodyLedger.Lease)field("lease"); var old=(CustodyLedger.Receipt)field("old");
        ledger.helperWrite(lease,old,old.resources().stream().map(CustodyLedger.Version::resource).toList(),()->true,()->{});
        result=new FutureTask<>(NativeProbeSupport::result); new Thread(result).start();
        String stale=result.get(1,TimeUnit.SECONDS); check(stale.contains("state=HELD oldValid=false"),stale);
        check(field("old")==old,"reporter refreshed stale observation");
        System.out.println("PASS stale-sequence-not-refreshed "+stale);
        NativeProbeSupport.disarm(); NativeProbeSupport.arm(); original=field("old");
        try (var write=ledger.beginWrite(List.of(),"persistent in-flight control")) {
            result=new FutureTask<>(NativeProbeSupport::result); new Thread(result).start();
            String invalid=result.get(3,TimeUnit.SECONDS); check(invalid.contains("state=HELD oldValid=false"),invalid);
            check(field("old")==original,"deadline refreshed original observation");
            System.out.println("PASS bounded-contention-still-invalid "+invalid);
        }
        check(ledger.validate((CustodyLedger.Receipt)original),"original receipt not retained after unrelated writer closes");
        NativeProbeSupport.disarm();
    }
}