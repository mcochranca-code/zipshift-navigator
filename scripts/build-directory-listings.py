#!/usr/bin/env python3
"""Build the researched ZipShift directory from the sourced research batches.

    python3 scripts/build-directory-listings.py

Reads scripts/directory-research/b*.py (each calls lib.L / lib.S), and writes:
  - server/data/directory/listings-2026-12-10.json   the researched listings
  - server/data/directory/listing-ids.json           name+address -> ZS-D-#### (keeps IDs stable)
  - docs/directory-sources.md                        counts, sources and the full skipped list

IDs are stable: an existing listing keeps its ZS-D number across rebuilds; a new one gets the
next free number. Nothing here invents a value: a field the source is silent on is "not stated".
"""
import glob, json, os, re, sys
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RESEARCH = os.path.join(ROOT, "scripts", "directory-research")
OUT = os.path.join(ROOT, "server", "data", "directory", "listings-2026-12-10.json")
IDS = os.path.join(ROOT, "server", "data", "directory", "listing-ids.json")
BASELINE = os.path.join(ROOT, "server", "data", "directory", "route-audit-baseline-2026-11-11.json")
DOC = os.path.join(ROOT, "docs", "directory-sources.md")
# Address -> coordinates from the US Census geocoder (scripts/geocode-directory.py). Missing = no map pin.
GEOCODES = os.path.join(ROOT, "server", "data", "directory", "geocodes.json")
_GEO = json.load(open(GEOCODES)) if os.path.exists(GEOCODES) else {}


def coords(row, sensitive):
    """Map position for a listing: never for safety listings or listings without a street address."""
    if sensitive:
        return None, None
    hit = _GEO.get(row["address"].strip())
    if not hit:
        return None, None
    return hit["lat"], hit["lng"]

NS = "not stated"
WITHHELD = "withheld for safety"
CATEGORIES = ["shelter", "coordinated_entry", "housing", "food", "health", "id_documents", "benefits", "employment", "legal", "reentry",
              "veterans", "youth", "seniors_disability", "transportation", "phones_internet", "hygiene", "storage_mail", "pets", "dv",
              "crisis", "recovery", "dental", "library", "lgbtq", "faith_based"]
WALK_IN = {"yes", "appointment", "walk-in or appointment", NS}
YNS = {"yes", "no", NS}
# The only fields a researched listing carries (shared/directory.ts DirectoryListing, minus id).
FIELDS = {"name", "category", "extraCategories", "subcategories", "description", "address", "city", "zip", "phone", "hours", "eligibility", "documents",
          "documentAlternatives", "documentsDisclosedBeforeVisit", "spanishIntake", "interpreterOnRequest", "walkIn", "cost", "transitRoute", "website",
          "sourceUrl", "accessDate", "verificationStatus", "sensitive", "baselineListingId", "origin", "lat", "lng"}

# Researched listings from the earlier batches (b01-b04) that are the same program as a
# 2026-11-11 audit row. Later batches pass baseline= directly.
BASELINE_BY_NAME = {
    "We Care Program emergency shelter for men": "L01",
    "Turlock Gospel Mission emergency overnight shelter": "L02",
    "Hutton House youth shelter (ages 13-17)": "L04",
    "Youth Navigation Center Low Barrier Shelter (ages 18-24)": "L05",
    "Modesto Gospel Mission emergency shelter (men, women, children)": "L06",
    "Oakdale Rescue Mission meals": "L08",
    "Youth Navigation Center drop-in and housing services (ages 13-24)": "L09",
    "Turlock Gospel Mission Day Center": "L10",
    "Family Promise of Greater Modesto": "L11",
    "Salvation Army Berberian Shelter (adults)": "L12",
    "Access Center Emergency Shelter (ACES), low-barrier": "L13",
    "Stanislaus County Access Center (coordinated entry)": "L15",
    "CSA Medi-Cal application - Modesto (Main Office)": "L16",
    "CSA CalFresh application - Modesto (Main Office)": "L17",
    "CSA General Assistance (county cash aid)": "L18",
    "BHRS Access, Crisis & Support Line": "L36",
    "Turning Point Garden Gate Respite Center": "L45",
}


def load_batches():
    sys.path.insert(0, RESEARCH)
    import lib  # noqa: E402
    batches = sorted(glob.glob(os.path.join(RESEARCH, "b[0-9][0-9]_*.py")))
    for path in batches:
        start = len(lib.ALL)
        code = compile(open(path, encoding="utf-8").read(), path, "exec")
        exec(code, {"__name__": "__batch__"})
        for row in lib.ALL[start:]:
            row["_batch"] = os.path.basename(path)
    return lib.ALL, lib.SKIPPED, [os.path.basename(p) for p in batches]


def key(row):
    return f"{row['name'].strip().lower()}|{row['address'].strip().lower()}"


def normalise(row):
    sensitive = bool(row.get("sensitive")) or row["category"] == "dv"
    docs = row.get("documents")
    docs = NS if docs is None else docs
    disclosed = row.get("documentsDisclosedBeforeVisit") or NS
    if sensitive:
        docs, disclosed = WITHHELD, WITHHELD
    baseline = row.get("baselineListingId") or BASELINE_BY_NAME.get(row["name"])
    lat, lng = coords(row, sensitive)
    return {
        "name": row["name"].strip(),
        "category": row["category"],
        "extraCategories": [c for c in row.get("extraCategories") or [] if c != row["category"]],
        "subcategories": row.get("subcategories") or [],
        "description": (row.get("description") or "").strip(),
        "address": row["address"].strip(),
        "city": row["city"].strip(),
        "zip": row.get("zip") or (re.search(r"\b(95\d{3})\b", row["address"]) or [None, None])[1],
        "phone": row.get("phone") or NS,
        "hours": row.get("hours") or NS,
        "eligibility": row.get("eligibility") or NS,
        "documents": docs,
        "documentAlternatives": row.get("documentAlternatives") or NS,
        "documentsDisclosedBeforeVisit": disclosed,
        "spanishIntake": row.get("spanishIntake") or NS,
        "interpreterOnRequest": row.get("interpreterOnRequest") or NS,
        "walkIn": row.get("walkIn") or NS,
        "cost": row.get("cost") or NS,
        "transitRoute": row.get("transitRoute") or NS,
        "website": row.get("website"),
        "sourceUrl": row["sourceUrl"],
        "accessDate": row["accessDate"],
        "verificationStatus": "public source, not staff-verified",
        "sensitive": sensitive,
        "baselineListingId": baseline,
        "origin": "research-2026-12-10",
        "lat": lat,
        "lng": lng,
    }


def validate(listings, baseline_ids):
    errors = []
    seen = set()
    for item in listings:
        where = item["name"]
        if item["category"] not in CATEGORIES: errors.append(f"{where}: unknown category {item['category']}")
        for extra in item["extraCategories"]:
            if extra not in CATEGORIES: errors.append(f"{where}: unknown extra category {extra}")
        if not re.match(r"^https?://", item["sourceUrl"]): errors.append(f"{where}: no source URL")
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", item["accessDate"]): errors.append(f"{where}: no access date")
        if item["walkIn"] not in WALK_IN: errors.append(f"{where}: walkIn {item['walkIn']}")
        if item["spanishIntake"] not in YNS or item["interpreterOnRequest"] not in YNS: errors.append(f"{where}: language field")
        if item["baselineListingId"] and item["baselineListingId"] not in baseline_ids: errors.append(f"{where}: unknown baseline {item['baselineListingId']}")
        if item["lat"] is not None and not (36.9 < item["lat"] < 38.2 and -121.6 < item["lng"] < -120.3): errors.append(f"{where}: coordinates outside Stanislaus County")
        if item["phone"] != NS and not re.search(r"\(\d{3}\) \d{3}-\d{4}|^1-\d{3}-\d{3}-\d{4}$|^988$|^211$", item["phone"]): errors.append(f"{where}: phone format {item['phone']}")
        if item["website"] and not re.match(r"^https?://", item["website"]): errors.append(f"{where}: website URL")
        if set(item) != FIELDS: errors.append(f"{where}: unexpected fields {sorted(set(item) ^ FIELDS)}")
        k = key(item)
        if k in seen: errors.append(f"{where}: duplicate name+address")
        seen.add(k)
    mapped = Counter(i["baselineListingId"] for i in listings if i["baselineListingId"])
    for bid, n in mapped.items():
        if n > 1: errors.append(f"baseline {bid} mapped by {n} listings")
    return errors


def assign_ids(listings):
    ids = json.load(open(IDS)) if os.path.exists(IDS) else {}
    used = {int(v.split("-")[-1]) for v in ids.values()}
    nxt = max(used, default=0) + 1
    for item in listings:
        k = key(item)
        if k not in ids:
            ids[k] = f"ZS-D-{nxt:04d}"
            nxt += 1
        item["id"] = ids[k]
    live = {key(i) for i in listings}
    # Keep retired keys in the map so a number is never reused.
    return dict(sorted(ids.items(), key=lambda kv: kv[1])), live


def md_escape(text):
    return str(text or "").replace("|", "\\|").replace("\n", " ")


def write_doc(listings, skipped, batches, baseline, retired):
    public = [i for i in listings if not i["sensitive"]]
    hidden = [i for i in listings if i["sensitive"]]
    by_cat = Counter(i["category"] for i in listings)
    serves = Counter(c for i in listings for c in {i["category"], *i["extraCategories"]})
    by_city = Counter(i["city"] for i in public)
    mapped = sorted({i["baselineListingId"] for i in listings if i["baselineListingId"]}, key=lambda s: int(s[1:]))
    audit_only = [r for r in baseline if r["listingId"] not in mapped]
    sources = defaultdict(list)
    for i in listings:
        sources[i["sourceUrl"]].append(i)

    out = []
    w = out.append
    w("# ZipShift directory sources\n")
    w("Generated by `scripts/build-directory-listings.py` from the research batches in `scripts/directory-research/`. Do not edit by hand; edit a batch and rebuild.\n")
    w("Every listing records a public source URL and the date it was read. Nothing is staff-verified: each listing shows \"public source, not staff-verified\". "
      "Where a source is silent, the field says \"not stated\". Through batch 08, 211 Stanislaus was used only as a lead, never as the source of a listing; "
      "batch 09 (`b09_211_directory.py`, 2026-12-18) adds programs from the 211 Stanislaus Resource Directory supplied by the project owner, The project owner set 211 Stanislaus as a verified source on 2026-12-18: `b98_211_fill.py` fills blank fields from it and, where it disagrees with an earlier listing, uses 211's value (the listing keeps its ZS-D number). "
      "Domestic-violence listings are stored with `sensitive: true` and are never sent by the public routes.\n")
    w("## Totals\n")
    w(f"- Researched listings: **{len(listings)}** ({len(public)} public, {len(hidden)} stored hidden for safety)")
    w(f"- 2026-11-11 audit baseline rows: **{len(baseline)}**; {len(mapped)} are covered by a researched listing, {len(audit_only)} stay as audit-only listings (`AUD-L##`)")
    w(f"- Public directory size (researched public + audit-only public): **{len(public) + len([r for r in audit_only if not r['sensitive']])}**")
    w(f"- Skipped during research: **{len(skipped)}** entries, plus the **{len(retired)}** retired county CSV records")
    w(f"- Map pins: **{sum(1 for i in public if i['lat'] is not None)}** of {len(public)} public listings have coordinates, geocoded from the street address with the US Census geocoder (`scripts/geocode-directory.py`, cache `server/data/directory/geocodes.json`). Phone-only, online and multi-site listings have no pin; safety listings never do.")
    w(f"- Research batches: {', '.join(f'`{b}`' for b in batches)}. `b99_retag.py` adds the crisis, recovery, faith_based, lgbtq, library and dental need tags to earlier listings from their own names and services.\n")
    w("## Listings by category\n")
    w("Primary category, and every listing that serves the category (primary or extra), which is what the category filter matches.\n")
    w("| Category | Primary | Serves |")
    w("|---|---:|---:|")
    for c in CATEGORIES:
        w(f"| {c} | {by_cat.get(c, 0)} | {serves.get(c, 0)} |")
    w("")
    w("## Public listings by city\n")
    w("\"Countywide\" listings are phone, online or multi-site services and match every city filter. Unincorporated communities keep their own name.\n")
    w("| City | Listings |")
    w("|---|---:|")
    for city, n in sorted(by_city.items(), key=lambda kv: (-kv[1], kv[0])):
        w(f"| {city} | {n} |")
    w("")
    w("## Audit baseline mapping\n")
    w("| Audit ID | Researched listing |")
    w("|---|---|")
    for i in sorted([i for i in listings if i["baselineListingId"]], key=lambda i: int(i["baselineListingId"][1:])):
        w(f"| {i['baselineListingId']} | {i['id']} {md_escape(i['name'] if not i['sensitive'] else '(safety listing, hidden)')} |")
    w("")
    w("Audit rows with no researched match stay in the directory as audit-only listings: " + ", ".join(r["listingId"] for r in audit_only) + ".\n")
    w("## Sources\n")
    w("| Source | Access date | Listings |")
    w("|---|---|---:|")
    for url, items in sorted(sources.items(), key=lambda kv: (-len(kv[1]), kv[0])):
        dates = ", ".join(sorted({i["accessDate"] for i in items}))
        w(f"| {url} | {dates} | {len(items)} |")
    w("")
    w("## Skipped during research\n")
    w("Anything that could not be verified on an official or provider page, sat outside Stanislaus County, or was not a public service route.\n")
    w("| Entry | Reason | Source checked | Date |")
    w("|---|---|---|---|")
    for s in skipped:
        w(f"| {md_escape(s['name'])} | {md_escape(s['reason'])} | {md_escape(s.get('source') or 'none found')} | {s.get('accessDate', '')} |")
    w("")
    w("## Retired county CSV (73 records)\n")
    w("The auto-extracted `stanislaus_resources_titlecase_final.csv` was retired from the public directory on 2026-12-10. Its rows had no source URL or access date, "
      "many were page headings or merged cells rather than services (for example \"Modesto, CA\", \"Attn: Adult Services\", \"COMMUNITY PROVIDER RESOURCE LIST\"), "
      "and several merged two organizations into one row. None was carried over as-is; where a program still operates it was re-researched from its own or a county page above.\n")
    w("| CSV ID | Name as extracted |")
    w("|---|---|")
    for r in retired:
        w(f"| {r['id']} | {md_escape(r['name'])[:90]} |")
    w("")
    os.makedirs(os.path.dirname(DOC), exist_ok=True)
    open(DOC, "w", encoding="utf-8").write("\n".join(out))


def main():
    rows, skipped, batches = load_batches()
    listings = [normalise(r) for r in rows]
    baseline = json.load(open(BASELINE))
    errors = validate(listings, {r["listingId"] for r in baseline})
    if errors:
        print("\n".join(errors), file=sys.stderr)
        sys.exit(1)
    ids, _ = assign_ids(listings)
    listings.sort(key=lambda i: i["id"])
    ordered = [{"id": i["id"], **{k: v for k, v in i.items() if k != "id"}} for i in listings]
    json.dump(ordered, open(OUT, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    open(OUT, "a").write("\n")
    json.dump(ids, open(IDS, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    open(IDS, "a").write("\n")
    retired = json.load(open(os.path.join(RESEARCH, "retired-csv.json")))
    write_doc(ordered, skipped, batches, baseline, retired)
    cats = Counter(i["category"] for i in ordered)
    print(f"{len(ordered)} listings ({sum(i['sensitive'] for i in ordered)} hidden), {len(skipped)} skipped, {len(retired)} retired CSV")
    print(dict(sorted(cats.items())))


if __name__ == "__main__":
    main()
