import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

for (const role of ["admin", "editor"]) {
  for (const operation of ["insert", "update", "delete"]) {
    test(`R02 ${role} cannot directly ${operation} radar_items`, async () => {
      if (!isDisposableDatabase(process.env)) throw new Error("Disposable database required");
      const id = "56565656-5656-4656-8656-565656565656";
      const mutation =
        operation === "insert"
          ? "insert into public.radar_items(id,data) values('r02-forged','{}')"
          : operation === "update"
            ? "update public.radar_items set sort=999"
            : "delete from public.radar_items";
      const p = Bun.spawn(
        [
          "psql",
          "-v",
          "ON_ERROR_STOP=1",
          "-At",
          "-c",
          `begin; insert into auth.users(id,email) values('${id}','r02@example.invalid'); update public.user_roles set role='${role}' where user_id='${id}'; set local role authenticated; set local request.jwt.claims='{"sub":"${id}","role":"authenticated","aal":"aal2"}'; ${mutation}; rollback;`,
        ],
        { stdout: "pipe", stderr: "pipe" },
      );
      const [error, code] = await Promise.all([new Response(p.stderr).text(), p.exited]);
      expect(code).not.toBe(0);
      expect(error).toContain("permission denied for table radar_items");
    });
  }
}
