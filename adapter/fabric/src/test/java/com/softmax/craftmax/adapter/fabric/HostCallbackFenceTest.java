package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.atomic.*;
import java.util.function.BooleanSupplier;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.Blocks;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** The final claim-policy validation is itself an external callback, not a pure read. */
class HostCallbackFenceTest {
    @TempDir Path dir;
    NativePortTest f;
    FabricRuntime runtime;
    FabricBody body;
    AtomicReference<Runnable> onClaim = new AtomicReference<>();

    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception {
        f=new NativePortTest(); f.dir=dir; f.setup();
        Properties config=new Properties(); config.setProperty("port","0");
        runtime=new FabricRuntime(f.runtime.server,dir,config,reference->new CraftmaxHostSpi(
            (owner,world,pos)->{Runnable hook=onClaim.getAndSet(null); if(hook!=null)hook.run(); return true;},
            reference.moderator(),reference.ageClasses(),null,null));
        body=spy(new FabricBody(runtime,f.body.helper,f.entity));
        doAnswer(i->runtime.state.kills.killed(body.helper.id())?"killed":null).when(body).workRefusal();
        doReturn(f.body.owner()).when(body).owner();
        doReturn(true).when(body).useAllowed(any(),any());
        runtime.bodies.put(body.helper.id(),body);
        // A kill emits state only on a visibility transition; no endpoint is open here.
        doReturn(Map.of()).when(body).state();
    }
    @AfterEach void cleanup() throws Exception { runtime.endpoint.shutdown(); f.cleanup(); }

    void armFinalCheck(String op,Runnable hook) {
        AtomicInteger checks=new AtomicInteger();
        if(op.equals("mc.place") || op.equals("mc.dig")) {
            doAnswer(i->{if(checks.incrementAndGet()==2)onClaim.set(hook);return i.callRealMethod();})
                .when(body).check(any(Action.class),nullable(String.class));
        } else {
            // Initial, post-use, post-open, post-transfer, final pre-write checks.
            doAnswer(i->{if(checks.incrementAndGet()==(op.equals("mc.view_container")?4:5))onClaim.set(hook);return i.callRealMethod();})
                .when(body).check(any(Action.class));
        }
    }
    Result commit(String op,BooleanSupplier active) {
        f.hand.set(new ItemStack(Blocks.DIRT,3));
        f.barrel.setItem(0,new ItemStack(Blocks.DIRT,12));
        if(op.equals("mc.place")) {
            when(f.level.getBlockState(f.target)).thenReturn(Blocks.AIR.defaultBlockState());
            return body.commit(f.place(),null,active);
        }
        if(op.equals("mc.dig")) {
            when(f.level.getBlockState(f.target)).thenReturn(Blocks.DIRT.defaultBlockState());
            return body.commit(f.action(op),null,active);
        }
        when(f.level.getBlockState(f.target)).thenReturn(Blocks.BARREL.defaultBlockState());
        return body.commit(f.action(op),active);
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings={"mc.place","mc.dig","mc.take","mc.store","mc.view_container"})
    void finalClaimCallbackCannotKillThenAllowBlockOrContainerMutation(String op) throws Exception {
        armFinalCheck(op,()->{
            try { runtime.kill(body.helper.id(),true); }
            catch(Exception e) { throw new AssertionError(e); }
        });
        Result result=commit(op,()->body.workRefusal()==null);
        assertTrue(runtime.state.kills.killed(body.helper.id()),op+" must reach the late host hook");
        assertEquals("interrupted",result.code(),op);
        assertEquals(3,f.hand.get().getCount(),op);
        assertEquals(12,f.barrel.getItem(0).getCount(),op);
        verify(f.level,never()).setBlock(any(),any(),anyInt());
        runtime.kill(body.helper.id(),false);
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings={"mc.place","mc.dig","mc.take","mc.store","mc.view_container"})
    void finalClaimCallbackCannotCrossDeadlineThenMutate(String op) {
        AtomicLong clock=new AtomicLong(0);
        armFinalCheck(op,()->clock.set(10));
        Result result=commit(op,()->clock.get()<10);
        assertEquals(10,clock.get(),op+" must reach the late host hook");
        assertEquals("interrupted",result.code(),op);
        assertEquals(3,f.hand.get().getCount(),op);
        assertEquals(12,f.barrel.getItem(0).getCount(),op);
        verify(f.level,never()).setBlock(any(),any(),anyInt());
    }
}
