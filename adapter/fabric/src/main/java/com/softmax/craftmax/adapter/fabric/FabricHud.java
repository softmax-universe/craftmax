package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.TaskRunner;
import java.util.Locale;
import java.util.Set;
import java.util.function.Supplier;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.game.ClientboundSetActionBarTextPacket;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.Display;
import com.softmax.craftmax.adapter.fabric.mixin.DisplayAccess;
import com.softmax.craftmax.adapter.fabric.mixin.TextDisplayAccess;

/** Owner-only Face projection. Status is volatile and never grants action authority. */
final class FabricHud {
    static final Set<String> MOODS=Set.of("idle","listening","thinking","revising","working","snag","done");
    static final String IDLE="waiting for orders.";
    record Request(String body,String mood,String text) {}
    static Request parse(String raw) {
        String[] parts=raw.strip().split("\\s+",2);
        if(parts.length!=2)throw new IllegalArgumentException("hud <bodyId> [--mood idle|listening|thinking|revising|working|snag|done] <text|clear>");
        String mood="",text=parts[1];
        if(text.startsWith("--mood")) {
            String[] m=text.split("\\s+",3);
            if(m.length!=3 || !m[0].equals("--mood") || !MOODS.contains(m[1]))throw new IllegalArgumentException("invalid HUD mood or missing text");
            mood=m[1];text=m[2];
        }
        text=text.strip();
        if(text.equalsIgnoreCase("clear")) {text="";mood="idle";}
        if(text.codePointCount(0,text.length())>1000)throw new IllegalArgumentException("HUD text exceeds 1000 code points");
        return new Request(parts[0],mood,text);
    }
    static String bubbleText(String status) {
        String text=status.replaceAll("[\\p{Cntrl}\\s]+"," ").trim();
        if(text.isEmpty() || text.equalsIgnoreCase(IDLE))return "";
        int[] points=text.codePoints().toArray();
        if(points.length>27)text=new String(points,0,26).stripTrailing()+"…";
        if(text.codePointCount(0,text.length())<=18)return text;
        int end=text.offsetByCodePoints(0,18),split=text.lastIndexOf(' ',end);
        return split<=0?text.substring(0,end)+"\n"+text.substring(end):text.substring(0,split)+"\n"+text.substring(split+1);
    }
    static String inferMood(String text) {
        String lower=text.toLowerCase(Locale.ROOT);
        if(lower.startsWith("listening") || lower.startsWith("🎙"))return "listening";
        if(lower.startsWith("thinking"))return "thinking";
        if(lower.startsWith("revising"))return "revising";
        return text.isEmpty()?"idle":"working";
    }
    static String describe(Action a) {
        String item=String.valueOf(a.args().getOrDefault("block",a.args().getOrDefault("item",""))).replace("minecraft:","").replace('_',' ');
        return switch(a.op()) {
            case "mc.follow" -> "Following you";
            case "mc.goto" -> TaskRunner.targetsOwner(a)?"Coming to you":"Moving";
            case "mc.dig" -> "Digging";
            case "mc.place" -> "Placing "+item;
            case "mc.take" -> "Taking "+item;
            case "mc.store" -> "Storing "+item;
            case "mc.pickup" -> "Picking up items";
            case "mc.view_container" -> "Checking chest";
            case "mc.collect" -> "Collecting "+item;
            case "mc.clear_area" -> "Clearing area";
            case "mc.fill_area" -> "Filling area with "+item;
            case "mc.blueprint" -> "Building "+a.args().getOrDefault("shape","structure");
            default -> a.op().replace("mc.","").replace('_',' ');
        };
    }
    static final int IDLE_GRACE_TICKS = 20;
    long actionBubbleUntil = Long.MIN_VALUE;
    String lastActionText = "";
    final FabricBody body;
    final FabricBodyLanguage language;
    Supplier<Display.TextDisplay> factory;
    Display.TextDisplay bubble;
    String external="",externalMood="idle",actionId="",actionText="";
    FabricHud(FabricBody body) {
        this.body=body;language=new FabricBodyLanguage(body);
        factory=()->new FabricOwnerBubble(body.level(),body.helper.owner());
    }
    void set(Request request) {actionBubbleUntil=Long.MIN_VALUE;lastActionText="";external=request.text();externalMood=request.mood().isEmpty()?inferMood(external):request.mood();}
    void renderSubtitle(ServerPlayer owner, String text) {
        var session = body.runtime.connection;
        if (owner.connection == null || session == null || !body.runtime.endpoint.connected(session)) return;
        owner.connection.send(new ClientboundSetActionBarTextPacket(text.isEmpty() ? Component.empty() : Component.literal(text)));
    }
    void action(Action action) {actionId=action.id();actionText=describe(action);}
    boolean active() {return body.runner.activeId()!=null;}
    String status() {return !external.isEmpty()?external:active()?(body.runner.activeId().equals(actionId)?actionText:"Working"):IDLE;}
    String mood() {return !external.isEmpty()?externalMood:active()?"working":"idle";}
    void tick(long ticks) {
        ServerPlayer owner=body.owner();
        if(owner==null || !body.runtime.visible(body) || !body.runtime.current(body)
            || body.runtime.connection==null || !body.runtime.endpoint.connected(body.runtime.connection)) {clear();return;}
        // Explicit Face presence owns its packet-only bubble and pose.
        if(!body.presence.text.isEmpty()) {removeBubble();language.reset();return;}
        String status=status();
        long generation=body.generation();
        language.tick(mood(),ticks,active());
        if(body.generation()!=generation || !body.runtime.current(body) || !body.runtime.visible(body)) {removeBubble();return;}
        if(bubble!=null && bubble.isRemoved())removeBubble();
        String text=mood().equals("idle")?"":bubbleText(status);
        // Only automatic action status gets a grace period; explicit Face state and
        // lifecycle/privacy teardown must still take effect immediately.
        if(external.isEmpty() && active() && !text.isEmpty()) {
            lastActionText=text;actionBubbleUntil=ticks+IDLE_GRACE_TICKS;
        } else if(external.isEmpty() && !active() && ticks<actionBubbleUntil && bubble!=null) {
            text=lastActionText;
        }
        if(text.isEmpty()) {removeBubble();return;}
        var eye=body.entity.getEyePosition().add(0,1.25,0);
        if(bubble==null) {
            bubble=factory.get();
            if(bubble==null)return;
            // All native metadata and privacy are installed before addFreshEntity.
            bubble.addTag("craftmax.bubble");bubble.setNoGravity(true);bubble.setPermanentlyInvulnerable(true);
            ((DisplayAccess)bubble).craftmax$billboard(Display.BillboardConstraints.CENTER);
            ((TextDisplayAccess)bubble).craftmax$background(0xA00F172A);
            ((TextDisplayAccess)bubble).craftmax$lineWidth(180);
            ((TextDisplayAccess)bubble).craftmax$text(Component.literal(text));
            bubble.snapTo(eye.x(),eye.y(),eye.z());
            if(!body.level().addFreshEntity(bubble))removeBubble();
        } else {
            bubble.snapTo(eye.x(),eye.y(),eye.z());
            ((TextDisplayAccess)bubble).craftmax$text(Component.literal(text));
        }
    }
    void removeBubble() {actionBubbleUntil=Long.MIN_VALUE;lastActionText="";if(bubble!=null){body.runtime.retiredBubbles.add(bubble);bubble=null;}}
    boolean owns(net.minecraft.world.entity.Entity entity) {return bubble==entity;}
    void clear() {external="";externalMood="idle";actionId="";actionText="";removeBubble();language.reset();}
}
