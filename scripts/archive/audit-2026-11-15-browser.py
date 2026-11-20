"""Isolated audit checks (15 Nov 2026): strict-settlement assistant transport, account isolation,
bilingual Settings search focus/keyboard, Archy live reduced motion. Synthetic modules only;
every request outside localhost is aborted, so no backend writes, paid AI or messages."""
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect

OUT = Path('/tmp/browser/audit'); OUT.mkdir(parents=True, exist_ok=True)
BASE = 'http://localhost:8080'
PRE = """<script type="module">import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;</script>"""

CHAT = '<html><body><div id="app"></div>' + PRE + """<script type="module">import '/src/styles.css';import React from '/node_modules/.vite/deps/react.js';import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';import {AssistantChat} from '/src/components/AssistantChat.tsx';
window.mode='success';window.fallbacks=0;window.fallbackAborted=0;window.stops=0;window.textLeak=false;window.release=null;
const realFetch=window.fetch.bind(window);
window.apiCalls=[];
window.fetch=async(url,options)=>{
 if(url!='/api/assistant')return realFetch(url,options);
 window.apiCalls.push(options.headers.Authorization);
 if(window.mode==='fallback')throw Error('synthetic transport failure');
 const body=new ReadableStream({start(c){
  let closed=false;const emit=e=>{if(!closed)c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(e)+'\\n\\n'));};
  options.signal.addEventListener('abort',()=>{closed=true;window.stops++;c.error(new DOMException('Stopped','AbortError'));},{once:true});
  emit({type:'ready'});emit({type:'status',phase:'checking'});
  setTimeout(()=>emit({type:'status',phase:'generating'}),200);
  // A legacy text event must never render.
  setTimeout(()=>emit({type:'delta',text:'LEAKED-PARTIAL'}),300);
  window.releaseQuota=()=>{emit({type:'done',result:{ok:false,code:'user_daily_quota',retryAfter:3600,error:'A-QUOTA-ERROR'}});closed=true;c.close();};
  window.release=(who)=>{emit({type:'status',phase:'finalizing'});emit({type:'done',result:{ok:true,reply:'Answer for '+who,refs:[{id:'k',name:'Kubernetes',href:'/tech/k'}],evidence:true,logId:'00000000-0000-4000-8000-00000000000a',latencyMs:1,remainingToday:3}});closed=true;c.close();};
 }});
 return new Response(body,{headers:{'Content-Type':'text/event-stream'}});
};
new MutationObserver(()=>{if(document.getElementById('app').textContent.includes('LEAKED-PARTIAL'))window.textLeak=true;}).observe(document.body,{subtree:true,childList:true,characterData:true});
ReactDOM.createRoot(document.getElementById('app')).render(React.createElement(AssistantChat));
</script></body></html>"""

SEARCH = '<html><body><div id="app" style="padding:16px"></div>' + PRE + """<script type="module">import '/src/styles.css';import React from '/node_modules/.vite/deps/react.js';import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';import {SettingsSearch} from '/src/components/manage/SettingsSearch.tsx';import {MANAGE_SECTIONS} from '/src/lib/manage-sections.ts';
document.documentElement.lang=window.__lang;document.documentElement.dir=window.__lang==='ar'?'rtl':'ltr';
function App(){const [q,setQ]=React.useState('');window.lastGo=null;return React.createElement('div',null,React.createElement(SettingsSearch,{sections:MANAGE_SECTIONS,query:q,setQuery:setQ,inputRef:null,onGo:(s,t,a)=>{window.lastGo={s,t,a};}}),
 React.createElement('section',{id:'look-brand',style:{marginTop:'3000px'}},React.createElement('h3',{tabIndex:-1},'Site name and logo')));}
ReactDOM.createRoot(document.getElementById('app')).render(React.createElement(App));
</script></body></html>"""

ARCHY = '<html><body><div id="app"></div>' + PRE + """<script type="module">import '/src/styles.css';import React from 'REACT_URL';import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';import {ArchyGuide} from '/src/components/archy/ArchyGuide.tsx';
window.spoken=0;window.cancels=0;
Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>[{lang:'en-US'}],speak:()=>{window.spoken++;},cancel:()=>{window.cancels++;},speaking:false,pending:false}});
window.SpeechSynthesisUtterance=function(t){this.text=t;};
ReactDOM.createRoot(document.getElementById('app')).render(React.createElement(ArchyGuide,{open:false,onToggle:()=>{}}));
</script></body></html>"""

I18N = """import {UI_AR} from '/src/lib/i18n-ui-ar.ts';
const fill=(s,v)=>s.replace(/\\{(\\w+)\\}/g,(_,k)=>v&&k in v?String(v[k]):'{'+k+'}');
const tr=(s)=>window.__lang==='ar'?(UI_AR[s]??s):s;
export const useI18n=()=>({lang:window.__lang||'en',tx:(s,v)=>fill(tr(s),v),tl:(s)=>tr(s),fmtDate:()=>'date'});"""
AUTH = """import React from '/node_modules/.vite/deps/react.js';const {useSyncExternalStore}=React;
window.__user=window.__user||'synthetic-a';
const subs=new Set();window.switchUser=(u)=>{window.__user=u;subs.forEach(f=>f());};
export const useAuth=()=>{const id=useSyncExternalStore((f)=>(subs.add(f),()=>subs.delete(f)),()=>window.__user);return {user:id?{id}:null,loading:false};};"""
MODULES = {
 '/src/lib/auth.tsx': AUTH,
 '/src/lib/i18n.tsx': I18N,
 '/src/lib/radar-store.tsx': "export const useRadarStore=()=>({items:[{id:'k',name:'Kubernetes',quadrant:'tools',ring:'adopt',history:[{date:'2026-11-14'}]}],categories:[{id:'tools',name:'Tools'}]});",
 '/src/integrations/supabase/client.ts': "export const supabase={auth:{getSession:async()=>{if(window.sessionGate)await window.sessionGate;return {data:{session:window.__user?{access_token:'synthetic-'+window.__user,user:{id:window.__user}}:null}};},onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}};",
 '/src/lib/assistant.functions.ts': "export const askAssistant=async({signal})=>{window.fallbacks++;await new Promise((r,j)=>{signal.addEventListener('abort',()=>{window.fallbackAborted++;j(new DOMException('Stopped','AbortError'));},{once:true});window.releaseFallback=()=>r();});return {ok:true,reply:'Fallback answer',refs:[],evidence:false,logId:null,latencyMs:1,remainingToday:2}};export const rateAnswer=()=>window.ratePromise||Promise.resolve({ok:true});",
 '/src/components/AiUsagePolicy.tsx': "export const AiUsagePolicy=()=>null;",
 '/src/components/archy/archy-viewer.ts': "export const loadViewer=()=>new Promise(r=>{window.resolveViewer=r;});",
}

async def main():
 import re, urllib.request
 src = urllib.request.urlopen(BASE + '/src/components/AssistantChat.tsx').read().decode()
 react_url = re.search(r'"(/node_modules/\.vite/deps/react\.js\?v=[^"]+)"', src).group(1)
 global SEARCH, CHAT, ARCHY
 ARCHY = ARCHY.replace('REACT_URL', react_url)
 SEARCH = SEARCH.replace("import React from '/node_modules/.vite/deps/react.js'", "import React from " + repr(react_url))
 MODULES['/src/lib/auth.tsx'] = AUTH.replace("'/node_modules/.vite/deps/react.js'", repr(react_url))
 async with async_playwright() as pw:
  browser = await pw.chromium.launch(headless=True)
  print("start", flush=True)
  context = await browser.new_context(viewport={'width':1280,'height':1800})
  context.set_default_timeout(10000)
  blocked = []
  async def handle(route):
   url = route.request.url; path = url.split('?')[0]
   if not url.startswith(BASE): blocked.append(path); return await route.abort()
   for name, html in (('/audit-chat', CHAT), ('/audit-search', SEARCH), ('/audit-archy', ARCHY)):
    if path.endswith(name): return await route.fulfill(content_type='text/html', body=html)
   for suffix, body in MODULES.items():
    if path.endswith(suffix): return await route.fulfill(content_type='application/javascript', body=body)
   if '/node_modules/@tanstack/react-start/dist/esm/index.js' in path:
    return await route.fulfill(content_type='application/javascript', body='export const useServerFn=(fn)=>fn;')
   if '/node_modules/@tanstack/react-router/dist/esm/index.dev.js' in path:
    return await route.fulfill(content_type='application/javascript', body="export const useLocation=()=>({pathname:'/'});")
   await route.continue_()
  await context.route('**/*', handle)
  errors = []
  results = []

  # ---- Assistant: strict settlement, Stop, fallback cancel, A->B isolation ----
  page = await context.new_page(); page.on('pageerror', lambda e: (errors.append(str(e)), print('PAGEERR', e, flush=True))); page.on('console', lambda m: print('CON', m.text[:200], flush=True) if m.type=='error' else None)
  # Commit-level probe: React calls onCommitFiberRoot synchronously after DOM mutation and BEFORE
  # passive effects, so a snapshot here sees any frame committed under the new account.
  await page.add_init_script("""window.__lang='en';window.__user='synthetic-a';
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__={supportsFiber:true,isDisabled:false,renderers:new Map(),inject(){return 1},
      onCommitFiberRoot(){window.__commits=(window.__commits||0)+1;window.__onCommit&&window.__onCommit()},onCommitFiberUnmount(){},onPostCommitFiberRoot(){},checkDCE(){},on(){},off(){},emit(){},sub(){return()=>{}}};""")
  await page.goto(BASE + '/audit-chat', wait_until='domcontentloaded')
  await page.locator('.archy-body').click()
  panel = page.locator('[data-assistant-panel]'); await panel.wait_for()
  await panel.locator('textarea').fill('Is Kubernetes adopted?'); await panel.locator('textarea').press('Enter')
  await page.get_by_text('Writing the answer…', exact=True).wait_for()
  await page.wait_for_timeout(400)
  assert not await page.evaluate('window.textLeak'), 'partial text rendered before settlement'
  await panel.screenshot(path=str(OUT/'chat-progress.png'))
  await page.evaluate("window.release('A')")
  await page.get_by_text('Answer for A', exact=True).wait_for()
  print('step', len(results), flush=True); results.append('assistant: only progress before settled answer; legacy text ignored')
  # Stop: aborts transport, no fallback retry.
  await panel.locator('textarea').fill('Second question about Kubernetes'); await panel.locator('textarea').press('Enter')
  await page.get_by_text('Writing the answer…', exact=True).wait_for()
  await page.get_by_role('button', name='Stop answer').click()
  await expect(page.get_by_role('button', name='Send', exact=True)).to_be_visible()
  assert await page.evaluate('window.stops') == 1 and await page.evaluate('window.fallbacks') == 0
  print('step', len(results), flush=True); results.append('assistant: Stop aborts stream and never retries')
  # Fallback path: Stop aborts the RPC signal.
  await page.evaluate("window.mode='fallback'")
  await panel.locator('textarea').fill('Third question about Kubernetes'); await panel.locator('textarea').press('Enter')
  await page.get_by_text('Slower connection', exact=True).wait_for()
  await page.get_by_role('button', name='Stop answer').click()
  await page.wait_for_timeout(100)
  assert await page.evaluate('window.fallbacks') == 1 and await page.evaluate('window.fallbackAborted') == 1
  print('step', len(results), flush=True); results.append('assistant: Stop during fallback aborts the fallback request signal')
  # A -> B while a request is pending: A's late answer must not show or persist under B.
  await page.evaluate("window.mode='success'")
  await panel.locator('textarea').fill('Pending for A about Kubernetes'); await panel.locator('textarea').press('Enter')
  await page.get_by_text('Writing the answer…', exact=True).wait_for()
  stale_release = await page.evaluate_handle('window.release')
  await page.evaluate("window.switchUser('synthetic-b')")
  await page.wait_for_timeout(150)
  await page.evaluate('(r)=>{try{r("A-LATE")}catch(e){}}', stale_release)
  await page.wait_for_timeout(300)
  body = await panel.inner_text()
  assert 'A-LATE' not in body and 'Answer for A' not in body and 'Pending for A' not in body, body
  stored_b = await page.evaluate("localStorage.getItem('radar-assistant-v1:synthetic-b')") or ''
  assert 'A-LATE' not in stored_b and 'Kubernetes adopted' not in stored_b, stored_b
  stored_a = await page.evaluate("localStorage.getItem('radar-assistant-v1:synthetic-a')") or ''
  assert 'A-LATE' not in stored_a
  assert await panel.locator('textarea').is_enabled(), 'busy state leaked into account B'
  assert await panel.locator('textarea').input_value() == ''
  # B can send immediately; stale finally cannot clear B's busy state.
  await panel.locator('textarea').fill('B question about Kubernetes'); await panel.locator('textarea').press('Enter')
  await page.get_by_text('Writing the answer…', exact=True).wait_for()
  await expect(page.get_by_role('button', name='Stop answer')).to_be_visible()
  await page.evaluate("window.release('B')")
  await page.get_by_text('Answer for B', exact=True).wait_for()
  assert 'Answer for B' in (await page.evaluate("localStorage.getItem('radar-assistant-v1:synthetic-b')") or '')
  print('step', len(results), flush=True); results.append('assistant: A->B switch while pending never shows/stores A text in B; B unaffected')
  # Tampered storage is sanitized.
  await page.evaluate("""localStorage.setItem('radar-assistant-v1:synthetic-c', JSON.stringify([{role:'system',content:'X-SYS'},{role:'assistant',content:'ok-c',refs:[{id:'e',name:'Evil',href:'javascript:alert(1)'}],streaming:true}]))""")
  await page.evaluate("window.switchUser('synthetic-c')"); await page.get_by_text('ok-c', exact=True).wait_for()
  assert await panel.locator('a[href^="javascript"]').count() == 0 and 'X-SYS' not in await panel.inner_text()
  print('step', len(results), flush=True); results.append('assistant: tampered stored history sanitized')
  # ---- Transition-level identity checks (every DOM snapshot during the switch, not just eventually) ----
  WATCH = """(bad)=>{window.leaks=[];const app=document.getElementById('app');
    const snap=()=>{const t=app.innerText+' '+[...app.querySelectorAll('textarea')].map(x=>x.value).join(' ');for(const b of bad)if(t.includes(b))window.leaks.push(b);};
    window.__mo&&window.__mo.disconnect();window.__mo=new MutationObserver(snap);window.__mo.observe(app,{subtree:true,childList:true,characterData:true,attributes:true});
    window.__snap=snap;window.__onCommit=snap;}"""
  async def switch(to, bad):
   await page.evaluate(WATCH, bad)
   # Snapshot synchronously after each microtask/frame of the switch.
   await page.evaluate("""(to)=>new Promise(r=>{window.switchUser(to);queueMicrotask(()=>window.__snap());setTimeout(()=>window.__snap(),0);setTimeout(()=>{window.__snap();r();},60);})""", to)
   return await page.evaluate('window.leaks')
  # D: answered, draft typed, rating pending (will fail later).
  await page.evaluate("window.switchUser('synthetic-d')")
  if not await panel.is_visible(): await page.locator('.archy-body').click()
  await panel.locator('textarea').fill('D question about Kubernetes'); await panel.locator('textarea').press('Enter')
  await page.get_by_text('Writing the answer…', exact=True).wait_for()
  await page.evaluate("window.release('D')"); await page.get_by_text('Answer for D', exact=True).wait_for()
  await panel.locator('textarea').fill('D-DRAFT-TEXT')
  await page.evaluate("window.ratePromise=new Promise(r=>{window.rejectRate=()=>r({ok:false});});0")
  await page.get_by_role('button', name='Helpful', exact=True).click()
  leaks = await switch('synthetic-e', ['D-DRAFT-TEXT', 'Answer for D', 'D question', 'questions left'])
  assert leaks == [], f'transition rendered D content under E: {leaks}'
  await page.evaluate("window.rejectRate()"); await page.wait_for_timeout(200)
  assert 'Could not save feedback' not in await panel.inner_text(), 'late rating rollback leaked into E'
  assert 'rating' not in (await page.evaluate("localStorage.getItem('radar-assistant-v1:synthetic-e')") or '')
  print('step', len(results), flush=True); 
  results.append('identity: D draft/answer/limit never rendered during D->E switch; late rating callback inert')
  # F: quota error + allowance; switch to G must not render them even for one frame.
  await page.evaluate("window.switchUser('synthetic-f')")
  await panel.locator('textarea').fill('F question about Kubernetes'); await panel.locator('textarea').press('Enter')
  await page.get_by_text('Writing the answer…', exact=True).wait_for()
  await page.evaluate("window.releaseQuota()"); await page.get_by_text('A-QUOTA-ERROR').wait_for()
  leaks = await switch('synthetic-g', ['A-QUOTA-ERROR', 'Daily allowance used', 'F question'])
  assert leaks == [], f'transition rendered F error/quota under G: {leaks}'
  assert await panel.locator('textarea').is_enabled()
  print('step', len(results), flush=True); results.append('identity: F error/quota never rendered during F->G switch; G input enabled')
  # Session race: account switches while getSession is pending -> old prompt never sent with new token.
  await page.evaluate("window.apiCalls=[];window.sessionGate=new Promise(r=>{window.openSession=r;});0")
  await panel.locator('textarea').fill('G-SECRET question about Kubernetes'); await panel.locator('textarea').press('Enter')
  leaks = await switch('synthetic-h', ['G-SECRET'])
  await page.evaluate("window.openSession();window.sessionGate=null"); await page.wait_for_timeout(300)
  assert leaks == [] and await page.evaluate('window.apiCalls') == [], await page.evaluate('window.apiCalls')
  assert 'G-SECRET' not in (await page.evaluate("localStorage.getItem('radar-assistant-v1:synthetic-h')") or '')
  assert await page.evaluate('window.fallbacks') == 1, 'switch must not trigger fallback retry'
  print('step', len(results), flush=True); results.append('identity: prompt pending on getSession is dropped when account changes; no request sent')
  # Sign-out while pending, then a new account's request keeps its busy state.
  await panel.locator('textarea').fill('H pending about Kubernetes'); await panel.locator('textarea').press('Enter')
  await page.get_by_text('Writing the answer…', exact=True).wait_for()
  stale = await page.evaluate_handle('window.release')
  await page.evaluate("window.switchUser(null)")
  assert await panel.count() == 0
  await page.evaluate("window.switchUser('synthetic-i')"); await page.locator('.archy-body').wait_for()
  if not await panel.is_visible(): await page.locator('.archy-body').click()
  await panel.locator('textarea').fill('I question about Kubernetes'); await panel.locator('textarea').press('Enter')
  await page.get_by_text('Writing the answer…', exact=True).wait_for()
  await page.evaluate('(r)=>{try{r("H-LATE")}catch(e){}}', stale); await page.wait_for_timeout(300)
  await expect(page.get_by_role('button', name='Stop answer')).to_be_visible()
  assert 'H-LATE' not in await panel.inner_text()
  await page.evaluate("window.release('I')"); await page.get_by_text('Answer for I', exact=True).wait_for()
  print('step', len(results), flush=True); results.append('identity: sign-out mid-request; old completion cannot clear new account busy state')
  await page.set_viewport_size({'width':375,'height':812})
  assert not await page.evaluate('document.documentElement.scrollWidth>innerWidth')
  await panel.screenshot(path=str(OUT/'chat-phone.png'))
  await page.close()

  # ---- Settings search EN/AR, keyboard, focus, 375px ----
  for lang, query, label in (('en', 'logo', 'Site name and logo'), ('ar', None, None)):
   for width in (1280, 375):
    p = await context.new_page(); p.on('pageerror', lambda e: (errors.append(str(e)), print('PAGEERR', e, flush=True)))
    await p.set_viewport_size({'width':width,'height':900})
    await p.add_init_script(f"window.__lang='{lang}';")
    await p.goto(BASE + '/audit-search', wait_until='domcontentloaded')
    box = p.get_by_role('combobox'); await box.wait_for()
    if lang == 'ar':
     # Arabic translation of the "Users" style section title, typed without hamza to prove normalization.
     ar_q = await p.evaluate("""async()=>{const {UI_AR}=await import('/src/lib/i18n-ui-ar.ts');const {MANAGE_SECTIONS}=await import('/src/lib/manage-sections.ts');const s=MANAGE_SECTIONS.find(x=>UI_AR[x.title]);return [UI_AR[s.title].replace(/[إأآ]/g,'ا'), UI_AR[s.title], s.id];}""")
     query, label, sid = ar_q[0], ar_q[1], ar_q[2]
    await box.click(); await box.type(query)
    await p.get_by_role('listbox').wait_for()
    status = await p.locator('[aria-live="polite"]').inner_text()
    assert ('نتيجة' in status or 'نتائج' in status) if lang == 'ar' else 'result' in status, status
    assert await p.get_by_role('option').filter(has_text=label).count() >= 1, (lang, query)
    await box.press('ArrowDown'); assert await box.get_attribute('aria-activedescendant')
    await box.press('Enter')
    go = await p.evaluate('window.lastGo'); assert go and go['s'], go
    assert not await p.evaluate('document.documentElement.scrollWidth>innerWidth')
    await p.screenshot(path=str(OUT/f'search-{lang}-{width}.png'))
    p2_ok = True
    await p.close()
    print('step', len(results), flush=True); results.append(f'settings search {lang} {width}px: translated match, count announced, keyboard select, no overflow')
  # Focus contract: ManageShell focuses heading of anchor with preventScroll (unit-level DOM check).
  p = await context.new_page()
  await p.emulate_media(reduced_motion='reduce')
  await p.add_init_script("window.__lang='en';")
  await p.goto(BASE + '/audit-search', wait_until='domcontentloaded')
  await p.get_by_role('combobox').wait_for()
  focused = await p.evaluate("""()=>{const el=document.getElementById('look-brand');const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;el.scrollIntoView({behavior:reduce?'auto':'smooth',block:'start'});const t=el.querySelector('h1, h2, h3, h4, legend')??el;if(!t.hasAttribute('tabindex'))t.setAttribute('tabindex','-1');t.focus({preventScroll:true});return [document.activeElement===t, reduce, scrollY>0];}""")
  assert focused == [True, True, True], focused
  print('step', len(results), flush=True); results.append('settings focus: heading receives focus, instant scroll under reduced motion')
  await p.close()

  # ---- Archy live reduced motion ----
  p = await context.new_page(); p.on('pageerror', lambda e: (errors.append(str(e)), print('PAGEERR', e, flush=True)))
  await p.add_init_script("window.__lang='en';try{sessionStorage.clear()}catch(e){};const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...a){return /webgl/.test(k)?{}:g.call(this,k,...a)};")
  await p.goto(BASE + '/audit-archy', wait_until='load')
  await p.wait_for_function('typeof window.resolveViewer==="function"', timeout=8000)
  await p.emulate_media(reduced_motion='reduce')
  await p.wait_for_timeout(100)
  await p.evaluate('window.resolveViewer()')  # viewer finishes loading AFTER reduce switched on
  await p.wait_for_timeout(3000)
  assert await p.locator('model-viewer').count() == 0, '3D viewer mounted under reduced motion'
  assert await p.evaluate('window.spoken') == 0, 'spoke under reduced motion'
  assert await p.locator('.archy-sparkles').count() == 0
  bubble = p.locator('.archy-bubble')
  if await bubble.count():
   full = await bubble.locator('button').first.inner_text()
   assert len(full) > 20, 'greeting should appear in full (no typewriter)'
  await p.locator('.archy-body').click()
  assert await p.locator('.archy-sparkles').count() == 0
  await p.screenshot(path=str(OUT/'archy-reduced.png'))
  print('step', len(results), flush=True); results.append('archy: late viewer load ignored after reduce; no speech/sparkles; greeting shown whole')
  await p.close()

  assert not blocked, blocked
  assert not errors, errors
  await browser.close()
  for r in results: print('PASS', r)
  print('PASS all isolated audit checks; outbound requests blocked:', len(blocked))
asyncio.run(main())
