"""Stage the pinned upstream front ends. The release signer signs nested apps inside out."""
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys


def patch(file, old, new):
    text = file.read_text(encoding="utf8")
    if old not in text:
        raise RuntimeError(f"Native interface changed in {file.name}: {old[:42]}")
    file.write_text(text.replace(old, new), encoding="utf8")


def adapt_mini(src):
    bar = src / "MiniSkydiveApp/FloatingCompanionView.swift"
    patch(bar, 'Button { vm.stopCurrentTask() }', 'Button { vm.stopCurrentTask(); NSApp.terminate(nil) }')
    patch(bar, 'Button("Stop") { vm.stopCurrentTask() }', 'Button("Stop") { vm.stopCurrentTask(); NSApp.terminate(nil) }')
    patch(bar, 'Stop current action (Esc)', 'Stop control')
    patch(bar, '            mainFloatingBar\n', """            ViviControl(engine: "MiniSkydive", status: phaseDisplay.label,
                listening: vm.liveEnabled, draft: $vm.draftText,
                toggleVoice: { vm.setLive(!vm.liveEnabled) },
                submit: { vm.submitDraft() }, interrupt: { vm.stopCurrentTask() },
                tools: { drawer = drawer == .ink ? .none : .ink },
                history: { drawer = drawer == .activity ? .none : .activity },
                settings: openSettings,
                finish: { vm.stopCurrentTask(); NSApp.terminate(nil) })
""")
    kit = src / "MiniSkydiveKit"
    client = kit / "Session/SkydiveSessionClient.swift"
    vm = src / "MiniSkydiveApp/MiniSkydiveViewModel.swift"
    patch(kit / "Core/BrainLauncher.swift", ") async -> StartOutcome {", ''') async -> StartOutcome {
        if let endpoint = ProcessInfo.processInfo.environment["VIVI_ENDPOINT"] {
            return wsURL.absoluteString == endpoint ? .alreadyRunning : .failed("Reconnect from Vivi")
        }''')
    patch(vm, 'let savedWS = defaults.string(forKey: "ms.brainWSURL")', 'let savedWS = ProcessInfo.processInfo.environment["VIVI_ENDPOINT"] ?? defaults.string(forKey: "ms.brainWSURL")')
    patch(vm, 'URL(string: brainWSURL.trimmingCharacters', 'URL(string: ProcessInfo.processInfo.environment["VIVI_ENDPOINT"] ?? brainWSURL.trimmingCharacters')
    patch(client, 'let task = urlSession.webSocketTask(with: wsURL)', '''guard let endpoint = ProcessInfo.processInfo.environment["VIVI_ENDPOINT"],
              endpoint == wsURL.absoluteString else { return }
        let task = urlSession.webSocketTask(with: Self.viviRequest(wsURL))''')
    patch(client, '    private func openSocket() {', '''    public static func viviRequest(_ url: URL) -> URLRequest {
        var request = URLRequest(url: url)
        let env = ProcessInfo.processInfo.environment
        if let raw = env["VIVI_ENDPOINT"], let base = URL(string: raw),
           url.host == "127.0.0.1", url.port == base.port {
            request.setValue(env["VIVI_SESSION"], forHTTPHeaderField: "X-Vivi-Session")
        }
        return request
    }

    private func openSocket() {''')
    patch(client, 'var req = URLRequest(url: url)', 'var req = Self.viviRequest(url)')
    patch(vm, 'var req = URLRequest(url: url)', 'var req = SkydiveSessionClient.viviRequest(url)')
    patch(vm, 'URLSession.shared.data(from: url)', 'URLSession.shared.data(for: SkydiveSessionClient.viviRequest(url))')


def adapt_freefall(src):
    patch(src / "FreefallApp/PopoverView.swift", "Button { state.stop() }", "Button { state.stop(); NSApp.terminate(nil) }")
    state = src / "FreefallApp/AppState.swift"
    main = src / "FreefallApp/main.swift"
    patch(src / "FreefallCore/BrainLaunch.swift", '        Provider(name: "Demo",', """        Provider(name: "Vivi", vendor: "openai-compatible", keyAccount: nil,
                 defaultModel: ProcessInfo.processInfo.environment["VIVI_MODEL"] ?? "", keyHint: "Select the model in Vivi"),
        Provider(name: "Demo",""")
    patch(state, 'if let saved = d.string(forKey: "provider") {', """if let selected = ProcessInfo.processInfo.environment["VIVI_MODEL"] {
            provider = "Vivi"
            model = selected
        } else if let saved = d.string(forKey: "provider") {""")
    patch(state, '        Disclosure.recipients(provider: provider,', """        if let destination = ProcessInfo.processInfo.environment["VIVI_DESTINATION"] {
            return [destination]
        }
        return Disclosure.recipients(provider: provider,""")
    patch(state, '        consent.accept(shownRecipients)', """        consent.accept(shownRecipients)
        if ProcessInfo.processInfo.environment["VIVI_ENDPOINT"] != nil { onboarded = true }""")
    patch(main, 'if !state.onboarded { show("onboarding") } else { openCommandBox() }',
          'if !state.disclosureAccepted { state.connect() } else { openCommandBox() }')
    patch(main, '    var commandPanel: NSPanel?', '    var commandPanel: NSPanel?\n    var viviPanel: NSPanel?')
    patch(state, 'brainURL = d.string(forKey: "brainURL")', 'brainURL = ProcessInfo.processInfo.environment["VIVI_ENDPOINT"] ?? d.string(forKey: "brainURL")')
    patch(state, 'autoStartBrain = d.object(forKey: "autoStartBrain") as? Bool ?? true', 'autoStartBrain = false')
    patch(state, 'guard let url = BrainLaunch.sessionURL(brainURL) else {', 'guard let url = BrainLaunch.sessionURL(ProcessInfo.processInfo.environment["VIVI_ENDPOINT"] ?? brainURL) else {')
    patch(state, 'guard autoStartBrain, BrainLaunch.localEndpoint(url.absoluteString) != nil else {', '''if ProcessInfo.processInfo.environment["VIVI_ENDPOINT"] != nil {
            openSession(at: url)
            return
        }
        guard autoStartBrain, BrainLaunch.localEndpoint(url.absoluteString) != nil else {''')
    patch(state, 'if let own = brain.ownerConnection(for: url) {', '''if let endpoint = ProcessInfo.processInfo.environment["VIVI_ENDPOINT"] {
            guard endpoint == url.absoluteString, let token = ProcessInfo.processInfo.environment["VIVI_SESSION"] else { return }
            cfg.brainURL = url
            cfg.ownerToken = token
        } else if let own = brain.ownerConnection(for: url) {''')
    # Model selection and signed updates belong to Vivi. Keep Freefall's consent and permission checks.
    start = main.read_text().index('        let u = UpdateController(state: state)')
    end = main.read_text().index('        let item = NSStatusBar', start)
    patch(main, main.read_text()[start:end], '        installMenu()\n')
    patch(main, 'appMenu.addItem(updateItem)', 'updateItem.isHidden = true')
    patch(main, '        if !state.onboarded {\n            state.pickFirstModel {}', '''        if ProcessInfo.processInfo.environment["VIVI_ENDPOINT"] != nil {
            state.connect()
            viviPanel = FreefallControl.panel(state: state) { [weak self] item in
                if item == "controls" { self?.openCommandBox() } else { self?.show(item) }
            }
        } else if !state.onboarded {
            state.pickFirstModel {}''')


def mac_app(repo, name, out, tmp):
    source = tmp / (name + "-swift")
    shutil.copytree(repo / "app", source, ignore=shutil.ignore_patterns(".build", "build"), dirs_exist_ok=True)
    (adapt_mini if name == "MiniSkydive" else adapt_freefall)(source / "Sources")
    frontend = source / "Sources" / (name + "App")
    shutil.copy2(Path(__file__).with_name("ViviControl.swift"), frontend)
    shutil.copy2(Path(__file__).with_name("SessionTools.swift"), frontend)
    if name == "Freefall":
        shutil.copy2(Path(__file__).with_name("FreefallControl.swift"), frontend)
    swift = ["swift", "build", "-c", "release"]
    subprocess.run([*swift, "--product", name + "App"], cwd=source, check=True)
    binary = Path(subprocess.check_output([*swift, "--show-bin-path"], cwd=source, text=True).strip()) / (name + "App")
    dest = out / (name + ".app") / "Contents"
    for directory in ("MacOS", "Resources"):
        (dest / directory).mkdir(parents=True, exist_ok=True)
    shutil.copy2(binary, dest / "MacOS" / name)
    resources = source / "Resources"
    info = plistlib.loads((resources / (name + "-Info.plist")).read_bytes())
    info["CFBundleIdentifier"] = "com.ictrek." + os.environ["GITHUB_REPOSITORY"].split("/")[-1].lower() + "." + name.lower()
    assert info["CFBundleExecutable"] == name
    (dest / "Info.plist").write_bytes(plistlib.dumps(info))
    for asset in ("AppIcon.icns", "BrandMark.png"):
        if (resources / asset).exists():
            shutil.copy2(resources / asset, dest / "Resources")
    if name == "Freefall":
        shutil.copy2(repo / "src/freefall/model_picks.json", dest / "Resources")

    subprocess.run(["codesign", "--force", "--sign", "-", str(dest.parent)], check=True)


def windows(mini, freefall, out, tmp):
    ui = tmp / "miniskydive_win.py"
    shutil.copy2(mini / "windows/miniskydive_win.py", ui)
    patch(ui, 'command=self._on_stop_clicked,', 'command=self._quit_app,')
    patch(ui, 'websockets.connect(self.ws_url,', 'websockets.connect(self.ws_url, additional_headers={"X-Vivi-Session": os.environ["VIVI_SESSION"]}, proxy=None,')
    patch(ui, '_NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))',
          '''_NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
_NO_PROXY_OPENER.addheaders = [("X-Vivi-Session", os.environ["VIVI_SESSION"])]''')
    patch(ui, 'await asyncio.to_thread(self._hydrate_saved_settings_to_backend)', 'pass  # Vivi supplied this session')
    patch(ui, 'def _load_saved_win_settings() -> dict[str, Any]:', 'def _load_saved_win_settings() -> dict[str, Any]:\n    return {}')
    patch(ui, '_save_win_settings(persist_rec)', 'pass  # Never persist plaintext API keys')
    patch(ui, 'if relaunch_windows_as_admin():', 'if False:  # Relaunch from the host to keep lifecycle ownership')
    clients = tmp / "clients"
    shutil.copytree(freefall / "clients", clients, ignore=shutil.ignore_patterns("target"), dirs_exist_ok=True)
    lib = clients / "windows/src/lib.rs"
    # Keep the upstream recipient gate. Deliver the question and task over
    # separate pipe records so neither appears in a process listing.
    patch(lib, 'let args: Vec<String> = std::env::args().skip(1).collect();', r"""
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    if std::env::var_os("VIVI_ENDPOINT").is_some() {
        let mut goal = String::new();
        if std::io::stdin().read_line(&mut goal).is_err() || goal.trim().is_empty() { return 2; }
        args.extend(["--text".to_string(), goal.trim().to_string()]);
    }""")
    patch(lib, 'Gate::terminal(a.yes)', r"""Gate::new(None, false, Box::new(|question| {
        eprintln!("VIVI_CONSENT {}", question.replace('\n', " "));
        let mut reply = String::new();
        match std::io::stdin().read_line(&mut reply) {
            Ok(_) if reply.trim() == "yes" => Some("yes".into()),
            _ => None,
        }
    }))""")
    patch(ui, '        self.live_on = True', '        self.live_on = False')
    patch(ui, '        self._layout_floating_bar()', '        self.root.withdraw()')
    patch(ui, '        self.status_label = lbl', """        self.status_label = lbl
        print("VIVI", json.dumps({"status": lbl}), flush=True)""")
    patch(ui, '        self.live_on = bool(on)', """        self.live_on = bool(on)
        print("VIVI", json.dumps({"listening": self.live_on}), flush=True)""")
    patch(ui, '        self.root.mainloop()', """        def read_commands():
            for line in sys.stdin.buffer:
                self.ui_queue.put(("vivi", json.loads(line)))
            os._exit(0)
        threading.Thread(target=read_commands, daemon=True).start()
        self.root.mainloop()""")
    patch(ui, '            if kind == "status":', """            if kind == "vivi":
                if payload.get("toggle"):
                    self._toggle_mic()
                elif payload.get("interrupt"):
                    self._on_stop_clicked()
                elif payload.get("goal"):
                    self.entry.delete(0, "end")
                    self.entry.insert(0, payload["goal"])
                    self._on_submit_text()
                elif payload.get("clear"):
                    self.clear_ink()
                elif payload.get("settings"):
                    self._open_settings_dialog()
                elif payload.get("preview"):
                    import base64
                    try:
                        frame = capture_windows_screen(max_edge=900, jpeg_quality=65, seq=0)
                        print("VIVI", json.dumps({"image": base64.b64encode(frame.jpeg_bytes).decode()}), flush=True)
                    except Exception:
                        print("VIVI", json.dumps({"error": "Screen capture failed"}), flush=True)
            elif kind == "status":""")
    patch(ui, '                self._show_caption(str(payload), 7000)', """                print("VIVI", json.dumps({"message": str(payload)}), flush=True)
                if os.environ.get("VIVI_CAPTIONS") != "0":
                    self._show_caption(str(payload), 7000)""")
    cargo = tmp / "ff-target"
    subprocess.run(["cargo", "build", "--locked", "--release", "--bin", "freefall-windows",
                    "--target-dir", str(cargo)], cwd=clients, check=True)
    shutil.copy2(cargo / "release/freefall-windows.exe", out)


def build_clients(mini, freefall, out, tmp):
    tmp.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    if sys.platform == "darwin":
        mac_app(mini, "MiniSkydive", out, tmp)
        mac_app(freefall, "Freefall", out, tmp)
    elif sys.platform == "win32":
        windows(mini, freefall, out, tmp)
