"""Browser flow: move request to Adopt → blocked without clearance → Cybersecurity approver clears →
admin approves and applies → technology is in Adopt. Plus the cyber work list and its access.

Runs only through `src/lib/adopt-flow-browser.db.test.ts` (disposable DB + isolated app server),
reusing the E2E security fixtures (local sign-in stand-in; real grants and RLS in Postgres).
Artifacts: /tmp/browser/adopt-flow/{report.md,report.json,*.png}.
"""
from __future__ import annotations

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "security"))
from playwright.async_api import async_playwright  # noqa: E402

from fixtures import APP, USERS, FakeBackend, Report, claims_for, literal, seed_users, sql  # noqa: E402

OUT = Path("/tmp/browser/adopt-flow")
OUT.mkdir(parents=True, exist_ok=True)
rep = Report(OUT)
REASON = (
    "Why move it now:\nThree teams run it in production with no incidents.\n\n"
    "Evidence:\nSix months of uptime reports and two security reviews passed.\n\n"
    "What changes:\nNew projects should pick it by default instead of the old tool."
)


async def ctx_for(browser, backend):
    ctx = await browser.new_context(viewport={"width": 1280, "height": 1600})
    ctx.set_default_timeout(20000)

    async def ws_route(ws):
        if ws.url.startswith(APP.replace("http", "ws")):
            ws.connect_to_server()
        else:
            await ws.close()

    await ctx.route_web_socket("**/*", ws_route)
    await ctx.route("**/*", backend.handle)
    return ctx


async def go(page, path):
    await page.goto(APP + path, wait_until="domcontentloaded")
    try:
        await page.wait_for_load_state("networkidle", timeout=15000)
    except Exception:
        pass
    await page.wait_for_timeout(400)


async def sign_in(page, user):
    await go(page, "/auth")
    await page.get_by_label("Email").fill(user.email)
    await page.get_by_label("Password", exact=False).first.fill(user.password)
    await page.get_by_role("button", name="Sign in", exact=False).last.click()
    await page.wait_for_url(lambda u: "/auth" not in u, timeout=20000)


async def visible(locator, timeout=15000) -> bool:
    try:
        await locator.first.wait_for(state="visible", timeout=timeout)
        return True
    except Exception:
        return False


def seed():
    seed_users()
    cyber = USERS["editor"]
    sql("insert into public.perm_group_members(group_id, user_id) select id, "
        f"{literal(cyber.id)} from public.perm_groups where grants_cyber_approval on conflict do nothing")
    sql("insert into public.radar_items(id, data) values ('flow-tech', "
        "'{\"id\":\"flow-tech\",\"name\":\"Flow Tech\",\"quadrant\":\"tools\",\"ring\":\"trial\"}') on conflict do nothing")
    payload = {
        "requesterName": "Flow Requester", "department": "IT", "name": "Flow Tech", "ring": "adopt",
        "quadrant": "tools", "description": "A tool for flows.", "opportunities": "Faster delivery.", "reason": REASON,
    }
    import json
    rid = sql(f"select to_jsonb(public.submit_technology_request('move','flow-tech',{literal(json.dumps(payload))}::jsonb))",
              claims_for(USERS["viewer"]), "authenticated")
    return str(rid).strip('"')


async def main():
    rid = seed()
    rep.record("setup", "requester submitted a move to Adopt", bool(rid), rid)
    backend = FakeBackend()
    backend.serve()
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        try:
            # 1) Admin: sees what changes, and cannot approve before clearance.
            admin_ctx = await ctx_for(browser, backend)
            admin = await admin_ctx.new_page()
            await sign_in(admin, USERS["admin"])
            await go(admin, f"/requests/{rid}")
            diff = admin.get_by_test_id("request-before-after")
            ok = await visible(diff)
            txt = (await diff.inner_text()) if ok else ""
            rep.record("ui", "admin sees what changes when published (Trial → Adopt)", ok and "Trial" in txt and "Adopt" in txt, txt[:160])
            rep.record("ui", "request shows it needs cybersecurity clearance",
                       await visible(admin.get_by_text("Needs cybersecurity clearance before Adopt")))
            await admin.get_by_role("button", name="Approve", exact=False).first.click()
            dialog = admin.get_by_role("dialog")
            await visible(dialog)
            confirm = dialog.get_by_role("button", name="Approve", exact=True)
            rep.record("ui", "approve is blocked until cybersecurity clears it", await confirm.is_disabled())
            rep.record("ui", "the dialog says why approve is blocked",
                       await visible(dialog.get_by_text("Cybersecurity clearance is required", exact=False)))
            await admin.screenshot(path=str(OUT / "1-admin-blocked.png"))
            await dialog.get_by_role("button", name="Cancel").click()

            # 2) Cybersecurity approver clears it on the request.
            cyber_ctx = await ctx_for(browser, backend)
            cyber = await cyber_ctx.new_page()
            await sign_in(cyber, USERS["editor"])
            await go(cyber, f"/requests/{rid}")
            note = cyber.locator("#clr-note")
            rep.record("ui", "cyber approver sees the clearance form", await visible(note))
            await note.fill("Pen test and data protection review passed.")
            await cyber.get_by_role("button", name="Clear for Adopt").click()
            # The confirmation can take longer than 15 s on a busy runner (the following steps showed
            # the clearance was saved), so this one waits longer.
            rep.record("ui", "clearance is recorded", await visible(cyber.get_by_text("Cleared for Adopt by cybersecurity"), 45000))
            await cyber.screenshot(path=str(OUT / "2-cyber-cleared.png"))

            # 3) Admin approves, then applies to the radar.
            await go(admin, f"/requests/{rid}")
            await admin.get_by_role("button", name="Approve", exact=False).first.click()
            dialog = admin.get_by_role("dialog")
            await visible(dialog)
            await dialog.get_by_role("button", name="Approve", exact=True).click()
            await admin.wait_for_timeout(1500)
            status = sql(f"select status from public.technology_requests where id={literal(rid)}")
            rep.record("ui", "admin approves after clearance", status == "approved", str(status))
            await go(admin, f"/requests/{rid}")
            await admin.get_by_role("button", name="Apply to radar", exact=False).first.click()
            dialog = admin.get_by_role("dialog")
            await visible(dialog)
            await dialog.locator("textarea").last.fill("Cleared by cybersecurity and approved.")
            await dialog.get_by_role("button", name="Apply to radar", exact=True).click()
            await admin.wait_for_timeout(2000)
            ring = sql("select data->>'ring' from public.radar_items where id='flow-tech'")
            sec = sql("select data->>'securityStatus' from public.radar_items where id='flow-tech'")
            rep.record("ui", "technology is now in Adopt with security approved", ring == "adopt" and sec == "Approved", f"{ring} {sec}")
            await admin.screenshot(path=str(OUT / "3-admin-applied.png"))

            # 4) Work list: open for the cyber approver, refused for a viewer.
            await go(cyber, "/cyber-review")
            rep.record("ui", "cyber approver opens the work list",
                       await visible(cyber.get_by_role("heading", name="Cybersecurity work list"))
                       and await visible(cyber.get_by_text("Requests to Adopt")))
            viewer_ctx = await ctx_for(browser, backend)
            viewer = await viewer_ctx.new_page()
            await sign_in(viewer, USERS["viewer"])
            await go(viewer, "/cyber-review")
            rep.record("authz", "viewer is refused the work list",
                       await visible(viewer.get_by_text("Only Cybersecurity approvers and admins")))
            await go(viewer, "/tech/flow-tech")
            rep.record("ui", "technology page shows the yearly re-check panel", await visible(viewer.get_by_test_id("adopt-recheck")))
            await viewer.screenshot(path=str(OUT / "4-viewer-tech.png"))
            rep.record("isolation", "no request left the machine", not backend.foreign, str(backend.foreign[:3]))
        except Exception as e:
            rep.record("env", "browser flow aborted", False, repr(e)[:300], kind="env")
        finally:
            await browser.close()
    ok = rep.write()
    print("Adopt browser flow " + ("passed" if ok else "FAILED") + f" ({sum(r['ok'] for r in rep.rows)}/{len(rep.rows)})")
    for r in rep.rows:
        if not r["ok"]:
            print("FAIL", r)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    asyncio.run(main())
