# RAHA scores, metrics and tests, explained

This page explains every number the RAHA demo shows: why it is used, the research behind it, how it was tested, and how to say it in plain words. All results below come from `database/etl/evaluate.py` and `database/tests/` run on the database built from open data (seed 2026): 1,941 real patients from 187 hospitals (MIMIC-IV demo and eICU demo). The experiment itself uses fewer: 1,621 eICU patients (the main analysis) and 100 MIMIC patients, those with a stay that has an outcome and a prediction time. They are in the `rpt.model_results`, `rpt.leakage_audit` and `rpt.data_split` tables.

## 1. The idea in one paragraph

A hospital record is not written all at once. A blood sample taken at 10:00 may be stored at 11:05; a diagnosis made during a stay is usually coded only at discharge; a note may be signed two days later. RAHA stores **two times for every fact**: when it happened (`event_time`) and when the system learned it (`recorded_at`). A risk model may only see facts whose `recorded_at` is before the moment of prediction. If a model is trained without that rule, it quietly learns from the future and looks better in testing than it can ever be in use.

## 2. Clinical scores stored in the record

| Score | Why RAHA uses it | Research behind it | In plain words |
| --- | --- | --- | --- |
| **PHQ-9** (0-27) | Most widely used depression questionnaire; the trend over time is a core risk signal | Kroenke, Spitzer and Williams (2001), *J Gen Intern Med* 16:606-613. At a cut-off of 10, sensitivity and specificity were both 88% for major depression. Severity bands at 5, 10, 15, 20 | Nine questions about the last two weeks, each 0-3. Higher means more depressed. 10 or more usually means a clinician should look closer |
| **PHQ-9 item 9** | Asks about thoughts of being better off dead or of self-harm; any answer above 0 is a safety flag | Simon et al. (2013), *Psychiatric Services* 64:1195-1202: item 9 answers predicted later suicide attempts and deaths | One question that, if answered yes, means someone asks follow-up safety questions the same day |
| **GAD-7** (0-21) | Anxiety often comes with depression and changes risk | Spitzer et al. (2006), *Arch Intern Med* 166:1092-1097. Cut-off 10: sensitivity 89%, specificity 82% | Seven questions about worry and nervousness; 10 or more suggests an anxiety disorder |

In this database, PHQ-9 answers are **real answers from the NHANES 2017-2018 survey**, each one from a single respondent of the same sex and age band as the patient (respondents with a total of 10 or more are used for patients with a depression diagnosis). The test `test_linked_phq9_matches_nhanes_donor` checks every score against the published file. GAD-7 values are **filled** by a stated rule. They show how RAHA stores and dates a score; they are not that patient's own score.

## 3. Metrics that test RAHA

| Metric | Why | Research | In plain words |
| --- | --- | --- | --- |
| **Recording lag** | Shows on real data that event time and recorded time differ | Measured directly: MIMIC storetime minus charttime; eICU nurse entry time minus chart time, lab revision time minus result time | How long after something happened the hospital system knew about it |
| **Reconstruction exactness** | Proves the as-of query returns exactly what was known on a past date | Pass/fail per checkpoint; 7,764 checkpoints (4 per patient) | Rebuild the record for a past date and compare it, fact by fact, with a fingerprint saved on that date |
| **Leak count** | Proves the as-of filter works | Count of returned facts with `recorded_at` after the as-of time | Any number above 0 means the model could see the future |
| **AUROC** | Standard measure of how well a model ranks people by risk | Hanley and McNeil (1982), *Radiology* 143:29-36 | Take one patient who had the outcome and one who did not. AUROC is how often the model gives the first a higher risk. 0.5 is a coin toss, 1.0 is perfect |
| **Brier score** | AUROC ignores whether the probabilities are believable | Brier (1950), *Monthly Weather Review* 78:1-3 | Average squared gap between predicted chance and what happened. Lower is better. Always compare with predicting the average rate for everyone (the baseline rows) |
| **Calibration slope** | A model can rank well but overstate risk | Van Calster et al. (2019), *BMC Medicine* 17:230 | 1.0 is ideal. Below 1 means the model's predictions are too extreme (overfitting) |
| **Leakage gap** | RAHA's main claim | Kaufman, Rosset and Perlich (2012), *ACM TKDD* 6(4):15, on leakage in data mining | Test score minus the score on only what was known at the time. A big gap means the test was quietly cheating |
| **Hash chain check** | Proves the audit log shows any edit | Haber and Stornetta (1991), *J Cryptology* 3:99-111 | Each log entry includes a fingerprint of the one before it, so changing any old entry breaks every fingerprint after it |
| **95% confidence interval** | Shows how sure we are with a finite sample | Efron (1979), *Annals of Statistics* 7:1-26 (bootstrap) | If we repeated the study on new patients like these, the true value would usually fall in this range |

Reporting follows the TRIPOD+AI statement (Collins et al., 2024, *BMJ* 385:e078378) where it applies.

## 4. The leakage experiment: design

| | MIMIC cohort | eICU cohort |
| --- | --- | --- |
| Patients, hospitals | 100 patients, 1 hospital | 1,621 patients in the analysis (1,841 patients, 186 hospitals in the database) |
| Stays | 275 hospital stays | 1,895 hospital stays still in hospital 24 h after ICU admission |
| Outcome (real, never filled) | new hospital or ED visit, or death, within 30 days of discharge: 89 (32.4%) | death before hospital discharge: 135 (7.1%) |
| Prediction time | 24 h after admission (or discharge if sooner) | 24 h after the first ICU admission |
| Locked test set | 25 patients (80 stays, 31 outcomes), drawn at random, stratified by outcome | every patient of 33 whole hospitals (299 patients, 381 stays, 18 deaths): hospitals never seen in training |
| Development set | 75 patients, 195 stays | 1,322 patients, 1,514 stays |
| Cross-validation | 5 folds by patient, repeated 20 times | 5 folds by patient, repeated 10 times |

- **Features** (25, same definitions in every condition and cohort): age, sex, prior stays, hours observed, diagnosis counts and depression / alcohol / self-harm flags, last creatinine, haemoglobin, white cells and sodium, highest heart rate, lowest systolic pressure and oxygen saturation, counts of results and abnormal labs, medication and psychotropic orders, latest PHQ-9 and item 9, counts of suicidal-ideation and alcohol statements in notes.
- **Three feature conditions**: `as_of` (only facts with `recorded_at` before the prediction time: RAHA); `event_time` (facts whose event happened before the prediction time, even if written down later); `no_filter` (every fact of the stay up to discharge: a typical retrospective extract).
- **Models**: L2 logistic regression (C = 0.1), gradient-boosted trees (150 trees, depth 2), and a baseline that predicts the development prevalence for everyone.
- **No peeking**: the test set is drawn before any model is fitted; missing values are filled with medians from the development set only; model settings were fixed before the test set was scored.
- **Scoring**: each model is scored on its own condition ("in testing", what a paper would report) and on as-of features ("on what was known", what a live system would see). In cross-validation the out-of-fold predictions are averaged over repeats; on the test set one model, fitted on all development data, is scored once.
- **Uncertainty**: 95% intervals from 1,000 patient-level bootstrap resamples.

## 5. The leakage experiment: what the shortcut lets in

Facts each condition can see that were **not yet recorded** at the prediction time (`rpt.leakage_audit`):

| Cohort | Condition | Diagnoses | Lab and vital results | Medication orders | Note statements |
| --- | --- | --- | --- | --- | --- |
| both | as_of | 0 | 0 | 0 | 0 |
| MIMIC | event_time | 4,200 | 871 | 36 | 409 |
| MIMIC | no_filter | 4,210 | 121,989 | 9,759 | 409 |
| eICU | event_time | 10,832 | 2,465 | 151 | 349 |
| eICU | no_filter | 13,055 | 386,036 | 25,520 | 369 |

The event-time shortcut looks safe but still lets in thousands of diagnoses: MIMIC codes diagnoses at discharge, and in eICU half of all diagnosis entries, repeats included, are made more than 22 hours after ICU admission (the first entry of each diagnosis in a stay has a median of 1.6 hours, and 10% come after 24 hours).

## 6. The leakage experiment: results

AUROC with 95% intervals. "Gap" = AUROC in testing minus AUROC on what was known at the prediction time.

**eICU, in-hospital death (the main result)**

| Model | Features | Split | AUROC in testing | AUROC on what was known | Gap |
| --- | --- | --- | --- | --- | --- |
| Gradient-boosted trees | no_filter | cross-validation | 0.829 (0.786 to 0.868) | 0.703 (0.655 to 0.747) | **+0.126 (+0.089 to +0.165)** |
| Gradient-boosted trees | no_filter | locked test, unseen hospitals | 0.900 (0.811 to 0.966) | 0.773 (0.662 to 0.867) | **+0.126 (+0.033 to +0.219)** |
| Gradient-boosted trees | as_of | cross-validation | 0.745 (0.696 to 0.789) | 0.745 | 0 by design |
| Gradient-boosted trees | as_of | locked test, unseen hospitals | 0.795 (0.677 to 0.891) | 0.795 | 0 by design |
| Logistic regression | no_filter | cross-validation | 0.836 (0.797 to 0.871) | 0.714 (0.664 to 0.761) | +0.123 (+0.086 to +0.160) |
| Logistic regression | no_filter | locked test | 0.881 (0.774 to 0.958) | 0.815 (0.690 to 0.915) | +0.067 (+0.007 to +0.150) |
| Logistic regression | as_of | locked test | 0.778 (0.659 to 0.880) | 0.778 | 0 by design |
| Either model | event_time | both splits | 0.73 to 0.80 | within 0.013 | intervals include 0 |

Brier score on what was known (lower is better): as-of models 0.067 in cross-validation and 0.042 on the test hospitals, against 0.071 and 0.046 for the prevalence baseline. Calibration slope of the as-of boosted trees: 0.91 (cross-validation), 1.04 (test). The leaky models are over-confident when used for real (slope 0.51 to 0.63).

**MIMIC, 30-day return or death (small cohort)**

| Model | Features | Split | AUROC in testing | AUROC on what was known | Gap |
| --- | --- | --- | --- | --- | --- |
| Gradient-boosted trees | no_filter | cross-validation | 0.639 (0.562 to 0.718) | 0.543 (0.470 to 0.625) | +0.096 (+0.013 to +0.179) |
| Gradient-boosted trees | no_filter | locked test | 0.629 (0.550 to 0.768) | 0.578 (0.480 to 0.706) | +0.051 (-0.049 to +0.145) |
| Gradient-boosted trees | as_of | locked test | 0.570 (0.501 to 0.677) | 0.570 | 0 by design |
| Logistic regression | as_of | cross-validation | 0.436 (0.347 to 0.544) | 0.436 | 0 by design |

How to read it:

1. **Leakage is real, large and survives a test on unseen hospitals.** In eICU the unfiltered model reports about 0.83 in cross-validation and 0.90 on new hospitals, but on what was known at 24 hours it scores 0.70 and 0.77. The gap of 0.126 has an interval that excludes zero in both. A team that reported 0.90 would promise far more than the model delivers.
2. **The leaky model is the "best" model on paper**, so its test score overstates what it will do in use. The as-of filter gives an honest score; it does not reliably give a better model (on the locked eICU test set, logistic regression trained on unfiltered data scores 0.815 on what was known, against 0.778 for the as-of version, with wide overlapping intervals).
3. **With RAHA's as-of features, the test score is the deployment score** by design, and the honest model is useful in eICU (AUROC about 0.75 to 0.80, well calibrated, Brier slightly better than the baseline).
4. **Honest limit: MIMIC is too small.** With 75 development patients, models are near chance and intervals are wide; the MIMIC gap is significant in cross-validation only. That is why the eICU cohort (1,621 patients analysed) was added. The eICU test set has only 18 deaths, so its intervals are wide too.
5. **This is not a psychiatric crisis model.** The outcomes are real ICU and hospital outcomes; the psychiatric text and scores are real but attached by rule. The experiment tests the architecture.

**Re-running it.** `evaluate.py` does not reproduce these figures to the last digit. Lab results that share a timestamp have no fixed order, and scikit-learn versions differ slightly. In re-runs with scikit-learn 1.8.0 and 1.9.1, eICU AUROCs moved by at most 0.007 and no conclusion changed.

## 7. Database tests (18, all passing)

Run with `python -m pytest database/tests -v`. Each test rolls back its changes.

| Test | What it proves |
| --- | --- |
| sourced counts match staging | No MIMIC or eICU row is silently dropped; at least 313 patients |
| as-of never returns future rows | Every patient x 20 dates: 0 leaked rows |
| event-time shortcut does leak | The leak test is able to fail (control) |
| rebuild matches every checkpoint | 7,764 of 7,764 past states rebuilt exactly |
| correction adds rows and keeps original | Corrections append; the original stays |
| history cannot be edited (6 cases) | UPDATE, DELETE and TRUNCATE on documents, evidence, links and the audit log are rejected |
| audit chain is valid | Every hash links to the one before |
| tampering with an audit entry is detected | Bypassing the trigger and editing entry 500 is caught, and entry 500 is named |
| tampering with a document is detected | Editing one note's text is caught, and that note is named |
| every column has provenance | All loom, ygg and svault columns are in the data dictionary |
| outcomes are never filled | Every MIMIC label is recomputed from encounters and deaths; every eICU label equals the published discharge status |
| linked PHQ-9 matches NHANES donor | Every PHQ-9 equals its respondent's published answers |
| linked text is unchanged | Every note equals its MTSamples source text |

## 8. Attribution: what is measured and what is not yet

Each extracted statement is labelled as clinician-observed, patient-reported, family-reported or AI-generated by cue rules (`build.py`, `extract`). The chapter's 97.6% attribution accuracy was measured against generator labels on synthetic notes. MTSamples and Counsel Chat have no gold attribution labels, so accuracy on this real text needs a hand-labelled sample (for example 200 statements labelled by two people, with Cohen's kappa for agreement). That is listed as next work rather than reported as a number.
