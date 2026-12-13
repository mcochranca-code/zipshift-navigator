import lib
from lib import L, S, D, NS
lib.ACCESS = "2026-12-12"

# ---------------- ID and documents ----------------
DMVM = "https://www.dmv.ca.gov/portal/field-office/modesto/"
DMVT = "https://www.dmv.ca.gov/portal/field-office/turlock/"
DMVID = "https://www.dmv.ca.gov/portal/driver-licenses-identification-cards/identification-id-cards/"
DMVH = "Mon-Tue 8:00 AM-5:00 PM; Wed 9:00 AM-5:00 PM; Thu-Fri 8:00 AM-5:00 PM"
iddocs = D(("other", "Identity document showing your true full name"), ("ssn_card", "Social Security number"), ("address_proof", "California residency documents (if you never had a California DL/ID)"))
L("DMV Modesto field office (California ID card)", "id_documents", ["California ID card", "driver license"], "124 Burney St, Modesto, CA 95354", "Modesto", NS, DMVH, DMVM,
  zip_="95354", docs=iddocs, docs_disclosed="yes", walk_in="walk-in or appointment", cost="Fee unless you qualify for a reduced-fee or no-fee ID",
  description="Get in line online or schedule an appointment. Self-serve kiosks nearby: 2001 McHenry Ave Ste C and 2100 Standiford Ave, Modesto.", baseline="L47")
L("DMV Turlock field office (California ID card)", "id_documents", ["California ID card", "driver license"], "825 E Monte Vista Ave, Turlock, CA 95382", "Turlock", NS, DMVH, DMVT,
  zip_="95382", docs=iddocs, docs_disclosed="yes", walk_in="walk-in or appointment", cost="Fee unless you qualify for a reduced-fee or no-fee ID",
  description="Get in line online or schedule an appointment. 24-hour kiosk at 3051 Countryside Dr, Turlock.")
L("DMV no-fee and reduced-fee California ID card", "id_documents", ["no-fee ID", "reduced-fee ID", "senior ID"], "Any DMV field office (Modesto: 124 Burney St)", "Countywide", NS, NS, DMVID,
  eligibility="No fee: people experiencing homelessness as defined by the McKinney-Vento Act (including youth and people fleeing domestic violence), and seniors 62+. Reduced fee: income-eligible people in qualifying assistance programs.",
  docs=iddocs + D(("other", "Reduced fee only: Verification for Reduced Fee ID Card (DL 937) completed by the assistance program")), docs_disclosed="yes", cost="free (no-fee ID) or reduced fee",
  description="Shelters, missions and assistance programs complete the verification form you take to DMV.", baseline="L46", extra_categories=["shelter"])
L("Stanislaus County Clerk-Recorder (certified birth certificates)", "id_documents", ["birth certificate", "vital records"], "1021 I St, Ste 101, Modesto, CA 95354", "Modesto", "(209) 525-5250", "Mon-Fri 8:00 AM-4:00 PM",
  "https://www.stancounty.com/clerkrecorder/vital-records/birth-certificate.shtm", zip_="95354", walk_in="yes", spanish="yes",
  cost="$34 per copy; cash, check or money order only (no cards)", docs=NS,
  description="Walk-ins only; complete the application in advance or at the lobby kiosk. Spanish line (209) 525-5252. Online orders through VitalChek cost extra and need a notarized sworn statement.", baseline="L48")
L("Social Security Administration Modesto field office", "id_documents", ["Social Security card", "SSI/SSDI", "Medicare"], "1521 N Carpenter Rd, Ste E1, Modesto, CA 95351", "Modesto", "(888) 748-7698", "Mon-Fri 9:00 AM-4:00 PM",
  "https://www.ssa.gov/data/FO-Address-Open-Close-Times.csv", zip_="95351", docs=NS,
  description="Office code 978. National line 1-800-772-1213.", extra_categories=["benefits"])

# ---------------- Employment ----------------
WF = "http://www.stanworkforce.com/job-seekers/locations-partners"
JOB = dict(cost="free", docs=NS, description="America's Job Center of California: job search help, computers, typing tests and certificates, career exploration; register for assisted services at 209-558-WORK.")
L("Modesto Job Center (America's Job Center)", "employment", ["job search", "training"], "629 12th St, Modesto, CA 95354", "Modesto", "(209) 558-6135", "Mon-Fri 8:30 AM-4:30 PM (closed 3rd Thu of each month)", WF, zip_="95354", **JOB)
L("Turlock Job Center (America's Job Center)", "employment", ["job search", "training"], "1310 W Main St, Turlock, CA 95380", "Turlock", "(209) 342-1860", "Mon-Fri 8:30 AM-12:30 PM, 1:00 PM-4:30 PM (closed 3rd Thu of each month)", WF, zip_="95380", **JOB)
L("Patterson Job Center (America's Job Center)", "employment", ["job search", "training"], "101 W Las Palmas Ave, Patterson, CA 95363", "Patterson", "(209) 525-4908", "Mon, Tue, Thu, Fri 8:30 AM-12:30 PM, 1:00 PM-4:30 PM (Wed closed except 3rd week, when closed Thu)", WF, zip_="95363", **JOB)
L("Oakdale Job Center (America's Job Center)", "employment", ["job search", "training"], "1405 W F St, Ste I, Oakdale, CA 95361", "Oakdale", "(209) 322-3564", "Mon-Wed, Fri 8:30 AM-12:30 PM, 1:00 PM-4:30 PM", WF, zip_="95361", **JOB)
L("Stanislaus County Workforce Development main office", "employment", ["WIOA services"], "251 E Hackett Rd, Ste C-2, Modesto, CA 95358", "Modesto", "(209) 558-2100", "Mon-Fri 8:00 AM-4:30 PM", WF, zip_="95358", cost="free", docs=NS)

# ---------------- Legal, expungement, reentry ----------------
L("California Rural Legal Assistance (CRLA) Modesto", "legal", ["civil legal aid"], "1020 15th St, Ste 22, Modesto, CA 95354", "Modesto", "(209) 577-3811", NS, "https://crla.org/locations/modesto",
  zip_="95354", docs=NS, description="CRLA headquarters office; online intake form on the source page.", baseline="L61")
PD = "https://www.stancounty.com/publicdefender/expungements.shtm"
L("Public Defender Clean Slate Program (record clearance)", "legal", ["expungement", "record clearance", "Prop 47"], "1021 I St, Ste 201, Modesto, CA 95354", "Modesto", "(209) 525-4200", "Mon-Fri 8:00 AM-12:00 PM, 1:00 PM-4:30 PM", PD,
  zip_="95354", cost="free record review; the office obtains your DOJ criminal history report at no cost", docs=NS,
  description="Submit a Clean Slate Application Request by email, fax (209) 525-4244 (ATTN: Clean Slate Program), mail or drop-off. Staff review your history and seek all relief you qualify for.", extra_categories=["reentry", "employment"])
L("Superior Court Self-Help Center", "legal", ["self-help", "family law", "small claims", "expungement forms"], "no fixed site", "Countywide", "(209) 548-6237", NS, "https://www.stanct.org/self-help",
  cost="free", docs=NS, walk_in="appointment",
  description="Free help for people representing themselves, by telephone appointment, email (self.help@stanct.org) or LiveChat. Small claims and landlord-tenant: (209) 530-3178.", baseline="L64")
L("Stanislaus County Probation, Adult Division", "reentry", ["probation", "reentry services"], "801 11th St, Modesto, CA 95354", "Modesto", "(209) 567-4120", NS, "https://www.stancounty.com/probation/",
  zip_="95354", docs=NS, description="Adult probation; the department page also explains how to restore voting eligibility for people with a criminal history.")

# ---------------- Veterans ----------------
L("Stanislaus County Veterans Services Office", "veterans", ["VA benefits", "claims help"], "3500 Coffee Rd, Ste 19, Modesto, CA 95354", "Modesto", "(209) 558-7380", "Mon-Thu 9:00 AM-12:00 PM, 1:00 PM-3:30 PM", "https://www.stancounty.com/vets/",
  zip_="95354", walk_in="yes", docs=NS,
  description="Walk-in and virtual benefits counseling and claims assistance Mon-Thu; appointments Friday afternoons. Office open Mon-Fri 8:00 AM-4:30 PM; walk-in hours subject to change. Medivan rides to VA care listed on the department site.", extra_categories=["benefits"])
L("Catholic Charities Veteran's Support Services", "veterans", ["veteran housing assistance"], "2351 Tenaya Dr, Ste D, Modesto, CA", "Modesto", "(209) 529-3784", NS, "https://www.stancoe.org/families/homeless-education",
  eligibility="Low-income veteran families who are homeless or at imminent risk", docs=NS, description="Listed in the Stanislaus County Office of Education homelessness vendor list.", extra_categories=["housing"])

# ---------------- Transportation ----------------
L("StanRTA Modesto Transit Center customer service (fares and half-fare card)", "transportation", ["bus passes", "half-fare card", "youth ride free"], "1001 9th St, Modesto, CA 95354", "Modesto", "(209) 527-4900", NS, "https://stanrta.org/170/Fares",
  zip_="95354", cost="$2 all-day; half fare $1 (seniors 65+, disability, Medicare, veterans); youth 0-18 and MJC students free",
  docs=D(("other", "Half fare only: StanRTA Half Fare card, Medicare card, ADA Paratransit card or ID showing veteran status"), level="required"), docs_disclosed="yes",
  description="Buy 1-, 7- and 31-day passes at the Transit Center office or on the Token Transit app; 1-day passes on the bus with exact cash. Transfers to Turlock Transit $0.25.")

# ---------------- Phones and internet ----------------
L("California LifeLine (discounted phone service)", "phones_internet", ["Lifeline", "phone discount"], "no fixed site", "Countywide", "1-877-858-7463", "Mon-Fri 7:00 AM-7:00 PM",
  "https://www.cpuc.ca.gov/consumer-support/financial-assistance-savings-and-discounts/lifeline", docs=NS,
  description="Administrator line for applications and renewals. General information: 1-866-272-0349. Denials and appeals: CPUC Consumer Affairs 1-800-649-7570.")
L("Stanislaus County Library Wi-Fi hotspots and Home Connectivity Kits", "phones_internet", ["hotspot lending", "laptop lending"], "1500 I St, Modesto, CA 95354 (and branches)", "Countywide", "(209) 558-7800", NS,
  "https://www.stanislauslibrary.org/about_cards.shtm", cost="free with a library card",
  docs=D(("photo_id", "Photo ID (Full Access card)"), ("address_proof", "Proof of address (Full Access card)")), docs_disclosed="yes",
  description="Limit one hotspot or kit per card; holds must be picked up within 3 days; no renewals.")
L("Stanislaus County Library public computers and Wi-Fi", "phones_internet", ["public computers", "free Wi-Fi", "printing", "scanning and fax"], "Branches in Ceres, Denair, Empire, Hughson, Keyes, Modesto, Newman, Oakdale, Patterson, Riverbank, Salida, Turlock and Waterford", "Countywide", "(209) 558-7800", "Varies by branch",
  "https://www.stanislauslibrary.org/about_hours.shtm", cost="free", docs=NS,
  description="Public computers for ages 13+ need a library card (up to 180 minutes a day); Wi-Fi network 'Stanislaus_Library'. Branch hours on the source page.")

# ---------------- Mail, storage, hygiene ----------------
L("United Samaritans Foundation Turlock homeless services (mailing address, phone, showers, laundry)", "storage_mail", ["mailing address", "phone use", "showers", "laundry", "breakfast"], "S Broadway, Turlock, CA", "Turlock", "(209) 668-4853", NS,
  "https://www.stancoe.org/families/homeless-education", docs=NS,
  description="Drop-in breakfast center, laundry and shower facilities, and use of a phone number and address for job searches (Stanislaus County Office of Education vendor list).", extra_categories=["hygiene", "phones_internet", "food"])

# ---------------- Pets ----------------
L("Stanislaus Animal Services Agency (SASA)", "pets", ["animal shelter", "lost and found pets", "dog licensing"], "3647 Cornucopia Way, Modesto, CA 95358", "Modesto", "(209) 558-7387", NS, "https://www.stanislausanimalservices.com/",
  zip_="95358", docs=NS, description="Phone listed as (209) 558-PETS. Stray dog and cat intake by appointment; Lost & Found hotline (209) 558-7369 (Finder to Foster program).")

# ---------------- Youth ----------------
L("Stanislaus County Office of Education Homeless Education Program", "youth", ["McKinney-Vento", "school enrollment help"], "1325 H St, Modesto, CA 95354", "Modesto", "(209) 238-1511", NS, "https://www.stancoe.org/families/homeless-education",
  zip_="95354", docs=NS, description="Every school district has a homeless education liaison who helps with enrollment, school choice, transportation and supplies.")

# ---------------- Domestic violence: stored, never public ----------------
L("HAVEN emergency shelter (domestic violence, sexual assault, trafficking)", "dv", ["DV shelter"], "Confidential location", "Countywide", "(209) 577-5980", "24/7", "https://www.havenstan.org/shelter-1",
  sensitive=True, baseline="L03", description="Intake by phone assessment on the 24-hour crisis line; six-week program.")
L("HAVEN 24-hour crisis line and advocacy", "dv", ["DV crisis line", "advocacy", "restraining order help"], "no fixed site", "Countywide", "(209) 577-5980", "24/7", "https://www.havenstan.org/",
  sensitive=True, description="Business line (209) 524-4331, Mon-Fri 8:30 AM-4:30 PM.")
L("Family Justice Center of Stanislaus", "dv", ["DV advocacy", "victim services"], "Withheld", "Countywide", NS, NS, "https://www.stanislausfamilyjustice.org/",
  sensitive=True, baseline="L63")

# ---------------- Skipped in this batch ----------------
S("StanRTA ADA Paratransit", "Only seen in a search excerpt this session; page not opened, so not listed", "https://stanrta.org/479/ADA-Paratransit")
S("Access Center homeless mail pickup", "Only stated by 211 records (lead only); no official or provider page found", "https://www.211stanislaus.org/directory")
S("EDD office in Stanislaus County", "No Stanislaus EDD walk-in office verified on the EDD locator page; the Job Centers above give in-person help", "https://www.edd.ca.gov/en/office-locator/")
S("CRLA record-clearing line (Suite 20, 209-859-0519)", "From a third-party referral list (LSPC); conflicts with CRLA's own page (Suite 22, 209-577-3811); kept CRLA's own page", "https://accessprojectca.org/wp-content/uploads/2026/07/LSPC-Clean-Slate-Referral-List-April-2026.pdf")
S("SSA Turlock office", "No Turlock field office in SSA's official office file", "https://www.ssa.gov/data/FO-Address-Open-Close-Times.csv")
S("Low-cost pet vaccination / spay-neuter clinics", "No provider or county page verified this session", None)
S("Dedicated storage lockers for belongings", "No Stanislaus storage program verified; Turlock Gospel Mission secured bins and ACES possessions policy are noted on those listings", None)
