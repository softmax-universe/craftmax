package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import java.util.function.Consumer;

/** Bind already-admitted work to its original observation before the first tick.
 * This does NOT associate delayed transport arrivals with an instruction: the
 * production binder must still refuse unassociated successor admission. */
final class HelperTaskCustody {
    private HelperTaskCustody() {}
    static void submit(HelperInventory inventory,TaskRunner runner,Action action,Consumer<Result> done) {
        // Stop must cancel even a lost lease. Queries and busy refusals must not
        // overwrite the executing task's observation or install another scope.
        if(action.op().equals("mc.stop") || action.op().equals("mc.query") || runner.activeId()!=null) {
            runner.submit(action,done);return;
        }
        CustodyTransaction original=inventory.beginTask();
        try {
            runner.submit(action,result->{
                // Release before invoking external completion code. Reentrant
                // submission may install a new scope; old callbacks cannot clear it.
                inventory.endTask(original);
                done.accept(result);
            },()->inventory.taskValid(original),()->inventory.endTask(original));
        } catch(RuntimeException | Error failure) {
            inventory.endTask(original);
            throw failure;
        }
    }
}
