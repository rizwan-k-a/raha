import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Download, FileSpreadsheet, FileText, FileType, LoaderCircle, Printer, type LucideIcon } from "lucide-react";
import type { ExportDoc, ExportFormat } from "@/lib/export-types";
import { exportDoc, exportFileName } from "@/lib/exporters";
import { useToast } from "@/ui/kit";
import "./export.css";

const ITEMS: { format: ExportFormat; label: string; noun: string; Icon: LucideIcon }[] = [
  { format: "print", label: "Print", noun: "print view", Icon: Printer },
  { format: "pdf", label: "PDF", noun: "PDF", Icon: FileText },
  { format: "xlsx", label: "Excel (.xlsx)", noun: "Excel file", Icon: FileSpreadsheet },
  { format: "docx", label: "Word (.docx)", noun: "Word file", Icon: FileType },
];

export function ExportMenu({ build, fileName, label = "Export" }: {
  build: () => ExportDoc | Promise<ExportDoc>; fileName: string; label?: string;
}) {
  const notify = useToast();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const [alignStart, setAlignStart] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const pendingFocus = useRef<number | null>(null);

  const focusItem = (i: number) => items.current[(i + ITEMS.length) % ITEMS.length]?.focus();
  const show = (focus: number) => {
    // Open towards whichever side has room, so the menu never runs off the left edge on narrow screens.
    const r = wrap.current?.getBoundingClientRect();
    setAlignStart(!!r && r.right < 240);
    pendingFocus.current = focus;
    setOpen(true);
  };
  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  }, []);

  useEffect(() => {
    if (open && pendingFocus.current != null) { focusItem(pendingFocus.current); pendingFocus.current = null; }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) close(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, close]);

  async function run(format: ExportFormat) {
    if (busy) return;
    const item = ITEMS.find((x) => x.format === format)!;
    if (format === "print") close(true);
    setBusy(format);
    try {
      const doc = await build();
      await exportDoc(doc, format, fileName);
      if (format !== "print") notify(`Saved ${exportFileName(fileName, format)}`, "ok");
    } catch (e) {
      console.error(`Export to ${format} failed`, e);
      notify(format === "print" ? "Could not prepare the print view. Try again." : `Could not create the ${item.noun}. Try again.`, "warn");
    } finally {
      setBusy(null);
      if (format !== "print") {
        const inside = wrap.current?.contains(document.activeElement);
        setOpen(false);
        if (inside) trigger.current?.focus();
      }
    }
  }

  const onTriggerKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      show(e.key === "ArrowDown" ? 0 : ITEMS.length - 1);
    }
  };

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = items.current.findIndex((el) => el === document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); focusItem(i + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); focusItem(i < 0 ? ITEMS.length - 1 : i - 1); }
    else if (e.key === "Home" || e.key === "PageUp") { e.preventDefault(); focusItem(0); }
    else if (e.key === "End" || e.key === "PageDown") { e.preventDefault(); focusItem(ITEMS.length - 1); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === "Tab") setOpen(false);
    else if (e.key.length === 1 && /\S/.test(e.key)) {
      // Type-ahead: jump to the next item starting with the typed letter.
      const k = e.key.toLowerCase();
      for (let n = 1; n <= ITEMS.length; n++) {
        const j = (i + n) % ITEMS.length;
        if (ITEMS[j].label.toLowerCase().startsWith(k)) { focusItem(j); break; }
      }
    }
  };

  const menuId = `${id}-menu`;
  const triggerId = `${id}-trigger`;
  return <div className="export-menu no-print" ref={wrap}>
    <button ref={trigger} id={triggerId} type="button" className="btn" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
      aria-busy={busy != null} onClick={() => (open ? close(false) : show(0))} onKeyDown={onTriggerKey}>
      {busy ? <LoaderCircle size={16} className="export-menu__spin" aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
      {busy && busy !== "print" ? "Preparing…" : label}
    </button>
    {open && <div id={menuId} role="menu" aria-labelledby={triggerId} aria-busy={busy != null}
      className={`export-menu__list${alignStart ? " start" : ""}`} onKeyDown={onMenuKey}>
      {ITEMS.map(({ format, label: text, Icon }, i) => {
        const working = busy === format;
        return <button key={format} ref={(node) => { items.current[i] = node; }} type="button" role="menuitem" tabIndex={-1}
          className="export-menu__item" aria-disabled={busy != null} onClick={() => void run(format)}>
          {working ? <LoaderCircle size={16} className="export-menu__spin" aria-hidden="true" /> : <Icon size={16} aria-hidden="true" />}
          <span>{working ? "Preparing…" : text}</span>
        </button>;
      })}
    </div>}
  </div>;
}
