import Cocoa
import WebKit
import ApplicationServices

// Settings shared with ensure_stack.py; see README.md.
struct AppConfig: Decodable {
    let repository: String
    static func load() -> AppConfig? {
        let path = ProcessInfo.processInfo.environment["CRAFTMAX_APP_CONFIG"]
            ?? NSHomeDirectory() + "/Library/Application Support/CraftMax/flightdeck-app.json"
        guard let data = FileManager.default.contents(atPath: path) else { return nil }
        return try? JSONDecoder().decode(AppConfig.self, from: data)
    }
}

struct StackResult: Decodable, Equatable {
    let state: String
    let message: String
    let log: String?
    // No parsable answer is a failure too, never an endless "Connecting".
    static func parse(_ output: Data) -> StackResult {
        let last = output.split(separator: 10).last.map { Data($0) } ?? Data()
        return (try? JSONDecoder().decode(StackResult.self, from: last))
            ?? StackResult(state: "failed", message: "The startup helper stopped without an answer", log: nil)
    }
}

func statusPage(_ template: String, title: String, detail: String, busy: Bool) -> String {
    func escaped(_ text: String) -> String {
        text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
    }
    // Detail last: text from a log must not be treated as a placeholder.
    return template.replacingOccurrences(of: "{{STATE}}", with: busy ? "busy" : "failed")
        .replacingOccurrences(of: "{{TITLE}}", with: escaped(title))
        .replacingOccurrences(of: "{{DETAIL}}", with: escaped(detail))
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var pollTimer: Timer?
    private var lastServerKey: String?
    private var hasLoadedOnce = false
    private var hasPromptedAX = false
    private var needsArrangeAfterAX = false
    private var lastArrangedMinecraftPid: pid_t = 0
    private var lastPairRaiseAt: Date = .distantPast
    private var pttProcess: Process?
    private var ensuring = false
    private var showingStatus = false
    private var missedPolls = 0
    private var lastLog: String?
    private let deckURL = URL(string: "http://127.0.0.1:25800/")!
    private let healthURL = URL(string: "http://127.0.0.1:25800/health")!

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupMenus()
        setupWindow()
        ensureStackAsync()
        startBundledPTT()
        arrangeWindows()
        DispatchQueue.main.asyncAfter(deadline: .now() + 3.0) { [weak self] in
            self?.arrangeWindows()
        }
        startHealthPolling()
    }

    func applicationWillTerminate(_ notification: Notification) {
        stopBundledPTT()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        window.makeKeyAndOrderFront(nil)
        ensureStackAsync()
        arrangeWindows(restoreCraftMaxFocus: true)
        return true
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        guard Date().timeIntervalSince(lastPairRaiseAt) > 1.2 else { return }
        arrangeWindows(restoreCraftMaxFocus: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }

    private func setupMenus() {
        let mainMenu = NSMenu()

        // App menu
        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Quit CraftMax", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        mainMenu.addItem(appItem)

        // Edit menu (enables Cmd+C/V/X/A/Z in WKWebView inputs)
        let editItem = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu
        mainMenu.addItem(editItem)

        // View menu
        let viewItem = NSMenuItem()
        let viewMenu = NSMenu(title: "View")
        let reloadItem = NSMenuItem(title: "Reload Flightdeck", action: #selector(reloadDeck), keyEquivalent: "r")
        reloadItem.target = self
        viewMenu.addItem(reloadItem)
        let arrangeItem = NSMenuItem(title: "Arrange Minecraft & Flightdeck", action: #selector(arrangeWindowsAction), keyEquivalent: "A")
        arrangeItem.keyEquivalentModifierMask = [.command, .shift]
        arrangeItem.target = self
        viewMenu.addItem(arrangeItem)
        viewItem.submenu = viewMenu
        mainMenu.addItem(viewItem)

        NSApp.mainMenu = mainMenu
    }

    private func setupWindow() {
        let frame = rightPaneFrame()
        window = NSWindow(
            contentRect: frame,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "CraftMax Flightdeck"
        window.appearance = NSAppearance(named: .darkAqua)
        window.backgroundColor = NSColor(calibratedRed: 0.05, green: 0.07, blue: 0.10, alpha: 1.0)
        window.isReleasedWhenClosed = false

        let config = WKWebViewConfiguration()
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        window.contentView?.addSubview(webView)

        showStarting()

        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    private func rightPaneFrame() -> NSRect {
        guard let screen = NSScreen.main ?? NSScreen.screens.first else {
            return NSRect(x: 900, y: 100, width: 520, height: 860)
        }
        let vf = screen.visibleFrame
        let deckWidth = max(420, floor(vf.width * 0.36))
        return NSRect(
            x: vf.maxX - deckWidth,
            y: vf.minY,
            width: deckWidth,
            height: vf.height
        )
    }

    private func startBundledPTT() {
        stopBundledPTT()
        let fm = FileManager.default
        let nativeBin = Bundle.main.bundlePath + "/Contents/Helpers/craftmax-ptt"
        guard fm.isExecutableFile(atPath: nativeBin) else { return }

        guard let config = AppConfig.load() else { return }
        let pttDir = (config.repository as NSString).expandingTildeInPath + "/examples/macos-ptt"
        guard fm.fileExists(atPath: pttDir + "/instance.mjs") else { return }

        let nodeCandidates = ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"]
        guard let nodeBin = nodeCandidates.first(where: { fm.isExecutableFile(atPath: $0) }) else { return }

        let p = Process()
        p.executableURL = URL(fileURLWithPath: nodeBin)
        p.arguments = ["instance.mjs"]
        p.currentDirectoryURL = URL(fileURLWithPath: pttDir)
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
        env["CRAFTMAX_PTT_NATIVE"] = nativeBin
        if env["COGLET_DAEMON_URL"] == nil {
            env["COGLET_DAEMON_URL"] = "http://127.0.0.1:25801"
        }
        if env["CRAFTMAX_PTT_TTS"] == nil {
            env["CRAFTMAX_PTT_TTS"] = "1"
        }
        p.environment = env

        let logPath = "/tmp/craftmax-ptt.log"
        fm.createFile(atPath: logPath, contents: nil)
        if let fh = FileHandle(forWritingAtPath: logPath) {
            fh.seekToEndOfFile()
            p.standardOutput = fh
            p.standardError = fh
        }
        do {
            try p.run()
            pttProcess = p
        } catch {
            NSLog("CraftMax: failed to start bundled PTT: %@", error.localizedDescription)
        }
    }

    private func stopBundledPTT() {
        guard let p = pttProcess else { return }
        if p.isRunning {
            p.terminate()
        }
        pttProcess = nil
    }

    private func showStatus(title: String, detail: String, busy: Bool) {
        let template = Bundle.main.url(forResource: "status", withExtension: "html")
            .flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? "<h1>{{TITLE}}</h1><p>{{DETAIL}}</p>"
        showingStatus = true
        hasLoadedOnce = false
        webView.loadHTMLString(statusPage(template, title: title, detail: detail, busy: busy), baseURL: nil)
    }

    private func showStarting() {
        showStatus(title: "Starting CraftMax…", detail: "The first start can take a few minutes.", busy: true)
    }

    private func ensureStackAsync() {
        guard !ensuring else { return }
        ensuring = true
        window.subtitle = ""
        if showingStatus { showStarting() }
        let script = Bundle.main.path(forResource: "ensure_stack", ofType: "py")
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            var output = Data()
            if let script = script {
                let p = Process()
                let pipe = Pipe()
                p.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
                p.arguments = [script]
                p.standardOutput = pipe
                if (try? p.run()) != nil {
                    output = pipe.fileHandleForReading.readDataToEndOfFile()
                    p.waitUntilExit()
                }
            }
            let result = StackResult.parse(output)
            DispatchQueue.main.async { self?.stackSettled(result) }
        }
    }

    private func stackSettled(_ result: StackResult) {
        ensuring = false
        lastLog = result.log ?? lastLog
        if result.state == "ready" {
            window.subtitle = result.message
        } else if !hasLoadedOnce {
            let reason = result.message.replacingOccurrences(of: "CraftMax could not start: ", with: "")
            showStatus(title: "CraftMax could not start", detail: reason.prefix(1).uppercased() + reason.dropFirst(), busy: false)
        }
        pollHealth()
        arrangeWindows()
    }

    private func pollMissed() {
        missedPolls += 1
        // About 15 seconds: longer than a companion restart, short enough to notice.
        guard missedPolls >= 5, hasLoadedOnce, !ensuring else { return }
        lastServerKey = nil
        showStatus(title: "CraftMax stopped", detail: "Its companion is no longer running. Your world is still on this Mac.", busy: false)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url, url.scheme == "craftmax-app" else { decisionHandler(.allow); return }
        decisionHandler(.cancel)
        guard showingStatus else { return } // only our own page may use these links
        if url.absoluteString == "craftmax-app:retry" { ensureStackAsync() }
        if url.absoluteString == "craftmax-app:log" {
            let logs = NSHomeDirectory() + "/Library/Logs/CraftMax"
            NSWorkspace.shared.open(URL(fileURLWithPath: lastLog ?? logs))
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        hasLoadedOnce = false
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        hasLoadedOnce = false
    }

    private func startHealthPolling() {
        pollHealth()
        pollTimer = Timer.scheduledTimer(withTimeInterval: 3.0, repeats: true) { [weak self] _ in
            self?.pollHealth()
        }
    }

    private func pollHealth() {
        if needsArrangeAfterAX && AXIsProcessTrusted() {
            needsArrangeAfterAX = false
            arrangeWindows()
        } else if AXIsProcessTrusted() {
            ensureMinecraftArrangedIfNew()
        }
        var req = URLRequest(url: healthURL, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: 2.0)
        req.httpMethod = "GET"
        URLSession.shared.dataTask(with: req) { [weak self] data, resp, _ in
            guard let self = self,
                  let http = resp as? HTTPURLResponse, http.statusCode == 200,
                  let data = data,
                  let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let result = obj["result"] as? [String: Any],
                  (result["state"] as? String) == "ready" else {
                DispatchQueue.main.async { self?.pollMissed() }
                return
            }
            let pid = "\(result["pid"] ?? "")"
            let rev = "\(result["revision"] ?? "")"
            let key = "\(pid):\(rev)"
            DispatchQueue.main.async {
                self.missedPolls = 0
                if !self.hasLoadedOnce || self.lastServerKey != key {
                    self.lastServerKey = key
                    self.hasLoadedOnce = true
                    self.showingStatus = false
                    self.webView.load(URLRequest(url: self.deckURL, cachePolicy: .reloadIgnoringLocalCacheData))
                }
            }
        }.resume()
    }

    @objc private func reloadDeck() {
        webView.load(URLRequest(url: deckURL, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    @objc private func arrangeWindowsAction() {
        arrangeWindows(restoreCraftMaxFocus: false)
    }

    func arrangeWindows(restoreCraftMaxFocus: Bool = false) {
        guard let screen = NSScreen.main ?? NSScreen.screens.first else { return }
        lastPairRaiseAt = Date()
        let full = screen.frame
        let vf = screen.visibleFrame
        let deckWidth = max(420, floor(vf.width * 0.36))
        let mcWidth = max(480, floor(vf.width - deckWidth))

        // Position Flightdeck on the right
        let deckFrame = NSRect(x: vf.maxX - deckWidth, y: vf.minY, width: deckWidth, height: vf.height)
        window.setFrame(deckFrame, display: true, animate: false)

        // Position Minecraft on the left via native Accessibility API (AXUIElement)
        let topY = Double(full.maxY - vf.maxY)
        let leftX = Double(vf.minX)
        let mcW = Double(mcWidth)
        let mcH = Double(vf.height)

        let prompt = !hasPromptedAX
        hasPromptedAX = true
        let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: prompt] as CFDictionary
        guard AXIsProcessTrustedWithOptions(opts) else {
            needsArrangeAfterAX = true
            return
        }

        DispatchQueue.global(qos: .utility).async {
            let p = Process()
            let pipe = Pipe()
            p.executableURL = URL(fileURLWithPath: "/usr/bin/pgrep")
            p.arguments = ["-f", "net.minecraft.client.main.Main"]
            p.standardOutput = pipe
            try? p.run()
            p.waitUntilExit()
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            let pids = (String(data: data, encoding: .utf8) ?? "")
                .split(whereSeparator: \.isNewline)
                .compactMap { pid_t($0.trimmingCharacters(in: .whitespaces)) }

            for pid in pids {
                let appEl = AXUIElementCreateApplication(pid)
                var winsRef: CFTypeRef?
                guard AXUIElementCopyAttributeValue(appEl, kAXWindowsAttribute as CFString, &winsRef) == .success,
                      let wins = winsRef as? [AXUIElement] else { continue }
                for w in wins {
                    var titleRef: CFTypeRef?
                    let title = (AXUIElementCopyAttributeValue(w, kAXTitleAttribute as CFString, &titleRef) == .success)
                        ? (titleRef as? String ?? "")
                        : ""
                    if title.hasPrefix("Minecraft") || wins.count == 1 {
                        AXUIElementSetAttributeValue(w, kAXMinimizedAttribute as CFString, kCFBooleanFalse)
                        var pos = CGPoint(x: leftX, y: topY)
                        var sz = CGSize(width: mcW, height: mcH)
                        if let posVal = AXValueCreate(.cgPoint, &pos) {
                            AXUIElementSetAttributeValue(w, kAXPositionAttribute as CFString, posVal)
                        }
                        if let szVal = AXValueCreate(.cgSize, &sz) {
                            AXUIElementSetAttributeValue(w, kAXSizeAttribute as CFString, szVal)
                        }
                        if let posVal = AXValueCreate(.cgPoint, &pos) {
                            AXUIElementSetAttributeValue(w, kAXPositionAttribute as CFString, posVal)
                        }
                        AXUIElementSetAttributeValue(appEl, kAXFrontmostAttribute as CFString, kCFBooleanTrue)
                        AXUIElementPerformAction(w, kAXRaiseAction as CFString)
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
                            self.lastArrangedMinecraftPid = pid
                            self.lastPairRaiseAt = Date()
                            if restoreCraftMaxFocus {
                                NSApp.activate()
                                self.window.makeKeyAndOrderFront(nil)
                            } else {
                                self.window.orderFrontRegardless()
                            }
                        }
                    }
                }
            }
        }
    }

    private func ensureMinecraftArrangedIfNew() {
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let p = Process()
            let pipe = Pipe()
            p.executableURL = URL(fileURLWithPath: "/usr/bin/pgrep")
            p.arguments = ["-f", "net.minecraft.client.main.Main"]
            p.standardOutput = pipe
            try? p.run()
            p.waitUntilExit()
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            let pid = (String(data: data, encoding: .utf8) ?? "")
                .split(whereSeparator: \.isNewline)
                .compactMap { pid_t($0.trimmingCharacters(in: .whitespaces)) }
                .first
            guard let mcPid = pid else { return }
            DispatchQueue.main.async {
                guard let self = self, self.lastArrangedMinecraftPid != mcPid else { return }
                self.arrangeWindows()
            }
        }
    }
}

// --check runs before NSApplication: no window, permissions or processes.
if CommandLine.arguments.contains("--check") {
    let page = statusPage("{{STATE}}|{{TITLE}}|{{DETAIL}}", title: "A&B", detail: "<b>{{TITLE}}</b>", busy: false)
    precondition(page == "failed|A&amp;B|&lt;b&gt;{{TITLE}}&lt;/b&gt;", page)
    let failed = StackResult.parse(Data("noise\n{\"state\":\"failed\",\"message\":\"m\",\"log\":null}\n".utf8))
    precondition(failed == StackResult(state: "failed", message: "m", log: nil))
    precondition(StackResult.parse(Data()).state == "failed")
    precondition(Bundle.main.url(forResource: "status", withExtension: "html") != nil)
    precondition(Bundle.main.path(forResource: "ensure_stack", ofType: "py") != nil)
    print("CraftMax Flightdeck app checks passed (no device access)")
    exit(0)
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
