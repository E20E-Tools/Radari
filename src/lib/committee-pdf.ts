import { ownedBrandFile } from "./brand-logo";
import type { MomDocument } from "./committee";

/** Renders the MoM document model to a PDF in the browser. Libraries load on demand (never during SSR). */
/** Same-origin /brand/ logos are fetched and inlined; legacy data URIs pass through. */
async function logoDataUri(logo?: string | null): Promise<string | null> {
  if (!logo) return null;
  if (/^data:image\/(png|jpe?g);base64,/.test(logo)) return logo;
  if (!ownedBrandFile(logo) || typeof window === "undefined") return null;
  try {
    const res = await fetch(logo, { signal: AbortSignal.timeout(10_000) });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !/^image\/(png|jpeg)$/.test(type)) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(typeof r.result === "string" ? r.result : null);
      r.onerror = () => resolve(null);
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function renderMomPdf(doc: MomDocument, logoSetting?: string | null) {
  const logo = await logoDataUri(logoSetting);
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  const W = pdf.internal.pageSize.getWidth();
  const M = 40;
  let y = M;
  if (logo && /^data:image\/(png|jpe?g);base64,/.test(logo)) {
    try {
      pdf.addImage(logo, logo.includes("png") ? "PNG" : "JPEG", M, y, 36, 36);
    } catch {
      /* logo is optional */
    }
  }
  pdf.setFont("helvetica", "bold").setFontSize(10).setTextColor(90);
  pdf.text(doc.siteName, logo ? M + 46 : M, y + 14);
  pdf.setFont("helvetica", "normal").text("Minutes of Meeting", logo ? M + 46 : M, y + 28);
  if (doc.draft) {
    pdf.setFont("helvetica", "bold").setTextColor(180, 30, 30).setFontSize(14);
    pdf.text("DRAFT", W - M, y + 20, { align: "right" });
  }
  y += 56;
  pdf.setTextColor(20).setFont("helvetica", "bold").setFontSize(16);
  const titleLines = pdf.splitTextToSize(doc.title, W - 2 * M) as string[];
  pdf.text(titleLines, M, y);
  y += titleLines.length * 18 + 4;
  pdf.setFont("helvetica", "normal").setFontSize(10);
  for (const [k, v] of [
    ["Date", doc.date],
    ["Location", doc.location],
    ["Period", doc.period],
  ] as const) {
    pdf.setFont("helvetica", "bold").text(`${k}:`, M, y);
    pdf.setFont("helvetica", "normal").text(v, M + 60, y);
    y += 14;
  }
  const section = (title: string) => {
    y += 10;
    if (y > pdf.internal.pageSize.getHeight() - 80) {
      pdf.addPage();
      y = M;
    }
    pdf.setFont("helvetica", "bold").setFontSize(12).text(title, M, y);
    pdf.setFont("helvetica", "normal").setFontSize(10);
    y += 14;
  };
  const para = (text: string) => {
    const lines = pdf.splitTextToSize(text, W - 2 * M) as string[];
    pdf.text(lines, M, y);
    y += lines.length * 13;
  };
  const table = (head: string[], body: string[][]) => {
    autoTable(pdf, {
      startY: y,
      head: [head],
      body: body.length ? body : [head.map((_, i) => (i === 0 ? "None" : ""))],
      margin: { left: M, right: M },
      styles: { fontSize: 9, cellPadding: 4 },
      headStyles: { fillColor: [16, 120, 90] },
    });
    y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  };
  section("Attendees");
  para(`Present: ${doc.present.join(", ") || "—"}`);
  para(`Absent: ${doc.absent.join(", ") || "—"}`);
  section("Agenda");
  para(doc.agenda.join("\n") || "—");
  section("Decisions");
  table(
    ["Technology", "Decision", "Ring", "Rationale", "Applied"],
    doc.decisions.map((d) => [d.technology, d.decision, d.rings, d.rationale, d.applied]),
  );
  section("Action items");
  table(
    ["Action", "Owner", "Due date", "Status"],
    doc.actions.map((a) => [a.action, a.owner, a.due, a.status]),
  );
  section("Summary");
  para(doc.summary || "—");
  return pdf;
}

export async function momPdfBase64(doc: MomDocument, logo?: string | null) {
  const pdf = await renderMomPdf(doc, logo);
  const uri = pdf.output("datauristring");
  return uri.slice(uri.indexOf(",") + 1);
}
