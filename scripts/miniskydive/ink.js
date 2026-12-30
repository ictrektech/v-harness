const localInk = document.querySelector('#local');
const remoteInk = document.querySelector('#remote');
const caption = document.querySelector('output');
let tool = 'off', current, origin;
window.viviBar.listen(({snapshot,tool:next,clear}) => {
  if (next) {
    tool = next;
    current = null;
    document.body.classList.toggle('active',tool !== 'off');
  }
  if (clear) {
    current = null;
    localInk.replaceChildren();
    remoteInk.replaceChildren();
    caption.textContent = '';
  }
  if (!snapshot) return;
  const {text, annotations} = JSON.parse(snapshot);
  caption.textContent = text;
  remoteInk.replaceChildren();
  for (const [tag,attrs,label] of annotations) {
    if (!['text','polyline','circle'].includes(tag)) continue;
    const el = document.createElementNS(remoteInk.namespaceURI,tag);
    for (const [key,value] of attrs) {
      if (/^(x|y|cx|cy|r|points|font-size|font-weight|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-opacity|fill)$/.test(key) &&
          /^[#a-zA-Z0-9., +%-]+$/.test(value)) el.setAttribute(key,value);
    }
    el.textContent = label;
    remoteInk.append(el);
  }
});
document.onpointerdown = e => {
  if (tool === 'off' || e.button !== 0) return;
  document.body.setPointerCapture(e.pointerId);
  current = document.createElementNS(localInk.namespaceURI,'path');
  origin = [e.clientX,e.clientY];
  current.setAttribute('d','M'+origin);
  current.setAttribute('stroke','#ff544a');
  current.setAttribute('stroke-width','4');
  current.setAttribute('stroke-linecap','round');
  current.setAttribute('fill','none');
  localInk.append(current);
};
document.onpointermove = e => {
  if (!current) return;
  const [x,y] = origin, a = e.clientX, b = e.clientY;
  let d = current.getAttribute('d')+' L'+a+','+b;
  if (tool === 'circle') {
    const r = Math.hypot(a-x,b-y);
    d = 'M'+(x-r)+','+y+'a'+r+','+r+' 0 1 0 '+2*r+',0a'+r+','+r+' 0 1 0 '+(-2*r)+',0';
  }
  if (tool === 'arrow') {
    const theta = Math.atan2(b-y,a-x);
    const head = t => 'M'+a+','+b+'l'+(-16*Math.cos(t))+','+(-16*Math.sin(t));
    d = 'M'+origin+'L'+a+','+b+head(theta-.5)+head(theta+.5);
  }
  current.setAttribute('d',d);
};
document.onpointerup = document.onpointercancel = () => { current = null; };
