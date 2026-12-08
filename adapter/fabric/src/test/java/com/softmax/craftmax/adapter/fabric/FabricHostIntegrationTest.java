package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.nio.file.*;
import java.net.URLClassLoader;
import java.util.*;
import net.minecraft.server.MinecraftServer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class FabricHostIntegrationTest {
    @TempDir Path dir;
    public static class Provider implements FabricHostProvider {
        public CraftmaxHostSpi policies() { return new CraftmaxHostSpi((o,w,p)->true,null,o->"adult",null,null); }
    }
    public static class OtherProvider extends Provider {}
    @Test void explicitPrecedenceDuplicateAndLateRegistration() {
        var registry=new FabricHostIntegration.Registry(); var policies=new Provider().policies();
        registry.register(policies);
        assertThrows(IllegalStateException.class,()->registry.register(policies));
        assertSame(policies,registry.resolve(new CraftmaxHostSpi(),getClass().getClassLoader()));
        assertThrows(IllegalStateException.class,()->registry.register(policies));
        assertThrows(IllegalStateException.class,()->registry.resolve(policies,getClass().getClassLoader()));
    }
    @Test void serviceLoaderDiscoveryAndAmbiguityFailClosed() throws Exception {
        Path service=dir.resolve("META-INF/services/"+FabricHostProvider.class.getName()); Files.createDirectories(service.getParent());
        Files.writeString(service,Provider.class.getName()+"\n");
        try(var loader=new URLClassLoader(new java.net.URL[]{dir.toUri().toURL()},getClass().getClassLoader())) {
            var resolved=new FabricHostIntegration.Registry().resolve(new CraftmaxHostSpi(),loader);
            assertEquals("adult",resolved.ageClasses().dataClass("owner"));
            assertTrue(resolved.claims().allows("owner","world",new Vec3(1,2,3)));
        }
        Files.writeString(service,Provider.class.getName()+"\n"+OtherProvider.class.getName()+"\n");
        try(var loader=new URLClassLoader(new java.net.URL[]{dir.toUri().toURL()},getClass().getClassLoader())) {
            assertThrows(IllegalStateException.class,()->new FabricHostIntegration.Registry().resolve(new CraftmaxHostSpi(),loader));
            var explicit=new FabricHostIntegration.Registry(); var chosen=new CraftmaxHostSpi(); explicit.register(chosen);
            assertSame(chosen,explicit.resolve(new CraftmaxHostSpi(),loader));
        }
    }
    @Test void runtimeUsesClaimsAgeModerationAndPostPersistenceKillNotification() throws Exception {
        Path token=dir.resolve("token"); Files.writeString(token,"test-only-token\n");
        Files.setPosixFilePermissions(token,java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"));
        MinecraftServer server=mock(MinecraftServer.class); when(server.isSameThread()).thenReturn(true);
        Properties config=new Properties(); config.setProperty("port","0"); var notifications=new ArrayList<String>();
        UUID owner=UUID.randomUUID();
        var spi=new CraftmaxHostSpi((o,w,p)->o.equals(owner.toString()) && p.y()==64,
            (t,c)->new Moderator.Decision("host line","rewritten"),o->"adult",(id,killed)->{
                try { assertEquals(killed,new FabricState(dir).kills.killed(id)); }
                catch(Exception e) { throw new RuntimeException(e); }
                notifications.add(id+":"+killed);
            },(h,s,t)->true);
        FabricRuntime runtime=new FabricRuntime(server,dir,config,reference->spi);
        try {
            assertTrue(runtime.claimed(owner,"minecraft:overworld",new Vec3(0,64,0)));
            assertFalse(runtime.claimed(owner,"minecraft:overworld",new Vec3(0,65,0)));
            assertEquals("adult",runtime.dataClass(owner));
            assertEquals("host line",runtime.moderator.moderate("input","minor").text());
            runtime.kill("h_test",true); runtime.kill("h_test",false);
            assertEquals(List.of("h_test:true","h_test:false"),notifications);
            assertFalse(runtime.handoff("h_absent","a","b"));
        } finally {runtime.endpoint.shutdown();}
    }
    @Test void throwingKillListenerCannotUndoLatch() throws Exception {
        Path token=dir.resolve("token"); Files.writeString(token,"test-only-token\n");
        Files.setPosixFilePermissions(token,java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"));
        MinecraftServer server=mock(MinecraftServer.class); when(server.isSameThread()).thenReturn(true);
        Properties config=new Properties(); config.setProperty("port","0");
        FabricRuntime runtime=new FabricRuntime(server,dir,config,r->new CraftmaxHostSpi(null,null,null,(id,k)->{throw new IllegalStateException("listener");},null));
        try {assertThrows(IllegalStateException.class,()->runtime.kill("all",true)); assertTrue(new FabricState(dir).kills.global());}
        finally {runtime.endpoint.shutdown();}
    }
}
