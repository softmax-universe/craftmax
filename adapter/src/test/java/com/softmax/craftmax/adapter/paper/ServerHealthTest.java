package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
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
        var sampler = new ServerHealth(() -> paper.getTPS()[0], paper::getAverageTickTime,
            () -> 1234L, (tps, mspt, at) -> { observed[0]=tps; observed[1]=mspt; observed[2]=at; });
        sampler.sample();
        assertEquals(12.5, observed[0]);
        assertTrue(observed[1] > 50);
        assertEquals(70, observed[1]);
        assertEquals(1234, observed[2]);
    }
    @Test void invalidSamplesAreOmittedAndPaperTpsIsCapped() {
        int[] calls = {0};
        new ServerHealth(() -> Double.NaN, () -> 60, () -> 1,
            (t,m,a) -> calls[0]++).sample();
        assertEquals(0, calls[0]);
        new ServerHealth(() -> 20.1, () -> 0, () -> 1,
            (t,m,a) -> assertEquals(20, t)).sample();
    }
}
