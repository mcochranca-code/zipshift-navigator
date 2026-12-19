"""Runs after the research batches and before b99_retag. Fills BLANK fields on listings that were already in the
directory, using the 211 Stanislaus Resource Directory (https://www.211stanislaus.org/directory, read 2026-12-18).

Additive only: a field is filled only when it is empty or "not stated". Nothing is overwritten or removed.
Where 211 disagrees with an existing value, the existing value stays and the difference is listed in
docs/211-directory-review-2026-12-18.md for a human to check.
"""
import lib
from lib import NS

FILL = {
    "CSA CalFresh application - Modesto (Main Office)": {"website": "https://benefitscal.com/"},
    "WIC - Modesto (251 E Hackett Rd)": {"website": "https://www.schsa.org/publichealth/programs/wic/"},
    "Second Harvest of the Greater Valley (regional food bank)": {"website": "https://localfoodbank.org/food-pantry-referrals/"},
    "United Samaritans Foundation emergency food boxes (3-day supply)": {"website": "https://unitedsamaritans.org/"},
    "United Samaritans Foundation Turlock homeless services (mailing address, phone, showers, laundry)": {"website": "https://unitedsamaritans.org/"},
    "United Community Center food pantry": {"description": "Food assistance by appointment (United Community Foundation, Grayson Resource Center)."},
    "Riverbank Christian Food Sharing (Scout Hall)": {},
    "Victory Life Food Pantry / Modesto Love Center": {"website": "https://www.victorylifecenter.com/about-us/the-modesto-love-center/"},
    "Modesto Love Center food pantry": {"website": "https://www.victorylifecenter.com/about-us/the-modesto-love-center/"},
    "Vine House Cafe community meal": {"website": "https://www.vinehousemodesto.com/"},
    "MoPride People's Pantry": {"website": "https://centralvalleypridecenter.org/",
                                "description": "Food distribution open to the whole community: bread, canned goods, fruits and vegetables and more, as the community donates."},
    "Westside Food Pantry": {"website": "https://www.facebook.com/PattersonWestsideFoodPantry"},
    "Stanislaus County Access Center (coordinated entry)": {"website": "https://csocstan.com/get-help/"},
    "Project Sentinel (fair housing and tenant-landlord help)": {"website": "https://www.housing.org/about"},
    "Modesto Gospel Mission emergency shelter (men, women, children)": {"website": "https://www.mymission.org/"},
    "Turlock Gospel Mission emergency overnight shelter": {"website": "https://turlockgospelmission.org/"},
    "Turlock Gospel Mission Day Center": {"website": "https://turlockgospelmission.org/"},
    "Faith Home Teen Challenge food pantry": {"website": "https://www.fhtc.life/"},
    "Catholic Charities Veteran's Support Services": {"website": "https://www.ccstockton.org/veteran-services"},
    "Redwood Family Treatment Center": {"website": "https://redwoodfamilycenter.org/"},
    "Redwood Family Treatment Center residential and withdrawal management (Corson Ave)": {"website": "https://redwoodfamilycenter.org/"},
    "Youth Navigation Center Low Barrier Shelter (ages 18-24)": {"website": "https://www.yncstanislaus.org/get-help/"},
    "Youth Navigation Center drop-in and housing services (ages 13-24)": {"website": "https://www.yncstanislaus.org/get-help/"},
    "Hutton House youth shelter (ages 13-17)": {"website": "https://www.yncstanislaus.org/hutton-house/"},
    "Family Promise of Greater Modesto": {"website": "https://www.modestofamilypromise.org/",
                                          "hours": None},
    "Stanislaus County Affordable Housing Corporation (STANCO)": {"website": "https://stancoahc.com/",
                                                                   "description": "Develops and manages affordable housing projects."},
    "Community Housing and Shelter Services (CHSS)": {"website": "https://www.communityhousingandshelterservices.org/"},
    "We Care Program emergency shelter for men": {"website": "https://wecareturlock.org/"},
    "We Care Program permanent supportive housing and rapid re-housing": {"website": "https://wecareturlock.org/"},
    "American Red Cross - Modesto": {"website": "https://www.redcross.org/local/california/northern-california-coastal/about-us/locations/heart-of-the-valley.html"},
}


def blank(v):
    return v is None or (isinstance(v, str) and v.strip() in ("", NS))


FILLED = []
names = {r["name"] for r in lib.ALL}
missing = [n for n in FILL if n not in names]
if missing:
    raise SystemExit(f"b98_211_fill: no listing named {missing}")
for row in lib.ALL:
    for field, value in (FILL.get(row["name"]) or {}).items():
        if value is None:
            continue
        if blank(row.get(field)):
            row[field] = value
            FILLED.append((row["name"], field))
lib.FILLED_211 = FILLED

# 2026-12-18, project owner: "use 211 as verified source". Where 211 Stanislaus disagrees with an existing
# listing, 211's value now wins. The listing keeps its ZS-D number (listing-ids.json maps the new
# name+address key to the same number) and its source becomes the 211 directory.
D211 = "https://www.211stanislaus.org/directory"
OVERRIDE_211 = {
    "Riverbank Christian Food Sharing (Scout Hall)": {"address": "3718 High St, Riverbank, CA 95367", "phone": "(209) 869-3710"},
    "Oakdale Community Sharing Center food pantry": {"address": "579 Center St, Oakdale, CA 95361",
                                                     "hours": "Tue 8:00 AM-11:30 AM; 1st Thu of the month 8:00 AM-10:30 AM"},
    "Westside Food Pantry": {"phone": "(209) 892-8221"},
    "Community Housing and Shelter Services (CHSS)": {"address": "708 8th St, Modesto, CA 95354"},
    "Central Valley Opportunity Center (CVOC)": {"address": "1231 8th St, Ste 425, Modesto, CA 95354"},
    "Catholic Charities Veteran's Support Services": {"address": "1506 H St, Modesto, CA 95354", "phone": "(209) 444-5943",
                                                      "description": "Supportive services for homeless veterans and families at risk of homelessness: rental assistance, utility payments, medical and mental health referrals, food and nutrition help. Also (209) 529-3784."},
    "American Red Cross - Modesto": {"address": "2301 Woodland Ave, Ste 7-8, Modesto, CA", "phone": "(800) 733-2767", "hours": "24/7 phone line"},
    "Turlock Salvation Army food pantry": {"address": "893 Lander Ave, Turlock, CA 95380"},
}
missing = [n for n in OVERRIDE_211 if n not in names]
if missing:
    raise SystemExit(f"b98_211_fill: no listing named {missing}")
OVERRIDDEN = []
for row in lib.ALL:
    for field, value in (OVERRIDE_211.get(row["name"]) or {}).items():
        if row.get(field) != value:
            OVERRIDDEN.append((row["name"], field, row.get(field), value))
            row[field] = value
            if field == "address":
                row["zip"] = None  # re-derived from the address by the build
            row["sourceUrl"], row["accessDate"] = D211, "2026-12-18"
lib.OVERRIDDEN_211 = OVERRIDDEN
