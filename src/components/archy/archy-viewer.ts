/** Browser-only lazy loader; a resolved custom element survives component remounts. */
export function loadViewer(): Promise<void> {
  if (customElements.get("model-viewer")) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let tag = document.querySelector<HTMLScriptElement>("script[data-archy-viewer]");
    const existing = !!tag;
    if (!tag) {
      tag = document.createElement("script");
      tag.type = "module";
      tag.src = ["/archy", "model-viewer.min.js"].join("/");
      tag.dataset["archyViewer"] = "loading";
      const nonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce;
      if (nonce) tag.nonce = nonce;
    }
    const script = tag;
    const cleanup = () => {
      script.removeEventListener("load", loaded);
      script.removeEventListener("error", failed);
    };
    const loaded = () => {
      cleanup();
      script.dataset["archyViewer"] = "loaded";
      resolve();
    };
    const failed = () => {
      cleanup();
      script.dataset["archyViewer"] = "failed";
      reject(new Error("3D viewer could not load"));
    };
    if (script.dataset["archyViewer"] === "failed") {
      failed();
      return;
    }
    if (script.dataset["archyViewer"] === "loaded" || customElements.get("model-viewer")) {
      loaded();
      return;
    }
    script.addEventListener("load", loaded, { once: true });
    script.addEventListener("error", failed, { once: true });
    if (!existing) document.head.appendChild(script);
  });
}
