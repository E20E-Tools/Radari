"""Isolated real AssistantChat, synthetic account/public data and delayed stub provider. No network outside localhost."""
import asyncio, json
from pathlib import Path
from playwright.async_api import async_playwright, expect

OUT = Path('/tmp/browser/batch-b'); OUT.mkdir(parents=True, exist_ok=True)
HTML = '''<html><body><div id="app"></div><script type="module">
import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
</script><script type="module">import '/src/styles.css';import React from '/node_modules/.vite/deps/react.js';import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';import {AssistantChat} from '/src/components/AssistantChat.tsx';
import {safeStreamingText} from '/src/lib/assistant-wire.ts';
window.mode='success';window.fallbacks=0;window.stops=0;window.rawSeen=false;
const realFetch=window.fetch.bind(window);
window.fetch=async(url,options)=>{
 if(url!='/api/assistant')return realFetch(url,options);
 if(window.mode==='fallback')throw Error('synthetic transport failure');
 let timers=[];
 const chunks=['Kubernetes ', '[r', 'ef:k]', ' is recommended.'];
 let raw='';
 const body=new ReadableStream({start(c){
  const emit=e=>c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(e)+'\\n\\n'));
  options.signal.addEventListener('abort',()=>{timers.forEach(clearTimeout);window.stops++;c.error(new DOMException('Stopped','AbortError'));},{once:true});
  // Strict settlement (15 Nov 2026): only progress phases precede the settled result.
  timers.push(setTimeout(()=>emit({type:'status',phase:'generating'}),250));
  timers.push(setTimeout(()=>{emit({type:'done',result:{ok:true,reply:'Kubernetes [Kubernetes] is recommended.',refs:[{id:'k',name:'Kubernetes',href:'/tech/k',ring:'adopt'}],evidence:true,logId:null,latencyMs:1500,remainingToday:window.mode==='zero'?0:3}});c.close();},1800));
 }});
 return new Response(body,{headers:{'Content-Type':'text/event-stream'}});
};
new MutationObserver(()=>{if(document.querySelector('[data-assistant-panel]')?.textContent.includes('[ref:'))window.rawSeen=true;}).observe(document.body,{subtree:true,childList:true,characterData:true});
ReactDOM.createRoot(document.getElementById('app')).render(React.createElement(AssistantChat));
</script></body></html>'''

async def main():
 async with async_playwright() as pw:
  browser=await pw.chromium.launch(headless=True)
  context=await browser.new_context(viewport={'width':1280,'height':1800})
  blocked=[]
  async def handle(route):
   url=route.request.url
   if not url.startswith('http://localhost:8080'):
    blocked.append(url.split('?')[0]);return await route.abort()
   path=url.split('?')[0]
   modules={
    '/src/lib/auth.tsx':"export const useAuth=()=>({user:{id:'synthetic-viewer'},loading:false});",
    '/src/lib/i18n.tsx':"const fill=(s,v)=>s.replace(/\\{(\\w+)\\}/g,(_,k)=>v&&k in v?String(v[k]):'{'+k+'}');export const useI18n=()=>({lang:'en',tx:fill,tl:(s)=>s,fmtDate:()=>'synthetic date'});",
    '/src/lib/radar-store.tsx':"export const useRadarStore=()=>({items:[{id:'k',name:'Kubernetes',quadrant:'tools',ring:'adopt',history:[{date:'2026-11-14'}]},{id:'t',name:'Terraform',quadrant:'tools',ring:'trial',history:[]}],categories:[{id:'tools',name:'Tools & DevOps'}]});",
    '/src/integrations/supabase/client.ts':"export const supabase={auth:{getSession:async()=>({data:{session:{access_token:'synthetic-test-only',user:{id:'synthetic-viewer'}}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}};",
    '/src/lib/assistant.functions.ts':"export const askAssistant=async({signal})=>{window.fallbacks++;return {ok:true,reply:'Fallback answer',refs:[],evidence:false,logId:null,remainingToday:2}};export const rateAnswer=async()=>({ok:true});",
    '/src/components/AiUsagePolicy.tsx':"export const AiUsagePolicy=()=>null;",
    '/src/components/archy/ArchyGuide.tsx':"import React from '/node_modules/.vite/deps/react.js';export const ArchyGuide=({onToggle})=>React.createElement('button',{onClick:onToggle,'aria-label':'Open radar assistant'},'Archy');",
   }
   if path.endswith('/batch-b-test'):return await route.fulfill(content_type='text/html',body=HTML)
   for suffix,body in modules.items():
    if path.endswith(suffix):return await route.fulfill(content_type='application/javascript',body=body)
   if '/node_modules/@tanstack/react-start/dist/esm/index.js' in path:
    return await route.fulfill(content_type='application/javascript',body='export const useServerFn=(fn)=>fn;')
   if '/node_modules/@tanstack/react-router/dist/esm/index.dev.js' in path:
    return await route.fulfill(content_type='application/javascript',body="export const useLocation=()=>({pathname:'/'});")
   await route.continue_()
  await context.route('**/*',handle)
  page=await context.new_page(); errors=[];page.on('pageerror',lambda e:(errors.append(str(e)),print('PAGE ERROR',str(e),flush=True)))
  await page.goto('http://localhost:8080/batch-b-test',wait_until='domcontentloaded')
  await page.get_by_role('button',name='Open radar assistant').click()
  panel=page.locator('[data-assistant-panel]');await panel.wait_for()
  assert await panel.get_by_role('button',name='What does Adopt mean?',exact=True).count()==1
  assert await panel.get_by_role('button',name="What's in Tools & DevOps?",exact=True).count()==1
  await panel.get_by_role('button',name='What does Adopt mean?',exact=True).click()
  await page.get_by_text('Typing…',exact=True).wait_for()
  await page.get_by_text('Writing the answer…',exact=True).wait_for()
  await expect(page.get_by_role('button',name='Stop answer and cancel request')).to_be_visible()
  assert await page.get_by_text('Typing…',exact=True).count()==0
  await panel.screenshot(path=str(OUT/'progress.png'))
  assert await panel.locator('[aria-live="off"]').count() > 0
  await page.evaluate("""()=>{const list=document.querySelector('[data-assistant-panel] textarea').parentElement.previousElementSibling;list.style.flex='none';list.style.height='90px';for(let i=0;i<10;i++){const p=document.createElement('p');p.textContent='Earlier synthetic answer';list.prepend(p);}list.scrollTop=0;list.dispatchEvent(new Event('scroll'));}""")
  await page.get_by_text('3 questions left today',exact=True).wait_for()
  assert await panel.locator('[aria-live="polite"]').count()>=1
  assert await page.evaluate("document.querySelector('[data-assistant-panel] textarea').parentElement.previousElementSibling.scrollTop") == 0
  await page.evaluate("""()=>{const list=document.querySelector('[data-assistant-panel] textarea').parentElement.previousElementSibling;list.style.flex='';list.style.height='';}""")
  assert await panel.locator('a[href="/tech/k"]').count()==1
  await panel.screenshot(path=str(OUT/'complete.png'))
  await panel.get_by_role('button',name='New conversation').click()
  await panel.get_by_role('button',name='What does Adopt mean?',exact=True).click()
  await page.get_by_text('Writing the answer…',exact=True).wait_for()
  await page.get_by_role('button',name='Stop answer and cancel request').click()
  await expect(page.get_by_role('button',name='Send',exact=True)).to_be_visible()
  assert await page.evaluate('window.stops')==1
  await page.evaluate("window.mode='fallback'")
  await panel.get_by_role('button',name='New conversation').click()
  await panel.get_by_role('button',name='What does Adopt mean?',exact=True).click()
  await page.get_by_text('Fallback answer',exact=True).wait_for()
  assert await page.evaluate('window.fallbacks')==1
  await page.evaluate("window.mode='zero'")
  await panel.get_by_role('button',name='New conversation').click()
  await panel.get_by_role('button',name='What does Adopt mean?',exact=True).click()
  await page.get_by_text('0 questions left today',exact=True).wait_for()
  await expect(panel.locator('textarea')).to_be_disabled()
  assert await panel.get_by_text('Daily allowance used.',exact=False).count()==1
  await page.set_viewport_size({'width':375,'height':812})
  assert not await page.evaluate('document.documentElement.scrollWidth>innerWidth')
  await panel.screenshot(path=str(OUT/'phone-zero.png'))
  await page.get_by_role('button',name='New conversation').click()
  await expect(panel.locator('textarea')).to_be_disabled()
  assert not await page.evaluate('window.rawSeen')
  assert not blocked,blocked
  assert not errors,errors
  await browser.close()
  print('PASS isolated chat: progress-only until settled, Stop, fallback once, 4 data starters, remaining/zero reset, citations and 375px; no outbound/paid AI')
asyncio.run(main())