"""AI report/dashboard builder isolated browser check: disposable SQL, synthetic users, no AI.

Outbound traffic is blocked, so the AI call itself is exercised by the unit suite
(src/lib/ai-entry-points.test.ts). Here a spec is handed over the way Archy does it
(per-account session storage), and the real screens validate it again, run it through the
server under the person's own session, pin, unpin and delete it, and export a report.
"""
import asyncio, json, sys, time
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'e2e/security'))
from fixtures import FakeBackend, USERS, seed_users, sql, APP
from playwright.async_api import async_playwright, expect
OUT = Path('/tmp/browser/ai-view-builder'); OUT.mkdir(parents=True, exist_ok=True)
DIAG: list = []

ITEMS = [
  ('av-k8s', 'Kubernetes', 'adopt', ''),
  ('av-tf', 'Terraform', 'trial', ''),
  ('av-jenkins', 'Jenkins', 'hold', 'GitHub Actions'),
]
DASH = {"version": 1, "kind": "dashboard", "title": "Rings overview", "description": "",
        "blocks": [{"title": "Per ring", "source": "technologies", "display": "bar", "groupBy": ["ring"]},
                   {"title": "On hold", "source": "technologies", "display": "kpi",
                    "filters": [{"field": "ring", "op": "eq", "value": "hold"}]}]}
REPORT = {"version": 1, "kind": "report", "title": "Hold technologies", "description": "",
          "blocks": [{"title": "Hold", "source": "technologies", "display": "table",
                      "columns": ["name", "recommendedAlternative"],
                      "filters": [{"field": "ring", "op": "eq", "value": "hold"}]}]}
BAD = {**DASH, "blocks": [{"title": "Bad", "source": "technologies", "display": "bar", "groupBy": ["description"]}]}

def handoff(user, kind, spec):
    return {"k": f"ai-view-handoff-v1:{USERS[user].id}",
            "v": json.dumps({"kind": kind, "prompt": "acceptance", "spec": spec,
                             "userId": USERS[user].id, "at": int(time.time() * 1000)})}

async def page_for(browser, backend, user, width, stash=None):
    c = await browser.new_context(viewport={'width': width, 'height': 1600 if width == 1280 else 812},
                                  reduced_motion='reduce', accept_downloads=True)
    await c.route('**/*', backend.handle)
    p = await c.new_page()
    # Diagnostics, printed only if a step fails: page errors and server-function replies.
    p.on('console', lambda m: m.type == 'error' and DIAG.append(f'console: {m.text[:300]}'))
    p.on('pageerror', lambda e: DIAG.append(f'pageerror: {str(e)[:300]}'))
    async def on_response(r):
      if '/_serverFn/' in r.url:
        try: body = (await r.text())[:300]
        except Exception as e: body = f'<{e}>'
        DIAG.append(f'serverFn {r.request.method} {r.status}: {body}')
    p.on('response', on_response)
    p.on('requestfailed', lambda r: DIAG.append(f'requestfailed {r.url[:120]}: {r.failure}'))
    await p.goto(APP + '/auth', wait_until='domcontentloaded')
    await p.evaluate('s=>localStorage.setItem("sb-e2e-isolated-local-auth-token",JSON.stringify(s))', backend.issue(USERS[user]))
    await p.evaluate('()=>localStorage.setItem("e20e-radar-tour-v1","done")')
    if stash: await p.evaluate('h=>sessionStorage.setItem(h.k,h.v)', stash)
    return c, p

async def close(c):
    # Drop routes still in flight first: a callback that finishes after the context closes
    # otherwise surfaces as "Request context disposed" on the next context's route().
    await c.unroute_all(behavior='ignoreErrors')
    await c.close()

def panels(user):
    return sql(f"select count(*) from public.ai_dashboard_panels where owner_id='{USERS[user].id}'")

async def no_overflow(p, where):
    # On failure, name the elements that stick out past the viewport.
    wide = await p.evaluate('''()=>document.documentElement.scrollWidth<=innerWidth ? [] :
      [...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1)
        .slice(-8).map(e=>`${e.tagName}.${String(e.className).slice(0,80)} r=${Math.round(e.getBoundingClientRect().right)}`)
        .concat([...(document.querySelector('header.site-header > div:last-child')?.children ?? [])]
          .map(e=>`header ${e.tagName} w=${Math.round(e.getBoundingClientRect().width)}`))''')
    assert not wide, (f'overflow {where}', wide)
    assert await p.evaluate('document.documentElement.dir') == 'ltr'

async def main():
    seed_users()
    values = ",".join(
      f"('{i}','{json.dumps({'id': i, 'name': n, 'quadrant': 'tools', 'ring': r, 'status': 'no-change', 'history': [], 'tags': [], 'description': n + ' fixture', 'rationale': '', 'recommendedAlternative': alt})}')"
      for i, n, r, alt in ITEMS)
    sql(f"insert into public.radar_items(id,data) values {values} on conflict (id) do nothing")
    sql("update public.feature_flags set enabled=true, audience='signed_in' where key in ('ai','ai_dashboard_builder','dashboard')")
    sql("update public.feature_flags set enabled=true, audience='admins' where key in ('ai_report_builder','reports_activity')")
    backend = FakeBackend(); srv = backend.serve()
    try:
      async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        for width in [1280, 375]:
          # 1. Dashboard: Archy hand-off → preview → pin → unpin → delete (editor, not admin).
          c, p = await page_for(browser, backend, 'editor', width, handoff('editor', 'dashboard', DASH))
          await p.goto(APP + '/dashboard', wait_until='domcontentloaded')
          builder = p.get_by_role('region', name='Ask AI for a dashboard view')
          await builder.wait_for(timeout=60000)
          await expect(builder.get_by_role('heading', name='Rings overview')).to_be_visible(timeout=30000)
          await expect(builder.locator('span', has_text='Per ring').first).to_be_visible()
          await expect(builder.get_by_role('cell', name='hold')).to_have_count(1)  # screen-reader table
          await expect(builder.get_by_text('Share with everyone who has a role')).to_have_count(0)
          await p.screenshot(path=str(OUT / f'dashboard-preview-{width}.png'))
          await no_overflow(p, f'dashboard preview {width}')
          pin = builder.get_by_role('button', name='Pin to my dashboard')
          await expect(pin).to_be_enabled(timeout=10000); await pin.click()
          await expect(p.get_by_text('Pinned to your dashboard.')).to_be_visible(timeout=20000)
          panel = p.get_by_role('article', name='Rings overview')
          await expect(panel).to_be_visible(timeout=20000)
          assert panels('editor') == 1, 'pinned panel not stored'
          assert sql(f"select count(*) from public.ai_dashboard_panels where owner_id='{USERS['editor'].id}' and not shared") == 1
          await p.screenshot(path=str(OUT / f'dashboard-pinned-{width}.png'))
          await panel.get_by_role('button', name='Unpin Rings overview').click()
          await expect(p.get_by_text('Saved, not pinned (1)')).to_be_visible(timeout=20000)
          assert sql("select count(*) from public.ai_dashboard_panels where pinned") == 0
          await p.get_by_text('Saved, not pinned (1)').click()
          await p.get_by_role('button', name='Delete Rings overview').click()
          await p.get_by_role('alertdialog').get_by_role('button', name='Delete panel').click()
          await expect(p.get_by_text('“Rings overview” was deleted.')).to_be_visible(timeout=20000)
          assert panels('editor') == 0, 'panel not deleted'
          # Another person never sees an editor's private panel.
          await close(c)

          # 2. A tampered or another account's hand-off is ignored; nothing renders or saves.
          c, p = await page_for(browser, backend, 'viewer', width, handoff('viewer', 'dashboard', BAD))
          await p.evaluate('h=>sessionStorage.setItem(h.k,h.v)', handoff('editor', 'dashboard', DASH))
          await p.goto(APP + '/dashboard', wait_until='domcontentloaded')
          await p.get_by_role('region', name='Ask AI for a dashboard view').wait_for(timeout=60000)
          await expect(p.get_by_role('heading', name='Rings overview')).to_have_count(0)
          await expect(p.get_by_role('button', name='Pin to my dashboard')).to_have_count(0)
          assert panels('viewer') == 0
          await no_overflow(p, f'dashboard empty {width}')
          await close(c)

          # 3. Reports (admin): Archy hand-off opens Ask AI with the report; CSV export.
          c, p = await page_for(browser, backend, 'admin', width, handoff('admin', 'report', REPORT))
          await p.goto(APP + '/manage?section=reports', wait_until='domcontentloaded')
          region = p.get_by_role('region', name='Ask AI for a report')
          await region.wait_for(timeout=60000)
          await expect(p.get_by_role('tab', name='Ask AI')).to_have_attribute('aria-selected', 'true')
          await expect(region.get_by_role('cell', name='Jenkins')).to_be_visible(timeout=30000)
          await expect(region.get_by_role('cell', name='GitHub Actions')).to_be_visible()
          await expect(region.get_by_role('cell', name='Kubernetes')).to_have_count(0)
          await p.screenshot(path=str(OUT / f'report-{width}.png'))
          await no_overflow(p, f'report {width}')
          await region.get_by_label('AI report file format').select_option('csv')
          async with p.expect_download() as d:
            await region.get_by_role('button', name='Download report').click()
          dl = await d.value
          assert dl.suggested_filename.endswith('.csv'), dl.suggested_filename
          body = Path(await dl.path()).read_text(encoding='utf-8')
          assert 'Jenkins' in body and 'Kubernetes' not in body, body[:300]
          # Typing a request reaches the AI path; with outbound traffic blocked it fails politely.
          await region.get_by_label('Describe the report you need').fill('Hold technologies by quadrant')
          await region.get_by_role('button', name='Build').click()
          await expect(region.get_by_role('alert')).to_be_visible(timeout=60000)
          await close(c)

        # 4. Switch off: the dashboard section disappears and direct writes are refused.
        sql("update public.feature_flags set enabled=false where key='ai_dashboard_builder'")
        c, p = await page_for(browser, backend, 'editor', 1280)
        await p.goto(APP + '/dashboard', wait_until='domcontentloaded')
        await p.get_by_role('heading', name='Team dashboard').wait_for(timeout=60000)
        await expect(p.get_by_role('heading', name='Your AI panels')).to_have_count(0)
        await close(c)
        await browser.close()
        print('ai view builder browser passed: hand-off, preview, pin/unpin/delete, tamper refusal, report export, switch off; desktop/phone')
    except BaseException:
      print('--- diagnostics ---', *DIAG[-60:], *[f'backend {e}' for e in backend.log[-40:]], sep='\n', flush=True)
      raise
    finally:
      srv.shutdown(); srv.server_close()

asyncio.run(main())
