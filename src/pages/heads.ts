// The title, context line and introduction of each page, kept in one place. Pages render them in their
// header, and the app shell renders the same header while a page's code is still downloading, so the
// first words a visitor reads arrive with the shell and stay exactly where they are when the page takes over.
export type Head = { eyebrow?: string; title: string; lede: string };

export const HEADS = {
  system: {
    title: "System",
    lede: "The live backend behind RAHA: each read function timed now, what the database holds, the audit chain and how data flows from public files to these screens.",
  },
  calc: {
    title: "Calculations",
    lede: "How every number in RAHA is produced: the database tables, the formulas in the notebooks and build code, and the live values they give right now.",
  },
  results: {
    eyebrow: "Review panel · read live from rpt.model_results",
    title: "What leakage does to a model",
    lede: "Proof of concept on open hospital data, because no open dataset has psychiatric outcomes with both clocks. The same model, trained three ways. A model that peeks at facts written after the prediction time looks better in validation, then loses that edge on the day it is used. RAHA's as-of filter closes that gap.",
  },
  integrity: {
    eyebrow: "Review panel · svault.audit_events",
    title: "Every write leaves a sealed trail",
    lede: "Each audit entry stores a SHA-256 hash of its own contents plus the hash of the entry before it. Change one character anywhere and every later link stops matching. The database also refuses edits and deletes outright.",
  },
  how: {
    eyebrow: "Review panel · architecture",
    title: "How RAHA is built",
    lede: "A loom of records, a tree of links between them, and a vault that seals every write. The website talks to one live PostgreSQL database on Supabase in Mumbai through nine named functions; it cannot read or change tables directly.",
  },
  flow: {
    eyebrow: "Design",
    title: "Flow",
    lede: "UML, DFD and ER diagrams for RAHA, from a patient's check-in to a sealed psychiatric handover. Data stores and classes map to the real tables in the live database.",
  },
  tour: {
    eyebrow: "Psychiatrist on shift · first shift",
    title: "Your first shift, step by step",
    lede: "Seven short checks that cover everything RAHA asks of a doctor: what each alert means, what to look at, and where to click. Each step opens the real page; tick it off when you have done it.",
  },
  caseload: {
    eyebrow: "Psychiatrist on shift",
    title: "Caseload",
    lede: "Five present-day psychiatric patients from an Indian setting, then twelve real ICU and hospital stays used for the proof of concept, most from the locked test set. Red flags mark a positive PHQ-9 item 9. The bars show when facts were written down.",
  },
  checkin: {
    title: "How have you been?",
    lede: "Answer for the last two weeks, then say how you are in your own words if you want to. Your care team sees exactly what you send, stamped with the time it arrived.",
  },
  shared: {
    title: "What I have shared",
    lede: "Everything you have told your care team, in your words, with when it was written down.",
  },
} satisfies Record<string, Head>;

export type HeadKey = keyof typeof HEADS;

/** The static header a route opens with, or null when its header depends on data (a record, the handover count, the overview). */
export function headFor(hash: string): HeadKey | null {
  const [seg, sub] = hash.replace(/^#\/?/, "").split("/");
  if (seg === "panel") return sub === "system" ? "system" : sub === "calc" ? "calc" : sub === "integrity" ? "integrity" : sub === "how" ? "how" : "results";
  if (seg === "flow") return "flow";
  if (seg === "doctor") return sub === "tour" ? "tour" : sub === "stay" ? null : "caseload";
  if (seg === "patient") return sub === "record" ? "shared" : "checkin";
  return null;
}
