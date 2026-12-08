package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import net.minecraft.world.phys.AABB;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Real runtime revocations inside host callbacks; no physical-client conformance claim. */
class PassiveCustodyRegressionTest {
    @org.junit.jupiter.api.io.TempDir java.nio.file.Path dir;
    CallbackParityRegressionTest fixture;
    FabricRuntime r;
    FabricBody b;
    ParityModulesTest f;
    net.minecraft.server.level.ServerPlayer p;
    @BeforeAll static void bootstrap(){NativePortTest.bootstrap();}
    @BeforeEach void setup() throws Exception {
        fixture=new CallbackParityRegressionTest();fixture.dir=dir;fixture.setup();
        r=fixture.r;b=fixture.b;f=fixture.f;p=fixture.p;
    }
    @AfterEach void cleanup() throws Exception {fixture.cleanup();}
    void kill(String id,boolean value){fixture.kill(id,value);}
    Result stop(){return fixture.stop();}
    Result act(String op,Map<String,Object> args){return fixture.act(op,args);}
    static void set(Object object,String name,Object value) throws Exception {CallbackParityRegressionTest.set(object,name,value);}
    void revoke(String mode) {
        switch(mode) {
            case "kill" -> kill(b.helper.id(),true);
            case "kill-release" -> {kill(b.helper.id(),true);kill(b.helper.id(),false);}
            case "stop" -> assertEquals("stopped",stop().code());
            case "replacement" -> r.opened(new Object());
            case "same-session-replacement" -> r.opened(f.session);
            case "disconnect" -> r.closed(f.session);
            case "body-replace" -> r.bodies.put(b.helper.id(),new FabricBody(r,b.helper,f.f.entity));
            case "opening-restore" -> {
                try {r.opening(new StagedOpening("none",0,Set.of()));r.opening(new StagedOpening("all",0,Set.of()));}
                catch(Exception e){throw new AssertionError(e);}
            }
            case "owner-replace" -> when(r.server.getPlayerList().getPlayer(b.helper.owner())).thenReturn(mock(net.minecraft.server.level.ServerPlayer.class));
            default -> fail("unknown revocation "+mode);
        }
    }
    void fallingGolem() throws Exception {
        var helper=new FabricState.Helper(b.helper.id(),b.helper.owner(),b.helper.name(),b.helper.entity(),b.helper.dimension(),"golem");
        b=spy(new FabricBody(r,helper,f.f.entity));r.bodies.put(helper.id(),b);f.b=b;
        doReturn(List.of()).when(b).scan(anyInt(),anyInt());doReturn(List.of()).when(b).entities();
        // Persistent cargo attachments need a mixin runtime; cargo has its own native-port tests.
        doReturn(List.of()).when(b).inventory();
        // Keep display construction separate from this movement test.
        var rig=new FabricGolemRig(b,()->null);set(b,"rig",rig);
        when(f.f.level.noCollision(any(),any(AABB.class))).thenReturn(true);
        clearInvocations(f.f.entity);
    }
    @ParameterizedTest @ValueSource(strings={"kill","kill-release","stop","replacement","same-session-replacement","disconnect","body-replace","opening-restore"})
    void passiveFallCannotCommitAfterClaimCallbackRevokesCustody(String mode) throws Exception {
        fallingGolem();fixture.claim.set(()->revoke(mode));b.tickBody();assertNull(fixture.claim.get());
        verify(f.f.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());
    }
    @Test void ordinaryPassiveFallStillMovesDownByOneQuarterBlock() throws Exception {
        fallingGolem();b.tickBody();verify(f.f.entity).snapTo(.5,63.75,.5);
    }
    @Test void blockedPassiveFallNeverMoves() throws Exception {
        fallingGolem();when(f.f.level.noCollision(any(),any(AABB.class))).thenReturn(false);
        b.tickBody();verify(f.f.entity,never()).snapTo(anyDouble(),anyDouble(),anyDouble());
    }
    @ParameterizedTest @ValueSource(strings={"kill","kill-release","stop","replacement","same-session-replacement","disconnect","body-replace","opening-restore","owner-replace"})
    void privateReplyCannotSurviveModerationRevocation(String mode) {
        fixture.moderation.set(()->revoke(mode));Result result=act("mc.reply",Map.of("text","Hello"));
        assertNull(fixture.moderation.get());assertNotEquals("shown",result.code());
        verify(p,never()).sendSystemMessage(any());
    }
    @Test void replyRevalidatesAfterAgeClassCallbackToo() {
        fixture.age.set(()->revoke("kill-release"));Result result=act("mc.reply",Map.of("text","Hello"));
        assertNull(fixture.age.get());assertNotEquals("shown",result.code());verify(p,never()).sendSystemMessage(any());
    }
    @Test void ordinaryPrivateReplyStillDeliversOnce() {
        Result result=act("mc.reply",Map.of("text","Hello"));assertEquals("shown",result.code());
        verify(p).sendSystemMessage(argThat(c->c.getString().equals("[AI] "+b.helper.name()+": Hello")));
    }
}
