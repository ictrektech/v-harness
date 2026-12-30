(() => {
  const button = document.createElement('button');
  button.id = 'mini-draw';
  button.textContent = 'Draw';
  document.querySelector('.controls').prepend(button);
  const svg = document.getElementById('inkSvg');
  let active = false, path;
  button.onclick = () => {
    active = !active;
    button.textContent = active ? 'Done' : 'Draw';
    svg.style.pointerEvents = active ? 'auto' : 'none';
    svg.style.cursor = active ? 'crosshair' : '';
  };
  function point(event) {
    const rect = svg.getBoundingClientRect();
    return [(event.clientX - rect.left) * 1000 / rect.width, (event.clientY - rect.top) * 1000 / rect.height].join(',');
  }
  svg.onpointerdown = event => {
    if (!active) return;
    svg.setPointerCapture(event.pointerId);
    path = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    path.setAttribute('stroke', '#ff685c');
    path.setAttribute('stroke-width', '4');
    path.setAttribute('fill', 'none');
    path.setAttribute('points', point(event));
    svg.append(path);
  };
  svg.onpointermove = event => {
    if (path && svg.hasPointerCapture(event.pointerId)) path.setAttribute('points', path.getAttribute('points') + ' ' + point(event));
  };
  svg.onlostpointercapture = () => { path = undefined; };
})();

// Keep the console controls localized without translating model or user text.
(() => {
  const translations = {
    '🪂 MiniSkydive Console':'🪂 MiniSkydive 控制台', 'Target:':'目标设备', 'Auto (Host Desktop)':'自动（本机桌面）',
    '📱 Android Phone (ADB)':'📱 安卓手机（ADB）', '🪟 Windows Desktop':'🪟 Windows 桌面', '🍎 macOS Desktop':'🍎 macOS 桌面',
    'Auto ADB Device':'自动选择 ADB 设备', 'ADB Device Serial':'ADB 设备序列号', 'Refresh ADB devices':'刷新 ADB 设备',
    '🎙 Start Voice':'🎙 开始语音', '🎙 Listening (Click to Mute)':'🎙 正在收听（点击静音）', '■ Stop (Esc)':'■ 停止（Esc）',
    Send:'发送', Draw:'画笔', Done:'完成', 'Speak or type command (Esc to interrupt)...':'说出或输入指令（按 Esc 中断）',
    CONNECTING:'正在连接', RECONNECTING:'正在重连', LISTENING:'正在收听', PAUSED:'已暂停', WORKING:'正在执行',
    THINKING:'正在思考', ACTION:'正在操作', IDLE:'空闲', READY:'就绪', SPEAKING:'正在说话', STOPPED:'已停止',
  };
  const originals = new WeakMap();
  const update = () => {
    const locale = document.documentElement.lang;
    document.documentElement.dir = /^(ar|he)/.test(locale) ? 'rtl' : 'ltr';
    const localize = (el, attr) => {
      const value = el[attr];
      const prev = originals.get(el);
      const raw = prev?.text === value ? prev.key : value;
      const key = raw === 'LISTENING' && !document.getElementById('micBtn').classList.contains('mic-on') ? 'READY' : raw;
      if (!Object.hasOwn(translations, key)) return;
      const clean = key.replace(/^🎙 |^■ | \(Esc\)$/g, '');
      const fallback = locale.startsWith('zh') ? translations[key] : key;
      const text = window.controlText(locale, clean, fallback);
      originals.set(el, {key:raw, text});
      if (text !== value) el[attr] = text;
    };
    for (const el of document.querySelectorAll('.brand>span:first-child,.controls label,.controls button,.controls option[value=""],#targetSelect option,#sendBtn,#statusText')) {
      localize(el, 'textContent');
    }
    localize(document.getElementById('promptInput'), 'placeholder');
    for (const el of document.querySelectorAll('#serialSelect,#refreshDevBtn')) localize(el, 'title');
  };
  const observer = new MutationObserver(update);
  observer.observe(document.querySelector('header'),{childList:true,subtree:true,characterData:true});
  observer.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  update();
})();
