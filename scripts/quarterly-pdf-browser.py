"""Download Q3 and Q4 PDFs in desktop Chromium using synthetic local report history."""

import asyncio
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from playwright.async_api import TimeoutError as PlaywrightTimeoutError, async_playwright, expect
from pypdf import PdfReader

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e/security"))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e/flows"))
from fixtures import APP, FakeBackend, USERS, literal, seed_users, sql
from adopt_flow import sign_in

expect.set_options(timeout=45000)


def seed_reports(year):
    seed_users()
    sql("update public.feature_flags set enabled=true where key in ('reports_activity', 'governance_committee')")

    def technology(item_id, name, ring, history):
        return dict(id=item_id, name=name, ring=ring, quadrant="tools", status="no-change",
                    history=[dict(date=day, ring=value) for day, value in history], tags=[])

    def jsonb(value):
        return literal(json.dumps(value)) + "::jsonb" if value is not None else "null"

    atlas_history = [(f"{year}-07-02", "assess"), (f"{year}-08-12", "trial"), (f"{year}-10-03", "adopt")]
    atlas = technology("report-atlas", "Atlas", "hold", atlas_history + [(f"{year + 1}-01-02", "hold")])
    beacon = technology("report-beacon", "Beacon", "assess", [(f"{year}-10-01", "trial"), (f"{year}-11-06", "assess")])
    retired = technology("report-cedar", "Cedar", "hold", [(f"{year}-06-15", "hold")])
    items = ", ".join(f"({literal(item['id'])}, {jsonb(item)})" for item in (atlas, beacon))
    # Load the current snapshot without logging today's fixture setup as a historical change.
    # This transaction runs only on the disposable DB and restores the trigger before it commits.
    sql(f"""
        alter table public.radar_items disable trigger radar_items_change_event;
        insert into public.radar_items(id, data) values {items};
        alter table public.radar_items enable trigger radar_items_change_event
    """)
    changes = [
        (atlas["id"], "create", f"{year}-07-02", None, technology(atlas["id"], "Atlas", "assess", atlas_history[:1])),
        (atlas["id"], "move", f"{year}-10-03", technology(atlas["id"], "Atlas", "trial", atlas_history[:2]),
         technology(atlas["id"], "Atlas", "adopt", atlas_history)),
        (atlas["id"], "move", f"{year + 1}-01-02", technology(atlas["id"], "Atlas", "adopt", atlas_history), atlas),
        (retired["id"], "delete", f"{year}-11-08", retired, None),
    ]
    for item_id, operation, day, before, after in changes:
        sql(f"""
            insert into public.radar_change_events(item_id, operation, created_at, before, after)
            values ({literal(item_id)}, {literal(operation)}, {literal(day + 'T12:00:00Z')},
                    {jsonb(before)}, {jsonb(after)})
        """)
    for suffix, day in enumerate((f"{year}-09-30", f"{year}-10-01", f"{year}-12-31", f"{year + 1}-01-01"), 1):
        sql(f"""
            with item as (
                insert into public.gov_items(title, due_at)
                values ({literal(f'Fixture decision {suffix}')}, now()) returning id
            )
            insert into public.gov_decisions(item_id, channel, outcome, decision, decided_at)
            select id, 'circulation', 'approved', 'Fixture approved', {literal(day + 'T12:00:00Z')} from item
        """)


def assert_pdf(path, year, quarter, metrics, rings, rows, excluded):
    pages = PdfReader(path).pages
    assert pages, path
    cover = " ".join(pages[0].extract_text().split())
    text = " ".join(" ".join(page.extract_text().split()) for page in pages)
    assert f"Q{quarter} {year}" in cover, cover
    for label, count in metrics.items():
        assert f"{count} {label}" in cover, (label, cover)
    for ring, count in rings.items():
        assert f"{ring} ({count})" in cover, (ring, cover)
    for row in rows:
        assert row in text, (row, text)
    for row in excluded:
        assert row not in text, (row, text)


async def main():
    # Last calendar year keeps both quarters closed and in the eight-quarter dropdown every year.
    year = datetime.now(timezone.utc).year - 1
    seed_reports(year)
    backend = FakeBackend()
    server = backend.serve()
    errors = []
    try:
        async with async_playwright() as playwright:
            browser = await playwright.chromium.launch()
            context = await browser.new_context(viewport={"width": 1440, "height": 1000}, accept_downloads=True)
            context.set_default_timeout(90000)
            await context.route("**/*", backend.handle)

            async def ws_route(ws):
                if ws.url.startswith(APP.replace("http", "ws")):
                    ws.connect_to_server()
                else:
                    await ws.close()

            await context.route_web_socket("**/*", ws_route)
            page = await context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            report_responses = []

            async def record_report_response(response):
                if "/_serverFn/" in response.url and response.request.method == "POST":
                    report_responses.append((response.status, (await response.text())[:400]))

            page.on("response", record_report_response)
            await sign_in(page, USERS["admin"])
            await page.goto(APP + "/manage?section=activity", wait_until="domcontentloaded")
            await page.get_by_role("tab", name="Reports", exact=True).click()
            card = page.locator("#quarterly-report")
            await expect(card.get_by_role("heading", name="Quarterly management report")).to_be_visible()
            quarter_picker = card.get_by_role("combobox", name="Quarter", exact=True)
            download_button = card.get_by_role("button", name="Download PDF")
            for quarter, movements, retired, decisions, rings, rows, excluded in (
                (3, 1, 0, 1, {"Adopt": 0, "Trial": 1, "Assess": 0, "Hold": 1},
                 [f"Atlas Assess {year}-07-02", f"Atlas Assess Trial Moved in {year}-08-12",
                  "Fixture decision 1 approved Fixture approved"],
                 ["Beacon", "Fixture decision 2", "Fixture decision 3", "Fixture decision 4"]),
                (4, 2, 1, 2, {"Adopt": 1, "Trial": 0, "Assess": 1, "Hold": 0},
                 [f"Beacon Trial {year}-10-01", f"Atlas Trial Adopt Moved in {year}-10-03",
                  f"Beacon Trial Assess Moved out {year}-11-06", f"Cedar Hold {year}-11-08",
                  "Fixture decision 2 approved Fixture approved", "Fixture decision 3 approved Fixture approved"],
                 [f"Atlas Assess {year}-07-02", "Fixture decision 1", "Fixture decision 4"]),
            ):
                await quarter_picker.select_option(f"{year}-Q{quarter}", timeout=45000)
                await card.get_by_role("button", name="Preview report", exact=True).click()
                preview = card.get_by_role("region", name=f"Q{quarter} {year} preview")
                await expect(preview).to_contain_text("Snapshot date", timeout=90000)
                await expect(preview.get_by_text("Committee decisions", exact=True).locator("..")).to_have_text(
                    f"Committee decisions{decisions}"
                )
                await expect(preview.get_by_text("Ring distribution", exact=True)).to_be_visible()
                try:
                    async with page.expect_download(timeout=90000) as download_info:
                        await download_button.click()
                except PlaywrightTimeoutError as error:
                    notices = await page.locator("[data-sonner-toast]").all_text_contents()
                    status = await card.get_by_role("status").all_text_contents()
                    raise AssertionError(
                        f"Q{quarter} did not download: {notices}; status: {status}; "
                        f"recent server responses: {report_responses[-5:]}; page errors: {errors}"
                    ) from error
                download = await download_info.value
                assert download.suggested_filename == f"technology-radar-quarterly-report-{year}-q{quarter}.pdf"
                assert await download.failure() is None
                metrics = {"Technologies": 2, "Ring movements": movements, "New": 1,
                           "Retired": retired, "Decisions": decisions, "Overdue reviews": 0}
                assert_pdf(await download.path(), year, quarter, metrics, rings, rows, excluded)
                await expect(card.get_by_role("status").first).to_contain_text(
                    f"{movements} ring movements, 1 new, {retired} retired, {decisions} decisions, 0 overdue reviews."
                )
                print(f"PASS Q{quarter}: downloaded PDF totals, quarter-end rings, additions, movements and decisions")
            await browser.close()
        assert not errors, errors
    finally:
        server.shutdown()


asyncio.run(main())
