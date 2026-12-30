import AppKit
import SwiftUI
import ScreenCaptureKit
import Vision

// Local to the companion. No captured text, images or raw events enter the activity list.
@MainActor
final class SessionTools: ObservableObject {
    @Published private(set) var target: NSRunningApplication?
    @Published private(set) var watchInput = false
    @Published private(set) var events: [String] = []
    @Published private(set) var busy = false
    @Published var notice = ""
    private var observer: NSObjectProtocol?
    private var monitor: Any?
    private var generation = 0
    private let zh = ProcessInfo.processInfo.environment["VIVI_LANG"] == "zh"
    private func log(_ en: String, _ cn: String) {
        notice = zh ? cn : en
        let shown = notice
        Task {
            try? await Task.sleep(for: .seconds(5))
            if notice == shown { notice = "" }
        }
        events = Array(([Date().formatted(date: .omitted, time: .standard) + "  " + notice] + events).prefix(8))
    }
    private var front: NSRunningApplication? {
        guard let app = NSWorkspace.shared.frontmostApplication,
              app != NSRunningApplication.current, !app.isTerminated else { return nil }
        return app
    }
    func reset() {
        if let observer { NSWorkspace.shared.notificationCenter.removeObserver(observer) }
        if let monitor { NSEvent.removeMonitor(monitor) }
        observer = nil
        monitor = nil
        target = nil
        watchInput = false
        generation += 1
        busy = false
    }
    func toggleFocus(stop: @escaping @MainActor @Sendable () -> Void) {
        if let observer {
            NSWorkspace.shared.notificationCenter.removeObserver(observer)
            self.observer = nil
            target = nil
            log("App switch guard off", "已关闭切换应用时中断")
            return
        }
        guard let app = front else { log("Focus the target app first", "请先切换至目标应用"); return }
        target = app
        observer = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
        ) { [weak self] event in
            let next = event.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
            MainActor.assumeIsolated {
                guard let self, let target = self.target, next != target else { return }
                self.reset()
                self.log("App changed · stopped", "应用已切换，已停止控制")
                stop()
            }
        }
        log("Stop on app switch", "切换应用时停止控制")
    }
    func toggleInput(stop: @escaping @MainActor @Sendable () -> Void) {
        if let monitor {
            NSEvent.removeMonitor(monitor)
            self.monitor = nil
            watchInput = false
            log("Takeover guard off", "已关闭人工接管保护")
            return
        }
        guard CGPreflightListenEventAccess() else { log("Allow Input Monitoring first", "请先开启输入监控权限"); return }
        monitor = NSEvent.addGlobalMonitorForEvents(matching: [.keyDown,.leftMouseDown,.rightMouseDown,.scrollWheel]) { [weak self] event in
            guard let cg = event.cgEvent, cg.getIntegerValueField(.eventSourceUnixProcessID) == 0 else { return }
            MainActor.assumeIsolated {
                guard let self, self.watchInput else {return}
                self.reset()
                self.log("Manual input · stopped", "检测到手动输入，已停止控制")
                stop()
            }
        }
        watchInput = monitor != nil
        if watchInput { log("Stop on manual input", "手动输入时停止控制") }
        else { log("Input monitoring unavailable", "输入监控不可用") }
    }
    private func attribute(_ item: AXUIElement, _ key: String) -> CFTypeRef? {
        var value: CFTypeRef?
        return AXUIElementCopyAttributeValue(item,key as CFString,&value) == .success ? value : nil
    }
    private func secure(_ app: NSRunningApplication) -> Bool {
        let root = AXUIElementCreateApplication(app.processIdentifier)
        guard let item = attribute(root,kAXFocusedUIElementAttribute),
              CFGetTypeID(item) == AXUIElementGetTypeID() else { return true }
        let focused = item as! AXUIElement
        return attribute(focused,kAXSubroleAttribute) as? String == kAXSecureTextFieldSubrole
    }
    func extract(ocr: Bool, append: @escaping (String) -> Void) {
        guard !busy, let app = front, AXIsProcessTrusted(), !secure(app) else {
            log("Check Accessibility and focus a non-password field", "请检查辅助功能权限并聚焦非密码控件")
            return
        }
        busy = true
        generation += 1
        let ticket = generation
        Task {
            defer { if generation == ticket { busy = false } }
            do {
                let text: String
                if ocr {
                    guard #available(macOS 14, *), CGPreflightScreenCaptureAccess() else { throw CaptureError.unavailable }
                    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
                    let windows = content.windows.filter { $0.owningApplication?.processID == app.processIdentifier && $0.windowLayer == 0 && $0.isOnScreen }
                    guard windows.count == 1, let window = windows.first, front == app, !secure(app), ticket == generation else { throw CaptureError.unavailable }
                    let config = SCStreamConfiguration()
                    config.showsCursor = false
                    config.width = min(2560, Int(window.frame.width * 2))
                    config.height = Int(CGFloat(config.width) * window.frame.height / max(1,window.frame.width))
                    guard config.width > 0, config.height > 0, config.height <= 4096 else {throw CaptureError.unavailable}
                    let image = try await SCScreenshotManager.captureImage(contentFilter: SCContentFilter(desktopIndependentWindow: window), configuration: config)
                    text = try await Task.detached(priority: .userInitiated) {
                        let request = VNRecognizeTextRequest()
                        request.recognitionLanguages = ["zh-Hans","en-US"]
                        request.recognitionLevel = .accurate
                        try VNImageRequestHandler(cgImage: image,options: [:]).perform([request])
                        return (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
                    }.value
                } else {
                    let root = AXUIElementCreateApplication(app.processIdentifier)
                    guard let item = attribute(root,kAXFocusedUIElementAttribute),
                          CFGetTypeID(item) == AXUIElementGetTypeID(),
                          let selection = attribute(item as! AXUIElement,kAXSelectedTextAttribute) as? String else { throw CaptureError.unavailable }
                    text = selection
                }
                guard ticket == generation else {return}
                guard front == app, !app.isTerminated, !secure(app), !text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else {throw CaptureError.unavailable}
                append(String(text.prefix(4000)))
                log("Added to draft · review before sending", "已加入草稿，发送前请核对")
            } catch {
                if ticket == generation { log("Check permissions, selection or window count", "请检查权限、选区或是否只有一个可见窗口") }
            }
        }
    }
    private enum CaptureError: Error { case unavailable }
}
