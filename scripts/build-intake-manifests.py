#!/usr/bin/env python3
"""Builds shared/intakeForms/manifests.json from the official blank intake PDFs.

Offline developer tool (not run at build or request time). Requires pypdf (+ cryptography for
cdph6247.pdf, which carries an owner password) and poppler's pdftotext.

    python3 scripts/build-intake-manifests.py

For every AcroForm field it records the PDF field name, a cleaned-up label (tooltip when it is
meaningful, otherwise the nearest words printed on the page), the field type, page, position,
radio/checkbox export values with their printed labels, and max length. Signature slots
(where the client/staff typed name, date and drawn signature go) come from SIGNATURE_SLOTS below,
reviewed by hand against each form.
"""
import json, os, re, subprocess, sys, html
from collections import defaultdict
import pypdf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FORMS_DIR = os.path.join(ROOT, "client/public/forms/intake")
OUT = os.path.join(ROOT, "shared/intakeForms/manifests.json")

# Slugs match INTAKE_PACKET_SEEDS in server/index.ts.
FILES = {
    "residential-admission-packet": "00_Complete_Residential_Intake_Packet.pdf",
    "caloms-admission": "01_CalOMS_Admission.pdf",
    "tb-screening-consent": "02_TB_Screening_Consent.pdf",
    "asam-medical-necessity": "03_ASAM_Medical_Necessity.pdf",
    "bhrs-materials-acknowledgment": "04_BHRS_Materials_Acknowledgment.pdf",
    "42-cfr-part-2-provider-consent": "42-CFR-Part-II-Provider-Consent-Form_DC_v2_Fillable.pdf",
    "california-hipaa-medical-release": "California-HIPAA-Medical-Release-Form.pdf",
    "dhcs-6236": "DHCS_6236.pdf",
    "adult-biopsychosocial-assessment": "adult_assessment.pdf",
    "cdph-6247": "cdph6247.pdf",
}


def packet_slots():
    slots = []
    for n in range(1, 17):
        p = f"R{n:02d}__"
        slots.append({"role": "client", "signatureField": p + "client_signature", "dateField": p + "client_signed_date"})
        slots.append({"role": "staff", "signatureField": p + "staff_signature", "dateField": p + "staff_signed_date"})
    return slots


def prefixed(prefix, client, staff):
    out = []
    if client:
        out.append({"role": "client", "signatureField": prefix + client[0], "dateField": prefix + client[1]})
    if staff:
        out.append({"role": "staff", "signatureField": prefix + staff[0], "dateField": prefix + staff[1]})
    return out


SIGNATURE_SLOTS = {
    "residential-admission-packet": packet_slots(),
    "caloms-admission": prefixed("01_CalOMS_Admission__", ("patient_signature", "patient_sign_date"), ("staff_signature", "staff_sign_date")),
    "tb-screening-consent": prefixed("02_TB_Screening_Consent__", ("patient_signature", "patient_sign_date"), ("staff_signature", "staff_sign_date")),
    "asam-medical-necessity": prefixed("03_ASAM_Medical_Necessity__", None, ("lpha_signature", "lpha_date")) + [{"role": "staff", "nameField": "03_ASAM_Medical_Necessity__lpha_name"}],
    "bhrs-materials-acknowledgment": prefixed("04_BHRS_Materials_Acknowledgment__", ("patient_signature", "patient_sign_date"), ("staff_signature", "staff_sign_date")),
    "42-cfr-part-2-provider-consent": [{"role": "client", "signatureField": "Signature Patient", "nameField": "Printed Name"}],
    # Bilingual form: the same authorization in English (pp. 1-3) and Spanish (pp. 4-6); both signature blocks are stamped.
    "california-hipaa-medical-release": [{"role": "client", "signatureField": "Signature", "dateField": "Date"}, {"role": "client", "signatureField": "Firma", "dateField": "Fecha"}],
    "dhcs-6236": [{"role": "client", "signatureField": "Member Signature", "dateField": "Signature Date"}],
    "adult-biopsychosocial-assessment": [{"role": "staff", "signatureField": "Signature1_es_:signer:signature", "dateField": "Date"}],
    "cdph-6247": [{"role": "client", "signatureField": "Signed by Individual", "dateField": "Signed by Individual Date"}],
}

BAD_TOOLTIP = re.compile(r"^((?i:undefined|text\d*|check ?box\d*)|\[?\d+\]?|[A-Z]{1,5}(_\d+)?|.{0,2})$")
GENERIC_CHOICE = {"done", "pending", "n/a", "yes", "no", "na", "declined", "offered", "provided"}
GRID_JUNK = re.compile(r"^[\s\u25a1\-\u2014NnOoUuDdYyLlJjCc]+$")
DATE_HINT = re.compile(r"(\bdate\b|\bdob\b|mm/dd|month/day|fecha|date of birth)", re.I)
NOT_DATE = re.compile(r"(time|range|event|version|reviewer|when\?|received|edition|delivery|notice|authorization date, if|due)", re.I)

# Hand-reviewed labels where the PDF's tooltip is wrong or missing.
LABEL_OVERRIDES = {
    "42-cfr-part-2-provider-consent": {
        "Signature Patient": "Signature of patient (typed name)",
        "Printed Name": "Patient printed name",
        "Signature Legal Guardian": "Signature of legal guardian, parent, or authorized representative (typed name)",
        "Printed Name_2": "Guardian / representative printed name",
        "Check Box1": "Disclose all substance use disorder data for treatment, payment, and health care operations",
    },
    "adult-biopsychosocial-assessment": {"Signature1_es_:signer:signature": "Clinician signature (typed name)", "Date": "Clinician signature date"},
}

# adult_assessment.pdf page 6 is a substance-use grid of small text cells (staff type N or Y).
ADULT_GRID_COLUMNS = [(30, 104, "Current use?"), (104, 197, "Ever used?"), (197, 264, "Amount and frequency of use"),
                      (264, 334, "How often a strong urge to use"), (334, 391, "Use has led to problems"), (391, 439, "Don't do what's expected due to use"),
                      (439, 487, "Others express concern"), (487, 530, "Tried to cut down or stop"), (530, 600, "Withdrawal symptoms")]


def words_by_page(path):
    out = subprocess.run(["pdftotext", "-bbox", path, "-"], capture_output=True, text=True, check=True).stdout
    pages, current = [], None
    for line in out.splitlines():
        m = re.search(r'<page width="([\d.]+)" height="([\d.]+)"', line)
        if m:
            current = {"w": float(m.group(1)), "h": float(m.group(2)), "words": []}
            pages.append(current)
            continue
        m = re.search(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*)</word>', line)
        if m and current is not None:
            current["words"].append((float(m.group(1)), float(m.group(2)), float(m.group(3)), float(m.group(4)), html.unescape(m.group(5))))
    return pages


def clean(text):
    text = re.sub(r"\s+", " ", (text or "")).strip()
    text = re.sub(r"\s*\[\d+\]$", "", text)
    text = re.sub(r"_\d+$", "", text)
    text = text.strip(" :;,_")
    if text.count("(") > text.count(")"):
        text += ")"
    return text[:160]


def words_right(page, rect, limit_x):
    x0, top, x1, bottom = rect
    cy = (top + bottom) / 2
    picked = [w for w in page["words"] if w[0] >= x1 - 1 and w[0] < limit_x and w[1] - 3 <= cy <= w[3] + 3]
    picked.sort(key=lambda w: w[0])
    return " ".join(w[4] for w in picked[:10])


def words_left(page, rect):
    x0, top, x1, bottom = rect
    cy = (top + bottom) / 2
    picked = [w for w in page["words"] if w[2] <= x0 + 1 and w[2] > x0 - 260 and w[1] - 3 <= cy <= w[3] + 3]
    picked.sort(key=lambda w: w[0])
    # keep the run of words nearest the field
    run = []
    for w in reversed(picked):
        if w[4] in ("Done", "Pending", "N/A", "\u25a1", "\u2610"):
            if run:
                break
            continue
        if run and run[0][0] - w[2] > 25:
            break
        run.insert(0, w)
    return " ".join(w[4] for w in run)


def words_above(page, rect, window=16):
    x0, top, x1, bottom = rect
    picked = [w for w in page["words"] if w[3] <= top + 1 and w[3] > top - window and w[2] > x0 - 2 and w[0] < x1]
    picked.sort(key=lambda w: (round(w[1]), w[0]))
    return " ".join(w[4] for w in picked[:12])


def field_name(annot):
    parts, obj = [], annot
    while obj is not None:
        if "/T" in obj:
            parts.insert(0, str(obj["/T"]))
        obj = obj.get("/Parent")
        obj = obj.get_object() if obj is not None else None
    return ".".join(parts)


def field_attr(annot, key):
    obj = annot
    while obj is not None:
        if key in obj:
            return obj[key]
        obj = obj.get("/Parent")
        obj = obj.get_object() if obj is not None else None
    return None


def build(slug, file_name):
    path = os.path.join(FORMS_DIR, file_name)
    reader = pypdf.PdfReader(path)
    encrypted = reader.is_encrypted
    if encrypted:
        reader.decrypt("")
    pages = words_by_page(path)
    fields = {}
    order = []
    for page_index, page in enumerate(reader.pages):
        mb = page.mediabox
        height = float(mb.top)
        wp = pages[page_index]
        for ref in page.get("/Annots") or []:
            annot = ref.get_object()
            if annot.get("/Subtype") != "/Widget":
                continue
            name = field_name(annot)
            if not name:
                continue
            ft = str(field_attr(annot, "/FT"))
            ff = int(field_attr(annot, "/Ff") or 0)
            r = [float(v) for v in annot["/Rect"]]
            rect_top = (min(r[0], r[2]), height - max(r[1], r[3]), max(r[0], r[2]), height - min(r[1], r[3]))
            pdf_name = name
            if name in fields and fields[name]["ft"] != ft:
                # Two different fields share one name in the source (04_BHRS directive_status); key the second apart.
                name = f"{name}#{ft[1:].lower()}"
            entry = fields.get(name)
            if entry is None:
                tooltip = field_attr(annot, "/TU")
                entry = {"name": name, "pdfName": pdf_name, "ft": ft, "ff": ff, "page": page_index + 1, "rect": rect_top, "tooltip": str(tooltip) if tooltip else None,
                         "widgets": [], "maxLen": field_attr(annot, "/MaxLen"), "opt": field_attr(annot, "/Opt")}
                fields[name] = entry
                order.append(name)
            states = [str(k)[1:] for k in (annot.get("/AP", {}).get("/N", {}) or {}).keys() if str(k) != "/Off"]
            entry["widgets"].append({"page": page_index + 1, "rect": rect_top, "state": states[0] if states else None, "wp": wp})
    page_rects = defaultdict(list)
    for e in fields.values():
        for w in e["widgets"]:
            page_rects[w["page"]].append(w["rect"])

    def next_widget_x(w):
        x0, top, x1, bottom = w["rect"]
        cands = [r[0] for r in page_rects[w["page"]] if r[0] > x1 - 1 and abs((r[1] + r[3]) / 2 - (top + bottom) / 2) < 6]
        return min(cands, default=x1 + 260)

    headings = {}
    for i, wp_ in enumerate(pages):
        top_words = sorted([w for w in wp_["words"] if w[1] > 20], key=lambda w: (round(w[1] / 4), w[0]))
        if top_words:
            first_y = round(top_words[0][1] / 4)
            headings[i + 1] = clean(" ".join(w[4] for w in top_words if round(w[1] / 4) == first_y))[:90]

    out_fields = []
    for name in order:
        e = fields[name]
        tooltip = e["tooltip"]
        w0 = e["widgets"][0]
        wp = w0["wp"]
        if e["ft"] == "/Sig":
            ftype = "signature"
        elif e["ft"] == "/Btn":
            ftype = "radio" if (e["ff"] & (1 << 15)) else "checkbox"
            if e["ff"] & (1 << 16):
                continue  # push buttons carry no data
        elif e["ft"] == "/Ch":
            ftype = "dropdown"
        else:
            ftype = "textarea" if (e["ff"] & (1 << 12)) or (e["rect"][3] - e["rect"][1]) > 40 else "text"
        label = None
        if ftype == "radio":
            # Radio tooltips read "Question?: First option"; keep the question.
            q = (tooltip or "").rsplit(":", 1)[0] if tooltip and ":" in tooltip else tooltip
            label = clean(q) if q and not BAD_TOOLTIP.match(q.strip()) else None
        elif tooltip and not BAD_TOOLTIP.match(tooltip.strip()):
            label = clean(tooltip)
        if not label and ftype in ("checkbox",):
            label = clean(words_right(wp, w0["rect"], next_widget_x(w0)))
        if label and ftype == "checkbox" and label.lower() in GENERIC_CHOICE:
            row = clean(words_left(wp, w0["rect"])) or clean(words_above(wp, (0, w0["rect"][1], wp["w"], w0["rect"][3]), 18))
            if row:
                label = f"{row}: {label}"
        if slug == "adult-biopsychosocial-assessment" and e["page"] == 6 and 140 <= w0["rect"][1] <= 380:
            cy = (w0["rect"][1] + w0["rect"][3]) / 2
            subs = [w for w in wp["words"] if w[0] < 60 and 145 <= w[1] <= 375]
            row = min(subs, key=lambda w: abs((w[1] + w[3]) / 2 - cy), default=None)
            column = next((c[2] for c in ADULT_GRID_COLUMNS if c[0] <= w0["rect"][0] < c[1]), None)
            if row and column and abs((row[1] + row[3]) / 2 - cy) < 14:
                label = f"{row[4]} — {column}"
        if label and (GRID_JUNK.match(label) or BAD_TOOLTIP.match(label)):
            label = None
        if not label:
            left = clean(words_left(wp, w0["rect"]))
            above = clean(words_above(wp, w0["rect"]))
            label = " — ".join([p for p in (left, above) if p]) if (left and above and len(left) < 30) else (left or above)
        if not label:
            label = clean(words_above(wp, w0["rect"], 48))
        if not label:
            fallback = clean(re.sub(r"[_]+", " ", name))
            label = fallback if fallback and not re.match(r"^(undefined|text)?\s*\d*$", fallback, re.I) else f"Additional entry (page {e['page']})"
        label = LABEL_OVERRIDES.get(slug, {}).get(name, label)
        item = {"name": name, "label": label, "type": ftype, "page": e["page"],
                **({"pdfName": e["pdfName"]} if e["pdfName"] != name else {}),
                "y": round(e["rect"][1], 1), "x": round(e["rect"][0], 1)}
        if ftype == "text" and DATE_HINT.search(label + " " + name) and not NOT_DATE.search(label):
            item["type"] = "date"
        if e["maxLen"]:
            item["maxLength"] = int(e["maxLen"])
        if ftype == "radio":
            opts = []
            ws = sorted(e["widgets"], key=lambda w: (w["page"], round(w["rect"][1] / 4), w["rect"][0]))
            for i, w in enumerate(ws):
                if not w["state"]:
                    continue
                same_line = [o for o in ws if o["page"] == w["page"] and abs(o["rect"][1] - w["rect"][1]) < 4 and o["rect"][0] > w["rect"][0]]
                limit = min([o["rect"][0] for o in same_line], default=next_widget_x(w))
                text = clean(words_right(w["wp"], w["rect"], limit)) or w["state"].replace("_", " ")
                if not any(o["value"] == w["state"] for o in opts):
                    opts.append({"value": w["state"], "label": text})
            item["options"] = opts
        if ftype == "checkbox":
            item["onValue"] = next((w["state"] for w in e["widgets"] if w["state"]), "Yes")
        if ftype == "dropdown" and e["opt"]:
            item["options"] = [{"value": str(o[0] if isinstance(o, list) else o), "label": str(o[1] if isinstance(o, list) else o)} for o in e["opt"]]
        out_fields.append(item)
    out_fields.sort(key=lambda f: (f["page"], round(f["y"] / 6), f["x"]))
    slots = SIGNATURE_SLOTS.get(slug, [])
    names = {f["name"] for f in out_fields}
    if slug == "residential-admission-packet":
        # Not every packet section carries both a resident and a staff signature line.
        slots = [slot for slot in slots if all(slot[k] in names for k in ("signatureField", "dateField"))]
    for slot in slots:
        for key in ("signatureField", "dateField", "nameField"):
            if key in slot and slot[key] not in names:
                raise SystemExit(f"{slug}: signature slot field missing: {slot[key]}")
    reserved = {slot.get(k) for slot in slots for k in ("signatureField", "dateField", "nameField") if slot.get(k)}
    for f in out_fields:
        f.pop("x", None); f.pop("y", None)
        if f["name"] in reserved:
            f["signatureSlot"] = True
    return {
        "slug": slug,
        "sourceFileName": file_name,
        "pageCount": len(reader.pages),
        "mode": "acroform" if out_fields else "flat",
        # pdf-lib cannot write to encrypted PDFs, so these get a completion record instead of a filled official form.
        "fillStrategy": "summary" if encrypted else "acroform",
        "encrypted": encrypted,
        "fields": out_fields,
        "signatureSlots": slots,
        "pageHeadings": {str(k): v for k, v in headings.items()},
    }


def main():
    manifests = {slug: build(slug, file_name) for slug, file_name in FILES.items()}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as fh:
        json.dump(manifests, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    for slug, m in manifests.items():
        kinds = defaultdict(int)
        for f in m["fields"]:
            kinds[f["type"]] += 1
        print(slug, m["mode"], m["fillStrategy"], len(m["fields"]), dict(kinds))


if __name__ == "__main__":
    sys.exit(main())
