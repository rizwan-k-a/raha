import subprocess
from common import *
out={}
# ---------- Class diagram ----------
def cls(id,name,attrs,ops=()):
    a="".join(f'<tr><td align="left"><font point-size="10">{x}</font></td></tr>' for x in attrs)
    o="".join(f'<tr><td align="left"><font point-size="10">{x}</font></td></tr>' for x in ops)
    ob=f'<tr><td border="1" sides="t" color="{GREEN}"></td></tr>{o}' if ops else ""
    return (f'{id} [shape=plain, label=<<table border="1" cellborder="0" cellspacing="0" cellpadding="3" bgcolor="white" color="{GREEN}">'
            f'<tr><td bgcolor="{GSOFT}" cellpadding="6"><b>{name}</b></td></tr><tr><td border="1" sides="t" color="{GREEN}"></td></tr>{a}{ob}</table>>];\n')
d=head("classes","TB",', ranksep=0.9, nodesep=0.6')
d+=cls("Patient","Patient",["- patient_id: text","- sex: text","- birth_year: int","- source_dataset: text"],["+ recordAsOf(t): Record"])
d+=cls("Stay","Stay (Encounter)",["- encounter_id: text","- start_time: timestamptz","- end_time: timestamptz","- service: text"],["+ facts(t): Fact[]"])
d+=cls("Fact","«abstract» Fact",["- event_time: timestamptz","- recorded_at: timestamptz","- source_dataset: text"],["+ knownAt(t): bool"])
d+=cls("Obs","Observation",["- code: text","- value_num: float","- is_abnormal: bool"])
d+=cls("Med","Medication",["- medication_name: text","- drug_class: text"])
d+=cls("Dx","Diagnosis",["- code: text","- psych_group: text"])
d+=cls("Asm","Assessment",["- instrument: PHQ-9","- total_score: int","- item9_positive: bool"],["+ needsCrisisLines(): bool"])
d+=cls("Doc","SourceDocument",["- document_type: text","- content_text: text","- content_sha256: char(64)"])
d+=cls("Stmt","Statement (Evidence)",["- evidence_text: text","- assertion_status: text","- attributed_to: Speaker","- confidence: numeric"])
d+=cls("Spk","«enumeration» Speaker",["clinician","patient","family","AI summary"])
d+=cls("Clin","Psychiatrist (Clinician)",["- user_id: text","- display_name: text","- job_title: text"])
d+=cls("Rel","Relationship",["- relationship_type: corrects | contradicts |","  supersedes | refers_to","- rule: text"])
d+=cls("Ho","Handover",["- as_of: timestamptz","- summary: text","- body (SBAR): text","- body_sha256: char(64)"],["+ seal(): AuditEvent","+ accept(by): Acceptance"])
d+=cls("Acc","Acceptance",["- actor: text","- note: text","- created_at: timestamptz"])
d+=cls("Aud","AuditEvent",["- audit_id: bigint","- action: text","- previous_hash: char(64)","- current_hash: char(64)"],["+ verifyChain(): bool"])
d+=cls("Pred","ModelResult",["- model: text","- feature_condition: leaky | as-of","- metric: AUROC","- value, ci95_low, ci95_high"])
d+='{rank=same; Obs; Med; Dx; Asm; Doc;}\n'
E=[("Patient","Stay","1","0..*","has"),("Stay","Stay","1","0..*","part of"),("Stay","Fact","1","0..*","records"),
("Doc","Stmt","1","0..*","yields"),("Clin","Doc","1","0..*","authors"),("Stmt","Spk","","1","said by"),
("Stmt","Rel","1","0..*","linked by"),("Patient","Ho","1","0..*","handed over in"),("Ho","Acc","1","0..1","accepted by"),
("Ho","Aud","1","1..2","sealed in"),("Stay","Pred","1","0..*","scored in")]
for a,b,t,h,l in E: d+=f'{a} -> {b} [arrowhead=none, label="{l}", taillabel="{t}", headlabel="{h}", labeldistance=1.6];\n'
for c in ["Obs","Med","Dx","Asm","Doc"]: d+=f'{c} -> Fact [arrowhead=empty, arrowsize=1.1, color="{GREEN}"];\n'
d+="}"
out["uml-class"]=d
# ---------- Activity ----------
# Swimlanes as side-by-side columns: cross-lane edges do not push ranks, so the diagram stays short.
d=head("activity","TB",', newrank=true, ranksep=0.32, nodesep=0.35, pad=0.25')
d+=f'node [shape=box, style="rounded,filled", fillcolor="{GSOFT}", color="{GREEN}", fontsize=11, margin="0.12,0.05"];\n'
d+='start [shape=circle, label="", width=0.22, style=filled, fillcolor="#1C2A22"];\nend [shape=doublecircle, label="", width=0.16, style=filled, fillcolor="#1C2A22"];\n'
lane=lambda n,t,body: f'subgraph cluster_{n} {{label=<<b>{t}</b>>; style="rounded,dashed"; color="{LINE}"; {body}}}\n'
d+=lane("p","Patient",'start; a1 [label="Answer PHQ-9\\nand own words"]; a2 [label="Submit check-in"];')
d+=lane("s","RAHA database",f'a3 [label="Save, recorded_at = now\\nseal in SHA-256 chain"]; q1 [shape=diamond, label="Item 9\\n> 0?", fillcolor="white", margin=0.02]; a5 [label="Show Tele-MANAS 14416, 112\\nflag the stay", fillcolor="{GOLDS}"];')
d+=lane("d","Psychiatrist on shift",'a6 [label="Open caseload\\n(sorted by risk)"]; a7 [label="Read record as of t\\n(recorded_at <= t)"]; a8 [label="Write SBAR handover"]; a9 [label="Send: hashed and sealed"];')
d+=lane("i","Incoming psychiatrist",'b1 [label="Read sealed handover\\n+ same as-of record"]; q2 [shape=diamond, label="Clear?", fillcolor="white", margin=0.02]; b2 [label="Accept: sealed"]; b3 [label="Ask sender"]; end;')
d+='{rank=same; start; }\n{rank=same; a1; a3; a6; b1;}\na1 -> a3 -> a6 -> b1 [style=invis];\n'
for e in ["start->a1","a1->a2",'a2->a3 [constraint=false]',"a3->q1",'q1->a5 [label="yes"]','q1->a6 [label="no", constraint=false]','a5->a6 [constraint=false]',"a6->a7","a7->a8","a8->a9",'a9->b1 [constraint=false]',"b1->q2",'q2->b2 [label="yes"]','q2->b3 [label="no"]','b3->b1 [constraint=false]',"b2->end"]:
    d+=e+";\n"
d+="}"
out["uml-activity"]=d
# ---------- State ----------
d=head("states","LR",', ranksep=0.7, nodesep=0.5')
d+=f'node [shape=box, style="rounded,filled", fillcolor="{GSOFT}", color="{GREEN}"];\n'
d+=f'subgraph cluster_h {{label=<<b>Handover note</b>>; labelloc=b; style=rounded; color="{GREEN}"; bgcolor="#F4EEDF";\n h0 [shape=circle,label="",width=0.2,style=filled,fillcolor="#1C2A22"]; hD [label="Drafting"]; hS [label="Sealed\\nentry: hash into audit chain"]; hA [label="Accepted\\nentry: seal acceptance"]; hE [shape=doublecircle,label="",width=0.15,style=filled,fillcolor="#1C2A22"];\n h0->hD [label="open stay"]; hD->hD [label="edit"]; hD->hS [label="send [as_of, from, to set]"]; hS->hA [label="accept / incoming psychiatrist"]; hA->hE;}}\n'
d+=f'subgraph cluster_r {{label=<<b>Recorded fact or statement</b>>; labelloc=b; style=rounded; color="{GREEN}"; bgcolor="#F4EEDF";\n r0 [shape=circle,label="",width=0.2,style=filled,fillcolor="#1C2A22"]; rN [label="Not yet recorded\\n(event_time passed)"]; rR [label="Recorded\\nvisible to as-of reads"]; rC [label="Corrected\\nstill visible, linked"]; rE [shape=doublecircle,label="",width=0.15,style=filled,fillcolor="#1C2A22"];\n r0->rN [label="event happens"]; rN->rR [label="written [recorded_at set]"]; rR->rC [label="new statement corrects or supersedes it"]; rR->rR [label="UPDATE / DELETE refused"]; rC->rE [label="stays forever"];}}\n'
d+="}"
out["uml-state"]=d
for k,v in out.items():
    open(k+".dot","w").write(v)
    r=subprocess.run(["dot","-Tsvg",k+".dot","-o",k+".svg"],capture_output=True,text=True); print(k,r.returncode,r.stderr[:300])
