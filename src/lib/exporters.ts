// Turns one ExportDoc into Print, PDF, Excel or Word. Each library is imported on demand inside its
// own branch, so none of them is downloaded until someone actually exports in that format.
import type { Cell, ExportDoc, ExportFormat, ExportTable } from "./export-types";
import type { Cell as XlsxCell, FileContent, Row as XlsxRow, Sheet as XlsxSheet } from "write-excel-file/browser";

export const EXPORT_FOOTER = "RAHA · research demonstrator · not for clinical use";
const EXT: Record<Exclude<ExportFormat, "print">, string> = { pdf: "pdf", xlsx: "xlsx", docx: "docx" };

// ---------------------------------------------------------------- shared helpers
export function safeFileName(name: string) {
  const s = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-").replace(/-{2,}/g, "-").replace(/^[-_]+|[-_]+$/g, "").slice(0, 96);
  return s || "raha-export";
}

/** The name the file is saved under, e.g. "raha-caseload.pdf". Print produces no file. */
export function exportFileName(fileName: string, format: ExportFormat) {
  return format === "print" ? safeFileName(fileName) : `${safeFileName(fileName)}.${EXT[format]}`;
}

// XML 1.0 (xlsx, docx) forbids most control characters; strip them rather than produce a corrupt file.
const clean = (s: string) => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");

const NUM = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 4 });
export function cellText(v: Cell) {
  if (v == null) return "";
  if (typeof v === "number") return Number.isFinite(v) ? NUM.format(v) : String(v);
  return clean(v);
}

const hasRows = (t?: ExportTable): t is ExportTable => !!t && t.columns.length > 0;

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Some browsers start the download asynchronously; revoking at once can cancel it.
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ---------------------------------------------------------------- PDF text sanitiser
// jsPDF's built-in Helvetica only has WinAnsi glyphs. Anything outside it prints as garbage, so map
// typographic characters to ASCII, strip accents, and replace whatever is left with "?".
const PDF_MAP: Record<string, string> = {
  "\u2212": "-", "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "--", "\u2015": "--",
  "\u00B7": "-", "\u2022": "-", "\u2219": "-", "\u22C5": "-", "\u2027": "-",
  "\u2264": "<=", "\u2265": ">=", "\u2260": "!=", "\u2248": "~", "\u2243": "~", "\u223C": "~", "\u2261": "==",
  "\u2192": "->", "\u2190": "<-", "\u2194": "<->", "\u21D2": "=>", "\u21D0": "<=", "\u21D4": "<=>", "\u2191": "up", "\u2193": "down",
  "\u00D7": "x", "\u2715": "x", "\u00F7": "/", "\u2044": "/", "\u2215": "/",
  "\u201C": "\"", "\u201D": "\"", "\u201E": "\"", "\u201F": "\"", "\u00AB": "\"", "\u00BB": "\"", "\u2033": "\"",
  "\u2018": "'", "\u2019": "'", "\u201A": "'", "\u201B": "'", "\u2032": "'", "\u2039": "'", "\u203A": "'",
  "\u2026": "...", "\u00B1": "+/-", "\u2213": "-/+", "\u221A": "sqrt", "\u03A3": "Sum", "\u2211": "Sum", "\u220F": "Prod",
  "\u221E": "inf", "\u0394": "Delta", "\u03B4": "delta", "\u03B1": "alpha", "\u03B2": "beta", "\u03B3": "gamma",
  "\u03BC": "u", "\u00B5": "u", "\u03C3": "sigma", "\u03C7": "chi", "\u03BB": "lambda", "\u03C0": "pi", "\u03B8": "theta",
  "\u2713": "yes", "\u2714": "yes", "\u2717": "no", "\u2718": "no", "\u20B9": "Rs ", "\u20AC": "EUR ", "\u2122": "(TM)",
  "\u00A0": " ", "\u2007": " ", "\u2009": " ", "\u200A": " ", "\u202F": " ", "\u2002": " ", "\u2003": " ",
  "\u200B": "", "\u200C": "", "\u200D": "", "\u2060": "", "\uFEFF": "", "\u00AD": "",
  "\u00B2": "2", "\u00B3": "3", "\u00B9": "1", "\u00BC": "1/4", "\u00BD": "1/2", "\u00BE": "3/4",
};
for (let i = 0; i <= 9; i++) {
  PDF_MAP[String.fromCharCode(0x2080 + i)] = String(i); // subscripts
  if (i === 0 || i >= 4) PDF_MAP[String.fromCharCode(0x2070 + i)] = String(i); // superscripts (1-3 are Latin-1, above)
}
Object.assign(PDF_MAP, { "\u2071": "i", "\u207A": "+", "\u207B": "-", "\u208A": "+", "\u208B": "-", "\u2099": "n", "\u2093": "x", "\u1D62": "i" });

export function pdfText(input: string) {
  let out = "";
  for (const ch of clean(input).replace(/\t/g, "    ")) {
    if (ch in PDF_MAP) { out += PDF_MAP[ch]; continue; }
    const code = ch.codePointAt(0)!;
    if (code === 10 || (code >= 0x20 && code <= 0x7e)) { out += ch; continue; }
    // Latin-1 letters and signs are in WinAnsi and render as-is in Helvetica.
    if (code >= 0xa1 && code <= 0xff) { out += ch; continue; }
    const base = ch.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    out += base && [...base].every((c) => { const k = c.codePointAt(0)!; return (k >= 0x20 && k <= 0x7e) || (k >= 0xa1 && k <= 0xff); }) ? base : "?";
  }
  return out;
}

// ---------------------------------------------------------------- PDF
async function toPdf(doc: ExportDoc): Promise<Blob> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  type AutoTableOptions = Parameters<typeof autoTable>[1];
  const wide = doc.sections.some((s) => (s.table?.columns.length ?? 0) > 8);
  const pdf = new jsPDF({ unit: "pt", format: "a4", orientation: wide ? "landscape" : "portrait", compress: true });
  pdf.setProperties({ title: pdfText(doc.title), subject: pdfText(doc.subtitle ?? ""), creator: "RAHA" });

  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const M = 48;
  const FOOT = 64;
  const bottom = H - FOOT;
  const width = W - M * 2;
  let y = M;

  const ensure = (h: number) => { if (y + h > bottom) { pdf.addPage(); y = M; } };
  const write = (text: string, size: number, style: "normal" | "bold" | "italic", grey: number, after: number) => {
    pdf.setFont("helvetica", style);
    pdf.setFontSize(size);
    pdf.setTextColor(grey);
    const lh = size * 1.4;
    for (const line of pdf.splitTextToSize(pdfText(text), width) as string[]) {
      ensure(lh);
      pdf.text(line, M, y, { baseline: "top" });
      y += lh;
    }
    y += after;
  };
  const table = (opts: AutoTableOptions) => {
    autoTable(pdf, { startY: y, margin: { top: M, right: M, bottom: FOOT, left: M }, ...opts });
    y = ((pdf as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y) + 16;
  };
  const pairs = (rows: [string, Cell][], theme: "plain" | "grid") => table({
    theme,
    body: rows.map(([k, v]) => [pdfText(k), pdfText(cellText(v))]),
    styles: { font: "helvetica", fontSize: 9, cellPadding: theme === "plain" ? 2 : 4, textColor: 20, overflow: "linebreak", lineColor: 190, lineWidth: theme === "grid" ? 0.5 : 0, valign: "top" },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: Math.min(170, width * 0.32) } },
    rowPageBreak: "avoid",
  });

  write(doc.title, 18, "bold", 0, 4);
  if (doc.subtitle) write(doc.subtitle, 11, "normal", 70, 8);
  if (doc.meta?.length) pairs(doc.meta, "plain");
  else y += 8;

  for (const s of doc.sections) {
    ensure(64); // keep a heading with the start of its content
    write(s.heading, 13, "bold", 0, 2);
    pdf.setDrawColor(150);
    pdf.setLineWidth(0.75);
    pdf.line(M, y, W - M, y);
    y += 8;
    for (const p of s.paragraphs ?? []) write(p, 10, "normal", 30, 6);
    if (s.facts?.length) pairs(s.facts, "grid");
    if (hasRows(s.table)) {
      const t = s.table;
      if (t.caption) write(t.caption, 9, "italic", 70, 4);
      if (!t.rows.length) { write("No rows.", 10, "italic", 70, 8); continue; }
      const n = t.columns.length;
      table({
        theme: "grid",
        head: [t.columns.map((c) => pdfText(c))],
        body: t.rows.map((r) => t.columns.map((_, i) => {
          const v = r[i] ?? null;
          return typeof v === "number" ? { content: pdfText(cellText(v)), styles: { halign: "right" as const } } : pdfText(cellText(v));
        })),
        showHead: "everyPage",
        rowPageBreak: "auto",
        styles: { font: "helvetica", fontSize: n > 10 ? 7 : n > 6 ? 8 : 9, cellPadding: 4, textColor: 20, overflow: "linebreak", lineColor: 190, lineWidth: 0.5, valign: "top" },
        headStyles: { fillColor: 232, textColor: 0, fontStyle: "bold" },
      });
    }
  }

  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.setDrawColor(170);
    pdf.setLineWidth(0.5);
    pdf.line(M, H - 44, W - M, H - 44);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(80);
    pdf.text(pdfText(EXPORT_FOOTER), M, H - 32);
    pdf.text(`Page ${i} of ${pages}`, W - M, H - 32, { align: "right" });
  }
  return pdf.output("blob");
}

// ---------------------------------------------------------------- Excel
const XLSX_MAX = 32767;
const xText = (s: string) => { const c = clean(s); return c.length > XLSX_MAX ? c.slice(0, XLSX_MAX - 1) + "…" : c; };

export function sheetName(raw: string, taken: Set<string>) {
  let base = raw.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().replace(/^'+|'+$/g, "").trim();
  if (!base || /^history$/i.test(base)) base = "Sheet";
  base = base.slice(0, 31).trim();
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) {
    const suffix = ` (${n})`;
    name = base.slice(0, 31 - suffix.length).trim() + suffix;
  }
  taken.add(name.toLowerCase());
  return name;
}

async function toXlsx(doc: ExportDoc): Promise<Blob> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  type Style = { wrap?: boolean; fontWeight?: "bold"; fontSize?: number; bottomBorderStyle?: "thin" };
  const cell = (v: Cell, extra: Style = {}): XlsxCell => {
    if (v == null) return null;
    if (typeof v === "number") return Number.isFinite(v) ? { value: v, type: Number, ...extra } : { value: String(v), type: String, ...extra };
    return { value: xText(v), type: String, ...extra };
  };
  const bold = (v: string, size?: number): XlsxCell => cell(v, { fontWeight: "bold", ...(size ? { fontSize: size } : {}) });

  const taken = new Set<string>(["summary"]);
  const summary: XlsxRow[] = [[bold(doc.title, 14)]];
  if (doc.subtitle) summary.push([cell(doc.subtitle)]);
  summary.push([null]);
  for (const [k, v] of doc.meta ?? []) summary.push([bold(k), cell(v, { wrap: true })]);
  if (doc.meta?.length) summary.push([null]);

  const sheets: XlsxSheet<FileContent>[] = [];
  for (const s of doc.sections) {
    summary.push([bold(s.heading, 12)]);
    for (const p of s.paragraphs ?? []) summary.push([null, cell(p, { wrap: true })]);
    for (const [k, v] of s.facts ?? []) summary.push([bold(k), cell(v, { wrap: true })]);
    if (hasRows(s.table)) {
      const t = s.table;
      const name = sheetName(s.heading, taken);
      summary.push([bold("Table"), cell(`${t.rows.length} row${t.rows.length === 1 ? "" : "s"} in sheet "${name}"${t.caption ? `. ${t.caption}` : ""}`, { wrap: true })]);
      const header = t.columns.map((c) => cell(c, { fontWeight: "bold", bottomBorderStyle: "thin" }));
      const body = t.rows.map((r) => t.columns.map((_, i) => cell(r[i] ?? null)));
      const widths = t.columns.map((c, i) => {
        const longest = t.rows.reduce((m, r) => Math.max(m, cellText(r[i] ?? null).length), c.length);
        return { width: Math.max(8, Math.min(60, longest + 2)) };
      });
      sheets.push({ sheet: name, data: [header, ...body] as XlsxRow[], columns: widths, stickyRowsCount: 1 });
    }
    summary.push([null]);
  }
  const first: XlsxSheet<FileContent> = { sheet: "Summary", data: summary, columns: [{ width: 32 }, { width: 90 }] };
  return writeXlsxFile([first, ...sheets], { fontFamily: "Calibri", fontSize: 11, worker: false }).toBlob();
}

// ---------------------------------------------------------------- Word
async function toDocx(doc: ExportDoc): Promise<Blob> {
  const d = await import("docx");
  const wide = doc.sections.some((s) => (s.table?.columns.length ?? 0) > 8);
  const usable = wide ? 16838 - 2 * 1134 : 11906 - 2 * 1134; // A4 in twips minus 2 cm margins
  const border = { style: d.BorderStyle.SINGLE, size: 4, color: "999999" };
  const borders = { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border };
  const margins = { top: 60, bottom: 60, left: 100, right: 100 };

  const runs = (text: string, opts: { bold?: boolean; italics?: boolean; color?: string; size?: number } = {}) =>
    clean(text).split("\n").map((line, i) => new d.TextRun({ text: line, ...(i ? { break: 1 } : {}), ...opts }));
  const para = (text: string, opts: { bold?: boolean; italics?: boolean; color?: string; size?: number } = {}, after = 120) =>
    new d.Paragraph({ children: runs(text, opts), spacing: { after } });
  const tcell = (v: Cell, opts: { bold?: boolean; head?: boolean; width: number }) => new d.TableCell({
    children: [new d.Paragraph({ children: runs(cellText(v), { bold: opts.bold }), alignment: typeof v === "number" ? d.AlignmentType.RIGHT : d.AlignmentType.LEFT })],
    width: { size: opts.width, type: d.WidthType.DXA },
    margins,
    ...(opts.head ? { shading: { fill: "EDEDED", type: d.ShadingType.CLEAR, color: "auto" } } : {}),
  });
  const grid = (cols: number[], rows: InstanceType<typeof d.TableRow>[]) => new d.Table({
    rows, columnWidths: cols, width: { size: usable, type: d.WidthType.DXA }, borders,
  });
  const weigh = (t: ExportTable) => {
    const w = t.columns.map((c, i) => Math.max(4, Math.min(40, t.rows.slice(0, 200).reduce((m, r) => Math.max(m, cellText(r[i] ?? null).length), c.length))));
    const sum = w.reduce((a, b) => a + b, 0);
    return w.map((x) => Math.floor((x / sum) * usable));
  };

  const children: (InstanceType<typeof d.Paragraph> | InstanceType<typeof d.Table>)[] = [
    new d.Paragraph({ children: runs(doc.title), heading: d.HeadingLevel.HEADING_1, spacing: { after: 120 } }),
  ];
  if (doc.subtitle) children.push(para(doc.subtitle, { italics: true, color: "555555" }, 200));
  for (const [k, v] of doc.meta ?? []) children.push(new d.Paragraph({ children: [new d.TextRun({ text: `${clean(k)}: `, bold: true }), ...runs(cellText(v))], spacing: { after: 40 } }));

  for (const s of doc.sections) {
    children.push(new d.Paragraph({ children: runs(s.heading), heading: d.HeadingLevel.HEADING_2, spacing: { before: 320, after: 120 }, keepNext: true }));
    for (const p of s.paragraphs ?? []) children.push(para(p));
    if (s.facts?.length) {
      const cols = [Math.round(usable * 0.32), usable - Math.round(usable * 0.32)];
      children.push(grid(cols, s.facts.map(([k, v]) => new d.TableRow({ cantSplit: true, children: [tcell(k, { bold: true, width: cols[0] }), tcell(v, { width: cols[1] })] }))));
      children.push(new d.Paragraph({ children: [], spacing: { after: 120 } }));
    }
    if (hasRows(s.table)) {
      const t = s.table;
      if (t.caption) children.push(para(t.caption, { italics: true, color: "555555" }, 80));
      if (!t.rows.length) { children.push(para("No rows.", { italics: true })); continue; }
      const cols = weigh(t);
      children.push(grid(cols, [
        new d.TableRow({ tableHeader: true, cantSplit: true, children: t.columns.map((c, i) => tcell(c, { bold: true, head: true, width: cols[i] })) }),
        ...t.rows.map((r) => new d.TableRow({ cantSplit: true, children: t.columns.map((_, i) => tcell(r[i] ?? null, { width: cols[i] })) })),
      ]));
      children.push(new d.Paragraph({ children: [], spacing: { after: 120 } }));
    }
  }

  const footer = new d.Footer({
    children: [new d.Paragraph({
      alignment: d.AlignmentType.LEFT,
      children: [
        new d.TextRun({ text: `${EXPORT_FOOTER}    Page `, size: 16, color: "555555" }),
        new d.TextRun({ children: [d.PageNumber.CURRENT], size: 16, color: "555555" }),
        new d.TextRun({ text: " of ", size: 16, color: "555555" }),
        new d.TextRun({ children: [d.PageNumber.TOTAL_PAGES], size: 16, color: "555555" }),
      ],
    })],
  });
  const file = new d.Document({
    creator: "RAHA",
    title: clean(doc.title),
    description: clean(doc.subtitle ?? ""),
    styles: { default: { document: { run: { font: "Calibri", size: 21 } } } },
    sections: [{
      properties: { page: { size: { orientation: wide ? d.PageOrientation.LANDSCAPE : d.PageOrientation.PORTRAIT }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
      footers: { default: footer },
      children,
    }],
  });
  return d.Packer.toBlob(file);
}

// ---------------------------------------------------------------- Print
const PRINT_ID = "print-root";
let endPrint: (() => void) | null = null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function printTable(t: ExportTable) {
  const table = el("table", undefined, "pr-table");
  if (t.caption) table.append(el("caption", t.caption));
  const head = el("thead");
  const hr = el("tr");
  for (const c of t.columns) { const th = el("th", c); th.scope = "col"; hr.append(th); }
  head.append(hr);
  const body = el("tbody");
  for (const r of t.rows) {
    const tr = el("tr");
    t.columns.forEach((_, i) => { const v = r[i] ?? null; tr.append(el("td", cellText(v), typeof v === "number" ? "num" : undefined)); });
    body.append(tr);
  }
  table.append(head, body);
  return table;
}

function printFacts(rows: [string, Cell][], className: string) {
  const table = el("table", undefined, className);
  const body = el("tbody");
  for (const [k, v] of rows) {
    const tr = el("tr");
    const th = el("th", k);
    th.scope = "row";
    tr.append(th, el("td", cellText(v)));
    body.append(tr);
  }
  table.append(body);
  return table;
}

function renderPrint(doc: ExportDoc) {
  const root = el("div");
  root.id = PRINT_ID;
  root.setAttribute("aria-hidden", "true");
  const header = el("header", undefined, "pr-head");
  header.append(el("p", EXPORT_FOOTER, "pr-brand"), el("h1", doc.title));
  if (doc.subtitle) header.append(el("p", doc.subtitle, "pr-sub"));
  if (doc.meta?.length) header.append(printFacts(doc.meta, "pr-meta"));
  root.append(header);
  for (const s of doc.sections) {
    const sec = el("section", undefined, "pr-section");
    sec.append(el("h2", s.heading));
    for (const p of s.paragraphs ?? []) sec.append(el("p", p));
    if (s.facts?.length) sec.append(printFacts(s.facts, "pr-facts"));
    if (hasRows(s.table)) {
      if (s.table.rows.length) sec.append(printTable(s.table));
      else { if (s.table.caption) sec.append(el("p", s.table.caption, "pr-caption")); sec.append(el("p", "No rows.", "pr-empty")); }
    }
    root.append(sec);
  }
  root.append(el("footer", EXPORT_FOOTER, "pr-foot"));
  return root;
}

function printDoc(doc: ExportDoc) {
  endPrint?.();
  const root = renderPrint(doc);
  document.body.append(root);
  document.body.classList.add("printing");
  let timer = 0;
  const done = () => {
    window.removeEventListener("afterprint", done);
    window.clearTimeout(timer);
    root.remove();
    document.body.classList.remove("printing");
    if (endPrint === done) endPrint = null;
  };
  endPrint = done;
  window.addEventListener("afterprint", done);
  try {
    window.print();
  } catch (e) {
    done();
    throw e;
  }
  // Fallback for browsers that never fire afterprint. #print-root is hidden on screen, so waiting is harmless.
  if (endPrint === done) timer = window.setTimeout(done, 30000);
}

// ---------------------------------------------------------------- entry point
export async function exportDoc(doc: ExportDoc, format: ExportFormat, fileName: string): Promise<void> {
  if (format === "print") return printDoc(doc);
  const blob = format === "pdf" ? await toPdf(doc) : format === "xlsx" ? await toXlsx(doc) : await toDocx(doc);
  download(blob, exportFileName(fileName, format));
}
