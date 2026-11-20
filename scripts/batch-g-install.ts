/** Installs Batch G parts 1-3 (and Batch F with its prerequisites) into the disposable database (tests only). */
import { installBatchF, psql } from "./batch-f-install";

export { psql };

const TAGS = ["batch_g_committee_part1", "batch_g_committee_part2", "batch_g_committee_part3"];

export async function installBatchG(prepare?: () => Promise<unknown>) {
  await installBatchF();
  await prepare?.();
  for (const tag of TAGS) {
    const applied = [...new Bun.Glob(`drizzle/migrations/*_${tag}.sql`).scanSync(".")][0];
    const pending = `supabase/pending/${tag}.sql`;
    const file = applied ?? ((await Bun.file(pending).exists()) ? pending : undefined);
    if (!file) throw new Error(`${tag} migration missing`);
    await psql("", file);
  }
}
