// Shapes returned by the Supabase functions in database/app/app_api.sql (and by the offline snapshot).
export type Fact = [string, string, string, number | null, number, number]; // type, code, label, value, event ms, recorded ms
export type Doc = { document_id: string; document_type: string; title: string; author_actor_type: string; author?: string; event_time: number; recorded_at: number; text: string; source_dataset: string; link_rule?: string | null; content_sha256: string };
export type Ev = { evidence_id: string; document_id: string; concept_code: string; assertion_status: string; attributed_to: string; text: string; event_time: number; recorded_at: number; source_dataset?: string };
export type Assess = { assessment_id: string; instrument: string; item_scores: number[]; total_score: number; severity_band: string; item9_positive: boolean | null; administered_at: number; recorded_at: number; donor_seqn: number | null; source_dataset?: string };
export type Link = { relationship_type: string; source_id: string; target_id: string; rule: string; note?: string | null; recorded_at: number };
export type Risk = Record<string, { in_testing: number; in_use: number }>;
export type Profile = { patient_id: string; display_name: string; city: string; religion: string; languages: string; occupation: string; summary: string };

export type StaySummary = {
  encounter_id: string; patient_id: string; authored: boolean; cohort: "mimic" | "eicu" | "authored"; split: string | null;
  hospital_id: string | null; sex: string; age: number | null; service: string | null; admit: number; index: number; discharge: number;
  open?: boolean; name?: string | null; city?: string | null; summary?: string | null; statements: number; item9: boolean;
  handovers: number; pending: number; recorded_by_hour: number[];
};

export type Stay = Omit<StaySummary, "statements" | "item9" | "handovers" | "pending" | "recorded_by_hour" | "name" | "city" | "summary"> & {
  outcome_definition: string | null; label: boolean | null; outcome_type: string | null; profile: Profile | null;
  facts: Fact[]; documents: Doc[]; evidence: Ev[]; assessments: Assess[]; links: Link[]; risk: Risk; server_time?: number;
};

export type Result = { cohort: string; split: string; model: string; feature_condition: string; scored_on: string; metric: string; value: number; ci95_low: number | null; ci95_high: number | null };
export type Overview = {
  counts: Record<string, number>; head: { audit_id: number; hash: string; at: number } | null;
  results: Result[]; design: { cohort: string; key: string; value: string }[]; server_time: number;
};

export type ChainEntry = {
  kind: "HANDOVER" | "ACCEPTANCE"; handover_id: number; summary: string; actor: string; to_actor: string | null;
  as_of: number; at: number; body: string | null; audit_id: number; previous_hash: string; current_hash: string; payload: string; accepted: boolean;
};
export type AuditRow = { audit_id: number; at: number; actor: string; action: string; resource_type: string; resource_id: string; previous_hash: string; current_hash: string; payload: string };
