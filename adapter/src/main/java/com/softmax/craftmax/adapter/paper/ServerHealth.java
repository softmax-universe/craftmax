package com.softmax.craftmax.adapter.paper;

import java.util.function.DoubleSupplier;
import java.util.function.LongSupplier;

/** Reference Paper tick sampler; called every 100 ticks (~5 seconds at 20 TPS).
 * Lag delays publication rather than inventing wall-time tick measurements. */
final class ServerHealth {
    @FunctionalInterface interface Sink { void accept(double tps, double mspt, long at); }
    private final DoubleSupplier tps, mspt;
    private final LongSupplier clock;
    private final Sink sink;
    ServerHealth(DoubleSupplier tps, DoubleSupplier mspt, LongSupplier clock, Sink sink) {
        this.tps = tps; this.mspt = mspt; this.clock = clock; this.sink = sink;
    }
    void sample() {
        double rate = tps.getAsDouble(), time = mspt.getAsDouble();
        long at = clock.getAsLong();
        if (Double.isFinite(rate) && Double.isFinite(time) && rate >= 0 && time >= 0 && at >= 0)
            sink.accept(Math.min(20, rate), time, at);
    }
}
