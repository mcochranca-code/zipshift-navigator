#!/usr/bin/env python3
"""Freeze the 64-listing Published-Route Audit (access date 2026-11-11) as the
directory's temporal-study baseline (spec M-4, C-2, M-3).

Usage: python3 scripts/import-route-audit.py <Published-Route-Audit-2026-11-11.xlsx>

Only published-route fields are copied: identifiers, sources, access date,
languages, intake route flags and the document inventory. Retired HSAI and
index columns (hsai_*, dbi_*, acc_*) are deliberately not imported.
The output is committed and must not be edited by hand: re-audits (T+90,
T+180) are stored as new waves, never as edits to this file.
"""
import json, sys
import openpyxl

OUT = "server/data/directory/route-audit-baseline-2026-11-11.json"
DOC_FIELDS = [
    ("doc_identity", "photo_id", "Identity document"),
    ("doc_ssn", "ssn_card", "Social Security number or card"),
    ("doc_birth_cert", "birth_cert", "Birth certificate"),
    ("doc_income", "income_proof", "Income verification"),
    ("doc_residence", "address_proof", "Proof of residence/address"),
    ("doc_homeless_verif", "other", "Proof of homelessness or housing instability"),
    ("doc_medical_card", "other", "Medi-Cal or insurance card"),
    ("doc_referral_or_auth", "other", "Referral form or plan authorization"),
    ("doc_assessment_interview", "other", "Assessment, screening or interview"),
    ("doc_release_info", "other", "Release of information"),
]
# Sensitive (domestic-violence / sexual-assault) listings: never public, documents "withheld for safety".
SENSITIVE_IDS = {"L03", "L63"}


def flag(value):
    return None if value is None or value == "NA" else int(value)


def main(path):
    ws = openpyxl.load_workbook(path, data_only=True)["listings"]
    rows = list(ws.iter_rows(values_only=True))
    header = rows[0]
    out = []
    for raw in rows[1:]:
        r = dict(zip(header, raw))
        if not r.get("listing_id"):
            continue
        sensitive = r["listing_id"] in SENSITIVE_IDS
        docs = []
        withheld = any(r.get(f) == 9 for f, _, _ in DOC_FIELDS)
        for field, doc_type, label in DOC_FIELDS:
            if r.get(field) == 1:
                docs.append({"type": doc_type, "label": label, "level": "required"})
        if r.get("doc_other") == 1:
            docs.append({"type": "other", "label": r.get("doc_other_text") or "Other required form", "level": "required"})
        languages = r.get("languages") or ""
        lang = languages.lower()
        spanish = "yes" if "spanish" in lang else ("not stated" if not languages else "no")
        interpreter = "yes" if ("language line" in lang or "other as needed" in lang or "20+ languages" in lang) else "not stated"
        disclosure = r.get("docs_disclosure")
        out.append({
            "listingId": r["listing_id"],
            "domain": r["domain"],
            "organization": r["organization"],
            "service": r["service"],
            "accessDate": str(r["access_date"])[:10],
            "sourceUrl": r.get("source_provider") or r.get("source_211") or r.get("source_other"),
            "sources": {"211": r.get("source_211"), "provider": r.get("source_provider"), "other": r.get("source_other")},
            "languages": languages or None,
            "spanishIntake": spanish,
            "interpreterOnRequest": interpreter,
            "intake": {
                "walkIn": flag(r.get("intake_walkin")), "phone": flag(r.get("intake_phone")), "online": flag(r.get("intake_online")),
                "mail": flag(r.get("intake_mail")), "referralOnly": flag(r.get("referral_only")), "appointmentRequired": flag(r.get("appointment_required")),
            },
            "hoursStated": flag(r.get("hours_stated")),
            "eligibilityStated": flag(r.get("eligibility_stated")),
            "documents": "withheld for safety" if (sensitive or withheld) else docs,
            "documentsDisclosure": "withheld for safety" if (sensitive or withheld) else {"listed": "listed", "none": "none stated", "nd": "not disclosed"}.get(disclosure, disclosure),
            "alternativesStated": None if r.get("alt_to_id_stated") in (None, "NA") else bool(r.get("alt_to_id_stated")),
            "sensitive": sensitive,
            "verificationStatus": "public source, not staff-verified",
        })
    with open(OUT, "w") as fh:
        json.dump(out, fh, indent=1, ensure_ascii=False)
        fh.write("\n")
    print(f"wrote {len(out)} listings to {OUT}")


if __name__ == "__main__":
    main(sys.argv[1])
