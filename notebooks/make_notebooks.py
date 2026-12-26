"""Writes the five RAHA notebooks. Run once; then execute them with:
    jupyter nbconvert --to notebook --execute --inplace notebooks/0*.ipynb
"""
from pathlib import Path

import nbformat as nbf

HERE = Path(__file__).resolve().parent
SETUP = "from raha_nb import sql, plt, pd, BLUE, ORANGE, AQUA, YELLOW, GREY, INK, MUTED"


def nb(cells):
    n = nbf.v4.new_notebook()
    n.metadata["kernelspec"] = {"name": "python3", "display_name": "Python 3", "language": "python"}
    n.cells = [nbf.v4.new_markdown_cell(c[3:]) if c.startswith("MD:") else nbf.v4.new_code_cell(c) for c in cells]
    return n


NOTEBOOKS = {}

NOTEBOOKS["01_data_sources.ipynb"] = nb([
"""MD:# 1. Data sources: what is real, what is linked, what is filled

RAHA is built from five openly downloadable datasets: two real patient cohorts (MIMIC-IV demo, eICU demo) and three real text and score sources. No credentialed data is used.
Every column in the clinical layers is labelled **sourced**, **linked**, **derived** or **filled**.
This notebook shows where every row came from.""",
SETUP,
"""MD:## The five sources, their licences and the file fingerprints recorded at load time""",
"sql('SELECT source_id, title, licence, rows_loaded, left(file_sha256, 16) AS sha256_prefix FROM meta.sources ORDER BY source_id')",
"""MD:## How many rows of each kind""",
"""p = sql('SELECT * FROM rpt.provenance_rows')
p""",
"""order = ['sourced', 'linked', 'derived', 'filled']
colors = {'sourced': BLUE, 'linked': AQUA, 'derived': YELLOW, 'filled': ORANGE}
t = p.pivot_table(index='table_name', columns='provenance', values='rows_count', aggfunc='sum').reindex(columns=order).fillna(0)
n_obs = int(t.loc['loom.observations'].sum())
t = t.drop(index='loom.observations')   # 800k rows would flatten the others; shown in the title instead
ax = t.plot.barh(stacked=True, color=[colors[c] for c in order], figsize=(8, 4), edgecolor='white', linewidth=1)
ax.set_title(f'Rows by table and provenance (plus {n_obs:,} sourced observations)')
ax.set_xlabel('rows'); ax.set_ylabel('')
ax.legend(title='', loc='lower right'); plt.tight_layout(); plt.show()""",
"""MD:## Columns by provenance kind (the data dictionary)""",
"sql('SELECT table_schema, kind, count(*) AS columns FROM meta.data_dictionary GROUP BY 1, 2 ORDER BY 1, 2')",
"sql(\"SELECT table_name, column_name, kind, source_id, rule FROM meta.data_dictionary WHERE table_name IN ('assessments','source_documents') ORDER BY table_name, column_name\")",
"""MD:## Why each linked row was attached to its patient

Linked text and scores are real, but they came from other people. The rule is stored on every row.""",
"sql(\"SELECT document_type, source_dataset, link_rule, count(*) FROM loom.source_documents GROUP BY 1, 2, 3 ORDER BY 4 DESC LIMIT 8\")",
"sql(\"SELECT link_rule, count(*) FROM loom.assessments GROUP BY 1 ORDER BY 2 DESC\")",
"""MD:## Proof that linked data is unchanged

Every PHQ-9 must equal the published NHANES answers of its donor respondent, and every note must equal its MTSamples text.""",
"""sql('''SELECT count(*) AS phq9_scores,
              count(*) FILTER (WHERE a.item_scores = ARRAY[d.dpq010,d.dpq020,d.dpq030,d.dpq040,d.dpq050,d.dpq060,d.dpq070,d.dpq080,d.dpq090]::smallint[]) AS identical_to_nhanes
         FROM loom.assessments a JOIN staging.nhanes_dpq d ON d.seqn = a.donor_seqn WHERE a.instrument = 'PHQ-9' ''')""",
"""sql('''SELECT count(*) AS notes, count(*) FILTER (WHERE d.content_text = btrim(m.transcription)) AS identical_to_mtsamples
         FROM loom.source_documents d JOIN staging.mtsamples m ON m.sample_idx::text = d.source_ref WHERE d.source_dataset = 'mtsamples' ''')""",
"""MD:## The two cohorts""",
"""sql('''SELECT source_dataset, count(*) AS patients, count(DISTINCT hospital_id) AS hospitals, count(*) FILTER (WHERE has_psych_diagnosis) AS with_psych_diagnosis,
              round(avg(age_at_first_visit)) AS mean_age, count(*) FILTER (WHERE sex = 'female') AS female,
              count(*) FILTER (WHERE deceased) AS died FROM rpt.dim_patient GROUP BY 1''')""",
"sql('SELECT cohort, outcome_definition, count(*) AS stays, sum(label::int) AS with_outcome, round(100.0 * avg(label::int), 1) AS pct FROM loom.outcomes GROUP BY 1, 2')",
"""g = sql("SELECT psych_group, count(DISTINCT patient_id) AS patients FROM loom.diagnoses WHERE psych_group IS NOT NULL GROUP BY 1 ORDER BY 2")
ax = g.plot.barh(x='psych_group', y='patients', color=BLUE, legend=False, figsize=(7, 3.6))
ax.set_title('Patients with each psychiatric diagnosis group (real ICD codes)'); ax.set_xlabel('patients'); ax.set_ylabel('')
plt.tight_layout(); plt.show()""",
"""MD:**Honest limit.** Notes, statements and PHQ-9 answers are real, but written by or about other people and attached by rule.
The database demonstrates the architecture; it is not evidence of a clinical model for psychiatric crisis.""",
])

NOTEBOOKS["02_temporal_loom_as_of.ipynb"] = nb([
"""MD:# 2. Temporal Loom: two times for every fact

`event_time` is when something happened. `recorded_at` is when the system learned it.
MIMIC (sample time vs storage time) and eICU (measurement time vs nurse entry time; result time vs revision time) both store two times, so the gap is measured on real hospital data from 187 hospitals.""",
SETUP,
"""MD:## Real recording delays""",
"sql('SELECT * FROM rpt.recording_lag ORDER BY results DESC LIMIT 12')",
"""b = sql('SELECT * FROM rpt.recording_lag_buckets')
b['series'] = b.source_dataset.str.split('_').str[0].str.upper() + ' ' + b.origin.map({'lab': 'labs', 'chart': 'vitals'})
b = b.pivot_table(index='lag_bucket', columns='series', values='results', aggfunc='sum').fillna(0)
b = b / b.sum() * 100
ax = b[['MIMIC labs', 'MIMIC vitals', 'EICU labs', 'EICU vitals']].plot.bar(color=[BLUE, AQUA, ORANGE, YELLOW], figsize=(9, 3.6), rot=0, width=0.8, edgecolor='white')
ax.set_title('How long after the event each result entered the record'); ax.set_ylabel('% of results'); ax.set_xlabel('')
plt.tight_layout(); plt.show()""",
"""MD:Diagnoses are the extreme case: MIMIC assigns codes at discharge, and in eICU half of all diagnosis entries, repeats included, are made more than 22 hours after ICU admission (first entry of each diagnosis in a stay: median 1.6 hours).""",
"sql(\"SELECT left(diagnosis_id, 2) = 'ED' AS eicu, psych_group, count(*) AS codes, round(avg(hours_until_recorded), 1) AS avg_hours_until_recorded FROM rpt.fact_diagnosis GROUP BY 1, 2 ORDER BY 1, 3 DESC\")",
"""MD:## The as-of query on one patient

Pick a patient with a psychiatric diagnosis and a long stay, and look at the record 24 hours after admission, two ways.""",
"""stay = sql('''SELECT s.encounter_id, s.patient_id, s.start_time, s.index_time, s.end_time, s.length_of_stay_hours
               FROM rpt.fact_stay s WHERE s.psych_diagnosis_this_stay AND s.length_of_stay_hours BETWEEN 72 AND 240
               ORDER BY s.length_of_stay_hours DESC LIMIT 1''')
stay""",
"""pid, ts = stay.patient_id[0], stay.index_time[0]
asof = sql('SELECT fact_type, count(*) AS as_of FROM loom.record_as_of(%s, %s) GROUP BY 1', (pid, ts))
evt = sql('SELECT fact_type, count(*) AS by_event_time FROM loom.record_by_event_time(%s, %s) GROUP BY 1', (pid, ts))
cmp_ = asof.merge(evt, on='fact_type', how='outer').fillna(0)
cmp_['visible_too_early'] = cmp_.by_event_time - cmp_.as_of
cmp_""",
"""MD:Facts the event-time shortcut shows at that moment, although nobody had written them down yet:""",
"""sql('''SELECT fact_type, label, event_time, recorded_at, recorded_at - %s AS recorded_this_much_later
       FROM loom.record_by_event_time(%s, %s) WHERE recorded_at > %s ORDER BY recorded_at LIMIT 12''', (ts, pid, ts, ts))""",
"""MD:## The whole stay: how late each fact was known

Each dot is one fact of this stay, placed at the time it happened. Its height is how many hours later it entered the record.
The dashed line is the prediction time (24 hours after admission). A fact is usable only if it happened **and** was recorded before that line:
diagnoses happen early but are recorded at discharge.""",
"""tl = sql('SELECT fact_type, event_time, recorded_at, hours_until_recorded FROM rpt.patient_timeline WHERE patient_id = %s AND event_time BETWEEN %s AND %s',
         (pid, stay.start_time[0], stay.end_time[0]))
fig, ax = plt.subplots(figsize=(9, 4.2))
for ft, c in [('observation', GREY), ('medication', YELLOW), ('document', BLUE), ('assessment', AQUA), ('diagnosis', ORANGE)]:
    d = tl[tl.fact_type == ft]
    ax.scatter(d.event_time, d.hours_until_recorded.astype(float).clip(lower=0.01), s=16 if ft != 'diagnosis' else 30,
               color=c, label=f'{ft} ({len(d)})', alpha=0.85, edgecolors='white', linewidths=0.4)
ax.set_yscale('log'); ax.axvline(ts, color=INK, ls='--', lw=1)
ax.text(ts, ax.get_ylim()[1], ' prediction time', va='top', fontsize=9, color=INK)
ax.set_ylabel('hours until recorded (log scale)'); ax.set_xlabel('when it happened')
ax.set_title('Diagnoses of this stay were not known until discharge'); ax.legend(loc='center left', bbox_to_anchor=(1, 0.5))
fig.autofmt_xdate(); plt.tight_layout(); plt.show()""",
"""MD:## Proof 1: the as-of filter never leaks (every patient x 20 dates)""",
"""sql('''WITH pts AS (SELECT patient_id, min(recorded_at) lo, max(recorded_at) hi FROM loom.all_facts GROUP BY 1),
              dates AS (SELECT patient_id, lo + (hi - lo) * (g / 20.0) AS ts FROM pts, generate_series(0, 19) g)
         SELECT count(*) AS patient_dates_checked,
                (SELECT count(*) FROM dates d CROSS JOIN LATERAL loom.record_as_of(d.patient_id, d.ts) f WHERE f.recorded_at > d.ts) AS future_rows_returned
           FROM dates''')""",
"""MD:## Proof 2: past states rebuild exactly

At build time, a fingerprint (SHA-256 of every fact id and time) was saved for four dates per patient.
Rebuilding them now must give identical fingerprints.""",
"sql('SELECT count(*) AS checkpoints, count(*) FILTER (WHERE exact_match) AS exact FROM svault.verify_checkpoints()')",
"sql('SELECT * FROM svault.verify_checkpoints() LIMIT 5')",
])

NOTEBOOKS["03_yggdrasil_links.ipynb"] = nb([
"""MD:# 3. Yggdrasil: who said what, and how statements relate

Each sentence that mentions a clinical concept becomes an evidence record with **who it came from**
(clinician, patient, family, AI) and whether it is present, negated, possible or historical.
Typed links connect evidence, scores and diagnoses. Corrections are new rows plus a `corrects` link: nothing is overwritten.""",
SETUP,
"""MD:## Extraction on real text""",
"""doc = sql(\"SELECT document_id, title, left(content_text, 700) AS text FROM loom.source_documents WHERE document_type = 'psychiatric_note' AND document_id IN (SELECT document_id FROM loom.evidence_records GROUP BY 1 HAVING count(DISTINCT attributed_to) >= 2) LIMIT 1\")
print(doc.title[0]); print(); print(doc.text[0])""",
"sql('SELECT sentence_index, concept_code, assertion_status, attributed_to, left(evidence_text, 110) AS sentence FROM loom.evidence_records WHERE document_id = %s ORDER BY sentence_index', (doc.document_id[0],))",
"""MD:## Attribution: crediting everything to the note's author hides who really said it""",
"""a = sql('SELECT document_author_type, attributed_to, count(*) FROM rpt.fact_evidence GROUP BY 1, 2 ORDER BY 1, 3 DESC')
a""",
"""clin = a[a.document_author_type == 'clinician']
share = clin.groupby('attributed_to')['count'].sum() / clin['count'].sum() * 100
print(f"In clinician-signed documents, {100 - share.get('clinician_observed', 0):.1f}% of statements came from someone other than the clinician.")
print("A system that credits every statement to the note's author gets all of those wrong.")""",
"""MD:## Links by type and rule""",
"sql('SELECT relationship_type, rule, count(*) FROM ygg.relationships GROUP BY 1, 2 ORDER BY 3 DESC')",
"""MD:## Contradictions that need a clinician

PHQ-9 item 9 says the patient has thoughts of self-harm, but a note in the same stay records no suicidal ideation.""",
"""sql('''SELECT r.patient_id, a.total_score AS phq9, a.item_scores[9] AS item9, left(e.evidence_text, 120) AS note_says
       FROM ygg.relationships r JOIN loom.assessments a ON a.assessment_id = r.source_id
       JOIN loom.evidence_records e ON e.evidence_id = r.target_id
      WHERE r.relationship_type = 'contradicts' AND r.source_kind = 'assessment' LIMIT 8''')""",
"""MD:## Corrections keep the original""",
"""sql('''SELECT orig.evidence_id AS original, orig.attributed_to AS was, corr.attributed_to AS corrected_to,
              orig.recorded_at::date AS original_date, corr.recorded_at::date AS corrected_on, left(orig.evidence_text, 80) AS statement
         FROM ygg.relationships r JOIN loom.evidence_records corr ON corr.evidence_id = r.source_id
         JOIN loom.evidence_records orig ON orig.evidence_id = r.target_id
        WHERE r.relationship_type = 'corrects' LIMIT 6''')""",
"""MD:Trying to edit the original instead fails:""",
"""try:
    sql(\"UPDATE loom.evidence_records SET attributed_to = 'family_reported' WHERE evidence_id = 'EV000001'\")
except Exception as e:
    print('Rejected:', str(e).splitlines()[0])""",
"""MD:**Not measured yet:** attribution accuracy on this real text. MTSamples and Counsel Chat have no gold labels,
so a hand-labelled sample (for example 200 statements, two annotators, Cohen's kappa) is the next step.""",
])

NOTEBOOKS["04_sovereign_vault_tamper.ipynb"] = nb([
"""MD:# 4. Sovereign Vault: proving nothing was changed

Every new document, score, evidence row and link writes an audit event. Each event stores the SHA-256 of
the previous event, so changing any old entry breaks the chain from that point on.""",
SETUP,
"sql('SELECT * FROM rpt.integrity_status')",
"sql('SELECT audit_id, occurred_at, actor_id, action, resource_type, resource_id, left(previous_hash, 12) AS prev, left(current_hash, 12) AS curr FROM svault.audit_events ORDER BY audit_id LIMIT 8')",
"""MD:## Test 1: the log refuses edits""",
"""for stmt in ["UPDATE svault.audit_events SET action = 'X' WHERE audit_id = 1",
             "DELETE FROM svault.audit_events WHERE audit_id = 1",
             "UPDATE loom.source_documents SET content_text = 'edited' WHERE document_id = 'D00001'"]:
    try:
        sql(stmt); print('ALLOWED (bad):', stmt)
    except Exception as e:
        print('Rejected:', stmt, '->', str(e).splitlines()[0])""",
"""MD:## Test 2: an administrator bypasses the guard and edits history

We do this inside a transaction and roll it back, so the database is unchanged afterwards.""",
"""import psycopg2, os
c = psycopg2.connect(dbname=os.environ.get('PGDATABASE', 'raha'))
cur = c.cursor()
cur.execute('ALTER TABLE svault.audit_events DISABLE TRIGGER audit_events_append_only')
cur.execute(\"UPDATE svault.audit_events SET details = details || '{\\\"note\\\": \\\"quietly changed\\\"}' WHERE audit_id = 500\")
cur.execute('SELECT audit_id, problem FROM svault.verify_chain() LIMIT 3')
print('verify_chain finds:', cur.fetchall())
cur.execute('ALTER TABLE loom.source_documents DISABLE TRIGGER source_documents_append_only')
cur.execute(\"UPDATE loom.source_documents SET content_text = content_text || ' (altered)' WHERE document_id = 'D00010'\")
cur.execute('SELECT document_id, left(stored_hash, 12), left(actual_hash, 12) FROM svault.verify_documents()')
print('verify_documents finds:', cur.fetchall())
c.rollback(); c.close()
print('rolled back')""",
"""MD:After the rollback the chain is valid again:""",
"sql('SELECT * FROM svault.chain_status()')",
"""MD:## Detection rate over many random edits

Change 30 random audit entries one at a time (each rolled back) and check that verify_chain names exactly the changed entry.""",
"""import random
random.seed(2026)
n_events = int(sql('SELECT count(*) FROM svault.audit_events').iloc[0, 0])
hits = 0
for aid in random.sample(range(1, n_events + 1), 30):
    c = psycopg2.connect(dbname=os.environ.get('PGDATABASE', 'raha')); cur = c.cursor()
    cur.execute('ALTER TABLE svault.audit_events DISABLE TRIGGER audit_events_append_only')
    cur.execute(\"UPDATE svault.audit_events SET resource_id = resource_id || 'x' WHERE audit_id = %s\", (aid,))
    cur.execute('SELECT audit_id FROM svault.verify_chain() LIMIT 1')
    first = cur.fetchone()
    hits += int(first is not None and first[0] == aid)
    c.rollback(); c.close()
print(f'{hits} of 30 edits detected at the exact entry')""",
])

NOTEBOOKS["05_leakage_experiment.ipynb"] = nb([
"""MD:# 5. The leakage experiment on real outcomes, with a locked test set

**Question:** does a risk model look better in testing than it can be in real use, when its features ignore *when* each fact was recorded?

Two real cohorts, each with its own real outcome (never filled):

| Cohort | Patients | Outcome | Prediction time |
| --- | --- | --- | --- |
| MIMIC-IV demo (1 hospital) | 100 | new hospital or ED visit, or death, within 30 days of discharge | 24 h after admission |
| eICU demo (186 hospitals) | 1,841 | death before hospital discharge | 24 h after ICU admission |

**Locked test set**, chosen before any model is fitted and never used for training or model choice:
25 MIMIC patients, and every patient of a group of whole eICU hospitals (an unseen-hospital test).
The rest is the development set, used for repeated grouped cross-validation.

The experiment is run by `database/etl/evaluate.py`; this notebook reads its results from the database.""",
SETUP,
"sql(\"SELECT cohort, key, value FROM rpt.model_design WHERE key IN ('task', 'stays', 'prevalence', 'development', 'held_out_test', 'held_out_rule', 'cross_validation') ORDER BY cohort, key\")",
"sql('SELECT cohort, split, count(*) AS patients FROM rpt.data_split GROUP BY 1, 2 ORDER BY 1, 2')",
"""MD:## What each condition lets in

Facts each condition can see that were **not yet recorded** at the prediction time.""",
"sql('SELECT * FROM rpt.leakage_audit WHERE facts_not_yet_recorded > 0 ORDER BY cohort, feature_condition, fact_type')",
"""MD:## Results with 95% confidence intervals

*Validation* = scored on the same kind of features it was trained on (what a paper would report).
*Deployment* = scored on as-of features (what a live system can see). *Gap* = validation minus deployment.""",
"""r = sql(\"SELECT * FROM rpt.model_results WHERE metric IN ('auroc','brier','calibration_slope','auroc_validation_minus_deployment')\")
def table(cohort, split):
    d = r[(r.cohort == cohort) & (r.split == split)]
    show = d[d.metric == 'auroc'].pivot_table(index=['model', 'feature_condition'], columns='scored_on', values='value').round(3)
    gap = d[d.metric == 'auroc_validation_minus_deployment'].set_index(['model', 'feature_condition'])[['value', 'ci95_low', 'ci95_high']].round(3)
    return show.join(gap.rename(columns={'value': 'gap', 'ci95_low': 'gap_ci_low', 'ci95_high': 'gap_ci_high'}))
table('eicu', 'cross_validation')""",
"table('eicu', 'held_out_test')",
"table('mimic', 'cross_validation')",
"table('mimic', 'held_out_test')",
"""a = r[r.metric == 'auroc']
fig, axes = plt.subplots(1, 2, figsize=(11, 4), sharey=True)
conds = ['as_of', 'event_time', 'no_filter']
for ax, split in zip(axes, ['cross_validation', 'held_out_test']):
    d = a[(a.cohort == 'eicu') & (a.model == 'gradient_boosting') & (a.split == split)]
    for j, (scored, c) in enumerate([('validation', BLUE), ('deployment', ORANGE)]):
        s = d[d.scored_on == scored].set_index('feature_condition').loc[conds]
        x = [i + (j - 0.5) * 0.28 for i in range(3)]
        ax.errorbar(x, s.value, yerr=[s.value - s.ci95_low, s.ci95_high - s.value], fmt='o', color=c, ms=7, capsize=3, lw=1.5,
                    label=('reported in testing' if scored == 'validation' else 'on what was known at 24 h'))
    ax.axhline(0.5, color=MUTED, lw=1, ls='--')
    ax.set_xticks(range(3)); ax.set_xticklabels(['as-of (RAHA)', 'event time', 'no filter'])
    ax.set_title('development, cross-validation' if split == 'cross_validation' else 'locked test: unseen hospitals')
axes[0].set_ylabel('AUROC (95% CI)'); axes[0].legend(loc='lower left'); axes[0].set_ylim(0.45, 1.0)
fig.suptitle('eICU in-hospital death, gradient-boosted trees: the leaky model is promised more than it delivers', fontweight='bold')
plt.tight_layout(); plt.show()""",
"""MD:## Calibration and Brier score

Brier: lower is better; the baseline row predicts the development prevalence for everyone. Calibration slope: 1 is ideal; below 1 means predictions are too extreme.""",
"""cal = r[r.metric.isin(['brier', 'calibration_slope']) & (r.scored_on == 'deployment')].pivot_table(index=['cohort', 'split', 'model', 'feature_condition'], columns='metric', values='value').round(3)
base = sql(\"SELECT cohort, split, round(value::numeric, 3) AS baseline_brier FROM rpt.model_results WHERE model = 'prevalence_baseline' AND metric = 'brier'\")
cal.reset_index().merge(base, on=['cohort', 'split'])""",
"""MD:## Which features change when the time filter is removed""",
"sql(\"SELECT cohort, feature, round(pct_stays_differs_from_as_of::numeric, 1) AS pct_stays_changed FROM rpt.model_features WHERE feature_condition = 'no_filter' AND pct_stays_differs_from_as_of > 0 ORDER BY 1, 3 DESC\")",
"""MD:## Reading the result

1. **Leakage is large on real data and holds on unseen hospitals.** In eICU, the unfiltered model reports a much higher AUROC than it achieves on what was actually known at 24 hours; the confidence interval of the gap excludes zero both in cross-validation and on the locked hospital test set.
2. **The shortcut "filter by event time" is almost harmless here, but not free**: eICU diagnoses are entered hours after admission, so it still lets in thousands of facts that were not yet known.
3. **With as-of features, the test score is the deployment score** by construction (gap 0).
4. **The honest RAHA model is useful in eICU** (AUROC about 0.75 in development and 0.80 on unseen hospitals) and **not useful in MIMIC** (100 patients; intervals include 0.5). Small cohorts give unstable results; that is why the second cohort was added.
5. The experiment tests the architecture, not a psychiatric crisis model: the psychiatric text and scores are real but linked by rule.""",
])

if __name__ == "__main__":
    for name, n in NOTEBOOKS.items():
        nbf.write(n, HERE / name)
        print("wrote", name)
