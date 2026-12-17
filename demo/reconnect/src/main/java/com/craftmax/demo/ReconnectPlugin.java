package com.craftmax.demo;

import com.google.inject.Inject;
import com.velocitypowered.api.event.Subscribe;
import com.velocitypowered.api.event.player.KickedFromServerEvent;
import com.velocitypowered.api.event.player.PlayerChooseInitialServerEvent;
import com.velocitypowered.api.event.proxy.ProxyInitializeEvent;
import com.velocitypowered.api.plugin.Plugin;
import com.velocitypowered.api.proxy.Player;
import com.velocitypowered.api.proxy.ProxyServer;
import com.velocitypowered.api.proxy.server.RegisteredServer;
import org.slf4j.Logger;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Optional;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Parks owners on PicoLimbo while Paper is down and rejoins only after the
 * fixture writes its readiness file and Paper answers a ping. Disposable demo
 * only: no production restart plan and no mutation replay.
 */
@Plugin(id = "craftmax-reconnect", name = "CraftMaxReconnect", version = "0.0.0", authors = {"craftmax"})
public final class ReconnectPlugin {
  static final String PAPER = "paper";
  static final String LIMBO = "limbo";
  private final ProxyServer proxy;
  private final Logger log;
  private final Path readyFile;
  private final AtomicBoolean paperPingable = new AtomicBoolean(false);

  @Inject
  public ReconnectPlugin(ProxyServer proxy, Logger log) {
    this.proxy = proxy;
    this.log = log;
    String path = System.getenv("CRAFTMAX_RESTART_READY_FILE");
    this.readyFile = path == null || path.isBlank() ? null : Path.of(path);
  }

  @Subscribe
  public void onInit(ProxyInitializeEvent event) {
    proxy.getScheduler().buildTask(this, this::tick).repeat(1, TimeUnit.SECONDS).schedule();
  }

  @Subscribe
  public void onChoose(PlayerChooseInitialServerEvent event) {
    if (!ready()) limbo().ifPresent(event::setInitialServer);
  }

  @Subscribe
  public void onKick(KickedFromServerEvent event) {
    if (!PAPER.equals(event.getServer().getServerInfo().getName())) return;
    limbo().ifPresent(server -> event.setResult(KickedFromServerEvent.RedirectPlayer.create(server)));
  }

  private void tick() {
    pingPaper();
    if (!ready()) return;
    Optional<RegisteredServer> paper = proxy.getServer(PAPER);
    if (paper.isEmpty()) return;
    for (Player player : proxy.getAllPlayers()) {
      boolean parked = player.getCurrentServer()
          .map(c -> LIMBO.equals(c.getServerInfo().getName())).orElse(false);
      if (parked) player.createConnectionRequest(paper.get()).fireAndForget();
    }
  }

  private void pingPaper() {
    Optional<RegisteredServer> paper = proxy.getServer(PAPER);
    if (paper.isEmpty()) {
      paperPingable.set(false);
      return;
    }
    paper.get().ping().whenComplete((ping, err) -> paperPingable.set(err == null && ping != null));
  }

  /** Rejoin only after the profile's readiness file exists and Paper pings. */
  boolean ready() {
    if (readyFile == null || !Files.isRegularFile(readyFile)) return false;
    return paperPingable.get();
  }

  private Optional<RegisteredServer> limbo() {
    return proxy.getServer(LIMBO);
  }
}
