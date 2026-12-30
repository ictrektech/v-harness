import AppKit
import SwiftUI

private final class ControlPanel: NSPanel {
    override var canBecomeKey: Bool { true }
}

struct FreefallControl: View {
    @ObservedObject var state: AppState
    let open: (String) -> Void

    var body: some View {
        ViviControl(engine: "Freefall", status: state.current?.title ?? state.effectiveMode.rawValue,
            listening: state.listening || state.live, draft: $state.draft,
            toggleVoice: {
                if state.live { state.setLive(false) }
                else if state.listening { state.stopListening() }
                else { state.startListening() }
            },
            submit: { state.ask(state.draft) }, interrupt: { state.stop() },
            tools: { open("controls") }, history: { open("history") }, settings: { open("settings") },
            finish: { state.stop(); NSApp.terminate(nil) },
            liveAction: { state.setLive(!state.live) })
            .padding(10)
    }

    static func panel(state: AppState, open: @escaping (String) -> Void) -> NSPanel {
        let area = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        let panel = ControlPanel(contentRect: NSRect(x: area.midX - 260, y: area.minY + 14, width: 520, height: 90),
            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isReleasedWhenClosed = false
        panel.level = .floating
        panel.isMovableByWindowBackground = true
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hidesOnDeactivate = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.contentView = NSHostingView(rootView: FreefallControl(state: state, open: open))
        panel.orderFrontRegardless()
        return panel
    }
}
