import AppKit
import SwiftUI

// Both engines retain ownership of consent, capture, audio and replay.
struct ViviControl: View {
    let engine: String
    let status: String
    let listening: Bool
    @Binding var draft: String
    let toggleVoice: () -> Void
    let submit: () -> Void
    let interrupt: () -> Void
    let tools: () -> Void
    let history: () -> Void
    let settings: () -> Void
    let finish: @MainActor @Sendable () -> Void
    var liveAction: (() -> Void)? = nil

    @StateObject private var session = SessionTools()
    private func insertText(_ text: String) {
        draft += (draft.isEmpty ? "" : "\n") + text
    }
    private var zh: Bool { ProcessInfo.processInfo.environment["VIVI_LANG"] == "zh" }
    @Environment(\.accessibilityReduceTransparency) private var solid
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        HStack(spacing: 12) {
            Button(action: toggleVoice) {
                Image(systemName: listening ? "waveform" : "mic.fill")
                    .font(.system(size: 21, weight: .medium))
                    .foregroundStyle(.white)
                    .frame(width: 46, height: 46)
                    .background(LinearGradient(colors: [.cyan, .indigo, .purple], startPoint: .topLeading, endPoint: .bottomTrailing), in: Circle())
                    .overlay(Circle().stroke(.white.opacity(0.55)))
                    .shadow(color: .indigo.opacity(listening ? 0.46 : 0.18), radius: 5, y: 2)
            }
            .help(listening ? (zh ? "停止收听" : "Mute") : (zh ? "语音输入" : "Voice input"))
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 7) {
                    Text(engine).font(.system(size: 12, weight: .semibold))
                    Circle().fill(listening ? Color.green : Color.secondary).frame(width: 5, height: 5)
                    Text(session.busy ? (zh ? "正在识别…" : "Reading…") : session.notice.isEmpty ? status : session.notice).help(session.notice).foregroundStyle(.secondary).font(.system(size: 11)).lineLimit(1)
                }
                TextField(zh ? "说出或输入指令…" : "Speak or type a command…", text: $draft)
                    .textFieldStyle(.plain).font(.system(size: 15)).onSubmit(submit)
            }.frame(maxWidth: .infinity, alignment: .leading)
            if !draft.isEmpty {
                Button(action: submit) { Image(systemName: "arrow.up.circle.fill").font(.title2).foregroundStyle(.indigo) }
                    .help(zh ? "发送" : "Send")
            }
            Button(action: tools) {
                Image(systemName: engine == "Freefall" ? "slider.horizontal.3" : "pencil.tip").frame(width: 26, height: 32)
            }.help(zh ? "操作工具" : "Controls")
            Menu {
                if let liveAction {
                    Button(zh ? "实时语音与画面…" : "Live voice and screen…", action: liveAction)
                }
                Section(zh ? "添加到草稿 · 不自动发送" : "Add to draft · review before sending") {
                    Button(zh ? "读取选中文字" : "Read selection") { session.extract(ocr: false, append: insertText) }
                    Button(zh ? "识别当前窗口文字" : "Recognize window text") { session.extract(ocr: true, append: insertText) }
                }.disabled(session.busy || listening)
                Section(zh ? "本次控制保护" : "Session safeguards") {
                    Button(session.target.map { (zh ? "已锁定 · " : "Stop on leaving · ") + ($0.localizedName ?? "") } ?? (zh ? "切换应用时停止" : "Stop on app switch")) { session.toggleFocus(stop: finish) }
                    Button(session.watchInput ? (zh ? "✓ 手动输入时停止" : "✓ Stop on manual input") : (zh ? "手动输入时停止" : "Stop on manual input")) { session.toggleInput(stop: finish) }
                    if !session.events.isEmpty {
                        Menu(zh ? "本次活动" : "Session activity") {
                            ForEach(Array(session.events.enumerated()), id: \.offset) { item in Text(item.element) }
                        }
                    }
                }
                Button(zh ? "任务历史" : "Task history", action: history)
                Button(zh ? "设置" : "Settings", action: settings)
                Button(zh ? "中断任务" : "Interrupt task", action: interrupt)
            } label: { Image(systemName: session.watchInput || session.target != nil ? "checkmark.shield.fill" : "ellipsis.circle").frame(width: 26, height: 32) }
            .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
            Button(action: finish) {
                RoundedRectangle(cornerRadius: 3).fill(.red).frame(width: 13, height: 13)
                    .frame(width: 36, height: 36).background(.red.opacity(0.13), in: Circle())
            }.help(zh ? "停止控制" : "Stop control")
        }
        .buttonStyle(.plain).font(.system(size: 16, weight: .medium))
        .padding(.leading, 11).padding(.trailing, 16).frame(height: 70)
        .background { if solid { Capsule().fill(Color(nsColor: .windowBackgroundColor)) }
                      else { Capsule().fill(.regularMaterial) } }
        .overlay(Capsule().stroke(.white.opacity(0.32)))
        .shadow(color: .black.opacity(0.15), radius: 6, y: 2)
        .animation(still ? nil : .easeInOut(duration: 0.16), value: listening)
        .onDisappear { session.reset() }
        .onChange(of: session.notice) { _ in
            guard !session.notice.isEmpty else { return }
            NSAccessibility.post(element: NSApp as Any, notification: .announcementRequested, userInfo: [.announcement: session.notice])
        }
        .onExitCommand(perform: interrupt)
    }
}
