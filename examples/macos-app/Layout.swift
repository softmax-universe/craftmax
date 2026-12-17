import AppKit
import ApplicationServices

final class MinecraftLayout {
    private var discovered: (pid: Int32, path: String, start: Double)?

    // Discover one supported launched game, not the launcher or arbitrary Java.
    // Pin the incarnation in memory; never silently adopt a replacement after exit.
    private func discover() -> (pid: Int32, path: String, start: Double)? {
        if let discovered = discovered { return discovered }
        let candidates = NSWorkspace.shared.runningApplications.compactMap { app -> (Int32, String, Double)? in
            guard !app.isTerminated,
                  let path = app.executableURL?.path, let start = MinecraftProcessIdentity.launchTime(pid: app.processIdentifier),
                  MinecraftProcessIdentity.supportedRuntime(path: path, home: NSHomeDirectory()) else { return nil }
            var value: CFTypeRef?
            let element = AXUIElementCreateApplication(app.processIdentifier)
            guard AXUIElementCopyAttributeValue(element, kAXWindowsAttribute as CFString, &value) == .success,
                  let windows = value as? [AXUIElement], windows.count == 1,
                  AXUIElementCopyAttributeValue(windows[0], kAXTitleAttribute as CFString, &value) == .success,
                  let title = value as? String, MinecraftProcessIdentity.gameWindow(title: title) else { return nil }
            return (app.processIdentifier, path, start)
        }
        guard candidates.count == 1, let candidate = candidates.first else { return nil }
        discovered = candidate
        return candidate
    }
    // Require a selected live PID. Never move every process named java.
    func restore(deck: NSWindow, config: WorkspaceConfig, prompt: Bool) -> String? {
        let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: prompt] as CFDictionary
        guard AXIsProcessTrustedWithOptions(options) else {
            return "Layout unavailable — enable CraftMax in Privacy & Security > Accessibility, then Restore."
        }
        let selected = config.minecraftPid == nil ? discover() : nil
        guard let pid = config.minecraftPid ?? selected?.pid, pid > 0,
              let app = NSRunningApplication(processIdentifier: pid), !app.isTerminated,
              MinecraftProcessIdentity.matches(expectedPath: config.minecraftExecutablePath ?? selected?.path,
                  expectedStart: config.minecraftLaunchTime ?? selected?.start, actualPath: app.executableURL?.path,
                  actualStart: MinecraftProcessIdentity.launchTime(pid: app.processIdentifier)) else {
            return "Minecraft identity missing or stale — reselect the live game process, executable path and launch time."
        }
        let element = AXUIElementCreateApplication(pid)
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, kAXWindowsAttribute as CFString, &value) == .success,
              let windows = value as? [AXUIElement], windows.count == 1, let window = windows.first else {
            return "Minecraft window missing or ambiguous — open one game window, then Restore."
        }
        var titleValue: CFTypeRef?
        guard AXUIElementCopyAttributeValue(window, kAXTitleAttribute as CFString, &titleValue) == .success,
              let title = titleValue as? String, MinecraftProcessIdentity.gameWindow(title: title) else {
            return "Selected process has no verified Minecraft window — no external window was moved."
        }
        // AppKit screen coordinates are bottom-left; AX coordinates are top-left.
        var positionValue: CFTypeRef?
        var gamePosition = CGPoint.zero
        let positionKnown = AXUIElementCopyAttributeValue(window, kAXPositionAttribute as CFString, &positionValue) == .success
        if positionKnown, let value = positionValue, CFGetTypeID(value) == AXValueGetTypeID() {
            AXValueGetValue(unsafeBitCast(value, to: AXValue.self), .cgPoint, &gamePosition)
        }
        guard let primary = NSScreen.screens.first else { return "No display available." }
        let gamePoint = NSPoint(x: gamePosition.x, y: primary.frame.maxY - gamePosition.y - 1)
        let screen = (positionKnown ? NSScreen.screens.first(where: { $0.frame.contains(gamePoint) }) : nil)
            ?? deck.screen ?? NSScreen.main
        guard let screen = screen else { return "No display available." }
        let frame = screen.visibleFrame
        let width = (frame.width - 24) / 2
        let left = NSRect(x: frame.minX + 8, y: frame.minY + 8, width: width, height: frame.height - 16)
        deck.setFrame(left, display: true)
        var position = CGPoint(x: left.maxX + 8, y: primary.frame.maxY - frame.maxY + 8)
        var size = CGSize(width: width, height: frame.height - 16)
        guard let p = AXValueCreate(.cgPoint, &position), let s = AXValueCreate(.cgSize, &size) else { return "Window layout unavailable." }
        let unminimize = AXUIElementSetAttributeValue(window, kAXMinimizedAttribute as CFString, kCFBooleanFalse)
        let moved = AXUIElementSetAttributeValue(window, kAXPositionAttribute as CFString, p)
        let resized = AXUIElementSetAttributeValue(window, kAXSizeAttribute as CFString, s)
        let raised = AXUIElementPerformAction(window, kAXRaiseAction as CFString)
        guard [unminimize, moved, resized, raised].allSatisfy({ $0 == .success }) else {
            return "Minecraft refused part of layout (fullscreen, minimized or Accessibility denied). Arrange manually and retry."
        }
        return nil
    }
}
