import { describe, expect, test } from "bun:test";
import { checkDocsUrl, fetchDocsPage, findTechnology, htmlToText, pageTitle } from "./docs-fetch";

const publicDns = async () => ["93.184.216.34"];
const page = (body: string, type = "text/html; charset=utf-8", status = 200, location?: string) =>
  new Response(status >= 300 && status < 400 ? null : body, {
    status,
    headers: { "content-type": type, ...(location ? { location } : {}) },
  });

describe("documentation links", () => {
  test("only plain public https addresses are accepted", () => {
    expect(checkDocsUrl("https://kubernetes.io/docs/")).not.toBeNull();
    for (const bad of [
      "http://kubernetes.io",
      "https://user:pw@kubernetes.io",
      "https://kubernetes.io:8443/",
      "https://127.0.0.1/",
      "https://[::1]/",
      "https://localhost/",
      "javascript:alert(1)",
    ])
      expect(checkDocsUrl(bad)).toBeNull();
  });

  test("a host that resolves to a private address is refused before any request", async () => {
    let fetched = false;
    const r = await fetchDocsPage("https://docs.internal.example/", {
      resolve: async () => ["10.0.0.5"],
      doFetch: (async () => ((fetched = true), page("x"))) as unknown as typeof fetch,
    });
    expect(r).toEqual({ ok: false, error: "not_public" });
    expect(fetched).toBe(false);
  });

  test("same-site redirects are followed (re-checked); other sites are not", async () => {
    const seen: string[] = [];
    const ok = await fetchDocsPage("https://kubernetes.io/docs", {
      resolve: publicDns,
      doFetch: (async (u: string) => {
        seen.push(u);
        return u.endsWith("/docs")
          ? page("", "text/html", 301, "https://www.kubernetes.io/docs/home/")
          : page("<title>Docs</title><p>Hello</p>");
      }) as unknown as typeof fetch,
    });
    expect(ok).toMatchObject({
      ok: true,
      url: "https://www.kubernetes.io/docs/home/",
      title: "Docs",
    });
    expect(seen).toHaveLength(2);
    const away = await fetchDocsPage("https://kubernetes.io/docs", {
      resolve: publicDns,
      doFetch: (async () =>
        page("", "text/html", 302, "https://evil.example/")) as unknown as typeof fetch,
    });
    expect(away).toEqual({ ok: false, error: "redirect_elsewhere" });
  });

  test("non-text pages and oversized pages are refused", async () => {
    const pdf = await fetchDocsPage("https://a.example/x.pdf", {
      resolve: publicDns,
      doFetch: (async () => page("%PDF", "application/pdf")) as unknown as typeof fetch,
    });
    expect(pdf).toEqual({ ok: false, error: "not_text" });
    const big = await fetchDocsPage("https://a.example/", {
      resolve: publicDns,
      doFetch: (async () => page("x".repeat(700_000))) as unknown as typeof fetch,
    });
    expect(big).toEqual({ ok: false, error: "too_large" });
  });
});

describe("page text", () => {
  test("scripts, styles and navigation are removed; entities decoded", () => {
    const t = htmlToText(
      "<head><title>T</title></head><nav>Menu</nav><script>steal()</script><style>p{}</style>" +
        "<h1>Install</h1><p>Use &lt;kubectl&gt; &amp; helm</p><ul><li>One</li><li>Two</li></ul>",
    );
    expect(t).not.toContain("steal");
    expect(t).not.toContain("Menu");
    expect(t).toContain("Install");
    expect(t).toContain("Use <kubectl> & helm");
    expect(t).toContain("- One");
    expect(pageTitle("<title> Kubernetes &amp; you </title>")).toBe("Kubernetes & you");
  });

  test("the technology is taken from the question, longest name first", () => {
    const items = [
      { id: "java", name: "Java" },
      { id: "javascript", name: "JavaScript" },
      { id: "k8s", name: "Kubernetes" },
    ];
    expect(findTechnology("What's new in JavaScript?", items)?.id).toBe("javascript");
    expect(findTechnology("latest kubernetes release", items)?.id).toBe("k8s");
    expect(findTechnology("hello", items)).toBeUndefined();
  });
});
