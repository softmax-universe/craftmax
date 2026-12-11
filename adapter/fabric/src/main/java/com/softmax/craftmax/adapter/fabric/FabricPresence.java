package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.HelperMood;
import com.softmax.craftmax.adapter.core.HelperPresenceState;
import net.minecraft.core.particles.ParticleTypes;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.game.ClientboundLevelParticlesPacket;

import net.minecraft.network.protocol.game.ClientboundSetActionBarTextPacket;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;

import net.minecraft.world.phys.Vec3;

/** Presentation has no task authority. Its anchor is never a navigation target. */
final class FabricPresence {
    final FabricBody body;
    final FabricBubble bubble;
    final HelperPresenceState state = new HelperPresenceState();
    HelperMood requested = HelperMood.IDLE, displayed = HelperMood.IDLE;
    String text = "";
    long clock, since;
    Vec3 anchor;
    float anchorYaw;
    ServerLevel anchorLevel;
    private boolean celebrated;
    private boolean settling;
    private ServerPlayer statusRecipient;

    FabricPresence(FabricBody body) { this.body = body; bubble = new FabricBubble(body); }

    void status(String value, HelperMood mood) {
        body.runtime.assertThread();
        if (value == null || value.isBlank() || value.equalsIgnoreCase("clear")) { clear(); return; }
        text = value;
        if (mood != requested) { requested = mood; since = clock; celebrated = false; }
        state.mood(requested, clock);
    }

    void clear() {
        if (statusRecipient != null && statusRecipient.connection != null)
            statusRecipient.connection.send(new ClientboundSetActionBarTextPacket(Component.empty()));
        statusRecipient = null;
        if (!text.isEmpty()) settling = true;
        text = ""; requested = HelperMood.IDLE; displayed = HelperMood.IDLE;
        state.mood(requested, clock);
        since = clock; celebrated = false;
        bubble.close();
    }

    void anchor() {
        anchor = body.entity.position(); anchorYaw = body.entity.getYRot(); anchorLevel = body.level();
        settling = false; // Legitimate work/world custody supersedes any pending cosmetic return.
    }

    void tick() {
        clock++;
        if (anchorLevel != null && anchorLevel != body.level()) { clear(); anchor(); settling = false; }
        ServerPlayer owner = body.owner();
        if (owner == null || !body.runtime.current(body) || !body.runtime.visible(body)) {
            clear(); anchor(); settling = false; return;
        }
        // With no explicit Face status, upstream action/idle HUD owns presentation.
        // Do not rotate or move the same body through two cosmetic controllers.
        // One guarded idle-pose tick returns a cleared bounce to its original anchor.
        if (text.isEmpty() && !settling) { anchor(); return; }
        displayed = state.mood(requested, clock);
        boolean idle = !body.walks() && body.runner.activeId() == null && !body.admitting();
        if (anchor == null || !idle) anchor();
        if (!idle) celebrated = true; // Suppressed DONE is consumed, never deferred until cancellation.
        if (idle) {
            long generation = body.generation();
            var level = body.level();
            var pose = HelperPresenceState.pose(displayed, clock - since);
            Vec3 target = anchor.add(0, pose.height(), 0);
            var current = body.entity.position();
            var swept = body.entity.getBoundingBox().minmax(body.entity.getBoundingBox().move(target.subtract(current)));
            // Full native swept volume, not a point/feet test: thin ceilings and
            // nearby entities must veto the entire decorative displacement.
            if (body.canRoam(new com.softmax.craftmax.adapter.core.Vec3(target.x(), target.y(), target.z()))
                && body.level().noCollision(body.entity, swept) && body.runtime.current(body)
                && body.generation() == generation && body.owner() == owner && body.runtime.visible(body)
                && body.level() == level && body.entity.position().equals(current)
                && body.runner.activeId() == null && !body.admitting()) {
                body.entity.snapTo(target.x(), target.y(), target.z());
                settling = false;
            }
            if (!body.runtime.current(body) || body.generation() != generation || body.runner.activeId() != null
                || body.admitting() || body.owner() != owner || body.level() != level || !body.runtime.visible(body)) { bubble.close(); anchor(); return; }
            float yaw = anchorYaw + pose.yaw();
            float pitch = 0;
            if (displayed == HelperMood.LISTENING && current.distanceToSqr(owner.position()) <= 64) {
                Vec3 look = owner.getEyePosition().subtract(body.entity.getEyePosition());
                yaw = (float)Math.toDegrees(Math.atan2(-look.x(), look.z()));
                pitch = (float)-Math.toDegrees(Math.atan2(look.y(), Math.hypot(look.x(), look.z())));
            }
            float bodyYaw = displayed == HelperMood.SNAG ? anchorYaw : yaw;
            body.entity.setYRot(bodyYaw); body.entity.setYHeadRot(yaw); body.entity.setYBodyRot(bodyYaw); body.entity.setXRot(pitch);
            if (displayed == HelperMood.DONE && !celebrated) { celebrate(owner); celebrated = true; }
        }
        if (!text.isEmpty()) {
            if ((clock % 10 == 1 || statusRecipient != owner) && owner.connection != null) {
                owner.connection.send(new ClientboundSetActionBarTextPacket(Component.literal("[AI] " + body.helper.name() + ": " + text)));
                statusRecipient = owner;
            }
            if (displayed != HelperMood.IDLE) bubble.show(owner, text, displayed);
            else bubble.close();
        } else bubble.close();
    }

    private void celebrate(ServerPlayer owner) {
        if (owner.connection == null) return;
        var p = body.entity.getEyePosition();
        owner.connection.send(new ClientboundLevelParticlesPacket(ParticleTypes.HAPPY_VILLAGER, false, false,
            p.x(), p.y(), p.z(), .25f, .2f, .25f, 0f, 6));
        owner.connection.send(new ClientboundLevelParticlesPacket(ParticleTypes.NOTE, false, false,
            p.x(), p.y(), p.z(), .2f, .2f, .2f, 0f, 3));
    }
}
