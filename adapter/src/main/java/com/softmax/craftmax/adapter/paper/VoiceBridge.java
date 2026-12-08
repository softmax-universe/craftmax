package com.softmax.craftmax.adapter.paper;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.softmax.craftmax.adapter.core.VoiceAuthority;
import java.net.URI;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.java_websocket.client.WebSocketClient;
import org.java_websocket.handshake.ServerHandshake;

/** Optional host-controlled outbound WS side channel. It only carries owner
 * transcripts, never mc.* actions. All policy/Player access is on Paper's thread. */
final class VoiceBridge {
    interface Port {
        VoiceAuthority.Context context(UUID player, String body);
        void heard(UUID player, String body, String text);
        void notice(UUID player, String text);
    }
    private final AdapterPlugin plugin;
    private final Port port;
    private final VoiceAuthority authority = new VoiceAuthority();
    private final ObjectMapper json = new ObjectMapper();
    private final AtomicInteger queued = new AtomicInteger();
    private final WebSocketClient client;
    private volatile boolean closed;
    private volatile boolean live;
    private volatile boolean reconnecting;
    private volatile long reconnectAt;
    private final Map<String,Long> turns = new HashMap<>();
    private final Map<UUID,Long> attempts = new HashMap<>();

    VoiceBridge(AdapterPlugin plugin, Port port) throws java.io.IOException {
        this.plugin=plugin;this.port=port;
        URI uri=URI.create(plugin.getConfig().getString("voice.url", ""));
        boolean local=Set.of("localhost","127.0.0.1","[::1]").contains(uri.getHost());
        if ((!"wss".equals(uri.getScheme()) && !(local && "ws".equals(uri.getScheme())))
            || uri.getUserInfo()!=null || uri.getQuery()!=null || uri.getFragment()!=null || !"/adapter".equals(uri.getPath()))
            throw new IllegalArgumentException("voice requires wss (loopback ws allowed), path /adapter");
        Path file=Path.of(plugin.getConfig().getString("voice.token-file", ""));
        if(!file.isAbsolute())file=plugin.getDataFolder().toPath().resolve(file);
        String token=Files.readString(file).trim();
        if(!token.matches("[A-Za-z0-9_-]{32,256}"))throw new IllegalArgumentException("invalid voice credential file");
        client=new WebSocketClient(uri, new org.java_websocket.drafts.Draft_6455(
            List.of(new org.java_websocket.extensions.DefaultExtension()),
            List.of(new org.java_websocket.protocols.Protocol("")), 4096), Map.of("Authorization","Bearer "+token), 5000) {
            @Override public void onOpen(ServerHandshake h) { /* Wait for authenticated sidecar hello. */ }
            @Override public void onMessage(String text) {
                if(text.length()>4096){live=false;close();return;}
                if(queued.incrementAndGet()>64){queued.decrementAndGet();live=false;close();return;}
                schedule(()->{try{receive(text);}finally{queued.decrementAndGet();}});
            }
            @Override public void onClose(int code,String reason,boolean remote) {live=false;schedule(()->{authority.clear();turns.clear();});}
            @Override public void onError(Exception e) {live=false;close();}
        };
        client.setConnectionLostTimeout(20);
        client.connect();
    }
    private void schedule(Runnable r) {
        if(!closed && plugin.isEnabled())plugin.getServer().getScheduler().runTask(plugin,()->{if(!closed)r.run();});
    }
    private void send(Map<String,Object> value) {
        if(!live || !client.isOpen())return;
        try{client.send(json.writeValueAsString(value));}catch(Exception e){live=false;client.close();authority.clear();}
    }
    boolean pair(UUID player,String body,String code) {
        if(!live || !code.matches("[A-Z2-9]{4}-[A-Z2-9]{4}"))return false;
        long now=System.currentTimeMillis();
        if(now-attempts.getOrDefault(player,0L)<2000)return false;
        attempts.put(player,now);
        VoiceAuthority.Context context=port.context(player,body);
        if(!context.allowed())return false;
        unpair(player);
        var grant=authority.begin(context,System.currentTimeMillis());
        send(Map.of("type","pair","body",body,"grant",grant.nonce(),"code",code));return true;
    }
    void unpair(UUID player) {
        var g=authority.revoke(player); // Synchronous fence before any async message/write.
        if(g!=null){turns.remove(g.nonce());send(Map.of("type","revoke","grant",g.nonce()));}
    }
    private void receive(String text) {
        if (!client.isOpen()) return;
        try {
            JsonNode m=json.readTree(text);String type=m.path("type").asText();
            if(type.equals("hello")){live=true;return;}
            var g=authority.find(m.path("grant").asText());if(g==null)return;
            var context=port.context(g.owner(),g.body());long now=System.currentTimeMillis();
            if(type.equals("committed")) {
                if(!authority.activate(g,context,now)){unpair(g.owner());return;}
                send(Map.of("type","ready","grant",g.nonce()));
                port.notice(g.owner(),"helper: voice paired (expires within five minutes)");
            } else if(type.equals("denied") || type.equals("unpair")) {
                unpair(g.owner());port.notice(g.owner(),"helper: voice unpaired or pairing failed");
            } else if(type.equals("turn")) {
                if(!authority.turn(g,context,now)){unpair(g.owner());return;}
                String line=m.path("text").asText();
                if(line.isBlank() || line.length()>256 || now-turns.getOrDefault(g.nonce(),0L)<1000)return;
                turns.put(g.nonce(),now);
                // Same ordinary owner whisper path; fresh grounding and mandatory moderation remain unchanged.
                port.heard(g.owner(),g.body(),line);
            }
        } catch(Exception e) {live=false;authority.clear();client.close();}
    }
    void prune() {
        long now=System.currentTimeMillis();
        if(!closed && client.isClosed() && !reconnecting && now>=reconnectAt) {
            reconnecting=true;
            plugin.getServer().getScheduler().runTaskAsynchronously(plugin,()->{
                try { if(!closed)client.reconnectBlocking(); }
                catch(InterruptedException e){Thread.currentThread().interrupt();}
                finally{reconnectAt=System.currentTimeMillis()+5000;reconnecting=false;}
            });
        }
        for(var g:authority.snapshot())if(!authority.valid(g,port.context(g.owner(),g.body()),now))unpair(g.owner());
        attempts.entrySet().removeIf(e -> now-e.getValue()>300_000);
    }
    void clear() { for(var g:authority.snapshot())unpair(g.owner()); }
    void shutdown(){closed=true;live=false;authority.clear();turns.clear();client.close();}
}
