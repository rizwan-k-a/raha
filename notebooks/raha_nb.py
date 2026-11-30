"""Small helpers shared by the RAHA notebooks."""
import os

import matplotlib.pyplot as plt
import pandas as pd
import psycopg2

pd.set_option("display.max_colwidth", 120)
pd.set_option("display.width", 160)

BLUE, ORANGE, AQUA, YELLOW, GREY = "#257de0", "#f47230", "#00b894", "#f2a600", "#9c9c9c"
INK, MUTED = "#191919", "#666666"

plt.rcParams.update({
    "figure.dpi": 110, "axes.spines.top": False, "axes.spines.right": False,
    "axes.edgecolor": "#c8c8c8", "axes.labelcolor": INK, "xtick.color": MUTED, "ytick.color": MUTED,
    "axes.grid": True, "grid.color": "#ececec", "grid.linewidth": 0.8, "axes.axisbelow": True,
    "font.size": 10, "axes.titlesize": 12, "axes.titleweight": "bold", "legend.frameon": False,
})

_conn = None


def conn():
    global _conn
    if _conn is None or _conn.closed:
        _conn = psycopg2.connect(dbname=os.environ.get("PGDATABASE", "raha"))
        _conn.autocommit = True
    return _conn


def sql(query, params=None):
    """Run a query and return a DataFrame."""
    with conn().cursor() as cur:
        cur.execute(query, params)
        if cur.description is None:
            return None
        return pd.DataFrame(cur.fetchall(), columns=[d[0] for d in cur.description])
