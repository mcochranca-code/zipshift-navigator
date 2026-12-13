import json, re
NS = "not stated"
ALL = []
ACCESS = "2026-12-10"  # access date stamped on each listing; later batches set lib.ACCESS
SKIPPED = []
def L(name, category, subs, address, city, phone, hours, source_url, *, eligibility=NS, docs=None, docs_alt=NS, docs_disclosed=None, spanish=NS, interpreter=NS, walk_in=NS, cost=NS, transit=NS, description="", zip_=None, web=None, extra_categories=None, sensitive=False, baseline=None):
    ALL.append(dict(name=name, category=category, subcategories=subs, extraCategories=extra_categories or [], address=address, city=city, zip=zip_, phone=phone, hours=hours, eligibility=eligibility,
        documents=docs, documentAlternatives=docs_alt, documentsDisclosedBeforeVisit=docs_disclosed, spanishIntake=spanish, interpreterOnRequest=interpreter,
        walkIn=walk_in, cost=cost, transitRoute=transit, description=description, website=web, sourceUrl=source_url, sensitive=sensitive, accessDate=ACCESS, baselineListingId=baseline))
def S(name, reason, source=None):
    SKIPPED.append(dict(name=name, reason=reason, source=source, accessDate=ACCESS))
def D(*items, level="required"):
    """items: (type,label) type in photo_id, ssn_card, birth_cert, income_proof, address_proof, other"""
    return [dict(type=t, label=l, level=level) for t,l in items]
