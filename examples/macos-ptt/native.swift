// Device-only driver. Network/provider credentials belong to the Command Deck.
import AppKit
import AVFoundation
import CoreGraphics
import Speech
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

// 120 s of 48 kHz stereo 16-bit WAV is 23 MB; keep in sync with connector/voice/limits.mjs.
let maxTurnSeconds: TimeInterval = 120
let maxWavBytes = 24_000_000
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

final class Driver: NSObject, AVAudioRecorderDelegate {
    let key: CGKeyCode
    var held = false
    var active = false
    var sequence = 0
    var playbackGate = 0
    let output = PCMOutput()
    func fencePlayback() { playbackGate += 1; output.stop() }
    func playback(_ value: [String: Any]) {
        guard let type = value["type"] as? String, let id = value["id"] as? Int else { return }
        if type == "pcm.stop" { if output.id == id { output.stop() }; return }
        guard active, !held, allowedFrontmost() else {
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
    var recorder: AVAudioRecorder?
    var directory: URL?
    var timer: Timer?
    var tap: CFMachPort?
    var observer: NSObjectProtocol?
    var poll: Timer?
    var recognizer: SFSpeechRecognizer?
    var engine: AVAudioEngine?
    var request: SFSpeechAudioBufferRecognitionRequest?
    var recognition: SFSpeechRecognitionTask?
    var latest = ""
    var speechComplete = false
    var finalizing = false
    var finalTimer: Timer?
    var backupFile: AVAudioFile?
    var backupDir: URL?
    var backupUrl: URL?
    let earcons = ProcessInfo.processInfo.environment["CRAFTMAX_PTT_EARCON"] != "0"
    init(key: CGKeyCode) { self.key = key }
    func cue(_ name: String) {
        guard earcons, let sound = NSSound(named: NSSound.Name(name)) else { return }
        sound.volume = 0.15
        sound.play() // asynchronous; never wait for playback
    }
    func focus() {
        let now = allowedFrontmost()
        if now != active {
            active = now
            fencePlayback()
            emit(["type": "focus", "active": now, "gate": playbackGate])
            diagnostic(now ? "Minecraft focused — hold \(key == 61 ? "Right Option" : "V") to talk." : "Minecraft unfocused.")
            if !now { finish(send: false) }
        }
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
        if !down { held = false; finish(send: active); return }
        guard !held else { return }
        held = true // includes foreign-app presses: focus switching cannot inherit a hold
        guard active else { return }
        // V with shortcuts is never a voice gesture.
        if key == 9 && !event.flags.intersection([.maskCommand, .maskControl, .maskAlternate, .maskShift]).isEmpty { return }
        start()
    }
    func start() {
        guard allowedFrontmost() else { return }
        // A fresh press retires any previous turn still waiting for its final callback.
        fencePlayback()
        finish(send: false)
        sequence += 1
        do {
            if let recognizer = recognizer, recognizer.isAvailable,
               recognizer.supportsOnDeviceRecognition,
               SFSpeechRecognizer.authorizationStatus() == .authorized {
                try startSpeech(recognizer)
            } else {
                try startCloud()
            }
            emit(["type": "start", "id": sequence, "gate": playbackGate])
            cue("Tink")
            timer = Timer.scheduledTimer(withTimeInterval: maxTurnSeconds, repeats: false) { [weak self] _ in
                self?.finish(send: allowedFrontmost())
            }
        } catch {
            diagnostic("Microphone recording failed; turn discarded.")
            finish(send: false)
        }
    }
    func startSpeech(_ recognizer: SFSpeechRecognizer) throws {
        let audioEngine = AVAudioEngine()
        let input = audioEngine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            throw NSError(domain: "Microphone unavailable", code: 1)
        }
        let audioRequest = SFSpeechAudioBufferRecognitionRequest()
        audioRequest.requiresOnDeviceRecognition = true
        audioRequest.shouldReportPartialResults = true
        audioRequest.addsPunctuation = true
        audioRequest.taskHint = .dictation
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("craftmax-ptt-speech-" + UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: false,
            attributes: [.posixPermissions: 0o700])
        let wavUrl = dir.appendingPathComponent("turn.wav")
        let wavFile = try? AVAudioFile(forWriting: wavUrl, settings: [
            AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: format.sampleRate,
            AVNumberOfChannelsKey: Int(format.channelCount), AVLinearPCMBitDepthKey: 16,
            AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false
        ], commonFormat: format.commonFormat, interleaved: format.isInterleaved)
        backupDir = dir; backupUrl = wavUrl; backupFile = wavFile
        latest = ""; speechComplete = false; finalizing = false
        engine = audioEngine; request = audioRequest
        let id = sequence
        recognition = recognizer.recognitionTask(with: audioRequest) { [weak self] result, error in
            // Speech callbacks are not guaranteed to arrive on the event-tap run loop.
            DispatchQueue.main.async {
                guard let self = self, self.sequence == id, self.request === audioRequest else { return }
                guard allowedFrontmost() else { self.finish(send: false); return }
                if let result = result {
                    let text = result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !text.isEmpty, text != self.latest {
                        self.latest = text
                        emit(["type": "partial", "id": id, "text": text])
                    }
                    if result.isFinal { self.speechComplete = true }
                }
                if let error = error {
                    self.speechComplete = true
                    if self.latest.isEmpty {
                        diagnostic("On-device speech note: \(error.localizedDescription)")
                    }
                }
                if self.finalizing && self.speechComplete { self.deliverSpeech() }
            }
        }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak wavFile] buffer, _ in
            audioRequest.append(buffer)
            try? wavFile?.write(from: buffer)
        }
        audioEngine.prepare()
        try audioEngine.start()
    }
    func startCloud() throws {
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
            guard r.record(forDuration: maxTurnSeconds) else { throw NSError(domain: "Recording could not start", code: 1) }
    }
    func stopEngine() {
        if let engine = engine {
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
            self.engine = nil
        }
    }
    func clearSpeech(removeBackup: Bool = true) {
        finalTimer?.invalidate(); finalTimer = nil
        stopEngine()
        backupFile = nil
        if removeBackup {
            if let dir = backupDir { try? FileManager.default.removeItem(at: dir) }
            backupDir = nil; backupUrl = nil
        }
        let task = recognition
        recognition = nil; request = nil; finalizing = false; latest = ""
        task?.cancel() // detach first: queued callbacks cannot publish after cancellation
    }
    func deliverSpeech() {
        guard request != nil, finalizing else { return }
        let text = latest
        let dir = backupDir, url = backupUrl
        clearSpeech(removeBackup: false)
        backupDir = nil; backupUrl = nil
        defer { if let dir = dir { try? FileManager.default.removeItem(at: dir) } }
        if allowedFrontmost() && !text.isEmpty {
            emit(["type": "transcript", "id": sequence, "text": text])
        } else if allowedFrontmost(), let url = url, let data = try? Data(contentsOf: url), data.count > 44, data.count <= maxWavBytes {
            diagnostic("On-device speech returned empty; falling back to cloud STT for this turn.")
            emit(["type": "audio", "id": sequence, "audio": data.base64EncodedString()])
        } else { emit(["type": "cancel", "id": sequence]) }
    }
    func finish(send: Bool) {
        timer?.invalidate(); timer = nil
        if let request = request {
            if !send || !allowedFrontmost() {
                clearSpeech()
                emit(["type": "cancel", "id": sequence])
                return
            }
            guard !finalizing else { return }
            finalizing = true
            stopEngine()
            request.endAudio()
            cue("Pop")
            if speechComplete { deliverSpeech() }
            else {
                finalTimer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: false) { [weak self] _ in
                    self?.deliverSpeech()
                }
            }
            return
        }
        guard let r = recorder else {
            if let dir = directory { try? FileManager.default.removeItem(at: dir) }; directory = nil
            return
        }
        recorder = nil // detach before delegate callbacks from stop()
        r.delegate = nil
        r.stop()
        if send { cue("Pop") }
        defer {
            if let dir = directory { try? FileManager.default.removeItem(at: dir) }
            directory = nil
        }
        if send && allowedFrontmost(), let data = try? Data(contentsOf: r.url), data.count > 44, data.count <= maxWavBytes {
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
        fencePlayback()
        finish(send: false)
        poll?.invalidate(); poll = nil
        if let observer = observer { NSWorkspace.shared.notificationCenter.removeObserver(observer) }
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
        active = allowedFrontmost()
        emit(["type": "focus", "active": active, "gate": playbackGate])
        observer = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification,
            object: nil, queue: .main) { [weak self] _ in self?.focus() }
        poll = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in self?.focus() }
        diagnostic("PTT ready. Hold \(key == 61 ? "Right Option" : "V") in Minecraft (maximum 10 seconds).")
        RunLoop.main.run()
    }
    var signals: [DispatchSourceSignal] = []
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
if ProcessInfo.processInfo.environment["CRAFTMAX_PTT_STT"] == "cloud" {
    diagnostic("Cloud STT selected.")
    driver.run()
} else {
    // Permission is settled before keys are registered, never during a hold.
    SFSpeechRecognizer.requestAuthorization { status in
        DispatchQueue.main.async {
            if status == .authorized, let recognizer = SFSpeechRecognizer(locale: Locale.current),
               recognizer.supportsOnDeviceRecognition {
                driver.recognizer = recognizer
                diagnostic("On-device streaming STT enabled.")
            } else { diagnostic("On-device speech unavailable or denied; using cloud STT.") }
            driver.run()
        }
    }
    RunLoop.main.run()
}
