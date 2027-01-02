package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.ActionAudit;
import com.softmax.craftmax.adapter.core.AwayWork;
import com.softmax.craftmax.adapter.wire.Endpoint;
import java.util.Map;
import net.kyori.adventure.text.Component;
import org.bukkit.Bukkit;
import org.bukkit.Server;
import org.bukkit.World;
import org.bukkit.entity.Player;
import org.bukkit.event.player.AsyncPlayerChatEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.event.player.PlayerInteractEntityEvent;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.scheduler.BukkitScheduler;
import org.junit.jupiter.api.Test;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

// behavior: helper-chat.owner-told-why-no-answer
class HelperBodiesSilenceTest extends HelperBodiesFixture {
    private static final String OFF = "[AI] Pip: switched off by staff.";
    private static final String UNAVAILABLE = "[AI] Pip: unavailable right now.";
    private static final String ELSEWHERE = "[AI] Pip: in another world, world at x 2, y 78, z 0.";

    private HelperBodies helpers;
    private Endpoint endpoint;
    private String body;

    private void helper() throws Exception {
        when(plugin.getLogger()).thenReturn(java.util.logging.Logger.getAnonymousLogger());
        var server = mock(Server.class);
        var scheduler = mock(BukkitScheduler.class);
        when(plugin.getServer()).thenReturn(server);
        when(server.getScheduler()).thenReturn(scheduler);
        doAnswer(call -> { call.<Runnable>getArgument(1).run(); return null; })
            .when(scheduler).runTask(eq(plugin), any(Runnable.class));
        when(owner.getWorld()).thenReturn(world);
        when(owner.isOnline()).thenReturn(true);
        when(owner.hasPermission("craftmax.staff")).thenReturn(true);
        when(world.getName()).thenReturn("world");
        helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip");
        bukkit.when(() -> Bukkit.getPlayer(owner.getUniqueId())).thenReturn(owner);
        Map<?, ?> bodies = (Map<?, ?>) read(helpers, "bodies");
        body = (String) bodies.keySet().iterator().next();
        ((AwayWork) read(bodies.get(body), "away")).returned();
        endpoint = mock(Endpoint.class);
        when(endpoint.connected(any())).thenReturn(true);
        write(helpers, "endpoint", endpoint);
        write(helpers, "connection", new Object());
        clearInvocations(owner);
    }

    @Test void killedHelperSaysItIsSwitchedOff() throws Exception {
        helper();
        command(helpers, owner, "kill", body);
        assertEveryAddressGets(OFF);
    }

    @Test void excludedOwnerIsToldTheHelperIsSwitchedOff() throws Exception {
        helper();
        command(helpers, owner, "open", "none");
        assertEveryAddressGets(OFF);
    }

    @Test void unhealthyAuditSaysUnavailable() throws Exception {
        helper();
        breakAudit();
        assertEveryAddressGets(UNAVAILABLE);
    }

    @Test void otherWorldNamesTheHelpersWorldAndBlock() throws Exception {
        helper();
        var nether = mock(World.class);
        when(owner.getWorld()).thenReturn(nether);
        say(owner, "Pip, follow");
        verify(owner).sendMessage(Component.text(ELSEWHERE));
        clearInvocations(owner);
        whisper(owner, "/msg pip follow");
        verify(owner).sendMessage(Component.text(ELSEWHERE));
        verifyNoHelperEvent();
    }

    @Test void otherPlayersAndDelegatesGetNothing() throws Exception {
        helper();
        Player friend = player("00000000-0000-0000-0000-000000000003");
        when(friend.getWorld()).thenReturn(world);
        when(friend.isOnline()).thenReturn(true);
        bukkit.when(() -> Bukkit.getPlayer(friend.getUniqueId())).thenReturn(friend);
        command(helpers, owner, "kill", body);
        clearInvocations(owner);
        say(friend, "Pip, follow");
        click(friend, EquipmentSlot.HAND);
        var delegation = mock(DelegationCommands.class);
        when(delegation.allowed(any(), any())).thenReturn(true);
        write(helpers, "delegation", delegation);
        say(friend, "Pip, follow");
        whisper(friend, "/msg Pip follow");
        click(friend, EquipmentSlot.HAND);
        verify(friend, never()).sendMessage(any(Component.class));
        verify(friend, never()).sendMessage(anyString());
        verify(owner, never()).sendMessage(any(Component.class));
        verifyNoHelperEvent();
    }

    @Test void unaddressedChatAndOffHandClicksGetNothing() throws Exception {
        helper();
        command(helpers, owner, "kill", body);
        clearInvocations(owner);
        say(owner, "follow me");
        say(owner, "Pippin, follow");
        whisper(owner, "/msg Dot follow");
        click(owner, EquipmentSlot.OFF_HAND);
        verify(owner, never()).sendMessage(any(Component.class));
        verifyNoHelperEvent();
    }

    private void assertEveryAddressGets(String line) {
        clearInvocations(owner);
        say(owner, "Pip, follow");
        verify(owner).sendMessage(Component.text(line));
        clearInvocations(owner);
        whisper(owner, "/msg pip follow");
        verify(owner).sendMessage(Component.text(line));
        clearInvocations(owner);
        click(owner, EquipmentSlot.HAND);
        verify(owner).sendMessage(Component.text(line));
        verifyNoHelperEvent();
    }

    private void verifyNoHelperEvent() {
        verify(endpoint, never()).event(eq("mc.heard"), anyString(), anyMap());
        verify(endpoint, never()).event(eq("mc.clicked"), anyString(), anyMap());
    }

    private void say(Player speaker, String text) {
        var event = mock(AsyncPlayerChatEvent.class);
        when(event.getPlayer()).thenReturn(speaker);
        when(event.getMessage()).thenReturn(text);
        helpers.heard(event);
    }

    private void whisper(Player speaker, String line) {
        var event = mock(PlayerCommandPreprocessEvent.class);
        when(event.getPlayer()).thenReturn(speaker);
        when(event.getMessage()).thenReturn(line);
        helpers.whisper(event);
    }

    private void click(Player clicker, EquipmentSlot hand) {
        var event = mock(PlayerInteractEntityEvent.class);
        when(event.getPlayer()).thenReturn(clicker);
        when(event.getHand()).thenReturn(hand);
        when(event.getRightClicked()).thenReturn(spawned.getFirst());
        helpers.clicked(event);
    }

    private void breakAudit() throws Exception {
        var audit = (ActionAudit) read(read(helpers, "serverEvidence"), "audit");
        audit.attempt(() -> { throw new IllegalStateException("disk unavailable"); });
    }

    private static Object read(Object target, String name) throws Exception {
        var field = target.getClass().getDeclaredField(name);
        field.setAccessible(true);
        return field.get(target);
    }

    private static void write(Object target, String name, Object value) throws Exception {
        var field = target.getClass().getDeclaredField(name);
        field.setAccessible(true);
        field.set(target, value);
    }
}
