"""Desktop Settings navigation and persistence against a disposable local database."""

import asyncio
import re
import sys
from pathlib import Path

from playwright.async_api import async_playwright, expect

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e/security"))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e/flows"))
from fixtures import APP, FakeBackend, USERS, literal, seed_users, sql
from adopt_flow import sign_in

expect.set_options(timeout=45000)


async def check_admin(page, backend, original):
    await page.goto(APP + "/manage", wait_until="domcontentloaded")
    directory = page.get_by_role("navigation", name="Settings directory")
    await expect(directory.get_by_role("heading", level=2)).to_have_count(6)
    for name in ("Users, teams & permissions", "Requests & committee"):
        await expect(directory.get_by_role("link", name=name)).to_have_count(1)
    await expect(page.get_by_role("navigation", name="Settings sections")).to_be_hidden()
    overview = page.locator("details").filter(has_text="Operational overview")
    await expect(overview).to_be_attached()
    assert await overview.get_attribute("open") is None
    await expect(page.locator("html")).to_have_attribute("lang", "en")
    await expect(page.locator("html")).to_have_attribute("dir", "ltr")

    search = page.get_by_role("combobox", name="Search all settings")
    heading = page.locator("#look-brand").get_by_role("heading")

    async def choose_logo():
        await search.fill("logo")
        result = page.get_by_role("option", name=re.compile("Site name and logo"))
        await expect(result).to_have_count(1)
        for _ in range(15):
            if await result.get_attribute("aria-selected") == "true":
                break
            await search.press("ArrowDown")
        await expect(result).to_have_attribute("aria-selected", "true")
        await search.press("Enter")
        await expect(page).to_have_url(re.compile(r"section=site-look&tab=identity#look-brand$"))
        await expect(heading).to_be_focused()

    appearance_module = "**/AppearanceSections.tsx*"

    async def delay_section(route):
        # Reproduce a cold lazy load that outlasts the former three-second focus window.
        await asyncio.sleep(3.5)
        await route.continue_()

    await page.route(appearance_module, delay_section)
    await choose_logo()
    await page.unroute(appearance_module, delay_section)
    await choose_logo()
    title = page.get_by_role("textbox", name="Name (English)", exact=True)
    await title.fill(original + " draft")
    await expect(page.get_by_role("region", name="Unsaved changes")).to_be_visible()
    await expect(title).to_be_focused()
    await page.get_by_role("button", name="Discard", exact=True).click()
    await expect(title).to_have_value(original)

    await page.goto(APP + "/manage?section=ai", wait_until="domcontentloaded")
    await expect(page.locator("#manage-section")).to_have_attribute("aria-label", "AI")
    await page.go_back(wait_until="domcontentloaded")
    await expect(page).to_have_url(re.compile(r"section=site-look&tab=identity"))

    # The old Users and Permissions URLs still lead to the merged section.
    for _ in range(2):
        await page.goto(APP + "/manage?section=users", wait_until="domcontentloaded")
        await expect(page.get_by_role("heading", name="Users, teams & permissions")).to_be_visible()
        await expect(page.get_by_role("button", name="Edit groups for").first).to_be_visible()
        await page.goto(APP + "/manage?section=permissions&tab=matrix", wait_until="domcontentloaded")
        await expect(page).to_have_url(re.compile(r"section=users&tab=matrix"))
        await expect(page.get_by_role("tab", name="Permission matrix")).to_have_attribute("aria-selected", "true")
        await expect(page.locator("#manage-section select").first).to_be_visible()
        assert not await page.evaluate("document.documentElement.scrollWidth > innerWidth + 1")

    await page.goto(APP + "/manage?section=branding#look-brand", wait_until="domcontentloaded")
    await expect(page).to_have_url(re.compile(r"section=site-look&tab=identity(?:#look-brand)?$"))
    await expect(title).to_have_value(original)
    bar = page.get_by_role("region", name="Unsaved changes")
    await expect(bar).to_be_hidden()
    await title.fill(original + " draft")
    await expect(bar).to_have_count(1)
    await expect(bar.get_by_role("button", name="Save", exact=True)).to_have_count(1)
    await bar.get_by_role("button", name="Review changes", exact=True).click()
    review = page.get_by_role("dialog", name="Review settings changes")
    await expect(review).to_contain_text(original + " draft")
    await expect(review).to_contain_text("Previously saved")
    await review.get_by_role("button", name="Undo Site name", exact=True).click()
    await expect(review).to_be_hidden()
    await expect(title).to_have_value(original)
    await title.fill(original + " discard")
    await bar.get_by_role("button", name="Discard", exact=True).click()
    await expect(bar).to_be_hidden()
    await expect(title).to_have_value(original)

    await title.fill(original + " leave")
    ai_link = page.get_by_role("navigation", name="Settings sections").get_by_role("link", name="AI", exact=True)
    dialog = page.get_by_role("alertdialog")
    await ai_link.click()
    await dialog.get_by_role("button", name="Cancel", exact=True).click()
    await expect(title).to_have_value(original + " leave")
    await ai_link.click()
    await dialog.get_by_role("button", name="Leave without saving").click()
    await expect(page).to_have_url(re.compile(r"section=ai(?:&|$)"))
    await expect(bar).to_be_hidden()

    await page.goto(APP + "/manage?section=branding#look-brand", wait_until="domcontentloaded")
    await expect(title).to_have_value(original)
    for value in (original + "  saved", original):
        log_offset = len(backend.log)
        await title.fill(value)
        await bar.get_by_role("button", name="Save", exact=True).click()
        result_status = page.locator('p.sr-only[role="status"]')
        await expect(result_status).to_have_text(re.compile(r"^(?:Saved|Not saved):"))
        result_text = await result_status.text_content()
        assert result_text == "Saved: Site look.", (
            result_text,
            await page.locator("[data-sonner-toast]").all_text_contents(),
            [entry for entry in backend.log[log_offset:] if "radar_config" in entry[1] or entry[0] == "ERROR"],
        )
        await expect(bar).to_be_hidden()
        await page.reload(wait_until="domcontentloaded")
        await expect(title).to_have_value(value)
        await expect(bar).to_be_hidden()


async def main():
    seed_users()
    before = sql("select value from public.radar_config where key='settings'")
    backend = FakeBackend()
    server = backend.serve()
    errors = []

    async def open_as(browser, role):
        context = await browser.new_context(viewport={"width": 1440, "height": 1000})
        context.set_default_timeout(90000)
        await context.route("**/*", backend.handle)

        async def ws_route(ws):
            if ws.url.startswith(APP.replace("http", "ws")):
                ws.connect_to_server()
            else:
                await ws.close()

        await context.route_web_socket("**/*", ws_route)
        page = await context.new_page()
        page.on("pageerror", lambda error: errors.append(f"{role}: {error}"))
        page.on("console", lambda msg: errors.append(f"{role}: {msg.text}") if
                msg.type == "error" and "Maximum update depth" in msg.text else None)
        await sign_in(page, USERS[role])
        return context, page

    try:
        async with async_playwright() as playwright:
            browser = await playwright.chromium.launch()
            context, page = await open_as(browser, "admin")
            await check_admin(page, backend, before["title"])
            await context.close()
            for role in ("viewer", "editor"):
                context, page = await open_as(browser, role)
                for section in ("users", "branding", "appearance"):
                    await page.goto(f"{APP}/manage?section={section}", wait_until="domcontentloaded")
                    await expect(page.get_by_text("Loading your settings…", exact=True)).to_be_hidden()
                    await expect(page.locator('[data-settings-style] h1')).to_be_visible()
                    await expect(page.locator("#manage-section input, #manage-section select, #manage-section textarea, #manage-section [role=switch]")).to_have_count(0)
                await context.close()
            await browser.close()
        saved_title = sql("select value->>'title' from public.radar_config where key='settings'")
        assert saved_title == before["title"], saved_title
        assert not errors, errors
        print("PASS desktop Settings: search and focus, legacy URLs, discard, leave guard, save and restore after reload, role guards")
    finally:
        server.shutdown()


asyncio.run(main())
