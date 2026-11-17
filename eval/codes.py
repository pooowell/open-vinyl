"""Round-trip test: take random vinyl pressings from one year, search each by its own codes
(as printed in Discogs), and see if /v1/search finds it and how many others tie with it."""
import json, sys, urllib.parse, urllib.request, statistics
import psycopg

YEAR = int(sys.argv[1]) if len(sys.argv) > 1 else 2001
N = int(sys.argv[2]) if len(sys.argv) > 2 else 300
API = "http://localhost:8765"

with psycopg.connect("dbname=openvinyl") as conn:
    rows = conn.execute("""
      select p.release_id, p.album_id,
        (select value from discogs.release_identifier i where i.release_id=p.release_id and type='Barcode' order by position limit 1),
        (select catno from discogs.release_label l where l.release_id=p.release_id and lower(coalesce(catno,'none'))<>'none' order by position limit 1),
        (select value from discogs.release_identifier i where i.release_id=p.release_id and type='Matrix / Runout' order by position limit 1),
        p.labels[1], p.country
      from catalog.pressing p where p.year=%s order by random() limit %s""", (YEAR, N)).fetchall()

def search(**params):
    params = {k: v for k, v in params.items() if v}
    url = f"{API}/v1/search?" + urllib.parse.urlencode({**params, "limit": 50})
    return json.load(urllib.request.urlopen(url))

def grade(d, rid, aid):
    c = d.get("candidates", [])
    if not c: return dict(found=False, top=False, tied=0, album_top=False, albums=0)
    top = c[0]["score"]
    tied = [x for x in c if x["score"] == top]
    return dict(found=any(x["id"] == rid for x in c), top=any(x["id"] == rid for x in tied), tied=len(tied),
                album_top=c[0]["album"]["id"] == aid, albums=len(d.get("albums", [])))

tests = {
  "barcode": lambda r: dict(barcode=r[2]),
  "catno": lambda r: dict(catno=r[3]),
  "catno+label+country": lambda r: dict(catno=r[3], label=r[5], country=r[6]),
  "runout (side A)": lambda r: dict(runout=r[4]),
  "catno+runout": lambda r: dict(catno=r[3], runout=r[4]),
}
need = {"barcode": 2, "catno": 3, "catno+label+country": 3, "runout (side A)": 4, "catno+runout": 3}
print(f"{N} random {YEAR} vinyl pressings")
print(f"{'query':<22}{'has it':>8}{'found':>8}{'#1 (tie ok)':>12}{'alone #1':>10}{'right album #1':>16}{'median ties':>13}")
for name, f in tests.items():
    have = [r for r in rows if r[need[name]] and (name != "catno+runout" or r[4])]
    g = [grade(search(**f(r)), r[0], r[1]) for r in have]
    n = len(g) or 1
    pct = lambda k: f"{100*sum(x[k] for x in g)/n:.0f}%"
    alone = f"{100*sum(x['top'] and x['tied']==1 for x in g)/n:.0f}%"
    ties = statistics.median([x["tied"] for x in g]) if g else 0
    print(f"{name:<22}{100*len(have)/len(rows):>7.0f}%{pct('found'):>8}{pct('top'):>12}{alone:>10}{pct('album_top'):>16}{ties:>13}")
