// Default unit tests never reach an application or provider, including localhost.
globalThis.fetch = (() => {
  throw new Error("Network disabled in unit tests; use an explicitly isolated integration runner.");
}) as typeof fetch;
