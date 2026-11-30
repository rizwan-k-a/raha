// Rule-based reading of free text, the same rules as database/authored/make_authored.py (v2 of build.py):
// lexicon match, NegEx-style assertion (now also "Term: denies" after the term), and attribution cues.
// It runs in the browser so the patient sees what RAHA understood before anything is sent.
import lexicon from "./lexicon.json";

export type Who = "clinician_observed" | "patient_reported" | "family_reported" | "ai_generated";
export type Assertion = "present" | "negated" | "possible" | "historical";
export type Extracted = { sentence: number; concept: string; term: string; assertion: Assertion; who: Who; text: string };

const EXTRA_TERMS: Record<string, string> = {
  depression: "low_mood", depressed: "low_mood", "low mood": "low_mood", "suicidal ideation": "suicidal_ideation",
  "suicidal thoughts": "suicidal_ideation", "thoughts of harming myself": "suicidal_ideation", "kill myself": "suicidal_ideation",
  "end my life": "suicidal_ideation", "better off dead": "suicidal_ideation", "passive death wishes": "suicidal_ideation",
  homicidal: "homicidal_ideation", hallucinations: "hallucinations", "hearing voices": "auditory_hallucinations", voices: "auditory_hallucinations",
  alcohol: "alcohol_use", drinking: "alcohol_use", drink: "alcohol_use", cannabis: "cannabis_use", cannabinoids: "cannabis_use", ganja: "cannabis_use",
  codeine: "opioid_use", "cough syrup": "opioid_use", alprazolam: "benzodiazepine_use", anxious: "anxiety", worry: "anxiety", worried: "anxiety",
  "panic attacks": "panic", insomnia: "insomnia", "poor sleep": "insomnia", "broken sleep": "insomnia", "can't sleep": "insomnia",
  "cannot sleep": "insomnia", "trouble sleeping": "insomnia", hopeless: "hopelessness", worthless: "worthlessness", guilt: "guilt", guilty: "guilt",
  "self-harm": "self_harm", "hurt myself": "self_harm", "harm myself": "self_harm", overdose: "overdose", psychosis: "psychosis",
  persecutory: "paranoid_ideation", paranoid: "paranoid_ideation", mania: "elevated_mood", manic: "elevated_mood",
  "pressured speech": "pressured_speech", grandiose: "grandiosity", crying: "low_mood", tearful: "low_mood", sad: "low_mood",
  withdrawal: "substance_withdrawal", tremor: "tremor", shaky: "tremor", blackouts: "alcohol_blackout", craving: "craving",
  agitation: "agitation", agitated: "agitation", seizures: "seizure", confusion: "confusion", lonely: "loneliness", alone: "loneliness",
  tired: "fatigue", exhausted: "fatigue",
};

const SENT_SPLIT = /(?<=[.!?])\s+(?=[A-Z])|\.,\s*/;
const NEG_RE = /\b(no|not|denies|denied|deny|negative for|without|free of|never|don't|do not|didn't|did not|haven't|have not|no longer)\b[^.;:]{0,40}$/i;
const NEG_AFTER_RE = /^[^.;]{0,6}[:-]\s*(the patient\s+)?(denies|denied|absent|none|negative|nil)\b/i;
const POSS_RE = /\b(possible|possibly|probable|likely|rule out|r\/o|questionable|suspected|maybe|might)\b[^.;:]{0,40}$/i;
const HIST_RE = /\b(history of|h\/o|past|previous|prior|in the past|used to)\b[^.;:]{0,40}$/i;
const FAMILY_RE = /\b(mother|father|wife|husband|daughter|son|sister|brother|family|friend|roommate|partner)\b[^.]{0,30}\b(reports?|reported|states?|stated|says|said|notes?|noted|describes?|is concerned)\b/i;
const PATIENT_RE = /\b(patient|pt|he|she|they)\b[^.]{0,20}\b(reports?|reported|states?|stated|says|said|complains?|complained|endorses?|endorsed|denies|denied|describes?|feels|admits?)\b/i;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const TERMS: Record<string, string> = {};
for (const [k, v] of Object.entries(lexicon as Record<string, string>)) TERMS[k.toLowerCase()] = v;
Object.assign(TERMS, EXTRA_TERMS);
const TERM_RE = new RegExp("\\b(" + Object.keys(TERMS).sort((a, b) => b.length - a.length).map(escape).join("|") + ")\\b", "gi");

export function extract(text: string, docType: "patient_statement" | "clinical_note" | "ai_summary"): Extracted[] {
  const out: Extracted[] = [];
  text.split(SENT_SPLIT).forEach((sent, si) => {
    const who: Who = docType === "ai_summary" ? "ai_generated" : docType === "patient_statement" ? "patient_reported"
      : FAMILY_RE.test(sent) ? "family_reported" : PATIENT_RE.test(sent) ? "patient_reported" : "clinician_observed";
    const seen = new Set<string>();
    for (const m of sent.matchAll(TERM_RE)) {
      const concept = TERMS[m[1].toLowerCase()];
      if (seen.has(concept)) continue;
      seen.add(concept);
      const before = sent.slice(0, m.index);
      const after = sent.slice((m.index ?? 0) + m[1].length);
      const assertion: Assertion = NEG_RE.test(before) || NEG_AFTER_RE.test(after) ? "negated"
        : POSS_RE.test(before) ? "possible" : HIST_RE.test(before) ? "historical" : "present";
      out.push({ sentence: si, concept, term: m[1], assertion, who, text: sent.trim() });
    }
  });
  return out;
}

// Re-read a stored statement with today's rules. Stored rows are never edited (append-only); a disagreement is shown for review.
export function recheck(text: string, concept: string, stored: string): Assertion | null {
  const hit = extract(text, "clinical_note").find((x) => x.concept === concept);
  return hit && hit.assertion !== stored ? hit.assertion : null;
}
