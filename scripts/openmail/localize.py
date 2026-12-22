"""Translate CitrusMail UI literals during staging, without observing user text."""
import json, re
from pathlib import Path

def install(root):
    vocab = dict(row.split('|',1) for row in Path(__file__).with_name('labels.txt').read_text(encoding='utf8').splitlines())
    app = root/'app'
    for file in app.rglob('*'):
        if file.suffix not in ('.ts','.vue'): continue
        s = file.read_text(encoding='utf8')
        if file.parent.name in ('sender-avatar','attachments','app-background') or file.name=='useSignIn.ts':
            s=s.replace('`/api/', '`${viviBase}api/')
        if file.name=='useAi.ts':
            s=s.replace('await fetch(path,', 'await fetch(viviBase + path.slice(1),')
        s = s.replace("window.location.assign(", "window.location.assign(viviBase.slice(0,-1) + (")
        if 'window.location.assign(' in s:
            s = re.sub(r'window.location.assign\(.*',lambda m:m[0]+')',s)
        def literal(m):
            return "viviLabel("+m[0]+")" if m[1] in vocab else m[0]
        def attribute(m):
            if m[2] not in vocab: return m[0]
            return ':'+m[1]+'="viviLabel(\''+m[2]+'\')"'
        def prop(m):
            return 'get '+m[1]+'() { return viviLabel(\''+m[2]+'\') }' if m[2] in vocab else m[0]
        s=re.sub(r"\b(label|title|description|placeholder): '([^'\n]+)'(?!\s*(?:as\b|\+))",prop,s)
        if file.suffix=='.vue':
            head,sep,t=s.partition('<template>')
            t=re.sub(r"""'([A-Z][^'\n<>"]{0,150})'""",literal,t)
            t=re.sub(r'(?<![:\w-])(aria-label|label|description|placeholder|title|text)="([^"\n]+)"',attribute,t)
            t=re.sub(r'>(\s*)([A-Z][^<>\n{}]*?)(\s*)<',lambda m:'>'+m[1]+"{{ viviLabel('"+m[2]+"') }}"+m[3]+'<' if m[2] in vocab else m[0],t)
            s=head+sep+t
        if file.name=='index.vue' and file.parent.parent.name=='mail':
            section=file.parent.name
            if section=='sidebar':
                s=s.replace("label: folder.name,", "label: viviFolder(folder),")
            elif section=='list-panel':
                s=s.replace("folder?.name ?? viviLabel('Inbox')", "viviFolder(folder, 'Inbox')")
            elif section=='search-bar':
                s=s.replace("`Search ${folder?.name ?? 'mail'}`", "(viviLanguage === 'zh-CN' ? '搜索' + (folder ? viviFolder(folder) : '邮件') : `Search ${folder?.name ?? 'mail'}`)")
            elif section=='list':
                s=s.replace("`${folder.value?.name ?? 'This folder'} is empty`", "(viviLanguage.value === 'zh-CN' ? viviFolder(folder.value) + '暂无邮件' : `${folder.value?.name ?? 'This folder'} is empty`)")
                s=s.replace("'New mail shows up here on its own.'", "viviLabel('New mail shows up here on its own.')")
                s=s.replace("description: `Nothing in ", "description: viviLanguage.value === 'zh-CN' ? viviFolder(folder.value) + '中没有符合条件的邮件' : `Nothing in ")
            elif section=='remote-images':
                s=s.replace("`Always show from ${personName(message.from)}`", "viviLanguage === 'zh-CN' ? `始终显示来自 ${personName(message.from)} 的图片` : `Always show from ${personName(message.from)}`")
        if file==app/'utils/mail.ts':
            s=s.replace("if (isYesterday(date))", "if (viviLanguage.value === 'zh-CN') return isYesterday(date) ? '昨天' : format(date, isThisYear(date) ? 'M月d日' : 'yyyy年M月d日')\n  if (isYesterday(date))")
            s=s.replace("'EEE d MMM yyyy, HH:mm'", "viviLanguage.value === 'zh-CN' ? 'yyyy年M月d日 HH:mm' : 'EEE d MMM yyyy, HH:mm'")
        if file.name=='useBrand.ts':
            s=s.replace('loginTitle: pick(\'loginTitle\') || (locked ?', "loginTitle: pick('loginTitle') || viviLabel(locked ?").replace("loginSubtitle: pick('loginSubtitle') || (locked","loginSubtitle: pick('loginSubtitle') || viviLabel(locked")
        if file.name=='app.vue':
            s=s.replace("lang: 'en'", "lang: () => viviLanguage.value").replace('<UApp ','''<UApp :locale="viviLanguage === 'zh-CN' ? zh_cn : en" ''').replace('<script setup lang="ts">','<script setup lang="ts">\nimport { zh_cn, en } from "@nuxt/ui/locale"')
        if file.name=='index.vue' and file.parent.name=='server-settings':
            s=s.replace(':description="`$'+'{brand.name} fills these in from your address. Change them only if your provider gave you different ones.`"', ''' :description="viviLabel('Vivi Mail fills these in from your address. Change them only if your provider gave you different ones.')"''')
            s=s.replace("jmap.value ? 'Outgoing (optional)' : 'Outgoing'", "viviLabel(jmap.value ? 'Outgoing (optional)' : 'Outgoing')")
        file.write_text(s,encoding='utf8')
    (app/'utils/vivi.ts').write_text("""import { ref } from 'vue'
const labels: Record<string,string> = """+json.dumps(vocab,ensure_ascii=False)+"""
export const viviBase = new URL(document.baseURI).pathname.match(/^\/app\/[^/]+\/_vos\/mail\//)?.[0] ?? '/'
export const viviLanguage = ref('en')
export function viviLabel(key:string) {
  return viviLanguage.value === 'zh-CN' ? labels[key] ?? key : key
}
// Never localize user-created folders, even when their names match UI text.
export function viviFolder(folder?: {name:string, role?:string|null}|null, fallback='This folder') {
  if (!folder) return viviLabel(fallback)
  return folder.role ? viviLabel(folder.name === 'INBOX' && viviLanguage.value === 'zh-CN' ? 'Inbox' : folder.name) : folder.name
}
if (import.meta.client) {
  const update = (locale:string) => {
    viviLanguage.value = locale?.startsWith('zh') ? 'zh-CN' : 'en'
    sessionStorage.setItem('vivi-lang',viviLanguage.value)
    document.documentElement.lang = viviLanguage.value
    window.dispatchEvent(new CustomEvent('vivi-language',{detail:viviLanguage.value}))
  }
  update(new URLSearchParams(location.search).get('lang') || sessionStorage.getItem('vivi-lang') || navigator.language)
  window.addEventListener('message', e => {
    if(e.source===window.parent && e.origin===location.origin && e.data?.type==='vivi-mail-locale')
      update(e.data.locale)
  })
}
""",encoding='utf8')
