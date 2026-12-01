import subprocess, sys
sys.path.insert(0,'.')
from common import *
out={}
# ---------- DFD Level 0 (context) ----------
d=head("dfd0","LR",', ranksep=1.6, nodesep=0.7')
d+=ext("pat","Patient")+ext("doc","Psychiatrist on shift")+ext("inc","Incoming psychiatrist")+ext("pan","Review panel")+ext("src","Open research data<br/><font point-size='10'>MIMIC-IV, eICU, NHANES, notes</font>")
d+=proc("sys","0","RAHA","Psychiatric risk, evidence<br/>and handover system")
d+='{rank=same; pat; src;}\n{rank=same; doc; inc; pan;}\n'
d+='pat -> sys [label="PHQ-9 answers,\\nown words"];\n'
d+='sys -> pat [label="what I have shared,\\ncrisis lines if item 9 positive"];\n'
d+='src -> sys [label="de-identified stays,\\nlabs, notes, scores"];\n'
d+='sys -> doc [label="as-of record, risk score,\\nattributed evidence"];\n'
d+='doc -> sys [label="as-of time,\\nhandover note"];\n'
d+='sys -> inc [label="sealed handover"];\n'
d+='inc -> sys [label="acceptance"];\n'
d+='pan -> sys [label="verify request"];\n'
d+='sys -> pan [label="chain status,\\nmodel results with CIs"];\n}'
out["dfd-level-0"]=d
# ---------- DFD Level 1 ----------
d=head("dfd1","LR",', ranksep=1.1, nodesep=0.45')
d+=ext("src","Open research data")+ext("pat","Patient")+ext("doc","Psychiatrist on shift")+ext("inc","Incoming psychiatrist")+ext("pan","Review panel")
d+=proc("p1","1.0","Ingest and link","ETL, link rules")+proc("p2","2.0","Record check-in","PHQ-9, free text")
d+=proc("p3","3.0","Extract evidence","NLP: negation, who said it")+proc("p4","4.0","Build as-of record","recorded_at &lt;= t")
d+=proc("p5","5.0","Train and test models","leaky vs as-of")+proc("p6","6.0","Hand over shift","SBAR, SHA-256 seal")
d+=proc("p7","7.0","Accept handover")+proc("p8","8.0","Verify and report","chain check, AUROC")
d+=store("d1","D1","Clinical record","loom.patients, encounters, observations,<br/>medications, diagnoses, assessments, outcomes")
d+=store("d2","D2","Notes and evidence","loom.source_documents, evidence_records")
d+=store("d3","D3","Care graph","ygg.relationships")
d+=store("d4","D4","Handovers","app.handovers, handover_acceptances")
d+=store("d5","D5","Audit vault","svault.audit_events, asof_checkpoints")
d+=store("d6","D6","Model results","rpt.model_results, model_predictions")
d+=store("d7","D7","Provenance","meta.sources, data_dictionary")
d+='{rank=same; src; pat;}\n{rank=same; p1; p2;}\n{rank=same; d1; d2; d7;}\n{rank=same; p3; p4; p5;}\n{rank=same; d3; d6; d5; d4;}\n{rank=same; p6; p7; p8;}\n{rank=same; doc; inc; pan;}\n'
E=[("src","p1","raw files"),("p1","d1","stays, labs, scores"),("p1","d2","notes"),("p1","d7","source, rule per column"),
("pat","p2","PHQ-9, own words"),("p2","pat","crisis lines"),("p2","d1","assessment"),("p2","d2","check-in text"),("p2","d5","audit entry"),
("d2","p3","note text"),("p3","d2","statements"),("p3","d3","links"),
("d1","p4","facts with two times"),("d2","p4","evidence"),("d6","p4","risk"),("p4","doc","as-of record, risk"),("doc","p4","as-of time"),
("d1","p5","features, labels"),("p5","d6","scores, AUROC, CIs"),
("doc","p6","handover note"),("p4","p6","record at t"),("p6","d4","sealed note"),("p6","d5","audit entry"),
("d4","p7","handover"),("p7","inc","sealed handover"),("inc","p7","acceptance"),("p7","d4","acceptance"),("p7","d5","audit entry"),
("pan","p8","verify request"),("d5","p8","hash chain"),("d6","p8","results"),("p8","pan","chain valid, model results")]
for a,b,l in E: d+=f'{a} -> {b} [label="{l}"];\n'
d+="}"
out["dfd-level-1"]=d
# ---------- ER ----------
def ent(id,title,cols):
    rows="".join(f'<tr><td align="left" port="{c.split()[0]}"><font point-size="10">{c}</font></td></tr>' for c in cols)
    return f'{id} [shape=plain, label=<<table border="1" cellborder="0" cellspacing="0" cellpadding="4" bgcolor="white" color="{GREEN}"><tr><td bgcolor="{GREEN}"><font color="white"><b>{title}</b></font></td></tr>{rows}</table>>];\n'
d=head("er","LR",', ranksep=1.0, nodesep=0.35, splines=ortho')
d+='edge [arrowhead=crow, arrowtail=tee, dir=both, color="#4B5B51"];\n'
d+=ent("patients","loom.patients",["PK patient_id","sex, birth_year","hospital_id","source_dataset"])
d+=ent("clinicians","loom.clinicians",["PK user_id","display_name, job_title"])
d+=ent("encounters","loom.encounters",["PK encounter_id","FK patient_id","FK part_of","start_time, end_time"])
d+=ent("observations","loom.observations",["PK obs_id","FK patient_id, encounter_id","code, value_num","event_time, recorded_at"])
d+=ent("medications","loom.medications",["PK med_id","FK patient_id, encounter_id","drug_class","event_time, recorded_at"])
d+=ent("diagnoses","loom.diagnoses",["PK diagnosis_id","FK patient_id, encounter_id","code, psych_group"])
d+=ent("assessments","loom.assessments",["PK assessment_id","FK patient_id, encounter_id","PHQ-9 total, item9_positive"])
d+=ent("outcomes","loom.outcomes",["PK FK encounter_id","FK patient_id","label, outcome_type"])
d+=ent("docs","loom.source_documents",["PK document_id","FK patient_id, encounter_id","FK author_id","content_sha256"])
d+=ent("evidence","loom.evidence_records",["PK evidence_id","FK patient_id, document_id","assertion, attributed_to"])
d+=ent("rel","ygg.relationships",["PK relationship_id","FK patient_id, created_by","relationship_type"])
d+=ent("handovers","app.handovers",["PK handover_id","FK patient_id, encounter_id","as_of, body_sha256"])
d+=ent("acc","app.handover_acceptances",["PK acceptance_id","FK handover_id","actor, created_at"])
d+=ent("haudit","app.handover_audit",["PK FK handover_id, kind","FK audit_id"])
d+=ent("audit","svault.audit_events",["PK audit_id","action, resource_id","previous_hash, current_hash"])
d+=ent("ckpt","svault.asof_checkpoints",["PK FK patient_id, as_of","digest"])
d+=ent("manif","svault.integrity_manifests",["PK manifest_id","FK audit_head_id"])
d+=ent("split","rpt.data_split",["PK FK patient_id","split"])
d+=ent("pred","rpt.model_predictions",["FK patient_id, encounter_id","model, risk"])
R=[("patients","encounters"),("patients","observations"),("encounters","observations"),("patients","medications"),("encounters","medications"),
("patients","diagnoses"),("encounters","diagnoses"),("patients","assessments"),("encounters","assessments"),("encounters","outcomes"),
("patients","docs"),("encounters","docs"),("clinicians","docs"),("docs","evidence"),("patients","evidence"),("patients","rel"),("clinicians","rel"),
("patients","handovers"),("encounters","handovers"),("handovers","acc"),("handovers","haudit"),("audit","haudit"),("audit","manif"),
("patients","ckpt"),("patients","split"),("patients","pred"),("encounters","pred"),("encounters","encounters")]
for a,b in R: d+=f'{a} -> {b};\n'
d+="}"
out["er-diagram"]=d
# ---------- Use case ----------
d=head("usecase","LR",', ranksep=1.4, nodesep=0.3')
for a,l in [("pat","Patient"),("doc","Psychiatrist on shift"),("inc","Incoming psychiatrist"),("pan","Review panel")]:
    d+=f'{a} [shape=box, style="rounded,filled", fillcolor="{GOLDS}", label=<<b>{l}</b>>];\n'
d+=f'subgraph cluster_sys {{ label=<<b>RAHA</b>>; style="rounded"; color="{GREEN}"; fontcolor="{GREEN}"; bgcolor="#F4EEDF";\n'
U=[("u1","Complete PHQ-9 check-in"),("u2","See what I have shared"),("u3","View caseload by risk"),("u4","Read the record as of a time"),
("u5","See who said each statement"),("u6","Write and seal a handover"),("u7","Accept a handover"),("u8","Verify the audit chain"),("u9","Compare leaky vs as-of models")]
for i,l in U: d+=f'{i} [shape=ellipse, style=filled, fillcolor="{GSOFT}", color="{GREEN}", label="{l}"];\n'
d+="}\n"
for a,b in [("pat","u1"),("pat","u2"),("doc","u3"),("doc","u4"),("doc","u5"),("doc","u6"),("inc","u4"),("inc","u7"),("pan","u8"),("pan","u9"),("pan","u4")]:
    d+=f'{a} -> {b} [arrowhead=none];\n'
d+='u6 -> u4 [style=dashed, label="«include»"];\n}'
out["use-case"]=d
for k,v in out.items():
    open(k+".dot","w").write(v)
    r=subprocess.run(["dot","-Tsvg",k+".dot","-o",k+".svg"],capture_output=True,text=True)
    print(k, r.returncode, r.stderr[:300])
