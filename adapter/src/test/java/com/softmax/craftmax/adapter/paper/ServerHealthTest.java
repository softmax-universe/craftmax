package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.Test;
import static org.mockito.Mockito.*;
import org.bukkit.Server;

class ServerHealthTest {
    @Test void syntheticTickDelayIsReportedNotHiddenByNominalTps() {
        Server paper = mock(Server.class);
        when(paper.getTPS()).thenReturn(new double[]{12.5, 18, 19});
        // Inject a 30ms execution delay over a 40ms synthetic baseline.
        when(paper.getAverageTickTime()).thenReturn(40.0 + 30.0);
        double[] observed = new double[3];
        var monotonic = new AtomicLong();
        var sampler = new ServerHealth(() -> paper.getTPS()[0], paper::getAverageTickTime,
            monotonic::get, () -> 1234L, (tps, mspt, at) -> { observed[0]=tps; observed[1]=mspt; observed[2]=at; });
        monotonic.set(5_000_000_000L);
        sampler.tick();
        assertEquals(12.5, observed[0]);
        assertTrue(observed[1] > 50);
        assertEquals(70, observed[1]);
        assertEquals(1234, observed[2]);
    }
    @Test void invalidSamplesAreOmittedAndPaperTpsIsCapped() {
        var monotonic = new AtomicLong();
        List<Double> rates = new ArrayList<>();
        var invalid = new ServerHealth(() -> Double.NaN, () -> 60, monotonic::get, () -> 1,
            (t, m, a) -> rates.add(t));
        var capped = new ServerHealth(() -> 20.1, () -> 0, monotonic::get, () -> 1,
            (t, m, a) -> rates.add(t));
        monotonic.set(5_000_000_000L);
        invalid.tick();
        capped.tick();
        assertEquals(List.of(20.0), rates);
    }

    @Test void samplesByElapsedTimeEvenWhenTicksTake400Millis() {
        var clock = new AtomicLong();
        Server paper = mock(Server.class);
        when(paper.getTPS()).thenReturn(new double[]{2.5});
        when(paper.getAverageTickTime()).thenReturn(400.0);
        List<Long> published = new ArrayList<>();
        var sampler = new ServerHealth(() -> paper.getTPS()[0], paper::getAverageTickTime,
            () -> clock.get() * 1_000_000, clock::get, (t, m, at) -> published.add(at));
        for (int tick = 0; tick < 40; tick++) {
            clock.addAndGet(400);
            sampler.tick();
        }
        assertEquals(List.of(5200L, 10400L, 15600L), published);
        verify(paper, times(3)).getTPS();
        verify(paper, times(3)).getAverageTickTime();
    }
}
