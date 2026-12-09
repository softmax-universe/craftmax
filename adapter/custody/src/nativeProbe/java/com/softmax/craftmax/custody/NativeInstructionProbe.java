package com.softmax.craftmax.custody;

import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** TEST-only lifecycle over already-bound partial native PDC storage. This is
 * not a complete helper binder, production ledger or adapter native commit. */
final class NativeInstructionProbe {
    private NativeInstructionProbe() {}
    static List<String> run(CustodyLedger ledger, Resource resource, Object helper,
                            WriterCheck writer, Runnable nativeCommit, Runnable foreignIdentical) throws Exception {
        List<String> observations = new ArrayList<>();
        CustodySession first = null, next = null;
        // The fixture's exact PDC native path has already executed. Sample this
        // bounded lifecycle at quiescence, never by refreshing either receipt.
        // Native writer provenance still checks EVERY attempted PDC store.
        synchronized (ledger) {
            ledger.bindingStamp(); // refusal before ANY registration/mutation
            try {
                first = open(ledger,resource,helper,writer);
                Receipt original = first.expected();
                SessionBindings.install(helper,first);
                require(first.resume(original),"original native observation refused");
                observations.add("original-held generation="+original.leaseGeneration());
                first.close();
                require(MonitorRuntime.session(helper)==first && !first.resume(original),"terminal gap lost its closed mapping");
                observations.add("terminal-gap-denied");
                next = open(ledger,resource,helper,writer); Receipt fresh = next.expected();
                require(fresh.leaseGeneration()>original.leaseGeneration(),"lease generation did not advance");
                require(fresh.resources().getFirst().generation()>original.resources().getFirst().generation(),"resource generation did not advance");
                SessionBindings.advanceInstruction(helper,first,next);
                require(MonitorRuntime.session(helper)==next && next.resume(fresh),"fresh instruction unavailable");
                observations.add("fresh-generation-held generation="+fresh.leaseGeneration());
                require(!first.resume(original) && !first.resume(fresh) && !next.resume(original),"old observation refreshed");
                try {
                    first.commit(original,()->{ throw new AssertionError("old native mutation ran"); });
                    throw new AssertionError("old instruction committed");
                } catch (IllegalStateException expected) { }
                observations.add("old-commit-denied");
                Receipt committed = next.commit(fresh,nativeCommit);
                require(next.resume(committed) && !next.resume(fresh) && committed.helperWrites()>fresh.helperWrites(),"native successor commit did not consume receipt");
                observations.add("actual-pdc-commit-held sequence="+committed.sequence());
                foreignIdentical.run();
                require(!next.resume(committed) && !ledger.validate(committed),"equal native foreign write preserved authority");
                require(next.expected()==committed,"foreign write refreshed successor observation");
                observations.add("foreign-identical-lost");
                return List.copyOf(observations);
            } finally {
                if (first!=null) first.close();
                if (next!=null) next.close();
            }
        }
    }
    private static CustodySession open(CustodyLedger ledger, Resource resource, Object helper, WriterCheck writer) {
        Lease lease = ledger.acquire("test-native-instruction",List.of(resource));
        try { return new CustodySession(helper,ledger,lease,List.of(resource),writer); }
        catch (RuntimeException|Error failure) { ledger.release(lease); throw failure; }
    }
    private static void require(boolean valid,String reason) { if(!valid) throw new AssertionError(reason); }
}
