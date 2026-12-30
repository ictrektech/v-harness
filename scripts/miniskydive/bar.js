(() => {
  const {send,listen} = window.viviBar;
  const get = id => document.getElementById(id);
  const controls = document.querySelector('.controls');
  const title = document.querySelector('.brand span');
  title.textContent = window.barInfo.name;
  title.className = 'engine';
  document.body.dataset.engine = window.barInfo.name;
  const composer = document.querySelector('footer');
  const mic = get('micBtn'), stop = get('stopBtn');
  const head = document.querySelector('header');
  const center = document.createElement('div');
  center.className = 'center';
  head.prepend(mic,center);
  center.append(document.querySelector('.brand'),composer);
  const mark = document.createElement('i');
  mark.className = 'grip';
  title.before(mark);
  const mode = document.createElement('span');
  mode.id = 'mode';
  mode.className = 'live';
  title.after(mode);
  const labels = [];
  const control = (id, icon, cn, en, click) => {
    const button = document.createElement('button');
    button.id = id;
    button.textContent = icon;
    button.onclick = click;
    labels.push([button,cn,en]);
    controls.append(button);
    return button;
  };
  const tools = new Map();
  const palette = control('palette','','标注工具','Annotations',()=>{
    const active = head.classList.toggle('drawing');
    palette.setAttribute('aria-expanded',String(active));
    if (!active) choose('off');
  });
  palette.setAttribute('aria-expanded','false');
  function choose(tool) {
    for (const [id,button] of tools) button.setAttribute('aria-pressed',String(id === tool));
    if (tool === 'off') {
      head.classList.remove('drawing');
      palette.setAttribute('aria-expanded','false');
    }
    send('tool',tool);
  }
  for (const [id,icon,cn,en] of [['pen','✎','画笔','Draw'],['arrow','↗','箭头','Arrow'],['circle','◯','圈选','Circle']]) {
    const button = control(id,icon,cn,en,()=>choose(button.getAttribute('aria-pressed') === 'true' ? 'off' : id));
    tools.set(id,button);
  }
  control('erase','⌫','清除标注','Clear',()=>{ choose('off'); get('inkSvg').replaceChildren(); send('clear'); });
  const preview = control('preview','▣','切换调试预览','Toggle preview',()=>{
    choose('off');
    const active = document.body.classList.toggle('preview');
    preview.setAttribute('aria-pressed',String(active));
    send('preview',active);
    if (!active) get('screenImg').removeAttribute('src');
  });
  if (window.barInfo.peer) control('deviceSettings','','设备设置','Device settings',()=>send('settings'));
  controls.append(stop);
  control('quit','×','结束会话','End session',()=>send('quit'));
  labels.push([get("micBtn"),"切换语音","Start Voice"],[get("stopBtn"),"停止控制","Stop control"]);
  const paths = {
    deviceSettings:'M4 7h5m4 0h7M4 17h9m4 0h3M13 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    palette:'M4 16 16 4a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1ZM14 6l4 4M13 20h8',
    micBtn:'M9 5a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1m-7 8v4',
    stopBtn:'M6 6h12v12H6Z', pen:'m4 16 13-13 4 4-13 13-5 1ZM14 6l4 4',
    arrow:'M4 20 20 4M7 4h13v13', circle:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
    erase:'M8 20 2 14 14 2l8 8-10 10ZM7 9l8 8m-4 3h10',
    preview:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM15 4v16', quit:'M5 5l14 14M5 19 19 5',
  };
  for (const [button] of labels) {
    const ns = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(ns,'svg');
    icon.setAttribute('viewBox','0 0 24 24');
    icon.setAttribute('aria-hidden','true');
    const path = document.createElementNS(ns,'path');
    path.setAttribute('d',paths[button.id]);
    icon.append(path);
    button.replaceChildren(icon);
    if (button.id === 'stopBtn') button.append(document.createElement('span'));
    if (button.id === 'micBtn') {
      const wave = document.createElement('span');
      wave.className = 'wave';
      for (let i=0;i<5;i++) wave.append(document.createElement('i'));
      button.append(wave);
      // The runtime replaces the microphone label when listening changes.
      new MutationObserver(() => {
        if (!button.contains(icon)) button.replaceChildren(icon,wave);
        button.setAttribute('aria-pressed',String(button.classList.contains('mic-on')));
      }).observe(button,{childList:true,attributes:true,attributeFilter:['class']});
    }
  }
  const translate = () => {
    const lang = document.documentElement.lang;
    const zh = lang.startsWith('zh');
    const modes = {drive:['实控','Live'],guide:['引导','Guide'],background:['后台','Background'],'dry-run':['演练','Dry run']};
    mode.textContent = (modes[window.barInfo.mode] || modes.drive)[zh ? 0 : 1];
    const prompt = get('promptInput');
    prompt.placeholder = zh ? '说出或输入指令…' : 'Speak or type a command…';
    prompt.setAttribute('aria-label',prompt.placeholder);
    stop.querySelector('span').textContent = zh ? '停止' : 'Stop';
    get('sendBtn').title = zh ? '发送指令' : 'Send command';
    get('sendBtn').setAttribute('aria-label',get('sendBtn').title);
    for (const [button,cn,en] of labels) {
      button.title = window.controlText(lang,en,zh ? cn : en);
      button.setAttribute('aria-label',button.title);
    }
  };
  translate();
  new MutationObserver(translate).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  const reflectMic = () => {
    const active = mic.classList.contains('mic-on');
    const zh = document.documentElement.lang.startsWith('zh');
    mic.title = active ? (zh?'正在收听，点击静音':'Listening, click to mute') : (zh?'开始语音输入':'Start voice input');
    mic.setAttribute('aria-label',mic.title);
    mic.setAttribute('aria-pressed', String(active));
  };
  reflectMic();
  new MutationObserver(reflectMic).observe(mic,{attributes:true,attributeFilter:['class']});
  new MutationObserver(reflectMic).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  if (window.barInfo.peer) {
    const prompt = get('promptInput');
    const submit = () => {
      if (!prompt.value.trim()) return;
      send('goal',prompt.value); prompt.value = '';
    };
    get('sendBtn').addEventListener('click',submit);
    prompt.addEventListener('keydown',e=>{if(e.key === 'Enter' && !e.isComposing) submit();});
    mic.addEventListener('click',()=>send('toggle'));
    window.addEventListener('keydown',e=>{if(e.key === 'Escape') send('interrupt');});
    setInterval(()=>{if(document.body.classList.contains('preview')) send('frame');},850);
  }
  listen(data => {
    if (data.reset) choose('off');
    const update = data.native;
    if (!update) return;
    if (update.status) get('statusText').textContent = update.status.toUpperCase();
    if (typeof update.listening === 'boolean') mic.classList.toggle('mic-on',update.listening);
    if (update.image && document.body.classList.contains('preview')) get('screenImg').src='data:image/jpeg;base64,'+update.image;
    if (update.message || update.error) {
      const row = document.createElement('p');
      row.textContent = update.message || update.error;
      get('logBox').append(row);
    }
  });
  const resume = () => { choose('off'); send('blur'); };
  get('sendBtn').addEventListener('click',resume,true);
  get('promptInput').addEventListener('keydown',e=>{if(e.key==='Enter' && !e.isComposing) resume();},true);
  get('micBtn').addEventListener('click',resume,true);
  get('stopBtn').addEventListener('click',()=>{choose('off');send('clear');send('quit');});
  window.addEventListener('keydown',e=>{if(e.key==='Escape') {choose('off');send('clear');}});
  const ink = get('inkSvg'), caption = get('captionBox');
  function sync() {
    const annotations = Array.from(ink.children).slice(-100).filter(el=>el.style.opacity !== '0')
      .map(el=>[el.localName,Array.from(el.attributes,a=>[a.name,a.value]),el.textContent]);
    send('paint',JSON.stringify({annotations,text:caption.style.display === 'block' ? caption.textContent : ''}));
  }
  for (const el of [ink,caption]) new MutationObserver(sync).observe(el,{attributes:true,childList:true,subtree:true});
  const log = get('logBox');
  new MutationObserver(()=>{
    const item = log.lastElementChild;
    if (item?.classList.contains('error')) showCaption(item.lastChild.textContent,10000);
  }).observe(log,{childList:true});
})();
