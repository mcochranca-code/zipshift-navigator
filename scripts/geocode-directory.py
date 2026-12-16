#!/usr/bin/env python3
"""Geocode directory listing addresses with the free US Census batch geocoder.

    python3 scripts/geocode-directory.py        # fills server/data/directory/geocodes.json
    python3 scripts/build-directory-listings.py # then rebuild so listings carry lat/lng

Only street addresses are sent (no names, nothing about any person). Safety listings are skipped.
Addresses the Census cannot match stay out of the cache, so those listings simply have no map pin.
Existing cache entries are kept, so reruns only send new addresses.
"""
import csv, io, json, os, re, sys, urllib.request, uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
OUT = os.path.join(ROOT, "server", "data", "directory", "geocodes.json")
URL = "https://geocoding.geo.census.gov/geocoder/locations/addressbatch"

STREET = re.compile(r"^\s*(\d+[A-Z]?(?:\s*&\s*\d+)?)\s+(.+?),\s*(?:(?:Ste|Suite|Bldg|Unit|Room|#)[^,]*,\s*)?([A-Za-z .]+),\s*CA\s*(\d{5})?", re.I)


def load_rows():
    import importlib.util
    spec = importlib.util.spec_from_file_location("build", os.path.join(ROOT, "scripts", "build-directory-listings.py"))
    build = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(build)
    rows, _, _ = build.load_batches()
    return rows


def parse(address):
    m = STREET.match(address)
    if not m:
        return None
    number = m.group(1).split("&")[0].strip()
    street = re.sub(r"\s*\((.*?)\)", "", m.group(2)).strip()
    street = re.sub(r",?\s*(Ste|Suite|Bldg|Unit|Room|#)\b.*$", "", street, flags=re.I).strip()
    return f"{number} {street}", m.group(3).strip(), m.group(4) or ""


def batch(rows):
    buf = io.StringIO()
    w = csv.writer(buf)
    for key, (street, city, zip_) in rows.items():
        w.writerow([key, street, city, "CA", zip_])
    boundary = uuid.uuid4().hex
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"benchmark\"\r\n\r\nPublic_AR_Current\r\n"
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"addressFile\"; filename=\"a.csv\"\r\nContent-Type: text/csv\r\n\r\n{buf.getvalue()}\r\n--{boundary}--\r\n").encode()
    req = urllib.request.Request(URL, data=body, headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    with urllib.request.urlopen(req, timeout=110) as resp:
        return resp.read().decode("utf-8", "replace")


def main():
    cache = json.load(open(OUT)) if os.path.exists(OUT) else {}
    todo, index = {}, {}
    for row in load_rows():
        if row.get("sensitive") or row["category"] == "dv":
            continue
        address = row["address"].strip()
        if address in cache:
            continue
        parsed = parse(address)
        if not parsed:
            continue
        key = str(len(index) + 1)
        index[key] = address
        todo[key] = parsed
    print(f"{len(todo)} addresses to geocode ({len(cache)} cached)")
    items = list(todo.items())
    for start in range(0, len(items), 200):
        chunk = dict(items[start:start + 200])
        text = batch(chunk)
        for rec in csv.reader(io.StringIO(text)):
            if len(rec) >= 6 and rec[2] == "Match" and rec[5]:
                lng, lat = (float(v) for v in rec[5].split(","))
                cache[index[rec[0]]] = {"lat": round(lat, 6), "lng": round(lng, 6), "match": rec[3].lower(), "matched": rec[4], "source": "US Census Geocoder (Public_AR_Current)"}
    json.dump(dict(sorted(cache.items())), open(OUT, "w"), indent=1)
    open(OUT, "a").write("\n")
    print(f"{len(cache)} cached")


if __name__ == "__main__":
    main()
