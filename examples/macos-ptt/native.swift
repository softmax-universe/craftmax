// Device-only driver. Network/provider credentials belong to the Command Deck.
import AppKit
import AVFoundation
import CoreGraphics

func emit(_ value: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: value) {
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

final class Driver: NSObject, AVAudioRecorderDelegate {
    let key: CGKeyCode
    var held = false
    var active = false
    var sequence = 0
    var recorder: AVAudioRecorder?
    var directory: URL?
    var timer: Timer?
    var tap: CFMachPort?
    var observer: NSObjectProtocol?
    var poll: Timer?
    init(key: CGKeyCode) { self.key = key }
    func focus() {
        let now = allowedFrontmost()
        if now != active {
            active = now
            emit(["type": "focus", "active": now])
            diagnostic(now ? "Minecraft focused — hold \(key == 61 ? "Right Option" : "V") to talk." : "Minecraft unfocused.")
            if !now { finish(send: false) }
        }
    }
    func event(_ type: CGEventType, _ event: CGEvent) {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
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
        if !down { held = false; finish(send: active); return }
        guard !held else { return }
        held = true // includes foreign-app presses: focus switching cannot inherit a hold
        guard active else { return }
        // V with shortcuts is never a voice gesture.
        if key == 9 && !event.flags.intersection([.maskCommand, .maskControl, .maskAlternate, .maskShift]).isEmpty { return }
        start()
    }
    func start() {
        guard recorder == nil, allowedFrontmost() else { return }
        sequence += 1
        do {
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent("craftmax-ptt-" + UUID().uuidString)
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: false,
                attributes: [.posixPermissions: 0o700])
            directory = dir
            let r = try AVAudioRecorder(url: dir.appendingPathComponent("turn.wav"), settings: [
                AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16000,
                AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 16,
                AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false
            ])
            recorder = r
            r.delegate = self
            guard r.record(forDuration: 10) else { throw NSError(domain: "Recording could not start", code: 1) }
            emit(["type": "start", "id": sequence])
            timer = Timer.scheduledTimer(withTimeInterval: 10, repeats: false) { [weak self] _ in
                self?.finish(send: allowedFrontmost())
            }
        } catch {
            diagnostic("Microphone recording failed; turn discarded.")
            finish(send: false)
        }
    }
    func finish(send: Bool) {
        timer?.invalidate(); timer = nil
        guard let r = recorder else {
            if let dir = directory { try? FileManager.default.removeItem(at: dir) }; directory = nil
            return
        }
        recorder = nil // detach before delegate callbacks from stop()
        r.delegate = nil
        r.stop()
        defer {
            if let dir = directory { try? FileManager.default.removeItem(at: dir) }
            directory = nil
        }
        if send && allowedFrontmost(), let data = try? Data(contentsOf: r.url), data.count > 44, data.count <= 1_000_000 {
            emit(["type": "audio", "id": sequence, "audio": data.base64EncodedString()])
        } else { emit(["type": "cancel", "id": sequence]) }
        // held stays latched after the cap; only a physical release rearms.
    }
    func audioRecorderDidFinishRecording(_ recorder: AVAudioRecorder, successfully flag: Bool) {
        if self.recorder === recorder { finish(send: flag && allowedFrontmost()) }
    }
    func audioRecorderEncodeErrorDidOccur(_ recorder: AVAudioRecorder, error: Error?) {
        if self.recorder === recorder { finish(send: false) }
    }
    func shutdown(_ code: Int32 = 0) -> Never {
        finish(send: false)
        if let tap = tap { CGEvent.tapEnable(tap: tap, enable: false) }
        exit(code)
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
        emit(["type": "focus", "active": allowedFrontmost()]); active = allowedFrontmost()
        observer = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification,
            object: nil, queue: .main) { [weak self] _ in self?.focus() }
        poll = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in self?.focus() }
        // Parent holds stdin open. EOF releases the microphone even if Node crashes.
        DispatchQueue.global().async {
            while !FileHandle.standardInput.availableData.isEmpty {}
            DispatchQueue.main.async { self.shutdown() }
        }
        for sig in [SIGINT, SIGTERM, SIGHUP] {
            signal(sig, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
            source.setEventHandler { self.shutdown() }
            source.resume(); signals.append(source)
        }
        diagnostic("PTT ready. Hold \(key == 61 ? "Right Option" : "V") in Minecraft (maximum 10 seconds).")
        RunLoop.main.run()
    }
    var signals: [DispatchSourceSignal] = []
}

if CommandLine.arguments.contains("--check") { diagnostic("Native imports OK (no device access)."); exit(0) }
let keyName = ProcessInfo.processInfo.environment["CRAFTMAX_PTT_KEY"] ?? "right-option"
guard ["right-option", "v"].contains(keyName) else { diagnostic("CRAFTMAX_PTT_KEY must be right-option or v"); exit(1) }
// Ask before registering the key, never asynchronously during an in-flight hold.
let permission = AVCaptureDevice.authorizationStatus(for: .audio)
if permission == .notDetermined {
    let semaphore = DispatchSemaphore(value: 0)
    AVCaptureDevice.requestAccess(for: .audio) { _ in semaphore.signal() }
    semaphore.wait()
}
guard AVCaptureDevice.authorizationStatus(for: .audio) == .authorized else {
    diagnostic("Microphone denied. Enable your terminal in Privacy & Security > Microphone, then relaunch."); exit(1)
}
let driver = Driver(key: keyName == "v" ? 9 : 61)
driver.run()
