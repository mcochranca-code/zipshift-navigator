"""Runs last. Adds the 2026-12-15 need categories (recovery, crisis, faith_based, lgbtq, library, dental)
as extra categories on listings from earlier batches, using only what each listing already states
(its name and subcategories). Primary categories are left as researched; nothing new is asserted.
"""
import re
import lib

RULES = [
    # (extra category, pattern matched against name + subcategories, case-insensitive)
    ("recovery", r"\bSUD\b|substance use|drug court|detox|withdrawal|medication for addiction|\bMAT\b|narcotic|alcoholics anonymous|al-anon|"
                 r"\bAegis\b|\bNirvana\b|New Hope Recovery|Addiction Free|Bicycle Health|Redwood Family|Stanislaus Recovery Center|First Step|"
                 r"DUI|drug diversion|recovery residence|sober"),
    ("crisis", r"crisis|988|psychiatric health facility|Garden Gate Respite|Runaway Safeline|suicide"),
    ("faith_based", r"church|mission\b|gospel|\bministr|catholic|salvation army|adventist|\bSDA\b|presbyterian|baptist|nazarene|assembly of god|"
                    r"islamic|teen challenge|vincent de paul|calvary|congregational|episcopal|fellowship|christian|brethren|"
                    r"Victory in Praise|Faith Home|Hope Tree|Echoes of Praise|Fruit of the Spirit|St\. Joseph's Food Pantry|"
                    r"St\. Jude|St\. Joachim|St\. Frances|Sacred Heart|Big Valley Grace|Enclave Community|Hope Church"),
    ("lgbtq", r"MoPride|CalPride|LGBTQ"),
    ("library", r"Library"),
    ("dental", r"\bdental\b"),
]
# Clinics whose names merely contain a saint or the word "Mission" (a site name) are not faith-based services.
EXCLUDE = {"faith_based": r"St\. Luke's Family Practice|Golden Valley Health Centers"}

for row in lib.ALL:
    text = " ".join([row["name"], *row.get("subcategories", [])])
    extras = list(row.get("extraCategories") or [])
    for cat, pattern in RULES:
        if cat == row["category"] or cat in extras:
            continue
        if cat in EXCLUDE and re.search(EXCLUDE[cat], text, re.I):
            continue
        if re.search(pattern, text, re.I):
            extras.append(cat)
    row["extraCategories"] = extras
