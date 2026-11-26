import { guardFeatureRoute } from "@/lib/feature-provider";
import { PageHeading } from "@/components/PageHeading";
import { createFileRoute } from "@tanstack/react-router";
import { openapi } from "@/lib/openapi";
import { apiHead } from "@/lib/public-api";
export const Route = createFileRoute("/api-docs")({
  staticData: { sitemap: true },
  beforeLoad: () => guardFeatureRoute("public_api"),
  head: () =>
    apiHead(
      "Read API Documentation — Tech Radar",
      "Endpoints, authentication and pagination for the public technology radar API.",
    ),
  component: ApiDocs,
});
function ApiDocs() {
  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6 text-foreground" dir={"ltr"}>
      <PageHeading>{"Read API documentation"}</PageHeading>
      <p>
        {
          "Sanitized public data only. An optional read-scoped key raises the per-page limit from 100 to 500; default 25."
        }
      </p>
      <pre dir="ltr" className="overflow-auto rounded bg-muted p-4">
        Authorization: Bearer rk_…
      </pre>
      <p>
        {
          "Invalid, expired, or revoked keys return 401. Invalid parameters return 400. All endpoints support CORS and OPTIONS. Change (18 Nov 2026): responses and the CSV/JSON radar export are English only; the Arabic fields nameAr, descriptionAr and rationaleAr were removed. Change (24 Nov 2026): technologies and the export include license (empty when not set)."
        }
      </p>
      <section className="space-y-2 rounded-lg border border-border p-4">
        <h2 className="font-semibold">{"Embed widget"}</h2>
        <p>{"/embed may be framed by any site; all other paths remain protected."}</p>
        <code dir="ltr" className="block break-all">
          /embed?theme=light&amp;size=600&amp;rings=adopt,trial&amp;quadrants=tools
        </code>
        <p>
          {
            "lang: en (English only; other values are ignored); theme: light/dark; size: 240–1600 pixels; rings and quadrants (or sections): comma-separated IDs."
          }
        </p>
        <code dir="ltr" className="block break-all">
          /embed?view=quadrant&amp;quadrant=tools · /embed?view=ring&amp;ring=adopt ·
          /embed?view=tech&amp;item=ID
        </code>
        <p>
          {
            "view: quadrant (one quadrant, with its technologies by ring), ring (one ring, by quadrant) or tech (a single technology card). Public radar data only."
          }
        </p>
      </section>
      <section className="space-y-2 rounded-lg border border-border p-4">
        <h2 className="font-semibold">{"Weekly summary job"}</h2>
        <code>POST /api/public/jobs/weekly-digest</code>
        <p>
          {
            "Requires cron authentication. Summarizes the last 7 days for opted-in accounts via notify_users, in-app only. No email. Admin-only preview and test; tests target only the current admin. Weekly scheduling is pending activation."
          }
        </p>
      </section>
      {Object.entries(openapi.paths).map(([path, entry]) => (
        <section key={path} className="space-y-3 rounded-lg border border-border p-4">
          <h2 className="font-mono font-semibold" dir="ltr">
            GET {path}
          </h2>
          <p>{entry.get.summary}</p>
          <pre dir="ltr" className="overflow-auto bg-muted p-3 text-sm">
            {JSON.stringify(entry.get, null, 2)}
          </pre>
        </section>
      ))}
      <a className="text-primary underline" href="/api/public/v1/openapi.json">
        {"Download OpenAPI"}
      </a>
    </div>
  );
}
