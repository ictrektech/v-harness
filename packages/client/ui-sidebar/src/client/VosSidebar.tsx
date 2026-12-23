import { useEffect, useRef, useState } from 'react';

type Host = { id: string; name: string; origin: string; conflict: boolean };
type Call = (input: Record<string, unknown>) => Promise<unknown>;
const copy = {
  en: ['VOS hosts', 'Manage hosts', 'Back to chat', 'Check certificate', 'Unable to open VOS'],
  zh: ['VOS 主机', '管理主机', '返回聊天', '请核对证书', '无法打开 VOS'],
  tw: ['VOS 主機', '管理主機', '返回對話', '請確認憑證', '無法開啟 VOS'],
  ja: ['VOS ホスト', 'ホストを管理', 'チャットに戻る', '証明書を確認', 'VOS を開けません'],
  ko: ['VOS 호스트', '호스트 관리', '채팅으로 돌아가기', '인증서 확인', 'VOS를 열 수 없습니다'],
  ru: ['Хосты VOS', 'Управление хостами', 'Вернуться в чат', 'Проверьте сертификат', 'Не удалось открыть VOS'],
  fr: ['Hôtes VOS', 'Gérer les hôtes', 'Retour au chat', 'Vérifier le certificat', 'Impossible d’ouvrir VOS'],
} as const;

export function VosSidebar({call, locale, compact = false}: {call: Call; locale: string; compact?: boolean}) {
  const lang = /^zh[-_](tw|hk|hant)/i.test(locale) ? 'tw' : locale.slice(0,2);
  const [title, manage, back, check, unavailable] = Object.hasOwn(copy, lang) ? copy[lang as keyof typeof copy] : copy.en;
  const bridge = useRef(call);
  const root = useRef<HTMLDivElement>(null);
  const [expanded, expand] = useState(false);
  const [hosts, setHosts] = useState<Host[]>([]);
  const [active, select] = useState<string | null>(null);

  const [error, fail] = useState(false);
  const caption = hosts.find(h => h.id === active)?.name || manage;
  useEffect(() => { bridge.current = call; }, [call]);
  useEffect(() => {
    let alive = true;
    async function refresh() {
      try {
        const rows = await bridge.current({op:'list'});
        if (alive && Array.isArray(rows)) {
          setHosts(rows);
          if (active && !rows.some(item => item.id === active)) select(null);
        }
      } catch { if (alive) fail(true); }
    }
    void refresh();
    const timer = expanded || active !== null ? setInterval(() => void refresh(), 3500) : undefined;
    return () => { alive = false; clearInterval(timer); };
  }, [expanded, active]);
  useEffect(() => {
    if (active === null) return;
    const side = root.current?.closest('[data-vivi-sidebar]') || root.current?.closest('aside');
    if (!side) return;
    window.dispatchEvent(new Event('vivi-mail-dismiss'));
    const key = crypto.randomUUID();
    let alive = true;
    function layout(op: string) {
      const edge = Math.max(0, Math.round(side?.getBoundingClientRect().right || 0));
      const x = edge < innerWidth - 300 ? edge : 0;
      header.style.left = x + 'px';
      header.style.paddingInlineStart = x ? '14px' : '82px';
      const bounds = {x, y:44, width:innerWidth-x, height:innerHeight-44};
      void bridge.current({op, key, id:active, bounds}).catch(() => {
        if (alive) { fail(true); select(null); }
      });
    }
    const resize = () => layout('resize');
    const leave = (e: Event) => {
      if (e.target instanceof Element && !e.target.closest('[data-vos-nav]') &&
          e.target.closest('button,a,[role="button"],[role="menuitem"],[data-session-id],[data-task-id]')) select(null);
    };
    const dismiss = () => select(null);
    const header = document.createElement('div');
    header.dataset.vosNav = '';
    header.style.cssText = 'position:fixed;inset:0 0 0 auto;z-index:1000;background:Canvas;color:CanvasText;font:13px system-ui';
    const button = document.createElement('button');
    button.type = 'button';
    button.style.cssText = 'cursor:pointer;height:44px;margin-inline-end:16px;app-region:no-drag';
    button.textContent = '‹ ' + back;
    button.onclick = dismiss;
    header.append(button,caption);
    document.body.append(header);
    layout('show');
    const observer = new ResizeObserver(resize);
    observer.observe(side);
    window.addEventListener('resize', resize);
    window.addEventListener('vivi-mail-dismiss', dismiss);
    document.addEventListener('click',leave,true);
    return () => {
      alive = false;
      header.remove();
      observer.disconnect();
      window.removeEventListener('resize',resize);
      window.removeEventListener('vivi-mail-dismiss', dismiss);
      document.removeEventListener('click',leave,true);
      void bridge.current({op:'close',key}).catch(() => {});
    };
  }, [active, back, caption]);
  const row = {display:'flex',alignItems:'center',gap:8,width:'100%',minWidth:0,
    padding:'7px 10px',borderRadius:7,cursor:'pointer',color:'inherit',fontSize:'inherit',border:0} as const;
  return <div data-vos-nav="" ref={root} style={{minWidth:0,flexShrink:0}}>
    <button type="button" title={title} aria-label={title} aria-expanded={expanded}
      style={{...row,background:expanded ? '#8882' : 'transparent'}}
      onClick={() => { fail(false); if (compact) select(''); else expand(!expanded); }}>
      <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" fill="none" aria-hidden="true">
        <rect x="2" y="3" width="20" height="7" rx="2"/><rect x="2" y="14" width="20" height="7" rx="2"/>
        <path d="M6 6h2M6 17h2"/>
      </svg>
      {!compact && <>{title}<span style={{marginInlineStart:'auto',opacity:0.65}}>{expanded ? '⌄' : '›'}</span></>}
    </button>
    {expanded && !compact && <div style={{paddingInlineStart:14,maxHeight:'32vh',overflowY:'auto'}}>
      {hosts.map(h => <button type="button" key={h.id} title={h.origin} aria-pressed={active === h.id}
        style={{...row,background:active === h.id ? '#8883' : 'transparent'}}
        onClick={() => { fail(false); select(h.id); }}>
        <span style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',textAlign:'start'}}>
          {h.name}<small style={{display:'block',opacity:0.7}}>{h.conflict ? check : h.origin.replace('https://','')}</small>
        </span>
      </button>)}
      <button type="button" style={{...row,background:active === '' ? '#8883' : 'transparent'}}
        onClick={() => { fail(false); select(''); }}>＋ {manage}</button>
      {error && <small role="alert">{unavailable}</small>}
    </div>}
  </div>;
}
