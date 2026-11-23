import { expect, test } from "bun:test";
import { portableSnapshot } from "./portable-snapshot";

test("drops only the PostgreSQL 17 setting and privilege", () => {
  const sql = [
    "SET statement_timeout = 0;",
    "SET transaction_timeout = 0;",
    "GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.t TO anon;",
    "GRANT MAINTAIN ON TABLE public.t TO anon;",
    "REVOKE ALL ON TABLE public.t FROM anon;",
    "GRANT SELECT ON TABLE public.t TO authenticated;",
  ].join("\n");
  expect(portableSnapshot(sql)).toBe(
    [
      "SET statement_timeout = 0;",
      "GRANT SELECT,REFERENCES,TRIGGER ON TABLE public.t TO anon;",
      "REVOKE ALL ON TABLE public.t FROM anon;",
      "GRANT SELECT ON TABLE public.t TO authenticated;",
    ].join("\n"),
  );
});
