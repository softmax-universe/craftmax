import AppKit
import WebKit

// --check is deliberately before NSApplication.shared: no GUI, TCC or world access.
if CommandLine.arguments.contains("--check") {
    print("CraftMax AppKit/WebKit imports OK (no device access)")
    exit(0)
}

final class WorkspaceApp: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var web: WKWebView!
    let status = NSTextField(labelWithString: "Starting — verifying Flightdeck…")
    let layoutStatus = NSTextField(labelWithString: "Minecraft layout not yet verified")
    var timer: Timer?
    var lastStream: Date?
    var seeded = false
    var connected = false
    var pending = Set<String>()
    let config: WorkspaceConfig
    var origin: URL { config.origin }
    var owner: String { config.owner }
    var body: String { config.body ?? "" }
    let layout = MinecraftLayout()
    let instance = WorkspaceInstance()
    let preflight = WorkspacePreflight()
    let services = WorkspaceServices()
    var attempt = 0
    var ownedStartupDeadline: Date?
    var startupVerificationInFlight = false

    override init() {
        do { config = try WorkspaceConfig.load() }
        catch { fputs("CraftMax workspace configuration: \(error.localizedDescription)\n", stderr); exit(2) }
        super.init()
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        // Atomic ownership precedes peer activation; simultaneous launches cannot
        // both observe a peer and terminate. Only the lock loser exits.
        do {
            if try !instance.acquire() {
                let peers = NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "com.softmax.craftmax")
                peers.first(where: { $0.processIdentifier != getpid() })?.activate(options: [.activateAllWindows, .activateIgnoringOtherApps])
                NSApp.terminate(nil); return
            }
        } catch {
            fputs("CraftMax instance lock failed: \(error.localizedDescription)\n", stderr)
            NSApp.terminate(nil); return
        }
        let content = WKUserContentController()
        content.add(self, name: "craftmaxWorkspace")
        content.addUserScript(workspaceAdmissionScript(config: self.config))
        let config = WKWebViewConfiguration()
        config.userContentController = content
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        window = NSWindow(contentRect: NSRect(x: 80, y: 80, width: 1000, height: 850),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "CraftMax — Flightdeck"
        window.isReleasedWhenClosed = false
        let stack = NSStackView()
        stack.orientation = .vertical
        stack.spacing = 4
        status.lineBreakMode = .byTruncatingTail
        status.setContentHuggingPriority(.required, for: .vertical)
        let retry = NSButton(title: "Retry connection", target: self, action: #selector(retryConnection))
        let arrange = NSButton(title: "Restore Minecraft + Flightdeck", target: self, action: #selector(restore))
        let row = NSStackView(views: [status, retry, arrange])
        row.orientation = .horizontal
        stack.addArrangedSubview(row); stack.addArrangedSubview(layoutStatus); stack.addArrangedSubview(web)
        window.contentView = stack
        web.widthAnchor.constraint(equalTo: stack.widthAnchor).isActive = true
        installMenu()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        services.didExit = { [weak self] detail in
            self?.connected = false
            self?.ownedStartupDeadline = nil
            self?.web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('craftmax-workspace-observation',{detail:{type:'lost'}}))")
            self?.setStatus("Failed — " + detail)
        }
        retryConnection()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.checkStale() }
    }
    // Machine-readable mirror of the visible status for native acceptance probes (no secrets).
    func setStatus(_ text: String) {
        status.stringValue = text
        let state = text.split(separator: " ").first.map { String($0).lowercased() } ?? "unknown"
        let body: [String: Any] = ["state": state, "detail": text, "connected": connected,
                                   "pendingCommands": pending.count, "pid": getpid(), "at": Date().timeIntervalSince1970]
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return }
        let path = ProcessInfo.processInfo.environment["CRAFTMAX_STATUS_FILE"]
            ?? NSHomeDirectory() + "/Library/Application Support/CraftMax/status.json"
        try? data.write(to: URL(fileURLWithPath: path), options: .atomic)
    }
    func installMenu() {
        let menu = NSMenu()
        let item = NSMenuItem(); menu.addItem(item)
        let appMenu = NSMenu(); item.submenu = appMenu
        appMenu.addItem(withTitle: "Quit CraftMax", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        NSApp.mainMenu = menu
    }
    @objc func retryConnection() {
        seeded = false; connected = false; lastStream = nil
        if !pending.isEmpty { setStatus("Disconnected — uncertain command delivery; commands will NOT be replayed.") }
        else { setStatus("Starting — verifying adapter, runtime and UI stream…") }
        attempt += 1
        let generation = attempt
        web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('craftmax-workspace-observation',{detail:{type:'lost'}}))")
        web.stopLoading(); web.isHidden = true
        preflight.verify(config: config) { [weak self] matched in
            guard let self = self, self.attempt == generation else { return }
            guard matched else {
                if let launch = self.config.services, !self.services.didStart {
                    do {
                        var env = ProcessInfo.processInfo.environment
                        env["CRAFTMAX_OWNER"] = self.owner
                        env["CRAFTMAX_BODY"] = self.body
                        env["CRAFTMAX_WORLD"] = self.config.world
                        env["ADAPTER_URL"] = self.config.adapterUrl
                        try self.services.start(launch, origin: self.origin, environment: env)
                        self.ownedStartupDeadline = Date().addingTimeInterval(120)
                        self.setStatus("Starting — owned persistent server and Flightdeck launched; verifying startup…")
                        self.launchInstalledMinecraftIfMissing()
                    } catch { self.setStatus("Failed — " + error.localizedDescription) }
                } else {
                    self.setStatus("Disconnected — workspace identity preflight failed. Verify session configuration, then Retry.")
                }
                return
            }
            self.web.isHidden = false
            self.web.load(URLRequest(url: self.origin))
        }
    }
    func checkStale() {
        do { try services.advanceStartup() }
        catch { ownedStartupDeadline = nil; connected = false; setStatus("Failed — " + error.localizedDescription) }
        if let deadline = ownedStartupDeadline {
            if Date() > deadline {
                ownedStartupDeadline = nil
                setStatus("Failed — owned startup did not verify within 120 seconds. Inspect logs, then Retry; no automatic relaunch.")
            } else if !startupVerificationInFlight {
                startupVerificationInFlight = true
                let generation = attempt
                preflight.verify(config: config) { [weak self] matched in
                    guard let self = self else { return }
                    self.startupVerificationInFlight = false
                    guard matched, self.attempt == generation, self.ownedStartupDeadline != nil else { return }
                    self.ownedStartupDeadline = nil
                    self.web.isHidden = false
                    self.web.load(URLRequest(url: self.origin))
                }
            }
        }
        guard seeded else { return }
        if let last = lastStream, Date().timeIntervalSince(last) > 15 {
            connected = false
            setStatus("Stale — Flightdeck event stream silent. Retry reconnects; no command replay.")
        }
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.host == origin.host,
              message.frameInfo.securityOrigin.protocol == origin.scheme,
              message.frameInfo.securityOrigin.port == (origin.port ?? 80),
              let value = message.body as? [String: Any], let type = value["type"] as? String else { return }
        if type == "lost" { connected = false; setStatus("Disconnected — UI stream lost; no command replay."); return }
        if type == "admitted", let id = value["id"] as? String {
            pending.insert(id)
            connected = false
            setStatus("Disconnected — command admitted but not rendered. Do not replay.")
            return
        }
        if type == "rendered", let id = value["id"] as? String {
            pending.remove(id)
            // A receipt is not a fresh adapter/runtime health observation.
            // Keep native status disconnected until the next verified snapshot.
            setStatus(pending.isEmpty
                ? "Disconnected — command rendered; waiting for fresh workspace health."
                : "Disconnected — command admitted but not rendered. Do not replay.")
            return
        }
        guard type == "health", let data = value["overview"] as? [String: Any],
              let state = data["status"] as? [String: Any] else { return }
        lastStream = Date(); seeded = true
        let current = data["state"] as? [String: Any]
        let observed = current?["data"] as? [String: Any]
        let observedOwner = observed?["owner"] as? [String: Any]
        let actualBody = state["body"] as? String
        let ownerOK = !owner.isEmpty && observedOwner?["player"] as? String == owner
        let bodyOK = actualBody != nil && (body.isEmpty || actualBody == body)
        connected = state["connected"] as? Bool == true && state["runtime_ready"] as? Bool == true && state["mode"] as? String == "coglet" && ownerOK && bodyOK && config.matches(data["workspace"] as? [String: Any] ?? [:])
        if !pending.isEmpty { setStatus("Disconnected — command admitted but not rendered. Do not replay.") }
        else if connected {
            ownedStartupDeadline = nil
            setStatus("Ready — adapter, runtime, UI stream and owner/helper verified")
        }
        else { setStatus("Disconnected — verify CRAFTMAX_OWNER/helper and adapter/runtime in Flightdeck") }
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = navigationAction.request.url
        decisionHandler(url?.scheme == origin.scheme && url?.host == origin.host && url?.port == origin.port ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        connected = false; setStatus("Failed — Flightdeck unavailable: \(error.localizedDescription). Start the configured persistent session, then Retry.")
    }
    func launchInstalledMinecraftIfMissing() {
        // Launch only the installed supported launcher. It retains authentication
        // and user profile selection; no password or unofficial game invocation.
        guard config.minecraftPid == nil, let bundle = config.launcherBundleId,
              ["com.mojang.minecraftlauncher", "org.prismlauncher.PrismLauncher"].contains(bundle),
              NSRunningApplication.runningApplications(withBundleIdentifier: bundle).isEmpty,
              let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundle) else { return }
        NSWorkspace.shared.openApplication(at: url, configuration: NSWorkspace.OpenConfiguration()) { [weak self] _, error in
            if let error = error { DispatchQueue.main.async { self?.layoutStatus.stringValue = "Minecraft launcher unavailable: " + error.localizedDescription } }
        }
    }
    @objc func restore() {
        window.deminiaturize(nil); window.makeKeyAndOrderFront(nil)
        let result = layout.restore(deck: window, config: config, prompt: true)
        layoutStatus.stringValue = result ?? "Minecraft + Flightdeck layout restored"
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        restore(); return true
    }
    func applicationDidBecomeActive(_ notification: Notification) {
        guard window != nil else { return }
        window.deminiaturize(nil); window.makeKeyAndOrderFront(nil)
        layoutStatus.stringValue = layout.restore(deck: window, config: config, prompt: false)
            ?? "Minecraft + Flightdeck layout restored"
    }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard services.didStart else { return .terminateNow }
        setStatus("Stopping — saving the owned world; external services remain running. Waiting for graceful exit…")
        services.shutdown { sender.reply(toApplicationShouldTerminate: true) }
        return .terminateLater
    }
    func applicationWillTerminate(_ notification: Notification) {
        timer?.invalidate()
        // Owned children have exited through applicationShouldTerminate; external services stay running.
        web?.stopLoading()
    }
}
let app = NSApplication.shared
let delegate = WorkspaceApp()
app.setActivationPolicy(.regular)
app.delegate = delegate
app.run()
