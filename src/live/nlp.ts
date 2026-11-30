// Browser port of the rule-based extraction in database/etl/build.py (extract):
// lexicon match, NegEx-style assertion (negated / possible / historical / present) and attribution cues.

export type Who = "clinician_observed" | "patient_reported" | "family_reported" | "ai_generated";
export type Assertion = "present" | "negated" | "possible" | "historical";
export type Extracted = { sentence: number; concept: string; term: string; assertion: Assertion; who: Who; text: string };

const EXTRA_TERMS: Record<string, string> = {
  depression: "low_mood", depressed: "low_mood", "suicidal ideation": "suicidal_ideation",
  "suicidal thoughts": "suicidal_ideation", suicidal: "suicidal_ideation", "kill himself": "suicidal_ideation",
  "kill herself": "suicidal_ideation", "kill myself": "suicidal_ideation", "end my life": "suicidal_ideation",
  "better off dead": "suicidal_ideation", homicidal: "homicidal_ideation", hallucinations: "hallucinations",
  alcohol: "alcohol_use", drinking: "alcohol_use", marijuana: "cannabis_use", cocaine: "cocaine_use",
  anxious: "anxiety", "panic attacks": "panic", insomnia: "insomnia", "poor sleep": "insomnia",
  "trouble sleeping": "insomnia", "can't sleep": "insomnia", hopeless: "hopelessness", worthless: "worthlessness",
  "self-harm": "self_harm", "hurt myself": "self_harm", cutting: "self_harm", overdose: "overdose", psychosis: "psychosis",
  paranoid: "paranoid_ideation", mania: "elevated_mood", manic: "elevated_mood", crying: "low_mood", sad: "low_mood",
  withdrawal: "substance_withdrawal", agitation: "agitation", agitated: "agitation", confusion: "confusion", lonely: "loneliness",
};

const SENT_SPLIT = /(?<=[.!?])\s+(?=[A-Z])/;
const NEG_RE = /\b(no|not|denies|denied|deny|negative for|without|free of|never|don't|do not)\b[^.;:]{0,40}$/i;
const POSS_RE = /\b(possible|possibly|probable|likely|rule out|r\/o|questionable|suspected|maybe|might)\b[^.;:]{0,40}$/i;
const HIST_RE = /\b(history of|h\/o|past|previous|prior|in the past|used to)\b[^.;:]{0,40}$/i;
const FAMILY_RE = /\b(mother|father|wife|husband|daughter|son|sister|brother|family|friend|partner|girlfriend|boyfriend|collateral)\b[^.]{0,30}\b(reports?|reported|states?|stated|says|said|notes?|noted|describes?|is concerned)\b/i;
const PATIENT_RE = /\b(patient|pt|he|she|they)\b[^.]{0,20}\b(reports?|reported|states?|stated|says|said|complains?|complained|endorses?|endorsed|denies|denied|describes?|feels|admits?)\b/i;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function makeExtractor(lexicon: Record<string, string>) {
  const terms: Record<string, string> = {};
  for (const [k, v] of Object.entries(lexicon)) terms[k.toLowerCase()] = v;
  Object.assign(terms, EXTRA_TERMS);
  const termRe = new RegExp("\\b(" + Object.keys(terms).sort((a, b) => b.length - a.length).map(escape).join("|") + ")\\b", "gi");
  return function extract(text: string, docType: "patient_statement" | "clinical_note" | "ai_summary"): Extracted[] {
    const out: Extracted[] = [];
    text.split(SENT_SPLIT).forEach((sent, si) => {
      const who: Who = docType === "ai_summary" ? "ai_generated" : docType === "patient_statement" ? "patient_reported"
        : FAMILY_RE.test(sent) ? "family_reported" : PATIENT_RE.test(sent) ? "patient_reported" : "clinician_observed";
      const seen = new Set<string>();
      for (const m of sent.matchAll(termRe)) {
        const concept = terms[m[1].toLowerCase()];
        if (seen.has(concept)) continue;
        seen.add(concept);
        const before = sent.slice(0, m.index);
        const assertion: Assertion = NEG_RE.test(before) ? "negated" : POSS_RE.test(before) ? "possible" : HIST_RE.test(before) ? "historical" : "present";
        out.push({ sentence: si, concept, term: m[1], assertion, who, text: sent.trim() });
      }
    });
    return out;
  };
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
