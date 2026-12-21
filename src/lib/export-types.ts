// One document model feeds every export format (Print, PDF, Excel, Word), so each page describes
// its content once and the exporters decide how to lay it out.
export type Cell = string | number | null;

export type ExportTable = {
  caption?: string;
  columns: string[];
  rows: Cell[][];
};

export type ExportSection = {
  heading: string;
  paragraphs?: string[];
  /** Label/value pairs rendered as a two-column list. */
  facts?: [string, Cell][];
  table?: ExportTable;
};

export type ExportDoc = {
  title: string;
  subtitle?: string;
  /** Printed under the title, e.g. who exported it and when. */
  meta?: [string, Cell][];
  sections: ExportSection[];
};

export type ExportFormat = "print" | "pdf" | "xlsx" | "docx";
