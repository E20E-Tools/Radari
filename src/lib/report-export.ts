import type { ReportTable } from "./report-data";
import {
  safeSpreadsheetCell,
  serializeReport,
  type TextReportFormat,
} from "./report-serialization";

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function exportTextReport(
  tables: ReportTable[],
  format: TextReportFormat,
  title: string,
  filename: string,
) {
  const { content, mime } = serializeReport(tables, format, title);
  download(new Blob([content], { type: mime }), `${filename}.${format}`);
}

export async function exportExcel(tables: ReportTable[], filename: string) {
  const mod = await import("xlsx");
  const XLSX = (mod.default ?? mod) as typeof import("xlsx");
  const workbook = XLSX.utils.book_new();
  for (const table of tables) {
    const sheet = XLSX.utils.aoa_to_sheet(
      [table.headers, ...table.rows].map((row) => row.map(safeSpreadsheetCell)),
    );
    sheet["!cols"] = table.headers.map(() => ({ wch: 24 }));
    XLSX.utils.book_append_sheet(
      workbook,
      sheet,
      table.name === "History" ? "Technology history" : table.name,
    );
  }
  const output = XLSX.write(workbook, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  download(
    new Blob([output], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `${filename}.xlsx`,
  );
}

export async function exportWord(
  title: string,
  tables: ReportTable[],
  root: HTMLElement,
  filename: string,
) {
  const d = await import("docx");
  const { toPng } = await import("html-to-image");
  await document.fonts.ready;
  const children: (InstanceType<typeof d.Paragraph> | InstanceType<typeof d.Table>)[] = [
    new d.Paragraph({ heading: d.HeadingLevel.HEADING_1, children: [new d.TextRun(title)] }),
    new d.Paragraph({ children: [new d.TextRun(new Date().toLocaleDateString("en-GB"))] }),
  ];
  for (const element of root.querySelectorAll<HTMLElement>("[data-report-visual]")) {
    let image: string;
    let dimensions = element.getBoundingClientRect();
    const svg =
      element.dataset["reportVisual"] === "Current radar" ? element.querySelector("svg") : null;
    if (svg) {
      const clone = svg.cloneNode(true) as SVGSVGElement;
      const sourceNodes = [svg, ...svg.querySelectorAll("*")];
      const cloneNodes = [clone, ...clone.querySelectorAll("*")];
      sourceNodes.forEach((node, i) => {
        const target = cloneNodes[i] as SVGElement;
        const computed = getComputedStyle(node);
        for (const property of [
          "fill",
          "stroke",
          "stroke-width",
          "font-family",
          "font-size",
          "font-weight",
          "letter-spacing",
          "opacity",
        ]) {
          target.style.setProperty(property, computed.getPropertyValue(property));
        }
      });
      clone.querySelectorAll(".radar-animation").forEach((node) => node.remove());
      const bounds = svg.getBBox();
      const box = svg.viewBox.baseVal;
      const x = Math.min(box.x, bounds.x - 12),
        y = Math.min(box.y, bounds.y - 12);
      const w = Math.max(box.x + box.width, bounds.x + bounds.width + 12) - x;
      const h = Math.max(box.y + box.height, bounds.y + bounds.height + 12) - y;
      clone.setAttribute("viewBox", `${x} ${y} ${w} ${h}`);
      clone.setAttribute("width", String(w * 2));
      clone.setAttribute("height", String(h * 2));
      clone.style.width = `${w * 2}px`;
      clone.style.height = `${h * 2}px`;
      const url = URL.createObjectURL(
        new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" }),
      );
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(w * 2);
        canvas.height = Math.ceil(h * 2);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Could not prepare report chart");
        ctx.fillStyle = getComputedStyle(element).backgroundColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        image = canvas.toDataURL("image/png");
        dimensions = { ...dimensions, width: w, height: h };
      } finally {
        URL.revokeObjectURL(url);
      }
    } else {
      image = await toPng(element, {
        pixelRatio: 2,
        skipFonts: true,
        filter: (node) =>
          !(
            node instanceof Element &&
            (node.classList.contains("radar-animation") ||
              node.classList.contains("report-export-hide"))
          ),
      });
    }
    const width = 600;
    children.push(
      new d.Paragraph({
        heading: d.HeadingLevel.HEADING_2,
        children: [new d.TextRun(element.dataset["reportVisual"] ?? "Chart")],
      }),
      new d.Paragraph({
        children: [
          new d.ImageRun({
            type: "png",
            data: image.split(",")[1] ?? "",
            transformation: { width, height: (width * dimensions.height) / dimensions.width },
            altText: {
              title: "Radar report chart",
              description: "Saved radar colours and plotted technologies",
              name: "Report chart",
            },
          }),
        ],
      }),
    );
  }
  for (const table of tables) {
    const widths = table.headers.map(() => Math.floor(9026 / table.headers.length));
    widths[0] = 9026 - widths.slice(1).reduce((a, b) => a + b, 0);
    children.push(
      new d.Paragraph({ heading: d.HeadingLevel.HEADING_2, children: [new d.TextRun(table.name)] }),
      new d.Table({
        width: { size: 9026, type: d.WidthType.DXA },
        columnWidths: widths,
        rows: [table.headers, ...table.rows].map(
          (row, index) =>
            new d.TableRow({
              tableHeader: index === 0,
              children: row.map(
                (value, col) =>
                  new d.TableCell({
                    width: { size: widths[col] ?? 1000, type: d.WidthType.DXA },
                    margins: { top: 80, bottom: 80, left: 100, right: 100 },
                    children: [
                      new d.Paragraph({
                        children: [
                          new d.TextRun({ text: String(value), bold: index === 0, size: 18 }),
                        ],
                      }),
                    ],
                  }),
              ),
            }),
        ),
      }),
    );
  }
  const wordDocument = new d.Document({
    styles: { default: { document: { run: { font: "Arial", size: 22 } } } },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 },
          },
        },
        children,
      },
    ],
  });
  download(await d.Packer.toBlob(wordDocument), `${filename}.docx`);
}
