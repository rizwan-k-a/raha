from common import *
P=[("doc","Psychiatrist on shift",GOLDS),("inc","Incoming psychiatrist",GOLDS),("web","Website",RIVER),("db","Database (loom, app)",GSOFT),("vault","Audit vault (svault)",GSOFT)]
X={k:110+i*190 for i,(k,_,_) in enumerate(P)}
M=[("doc","web","1. Open stay, slide to time t"),("web","db","2. raha_stay(encounter)"),("db","web","3. Facts with recorded_at <= t",1),
("doc","web","4. Write SBAR handover, send"),("web","db","5. raha_hand_over(encounter, t, from, to, note)"),
("db","vault","6. record_event: SHA-256(note + previous hash)"),("vault","db","7. Chain entry",1),("db","web","8. Handover sealed",1),
("inc","web","9. Open handovers waiting"),("web","db","10. raha_handovers(encounter)"),("db","web","11. Sealed note, as-of record",1),
("inc","web","12. Accept handover"),("web","db","13. raha_accept_handover(id, actor)"),("db","vault","14. record_event (acceptance)"),
("db","web","15. Accepted, chain valid",1)]
top=40; y0=top+60; step=40; H=y0+len(M)*step+40; W=110*2+190*4
s=[f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" font-family="Helvetica, Arial, sans-serif">',
f'<rect width="{W}" height="{H}" fill="{BG}"/>',
'<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#1C2A22"/></marker></defs>']
for k,l,c in P:
    x=X[k]; s.append(f'<line x1="{x}" y1="{top+40}" x2="{x}" y2="{H-20}" stroke="#8A7F66" stroke-dasharray="4 4"/>')
    s.append(f'<rect x="{x-85}" y="{top}" width="170" height="40" rx="6" fill="{c}" stroke="#1C2A22"/><text x="{x}" y="{top+25}" text-anchor="middle" font-size="13" font-weight="bold" fill="#1C2A22">{l}</text>')
# activation band for handover phase labels
s.append(f'<text x="16" y="{y0+3*step-8}" font-size="11" fill="#5C6A60" transform="rotate(-90 16 {y0+3*step-8})"></text>')
for i,m in enumerate(M):
    a,b,l=m[:3]; ret=len(m)>3; y=y0+i*step+20
    x1,x2=X[a],X[b]; d=1 if x2>x1 else -1
    s.append(f'<line x1="{x1}" y1="{y}" x2="{x2-d*2}" y2="{y}" stroke="#1C2A22" stroke-width="1.2" {"stroke-dasharray=\"5 4\"" if ret else ""} marker-end="url(#a)"/>')
    lx=min(x1,x2)+8
    l=l.replace("<","&lt;")
    s.append(f'<text x="{lx}" y="{y-7}" font-size="11.5" fill="#1C2A22" stroke="{BG}" stroke-width="4" paint-order="stroke">{l}</text>')
# phase separator
yb=y0+8*step+4
s.append(f'<line x1="20" y1="{yb}" x2="{W-20}" y2="{yb}" stroke="{GOLD}" stroke-width="1"/><text x="{W-24}" y="{yb-6}" text-anchor="end" font-size="11" fill="#7A5C0E">shift change</text>')
s.append('</svg>')
open("handover-sequence.svg","w").write("\n".join(s))
