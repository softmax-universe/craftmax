package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.wire.Endpoint;
import com.softmax.craftmax.adapter.wire.EndpointConfig;
import com.softmax.craftmax.adapter.wire.Schemas;
import java.io.IOException;
import java.nio.file.Path;
import java.util.concurrent.Executor;
import org.bukkit.configuration.file.FileConfiguration;
import org.bukkit.plugin.java.JavaPlugin;

/** The reference adapter's entry point: serves the wire endpoint, and still carries the slice 0 allay spike. */
public final class AdapterPlugin extends JavaPlugin {
	private AllaySpike spike;
	private Endpoint endpoint;
    private HelperBodies helpers;
    private InteractionPulses interactionPulses;

    private ProvenanceLedger provenance;
    private AgentBlockBroadcast agentBlocks;
    ProvenanceLedger provenance() { return provenance; }
    void startProvenance(java.util.function.Function<java.util.UUID, String> playerId) {
        provenance = new ProvenanceLedger(this, playerId);
        getServer().getPluginManager().registerEvents(provenance, this);
        if (getConfig().getBoolean("provenance.broadcast", false))
            agentBlocks = new AgentBlockBroadcast(this, provenance);
    }

    private ChunkTickets chunkTickets;
    ChunkTickets chunkTickets() {
        if(chunkTickets==null) chunkTickets=new ChunkTickets(this);
        return chunkTickets;
    }
    InteractionPulses pulses() {
        if(interactionPulses==null) {
            interactionPulses=new InteractionPulses(chunkTickets(),
                (reset,delay)->getServer().getScheduler().runTaskLater(this,reset,delay));
            getServer().getPluginManager().registerEvents(interactionPulses,this);
        }
        return interactionPulses;
    }

    /** Configuration reload is a policy write even when the values are unchanged. */
    @Override public void reloadConfig() {
        if (helpers != null) helpers.authorityChanged();
        super.reloadConfig();
    }

	@Override public void onEnable() {
		saveDefaultConfig();
		FileConfiguration cfg = getConfig();
		String token;
		try {
			token = cfg.getString("auth", "token").equals("mtls") ? "mtls-no-bearer" : readToken(cfg.getString("token-file", ""));
		} catch (IOException e) {
			getLogger().severe("cannot read the endpoint token: " + e.getMessage() + "; set token-file in config.yml");
			getServer().getPluginManager().disablePlugin(this);
			return;
		}
		EndpointConfig ec = EndpointConfig.of(cfg.getString("bind", "127.0.0.1"), cfg.getInt("port", 25680), token,
				cfg.getString("server-name", "demo-a"));
		// Everything that touches helpers runs on the server thread; nothing is scheduled once the plugin is off.
		Executor serverThread = r -> {
			if (isEnabled()) getServer().getScheduler().runTask(this, r);
		};
		try { helpers = new HelperBodies(this); }
        catch (IOException e) { throw new IllegalStateException("cannot initialize helpers", e); }
        startProvenance(helpers::playerId);
        ec = new EndpointConfig(ec.bind(), ec.port(), ec.token(), ec.serverName(), ec.deadlineSMax(), ec.scanRadiusMax(),
            helpers.replyCharsMinor(), helpers.replyCharsAdult(), ec.pingMs(), ec.silenceMs());
        ec = ec.withLimits(cfg.getInt("limits.actions-per-s-connection", 200), cfg.getInt("limits.actions-per-s-body", 20),
            cfg.getInt("limits.state-bytes-max", 65536), cfg.getInt("limits.state-per-s-max", 20));
        endpoint = new Endpoint(ec, Schemas.load(), serverThread, helpers, getLogger());
        if (!cfg.getString("auth", "token").equals("mtls"))
            endpoint.tokenVerifier(new com.softmax.craftmax.adapter.wire.TokenFile(dataPath(cfg.getString("token-file", ""))));
        String transport = cfg.getString("transport", "ws");
        String auth = cfg.getString("auth", "token");
        if (!java.util.Set.of("ws", "wss", "tls").contains(transport)
                || !java.util.Set.of("token", "mtls").contains(auth)
                || (transport.equals("ws") && auth.equals("mtls")))
            throw new IllegalArgumentException("invalid transport/auth configuration");
        if (!transport.equals("ws")) {
            try {
                var context = com.softmax.craftmax.adapter.wire.TlsConfig.load(
                    dataPath(cfg.getString("tls.key-store", "")), dataPath(cfg.getString("tls.password-file", "")),
                    dataPath(cfg.getString("tls.trust-store", "")));
                endpoint.secure(context, transport.equals("tls"), auth.equals("mtls"));
            } catch (Exception e) { throw new IllegalStateException("cannot initialize endpoint TLS", e); }
        }
        endpoint.enableServerHealth();
        var health = new ServerHealth(() -> getServer().getTPS()[0],
            () -> getServer().getAverageTickTime(), System::nanoTime, System::currentTimeMillis, endpoint::serverHealth);
        getServer().getScheduler().runTaskTimer(this, health::tick, 1L, 1L);
        helpers.start(endpoint);
        HelperCommand helperCommand = new HelperCommand(helpers, () -> getConfig().getStringList("names"),
            () -> getServer().getOnlinePlayers().stream().map(org.bukkit.entity.Player::getName).sorted().toList());
        getCommand("helper").setExecutor(helperCommand);
        getCommand("helper").setTabCompleter(helperCommand);
        getServer().getScheduler().runTaskTimer(this, helpers::tick, 1L, 1L);
		endpoint.start();

		spike = new AllaySpike(this);
		getCommand("cmspike").setExecutor(spike);
		getServer().getScheduler().runTaskTimer(this, spike::tick, 1L, 1L);
		getLogger().info("CraftmaxAdapter enabled (server-name " + ec.serverName() + ", endpoint " + ec.bind() + ":" + ec.port() + ")");
	}

	private Path dataPath(String p) {
		Path path = Path.of(p);
		return path.isAbsolute() ? path : getDataFolder().toPath().resolve(path);
	}

	private String readToken(String file) throws IOException {
		if (file == null || file.isBlank()) throw new IOException("no token-file");
        return com.softmax.craftmax.adapter.wire.TokenFile.read(dataPath(file)).getFirst();
	}

	@Override public void onDisable() {
        if (agentBlocks != null) agentBlocks.close();
		if (interactionPulses != null) interactionPulses.shutdown();
		if (spike != null) spike.clear();
        if (helpers != null) helpers.shutdown();
		if (endpoint != null) {
			try {
				endpoint.shutdown();
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
			}
		}
	}
}
