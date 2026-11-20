// Own the launch environment; never inherit hosted credentials or Bun's .env loading.
const env: Record<string, string> = {};
for (const key of ["PATH", "HOME", "TMPDIR", "LANG"]) {
  const value = process.env[key];
  if (value) env[key] = value;
}
const child = Bun.spawn(
  ["bun", "--no-env-file", "scripts/db-test.ts", "scripts/r23-local.ingestion.test.ts"],
  { env, stdout: "inherit", stderr: "inherit" },
);
process.exit(await child.exited);
