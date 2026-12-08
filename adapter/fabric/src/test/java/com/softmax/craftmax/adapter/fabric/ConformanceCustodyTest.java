package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.concurrent.atomic.*;
import net.minecraft.core.BlockPos;
import net.minecraft.world.phys.Vec3;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

class ConformanceCustodyTest {
    @TempDir java.nio.file.Path dir;
    NativePortTest f;
    FabricRuntime integrated;
    @BeforeAll static void bootstrap(){NativePortTest.bootstrap();}
    @BeforeEach void setup() throws Exception {f=new NativePortTest();f.dir=dir;f.setup();}
    @AfterEach void cleanup() throws Exception {if(integrated!=null)integrated.endpoint.shutdown();f.cleanup();}
    @Test void pickupRequiresBodyInsideStrictClaimNotOnlineRoamMargin() {
        when(f.entity.blockPosition()).thenReturn(new BlockPos(8,64,0));
        assertTrue(f.body.canRoam(new com.softmax.craftmax.adapter.core.Vec3(8,64,0)));
        assertEquals("not_in_claim",f.body.commit(f.action("mc.pickup"),()->true).code());
        assertTrue(f.hand.get().isEmpty());
    }
    @Test void claimCallbackCannotMoveDropAcrossBoundaryDuringFinalValidation() throws Exception {
        var item=f.drop(3);AtomicInteger calls=new AtomicInteger();
        integrated=new FabricRuntime(f.runtime.server,dir,new Properties(),ref->new CraftmaxHostSpi((o,w,p)->{
            boolean allowed=ref.claims().allows(o,w,p);
            if(p.x()==3 && calls.incrementAndGet()==2) {
                when(item.position()).thenReturn(new Vec3(8.1,64,0));when(item.blockPosition()).thenReturn(new BlockPos(8,64,0));
            }
            return allowed;
        },ref.moderator(),ref.ageClasses(),null,null));
        var body=spy(new FabricBody(integrated,f.body.helper,f.entity));
        doReturn(f.body.owner()).when(body).owner();doReturn(null).when(body).workRefusal();
        assertEquals("interrupted",body.commit(f.action("mc.pickup"),()->true).code());
        assertEquals(2,calls.get());verify(item,never()).setItem(any());verify(item,never()).discard();assertTrue(f.hand.get().isEmpty());
    }
    @Test void clickUsesHostAgeClassRatherThanPersistedLocalAdult() throws Exception {
        integrated=spy(new FabricRuntime(f.runtime.server,dir,new Properties(),ref->new CraftmaxHostSpi(ref.claims(),ref.moderator(),o->"minor",null,null)));
        integrated.state.classes.put(f.body.helper.owner(),"adult");integrated.bodies.put(f.body.helper.id(),f.body);
        when(f.body.owner().getUUID()).thenReturn(f.body.helper.owner());
        when(f.body.owner().blockPosition()).thenReturn(new BlockPos(0,64,0));
        doNothing().when(integrated).emit(anyString(),any(),anyMap());
        integrated.clicked(f.body.owner(),f.entity);
        verify(integrated).emit(eq("mc.clicked"),eq(f.body),argThat(data->"minor".equals(data.get("data_class"))));
    }
    @Test void restorationDoesNotReacquireOfflineKilledOrExcludedHelpers() throws Exception {
        var r=f.runtime;var h=f.body.helper;r.state.helpers.put(h.id(),h);
        assertEquals(List.of(h),r.restorationHelpers());
        r.state.kill(h.id(),true);assertTrue(r.restorationHelpers().isEmpty());r.state.kill(h.id(),false);
        r.state.opening(new StagedOpening("none",0,Set.of()));assertTrue(r.restorationHelpers().isEmpty());
        r.state.opening(new StagedOpening("all",0,Set.of()));
        when(r.server.getPlayerList().getPlayer(h.owner())).thenReturn(null);
        r.bodies.clear();assertTrue(r.restorationHelpers().isEmpty(),"an unloaded offline roster is not fresh loading authority");
    }
}
