#!/usr/bin/env python3
"""Build the mobile-light TS client bundle that the /app copilot loads, from the engine's
verified cutoff data (copilot/data/). TS only — AP keeps its existing ap-client.json (it
already holds real multi-year data; the engine has no AP source).

Output public/data/ts-client.json — one record per (college, branch) option:
  { c:code, n:name, b:branchLabel, bc:branchCode, r:region|null,
    o:orderIdx, roof:'CS'|'CORE', nd:0|1,
    k:{ CAT:[anchor, recentFlag, finals(newest-first), est] } }

Schema is a superset of ap-client.json: AP records simply lack the 4th `est` element and the
`nd` flag, so /app reads both states with one code path.

The honest data lineage (the whole point of this script — see INTEGRATION_NOTES.md):
  anchor  = last_rank   (cg_seat_round_summary FINAL) — the REAL last-year (2025) closing rank
  finals  = FINAL closings per year (cg_cutoffs_long), newest-first — the multi-year band
  est     = 85% projection (cg_seat_round_summary FINAL) — carried separately, NOT the headline
  nd / o  = confidence-aware order (cg_seat_predictions_2026: basis/confidence/years_used):
            data-backed seats first by the engine spine (OC_GEN close asc, minority x2.5),
            then a tail of inherited / low-confidence / no-history seats.
"""
import json, os, csv
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "public", "data")
COPILOT = os.path.join(HERE, "..", "..", "..", "copilot", "data")
COPILOT_UI = os.path.join(HERE, "..", "..", "..", "copilot", "ui")

MINORITY_PENALTY = 2.5
_BIG = 10 ** 9          # options with no OC close sink to the bottom of their group

# ---- engine inputs (single source: copilot/) ----
with open(os.path.join(COPILOT, "branch_roofs.json")) as fh:
    _ROOFS = json.load(fh)
_BRANCH_TO_ROOF = _ROOFS["branch_to_roof"]
_DEFAULT_ROOF = _ROOFS.get("default_roof", "CORE")

try:
    with open(os.path.join(COPILOT_UI, "branch_names.json")) as fh:
        _BRANCH_NAMES = json.load(fh)
except FileNotFoundError:
    _BRANCH_NAMES = {}


def roof_of(bcode):
    return _BRANCH_TO_ROOF.get(bcode, _DEFAULT_ROOF)


def to_int(v):
    try:
        return int(round(float(v)))
    except (TypeError, ValueError):
        return None


def load_master_order():
    """Option universe + names + minority flag, keyed (code, branch)."""
    opts = {}
    with open(os.path.join(COPILOT, "master_order.csv")) as fh:
        for row in csv.DictReader(fh):
            opts[(row["college_code"], row["branch"])] = {
                "name": row["college_name"].title(),
                "minority": row.get("is_minority") == "True",
            }
    return opts


def load_summary():
    """FINAL-round per (code, branch, category): (last_rank, est)."""
    out = {}
    with open(os.path.join(COPILOT, "cg_seat_round_summary.csv")) as fh:
        for row in csv.DictReader(fh):
            if row.get("round") != "FINAL":
                continue
            anchor = to_int(row.get("last_rank"))
            if anchor is None:
                continue
            out[(row["college_code"], row["branch"], row["category"])] = (
                anchor, to_int(row.get("est")), row.get("last_year"))
    return out


def load_finals():
    """FINAL closings per year per (code, branch, category), newest-first.
    Prefer the 'official' layer when a year has both official and collapsed rows."""
    by_key = defaultdict(dict)        # key -> {year: (closing, is_official)}
    with open(os.path.join(COPILOT, "cg_cutoffs_long.csv")) as fh:
        for row in csv.DictReader(fh):
            if row.get("round") != "FINAL":
                continue
            close = to_int(row.get("closing_rank"))
            year = row.get("year")
            if close is None or not year:
                continue
            key = (row["college_code"], row["branch"], row["category"])
            official = row.get("layer") == "official"
            prev = by_key[key].get(year)
            if prev is None or (official and not prev[1]):
                by_key[key][year] = (close, official)
    out = {}
    for key, years in by_key.items():
        out[key] = [years[y][0] for y in sorted(years, reverse=True)]
    return out


def load_confidence():
    """Per (code, branch) no-data flag, judged on the OC_GEN prediction row:
    nd = basis != DIRECT OR confidence == LOW OR no years of history."""
    nd = {}
    with open(os.path.join(COPILOT, "cg_seat_predictions_2026.csv")) as fh:
        for row in csv.DictReader(fh):
            if row.get("category") != "OC_GEN":
                continue
            years = (row.get("years_used") or "").strip()
            low = (row.get("basis") != "DIRECT"
                   or row.get("confidence") == "LOW"
                   or years in ("", "0"))
            nd[(row["college_code"], row["branch"])] = low
    return nd


# District code -> readable name (stable; the planner's region filter keys on the code).
DIST_NAMES = {
    "HNK": "Hanumakonda", "HYD": "Hyderabad", "JGN": "Jangaon", "JTL": "Jagtial",
    "KGM": "Bhadradri", "KHM": "Khammam", "KMR": "Kamareddy", "KRM": "Karimnagar",
    "MBN": "Mahabubnagar", "MDL": "Medchal", "MED": "Medak", "MNC": "Mancherial",
    "NLG": "Nalgonda", "NZB": "Nizamabad", "PDL": "Peddapalli", "RR": "Rangareddy",
    "SDP": "Siddipet", "SRC": "Sircilla", "SRD": "Sangareddy", "SRP": "Suryapet",
    "WGL": "Warangal", "YBG": "Yadadri",
}
TYPE_MAP = {"UNIV": "Govt", "PVT": "Private", "SF": "Self-fin"}


def load_meta():
    """Per (code, branch) college metadata for the planner's refine filters, from the official
    seat matrix: district, college type, fee, minority, women's-only."""
    meta = {}
    with open(os.path.join(COPILOT, "seat_matrix.csv")) as fh:
        for row in csv.DictReader(fh):
            dist = (row.get("Dist. Name") or "").strip()
            meta[(row["Institute Code"], row["Branch Code"])] = {
                "dist": dist,
                "distn": DIST_NAMES.get(dist, dist),
                "typ": TYPE_MAP.get((row.get("College Type") or "").strip(), "Private"),
                "fee": to_int(row.get("Fee")) or 0,
                "mn": 1 if (row.get("Minority") or "NA").strip() not in ("", "NA") else 0,
                "coed": 1 if (row.get("Co-Educ.") or "").strip() == "GIRLS" else 0,
            }
    return meta


def build_ts(out_name="ts-client.json"):
    master = load_master_order()
    summary = load_summary()
    finals = load_finals()
    nd_map = load_confidence()
    meta_map = load_meta()

    records = []
    for (code, branch), meta in master.items():
        k = {}
        for (c2, b2, cat), (anchor, est, last_year) in summary.items():
            if c2 != code or b2 != branch:
                continue
            f = finals.get((code, branch, cat), [])
            recent = 1 if last_year == "2025" else 0
            k[cat] = [anchor, recent, f, est]
        oc = k.get("OC_GEN")
        # no OC_GEN row, or flagged inherited/low/no-history => no-data tail
        nd = 1 if (nd_map.get((code, branch), True) or oc is None) else 0
        spine = oc[0] if oc else (min((v[0] for v in k.values()), default=_BIG))
        if meta["minority"] and spine != _BIG:
            spine *= MINORITY_PENALTY
        m = meta_map.get((code, branch), {})
        records.append({
            "c": code, "n": meta["name"], "b": _BRANCH_NAMES.get(branch, branch),
            "bc": branch, "r": None, "roof": roof_of(branch), "nd": nd,
            "dist": m.get("dist", ""), "distn": m.get("distn", ""),
            "typ": m.get("typ", "Private"), "fee": m.get("fee", 0),
            "mn": m.get("mn", 1 if meta["minority"] else 0), "coed": m.get("coed", 0),
            "_spine": spine, "k": k,
        })

    # confidence-aware order: data-backed (nd=0) first by spine, then nd=1 tail by spine.
    records.sort(key=lambda x: (x["nd"], x["_spine"]))
    for i, r in enumerate(records):
        r["o"] = i
        del r["_spine"]

    records.sort(key=lambda x: x["c"])
    p = os.path.join(DATA, out_name)
    json.dump(records, open(p, "w"), ensure_ascii=False, separators=(",", ":"))
    backed = sum(1 for r in records if r["nd"] == 0)
    print(f"{out_name}: {len(records)} options, {backed} data-backed + "
          f"{len(records) - backed} no-data tail, {os.path.getsize(p)//1024} KB")


if __name__ == "__main__":
    build_ts("ts-client.json")
    print("ap-client.json: left untouched (already real multi-year data; no engine AP source)")
