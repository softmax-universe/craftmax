package com.softmax.craftmax.custody;

import java.util.function.Supplier;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** TEST-only atomic admission of partial equipment/PDC storage. This exercises
 * the actual session registry/adapter consumer, not production binder coverage. */
final class NativeEquipmentTransactionProbe {
    private NativeEquipmentTransactionProbe() {}
    static String run(CustodyLedger ledger,WriteBoundary boundary,Object helper,
                      Supplier<BindingPlan> plan,WriterCheck writer,Runnable transaction) {
        CustodyAdmission admission=new CustodyAdmission(ledger,boundary);
        CustodySession session=admission.beginFirst(helper,()->new CustodyAdmission.Resolved(plan.get(),writer));
        Receipt original=session.expected();
        try {
            require(MonitorRuntime.session(helper)==session && session.resume(original),"original registry session unavailable");
            transaction.run();
            Receipt current=session.expected();
            require(session.resume(current) && !session.resume(original) && !session.resume(null),"adapter did not consume original receipt");
            require(current.sequence()>original.sequence() && current.helperWrites()>original.helperWrites(),"no native helper write recorded");
            return "state=HELD oldValid=true sequence="+current.sequence()+" helperWrites="+current.helperWrites();
        } finally {
            admission.close(helper);
            require(MonitorRuntime.session(helper)==session && !session.resume(session.expected()),"terminal mapping lost or usable after close");
        }
    }
    private static void require(boolean valid,String reason) { if(!valid) throw new AssertionError(reason); }
}
