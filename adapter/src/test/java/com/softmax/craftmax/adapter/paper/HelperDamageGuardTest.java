package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.util.List;
import net.kyori.adventure.text.Component;
import org.bukkit.NamespacedKey;
import org.bukkit.entity.*;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.persistence.PersistentDataContainer;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.projectiles.BlockProjectileSource;
import org.junit.jupiter.api.Test;

class HelperDamageGuardTest {
    private final NamespacedKey key = new NamespacedKey("craftmaxadapter", "helper_id");
    private final HelperDamageGuard guard = new HelperDamageGuard(key);

    private Entity attacker(boolean helper) {
        Entity entity = mock(Entity.class);
        PersistentDataContainer data = mock(PersistentDataContainer.class);
        when(entity.getPersistentDataContainer()).thenReturn(data);
        when(data.has(key, PersistentDataType.STRING)).thenReturn(helper);
        return entity;
    }

    private EntityDamageByEntityEvent damage(Entity source, Entity target, boolean cancelled) {
        EntityDamageByEntityEvent event = mock(EntityDamageByEntityEvent.class);
        when(event.getDamager()).thenReturn(source);
        when(event.getEntity()).thenReturn(target);
        when(event.isCancelled()).thenReturn(cancelled);
        return event;
    }

    private List<Entity> protectedTargets() {
        Wolf pet = mock(Wolf.class);
        when(pet.isTamed()).thenReturn(true);
        Cow named = mock(Cow.class);
        when(named.customName()).thenReturn(Component.text("Bessie"));
        return List.of(mock(Player.class), mock(Villager.class), pet, named);
    }

    @Test void directHelperAndHelperProjectilesProtectEveryCategory() {
        Entity helper = attacker(true);
        // The shooter is an entity, as for living helper bodies; not a name or projectile tag.
        Skeleton shooter = mock(Skeleton.class);
        var helperData = helper.getPersistentDataContainer();
        when(shooter.getPersistentDataContainer()).thenReturn(helperData);
        Arrow arrow = mock(Arrow.class);
        when(arrow.getShooter()).thenReturn(shooter);
        for (Entity target : protectedTargets()) {
            for (Entity source : List.of(helper, arrow)) {
                var event = damage(source, target, false);
                guard.onDamage(event);
                verify(event).setCancelled(true);
            }
        }
    }

    @Test void ordinaryTargetsAndUnrelatedAttackersKeepTheirDamage() {
        Entity helper = attacker(true);
        for (Entity target : List.of(mock(Zombie.class), mock(Cow.class), mock(Wolf.class), mock(ArmorStand.class))) {
            var event = damage(helper, target, false);
            guard.onDamage(event);
            verify(event, never()).setCancelled(anyBoolean());
        }
        Player human = mock(Player.class);
        var humanData = attacker(false).getPersistentDataContainer();
        when(human.getPersistentDataContainer()).thenReturn(humanData);
        Entity namedImpostor = attacker(false);
        when(namedImpostor.getCustomName()).thenReturn("[AI] Pip");
        for (Entity source : List.of(human, attacker(false), namedImpostor)) {
            for (Entity target : protectedTargets()) {
                var event = damage(source, target, false);
                guard.onDamage(event);
                verify(event, never()).setCancelled(anyBoolean());
            }
        }
    }

    @Test void unownedAndOrdinaryProjectilesAreNotHelpers() {
        Skeleton ordinary = mock(Skeleton.class);
        var ordinaryData = attacker(false).getPersistentDataContainer();
        when(ordinary.getPersistentDataContainer()).thenReturn(ordinaryData);
        Arrow arrow = mock(Arrow.class);
        for (var shooter : new org.bukkit.projectiles.ProjectileSource[]{null, ordinary, mock(BlockProjectileSource.class)}) {
            when(arrow.getShooter()).thenReturn(shooter);
            var event = damage(arrow, mock(Player.class), false);
            guard.onDamage(event);
            verify(event, never()).setCancelled(anyBoolean());
        }
    }

    @Test void priorCancellationIsNeverClearedOrReinterpreted() {
        var event = damage(attacker(true), mock(Player.class), true);
        guard.onDamage(event);
        verify(event, never()).setCancelled(anyBoolean());
        verify(event, never()).getDamager();
    }

    @Test void listenerRunsLateAndSkipsCancelledEvents() throws Exception {
        var annotation = HelperDamageGuard.class.getMethod("onDamage", EntityDamageByEntityEvent.class)
            .getAnnotation(EventHandler.class);
        assertEquals(EventPriority.HIGHEST, annotation.priority());
        assertTrue(annotation.ignoreCancelled());
    }
}
