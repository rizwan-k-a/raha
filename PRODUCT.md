# Product

<!-- impeccable:product-schema 1 -->

> Inferred from the repository and the owner's brief; the owner was not available to confirm during the 2026 redesign. Correct anything that is wrong.

## Platform

web

## Users

- **RAHA (review / admin):** thesis examiners and the author, judging whether the research claims hold. They need every number, its source, and the live state of the database and audit chain.
- **Doctor:** a psychiatrist reading a stay record, checking what was known at a given time, and sealing or accepting a shift handover.
- **Patient (PATIENT ZERO):** a patient doing PHQ-9 / GAD-7 check-ins and reading what they have shared.

## Product Purpose

RAHA is a clinical record that can answer "what did we know, and when?". Each fact keeps both its event time and its recording time (the Loom). Each fact links to its source (Yggdrasil). The record is tamper-evident, sealed with a SHA-256 hash chain (the Vault). On real ICU data, RAHA shows that ignoring recording time makes models look better in testing than they are in use (the leakage experiment).

## Positioning

RAHA's mechanism is time-correct reconstruction: any screen can be replayed "as of" a moment. A neighbouring EHR demo can show charts, but it cannot replay its own past or prove that it has not been edited.

## Operating Context

- Live Supabase Postgres (schemas `loom`, `ygg`, `svault`, `rpt`, `app`), read through RPCs with the public anon key.
- Jupyter notebooks `01`–`05` under `database/` build the data and the results.
- Data: the MIMIC-IV demo (100 patients) and the eICU demo (1,841 patients across 187 hospitals), plus 5 authored Indian demo patients.
- Deployed on Vercel.

## Capabilities and Constraints

- Demo sign-in only, with three accounts: RAHA, DOCTOR and PATIENT ZERO. It is not a security boundary.
- Writes are limited to check-ins and handovers, through RPCs.
- Not for clinical use.

## Brand Commitments

- Name: RAHA.
- Owner-pinned visual direction: Loki Season 2 finale (the Time Loom, Yggdrasil).
  - Dark mode is golden green.
  - Light mode is Thor / Asgard: silver and crimson.
- Norse names for subsystems: Loom, Yggdrasil, Vault.

## Evidence on Hand

- `database/EXPLAINER.md`, the notebooks, the SQL tests, and the live RPC data.
- No testimonials, customers or clinical validation exist. Do not fabricate them.

## Product Principles

1. Every number on screen comes from the database or a cited notebook. Never invent one.
2. Show when something was known, not only what.
3. Make tampering visible.
4. Clinical safety copy (PHQ-9 item 9, crisis lines) is never decorative.

## Accessibility & Inclusion

- WCAG 2.2 AA contrast in both themes.
- Full keyboard use.
- Honour reduced motion.
- Works at 390px width.
- Readable for long clinical sessions.
