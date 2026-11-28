import { expect, test } from "bun:test";
import { lazy, Suspense } from "react";
import { renderToReadableStream } from "react-dom/server";

// Same lazy boundary as CustomHomeBlock: the server waits for the markdown chunk, so the first
// HTML a visitor gets already holds the formatted text (no plain-text fallback in the page).
const HomeRichText = lazy(() => import("./HomeRichText"));

async function serverHtml(text: string) {
  const stream = await renderToReadableStream(
    <Suspense fallback={<p>fallback</p>}>
      <HomeRichText text={text} />
    </Suspense>,
  );
  await stream.allReady;
  return new Response(stream).text();
}

test("home text block renders formatted markdown on the server through the lazy boundary", async () => {
  const html = await serverHtml(
    "**Bold** and *soft* with [docs](https://example.com/x) and [bad](javascript:alert(1))\n\n# Not a heading",
  );
  expect(html).not.toContain("fallback");
  expect(html).toContain("<strong>Bold</strong>");
  expect(html).toContain("<em>soft</em>");
  expect(html).toContain(
    '<a href="https://example.com/x" rel="noopener noreferrer" class="underline">docs</a>',
  );
  // Unsafe links and disallowed elements keep their text only.
  expect(html).not.toContain("javascript:");
  expect(html).toContain("<span>bad</span>");
  expect(html).not.toContain("<h1");
  expect(html).toContain("Not a heading");
}, 30_000);
