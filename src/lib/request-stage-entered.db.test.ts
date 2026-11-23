import { describe, expect, test } from "bun:test";
import { stageEnteredAt, trackStage } from "./request-sla";

// 0142: the SQL stage start used to backfill open requests matches the client's stageEnteredAt.
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
const OWNER = "e8100000-0000-4000-8000-000000000001";
const cases = [
  { id: "e8000000-0000-4000-8000-000000000001", conversation: [] },
  {
    id: "e8000000-0000-4000-8000-000000000002",
    conversation: [
      { author: "admin", action: "comment", message: "Looking", date: "2026-11-03T08:00:00.000Z" },
    ],
  },
  {
    id: "e8000000-0000-4000-8000-000000000003",
    conversation: [
      { author: "admin", action: "comment", message: "Looking", date: "2026-11-03T08:00:00.000Z" },
      {
        author: "admin",
        action: "comment",
        message: "Sent to committee: please decide",
        date: "2026-11-05T09:00:00.000Z",
      },
    ],
  },
];
const created = "2026-11-01T07:00:00.000Z";

describe.skipIf(!isolated)("stage start for the backfill", () => {
  test("SQL matches stageEnteredAt", async () => {
    const rows = cases
      .map(
        (c) =>
          `('${c.id}','${OWNER}','add','pending','{"name":"S"}','triage','${JSON.stringify(c.conversation)}'::jsonb,'${created}')`,
      )
      .join(",");
    const SQL = `BEGIN;
INSERT INTO auth.users(id,email) VALUES ('${OWNER}','stage-owner@example.invalid') ON CONFLICT (id) DO NOTHING;
INSERT INTO public.technology_requests(id,user_id,kind,status,payload,stage,conversation,created_at) VALUES ${rows};
SELECT id || '|' || public.request_track_stage(r) || '|' || to_char(public.request_stage_entered_at(r) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.technology_requests r WHERE id::text LIKE 'e8000000-%' ORDER BY id;
ROLLBACK;`;
    const p = Bun.spawn(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    p.stdin.write(SQL);
    p.stdin.end();
    const [out, err] = await Promise.all([
      new Response(p.stdout).text(),
      new Response(p.stderr).text(),
      p.exited,
    ]);
    expect(err).not.toContain("ERROR");
    for (const c of cases) {
      const r = {
        status: "pending",
        created_at: created,
        updated_at: created,
        conversation: c.conversation,
        published_at: null,
        decided_at: null,
        committee_outcome: null,
      } as unknown as Parameters<typeof trackStage>[0];
      expect(out).toContain(
        `${c.id}|${trackStage(r)}|${new Date(stageEnteredAt(r)).toISOString()}`,
      );
    }
  });
});
