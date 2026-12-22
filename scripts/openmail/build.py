"""Build the pinned CitrusMail source for the host. No upstream binaries."""
import os, shutil, subprocess, sys
from pathlib import Path

here = Path(__file__).resolve().parent
root = Path(sys.argv[1]).resolve()
stage = here / 'runtime'

def patch(file, old, new):
    p = root / file
    s = p.read_text(encoding='utf8')
    if old not in s:
        raise RuntimeError(f'CitrusMail contract changed: {file}')
    p.write_text(s.replace(old,new,1),encoding='utf8')

patch('nuxt.config.ts','    enabled: true','    enabled: false')
patch('nuxt.config.ts','  nitro: {',"""  nitro: {
    preset: 'node-listener',
    serveStatic: true,""")
patch('nuxt.config.ts','  ui: {','  ui: {\n    fonts: false,')
patch('server/utils/account.ts','async function discoverAccount(email: string): Promise<DiscoveryResult> {', """async function discoverAccount(email: string): Promise<DiscoveryResult> {
  if (email.toLowerCase().endsWith('@ictrek.com')) return {
    source: 'preset', provider: 'Alibaba Mail',
    incoming: { protocol: 'imap', host: 'imap.qiye.aliyun.com', port: 993, security: 'tls' },
    outgoing: { host: 'smtp.qiye.aliyun.com', port: 465, security: 'tls' },
    caldav: 'https://caldav.mxhichina.com/principals/users/', username: email
  }""")
patch('server/middleware/01.request-guard.ts',r"frame-ancestors \'none\'",r"frame-ancestors \'self\'")
patch('server/middleware/01.request-guard.ts',r"frame-src \'self\'",r"frame-src \'self\' blob:")
patch('server/middleware/01.request-guard.ts',"'DENY'","'SAMEORIGIN'")
patch('app/pages/login.vue','Your password goes only to your mail server. {{ brand.name }} keeps it in an encrypted cookie in this browser and stores nothing else.','Use your email password or app password. Your session is encrypted.')
patch('app/app.config.ts',"name: 'CitrusMail',","name: 'Vivi Mail',")
patch('app/app.config.ts',"byline: 'by Faivelo',","byline: '',")
patch('app/app.config.ts',"credit: 'Faivelo',","credit: 'CitrusMail · MIT',")
patch('app/app.config.ts',"creditUrl: 'https://faivelo.com',","creditUrl: 'https://github.com/citrusmail/citrusmail',")
patch('app/app.config.ts',"loginImage: '',","loginImage: 'none',")
patch('app/pages/login.vue','class="flex flex-col px-6 sm:px-12 py-8 in-[.desktop]:pt-14"','class="flex flex-col px-6 sm:px-12 py-8 max-w-lg mx-auto w-full"')
patch('app/app.config.ts',"logo: '',","logo: '/vivi-mail.svg',")
patch('app/app.config.ts',"favicon: '',","favicon: '/vivi-mail.svg',")
(root/'public/vivi-mail.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#7762d9"/><path d="M5 9h22v15H5zM5 9l11 9L27 9" fill="none" stroke="white" stroke-width="2" stroke-linejoin="round"/></svg>')
patch('server/utils/account.ts','import { createError, isNuxtError','import { getRequestHeader, createError, isNuxtError')
patch('server/utils/account.ts','  const account = session.secure?.account', '''  const selected = getRequestHeader(event,'x-vivi-sender')
  const account = selected
    ? [session.secure?.account, ...(session.secure?.others ?? [])].find(a => a?.email === decodeURIComponent(selected))
    : session.secure?.account''')
patch('server/middleware/01.request-guard.ts','  const url = getRequestURL(event)', '''  const url = new URL(getRequestURL(event))
  const prefix = process.env.NUXT_APP_BASE_URL || '/'
  if (url.pathname.startsWith(prefix)) url.pathname = '/' + url.pathname.slice(prefix.length)''')
patch('app/components/auth/provider-hint/index.vue','{{ discovery.provider ?','{{ viviLanguage === "zh-CN" ? "已识别 " + (discovery.provider || discovery.incoming.host) : discovery.provider ?')
(root/'app/plugins/vivi.client.js').write_text('export default defineNuxtPlugin(() => {\n'+(here/'preview.js').read_text(encoding='utf8')+(here/'calendar.js').read_text(encoding='utf8')+'\n})',encoding='utf8')
patch('app/components/open-source-note/index.vue','  if (props.short)', '''  if (viviLanguage.value==='zh-CN') return props.short?'开源软件':'开源邮箱，基于'
  if (props.short)''')
patch('app/components/open-source-note/index.vue',"{{ ' by ' }}",'''{{ viviLanguage === "zh-CN" ? " " : " by " }}''')
from localize import install
# Aliyun can take several seconds to fetch every Date header before first paint.
# Page by immutable UID on these servers. Other providers keep date ordering.
patch('server/utils/mail-imap.ts','  const times = await folderTimes(client, accountKey(account))', """  const byUid = /^(imap\\.qiye\\.aliyun\\.com|imap\\.mxhichina\\.com)$/i.test(account.incoming.host)
  const times = byUid ? new Map<number, number>() : await folderTimes(client, accountKey(account))""")
patch('server/utils/mail-imap.ts','  if (!filtered) return', """  if (byUid && !filtered) {
    const ids = await client.search({ all: true }, { uid: true })
    if (ids !== false) return { ...orderPage(ids, times, cursor, 16), total: ids.length }
    return { ...orderPage([...(await folderTimes(client, accountKey(account))).keys()], times, cursor, 16), total: exists }
  }
  if (!filtered) return""")
install(root)
env = dict(os.environ,ELECTRON_SKIP_BINARY_DOWNLOAD='1',NUXT_TELEMETRY_DISABLED='1',NODE_OPTIONS='--max-old-space-size=8192')
def run(*args):
    subprocess.run(['npx.cmd' if os.name=='nt' else 'npx','-y','pnpm@12.16.1',*args],cwd=root,env=env,check=True)
run('install','--frozen-lockfile','--ignore-scripts')
run('build')
if stage.exists(): shutil.rmtree(stage)
shutil.copytree(root/'.output',stage)
shutil.copy(root/'LICENSE',stage/'LICENSE')
for name in ['service.mjs','agent.mjs','archive.mjs']:
    shutil.copy(here/name,stage/name)
subprocess.run(['npm.cmd' if os.name=='nt' else 'npm','install','--prefix',str(stage),'--no-audit','--no-fund','--ignore-scripts','--no-save','yauzl@3.4.0'],check=True,env=env)
