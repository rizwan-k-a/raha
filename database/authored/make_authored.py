"""Authored demonstration cases for RAHA: 5 patients, 20 timeline records (documents and scores).

These are NOT real patients. They were written by the project team so the web app can show the full
patient -> doctor -> handover loop on present-day dates, in an Indian setting. They are marked
source_dataset = 'raha_authored', carry no loom.outcomes row and sit in no training or test split,
so no model ever sees them. Names are fictional. Religion is recorded as the person would describe it
and is never used by any rule.

Usage:  python database/authored/make_authored.py   ->  writes database/authored/authored_cases.sql
Then:   psql -f database/authored/authored_cases.sql   (after database/app/app_api.sql)
"""
import hashlib
import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
LEXICON = json.loads((HERE.parent / "etl" / "lexicon.json").read_text())
IST = timezone(timedelta(hours=5, minutes=30))


def t(s):
    return datetime.strptime(s, "%Y-%m-%d %H:%M").replace(tzinfo=IST)


# ------------------------------------------------------------------ extraction (same rules as build.py, v2 fixes)
EXTRA_TERMS = {
    "depression": "low_mood", "depressed": "low_mood", "low mood": "low_mood", "suicidal ideation": "suicidal_ideation",
    "suicidal thoughts": "suicidal_ideation", "thoughts of harming myself": "suicidal_ideation",
    "passive death wishes": "suicidal_ideation", "homicidal": "homicidal_ideation", "hallucinations": "hallucinations",
    "hearing voices": "auditory_hallucinations", "voices": "auditory_hallucinations",
    "alcohol": "alcohol_use", "drinking": "alcohol_use", "cannabis": "cannabis_use", "cannabinoids": "cannabis_use", "ganja": "cannabis_use",
    "codeine": "opioid_use", "cough syrup": "opioid_use", "alprazolam": "benzodiazepine_use",
    "anxious": "anxiety", "worry": "anxiety", "panic attacks": "panic", "insomnia": "insomnia", "poor sleep": "insomnia",
    "broken sleep": "insomnia", "hopeless": "hopelessness", "guilt": "guilt", "guilty": "guilt",
    "self-harm": "self_harm", "overdose": "overdose", "psychosis": "psychosis", "psychotic symptoms": "psychosis",
    "persecutory": "paranoid_ideation", "paranoid": "paranoid_ideation", "mania": "elevated_mood", "manic": "elevated_mood",
    "pressured speech": "pressured_speech", "grandiose": "grandiosity", "crying": "low_mood", "tearful": "low_mood",
    "withdrawal": "substance_withdrawal", "tremor": "tremor", "blackouts": "alcohol_blackout", "craving": "craving",
    "agitation": "agitation", "agitated": "agitation", "seizures": "seizure", "confusion": "confusion",
}
TERMS = {**{k.lower(): v for k, v in LEXICON.items()}, **EXTRA_TERMS}
TERM_RE = re.compile(r"\b(" + "|".join(sorted(map(re.escape, TERMS), key=len, reverse=True)) + r")\b", re.I)
SENT_SPLIT = re.compile(r"(?<=[.!?])\s+(?=[A-Z])")
NEG_RE = re.compile(r"\b(no|not|denies|denied|deny|negative for|without|free of|never|don't|do not|no longer)\b[^.;:]{0,40}$", re.I)
NEG_AFTER_RE = re.compile(r"^[^.;]{0,6}[:\-]\s*(the patient\s+)?(denies|denied|absent|none|negative|nil)\b", re.I)
POSS_RE = re.compile(r"\b(possible|possibly|probable|likely|rule out|r/o|questionable|suspected)\b[^.;:]{0,40}$", re.I)
HIST_RE = re.compile(r"\b(history of|h/o|past|previous|prior|in the past|used to)\b[^.;:]{0,40}$", re.I)
FAMILY_RE = re.compile(r"\b(mother|father|wife|husband|daughter|son|sister|brother|family|friend|roommate|partner)\b[^.]{0,30}\b(reports?|reported|states?|stated|says|said|notes?|noted|describes?|is concerned)\b", re.I)
PATIENT_RE = re.compile(r"\b(patient|pt|he|she|they)\b[^.]{0,20}\b(reports?|reported|states?|stated|says|said|complains?|complained|endorses?|endorsed|denies|denied|describes?|feels|admits?)\b", re.I)


def extract(text, doc_type):
    out, pos = [], 0
    for si, sent in enumerate(SENT_SPLIT.split(text)):
        start = text.find(sent, pos)
        pos = start + len(sent)
        if doc_type == "ai_summary":
            who = "ai_generated"
        elif doc_type == "patient_statement":
            who = "patient_reported"
        elif FAMILY_RE.search(sent):
            who = "family_reported"
        elif PATIENT_RE.search(sent):
            who = "patient_reported"
        else:
            who = "clinician_observed"
        seen = set()
        for m in TERM_RE.finditer(sent):
            concept = TERMS[m.group(1).lower()]
            if concept in seen:
                continue
            seen.add(concept)
            before, after = sent[:m.start()], sent[m.end():]
            status = ("negated" if NEG_RE.search(before) or NEG_AFTER_RE.search(after) else "possible" if POSS_RE.search(before)
                      else "historical" if HIST_RE.search(before) else "present")
            out.append(dict(si=si, s=start + m.start(), e=start + m.end(), text=sent.strip()[:500], concept=concept,
                            status=status, who=who, conf=0.9 if who in ("clinician_observed", "ai_generated") else 0.75))
    return out


# ------------------------------------------------------------------ the five people
PATIENTS = [
    dict(pid="A0001", enc="AE0001", name="Arjun Menon", sex="male", born=1988, city="Kochi, Kerala", religion="Hindu",
         langs="Malayalam, English", job="Bank branch manager",
         summary="Alcohol dependence, admitted for supervised withdrawal; wife and daughter involved in care.",
         service="Psychiatry, de-addiction ward", origin="hosp", start=t("2026-11-24 09:40"), end=None),
    dict(pid="A0002", enc="AE0002", name="Fatima Shaikh", sex="female", born=1999, city="Mumbai, Maharashtra", religion="Muslim",
         langs="Hindi, Urdu, Marathi", job="Primary school teacher, on maternity leave",
         summary="Postnatal depression seven weeks after her first child; breastfeeding; followed in perinatal clinic.",
         service="Perinatal psychiatry clinic", origin="hosp", start=t("2026-11-10 11:15"), end=None),
    dict(pid="A0003", enc="AE0003", name="Harpreet Kaur", sex="female", born=1980, city="Ludhiana, Punjab", religion="Sikh",
         langs="Punjabi, Hindi", job="Runs a tailoring business",
         summary="Generalised anxiety with three years of non-prescribed alprazolam use; supervised taper and CBT.",
         service="Psychiatry outpatient clinic", origin="hosp", start=t("2026-11-03 10:30"), end=None),
    dict(pid="A0004", enc="AE0004", name="Anita D'Souza", sex="female", born=1974, city="Mangaluru, Karnataka", religion="Christian (Catholic)",
         langs="Konkani, Kannada, English", job="Retired staff nurse",
         summary="Bipolar I disorder, manic episode after stopping lithium; inpatient; lithium level needs careful reading.",
         service="Acute psychiatry ward", origin="hosp", start=t("2026-11-20 19:05"), end=None),
    dict(pid="A0005", enc="AE0005", name="Tenzin Norbu", sex="male", born=2004, city="Bengaluru, Karnataka", religion="Buddhist",
         langs="Tibetan, English, Hindi", job="Third-year engineering student",
         summary="First-episode psychosis with daily cannabis use during exams; first denied use, later disclosed it.",
         service="Emergency department, then psychiatry ward", origin="ed", start=t("2026-11-26 22:10"), end=None),
]

# 20 records: (pid, id, kind, type/instrument, title, author, event, recorded, text or scores)
RECORDS = [
    # Arjun: alcohol withdrawal
    ("A0001", "AD0001", "doc", "psychiatric_note", "Admission assessment, de-addiction ward", "C02", "2026-11-24 09:40", "2026-11-24 13:20",
     "Thirty-eight year old bank manager brought by his wife. Drinking about twelve standard drinks a day for six years, mostly brandy after work; last drink at 22:00 last night. "
     "Now has tremor, sweating and an anxious mood, CIWA-Ar 18. He denies hallucinations and there is no history of seizures. "
     "His wife reports two blackouts this year and missed days at work. He denies suicidal ideation. "
     "Impression: alcohol dependence syndrome with an uncomplicated withdrawal state. Plan: chlordiazepoxide symptom-triggered loading then fixed taper, thiamine 200 mg IV three times daily before any glucose, LFTs and GGT."),
    ("A0001", "AA0001", "phq", "PHQ-9", "PHQ-9 on the ward", "C05", "2026-11-26 10:00", "2026-11-26 10:25", [1, 2, 1, 2, 1, 2, 1, 0, 0]),
    ("A0001", "AD0002", "doc", "patient_statement", "Patient's own words, day 5", "PT", "2026-11-28 17:30", "2026-11-28 17:42",
     "I still feel shaky in the mornings but much less than before. I want to stop drinking for my daughter. I feel guilty about what my family went through. "
     "I am worried about my job. I don't have any thoughts of harming myself."),
    ("A0001", "AD0003", "doc", "clinical_note", "Family meeting with social worker", "C07", "2026-11-29 15:00", "2026-11-29 18:10",
     "Family meeting with Mr Menon and his wife. His wife reports that he hid bottles in the car and at the office. Craving is present in the evenings. "
     "Discussed relapse prevention and naltrexone 50 mg daily once LFTs are reviewed; he agrees. Linked to a Malayalam-speaking AA group in Kochi and to the employee assistance programme."),
    # Fatima: postnatal depression
    ("A0002", "AD0004", "doc", "psychiatric_note", "Perinatal clinic, first assessment", "C01", "2026-11-10 11:15", "2026-11-10 16:40",
     "Twenty-seven year old teacher, seven weeks after the birth of her first child, exclusively breastfeeding. Low mood most of the day, tearful, poor sleep even when the baby sleeps, and guilt that she is not a good mother. "
     "EPDS 17. She reports passive death wishes without plan or intent and no self-harm. She denies psychotic symptoms. Her husband says she has stopped eating with the family. "
     "Impression: depressive episode with postnatal onset, moderate to severe. Plan: sertraline 50 mg daily (compatible with breastfeeding), safety plan with husband and mother-in-law, review in one week."),
    ("A0002", "AA0002", "phq", "PHQ-9", "PHQ-9 at first visit", "C01", "2026-11-10 11:30", "2026-11-10 11:35", [2, 3, 3, 2, 2, 3, 2, 1, 1]),
    ("A0002", "AD0005", "doc", "clinical_note", "Nurse telephone follow-up", "C05", "2026-11-13 12:00", "2026-11-13 12:35",
     "Telephone review. Her husband reports she is eating with the family again. Sleep remains poor. Safety plan re-read together; the patient denies suicidal thoughts today. "
     "Mild nausea from sertraline in the first two days only, now settled."),
    ("A0002", "AA0003", "phq", "PHQ-9", "PHQ-9 at two-week review", "C01", "2026-11-24 11:00", "2026-11-24 11:05", [1, 2, 2, 1, 1, 2, 1, 0, 0]),
    # Harpreet: GAD with alprazolam dependence
    ("A0003", "AD0006", "doc", "psychiatric_note", "Outpatient assessment", "C01", "2026-11-03 10:30", "2026-11-03 14:15",
     "Forty-six year old who runs a tailoring business. Constant worry about money, her son's studies and her health for over a year, with muscle tension and broken sleep. "
     "She has taken alprazolam 1.5 to 2 mg a day for three years, bought without a prescription; she tried to stop twice and had rebound anxiety and insomnia. "
     "There is no history of seizures. She denies low mood and denies suicidal ideation. GAD-7 17. "
     "Impression: generalised anxiety disorder; sedative dependence. Plan: switch to clonazepam 0.5 mg twice daily with a slow taper over eight weeks, escitalopram 5 mg rising to 10 mg, CBT with the clinic psychologist."),
    ("A0003", "AA0004", "gad", "GAD-7", "GAD-7 at assessment", "C01", "2026-11-03 10:45", "2026-11-03 10:50", [3, 3, 2, 3, 2, 2, 2]),
    ("A0003", "AD0007", "doc", "patient_statement", "Patient's own words, week 2", "PT", "2026-11-17 21:10", "2026-11-17 21:16",
     "My sleep is still broken but I can fall asleep without the tablet from the chemist. I have not bought alprazolam for ten days. "
     "My husband says I am calmer in the shop. The worry comes back at night."),
    ("A0003", "AD0008", "doc", "clinical_note", "CBT session 3", "C06", "2026-11-24 16:00", "2026-11-24 19:30",
     "Third CBT session. Worry diary shows most worry between 22:00 and midnight about the business loan. Practised worry postponement and progressive muscle relaxation. "
     "Clonazepam taper on schedule at 0.25 mg in the morning and 0.5 mg at night. No withdrawal symptoms reported."),
    # Anita: bipolar I mania, lithium
    ("A0004", "AD0009", "doc", "psychiatric_note", "Admission, acute ward", "C02", "2026-11-20 19:05", "2026-11-20 23:50",
     "Fifty-two year old retired staff nurse with bipolar I disorder, two previous manic episodes. Stopped lithium two months ago because of hand tremor. "
     "For a week she has slept two hours a night, with pressured speech, irritability and grandiose plans to open a nursing college. Her daughter reports she spent 2.4 lakh rupees on gold jewellery in three days. "
     "She denies hallucinations. No suicidal ideation. Insight partial. YMRS 28. "
     "Impression: bipolar I disorder, current episode manic without psychotic symptoms. Plan: restart lithium carbonate 400 mg twice daily, olanzapine 10 mg at night, 12-hour trough lithium level on day 3, TSH and creatinine."),
    ("A0004", "AD0010", "doc", "clinical_note", "Night nursing note", "C05", "2026-11-21 06:00", "2026-11-21 07:15",
     "Slept about three hours. Awake from 02:30, intrusive with other patients, speech rapid. Accepted olanzapine at night. Calmer by morning."),
    ("A0004", "AD0011", "doc", "ai_summary", "Automated summary for the ward round", "AI01", "2026-11-23 08:00", "2026-11-23 08:01",
     "Summary: elevated mood is improving and sleep is up to five hours. Lithium level 0.4 mmol/L is below the target range; consider raising the dose to 600 mg twice daily."),
    ("A0004", "AD0012", "doc", "addendum_correction", "Correction to the automated summary of 23 November", "C01", "2026-11-23 11:30", "2026-11-23 11:45",
     "Correction to the automated summary of 23 November. The lithium level of 0.4 mmol/L was drawn six hours after the morning dose by mistake, not as a 12-hour trough, so it cannot guide dosing. "
     "Repeat 12-hour trough sent for 24 November. Do not raise the dose before that result."),
    # Tenzin: first-episode psychosis, cannabis
    ("A0005", "AD0013", "doc", "psychiatric_note", "Emergency psychiatry assessment", "C03", "2026-11-26 22:10", "2026-11-27 01:40",
     "Twenty-two year old engineering student brought by his roommate. For two weeks he has been hearing voices commenting on him and believes classmates are hacking his laptop to steal his project. "
     "Poor sleep and has stopped attending classes. He denies cannabis use. His roommate reports he has smoked ganja most nights during exams. He denies suicidal ideation and has no homicidal ideas. "
     "Impression: first-episode psychosis; substance-induced psychotic disorder to be ruled out. Plan: admit, urine drug screen, CBC, LFT, TSH, risperidone 1 mg at night."),
    ("A0005", "AD0014", "doc", "clinical_note", "Morning review, urine drug screen", "C02", "2026-11-27 10:30", "2026-11-27 12:05",
     "Urine drug screen positive for cannabinoids, negative for opiates and amphetamines. Result discussed with the patient, who still says he has not used anything. "
     "Persecutory beliefs unchanged. Risperidone increased to 2 mg at night."),
    ("A0005", "AD0015", "doc", "patient_statement", "Patient's own words", "PT", "2026-11-28 18:00", "2026-11-28 18:06",
     "The voices are quieter today. I smoked ganja most nights during exams. I did not tell the doctor because I was scared of being expelled. I want to finish my degree."),
    ("A0005", "AD0016", "doc", "clinical_note", "Consultant review", "C01", "2026-11-29 11:00", "2026-11-29 13:20",
     "Disclosure of cannabis use noted and the earlier denial is superseded. Voices less frequent, persecutory belief held with less conviction. No extrapyramidal side effects. "
     "Plan: continue risperidone 2 mg, psychoeducation on cannabis and psychosis, family meeting when his parents arrive from Himachal Pradesh, liaise with the college counsellor."),
]

DIAGNOSES = [
    ("A0001", "F10.2", "Mental and behavioural disorders due to use of alcohol: dependence syndrome", "alcohol_use", "2026-11-24 09:40", "2026-11-24 13:20"),
    ("A0001", "F10.3", "Mental and behavioural disorders due to use of alcohol: withdrawal state", "alcohol_use", "2026-11-24 09:40", "2026-11-24 13:20"),
    ("A0002", "F53.0", "Mild mental and behavioural disorders associated with the puerperium (postnatal depression)", "depression", "2026-11-10 11:15", "2026-11-10 16:40"),
    ("A0003", "F41.1", "Generalized anxiety disorder", "anxiety", "2026-11-03 10:30", "2026-11-03 14:15"),
    ("A0003", "F13.2", "Mental and behavioural disorders due to use of sedatives or hypnotics: dependence syndrome", "other_substance_use", "2026-11-03 10:30", "2026-11-03 14:15"),
    ("A0004", "F31.1", "Bipolar affective disorder, current episode manic without psychotic symptoms", "bipolar", "2026-11-20 19:05", "2026-11-20 23:50"),
    ("A0005", "F23.9", "Acute and transient psychotic disorder, unspecified (provisional)", "psychosis", "2026-11-26 22:10", "2026-11-27 01:40"),
    ("A0005", "F12.5", "Mental and behavioural disorders due to use of cannabinoids: psychotic disorder (to be confirmed)", "other_substance_use", "2026-11-29 11:00", "2026-11-29 13:20"),
]

MEDS = [  # pid, name, route, class, start (event), ordered (recorded)
    ("A0001", "Chlordiazepoxide 25 mg four times daily, tapering", "oral", "benzodiazepine", "2026-11-24 11:00", "2026-11-24 10:40"),
    ("A0001", "Thiamine 200 mg three times daily", "intravenous", None, "2026-11-24 10:30", "2026-11-24 10:15"),
    ("A0001", "Naltrexone 50 mg once daily", "oral", "opioid_antagonist", "2026-11-30 09:00", "2026-11-29 18:20"),
    ("A0002", "Sertraline 50 mg once daily", "oral", "ssri", "2026-11-10 21:00", "2026-11-10 16:45"),
    ("A0002", "Sertraline 100 mg once daily", "oral", "ssri", "2026-11-24 21:00", "2026-11-24 11:20"),
    ("A0003", "Clonazepam 0.5 mg twice daily, 8-week taper", "oral", "benzodiazepine", "2026-11-03 21:00", "2026-11-03 14:20"),
    ("A0003", "Escitalopram 5 mg once daily, then 10 mg", "oral", "ssri", "2026-11-04 09:00", "2026-11-03 14:20"),
    ("A0004", "Lithium carbonate 400 mg twice daily", "oral", "mood_stabilizer", "2026-11-20 21:00", "2026-11-20 20:10"),
    ("A0004", "Olanzapine 10 mg at night", "oral", "antipsychotic", "2026-11-20 22:00", "2026-11-20 20:10"),
    ("A0004", "Lorazepam 2 mg as needed for agitation", "oral", "benzodiazepine", "2026-11-20 22:00", "2026-11-20 20:10"),
    ("A0005", "Risperidone 1 mg at night", "oral", "antipsychotic", "2026-11-27 22:00", "2026-11-27 01:45"),
    ("A0005", "Risperidone 2 mg at night", "oral", "antipsychotic", "2026-11-27 22:00", "2026-11-27 12:10"),
]

OBS = [  # pid, code, display, value, text, unit, low, high, event (drawn), recorded (resulted)
    ("A0001", "ciwa_ar", "CIWA-Ar withdrawal score", 18, None, "points", 0, 8, "2026-11-24 09:50", "2026-11-24 10:05"),
    ("A0001", "ciwa_ar", "CIWA-Ar withdrawal score", 12, None, "points", 0, 8, "2026-11-25 08:00", "2026-11-25 08:20"),
    ("A0001", "ciwa_ar", "CIWA-Ar withdrawal score", 6, None, "points", 0, 8, "2026-11-26 08:00", "2026-11-26 08:15"),
    ("A0001", "ciwa_ar", "CIWA-Ar withdrawal score", 3, None, "points", 0, 8, "2026-11-27 08:00", "2026-11-27 08:10"),
    ("A0001", "ggt", "Gamma-glutamyl transferase", 186, None, "U/L", 9, 48, "2026-11-24 10:00", "2026-11-24 18:30"),
    ("A0001", "mcv", "Mean corpuscular volume", 104, None, "fL", 80, 100, "2026-11-24 10:00", "2026-11-24 14:10"),
    ("A0001", "ast", "Aspartate aminotransferase", 98, None, "U/L", 10, 40, "2026-11-24 10:00", "2026-11-24 18:30"),
    ("A0002", "epds", "Edinburgh Postnatal Depression Scale", 17, None, "points", 0, 9, "2026-11-10 11:20", "2026-11-10 11:25"),
    ("A0003", "gad7_total", "GAD-7 total", 17, None, "points", 0, 4, "2026-11-03 10:45", "2026-11-03 10:50"),
    ("A0004", "ymrs", "Young Mania Rating Scale", 28, None, "points", 0, 12, "2026-11-20 19:30", "2026-11-20 23:50"),
    ("A0004", "lithium", "Serum lithium (drawn 6 h after dose, not a trough)", 0.4, None, "mmol/L", 0.6, 1.0, "2026-11-22 14:00", "2026-11-22 20:40"),
    ("A0004", "lithium", "Serum lithium, 12-hour trough", 0.7, None, "mmol/L", 0.6, 1.0, "2026-11-24 08:00", "2026-11-24 15:30"),
    ("A0004", "tsh", "Thyroid-stimulating hormone", 2.1, None, "mIU/L", 0.4, 4.0, "2026-11-21 07:00", "2026-11-21 16:00"),
    ("A0004", "creatinine", "Serum creatinine", 0.8, None, "mg/dL", 0.5, 1.1, "2026-11-21 07:00", "2026-11-21 13:00"),
    ("A0005", "uds_thc", "Urine drug screen: cannabinoids", None, "positive", None, None, None, "2026-11-26 23:30", "2026-11-27 09:50"),
    ("A0005", "uds_opiates", "Urine drug screen: opiates", None, "negative", None, None, None, "2026-11-26 23:30", "2026-11-27 09:50"),
]


def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return repr(v)
    if isinstance(v, datetime):
        return "'" + v.isoformat() + "'::timestamptz"
    if isinstance(v, list):
        return "ARRAY[" + ",".join(map(str, v)) + "]::smallint[]"
    return "'" + str(v).replace("'", "''") + "'"


def ins(table, row):
    return f"INSERT INTO {table} ({', '.join(row)}) VALUES ({', '.join(q(v) for v in row.values())}) ON CONFLICT DO NOTHING;"


def band9(n):
    return "minimal" if n < 5 else "mild" if n < 10 else "moderate" if n < 15 else "moderately severe" if n < 20 else "severe"


def band7(n):
    return "minimal" if n < 5 else "mild" if n < 10 else "moderate" if n < 15 else "severe"


def main():
    out = ["-- Generated by database/authored/make_authored.py. Authored demonstration cases, never used for training or testing.",
           "BEGIN;", "SELECT set_config('raha.actor', 'system:authored_cases', true);"]
    enc_of = {p["pid"]: p["enc"] for p in PATIENTS}
    for p in PATIENTS:
        out.append(ins("loom.patients", dict(patient_id=p["pid"], hospital_id="RAHA_DEMO", sex=p["sex"], birth_year=p["born"],
                                             ethnicity="Indian", first_seen_at=p["start"], source_dataset="raha_authored")))
        out.append(ins("loom.encounters", dict(encounter_id=p["enc"], patient_id=p["pid"], origin=p["origin"], class_code="IMP" if p["origin"] == "hosp" else "EMER",
                                               service=p["service"], start_time=p["start"], end_time=p["end"], recorded_at=p["start"],
                                               source_dataset="raha_authored")))
        out.append(ins("app.authored_profiles", dict(patient_id=p["pid"], display_name=p["name"], city=p["city"], religion=p["religion"],
                                                     languages=p["langs"], occupation=p["job"], summary=p["summary"])))
    for i, (pid, code, disp, grp, ev, rec) in enumerate(DIAGNOSES, 1):
        out.append(ins("loom.diagnoses", dict(diagnosis_id=f"ADX{i:03d}", patient_id=pid, encounter_id=enc_of[pid], code_system="icd10",
                                              code=code, display=disp, psych_group=grp, event_time=t(ev), recorded_at=t(rec), source_dataset="raha_authored")))
    for i, (pid, name, route, cls, ev, rec) in enumerate(MEDS, 1):
        out.append(ins("loom.medications", dict(med_id=f"AMD{i:03d}", patient_id=pid, encounter_id=enc_of[pid], medication_name=name, route=route,
                                                drug_class=cls, event_time=t(ev), recorded_at=t(rec), source_dataset="raha_authored")))
    for i, (pid, code, disp, val, vt, unit, lo, hi, ev, rec) in enumerate(OBS, 1):
        abn = (val is not None and lo is not None and (val < lo or val > hi)) or vt == "positive"
        out.append(ins("loom.observations", dict(obs_id=f"AOB{i:03d}", patient_id=pid, encounter_id=enc_of[pid], origin="lab" if code not in ("ciwa_ar", "epds", "gad7_total", "ymrs") else "chart",
                                                 code=code, display=disp, value_num=val, value_text=vt, unit=unit, ref_low=lo, ref_high=hi,
                                                 is_abnormal=abn, event_time=t(ev), recorded_at=t(rec), source_dataset="raha_authored")))
    ev_ids = {}
    n_ev = 0
    for pid, rid, kind, typ, title, author, ev, rec, body in RECORDS:
        if kind == "doc":
            actor = {"PT": "patient", "AI01": "ai_system"}.get(author, "clinician")
            out.append(ins("loom.source_documents", dict(
                document_id=rid, patient_id=pid, encounter_id=enc_of[pid], document_type=typ, title=title, author_id=author,
                author_actor_type=actor, event_time=t(ev), recorded_at=t(rec), content_text=body,
                content_sha256=hashlib.sha256(body.encode()).hexdigest(), source_dataset="raha_authored", source_ref=None,
                link_rule="authored demonstration case written by the RAHA team; not a real patient")))
            dt = "ai_summary" if typ == "ai_summary" else "patient_statement" if typ == "patient_statement" else "clinical_note"
            for j, x in enumerate(extract(body, dt), 1):
                n_ev += 1
                eid = f"{rid}-E{j:02d}"
                ev_ids.setdefault((rid, x["concept"]), eid)
                out.append(ins("loom.evidence_records", dict(
                    evidence_id=eid, patient_id=pid, document_id=rid, sentence_index=x["si"], span_start=x["s"], span_end=x["e"],
                    evidence_text=x["text"], concept_code=x["concept"], assertion_status=x["status"], attributed_to=x["who"],
                    event_time=t(ev), recorded_at=t(rec), extraction_method="rule_lexicon_negex_v2", confidence=x["conf"])))
        else:
            n = sum(body)
            out.append(ins("loom.assessments", dict(
                assessment_id=rid, patient_id=pid, encounter_id=enc_of[pid], instrument=typ, item_scores=body, total_score=n,
                severity_band=band9(n) if typ == "PHQ-9" else band7(n), item9_positive=(body[8] > 0) if typ == "PHQ-9" else None,
                administered_at=t(ev), recorded_at=t(rec), donor_seqn=None, source_dataset="raha_authored",
                link_rule="authored demonstration case; scores written by the RAHA team")))
    links = [
        ("ARL001", "A0004", "document", "AD0012", "document", "AD0011", "corrects", "2026-11-23 11:45", "C01",
         "addendum corrects automated summary", "Lithium level was not a trough; the dose advice in the summary is withdrawn."),
        ("ARL002", "A0005", "evidence", ev_ids.get(("AD0014", "cannabis_use"), "AD0014"), "evidence", ev_ids.get(("AD0013", "cannabis_use"), "AD0013"),
         "contradicts", "2026-11-27 12:05", "C02", "lab result contradicts patient denial", "Urine drug screen positive for cannabinoids against the denial on admission."),
        ("ARL003", "A0005", "evidence", ev_ids.get(("AD0015", "cannabis_use"), "AD0015"), "evidence", ev_ids.get(("AD0013", "cannabis_use"), "AD0013"),
         "supersedes", "2026-11-28 18:06", "PT", "later disclosure supersedes earlier denial", "Patient disclosed nightly cannabis use during exams."),
        ("ARL004", "A0002", "assessment", "AA0003", "assessment", "AA0002", "refers_to", "2026-11-24 11:05", "C01",
         "repeat score of the same instrument", "PHQ-9 fell from 19 to 10 and item 9 is now 0."),
    ]
    for rid, pid, sk, sid, tk, tid, rt, rec, by, rule, note in links:
        out.append(ins("ygg.relationships", dict(relationship_id=rid, patient_id=pid, source_kind=sk, source_id=sid, target_kind=tk, target_id=tid,
                                                 relationship_type=rt, recorded_at=t(rec), created_by=by, rule=rule, note=note)))
    for i, p in enumerate(PATIENTS, 1):
        out.append(ins("app.showcase", dict(encounter_id=p["enc"], ord=i, note="authored demonstration case")))
    out.append("COMMIT;")
    (HERE / "authored_cases.sql").write_text("\n".join(out) + "\n")
    docs = sum(1 for r in RECORDS if r[2] == "doc")
    print(f"{len(PATIENTS)} patients, {len(RECORDS)} records ({docs} documents, {len(RECORDS) - docs} scores), {n_ev} statements, {len(links)} links")


if __name__ == "__main__":
    main()
