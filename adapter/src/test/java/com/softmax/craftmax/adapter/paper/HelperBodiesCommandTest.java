package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.function.Consumer;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import java.io.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.Result;
import com.softmax.craftmax.adapter.wire.Endpoint;
import org.bukkit.scheduler.BukkitScheduler;
import org.bukkit.command.RemoteConsoleCommandSender;
import org.bukkit.*;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.*;
import org.bukkit.event.world.EntitiesUnloadEvent;
import org.bukkit.persistence.PersistentDataContainer;
import org.bukkit.persistence.PersistentDataType;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedStatic;

/** Exercises the real command, entity configuration/adoption and persisted body index.
 * Only the Paper platform is mocked: no alternate admission implementation. */
class HelperBodiesCommandTest extends HelperBodiesFixture {
    private Chunk loadedChunk() {
        Chunk chunk = mock(Chunk.class);
        when(chunk.getWorld()).thenReturn(world);
        return chunk;
    }
    @Test @SuppressWarnings("unchecked") void creativeTravelRespectsWorldBorderWithoutClaimLimit() throws Exception {
        config.set("creative-helper", true); config.set("enforce-claims", false);
        var border=mock(WorldBorder.class); when(world.getWorldBorder()).thenReturn(border);
        when(border.isInside(any(Location.class))).thenAnswer(c -> ((Location)c.getArgument(0)).getX() < 1000);
        when(world.getMinHeight()).thenReturn(-64); when(world.getMaxHeight()).thenReturn(320);
        var helpers=new HelperBodies(plugin); command(helpers,owner,"spawn","Pip");
        var body=(com.softmax.craftmax.adapter.core.BodyPort)((Map<String,Object>)field(helpers,"bodies")).values().iterator().next();
        assertTrue(body.fastTravel());
        assertTrue(body.canRoam(new com.softmax.craftmax.adapter.core.Vec3(256,80,0)));
        assertFalse(body.canRoam(new com.softmax.craftmax.adapter.core.Vec3(1001,80,0)));
        assertFalse(body.canRoam(new com.softmax.craftmax.adapter.core.Vec3(256,321,0)));
    }
    @Test @SuppressWarnings("unchecked") void commandAndQueryCaptureFreshOwnerOnlyPose() throws Exception {
        when(owner.isOnline()).thenReturn(true);when(owner.getWorld()).thenReturn(world);
        bukkit.when(()->Bukkit.getPlayer(owner.getUniqueId())).thenReturn(owner);
        var chunk=mock(Chunk.class);when(chunk.getWorld()).thenReturn(world);when(world.getChunkAt(any(Location.class))).thenReturn(chunk);
        var helpers=new HelperBodies(plugin);command(helpers,owner,"spawn","Pip");
        String body=persisted().getConfigurationSection("helpers").getKeys(false).iterator().next();
        var endpoint=mock(Endpoint.class); when(endpoint.connected(any())).thenReturn(true);var heard=new AtomicReference<Map<String,Object>>();
        doAnswer(c->{heard.set(c.getArgument(2));return null;}).when(endpoint).event(eq("mc.heard"),eq(body),anyMap());
        field(helpers,"endpoint",endpoint);field(helpers,"connection",new Object());
        var receive=HelperBodies.class.getDeclaredMethod("heard",UUID.class,String.class,String.class);receive.setAccessible(true);
        receive.invoke(helpers,owner.getUniqueId(),null,"Pip, break that");
        var snapshot=(Map<String,Object>)heard.get().get("owner_snapshot");assertNotNull(snapshot);
        assertEquals(Map.of("x",0.0,"y",77.0,"z",0.0),snapshot.get("pos"));assertNull(snapshot.get("looking_at"));
        when(owner.getLocation()).thenReturn(new Location(world,3.25,77,2.5,90,0));
        when(owner.getEyeLocation()).thenReturn(new Location(world,3.25,78.62,2.5,90,0));
        var result=new AtomicReference<Result>();helpers.handle(new Action("pose-now","mc.query",body,5,Map.of("what","owner")),result::set);
        assertEquals("queried",result.get().code());var fresh=(Map<String,Object>)result.get().evidence().get("owner_snapshot");
        assertEquals(Map.of("x",3.25,"y",77.0,"z",2.5),fresh.get("pos"));
        assertEquals(Map.of("x",0.0,"y",77.0,"z",0.0),snapshot.get("pos"));
        var stranger=UUID.randomUUID();heard.set(null);receive.invoke(helpers,stranger,null,"Pip, break that");assertNull(heard.get());
        when(owner.getWorld()).thenReturn(mock(World.class));
        helpers.handle(new Action("other-world","mc.query",body,5,Map.of("what","owner")),result::set);
        assertNull(result.get().evidence().get("owner_snapshot"));
    }
    @Test @SuppressWarnings("unchecked") void demoAwayDefaultPreservesExplicitOwnerOptOut() throws Exception {
        // Load the launcher's YAML path rather than setting an already typed string.
        String launcher=Files.readString(Path.of("../demo/server.sh"));
        String setting=launcher.lines().filter(line->line.startsWith("  default: ")).findFirst().orElseThrow();
        var generated=new YamlConfiguration();
        generated.loadFromString("away-work:\n"+setting.replace("${CRAFTMAX_AWAY_WORK:-off}","on")+"\n");
        config.set("away-work.default",generated.get("away-work.default"));
        var helpers=new HelperBodies(plugin);command(helpers,owner,"spawn","Pip");
        String id=persisted().getConfigurationSection("helpers").getKeys(false).iterator().next();
        Object body=((Map<String,Object>)field(helpers,"bodies")).get(id);
        assertEquals("on",((com.softmax.craftmax.adapter.core.AwayWork)field(body,"away")).setting());
        command(helpers,owner,"away","off");
        assertEquals("off",((com.softmax.craftmax.adapter.core.AwayWork)field(body,"away")).setting());
    }
    @Test @SuppressWarnings("unchecked") void coalescedOwnerQuitJoinRetainsPresenceEpochWithoutStoppingAwayWork() throws Exception {
        var helpers=new HelperBodies(plugin);command(helpers,owner,"spawn","Pip");
        String id=persisted().getConfigurationSection("helpers").getKeys(false).iterator().next();
        Object body=((Map<String,Object>)field(helpers,"bodies")).get(id);
        when(owner.isOnline()).thenReturn(true);when(owner.getWorld()).thenReturn(world);
        bukkit.when(()->Bukkit.getPlayer(owner.getUniqueId())).thenReturn(owner);
        var chunk=mock(Chunk.class);when(chunk.getWorld()).thenReturn(world);when(world.getChunkAt(any(Location.class))).thenReturn(chunk);
        when(spawned.getFirst().getEquipment()).thenReturn(mock(org.bukkit.inventory.EntityEquipment.class));
        var endpoint=mock(Endpoint.class);when(endpoint.connected(any())).thenReturn(true);when(endpoint.statePerSMax()).thenReturn(1);
        field(helpers,"endpoint",endpoint);field(helpers,"connection",new Object());
        var now=new java.util.concurrent.atomic.AtomicLong();field(body,"stateCadence",new com.softmax.craftmax.adapter.core.StateCadence(now::get));
        when(spawned.getFirst().getEyeLocation()).thenReturn(new Location(world,0,78,0));
        var events=new ArrayList<Map<String,Object>>();
        doAnswer(c->{events.add(c.getArgument(2));return null;}).when(endpoint).event(eq("mc.state"),eq(id),anyMap());
        var publish=HelperBodies.class.getDeclaredMethod("state",body.getClass());publish.setAccessible(true);
        publish.invoke(helpers,body);assertEquals(1,events.size());
        String epoch=(String)((Map<?,?>)events.getFirst().get("owner")).get("presence_epoch");assertNotNull(epoch);
        var moderator=mock(com.softmax.craftmax.adapter.core.DemoModerator.class);
        when(moderator.moderate(anyString(),any())).thenReturn(new com.softmax.craftmax.adapter.core.Moderator.Decision("Hello","passed"));field(helpers,"moderator",moderator);
        var menus=(JobMenus)field(helpers,"menus");var inventory=mock(org.bukkit.inventory.Inventory.class);var view=mock(org.bukkit.inventory.InventoryView.class);
        when(owner.getOpenInventory()).thenReturn(view);when(view.getTopInventory()).thenReturn(inventory);
        var menuType=Class.forName(JobMenus.class.getName()+"$Menu");var ctor=menuType.getDeclaredConstructors()[0];ctor.setAccessible(true);
        ((Map<UUID,Object>)field(menus,"menus")).put(owner.getUniqueId(),ctor.newInstance(id,owner.getUniqueId(),inventory,Map.of(),(java.util.function.BooleanSupplier)()->true,new Object()));
        var duringClose=new AtomicReference<Result>();
        doAnswer(c->{helpers.handle(new Action("reply-during-quit","mc.reply",id,5,Map.of("text","Hello","owner_presence_epoch",epoch)),duringClose::set);return null;}).when(owner).closeInventory();
        clearInvocations(owner);
        var quit=mock(org.bukkit.event.player.PlayerQuitEvent.class);when(quit.getPlayer()).thenReturn(owner);helpers.quit(quit);
        assertEquals("no_owner_online",duringClose.get().code());verify(owner,never()).sendMessage(any(net.kyori.adventure.text.Component.class));doNothing().when(owner).closeInventory();
        var join=mock(org.bukkit.event.player.PlayerJoinEvent.class);when(join.getPlayer()).thenReturn(owner);helpers.joined(join);
        assertEquals(1,events.size(),"quit/join are coalesced by the existing limiter");
        field(helpers,"moderator",moderator);var result=new AtomicReference<Result>();clearInvocations(owner);
        helpers.handle(new Action("stale-presence","mc.reply",id,5,Map.of("text","Hello","owner_presence_epoch",epoch)),result::set);
        assertEquals("no_owner_online",result.get().code());verify(owner,never()).sendMessage(any(net.kyori.adventure.text.Component.class));
        String fresh=(String)field(body,"presenceEpoch");
        helpers.handle(new Action("fresh-presence","mc.reply",id,5,Map.of("text","Hello","owner_presence_epoch",fresh)),result::set);
        assertEquals("shown",result.get().code());verify(owner).sendMessage(any(net.kyori.adventure.text.Component.class));
        assertEquals(1,events.size(),"native final admission works before updated state publication");
        now.set(1_000_000_000L);publish.invoke(helpers,body);assertEquals(2,events.size());
        Map<?,?> returned=(Map<?,?>)events.getLast().get("owner");assertEquals(true,returned.get("online"));
        assertNotEquals(epoch,returned.get("presence_epoch"));
        verify(endpoint,never()).event(eq("body.stopped"),anyString(),anyMap());
        String beforeStop=(String)field(body,"stopEpoch");
        Action held=new Action("held-before-stop","mc.reply",id,5,Map.of("text","Hello","owner_presence_epoch",fresh,"owner_stop_epoch",beforeStop));
        clickStop(helpers,id,false);clearInvocations(owner);
        helpers.handle(held,result::set);
        assertEquals("no_owner_online",result.get().code());verify(owner,never()).sendMessage(any(net.kyori.adventure.text.Component.class));
        helpers.handle(new Action("fresh-after-stop","mc.reply",id,5,Map.of("text","Hello","owner_presence_epoch",fresh,"owner_stop_epoch",field(body,"stopEpoch"))),result::set);
        assertEquals("shown",result.get().code());verify(owner).sendMessage(any(net.kyori.adventure.text.Component.class));
        assertEquals(fresh,field(body,"presenceEpoch"),"Stop and presence custody stay independent");
    }
    @Test void queuedChatCannotCrossRuntimeReplacementOrOfflineToOnline() throws Exception {
        when(owner.isOnline()).thenReturn(true);when(owner.getWorld()).thenReturn(world);
        var chunk=mock(Chunk.class);when(chunk.getWorld()).thenReturn(world);when(world.getChunkAt(any(Location.class))).thenReturn(chunk);
        bukkit.when(()->Bukkit.getPlayer(owner.getUniqueId())).thenReturn(owner);
        var helpers=new HelperBodies(plugin);command(helpers,owner,"spawn","Pip");
        var endpoint=mock(Endpoint.class);when(endpoint.connected(any())).thenReturn(true);when(endpoint.statePerSMax()).thenReturn(10);field(helpers,"endpoint",endpoint);
        when(spawned.getFirst().getEquipment()).thenReturn(mock(org.bukkit.inventory.EntityEquipment.class));
        when(spawned.getFirst().getEyeLocation()).thenReturn(new Location(world,0,78,0));
        var scheduler=mock(BukkitScheduler.class);var server=mock(Server.class);
        when(plugin.getServer()).thenReturn(server);when(server.getScheduler()).thenReturn(scheduler);
        var queued=new ArrayList<Runnable>();
        doAnswer(c->{queued.add(c.getArgument(1));return null;}).when(scheduler).runTask(eq(plugin),any(Runnable.class));
        for(String mode:List.of("same","replace","connect","login")) {
            bukkit.when(()->Bukkit.getPlayer(owner.getUniqueId())).thenReturn(owner);
            Object origin=mode.equals("connect")?null:new Object();field(helpers,"connection",origin);
            var chat=mock(org.bukkit.event.player.AsyncPlayerChatEvent.class);
            when(chat.getPlayer()).thenReturn(owner);when(chat.getMessage()).thenReturn("Pip, break that");
            helpers.heard(chat);
            if(mode.equals("login")) {
                var quit=mock(org.bukkit.event.player.PlayerQuitEvent.class);when(quit.getPlayer()).thenReturn(owner);helpers.quit(quit);
                UUID loginId=owner.getUniqueId();var replacement=mock(Player.class);when(replacement.getUniqueId()).thenReturn(loginId);
                // A join may publish state when the cadence interval elapses.
                // Model a real joined player rather than relying on publication being skipped.
                when(replacement.getWorld()).thenReturn(world);when(replacement.getLocation()).thenReturn(new Location(world,0,78,0));
                when(replacement.getEyeLocation()).thenReturn(new Location(world,0,79.62,0));
                bukkit.when(()->Bukkit.getPlayer(owner.getUniqueId())).thenReturn(replacement);
                Object body=((Map<?,?>)field(helpers,"bodies")).values().iterator().next();
                ((com.softmax.craftmax.adapter.core.StateCadence)field(body,"stateCadence")).reset();
                var join=mock(org.bukkit.event.player.PlayerJoinEvent.class);when(join.getPlayer()).thenReturn(replacement);helpers.joined(join);
            } else if(!mode.equals("same"))field(helpers,"connection",new Object());
            clearInvocations(owner,endpoint);queued.removeFirst().run();
            if(mode.equals("same")) {
                verify(owner,atLeastOnce()).getEyeLocation();verify(endpoint).event(eq("mc.heard"),anyString(),anyMap());
            } else {
                verify(owner,never()).getEyeLocation();verify(endpoint,never()).event(eq("mc.heard"),anyString(),anyMap());
            }
        }
    }
    @Test @SuppressWarnings("unchecked") void ownerObservationDoesNotSpendTheLastPhysicalAwayAction() throws Exception {
        var helpers=new HelperBodies(plugin);command(helpers,owner,"spawn","Pip");
        String body=persisted().getConfigurationSection("helpers").getKeys(false).iterator().next();
        var bodiesField=HelperBodies.class.getDeclaredField("bodies");bodiesField.setAccessible(true);
        Object b=((Map<String,Object>)bodiesField.get(helpers)).get(body);
        var away=new com.softmax.craftmax.adapter.core.AwayWork(true,true,1000,1,()->0L);away.left(false);
        field(b,"away",away);field(helpers,"connection",new Object());
        var runner=mock(com.softmax.craftmax.adapter.core.TaskRunner.class);field(b,"runner",runner);
        doAnswer(c->{Action a=c.getArgument(0);Consumer<Result> done=c.getArgument(1);
            var evidence=new HashMap<String,Object>();evidence.put("what","owner");evidence.put("owner_snapshot",null);
            done.accept(new Result("done",a.op().equals("mc.query")?"queried":"arrived","",evidence));return null;
        }).when(runner).submit(any(),any());
        doAnswer(c->{Consumer<Result> done=c.getArgument(1);
            done.accept(new Result("done","arrived","",Map.of()));return null;
        }).when(runner).submit(any(),any(),any(),any());
        var result=new AtomicReference<Result>();
        for(int i=0;i<2;i++) {
            helpers.handle(new Action("observe-"+i,"mc.query",body,5,Map.of("what","owner")),result::set);
            assertEquals("queried",result.get().code());assertNull(result.get().evidence().get("owner_snapshot"));
        }
        helpers.handle(new Action("last-work","mc.goto",body,5,Map.of("x",1,"y",77,"z",0)),result::set);
        assertEquals("arrived",result.get().code());verify(runner).submit(argThat(a->a.id().equals("last-work")),any(),any(),any());
        helpers.handle(new Action("spent","mc.query",body,5,Map.of("what","owner")),result::set);
        assertEquals("away_cap",result.get().code());
        helpers.handle(new Action("more-work","mc.goto",body,5,Map.of("x",2,"y",77,"z",0)),result::set);
        assertEquals("away_cap",result.get().code());verify(runner,never()).submit(argThat(a->a.id().equals("more-work")),any(),any(),any());
    }
    @Test @SuppressWarnings("unchecked") void refusedDelegatedQueryAndCachedRetryCannotTriggerOwnerState() throws Exception {
        var helpers=new HelperBodies(plugin);command(helpers,owner,"spawn","Pip");
        String body=persisted().getConfigurationSection("helpers").getKeys(false).iterator().next();
        Object b=((Map<String,Object>)field(helpers,"bodies")).get(body);
        ((com.softmax.craftmax.adapter.core.AwayWork)field(b,"away")).returned();
        when(owner.isOnline()).thenReturn(true);when(owner.getWorld()).thenReturn(world);
        bukkit.when(()->Bukkit.getPlayer(owner.getUniqueId())).thenReturn(owner);
        when(spawned.getFirst().getEquipment()).thenReturn(mock(org.bukkit.inventory.EntityEquipment.class));
        var endpoint=mock(Endpoint.class); when(endpoint.connected(any())).thenReturn(true);when(endpoint.statePerSMax()).thenReturn(20);
        field(helpers,"endpoint",endpoint);field(helpers,"connection",new Object());
        var session=new com.softmax.craftmax.adapter.core.Session(helpers);
        var action=new Action("private-query","mc.query",body,5,Map.of("what","owner"),Map.of("player","p_delegate","epoch","fixture-epoch"));
        var results=new ArrayList<Result>();clearInvocations(owner);
        session.submit(action,results::add);session.submit(action,results::add);
        assertEquals(2,results.size());assertTrue(results.stream().allMatch(r->r.code().equals("authority_revoked")&&!r.evidence().containsKey("owner_snapshot")));
        verify(owner,never()).getEyeLocation();verify(endpoint,never()).event(eq("mc.state"),anyString(),anyMap());
        // The normal owner refresh still runs, with its unchanged cadence gate.
        when(spawned.getFirst().getEyeLocation()).thenReturn(new Location(world,0,78,0));
        helpers.afterResult(new Action("owner-refresh","mc.query",body,5,Map.of("what","owner")));
        verify(owner,atLeastOnce()).getEyeLocation();verify(endpoint).event(eq("mc.state"),eq(body),argThat(s->((Map<?,?>)s.get("owner")).containsKey("snapshot")));
    }
    @Test @SuppressWarnings("unchecked")
    void acceptedDelegatedTaskPublishesWithoutOwnerSamplingAndPeriodicOwnerRefreshSurvives() throws Exception {
        config.set("delegation.enabled", true); config.set("enforce-claims", false); config.set("status-hud", false);
        var classes = new YamlConfiguration(); classes.set(owner.getUniqueId().toString(), "adult");
        classes.save(directory.resolve("classes.yml").toFile());
        UUID delegate = UUID.fromString("00000000-0000-0000-0000-000000000003");
        // Install a real durable grant, not a mocked admission path.
        try (var authority = new com.softmax.craftmax.adapter.core.OwnerDelegation(directory.resolve("delegates.txt"), true, false)) {
            assertTrue(authority.change(owner.getUniqueId(), "adult", delegate, true).get(5, TimeUnit.SECONDS));
        }
        var helpers = new HelperBodies(plugin); command(helpers, owner, "spawn", "Pip");
        String id = persisted().getConfigurationSection("helpers").getKeys(false).iterator().next();
        Object body = ((Map<String,Object>)field(helpers, "bodies")).get(id);
        ((com.softmax.craftmax.adapter.core.AwayWork)field(body, "away")).returned();
        when(owner.isOnline()).thenReturn(true); when(owner.getWorld()).thenReturn(world);
        bukkit.when(() -> Bukkit.getPlayer(owner.getUniqueId())).thenReturn(owner);
        when(world.getMaxHeight()).thenReturn(256);
        var chunk = mock(Chunk.class); when(chunk.getWorld()).thenReturn(world);
        when(world.getChunkAt(any(Location.class))).thenReturn(chunk);
        Mob entity = spawned.getFirst();
        when(entity.getEquipment()).thenReturn(mock(org.bukkit.inventory.EntityEquipment.class));
        when(entity.getEyeLocation()).thenReturn(new Location(world, 0, 78, 0));
        var endpoint = mock(Endpoint.class); when(endpoint.connected(any())).thenReturn(true); when(endpoint.statePerSMax()).thenReturn(20); when(endpoint.connected(any())).thenReturn(true);
        field(helpers, "endpoint", endpoint); field(helpers, "connection", new Object());
        var now = new java.util.concurrent.atomic.AtomicLong();
        var cadence = new com.softmax.craftmax.adapter.core.StateCadence(now::get);
        field(body, "stateCadence", cadence);
        var delegation = (DelegationCommands)field(helpers, "delegation");
        var principal = HelperBodies.class.getDeclaredMethod("playerId", UUID.class); principal.setAccessible(true);
        var grant = Map.of("player", (String)principal.invoke(helpers, delegate), "epoch", delegation.epoch(owner.getUniqueId()));
        var runner = (com.softmax.craftmax.adapter.core.TaskRunner)field(body, "runner");
        try {
            clearInvocations(owner, endpoint);
            helpers.handle(new Action("delegate-start", "mc.goto", id, 30, Map.of("x", 8, "y", 77, "z", 0), grant), r -> {});
            assertEquals("delegate-start", runner.activeId());
            helpers.tick(); // Tick 1, not the independent one-second refresh.
            verify(endpoint).event(eq("mc.state"), eq(id), argThat(s -> "delegate-start".equals(s.get("task"))
                && !((Map<?,?>)s.get("owner")).containsKey("snapshot") && !((Map<?,?>)s.get("owner")).containsKey("pos")));
            verify(owner, never()).getEyeLocation(); verify(owner, never()).getLocation();
            assertEquals(false, field(body, "statePending"));
            // A throttled second delegated admission stays task-only on retry.
            runner.cancel("stopped"); clearInvocations(owner, endpoint);
            helpers.handle(new Action("delegate-retry", "mc.goto", id, 30, Map.of("x", 9, "y", 77, "z", 0), grant), r -> {});
            helpers.tick(); verify(endpoint, never()).event(eq("mc.state"), anyString(), anyMap());
            assertEquals(true, field(body, "statePending"));
            now.set(1_000_000_000L); helpers.tick();
            verify(endpoint).event(eq("mc.state"), eq(id), argThat(s -> "delegate-retry".equals(s.get("task"))));
            verify(owner, never()).getEyeLocation(); verify(owner, never()).getLocation();
            // Delegated work cannot suppress independent periodic observations.
            clearInvocations(owner, endpoint); now.set(2_000_000_000L); field(helpers, "ticks", 19);
            helpers.tick(); verify(owner, atLeastOnce()).getEyeLocation();
            verify(endpoint).event(eq("mc.state"), eq(id), argThat(s -> ((Map<?,?>)s.get("owner")).containsKey("snapshot")));
            // Direct owner admission still requests a full nonperiodic refresh.
            runner.cancel("stopped"); clearInvocations(owner, endpoint); now.set(3_000_000_000L);
            helpers.handle(new Action("owner-start", "mc.goto", id, 30, Map.of("x", 10, "y", 77, "z", 0)), r -> {});
            helpers.tick(); verify(owner, atLeastOnce()).getEyeLocation();
            verify(endpoint).event(eq("mc.state"), eq(id), argThat(s -> "owner-start".equals(s.get("task"))
                && ((Map<?,?>)s.get("owner")).containsKey("snapshot")));
            // Both queued server-thread disconnect and socket-only loss must fence
            // the independent comparison before it can sample private eyes.
            for (boolean socketOnly : List.of(true, false)) {
                runner.cancel("stopped"); clearInvocations(owner, endpoint);
                field(body, "statePending", false); field(helpers, "ticks", 19);
                if (socketOnly) when(endpoint.connected(any())).thenReturn(false);
                else field(helpers, "connection", null);
                helpers.tick(); verify(owner, never()).getEyeLocation();
                verify(endpoint, never()).event(eq("mc.state"), anyString(), anyMap());
            }
        } finally { delegation.close(); }
    }

    @Test void nestedOpenCloseCannotRestoreAnOuterEmptyMenuView() throws Exception {
        for(String mode:List.of("nested","existing","pending","replace")) {
        boolean existing=Set.of("existing","replace").contains(mode);doNothing().when(owner).closeInventory();
        var port=mock(JobMenus.Port.class);when(port.valid(anyString(),any())).thenReturn(true);when(port.custody(anyString())).thenReturn(()->true);
        var moderator=mock(com.softmax.craftmax.adapter.core.DemoModerator.class);var menus=new JobMenus(plugin,moderator,port);
        var inventory=mock(org.bukkit.inventory.Inventory.class);var view=mock(org.bukkit.inventory.InventoryView.class);
        when(owner.getOpenInventory()).thenReturn(view);when(view.getTopInventory()).thenReturn(inventory);
        bukkit.when(()->Bukkit.getPlayer(owner.getUniqueId())).thenReturn(owner);
        bukkit.when(()->Bukkit.createInventory(isNull(),eq(27),any(net.kyori.adventure.text.Component.class))).thenReturn(inventory);
        var nested=new java.util.concurrent.atomic.AtomicBoolean();
        when(moderator.moderate(anyString(),any())).thenReturn(new com.softmax.craftmax.adapter.core.Moderator.Decision("Jobs","passed"));
        try(var stacks=mockConstruction(org.bukkit.inventory.ItemStack.class,(stack,context)->when(stack.getItemMeta()).thenReturn(mock(org.bukkit.inventory.meta.ItemMeta.class)))) {
        if(existing)menus.open(new Action("initial","menu.open","h_fixture",5,Map.of("title","Jobs","items",List.of())),owner,r->assertEquals("menu_opened",r.code()));
        if(mode.equals("replace"))doAnswer(c->{menus.close(owner.getUniqueId());return null;}).when(owner).closeInventory();
        clearInvocations(owner);
        when(moderator.moderate(anyString(),any())).thenAnswer(call->{
            if(!mode.equals("replace") && nested.compareAndSet(false,true)) {
                if(mode.equals("nested"))menus.open(new Action("inner","menu.open","h_fixture",5,Map.of("title","Jobs","items",List.of())),owner,r->assertEquals("menu_opened",r.code()));
                menus.close(owner.getUniqueId());
            }
            return new com.softmax.craftmax.adapter.core.Moderator.Decision("Jobs","passed");
        });
            menus.open(new Action("outer","menu.open","h_fixture",5,Map.of("title","Jobs","items",List.of())),owner,r->assertEquals("unsupported",r.code()));
        }
        assertTrue(((Map<?,?>)field(menus,"menus")).isEmpty());assertTrue(((Map<?,?>)field(menus,"views")).isEmpty());assertTrue(((Map<?,?>)field(menus,"opening")).isEmpty());
        assertTrue(((Map<?,?>)field(menus,"revisions")).isEmpty());verify(owner,times(mode.equals("nested")?1:0)).openInventory(inventory);
        }
    }
    @Test void menuChoiceRetainsOriginCustodyThroughReentrantInventoryClose() throws Exception {
        for (String mode : List.of("none","host","body","all","disconnect","replacement")) {
            boolean revoke=!mode.equals("none");
            var live=new java.util.concurrent.atomic.AtomicBoolean(true);
            var port=mock(JobMenus.Port.class);when(port.valid(anyString(),any())).thenReturn(true);
            var moderator=mock(com.softmax.craftmax.adapter.core.DemoModerator.class);
            when(moderator.moderate(anyString(),any())).thenReturn(new com.softmax.craftmax.adapter.core.Moderator.Decision("Jobs","passed"));
            when(port.custody(anyString())).thenReturn(()->true);
            var menus=new JobMenus(plugin,moderator,port);
            var inventory=mock(org.bukkit.inventory.Inventory.class);var view=mock(org.bukkit.inventory.InventoryView.class);
            when(owner.getOpenInventory()).thenReturn(view);when(view.getTopInventory()).thenReturn(inventory);
            bukkit.when(()->Bukkit.getPlayer(owner.getUniqueId())).thenReturn(owner);
            var choiceType=Class.forName(JobMenus.class.getName()+"$Choice");
            var choiceCtor=choiceType.getDeclaredConstructors()[0];choiceCtor.setAccessible(true);
            Object choice=choiceCtor.newInstance("dig",Map.of());
            var menuType=Class.forName(JobMenus.class.getName()+"$Menu");
            var ctor=menuType.getDeclaredConstructors()[0];ctor.setAccessible(true);
            Object origin=new Object();var tokens=(Map<String,Object>)field(menus,"custody");tokens.put("h_fixture",origin);
            var views=(Map<UUID,Object>)field(menus,"views");Object viewToken=new Object();views.put(owner.getUniqueId(),viewToken);
            Object menu=ctor.newInstance("h_fixture",owner.getUniqueId(),inventory,Map.of(0,choice),
                (java.util.function.BooleanSupplier)()->views.get(owner.getUniqueId())==viewToken && live.get() && tokens.get("h_fixture")==origin,viewToken);
            ((Map<UUID,Object>)field(menus,"menus")).put(owner.getUniqueId(),menu);
            var scheduler=mock(org.bukkit.scheduler.BukkitScheduler.class);var server=mock(org.bukkit.Server.class);
            when(plugin.getServer()).thenReturn(server);when(server.getScheduler()).thenReturn(scheduler);
            var work=new ArrayList<Runnable>();
            doAnswer(c->{work.add(c.getArgument(1));return null;}).when(scheduler).runTask(eq(plugin),any(Runnable.class));
            doAnswer(c->{switch(mode) {
                case "host" -> live.set(false);
                case "body" -> menus.closeBody("h_fixture");
                case "all" -> menus.closeAll();
                case "disconnect" -> menus.disconnected();
                case "replacement" -> {
                    var replacement=mock(org.bukkit.inventory.Inventory.class);
                    bukkit.when(()->Bukkit.createInventory(isNull(),eq(27),any(net.kyori.adventure.text.Component.class))).thenReturn(replacement);
                    when(view.getTopInventory()).thenReturn(replacement);
                    try(var stacks=mockConstruction(org.bukkit.inventory.ItemStack.class,(stack,context)->
                        when(stack.getItemMeta()).thenReturn(mock(org.bukkit.inventory.meta.ItemMeta.class)))) {
                        menus.open(new Action("replacement","menu.open","h_fixture",5,Map.of("title","Jobs","items",List.of())),owner,r->assertEquals("menu_opened",r.code()));
                    }
                }
                default -> {}
            } return null;}).when(owner).closeInventory();
            var click=mock(org.bukkit.event.inventory.InventoryClickEvent.class);
            when(click.getWhoClicked()).thenReturn(owner);when(click.getView()).thenReturn(view);
            when(click.getClick()).thenReturn(org.bukkit.event.inventory.ClickType.LEFT);when(click.getRawSlot()).thenReturn(0);
            menus.click(click);assertEquals(1,work.size());work.getFirst().run();
            verify(port,times(revoke?0:1)).chosen(eq("h_fixture"),eq("dig"),eq(Map.of()));
            assertEquals(mode.equals("replacement")?1:0,views.size(),"only an active replacement retains its token");
            doNothing().when(owner).closeInventory();menus.close(owner.getUniqueId());assertTrue(views.isEmpty());
        }
    }
    private YamlConfiguration persisted() {
        return YamlConfiguration.loadConfiguration(directory.resolve("bodies.yml").toFile());
    }
    @Test void staffSpawnResolvesOnlyPinnedOnlineOwnerAndUsesPersistentCapacity() throws Exception {
        config.set("max-helpers-per-owner", 2);
        var helpers = new HelperBodies(plugin);
        var rcon = mock(RemoteConsoleCommandSender.class);
        when(rcon.hasPermission("craftmax.staff")).thenReturn(true);
        when(owner.hasPermission("craftmax.staff")).thenReturn(true);
        when(owner.isOnline()).thenReturn(true);
        bukkit.when(Bukkit::getOnlinePlayers).thenReturn(List.of(owner));
        var playerId = HelperBodies.class.getDeclaredMethod("playerId", UUID.class);
        playerId.setAccessible(true);
        UUID ownerId = owner.getUniqueId();
        String pinned = (String) playerId.invoke(helpers, ownerId);
        bukkit.when(() -> Bukkit.getPlayer(ownerId)).thenReturn(owner);
        var chunk = loadedChunk(); when(world.getChunkAt(any(Location.class))).thenReturn(chunk);
        command(helpers, owner, "spawn", "Pip", "allay");
        String anchor = persisted().getConfigurationSection("helpers").getKeys(false).iterator().next();
        assertEquals(1, spawned.size());
        var endpoint = mock(Endpoint.class);
        var session = new com.softmax.craftmax.adapter.core.Session(helpers);
        field(helpers, "endpoint", endpoint);
        field(helpers, "connection", session);
        doCallRealMethod().when(endpoint).connected(any(), anyString());
        when(endpoint.connected(session)).thenReturn(true);
        Object body = ((Map<?, ?>) field(helpers, "bodies")).get(anchor);
        String epoch = (String) field(body, "presenceEpoch");
        String nonce = session.nonce();
        String[] valid = {"spawn-for", pinned, anchor, nonce, epoch, "golem", "dot"};
        helpers.onCommand(rcon, null, "helper", valid);
        assertEquals(1, spawned.size());
        config.set("flightdeck-spawn", true);
        helpers.onCommand(owner, null, "helper", valid);
        for (String[] args : List.of(new String[]{"spawn-for", "p_other", anchor, nonce, epoch, "golem", "Dot"},
            new String[]{"spawn-for", pinned, "h_foreign", nonce, epoch, "golem", "Dot"},
            new String[]{"spawn-for", pinned, anchor, nonce, epoch, "villager", "Dot"},
            new String[]{"spawn-for", pinned, anchor, nonce, epoch, "golem", "Dot;stop"},
            new String[]{"spawn-for", pinned, anchor, UUID.randomUUID().toString(), epoch, "golem", "Dot"})) {
            helpers.onCommand(rcon, null, "helper", args);
        }
        when(endpoint.connected(session)).thenReturn(false);
        helpers.onCommand(rcon, null, "helper", valid);
        when(endpoint.connected(session)).thenReturn(true);
        // Rotate after native admission, while the owner still appears online.
        String rejoined = UUID.randomUUID().toString();
        when(owner.getLocation()).thenAnswer(call -> {
            field(body, "presenceEpoch", rejoined);
            return new Location(world, 0, 77, 0);
        });
        helpers.onCommand(rcon, null, "helper", valid);
        helpers.onCommand(rcon, null, "helper", valid);
        assertEquals(1, spawned.size());
        assertEquals(Set.of(anchor), persisted().getConfigurationSection("helpers").getKeys(false));
        valid[4] = rejoined;
        helpers.onCommand(rcon, null, "helper", valid);
        assertEquals(2, spawned.size());
        assertInstanceOf(IronGolem.class, spawned.get(1));
        Set<String> ids = persisted().getConfigurationSection("helpers").getKeys(false);
        assertEquals(2, ids.size());
        String id = ids.stream().filter(candidate -> !candidate.equals(anchor)).findFirst().orElseThrow();
        verify(rcon).sendMessage("helper: spawned " + id);
        verify(endpoint).event(eq("body.appeared"), eq(id), argThat(data ->
            data.get("capabilities") instanceof java.util.Map<?, ?> caps && Integer.valueOf(2).equals(caps.get("max_helpers_per_owner"))));
        helpers.onCommand(rcon, null, "helper", new String[]{"spawn-for", pinned, anchor, nonce, rejoined, "allay"});
        verify(rcon).sendMessage("helper: already has a helper (limit 2)");
        when(owner.isOnline()).thenReturn(false);
        helpers.onCommand(rcon, null, "helper", new String[]{"spawn-for", pinned, anchor, nonce, rejoined, "allay"});
        assertEquals(2, spawned.size());
    }
    @Test void defaultCapIsOneAndTeamAliasCannotBypassIt() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip", "allay");
        command(helpers, owner, "spawn", "Dot", "golem");
        command(helpers, owner, "spawn-team", "Zip", "golem");
        assertEquals(1, spawned.size());
        verify(owner, times(2)).sendMessage("helper: already has a helper (limit 1)");
        assertEquals(1, persisted().getConfigurationSection("helpers").getKeys(false).size());
    }

    @Test void threeMixedBodiesCoexistAndFourthIsRefusedWithoutDoubleCounting() throws Exception {
        config.set("max-helpers-per-owner", 3);
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip", "allay");
        command(helpers, owner, "spawn", "Dot", "golem");
        command(helpers, owner, "spawn", "Zip", "allay");
        command(helpers, owner, "spawn", "Pip", "golem");
        assertEquals(3, spawned.size());
        assertInstanceOf(Allay.class, spawned.get(0));
        assertInstanceOf(IronGolem.class, spawned.get(1));
        assertInstanceOf(Allay.class, spawned.get(2));
        verify((Allay) spawned.get(0), atLeastOnce()).setCanDuplicate(false);
        verify(spawned.get(1), atLeastOnce()).setGravity(true);
        verify(owner).sendMessage("helper: already has a helper (limit 3)");
        assertEquals(3, persisted().getConfigurationSection("helpers").getKeys(false).size());
    }

    @Test void unloadedHelpersStillConsumeCapacityAcrossRestartAndOwnersAreIndependent() throws Exception {
        config.set("max-helpers-per-owner", 3);
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip", "allay");
        command(helpers, owner, "spawn", "Dot", "allay");
        command(helpers, owner, "spawn", "Zip", "allay");
        helpers.unloaded(new EntitiesUnloadEvent(mock(Chunk.class), new ArrayList<Entity>(spawned)));
        command(helpers, owner, "spawn", "Pip", "golem");
        assertEquals(3, spawned.size());
        helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip", "golem");
        assertEquals(3, spawned.size());
        verify(owner, times(2)).sendMessage("helper: already has a helper (limit 3)");
        Player other = player("00000000-0000-0000-0000-000000000003");
        command(helpers, other, "spawn", "Dot", "golem");
        assertEquals(4, spawned.size());
        verify(other).sendMessage("helper: spawned Dot");
    }

    @Test void dismissFreesExactlyOneSlot() throws Exception {
        config.set("max-helpers-per-owner", 3);
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip", "allay");
        command(helpers, owner, "spawn", "Dot", "allay");
        command(helpers, owner, "spawn", "Zip", "allay");
        command(helpers, owner, "dismiss");
        verify(spawned.getFirst()).remove();
        command(helpers, owner, "spawn", "Pip", "golem");
        assertEquals(4, spawned.size());
        assertEquals(3, persisted().getConfigurationSection("helpers").getKeys(false).size());
        command(helpers, owner, "spawn", "Dot", "golem");
        assertEquals(4, spawned.size());
        verify(owner).sendMessage("helper: already has a helper (limit 3)");
    }

    @Test void defaultDisplayLifecycleNeverLeavesPartsBehind() throws Exception {
        config.set("golem.visual", null); // actual default, not test override
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Dot", "golem");
        Mob mob = spawned.getFirst();
        verify(mob, atLeastOnce()).setInvisible(true);
        verify(mob.getAttribute(org.bukkit.attribute.Attribute.SCALE), atLeastOnce()).setBaseValue(.4);
        assertEquals(10, displays.size());
        for (BlockDisplay d : displays) {
            verify(d).setPersistent(false);
            assertNotNull(d.getPersistentDataContainer().get(new NamespacedKey(plugin, "helper_id"), PersistentDataType.STRING));
            assertNotNull(d.getPersistentDataContainer().get(new NamespacedKey(plugin, "golem_part"), PersistentDataType.STRING));
        }
        helpers.unloaded(new EntitiesUnloadEvent(mock(Chunk.class), List.of(mob)));
        for (BlockDisplay d : displays) verify(d).remove();
        helpers.loaded(new org.bukkit.event.world.EntitiesLoadEvent(loadedChunk(), List.of(mob)));
        assertEquals(20, displays.size());
        helpers.shutdown();
        for (BlockDisplay d : displays) verify(d).remove();
        helpers = new HelperBodies(plugin);
        // Include an old tagged part as a crash/legacy artifact; sweep precedes adoption.
        helpers.loaded(new org.bukkit.event.world.EntitiesLoadEvent(loadedChunk(), List.of(mob, displays.getFirst())));
        assertEquals(30, displays.size());
        verify(displays.getFirst(), times(2)).remove();
        command(helpers, owner, "dismiss");
        for (BlockDisplay d : displays.subList(20, 30)) verify(d).remove();
        verify(mob).remove();
    }

    @Test void deathRemovesTheRigAndDurableIndex() throws Exception {
        config.set("golem.visual", "display");
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Dot", "golem");
        when(spawned.getFirst().isDead()).thenReturn(true);
        helpers.tick();
        for (BlockDisplay d : displays) verify(d).remove();
        assertTrue(persisted().getConfigurationSection("helpers").getKeys(false).isEmpty());
    }

    @Test void scaledIronIsVisibleAndCreatesNoDisplays() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Dot", "golem");
        verify(spawned.getFirst(), atLeastOnce()).setInvisible(false);
        verify(spawned.getFirst().getAttribute(org.bukkit.attribute.Attribute.SCALE), atLeastOnce()).setBaseValue(.4);
        assertTrue(displays.isEmpty());
    }

    private static void field(Object target, String name, Object value) throws Exception {
        var f=target.getClass().getDeclaredField(name);f.setAccessible(true);f.set(target,value);
    }
    @Test void unloadedPersistedHelperRefusesScopedStopButKeepsBareEmergencyReceipt() throws Exception {
        HelperBodies helpers=new HelperBodies(plugin);command(helpers,owner,"spawn","Pip");
        String body=persisted().getConfigurationSection("helpers").getKeys(false).iterator().next();
        helpers.unloaded(new EntitiesUnloadEvent(mock(Chunk.class),new ArrayList<Entity>(spawned)));
        var result=new AtomicReference<Result>();
        helpers.handle(new Action("old-scoped","mc.stop",body,10,Map.of(),Map.of(),"old-lease"),result::set);
        assertEquals("rejected",result.get().status());assertEquals("authority_revoked",result.get().code());
        helpers.handle(new Action("bare-emergency","mc.stop",body,10,Map.of()),result::set);
        assertEquals("done",result.get().status());assertEquals("stopped",result.get().code());
        assertTrue(result.get().evidence().containsKey("cancelled"));assertNull(result.get().evidence().get("cancelled"));
    }

    @Test @SuppressWarnings("unchecked")
    void scopedPreviewStopCannotCancelAnUnrelatedOrdinaryFollow() throws Exception {
        HelperBodies helpers=new HelperBodies(plugin);command(helpers,owner,"spawn","Pip");
        String body=persisted().getConfigurationSection("helpers").getKeys(false).iterator().next();
        var bf=HelperBodies.class.getDeclaredField("bodies");bf.setAccessible(true);
        Object b=((Map<String,Object>)bf.get(helpers)).get(body);
        var away=b.getClass().getDeclaredField("away");away.setAccessible(true);
        ((com.softmax.craftmax.adapter.core.AwayWork)away.get(b)).returned();
        when(owner.isOnline()).thenReturn(true);bukkit.when(()->Bukkit.getPlayer(owner.getUniqueId())).thenReturn(owner);
        var port=mock(com.softmax.craftmax.adapter.core.BodyPort.class);
        when(port.canRoam(any())).thenReturn(true);
        when(port.position()).thenReturn(new com.softmax.craftmax.adapter.core.Vec3(0,77,0));
        when(port.ownerPosition()).thenReturn(new com.softmax.craftmax.adapter.core.Vec3(2,77,0));
        var runner=new com.softmax.craftmax.adapter.core.TaskRunner(port,()->0L,(id,pos)->{});field(b,"runner",runner);
        GhostPreviews previews=mock(GhostPreviews.class);when(previews.permits(any())).thenReturn(true);field(helpers,"previews",previews);
        var movement=new AtomicReference<Result>();
        helpers.handle(new Action("ordinary-follow","mc.follow",body,30,Map.of("dist",3,"seconds",30)),movement::set);
        assertEquals("ordinary-follow",runner.activeId());
        var result=new AtomicReference<Result>();
        helpers.handle(new Action("scoped-stop","mc.stop",body,10,Map.of(),Map.of(),"new-preview-lease"),result::set);
        assertEquals("authority_revoked",result.get().code());assertNull(movement.get());
        assertEquals("ordinary-follow",runner.activeId());verify(previews,never()).stop(any());
        var lease=b.getClass().getDeclaredField("previewLease");lease.setAccessible(true);assertEquals("",lease.get(b));
        helpers.handle(new Action("explicit-stop","mc.stop",body,10,Map.of()),result::set);
        assertEquals("stopped",result.get().code());assertNull(runner.activeId());assertEquals("stopped",movement.get().code());
    }

    @Test void killAndOpeningRevokePreviewSynchronouslyBeforeAccessCanReturn() throws Exception {
        HelperBodies helpers=new HelperBodies(plugin);command(helpers,owner,"spawn","Pip");
        String body=persisted().getConfigurationSection("helpers").getKeys(false).iterator().next();
        GhostPreviews previews=mock(GhostPreviews.class);field(helpers,"previews",previews);
        when(owner.hasPermission("craftmax.staff")).thenReturn(true);
        command(helpers,owner,"kill",body);verify(previews).cancel(body);
        command(helpers,owner,"release",body);clearInvocations(previews);
        command(helpers,owner,"open","none");verify(previews).cancel(body);
        command(helpers,owner,"open","all");verify(previews,times(1)).cancel(body);
        // No server tick ran between exclusion, re-entry and these assertions.
        clearInvocations(previews);Files.createDirectory(directory.resolve("safety.yml.tmp"));
        assertThrows(IllegalStateException.class,()->command(helpers,owner,"release",body));
        verify(previews).cancel(body); // Failed persistence latches kill synchronously too.
    }
    private static void pump(Queue<Runnable> tasks, java.util.function.BooleanSupplier done) throws Exception {
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(10);
        while(!done.getAsBoolean() && System.nanoTime()<deadline) {
            Runnable r;while((r=tasks.poll())!=null)r.run();Thread.sleep(5);
        }
        assertTrue(done.getAsBoolean(), "voice bridge timed out");
    }
    @Test @Timeout(40) @SuppressWarnings("unchecked")
    void browserMockSttThroughRealBridgeHeardGroundingFilterAndPaperModeration() throws Exception {
        UUID id=owner.getUniqueId();
        var classes=new YamlConfiguration();classes.set(id.toString(),"adult");
        classes.save(directory.resolve("classes.yml").toFile());
        config.set("voice.enabled",true);config.set("voice.allow-adults",true);
        when(owner.isOnline()).thenReturn(true);when(owner.getWorld()).thenReturn(world);
        bukkit.when(()->Bukkit.getPlayer(id)).thenReturn(owner);
        Chunk chunk=mock(Chunk.class);when(chunk.getWorld()).thenReturn(world);
        when(world.getChunkAt(any(Location.class))).thenReturn(chunk);
        HelperBodies helpers=new HelperBodies(plugin);
        command(helpers,owner,"spawn","Pip");
        String body=persisted().getConfigurationSection("helpers").getKeys(false).iterator().next();
        bukkit.when(Bukkit::getOnlineMode).thenReturn(true);
        var tasks=new ConcurrentLinkedQueue<Runnable>();
        var scheduled=new CountDownLatch(1);
        var server=mock(Server.class);var scheduler=mock(BukkitScheduler.class);
        when(plugin.isEnabled()).thenReturn(true);when(plugin.getServer()).thenReturn(server);
        when(server.getScheduler()).thenReturn(scheduler);
        doAnswer(c->{tasks.add(c.getArgument(1));scheduled.countDown();return null;}).when(scheduler).runTask(eq(plugin),any(Runnable.class));
        var async=Executors.newSingleThreadExecutor();
        doAnswer(c->{async.submit((Runnable)c.getArgument(1));return null;}).when(scheduler).runTaskAsynchronously(eq(plugin),any(Runnable.class));
        var endpoint=mock(Endpoint.class); when(endpoint.connected(any())).thenReturn(true);var event=new AtomicReference<Map<String,Object>>();
        doAnswer(c->{event.set(Map.of("method",c.getArgument(0),"params",Map.of("body",c.getArgument(1),"data",c.getArgument(2))));return null;})
            .when(endpoint).event(eq("mc.heard"),eq(body),anyMap());
        field(helpers,"endpoint",endpoint);field(helpers,"connection",new Object());field(helpers,"sessionId","voice-fixture");
        VoiceBridge.Port port=helpers.voicePort();
        assertTrue(port.context(id,body).allowed());
        assertFalse(port.context(UUID.randomUUID(),body).allowed(),"UUID ownership cannot be claimed by browser");
        bukkit.when(Bukkit::getOnlineMode).thenReturn(false);
        assertFalse(port.context(id,body).allowed(),"offline-mode UUIDs are unauthenticated");
        bukkit.when(Bukkit::getOnlineMode).thenReturn(true);
        Path root=Path.of("..").toAbsolutePath().normalize();
        Process node=new ProcessBuilder("node",root.resolve("connector/test-support/voice-java.mjs").toString(),directory.resolve("voice").toString())
            .directory(root.toFile()).redirectError(ProcessBuilder.Redirect.INHERIT).start();
        VoiceBridge bridge=null;
        try(var input=new BufferedReader(new InputStreamReader(node.getInputStream()));var output=new PrintWriter(node.getOutputStream(),true)) {
            ObjectMapper json=new ObjectMapper();var setup=json.readTree(input.readLine());
            config.set("voice.url",setup.path("url").asText());
            Path credential=directory.resolve("voice-token");Files.writeString(credential,setup.path("token").asText());
            config.set("voice.token-file",credential.toString());
            bridge=new VoiceBridge(plugin,port);field(helpers,"voice",bridge);
            // hello is queued only after the authenticated real WS handshake.
            assertTrue(scheduled.await(5,TimeUnit.SECONDS));Runnable task;while((task=tasks.poll())!=null)task.run();
            command(helpers,owner,"pair",setup.path("code").asText(),"Pip");
            pump(tasks,()->event.get()!=null);
            Map<String,Object> wire=event.get();
            Map<String,Object> data=(Map<String,Object>)((Map<String,Object>)wire.get("params")).get("data");
            assertEquals(Map.of("x",0,"y",77,"z",0),data.get("owner_pos"));
            assertNotEquals(id.toString(),data.get("player"),"Paper, not browser, assigns pseudonym");
            output.println(json.writeValueAsString(wire));
            var payload=json.readTree(input.readLine());String reply=payload.path("text").asText();
            var result=new AtomicReference<Result>();
            helpers.handle(new Action("voice-reply","mc.reply",body,5,Map.of("text",reply)),result::set);
            assertEquals("shown",result.get().code());assertEquals(reply,result.get().evidence().get("shown"));
            helpers.handle(new Action("voice-unsafe","mc.reply",body,5,Map.of("text","https://evil.test")),result::set);
            assertEquals("moderation_dropped",result.get().code(),"Paper moderation still mandatory");
            command(helpers,owner,"unpair");
            config.set("voice.allow-adults",false);event.set(null);
            port.heard(id,body,"late transcript");assertNull(event.get(),"fresh host policy fences emission");
            assertTrue(node.waitFor(5,TimeUnit.SECONDS));assertEquals(0,node.exitValue());
        } finally {if(bridge!=null)bridge.shutdown();node.destroyForcibly();async.shutdownNow();}
    }

    @Test @Timeout(20) @SuppressWarnings("unchecked")
    void delegationCommandDurabilityRevocationEpochAndOwnerPriority() throws Exception {
        UUID id=owner.getUniqueId();
        var classes=new YamlConfiguration();classes.set(id.toString(),"adult");
        classes.save(directory.resolve("classes.yml").toFile());
        config.set("delegation.enabled",true);
        Player friend=player("00000000-0000-0000-0000-000000000003");
        bukkit.when(()->Bukkit.getPlayerExact("Friend")).thenReturn(friend);
        var tasks=new ConcurrentLinkedQueue<Runnable>();
        var server=mock(Server.class);var scheduler=mock(BukkitScheduler.class);
        when(plugin.isEnabled()).thenReturn(true);when(plugin.getServer()).thenReturn(server);
        when(plugin.getLogger()).thenReturn(java.util.logging.Logger.getAnonymousLogger());
        when(server.getScheduler()).thenReturn(scheduler);
        doAnswer(c->{tasks.add(c.getArgument(1));return null;}).when(scheduler).runTask(eq(plugin),any(Runnable.class));
        HelperBodies helpers=new HelperBodies(plugin);command(helpers,owner,"spawn","Pip");
        String body=persisted().getConfigurationSection("helpers").getKeys(false).iterator().next();
        var df=HelperBodies.class.getDeclaredField("delegation");df.setAccessible(true);
        DelegationCommands delegation=(DelegationCommands)df.get(helpers);
        command(helpers,owner,"delegate","add","Friend");
        pump(tasks,()->!delegation.roster(id,UUID::toString).isEmpty() && tasks.isEmpty());
        // Complete the main-thread durable callback before taking its advertised epoch.
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
        while(tasks.isEmpty() && System.nanoTime()<until) Thread.sleep(5);
        Runnable task;while((task=tasks.poll())!=null)task.run();
        assertTrue(Files.readString(directory.resolve("delegates.txt")).contains(friend.getUniqueId().toString()));
        var playerId=HelperBodies.class.getDeclaredMethod("playerId",UUID.class);playerId.setAccessible(true);
        String principal=(String)playerId.invoke(helpers,friend.getUniqueId());
        var grant=Map.of("player",principal,"epoch",delegation.epoch(id));
        assertTrue(delegation.valid(id,grant,u->{try{return (String)playerId.invoke(helpers,u);}catch(Exception e){throw new RuntimeException(e);}}));
        var bf=HelperBodies.class.getDeclaredField("bodies");bf.setAccessible(true);
        Object b=((Map<String,Object>)bf.get(helpers)).get(body);
        var runner=mock(com.softmax.craftmax.adapter.core.TaskRunner.class);
        when(runner.activeId()).thenReturn("owner-movement");field(b,"runner",runner);
        var result=new AtomicReference<Result>();
        helpers.handle(new Action("delegate-stop","mc.stop",body,5,Map.of(),grant),result::set);
        assertEquals("busy",result.get().code(),"delegate must never stop an owner's active movement");
        helpers.handle(new Action("delegate-owner-pose-busy","mc.query",body,5,Map.of("what","owner"),grant),result::set);
        assertEquals("busy",result.get().code());
        assertFalse(result.get().evidence().containsKey("owner_snapshot"));
        verify(runner,never()).submit(any(),any());
        // Real runner: rejected owner submissions and synchronous queries must
        // not replace the authority of the accepted delegated movement.
        var port=mock(com.softmax.craftmax.adapter.core.BodyPort.class);
        when(port.canRoam(any())).thenReturn(true);
        when(port.position()).thenReturn(new com.softmax.craftmax.adapter.core.Vec3(0,77,0));
        var active=new com.softmax.craftmax.adapter.core.TaskRunner(port,()->0L,(taskId,pos)->{});
        field(b,"runner",active);
        var away=b.getClass().getDeclaredField("away");away.setAccessible(true);
        ((com.softmax.craftmax.adapter.core.AwayWork)away.get(b)).returned();
        when(owner.isOnline()).thenReturn(true);
        bukkit.when(()->Bukkit.getPlayer(id)).thenReturn(owner);
        helpers.handle(new Action("delegate-private-pose","mc.query",body,5,Map.of("what","owner"),grant),result::set);
        assertEquals("authority_revoked",result.get().code());assertFalse(result.get().evidence().containsKey("owner_snapshot"));
        // Delegated chat must not compute the owner's private snapshot first, and
        // must not enter a native ray when the speaker's chunk prefix is unknown.
        bukkit.when(()->Bukkit.getPlayer(friend.getUniqueId())).thenReturn(friend);
        when(owner.getWorld()).thenReturn(world);when(friend.getWorld()).thenReturn(world);
        when(friend.getEyeLocation()).thenReturn(new Location(world,15.5,78.62,8.5,-90,0));
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(false);
        var endpoint=mock(Endpoint.class); when(endpoint.connected(any())).thenReturn(true); var heard=new AtomicReference<Map<String,Object>>();
        doAnswer(c->{heard.set(c.getArgument(2));return null;}).when(endpoint).event(eq("mc.heard"),eq(body),anyMap());
        field(helpers,"endpoint",endpoint);field(helpers,"connection",new Object());
        clearInvocations(owner,world);
        var receive=HelperBodies.class.getDeclaredMethod("heard",UUID.class,String.class,String.class);receive.setAccessible(true);
        receive.invoke(helpers,friend.getUniqueId(),null,"Pip, break that");
        assertNotNull(heard.get()); assertEquals(principal,heard.get().get("player"));
        assertFalse(heard.get().containsKey("owner_snapshot"));assertNull(heard.get().get("looking_at"));
        verify(owner,never()).getEyeLocation();verify(friend,never()).rayTraceBlocks(anyDouble(),any());
        verify(world,never()).rayTraceBlocks(any(),any(),anyDouble(),any(),anyBoolean());
        field(helpers,"connection",null); // Restore the disconnected command fixture.
        var movement=new AtomicReference<Result>();
        helpers.handle(new Action("delegate-move","mc.goto",body,5,Map.of("x",0,"y",77,"z",0),grant),movement::set);
        assertEquals("delegate-move",active.activeId(),String.valueOf(movement.get()));
        helpers.handle(new Action("owner-busy","mc.goto",body,5,Map.of("x",1,"y",77,"z",0)),result::set);
        assertEquals("busy",result.get().code());
        helpers.handle(new Action("owner-query","mc.query",body,5,Map.of("what","inventory")),result::set);
        assertEquals("delegate-move",active.activeId());
        var binding=b.getClass().getDeclaredField("delegatedAction");binding.setAccessible(true);
        assertEquals(grant,binding.get(b));
        command(helpers,owner,"delegate","remove","Friend");
        pump(tasks,()->movement.get()!=null);
        assertEquals("authority_revoked",movement.get().code());
        assertNull(active.activeId());
        assertFalse(delegation.allowed(id,friend.getUniqueId()),"revocation is synchronous");
        pump(tasks,()->{try {return Files.exists(directory.resolve("delegates.txt"))
            && !Files.readString(directory.resolve("delegates.txt")).contains(friend.getUniqueId().toString())
            && !Files.exists(directory.resolve("delegates.txt.poison"));} catch(java.io.IOException e){return false;}});
        helpers.handle(new Action("stale-dispatch","mc.stop",body,5,Map.of(),grant),result::set);
        assertEquals("authority_revoked",result.get().code());
        delegation.close();
    }

    @Test @SuppressWarnings("unchecked")
    void acceptedTaskSchedulesPromptCadenceBoundedStateButBusyRefusalDoesNot() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip");
        String body = persisted().getConfigurationSection("helpers").getKeys(false).iterator().next();
        var bodiesField = HelperBodies.class.getDeclaredField("bodies"); bodiesField.setAccessible(true);
        Object b = ((Map<String,Object>)bodiesField.get(helpers)).get(body);
        var pending = b.getClass().getDeclaredField("statePending"); pending.setAccessible(true);
        var away = b.getClass().getDeclaredField("away"); away.setAccessible(true);
        ((com.softmax.craftmax.adapter.core.AwayWork)away.get(b)).returned();
        when(owner.isOnline()).thenReturn(true);
        bukkit.when(() -> Bukkit.getPlayer(owner.getUniqueId())).thenReturn(owner);
        var active = new AtomicReference<String>();
        var runner = mock(com.softmax.craftmax.adapter.core.TaskRunner.class);
        when(runner.activeId()).thenAnswer(call -> active.get());
        doAnswer(call -> { active.set(((Action)call.getArgument(0)).id()); return null; })
            .when(runner).submit(any(), any(), any(), any());
        field(b, "runner", runner); pending.setBoolean(b, false);
        helpers.handle(new Action("follow-start", "mc.follow", body, 30,
            Map.of("player", "p_owner", "dist", 3, "seconds", 30)), result -> fail("accepted task is still active"));
        assertTrue(pending.getBoolean(b), "do not wait for the one-second background state diff");
        pending.setBoolean(b, false);
        var refused = new AtomicReference<Result>();
        helpers.handle(new Action("busy-follow", "mc.follow", body, 30,
            Map.of("player", "p_owner", "dist", 3, "seconds", 30)), refused::set);
        assertEquals("busy", refused.get().code());
        assertFalse(pending.getBoolean(b), "a rejected request must not publish an invented task start");
        verify(runner, times(1)).submit(any(), any(), any(), any());
    }

    @Test @SuppressWarnings("unchecked")
    void stateRetainsAuthoritativeOwnerIdWhenOfflineAndUnobserved() throws Exception {
        HelperBodies helpers=new HelperBodies(plugin);
        command(helpers,owner,"spawn","Pip");
        var equipment=mock(org.bukkit.inventory.EntityEquipment.class);
        when(spawned.getFirst().getEquipment()).thenReturn(equipment);
        var bodiesField=HelperBodies.class.getDeclaredField("bodies"); bodiesField.setAccessible(true);
        Object body=((Map<String,Object>)bodiesField.get(helpers)).values().iterator().next();
        var stateMethod=body.getClass().getDeclaredMethod("state"); stateMethod.setAccessible(true);
        var ownerId=HelperBodies.class.getDeclaredMethod("playerId",UUID.class); ownerId.setAccessible(true);
        var state=(Map<String,Object>)stateMethod.invoke(body);
        var ownerState=(Map<String,Object>)state.get("owner");
        assertEquals(ownerId.invoke(helpers,owner.getUniqueId()),ownerState.get("player"));
        assertTrue(((String)ownerState.get("player")).matches("p_[0-9a-f]{64}"));
        assertEquals(false,ownerState.get("online"));
        assertFalse(ownerState.containsKey("pos"));
    }

    private static Object field(Object target, String name) throws Exception {
        var f = target.getClass().getDeclaredField(name); f.setAccessible(true); return f.get(target);
    }
    @SuppressWarnings("unchecked")
    private void clickStop(HelperBodies helpers, String body, boolean disconnected) throws Exception {
        JobMenus menus = (JobMenus)field(helpers, "menus");
        var inventory = mock(org.bukkit.inventory.Inventory.class);
        var view = mock(org.bukkit.inventory.InventoryView.class);
        when(view.getTopInventory()).thenReturn(inventory);
        // Install the server-owned view; no client item data supplies the Stop authority.
        var type = Class.forName(JobMenus.class.getName() + "$Menu");
        var constructor = type.getDeclaredConstructors()[0]; constructor.setAccessible(true);
        ((Map<UUID,Object>)field(menus, "menus")).put(owner.getUniqueId(),
            constructor.newInstance(body, owner.getUniqueId(), inventory, Map.of(), (java.util.function.BooleanSupplier)()->!disconnected,new Object()));
        if (disconnected) menus.disconnected();
        var server = mock(Server.class); var scheduler = mock(BukkitScheduler.class);
        when(plugin.getServer()).thenReturn(server); when(server.getScheduler()).thenReturn(scheduler);
        var click = mock(org.bukkit.event.inventory.InventoryClickEvent.class);
        when(click.getWhoClicked()).thenReturn(owner); when(click.getView()).thenReturn(view);
        when(click.getClick()).thenReturn(org.bukkit.event.inventory.ClickType.LEFT);
        when(click.getRawSlot()).thenReturn(26);
        menus.click(click);
        verify(click).setCancelled(true);
        // A second packet against this consumed view must not rotate the epoch again.
        menus.click(click);
    }
    @Test @SuppressWarnings("unchecked")
    void ownerMenuStopPublishesEpochBarrierBeforeSynchronousCancellationReceipt() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin); command(helpers, owner, "spawn", "Pip");
        Object body = ((Map<String,Object>)field(helpers, "bodies")).values().iterator().next();
        String id = (String)field(body, "id"), initial = (String)field(body, "stopEpoch");
        assertEquals(initial, UUID.fromString(initial).toString());
        when(spawned.getFirst().getEquipment()).thenReturn(mock(org.bukkit.inventory.EntityEquipment.class));
        var endpoint = mock(Endpoint.class); when(endpoint.connected(any())).thenReturn(true); when(endpoint.statePerSMax()).thenReturn(10);
        field(helpers, "endpoint", endpoint); field(helpers, "connection", new Object());
        var order = new ArrayList<String>(); var stopped = new AtomicReference<Map<String,Object>>();
        doAnswer(call -> { order.add("event"); stopped.set(call.getArgument(2)); return null; })
            .when(endpoint).event(eq("body.stopped"), eq(id), anyMap());
        var port = mock(com.softmax.craftmax.adapter.core.BodyPort.class);
        when(port.canRoam(any())).thenReturn(true);
        when(port.position()).thenReturn(new com.softmax.craftmax.adapter.core.Vec3(0, 77, 0));
        var runner = new com.softmax.craftmax.adapter.core.TaskRunner(port, () -> 0L, (task, pos) -> {});
        field(body, "runner", runner);
        runner.submit(new Action("active", "mc.goto", id, 30, Map.of("x", 4, "y", 77, "z", 0)), result -> {
            order.add("receipt"); assertEquals("cancelled", result.status()); assertEquals("stopped", result.code());
            assertNotNull(stopped.get(), "Stop barrier must exist before the receipt can wake a controller");
        });
        assertEquals("active", runner.activeId());
        clickStop(helpers, id, false);
        assertEquals(List.of("event", "receipt"), order);
        String epoch = (String)field(body, "stopEpoch");
        assertNotEquals(initial, epoch); assertEquals(epoch, UUID.fromString(epoch).toString());
        assertEquals(Map.of("reason", "owner_stop", "stop_epoch", epoch), stopped.get());
        assertNull(runner.activeId());
        verify(endpoint, never()).event(eq("menu.chosen"), anyString(), anyMap());
        var state = body.getClass().getDeclaredMethod("state"); state.setAccessible(true);
        assertEquals(epoch, ((Map<String,Object>)((Map<String,Object>)state.invoke(body)).get("owner")).get("stop_epoch"));
    }
    @Test @SuppressWarnings("unchecked")
    void idleAndDisconnectedStopEpochSurvivesReconnectButNotBodyReincarnation() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin); command(helpers, owner, "spawn", "Pip");
        Object body = ((Map<String,Object>)field(helpers, "bodies")).values().iterator().next();
        String id = (String)field(body, "id"), initial = (String)field(body, "stopEpoch");
        when(spawned.getFirst().getEquipment()).thenReturn(mock(org.bukkit.inventory.EntityEquipment.class));
        var endpoint = mock(Endpoint.class); when(endpoint.connected(any())).thenReturn(true); when(endpoint.statePerSMax()).thenReturn(10);
        field(helpers, "endpoint", endpoint);
        var appeared = new AtomicReference<Map<String,Object>>();
        doAnswer(call -> { appeared.set(call.getArgument(2)); return null; })
            .when(endpoint).event(eq("body.appeared"), eq(id), anyMap());
        Object session = mock(com.softmax.craftmax.adapter.core.Session.class);
        helpers.opened(session);
        assertEquals(initial, ((Map<String,Object>)appeared.get().get("owner")).get("stop_epoch"));
        ((com.softmax.craftmax.adapter.core.TaskRunner)field(body, "runner")).submit(
            new Action("runtime-stop", "mc.stop", id, 5, Map.of()), result -> assertEquals("stopped", result.code()));
        assertEquals(initial, field(body, "stopEpoch"), "runtime mc.stop is not an owner-menu Stop");
        verify(endpoint, never()).event(eq("body.stopped"), anyString(), anyMap());
        clickStop(helpers, id, false); String idleEpoch = (String)field(body, "stopEpoch");
        assertNotEquals(initial, idleEpoch);
        helpers.closed(session); clearInvocations(endpoint);
        clickStop(helpers, id, true); String offlineEpoch = (String)field(body, "stopEpoch");
        assertNotEquals(idleEpoch, offlineEpoch);
        verifyNoInteractions(endpoint); // No queued/replayed Stop event while disconnected.
        helpers.opened(mock(com.softmax.craftmax.adapter.core.Session.class));
        assertEquals(offlineEpoch, ((Map<String,Object>)appeared.get().get("owner")).get("stop_epoch"));
        assertEquals(offlineEpoch, field(body, "stopEpoch"));
        verify(endpoint, never()).event(eq("body.stopped"), anyString(), anyMap());
        helpers.unloaded(new EntitiesUnloadEvent(mock(Chunk.class), List.of(spawned.getFirst())));
        helpers.loaded(new org.bukkit.event.world.EntitiesLoadEvent(loadedChunk(), List.of(spawned.getFirst())));
        Object replacement = ((Map<String,Object>)field(helpers, "bodies")).get(id);
        assertNotSame(body, replacement); assertNotEquals(offlineEpoch, field(replacement, "stopEpoch"));
    }

    @Test @SuppressWarnings("unchecked")
    void lateEpochScopedStopCannotCancelSuccessorAfterOwnerMenuStop() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin); command(helpers, owner, "spawn", "Pip");
        Object body = ((Map<String,Object>)field(helpers, "bodies")).values().iterator().next();
        String id = (String)field(body, "id"), oldEpoch = (String)field(body, "stopEpoch");
        when(spawned.getFirst().getEquipment()).thenReturn(mock(org.bukkit.inventory.EntityEquipment.class));
        var endpoint = mock(Endpoint.class); when(endpoint.connected(any())).thenReturn(true);
        field(helpers, "endpoint", endpoint); field(helpers, "connection", new Object());
        var port = mock(com.softmax.craftmax.adapter.core.BodyPort.class);
        when(port.canRoam(any())).thenReturn(true);
        when(port.position()).thenReturn(new com.softmax.craftmax.adapter.core.Vec3(0, 77, 0));
        var runner = new com.softmax.craftmax.adapter.core.TaskRunner(port, () -> 0L, (task, pos) -> {});
        field(body, "runner", runner);
        when(endpoint.statePerSMax()).thenReturn(10);
        var held = new Action("old-admitted-stop", "mc.stop", id, 5, Map.of("owner_stop_epoch", oldEpoch));
        clickStop(helpers, id, false);
        runner.submit(new Action("successor", "mc.goto", id, 30, Map.of("x", 4, "y", 77, "z", 0)), r -> {});
        var result = new AtomicReference<Result>(); helpers.handle(held, result::set);
        assertEquals("authority_revoked", result.get().code()); assertEquals("successor", runner.activeId());
        helpers.handle(new Action("current-scoped-stop", "mc.stop", id, 5, Map.of("owner_stop_epoch", field(body,"stopEpoch"))), result::set);
        assertEquals("stopped", result.get().code()); assertNull(runner.activeId());
        runner.submit(new Action("next", "mc.goto", id, 30, Map.of("x", 4, "y", 77, "z", 0)), r -> {});
        helpers.handle(new Action("explicit-stop", "mc.stop", id, 5, Map.of()), result::set);
        assertEquals("stopped", result.get().code()); assertNull(runner.activeId());
    }

    @Test void gotoHudUsesOwnerDescriptionForOmittedTarget() {
        assertEquals("Coming to you",HelperHud.describeAction(new Action("g","mc.goto","h_1",5,Map.of())));
        assertEquals("Moving",HelperHud.describeAction(new Action("g","mc.goto","h_1",5,Map.of("player","p_owner"))));
        assertEquals("Moving",HelperHud.describeAction(new Action("g","mc.goto","h_1",5,Map.of("x",1,"y",80,"z",2))));
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"dismiss", "unload", "death", "shutdown", "disconnect", "quit", "kill", "revoke"})
    @SuppressWarnings("unchecked") void headBubbleWiredThroughHudAndBodyRemovalPaths(String removal) throws Exception {
        when(owner.isOnline()).thenReturn(true); when(owner.getWorld()).thenReturn(world);
        bukkit.when(() -> Bukkit.getPlayer(owner.getUniqueId())).thenReturn(owner);
        Chunk chunk = mock(Chunk.class); when(chunk.getWorld()).thenReturn(world);
        when(world.getChunkAt(any(Location.class))).thenReturn(chunk);
        when(owner.hasPermission("craftmax.staff")).thenReturn(true);
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip");
        var live = (Map<String, Object>)field(helpers, "bodies");
        String id = live.keySet().iterator().next();
        Mob entity = spawned.getLast();
        for (int tick = 0; tick < 20; tick++) helpers.tick();
        verify(owner, never()).sendActionBar(any(net.kyori.adventure.text.Component.class));
        command(helpers, owner, "hud", id, "Listening…");
        command(helpers, owner, "hud", id, "🎙️ build a ▌");
        command(helpers, owner, "hud", id, "🎙️ build a tower");
        for (int tick = 0; tick < 40; tick++) helpers.tick();
        helpers.tick();
        TextDisplay display = bubbles.getLast();
        verify(owner).showEntity(plugin, display);
        command(helpers, owner, "hud", id, "clear"); helpers.tick();
        var subtitleOrder = inOrder(owner);
        for (String text : List.of("Listening…", "🎙️ build a ▌", "🎙️ build a tower", ""))
            subtitleOrder.verify(owner).sendActionBar(net.kyori.adventure.text.Component.text(text));
        verify(owner, times(4)).sendActionBar(any(net.kyori.adventure.text.Component.class));
        verify(display).remove();
        command(helpers, owner, "hud", id, "Working"); helpers.tick();
        display = bubbles.getLast();
        switch (removal) {
            case "dismiss" -> command(helpers, owner, "dismiss");
            case "unload" -> helpers.unloaded(new EntitiesUnloadEvent(chunk, List.of(entity)));
            case "death" -> { when(entity.isDead()).thenReturn(true); helpers.tick(); }
            case "shutdown" -> helpers.shutdown();
            case "disconnect" -> helpers.closed(null);
            case "quit" -> helpers.quit(new org.bukkit.event.player.PlayerQuitEvent(owner, net.kyori.adventure.text.Component.empty()));
            case "kill" -> command(helpers, owner, "kill", id);
            case "revoke" -> command(helpers, owner, "open", "none");
            default -> fail(removal);
        }
        verify(display).remove();
        if (Set.of("disconnect", "quit", "kill", "revoke").contains(removal)) {
            Object body = live.get(id);
            assertEquals("", field(body, "externalStatus"));
            assertNull(field(body, "externalMood"));
            int count = bubbles.size();
            helpers.tick(); helpers.tick();
            assertEquals(count, bubbles.size(), "revoked presentation must not respawn");
        }
    }

    @Test void invalidNonPositiveCapsFailBeforeSpawning() {
        for (int cap : List.of(0, -1)) {
            config.set("max-helpers-per-owner", cap);
            assertThrows(IllegalArgumentException.class, () -> new HelperBodies(plugin));
        }
        assertTrue(spawned.isEmpty());
    }
}