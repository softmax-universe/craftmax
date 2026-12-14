package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.HelperMood;
import com.softmax.craftmax.adapter.fabric.mixin.DisplayAccess;
import com.softmax.craftmax.adapter.fabric.mixin.TextDisplayAccess;

import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.game.*;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.network.ServerGamePacketListenerImpl;
import net.minecraft.world.entity.Display;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.world.phys.Vec3;

/** A packet-only TextDisplay. It is NEVER inserted in a world's entity tracker. */
final class FabricBubble {
    final FabricBody body;
    Display.TextDisplay display;
    private ServerGamePacketListenerImpl recipient;
    private ServerPlayer viewer;
    private String shown;
    private HelperMood mood;
    private Vec3 position;

    FabricBubble(FabricBody body) { this.body = body; }

    Display.TextDisplay create() {
        var result = new Display.TextDisplay(EntityTypes.TEXT_DISPLAY, body.level());
        var access = (DisplayAccess) result;
        access.craftmax$billboard(Display.BillboardConstraints.CENTER);
        access.craftmax$viewRange(1f);
        access.craftmax$positionInterpolation(2);
        var textAccess = (TextDisplayAccess) result;
        textAccess.craftmax$lineWidth(400); // explicit newline is the only wrap
        textAccess.craftmax$flags(Display.TextDisplay.FLAG_SHADOW);
        return result;
    }

    void show(ServerPlayer owner, String status, HelperMood next) {
        if (owner.connection == null) { close(); return; }
        if (viewer != owner || recipient != owner.connection || display != null && display.level() != body.level()) close();
        Vec3 at = body.entity.getEyePosition().add(0, 1.25, 0);
        boolean spawn = display == null;
        if (spawn) {
            display = create(); recipient = owner.connection; viewer = owner;
            display.snapTo(at.x(), at.y(), at.z());
        }
        String line = compact(status);
        if (spawn || !line.equals(shown) || mood != next) {
            var access = (TextDisplayAccess) display;
            access.craftmax$text(Component.literal(line));
            access.craftmax$background(next.backgroundArgb());
            shown = line; mood = next;
        }
        if (spawn) {
            recipient.send(new ClientboundAddEntityPacket(display.getId(), display.getUUID(), at.x(), at.y(), at.z(),
                0, 0, EntityTypes.TEXT_DISPLAY, 0, Vec3.ZERO, 0));
            var data = display.getEntityData().getNonDefaultValues();
            if (data != null && !data.isEmpty()) recipient.send(new ClientboundSetEntityDataPacket(display.getId(), data));
            display.getEntityData().packDirty();
        } else {
            var dirty = display.getEntityData().packDirty();
            if (dirty != null && !dirty.isEmpty()) recipient.send(new ClientboundSetEntityDataPacket(display.getId(), dirty));
            if (!at.equals(position)) {
                display.snapTo(at.x(), at.y(), at.z());
                recipient.send(ClientboundEntityPositionSyncPacket.of(display));
            }
        }
        position = at;
    }

    void close() {
        if (display != null && recipient != null) recipient.send(new ClientboundRemoveEntitiesPacket(display.getId()));
        display = null; recipient = null; viewer = null; shown = null; mood = null; position = null;
    }

    static String frame(String status, HelperMood mood, long age) {
        if (mood != HelperMood.THINKING && mood != HelperMood.REVISING) return status;
        return status.replaceFirst("[.\u2026]+$", "") + ".".repeat(1 + (int)(age / 10 % 3));
    }

    /** <=28 Unicode code points total, <=14 per line, never split a surrogate pair. */
    static String compact(String status) {
        int[] points = status.replaceAll("\\s+", " ").strip().codePoints().toArray();
        int count = Math.min(27, points.length); // reserve one code point for newline
        if (points.length > 27) points[26] = 0x2026;
        if (count <= 14) return new String(points, 0, count);
        return new String(points, 0, 14) + "\n" + new String(points, 14, count - 14);
    }
}
