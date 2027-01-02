// Device-only driver. Network/provider credentials belong to the Command Deck.
import AppKit
import AVFoundation
import CoreGraphics
import Darwin

// read(2) returns available pipe bytes, unlike FileHandle's fill-to-count read.
// Kept device-free so --check-pipe can exercise the real incremental stdin path.
func readCommands(_ receive: ([String: Any]) -> Void) throws {
    var pending = Data()
    var bytes = [UInt8](repeating: 0, count: 8192)
    while true {
        let count = Darwin.read(STDIN_FILENO, &bytes, bytes.count)
        if count == 0 { return }
        if count < 0 {
            if errno == EINTR { continue }
            throw NSError(domain: NSPOSIXErrorDomain, code: Int(errno))
        }
        pending.append(contentsOf: bytes.prefix(count))
        while let end = pending.firstIndex(of: 10) {
            let line = Data(pending[..<end]); pending.removeSubrange(...end)
            guard line.count <= 8192,
                  let value = (try? JSONSerialization.jsonObject(with: line)) as? [String: Any] else {
                throw NSError(domain: "Invalid playback command", code: 1)
            }
            receive(value)
        }
        if pending.count > 8192 { throw NSError(domain: "Playback command too large", code: 1) }
    }
}

// Hard capture cap; each outbound frame is at most 100 ms of 24 kHz mono PCM.
let maxTurnSeconds: TimeInterval = 120
func emit(_ value: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: value, options: .withoutEscapingSlashes) {
        FileHandle.standardOutput.write(data + Data([10]))
    }
}
func diagnostic(_ text: String) {
    FileHandle.standardError.write(Data((text + "\n").utf8))
}
let allowedNames = Set(["minecraft", "java", "pomme-client"])
func allowedFrontmost() -> Bool {
    guard let app = NSWorkspace.shared.frontmostApplication else { return false }
    return allowedNames.contains((app.localizedName ?? "").lowercased()) ||
        allowedNames.contains((app.executableURL?.lastPathComponent ?? "").lowercased())
}

// Softmax.app only gets Right Option while it can route the turn: a running app
// without a live Face would swallow the key and leave both sides mute.
func shouldYieldKey(_ key: CGKeyCode, softmaxRunning: Bool, faceLive: Bool) -> Bool {
    key == 61 && softmaxRunning && faceLive
}
// Set by the companion from the runtime's face_present (covers direct pairing,
// which has no Hub socket).
var facePresent = false
func applyFaceCommand(_ value: [String: Any]) -> Bool {
    guard value["type"] as? String == "face" else { return false }
    facePresent = value["present"] as? Bool == true
    return true
}
func hubSocketPath(_ environment: [String: String] = ProcessInfo.processInfo.environment) -> String {
    if let path = environment["COGLET_HUB_DOMAINS_SOCK"], !path.isEmpty { return path }
    let root = environment["SOFTMAX_HUB_ROOT"].flatMap { $0.isEmpty ? nil : $0 } ??
        (environment["HOME"] ?? NSHomeDirectory()) + "/Library/Application Support/Softmax/hub"
    return root + "/domains.sock"
}
// Local AF_UNIX connect and close; nothing is sent. A leftover socket file refuses.
func isSocketLive(_ path: String) -> Bool {
    var address = sockaddr_un()
    address.sun_family = sa_family_t(AF_UNIX)
    let bytes = Array(path.utf8)
    guard !bytes.isEmpty, bytes.count < MemoryLayout.size(ofValue: address.sun_path) else { return false }
    withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: bytes) }
    let fd = Darwin.socket(AF_UNIX, SOCK_STREAM, 0)
    guard fd >= 0 else { return false }
    defer { _ = Darwin.close(fd) }
    guard fcntl(fd, F_SETFL, O_NONBLOCK) == 0 else { return false }
    let size = socklen_t(MemoryLayout<sockaddr_un>.size)
    return withUnsafePointer(to: &address) {
        $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.connect(fd, $0, size) }
    } == 0
}
// captureState runs per audio buffer and every 100 ms: probe at most once a second.
var hubProbe: (at: TimeInterval, live: Bool)?
func isSoftmaxFaceLive() -> Bool {
    if facePresent { return true }
    let now = ProcessInfo.processInfo.systemUptime
    if let probe = hubProbe, now - probe.at < 1 { return probe.live }
    let live = isSocketLive(hubSocketPath())
    hubProbe = (now, live)
    return live
}
func isSoftmaxRunning() -> Bool {
    NSRunningApplication.runningApplications(withBundleIdentifier: "com.softmax.app").contains {
        let pid = $0.processIdentifier
        return !$0.isTerminated && pid > 0 && (Darwin.kill(pid, 0) == 0 || errno == EPERM)
    }
}
func captureState(key: CGKeyCode) -> (frontmost: Bool, yielded: Bool, active: Bool) {
    let frontmost = allowedFrontmost()
    let running = key == 61 && isSoftmaxRunning()
    let yielded = shouldYieldKey(key, softmaxRunning: running, faceLive: running && isSoftmaxFaceLive())
    return (frontmost, yielded, frontmost && !yielded)
}
func canCapture(key: CGKeyCode) -> Bool { captureState(key: key).active }

// All playback state lives on the main run loop alongside key/focus fencing.
// PCM is raw signed 16-bit little-endian mono, converted to engine float buffers.
final class PCMOutput {
    var engine: AVAudioEngine?
    let player = AVAudioPlayerNode()
    let format = AVAudioFormat(standardFormatWithSampleRate: 24000, channels: 1)!
    var id: Int?
    var pending = 0
    var next = 1
    func stop() {
        id = nil; pending = 0; next = 1
        player.stop() // flush scheduled buffers; late completions are ID-fenced
        engine?.stop()
    }
    func begin(_ value: Int) {
        stop(); id = value
        emit(["type": "pcm.ready", "id": value])
    }
    func chunk(_ value: [String: Any]) throws {
        guard let run = value["id"] as? Int, id == run else { return }
        guard let seq = value["seq"] as? Int, seq == next, pending < 3,
              let encoded = value["audio"] as? String, encoded.count <= 6400,
              let data = Data(base64Encoded: encoded), !data.isEmpty,
              data.count <= 4800, data.count % 2 == 0,
              let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(data.count / 2)),
              let samples = buffer.floatChannelData?[0] else {
            throw NSError(domain: "Invalid PCM frame", code: 1)
        }
        for i in 0..<(data.count / 2) {
            let bits = UInt16(data[2*i]) | (UInt16(data[2*i+1]) << 8)
            samples[i] = Float(Int16(bitPattern: bits)) / 32768
        }
        buffer.frameLength = buffer.frameCapacity
        if engine == nil {
            let audioEngine = AVAudioEngine()
            audioEngine.attach(player)
            audioEngine.connect(player, to: audioEngine.mainMixerNode, format: format)
            engine = audioEngine
        }
        guard let engine = engine else { return }
        if !engine.isRunning { engine.prepare(); try engine.start() }
        pending += 1; next += 1
        player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [weak self] _ in
            DispatchQueue.main.async {
                guard let self = self, self.id == run else { return }
                self.pending -= 1
                emit(["type": "pcm.ack", "id": run, "seq": seq])
            }
        }
        if !player.isPlaying { player.play() }
    }
}

// Event time, not callback time: CoreAudio startup can block the main loop.
// The fallback is only for synthetic events without a HID timestamp.
func gestureTime(_ event: CGEvent, uptime: @autoclosure () -> TimeInterval = ProcessInfo.processInfo.systemUptime) -> TimeInterval {
    return event.timestamp == 0 ? uptime() : TimeInterval(event.timestamp) / 1_000_000_000.0
}

// Device-free timing reducer, shared by the real key path and CI boundary probes.
struct OptionGesture {
    static let tapSeconds: TimeInterval = 0.300
    // Preserve raw HID ticks for exact cutoffs even after months of uptime.
    // Synthetic events use the same zero-only fallback as gestureTime.
    private func ticks(_ seconds: TimeInterval, _ timestamp: UInt64) -> UInt64 {
        timestamp == 0 ? UInt64((seconds * 1_000_000_000).rounded()) : timestamp
    }
    var pressedAt: UInt64?
    var firstRelease: UInt64?
    var second = false
    mutating func press(_ now: TimeInterval, timestamp: UInt64 = 0) -> Bool {
        let time = ticks(now, timestamp)
        pressedAt = time
        second = firstRelease.map { time >= $0 && time - $0 <= 450_000_000 } == true
        firstRelease = nil
        return second
    }
    mutating func release(_ now: TimeInterval, timestamp: UInt64 = 0) -> (tap: Bool, cycle: Bool) {
        let time = ticks(now, timestamp)
        let tap = pressedAt.map { time >= $0 && time - $0 < 300_000_000 } ?? false
        let cycle = tap && second
        pressedAt = nil; second = false
        firstRelease = tap && !cycle ? time : nil
        return (tap, cycle)
    }
}

final class Driver: NSObject {
    let key: CGKeyCode
    var held = false
    var gesture = OptionGesture()
    var gestureTimer: Timer?
    func resetGesture() {
        gesture = OptionGesture()
        gestureTimer?.invalidate(); gestureTimer = nil
    }
    var active = false
    var sequence = 0
    var playbackGate = 0
    let output = PCMOutput()
    func fencePlayback() { playbackGate += 1; output.stop() }
    func playback(_ value: [String: Any]) {
        if applyFaceCommand(value) { return } // the focus poll applies it
        guard let type = value["type"] as? String, let id = value["id"] as? Int else { return }
        if type == "pcm.stop" { if output.id == id { output.stop() }; return }
        guard active, !held, canCapture(key: key) else {
            output.stop(); emit(["type": "pcm.error", "id": id]); return
        }
        if type == "pcm.start" {
            guard value["gate"] as? Int == playbackGate else {
                emit(["type": "pcm.error", "id": id]); return
            }
            output.begin(id)
        } else if type == "pcm.chunk" {
            do { try output.chunk(value) }
            catch { output.stop(); emit(["type": "pcm.error", "id": id]) }
        }
    }
    var timer: Timer?
    var tap: CFMachPort?
    var observers: [NSObjectProtocol] = []
    private var lastBanner: String?
    var poll: Timer?
    var engine: AVAudioEngine?
    let earcons = ProcessInfo.processInfo.environment["CRAFTMAX_PTT_EARCON"] != "0"
    init(key: CGKeyCode) { self.key = key }
    func cue(_ name: String) {
        guard earcons, let sound = NSSound(named: NSSound.Name(name)) else { return }
        sound.volume = 0.15
        sound.play() // asynchronous; never wait for playback
    }
    func focus() {
        let state = captureState(key: key)
        if state.active != active {
            active = state.active
            fencePlayback()
            emit(["type": "focus", "active": state.active, "gate": playbackGate])
            if !state.active { resetGesture(); finish(send: false) }
        }
        let banner = !state.frontmost ? "Minecraft unfocused." : state.yielded ?
            "Minecraft focused — Right Option yielded to Softmax.app." :
            "Minecraft focused — hold \(key == 61 ? "Right Option" : "V") to talk."
        if banner != lastBanner { diagnostic(banner); lastBanner = banner }
    }
    func event(_ type: CGEventType, _ event: CGEvent) {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            fencePlayback()
            finish(send: false)
            emit(["type": "focus", "active": false])
            diagnostic("Event tap disabled; exiting. Relaunch after checking Input Monitoring permission.")
            shutdown(1)
        }
        guard event.getIntegerValueField(.keyboardEventKeycode) == Int64(key) else { return }
        let down: Bool
        if key == 61 {
            guard type == .flagsChanged else { return }
            let raw = event.flags.rawValue
            down = (raw & 0x60) != 0 ? (raw & 0x40) != 0 : event.flags.contains(.maskAlternate)
        } else {
            guard type == .keyDown || type == .keyUp else { return }
            down = type == .keyDown
            if down && event.getIntegerValueField(.keyboardEventAutorepeat) != 0 { return }
        }
        focus()
        if !down {
            guard held else { return }
            held = false
            gestureTimer?.invalidate(); gestureTimer = nil
            let now = gestureTime(event)
            let result = gesture.release(now, timestamp: event.timestamp)
            if key == 61 && active && result.tap {
                finish(send: false) // A tap is never an empty STT turn.
                if result.cycle {
                    diagnostic("cycle_helper emitted (Right Option double-tap).")
                    emit(["type": "cycle_helper"])
                }
                return
            }
            resetGesture()
            finish(send: active); return
        }
        guard !held else { return }
        held = true // includes foreign-app presses: focus switching cannot inherit a hold
        guard active else { return }
        // V with shortcuts is never a voice gesture.
        if key == 9 && !event.flags.intersection([.maskCommand, .maskControl, .maskAlternate, .maskShift]).isEmpty { return }
        let now = gestureTime(event)
        let candidate = gesture.press(now, timestamp: event.timestamp)
        if key == 61 && candidate {
            finish(send: false)
            // Delay only the potential second tap. A longer hold is still PTT.
            gestureTimer = Timer.scheduledTimer(withTimeInterval: OptionGesture.tapSeconds, repeats: false) { [weak self] _ in
                guard let self = self, self.held, self.active else { return }
                // Release HID time decides tap vs hold even if this timer ran first.
                self.start(pressedAt: Int64((Date().timeIntervalSince1970 * 1000).rounded()))
            }
        } else { start(pressedAt: Int64((Date().timeIntervalSince1970 * 1000).rounded())) }
    }
    // A generation fences queued microphone callbacks on blur/new press.
    var capturing: Int?
    var ending = false
    var configObserver: NSObjectProtocol?
    var configRestarts = 0
    var configGeneration = 0
    func clearConfigObserver() {
        configGeneration += 1
        if let obs = configObserver {
            NotificationCenter.default.removeObserver(obs)
            configObserver = nil
        }
    }
    func attachAndStartCapture(_ audioEngine: AVAudioEngine, id: Int) throws {
        let input = audioEngine.inputNode
        let source = input.outputFormat(forBus: 0)
        guard source.sampleRate > 0, source.channelCount > 0,
              let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 24000, channels: 1, interleaved: true),
              let converter = AVAudioConverter(from: source, to: target) else {
            throw NSError(domain: "Microphone format unavailable", code: 1)
        }
        // Bound main-loop delivery rather than accumulating an utterance.
        let slots = DispatchSemaphore(value: 8)
        input.installTap(onBus: 0, bufferSize: 1024, format: source) { [weak self] buffer, _ in
            guard slots.wait(timeout: .now()) == .success else {
                DispatchQueue.main.async { if self?.capturing == id { self?.finish(send: false) } }
                return
            }
            let capacity = AVAudioFrameCount(ceil(Double(buffer.frameLength) * 24000 / source.sampleRate) + 32)
            guard let converted = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity) else { slots.signal(); return }
            var supplied = false
            var error: NSError?
            converter.convert(to: converted, error: &error) { _, status in
                if supplied { status.pointee = .noDataNow; return nil }
                supplied = true; status.pointee = .haveData; return buffer
            }
            let data: Data
            if error == nil, let samples = converted.int16ChannelData {
                data = Data(bytes: samples[0], count: Int(converted.frameLength) * 2)
            } else { data = Data() }
            DispatchQueue.main.async {
                defer { slots.signal() }
                guard let self = self, self.capturing == id, canCapture(key: self.key) else { return }
                if error != nil { self.finish(send: false); return }
                // <=100 ms PCM16 frames; no WAV encoding or whole-turn base64.
                for offset in stride(from: 0, to: data.count, by: 4800) {
                    emit(["type": "pcm", "id": id, "audio": data.subdata(in: offset..<min(offset + 4800, data.count)).base64EncodedString()])
                }
            }
        }
        audioEngine.prepare()
        try audioEngine.start()
    }
    func start(pressedAt: Int64) {
        guard canCapture(key: key) else { return }
        fencePlayback()
        finish(send: false)
        sequence += 1
        let id = sequence
        do {
            let audioEngine = AVAudioEngine()
            capturing = id; ending = false; engine = audioEngine; configRestarts = 0
            clearConfigObserver()
            configObserver = NotificationCenter.default.addObserver(
                forName: .AVAudioEngineConfigurationChange, object: audioEngine, queue: .main
            ) { [weak self, weak audioEngine] _ in
                guard let self = self, let audioEngine = audioEngine,
                      self.capturing == id, !self.ending, self.engine === audioEngine, canCapture(key: self.key) else { return }
                guard self.configRestarts < 5 else {
                    diagnostic("Microphone reconfigured repeatedly; turn discarded.")
                    self.finish(send: false)
                    return
                }
                self.configRestarts += 1
                self.configGeneration += 1
                let gen = self.configGeneration
                audioEngine.stop()
                audioEngine.inputNode.removeTap(onBus: 0)
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.03) { [weak self, weak audioEngine] in
                    guard let self = self, let audioEngine = audioEngine,
                          self.capturing == id, !self.ending, self.engine === audioEngine,
                          self.configGeneration == gen, canCapture(key: self.key) else { return }
                    do {
                        try self.attachAndStartCapture(audioEngine, id: id)
                    } catch {
                        diagnostic("Microphone reconfiguration failed; turn discarded.")
                        self.finish(send: false)
                    }
                }
            }
            try attachAndStartCapture(audioEngine, id: id)
            emit(["type": "start", "id": id, "gate": playbackGate, "format": "pcm16", "rate": 24000, "t_ptt_press": pressedAt])
            cue("Tink")
            timer = Timer.scheduledTimer(withTimeInterval: maxTurnSeconds, repeats: false) { [weak self] _ in
                guard let self = self else { return }
                self.finish(send: canCapture(key: self.key))
            }
        } catch {
            diagnostic("Microphone recording failed; turn discarded.")
            finish(send: false)
        }
    }
    func finish(send: Bool) {
        timer?.invalidate(); timer = nil
        clearConfigObserver()
        guard let id = capturing else { return }
        if !send || !canCapture(key: key) {
            capturing = nil; ending = false
            if let current = engine { current.stop(); current.inputNode.removeTap(onBus: 0); engine = nil }
            emit(["type": "cancel", "id": id]); return
        }
        guard !ending else { return }
        ending = true
        let releasedAt = Int64((Date().timeIntervalSince1970 * 1000).rounded())
        if let current = engine { current.stop(); current.inputNode.removeTap(onBus: 0); engine = nil }
        // Already queued chunks precede commit. No recognition/final timer on key-up.
        DispatchQueue.main.async { [weak self] in
            guard let self = self, self.capturing == id else { return }
            self.capturing = nil; self.ending = false
            emit(["type": canCapture(key: self.key) ? "commit" : "cancel", "id": id, "t_ptt_release": releasedAt])
            self.cue("Pop")
        }
    }
    func shutdown(_ code: Int32 = 0) -> Never {
        resetGesture()
        fencePlayback()
        finish(send: false)
        poll?.invalidate(); poll = nil
        for observer in observers { NSWorkspace.shared.notificationCenter.removeObserver(observer) }
        observers.removeAll()
        if let tap = tap { CGEvent.tapEnable(tap: tap, enable: false) }
        // Cleanup precedes termination of any AppKit run loop.
        if code == 0 { NSApp?.terminate(nil) }
        exit(code)
    }
    func installSignalHandlers() {
        for sig in [SIGINT, SIGTERM, SIGHUP] {
            signal(sig, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
            source.setEventHandler { self.shutdown() }
            source.resume(); signals.append(source)
        }
        // One bounded stdin reader, including while permission UI is pending.
        // Main-loop delivery serializes playback with capture/focus fences; sync
        // backpressure prevents a command flood from growing the main queue.
        DispatchQueue.global().async {
            do {
                try readCommands { value in
                    DispatchQueue.main.sync { self.playback(value) }
                }
            } catch {
                DispatchQueue.main.async { self.shutdown(1) }; return
            }
            DispatchQueue.main.async { self.shutdown() }
        }
    }
    func run() {
        held = CGEventSource.keyState(.combinedSessionState, key: key)
        let mask = (1 << CGEventType.keyDown.rawValue) | (1 << CGEventType.keyUp.rawValue) | (1 << CGEventType.flagsChanged.rawValue)
        tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap,
            options: .listenOnly, eventsOfInterest: CGEventMask(mask), callback: { _, type, event, info in
                if let info = info { Unmanaged<Driver>.fromOpaque(info).takeUnretainedValue().event(type, event) }
                return Unmanaged.passUnretained(event)
            }, userInfo: Unmanaged.passUnretained(self).toOpaque())
        guard let tap = tap else {
            diagnostic("Cannot create event tap. Allow your terminal in Privacy & Security > Input Monitoring / Accessibility, then relaunch.")
            shutdown(1)
        }
        CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0), .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)
        let initial = captureState(key: key)
        active = initial.active
        emit(["type": "focus", "active": active, "gate": playbackGate])
        for name in [NSWorkspace.didActivateApplicationNotification,
                     NSWorkspace.didLaunchApplicationNotification,
                     NSWorkspace.didTerminateApplicationNotification] {
            observers.append(NSWorkspace.shared.notificationCenter.addObserver(forName: name,
                object: nil, queue: .main) { [weak self] _ in self?.focus() })
        }
        focus()
        poll = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in self?.focus() }
        diagnostic("PTT ready. Hold \(key == 61 ? "Right Option" : "V") in Minecraft (maximum 120 seconds).")
        RunLoop.main.run()
    }
    var signals: [DispatchSourceSignal] = []
}

// Device-free regression bridge: real CGEvent timestamp conversion + production reducer.
if CommandLine.arguments.contains("--check-gesture-events") {
    var gesture = OptionGesture()
    do {
        try readCommands { value in
            guard let timestamp = value["timestamp"] as? UInt64,
                  let uptime = value["uptime"] as? Double,
                  let down = value["down"] as? Bool,
                  let event = CGEvent(keyboardEventSource: nil, virtualKey: 61, keyDown: down) else { exit(1) }
            event.timestamp = timestamp
            let now = gestureTime(event, uptime: uptime)
            if down { emit(["candidate": gesture.press(now, timestamp: event.timestamp), "time": now]) }
            else {
                let result = gesture.release(now, timestamp: event.timestamp)
                emit(["tap": result.tap, "cycle": result.cycle, "time": now])
            }
        }
        exit(0)
    } catch { exit(1) }
}
if CommandLine.arguments.contains("--check-yield") {
    assert(shouldYieldKey(61, softmaxRunning: true, faceLive: true) == true)
    assert(shouldYieldKey(61, softmaxRunning: true, faceLive: false) == false)
    assert(shouldYieldKey(61, softmaxRunning: false, faceLive: true) == false)
    assert(shouldYieldKey(9, softmaxRunning: true, faceLive: true) == false)
    diagnostic("Softmax key yield checks passed (no device access).")
    exit(0)
}
// Real socket probe and face command, with Softmax.app assumed to be running.
if CommandLine.arguments.contains("--check-face-gate") {
    do {
        try readCommands { value in
            _ = applyFaceCommand(value)
            emit(["yield": shouldYieldKey(61, softmaxRunning: true, faceLive: isSoftmaxFaceLive())])
        }
        exit(0)
    } catch { exit(1) }
}
if CommandLine.arguments.contains("--check-gestures") {
    func check(_ first: Double, _ gap: Double, _ second: Double, _ expected: Bool) {
        var g = OptionGesture()
        assert(!g.press(0)); assert(!g.release(first).cycle)
        _ = g.press(first + gap)
        assert(g.release(first + gap + second).cycle == expected)
    }
    check(0.1, 0.2, 0.1, true)
    check(0.05, 0.45, 0.1, true)
    check(0.30, 0.1, 0.1, false)
    check(0.1, 0.451, 0.1, false)
    check(0.1, 0.1, 0.301, false)
    var g = OptionGesture()
    _ = g.press(0); _ = g.release(0.1); g = OptionGesture() // blur
    assert(!g.press(0.2)); assert(!g.release(0.3).cycle)
    diagnostic("Option gesture boundary checks passed (no device access).")
    exit(0)
}
if CommandLine.arguments.contains("--check-pipe") {
    do { try readCommands { emit($0) }; exit(0) }
    catch { exit(1) }
}
if CommandLine.arguments.contains("--check") { diagnostic("Native imports OK (no device access)."); exit(0) }
let keyName = ProcessInfo.processInfo.environment["CRAFTMAX_PTT_KEY"] ?? "right-option"
guard ["right-option", "v"].contains(keyName) else { diagnostic("CRAFTMAX_PTT_KEY must be right-option or v"); exit(1) }
let driver = Driver(key: keyName == "v" ? 9 : 61)
driver.installSignalHandlers()
// CI exercises real dispatch signals without asking for device permissions.
if CommandLine.arguments.contains("--signal-check") {
    diagnostic("Native signal handlers ready (no device access).")
    RunLoop.main.run()
    exit(1)
}
// Ask before registering the key, never asynchronously during an in-flight hold.
let permission = AVCaptureDevice.authorizationStatus(for: .audio)
if permission == .notDetermined {
    var settled = false
    AVCaptureDevice.requestAccess(for: .audio) { _ in DispatchQueue.main.async { settled = true } }
    // Keep main-queue signal/EOF cleanup responsive during permission prompts.
    while !settled { RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.05)) }
}
guard AVCaptureDevice.authorizationStatus(for: .audio) == .authorized else {
    diagnostic("Microphone denied. Enable your terminal in Privacy & Security > Microphone, then relaunch."); exit(1)
}
diagnostic("Streaming PCM to Command Deck Realtime STT.")
driver.run()
