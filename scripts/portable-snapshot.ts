/**
 * Makes a pg_dump schema snapshot from PostgreSQL 17 load on PostgreSQL 16: drops the
 * `transaction_timeout` session setting and the MAINTAIN table privilege (both new in 17).
 * Nothing else changes; a GRANT that only listed MAINTAIN is removed entirely.
 */
export function portableSnapshot(sql: string): string {
  return sql
    .split("\n")
    .flatMap((line) => {
      if (/^SET transaction_timeout\b/.test(line)) return [];
      const grant = /^(GRANT|REVOKE) ([A-Z,]+) ON /.exec(line);
      if (!grant || !grant[2]!.split(",").includes("MAINTAIN")) return [line];
      const kept = grant[2]!.split(",").filter((p) => p !== "MAINTAIN");
      if (!kept.length) return [];
      return [line.replace(grant[2]!, kept.join(","))];
    })
    .join("\n");
}
