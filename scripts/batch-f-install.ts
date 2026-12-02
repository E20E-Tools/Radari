/** Installs Batch F and its prerequisites into the disposable database (tests only). */
export async function psql(body: string, file?: string) {
  // SQL goes in on stdin: Windows passes command-line arguments in its ANSI code page (Arabic and
  // em dashes arrive broken) and caps their length at 32K characters (2 Dec 2026).
  const p = Bun.spawn(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-f", file ?? "-"], {
    stdin: file ? "ignore" : new Blob([body]),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  if (code) throw new Error(err);
  return out.trim().split(/\r?\n/).at(-1) ?? "";
}

export async function installBatchF() {
  for (const name of [
    "0088_technology_policy",
    "0098_request_committee_outcome",
    "0099_perm_foundation",
    "0100_perm_user_groups",
    "0101_perm_groups_matrix",
    "0107_evaluation_reminder",
  ])
    await psql("", `drizzle/migrations/${name}.sql`);
  for (const tag of ["batch_f_requests_teams", "batch_f_committee_notice"]) {
    const pending = `supabase/pending/${tag}.sql`;
    const applied = [...new Bun.Glob(`drizzle/migrations/*_${tag}.sql`).scanSync(".")][0];
    const file = applied ?? ((await Bun.file(pending).exists()) ? pending : undefined);
    if (!file) throw new Error(`${tag} migration missing`);
    await psql("", file);
  }
}
