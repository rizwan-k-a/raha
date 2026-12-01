INK="#1C2A22"; GREEN="#2D5E45"; GSOFT="#DCE8DA"; GOLD="#C99A2E"; GOLDS="#F3E6BF"; LINE="#8A7F66"; BG="#FBF8F1"; RIVER="#DDEBF1"
FONT="Helvetica"
def head(name, rankdir="LR", extra=""):
    return f'''digraph {name} {{
graph [rankdir={rankdir}, bgcolor="{BG}", fontname="{FONT}", pad=0.4, nodesep=0.5, ranksep=0.9, splines=true {extra}];
node [fontname="{FONT}", fontsize=12, color="{INK}", fontcolor="{INK}"];
edge [fontname="{FONT}", fontsize=10, color="{LINE}", fontcolor="#4B5B51", arrowsize=0.7];
'''
def ext(id, label):  # Gane-Sarson external entity
    return f'{id} [shape=box, style="filled", fillcolor="{GOLDS}", penwidth=1.6, label=<<b>{label}</b>>, margin="0.2,0.12"];\n'
def proc(id, num, label, sub=""):
    s = f'<tr><td><font point-size="10" color="#5C6A60">{sub}</font></td></tr>' if sub else ""
    return (f'{id} [shape=plain, label=<<table border="1" cellborder="0" cellspacing="0" cellpadding="6" style="rounded" bgcolor="{GSOFT}" color="{GREEN}">'
            f'<tr><td border="1" sides="b" color="{GREEN}"><font point-size="10"><b>{num}</b></font></td></tr>'
            f'<tr><td><b>{label}</b></td></tr>{s}</table>>];\n')
def store(id, num, label, sub=""):
    s = f'<br/><font point-size="9" color="#5C6A60">{sub}</font>' if sub else ""
    return (f'{id} [shape=plain, label=<<table border="0" cellborder="1" cellspacing="0" cellpadding="5" bgcolor="white" color="{INK}">'
            f'<tr><td sides="ltbr" width="30"><b>{num}</b></td><td sides="tb" align="left">{label}{s}</td></tr></table>>];\n')
