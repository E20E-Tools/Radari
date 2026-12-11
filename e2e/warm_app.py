"""Warms a freshly started local dev server before a browser suite runs.

On a cold Vite dev server the first browser visit compiles the client and can make Vite bundle a
newly found dependency and reload the page ("optimized dependencies changed. reloading"). Suites
that time their first page then fail: the sign-in form not ready in 45 s, a redirect not seen in
10 s, or "Failed to fetch dynamically imported module" (CI, 11 Dec 2026). Visiting the main pages
once here, with generous waits, lets that settle before any check is timed.

Every request that is not to the local app is aborted, so nothing leaves the machine. The warm-up
never fails a run: it only prints what it saw, and the suite's own checks decide.
Usage: python3 e2e/warm_app.py  (E2E_APP_URL names the app, default http://localhost:8091;
E2E_WARM_PATHS lists the pages to visit, comma-separated, default /auth,/,/manage)
"""

import asyncio
import os
import time
from urllib.parse import urlparse

from playwright.async_api import async_playwright

APP = os.environ.get("E2E_APP_URL", "http://localhost:8091").rstrip("/")
LOCAL_HOSTS = {"localhost", "127.0.0.1", "[::1]"}
# Sign-in first (every suite starts there), then the public radar and a protected page, so the
# shared client code and the largest route chunks are compiled before the suite begins.
PATHS = [p for p in os.environ.get("E2E_WARM_PATHS", "/auth,/,/manage").split(",") if p]


async def main() -> None:
    started = time.monotonic()
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page()

        async def only_local(route):
            host = urlparse(route.request.url).hostname or ""
            if host in LOCAL_HOSTS:
                await route.continue_()
            else:
                await route.abort()

        await page.route("**/*", only_local)
        for path in PATHS:
            try:
                await page.goto(APP + path, wait_until="domcontentloaded", timeout=240_000)
                await page.wait_for_load_state("networkidle", timeout=120_000)
            except Exception as e:  # noqa: BLE001 - warm-up only reports
                print(f"warm-up: {path} did not settle ({type(e).__name__})", flush=True)
        # A dependency bundled during the visits above reloads the page; load sign-in once more so
        # the suite starts on the settled bundle.
        try:
            await page.goto(APP + "/auth", wait_until="domcontentloaded", timeout=120_000)
            await page.get_by_label("Email").wait_for(timeout=120_000)
            status = "sign-in form ready"
        except Exception as e:  # noqa: BLE001
            status = f"sign-in form not seen ({type(e).__name__})"
        await browser.close()
    print(f"warm-up: {status} after {time.monotonic() - started:.0f} s", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
