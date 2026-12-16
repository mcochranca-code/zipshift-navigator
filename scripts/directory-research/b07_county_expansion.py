"""Batch 07 (2026-12-15): county-wide expansion so every Stanislaus County community is covered.

Sources are official agency, state-data or provider pages; each listing carries the page it came from.
State datasets used:
  - DHCS SUD Recovery Treatment Facilities (licensed/certified SUD programs), filtered to Stanislaus County
  - CDPH/HCAI Licensed Healthcare Facility Listing (Dec 2026), filtered to open Stanislaus community clinics and hospitals
Fields a source does not state stay "not stated".
"""
import lib
from lib import L, S, NS

lib.ACCESS = "2026-12-15"

DHCS = "https://services7.arcgis.com/7MUwsS9z05YumJRZ/arcgis/rest/services/SUD_Recovery_Treatment_Facilities/FeatureServer/0"
CDPH = "https://data.chhs.ca.gov/dataset/licensed-healthcare-facility-listing"

# ---------------- Substance use treatment (DHCS licensed/certified, not already listed) ----------------
L("Redwood Family Treatment Center residential and withdrawal management (Corson Ave)", "recovery", ["residential SUD treatment", "withdrawal management (detox)"],
  "416 Corson Ave, Modesto, CA 95350", "Modesto", "(209) 521-1805", NS, DHCS, zip_="95350",
  description="DHCS-licensed residential program with detox (48 beds, per the DHCS facility file). Call for intake and eligibility.", extra_categories=["health"])
L("Breakthroughs Outpatient Treatment", "recovery", ["outpatient SUD treatment"], "704 I St, Ste B, Modesto, CA 95354", "Modesto", "(209) 529-1855", NS, DHCS,
  zip_="95354", description="DHCS-certified outpatient program (co-ed).", extra_categories=["health"])
L("GPS Counseling Center", "recovery", ["outpatient SUD treatment"], "1101 Sylvan Ave, Ste C103, Modesto, CA 95350", "Modesto", "(209) 758-7477", NS, DHCS,
  zip_="95350", description="DHCS-certified outpatient program (co-ed).", extra_categories=["health"])
L("Clear Behavioral Health (Modesto outpatient)", "recovery", ["outpatient SUD treatment", "youth"], "1600 N Carpenter Rd, Ste E1-E2, Modesto, CA 95351", "Modesto", "(888) 295-9995", NS, DHCS,
  zip_="95351", description="DHCS-certified outpatient program serving adults and youth.", extra_categories=["health"])

# ---------------- Peer, drop-in and crisis ----------------
NOC = "https://mentalhealth.networkofcare.org/stanislaus/services/agency?pid=StanislausCountyBehavioralHealthandRecoveryServicesJosiesPlace_182_2_0"
L("Josie's Place (drop-in center for young adults 18-25)", "youth", ["peer drop-in", "mental health support"], "1208 9th St, Modesto, CA 95354", "Modesto", "(209) 558-4464",
  "Mon-Fri 8:00 AM-5:00 PM", NOC, zip_="95354", eligibility="Young adults 18-25 with a mental health diagnosis",
  description="BHRS-funded drop-in center (listing published in the county's Network of Care directory).", extra_categories=["health"])
L("Stanislaus Recovery Center Drop-in Center", "recovery", ["peer drop-in", "alumni support"], "1904 Richland Ave, Ceres, CA 95307", "Ceres", "(209) 525-7438", "Mon-Fri 8:00 AM-4:00 PM",
  "https://mentalhealth.networkofcare.org/stanislaus/services/agency?pid=stanislausrecoverycenterdropincenter_182_2_0", zip_="95307",
  description="A place for SRC clients and alumni to relax and share experiences; run by mentored volunteers.")
L("Doctors Behavioral Health Center (24-hour psychiatric assessment)", "crisis", ["inpatient psychiatric care", "24-hour crisis assessment"], "1501 Claus Rd, Modesto, CA 95355", "Modesto",
  "(209) 557-6300", "24/7", "https://www.cvdoctorshealthsystem.com/locations/detail/doctors-behavioral-health-center", zip_="95355",
  eligibility="Adults", description="67-bed adult inpatient psychiatric hospital with 24-hour crisis assessment; contracts with BHRS.", extra_categories=["health"])
L("California Peer-Run Warm Line", "crisis", ["warm line", "peer support"], "no fixed site", "Countywide", "(855) 600-9276",
  "Mon-Wed, Fri 7:00 AM-11:00 PM; Thu 8:00 AM-10:00 PM", "https://www.mentalhealthsf.org/warm-line", cost="free",
  description="Call or text 855-600-WARM for non-crisis emotional support from peers; chat on the website.", extra_categories=["health"])
L("SAMHSA National Helpline (treatment referral)", "recovery", ["treatment referral line"], "no fixed site", "Countywide", "(800) 662-4357", "24/7",
  "https://www.samhsa.gov/find-help/helplines/national-helpline", cost="free", spanish="yes",
  description="Free, confidential treatment referral and information for mental health and substance use, in English and Spanish.", extra_categories=["health"])
L("Veterans Crisis Line", "crisis", ["crisis line", "veterans"], "no fixed site", "Countywide", "988", "24/7", "https://www.veteranscrisisline.net/", cost="free",
  description="Dial 988 then press 1, or text 838255.", extra_categories=["veterans"])
L("Stanislaus County warming and cooling zones (OES)", "shelter", ["warming center", "cooling center"], "Libraries, community centers and other sites countywide", "Countywide", "(209) 552-3600", NS,
  "https://oes.stancounty.gov/home/showdocument?id=2", cost="free",
  description="The Office of Emergency Services publishes seasonal lists of warming and cooling zones (libraries, community centers). Modesto Gospel Mission is listed as an overnight warming location (9 PM-5 AM).")

# ---------------- LGBTQ+ ----------------
L("MoPride Center (LGBTQ+ community center)", "lgbtq", ["LGBTQ+ drop-in", "clothing closet", "name and gender marker help"], "508 13th St, Modesto, CA 95354", "Modesto", "(209) 567-2124",
  "Drop-in Wed-Fri 1:00 PM-6:00 PM", "https://centralvalleypridecenter.org/contact-us", zip_="95354", cost="free",
  description="Food and clothes Wed and Fri; Teen Tuesday 5-7 PM; Trans Support Circle Sat 1-3 PM. Community Health Advocacy: (209) 499-0328.", extra_categories=["youth"])
L("CalPride Stanislaus", "lgbtq", ["LGBTQ+ resource center", "HIV/STI testing", "peer support", "food pantry", "laundry"], "111 Modesto Ave, Modesto, CA 95354", "Modesto", "(209) 408-8848",
  NS, "https://calpride.org/stanislaus", zip_="95354", cost="free",
  description="Health navigation and testing, peer support groups, on-site food pantry and laundry, housing navigation.", extra_categories=["health", "food"])
L("CalPride Queer Point syringe services and harm reduction", "recovery", ["harm reduction", "naloxone", "fentanyl test strips"], "1202 H St, Ste C, Modesto, CA 95354", "Modesto", "(209) 408-8848",
  "Mon-Fri 9:00 AM-4:45 PM", "https://nasen.org/sep/queer-point-initiative", zip_="95354", cost="free",
  description="Safer-use supplies, safe disposal, overdose prevention education and free naloxone.", extra_categories=["lgbtq", "health"])
L("The Trevor Project (LGBTQ+ youth crisis line)", "lgbtq", ["crisis line", "LGBTQ+ youth"], "no fixed site", "Countywide", "(866) 488-7386", "24/7", "https://www.thetrevorproject.org/get-help/",
  cost="free", description="Call, or text START to 678678.", extra_categories=["crisis", "youth"])
L("Trans Lifeline", "lgbtq", ["peer support line", "transgender"], "no fixed site", "Countywide", "(877) 565-8860", NS, "https://translifeline.org/hotline/", cost="free",
  description="Peer support run by and for trans people.", extra_categories=["crisis"])

# ---------------- Medical clinics: Golden Valley Health Centers (Stanislaus sites) ----------------
GV = "https://www.gvhc.org/locations/"
GVKW = dict(cost="sliding fee scale; accepts Medi-Cal, Medicare and private insurance", description="Appointments: call or text (209) 722-GVHC (4842) or use MyChart.")
def gv(site, addr, city, zip_, hours, services, dental=False, primary="health", extra=None):
    ex = list(extra or []) + (["dental"] if dental and primary != "dental" else [])
    L(f"Golden Valley Health Centers - {site}", primary, services, addr, city, "(209) 722-4842", hours, GV, zip_=zip_, extra_categories=ex, **GVKW)
MF = "Mon-Fri 8:00 AM-5:00 PM"
MFL = "Mon-Fri 8:00 AM-5:00 PM (closed 12:00-1:00 PM)"
UC = "Urgent care Mon-Fri 8:00 AM-8:30 PM, Sat 8:00 AM-5:30 PM"
gv("Ceres East", "1920 Memorial Dr, Ceres, CA 95307", "Ceres", "95307", f"Medical {MF}; {UC}", ["family medicine", "pediatrics", "women's health", "urgent care", "dental"], dental=True)
gv("Ceres Whitmore", "3109 Whitmore Ave, Ceres, CA 95307", "Ceres", "95307", MFL, ["family medicine", "pediatrics", "women's health", "dental"], dental=True)
gv("Coolidge (women's health)", "208 W Coolidge Ave, Modesto, CA 95350", "Modesto", "95350", MFL, ["women's health", "obstetrics"])
gv("Empire", "198 N G St, Empire, CA 95319", "Empire", "95319", MFL, ["family medicine", "pediatrics", "dental"], dental=True)
gv("Modesto Florida Suites", "1510 Florida Ave, Modesto, CA 95350", "Modesto", "95350", f"Medical {MF}; {UC}", ["family medicine", "pediatrics", "behavioral health", "urgent care"])
gv("Modesto Hanshaw School", "1717 Las Vegas St, Modesto, CA 95358", "Modesto", "95358", MFL, ["family medicine", "pediatrics", "women's health", "behavioral health", "dental"], dental=True)
gv("Modesto McHenry (specialty, optometry, pediatrics)", "1524 McHenry Ave, Modesto, CA 95350", "Modesto", "95350", MFL, ["adult medicine", "optometry", "pediatrics", "podiatry", "physical therapy", "behavioral health"])
gv("Modesto Mission (MAT)", "209 Kerr Ave, Modesto, CA 95354", "Modesto", "95354", "Mon, Tue, Thu, Fri 8:00 AM-5:00 PM (closed 12:00-1:00 PM)", ["family medicine", "behavioral health", "medication-assisted treatment"], extra=["recovery"])
L("Golden Valley Health Centers - Central Valley PACE (Modesto)", "seniors_disability", ["PACE all-inclusive care for older adults"], "2401 E Orangeburg Ave, Ste 330, Modesto, CA 95355", "Modesto", "(209) 724-6000",
  NS, GV, zip_="95355", eligibility="Program of All-Inclusive Care for the Elderly: adults 55+ who qualify for nursing-home level of care", extra_categories=["health"])
gv("Modesto Paradise (MAT, HIV care, urgent care)", "401 Paradise Rd, Modesto, CA 95351", "Modesto", "95351", "Mon-Fri 8:00 AM-8:30 PM (closed 12:00-1:00 PM)", ["family medicine", "pediatrics", "women's health", "HIV care", "medication-assisted treatment", "urgent care"], extra=["recovery"])
gv("Modesto Robertson Road", "1121 Hammond St, Modesto, CA 95351", "Modesto", "95351", f"Medical {MF}; dental {MFL}", ["family medicine", "pediatrics", "women's health", "dental"], dental=True)
gv("Modesto Women's Health", "1500 Florida Ave, Modesto, CA 95350", "Modesto", "95350", MF, ["women's health", "obstetrics", "behavioral health"])
gv("Newman", "637 Merced St, Newman, CA 95360", "Newman", "95360", f"Medical {MF}; dental {MFL}", ["family medicine", "pediatrics", "behavioral health", "dental"], dental=True)
gv("Patterson", "200 C St, Patterson, CA 95363", "Patterson", "95363", f"Medical {MF}; {UC}; dental {MFL}", ["family medicine", "pediatrics", "women's health", "urgent care", "dental"], dental=True)
gv("Riverbank", "4150 Patterson Rd, Riverbank, CA 95367", "Riverbank", "95367", MFL, ["family medicine", "behavioral health"])
gv("Turlock Monte Vista", "2240 W Monte Vista Ave, Turlock, CA 95382", "Turlock", "95382", f"Medical {MF}; {UC}", ["family medicine", "pediatrics", "behavioral health", "urgent care"])
gv("Turlock Pediatrics", "1100 Delbon Ave, Turlock, CA 95382", "Turlock", "95382", MFL, ["pediatrics"], extra=["youth"])
gv("West Modesto", "1114 6th St, Modesto, CA 95354", "Modesto", "95354", f"Medical {MF}; {UC}", ["family medicine", "pediatrics", "behavioral health", "pharmacy", "urgent care"])
gv("West Modesto Dental", "1008 6th St, Modesto, CA 95354", "Modesto", "95354", MFL, ["dental"], primary="dental", extra=["health"])
gv("West Turlock", "1200 W Main St, Turlock, CA 95380", "Turlock", "95380", f"Medical {MF}; dental {MFL}", ["family medicine", "pediatrics", "women's health", "dental"], dental=True)
gv("Westley", "301 Howard Rd, Westley, CA 95387", "Westley", "95387", "Mon-Thu 8:30 AM-2:30 PM", ["primary care"])
S("Golden Valley Health Center, 1141 N Olive Ave, Turlock", "Open community clinic in the CDPH facility file but not on GVHC's own locations page (2026-12-15); not listed until GVHC confirms it", CDPH)

# ---------------- Other clinics and hospitals ----------------
L("Planned Parenthood Modesto Health Center", "health", ["birth control", "STI testing", "pregnancy testing", "abortion care"], "1431 McHenry Ave, Ste 100, Modesto, CA 95350", "Modesto", "(209) 579-2300",
  "Mon-Fri 8:30 AM-5:00 PM", "https://www.plannedparenthood.org/health-center/california/modesto/95350/modesto-health-center-2527-90130", zip_="95350", walk_in="walk-in or appointment",
  description="In-person and telehealth; book online or call. Walk in during open hours to make an appointment or check for same-day openings.")
L("Turlock Pregnancy Center", "health", ["pregnancy center"], "134 Regis St, Turlock, CA 95382", "Turlock", NS, NS, CDPH, zip_="95382",
  description="Licensed community clinic (CDPH facility file). Phone and hours not verified this session.")
L("First Choice Health Services (pregnancy center)", "health", ["pregnancy center"], "2801 Coffee Rd, Modesto, CA 95355", "Modesto", NS, NS, CDPH, zip_="95355",
  description="Licensed community clinic (CDPH facility file). Phone and hours not verified this session.")
L("Kaiser Permanente Modesto Medical Center (emergency)", "health", ["hospital", "emergency room"], "4601 Dale Rd, Modesto, CA 95356", "Modesto", NS, "Emergency 24/7", CDPH, zip_="95356",
  description="General acute care hospital (CDPH facility file). For emergencies call 911.")

# ---------------- Libraries (Stanislaus County Library, all branches) ----------------
LIB = "https://www.stanislauslibrary.org/about_hours.shtm"
LIBKW = dict(cost="free", description="Free public computers (13+), Wi-Fi, printing and scanning/faxing at the Library Document Station. Library cards are free. Also listed by OES as a seasonal warming/cooling zone where noted on the county list.")
def lib_(branch, addr, city, zip_, phone, hours, note=None):
    kw = dict(LIBKW)
    if note: kw["description"] = note + " " + kw["description"]
    L(f"Stanislaus County Library - {branch}", "library", ["public library", "public computers", "Wi-Fi"], addr, city, phone, hours, LIB, zip_=zip_, extra_categories=["phones_internet"], **kw)
lib_("Ceres", "2250 Magnolia St, Ceres, CA 95307", "Ceres", "95307", "(209) 537-8938", "Mon 12:00 PM-8:00 PM; Tue-Thu 10:00 AM-6:00 PM; Sat 10:00 AM-5:00 PM")
lib_("Denair", "4801 Kersey Rd, Denair, CA 95316", "Denair", "95316", "(209) 634-1283", "Mon-Thu 10:00 AM-6:00 PM")
lib_("Empire", "98 I St, Empire, CA 95319", "Empire", "95319", "(209) 524-5505", "Tue-Thu 10:00 AM-6:00 PM; Fri-Sat 10:00 AM-5:00 PM")
lib_("Grayson", "8900 Laird St, Grayson, CA 95363", "Grayson", "95363", "(209) 558-7808", "Thu 2:00 PM-6:00 PM", note="Small branch with Chromebooks; no full computer lab.")
lib_("Hughson", "2412 A Third St, Hughson, CA 95326", "Hughson", "95326", "(209) 883-2293", "Tue-Thu 10:00 AM-6:00 PM; Fri-Sat 10:00 AM-5:00 PM")
lib_("Keyes", "5506 Jennie Ave, Keyes, CA 95328", "Keyes", "95328", "(209) 664-8006", NS, note="Closed for renovation; the library expected it to reopen in December 2026. Nearby: Ceres, Denair, Hughson and Turlock branches.")
lib_("Modesto Express Library", "1002 10th St, Modesto, CA 95354", "Modesto", "95354", "(209) 558-7808", "Mon-Wed 10:00 AM-6:00 PM; Thu 10:00 AM-7:00 PM; Fri-Sat 10:00 AM-5:00 PM",
     note="Temporary downtown location: library cards, holds, returns, printing and scanning.")
lib_("Modesto Main Library", "1500 I St, Modesto, CA 95354", "Modesto", "95354", "(209) 558-7800", NS, note="Closed for renovation; grand reopening announced for Saturday, Jan 9, 2027. Use the Modesto Express Library until then.")
lib_("Newman", "1305 Kern St, Newman, CA 95360", "Newman", "95360", "(209) 862-2010", "Mon 10:00 AM-6:00 PM; Tue 12:00 PM-8:00 PM; Wed-Thu 10:00 AM-6:00 PM; Sat 10:00 AM-5:00 PM")
lib_("Oakdale", "151 S First Ave, Oakdale, CA 95361", "Oakdale", "95361", "(209) 847-4204", "Mon 10:00 AM-6:00 PM; Tue 12:00 PM-8:00 PM; Wed-Thu 10:00 AM-6:00 PM; Sat 10:00 AM-5:00 PM")
lib_("Patterson", "46 N Salado Ave, Patterson, CA 95363", "Patterson", "95363", "(209) 892-6473", "Mon-Tue 10:00 AM-6:00 PM; Wed 12:00 PM-8:00 PM; Thu 10:00 AM-6:00 PM; Sat 10:00 AM-5:00 PM")
lib_("Riverbank", "3442 Santa Fe St, Riverbank, CA 95367", "Riverbank", "95367", "(209) 869-7008", "Mon-Tue 10:00 AM-6:00 PM; Wed 12:00 PM-8:00 PM; Thu 10:00 AM-6:00 PM; Sat 10:00 AM-5:00 PM")
lib_("Salida", "4835 Sisk Rd, Salida, CA 95368", "Salida", "95368", "(209) 543-7353", "Mon 10:00 AM-6:00 PM; Tue 12:00 PM-8:00 PM; Wed-Thu 10:00 AM-6:00 PM; Fri-Sat 10:00 AM-5:00 PM", note="Also processes passport applications.")
lib_("Turlock", "550 Minaret Ave, Turlock, CA 95380", "Turlock", "95380", "(209) 664-8100", "Mon-Tue 10:00 AM-6:00 PM; Wed 12:00 PM-8:00 PM; Thu 10:00 AM-6:00 PM; Fri-Sat 10:00 AM-5:00 PM")
lib_("Waterford", "324 E St, Waterford, CA 95386", "Waterford", "95386", "(209) 874-2191", "Mon-Tue 10:00 AM-6:00 PM; Wed 12:00 PM-8:00 PM; Thu 10:00 AM-6:00 PM; Sat 10:00 AM-5:00 PM")
L("LearningQuest literacy tutoring (Stanislaus County Library)", "library", ["adult literacy", "English tutoring"], "no fixed site", "Countywide", "(209) 558-4505", NS, LIB, cost="free",
  description="Free one-on-one literacy tutoring for adults, shared with the county library.", extra_categories=["employment"])
L("Stanislaus County Law Library", "legal", ["legal research", "self-help law books", "court forms"], "1101 13th St, Modesto, CA 95354", "Modesto", "(209) 558-7759", "Mon-Fri 8:00 AM-5:00 PM",
  "https://www.stanislaus.courts.ca.gov/general-information/resources-and-related-links", zip_="95354", cost="free",
  description="Public law library; staff help find materials but cannot give legal advice.", extra_categories=["library"])

# ---------------- Senior centers and senior lunch sites (Area Agency on Aging) ----------------
AAA = "https://www.stancounty.com/bos/agenda/2026/20260421/B02.pdf"
FLY = "https://www.stancounty.com/aging/pdf/Senior-Meals-Flyer-English.pdf"
SEN = dict(cost="Senior lunch: $4 suggested donation for 60+ (no one turned away); guests under 60 pay $7",
           eligibility="Adults 60+ and spouses for the senior lunch; reserve 1-2 days ahead before noon",
           description="Area Agency on Aging senior center / focal point. Sites usually open 10:00 AM-1:00 PM for coffee and lunch (served about 11:30-12:00). Phone is the lunch-reservation line from the county flyer.")
def sen(name, addr, city, zip_, phone, days, src=FLY):
    L(name, "seniors_disability", ["senior center", "senior lunch"], addr, city, phone, days, src, zip_=zip_, extra_categories=["food"], **SEN)
sen("Modesto Senior Center", "211 Bodem St, Modesto, CA 95350", "Modesto", "95350", "(209) 341-2974", "Lunch Mon-Thu")
sen("Mancini Hall senior lunch", "718 Tuolumne Blvd, Modesto, CA 95351", "Modesto", "95351", "(209) 480-4389", "Lunch Mon-Fri")
sen("Stanislaus Veterans Center - Coffee Road Cafe (senior lunch)", "3500 Coffee Rd, Ste 15, Modesto, CA 95355", "Modesto", "95355", "(209) 480-7363", "Lunch Mon-Wed")
sen("Ceres Community Center senior lunch", "2701 4th St, Ste C, Ceres, CA 95307", "Ceres", "95307", "(209) 480-4508", "Lunch Mon-Thu")
sen("Hughson Community Center (senior center)", "2307 4th St, Hughson, CA 95326", "Hughson", "95326", "(209) 480-7549", "Lunch Mon, Wed, Fri")
sen("Riverbank Community Center senior lunch", "3600 Santa Fe St, Riverbank, CA 95367", "Riverbank", "95367", "(209) 480-6690", "Lunch Mon, Tue, Thu")
sen("United Community Center senior lunch (Grayson)", "8900 Laird St, Grayson, CA 95363", "Grayson", "95363", "(209) 480-5709", "Lunch Mon, Wed, Fri")
sen("McConnell Center senior lunch (Newman)", "1388 Patchett Dr, Newman, CA 95360", "Newman", "95360", "(209) 894-5193", "Lunch Mon-Fri")
sen("Gladys L. Lemmons Senior Community Center (Oakdale)", "450 E A St, Oakdale, CA 95361", "Oakdale", "95361", "(209) 480-3759", "Center Mon-Fri 8:00 AM-4:00 PM; lunch Mon-Fri", src="https://www.oakdalegov.com/senior-services")
sen("Hammon Senior Center (Patterson)", "1033 W Las Palmas Ave, Patterson, CA 95363", "Patterson", "95363", "(209) 480-6371", "Lunch Mon-Fri")
sen("Turlock Senior Center", "1191 Cahill St, Turlock, CA 95380", "Turlock", "95380", "(209) 480-7381", "Lunch Mon-Wed, Fri")
sen("Turlock Salvation Army senior lunch", "893 Lander Ave, Turlock, CA 95382", "Turlock", "95382", "(209) 480-5170", "Lunch Mon-Thu")
L("King Kennedy Memorial Center", "seniors_disability", ["community center", "senior focal point"], "601 N Martin Luther King Dr, Modesto, CA 95351", "Modesto", NS, NS, AAA, zip_="95351",
  description="Designated community focal point in the county Area Plan (Apr 2026). Phone and hours not verified this session.")
L("Healthy Aging Association (Young at Heart fitness, fall prevention)", "seniors_disability", ["senior fitness", "fall prevention", "Green Bag food program"], "3224 McHenry Ave, Ste F, Modesto, CA 95350", "Modesto",
  "(209) 618-4720", NS, "https://www.healthyagingassociation.org/contact.html", zip_="95350", cost="free",
  description="Free Young at Heart strength classes at 20+ neighborhood sites; call for the nearest class.")
L("Senior Community Service Employment Program (SER Jobs for Progress)", "employment", ["paid job training for 55+"], "no fixed site", "Countywide", "(559) 452-0881", NS,
  "https://www.aging.ca.gov/Find_Services_in_My_County/My_County?cc=sta", eligibility="55 and older, unemployed, income within 125% of poverty", extra_categories=["seniors_disability"])

# ---------------- Veterans and disability ----------------
L("Modesto VA Clinic", "veterans", ["VA primary care", "mental health", "substance use care", "homeless veteran care"], "1225 Oakdale Rd, Modesto, CA 95355", "Modesto", "(800) 382-8387",
  "Mon-Fri 8:00 AM-4:30 PM", "https://www.va.gov/northern-california-health-care/locations/modesto-va-clinic/", zip_="95355",
  description="Appointments 1-800-382-8387; 24/7 nurse line 833-983-0487 option 3. Homeless veterans: 1-877-424-3838 (24/7). County guides list the clinic line as (209) 557-6200.", extra_categories=["health"])
L("Modesto Vet Center (readjustment counseling)", "veterans", ["counseling", "PTSD", "military sexual trauma"], "1219 N Carpenter Rd, Ste 11-12, Modesto, CA 95351", "Modesto", "(209) 569-0713",
  "Mon-Thu 8:00 AM-7:00 PM; Fri 8:00 AM-4:30 PM", "https://www.countyofmerced.com/2240/Modesto-Vet-Center", zip_="95351", cost="free",
  description="Free confidential counseling for eligible veterans, service members and families; 24/7 line 1-877-927-8387. One map listing marks this site closed: call before going.", extra_categories=["health"])
L("California Department of Rehabilitation - Modesto office", "seniors_disability", ["vocational rehabilitation", "employment for people with disabilities"], "1209 Woodrow Ave, Ste B-1, Modesto, CA 95350", "Modesto",
  "(209) 576-6220", "Mon-Fri 8:00 AM-5:00 PM", "https://www.dor.ca.gov/Home/Modesto", zip_="95350", cost="free", extra_categories=["employment"])

# ---------------- Transportation ----------------
L("Turlock Transit (Roger K. Fall Transit Center, paratransit and on-demand)", "transportation", ["bus", "paratransit", "on-demand rides"], "1418 N Golden State Blvd, Turlock, CA 95380", "Turlock",
  "(209) 668-5600", "Mon-Fri 6:00 AM-9:00 PM; Sat 9:00 AM-7:00 PM", "https://www.turlocktransit.com/paratransit.html", zip_="95380",
  description="Fixed routes, ADA paratransit (book by 5 PM the day before) and same-day On-Demand rides in Turlock and Denair via the Turlock Transit app or phone. Passes sold at the transit center.")
L("StanRTA (The S) ADA Paratransit and Dial-A-Ride", "transportation", ["ADA paratransit", "Dial-A-Ride"], "no fixed site", "Countywide", "(209) 527-4900", NS, "https://www.stanrta.org/479/ADA-Paratransit",
  description="Door-to-door shared rides within 3/4 mile of The S fixed routes, 365 days a year. Dial-A-Ride serves seniors 65+ and people with disabilities, plus general-public Dial-A-Ride in Oakdale, Patterson and Riverbank. ADA eligibility appointments: Stanislaus Eligibility Center (209) 672-1143.",
  extra_categories=["seniors_disability"])

# ---------------- Housing ----------------
L("Habitat for Humanity Merced/Stanislaus Counties", "housing", ["homeownership", "home repair", "aging in place", "HUD-certified housing counseling"], "2260 Tenaya Dr, Modesto, CA 95354", "Modesto",
  "(209) 575-4585", "Mon-Fri 8:00 AM-5:00 PM", "https://www.habitat.org/ca/modesto/stanislaus-county-hfh", zip_="95354",
  description="HUD-certified counselors by phone at ext. 100 (reception@hfhmsc.org). ReStore at 2206 Tenaya Dr. Christian housing ministry open to all faiths.", extra_categories=["faith_based"])
L("Stanislaus County Affordable Housing Corporation (STANCO)", "housing", ["affordable housing"], "909 15th St, Ste 6, Modesto, CA 95354", "Modesto", "(209) 574-1155", "Mon-Fri 9:00 AM-5:00 PM",
  "https://www.stancoahc.com/", zip_="95354")
L("Project Sentinel (fair housing and tenant-landlord help)", "housing", ["fair housing", "tenant-landlord mediation", "housing counseling"], "1231 8th St, Ste 425, Modesto, CA 95354", "Modesto",
  "(209) 236-1577", "Mon-Fri 9:00 AM-12:00 PM, 1:00 PM-4:00 PM", "https://ci.turlock.ca.us/housingprograms/fairhousing/", zip_="95354", cost="free",
  description="Investigates housing discrimination and mediates tenant-landlord disputes. Fair housing line (888) 324-7468; general (800) 339-6043.", extra_categories=["legal"])
L("Stanislaus County Environmental Resources (housing quality complaints)", "housing", ["substandard housing complaints"], "3800 Cornucopia Way, Ste C, Modesto, CA 95358", "Modesto", "(209) 525-6700", NS,
  "http://www.stancounty.com/living-visiting/housing-assistance.shtm", zip_="95358")

# ---------------- Food, benefits, family ----------------
L("Second Harvest of the Greater Valley (regional food bank)", "food", ["food bank", "pantry referrals", "Mobile Fresh"], "no fixed site", "Countywide", "(209) 239-2091", "Mon-Fri 7:00 AM-3:30 PM (office)",
  "https://localfoodbank.org/contact-us/", cost="free",
  description="Regional food bank for Stanislaus County (warehouse in Manteca, not a pickup site). Call or use the online pantry map and Mobile Fresh calendar to find food near you.")
L("Catholic Charities Diocese of Stockton - Modesto office", "benefits", ["Medi-Cal enrollment help", "immigration legal services", "senior services", "family wellness"], "1506 H St, Modesto, CA 95354", "Modesto",
  "(209) 529-3784", "Mon-Fri 8:00 AM-12:00 PM, 12:30 PM-4:30 PM", "https://catholiccharitiesca.org/location/modesto-office", zip_="95354",
  extra_categories=["legal", "seniors_disability", "faith_based"])
L("Stanislaus County Department of Child Support Services", "benefits", ["child support", "paternity"], "251 E Hackett Rd, Modesto, CA 95358", "Modesto", "(866) 901-3212",
  "Lobby Mon-Thu 7:00 AM-6:00 PM; phones Mon-Fri 8:00 AM-4:45 PM", "https://www.stancodcss.org/contact", zip_="95358", spanish="yes", walk_in="yes")
L("Stanislaus County Office of Education Head Start and child care referrals", "youth", ["Head Start", "Early Head Start", "child care assistance"], "1325 H St, Modesto, CA 95354", "Modesto", "(209) 238-6400",
  "Mon-Fri 8:00 AM-5:00 PM", "https://www.findchildcarestanislaus.org/apply/apply-for-head-start", zip_="95354", cost="free for eligible families",
  description="Apply by phone, online or at any site; Child & Family Services main line (209) 238-6300.")
L("CASA of Stanislaus County", "youth", ["court-appointed advocates for foster youth"], "915 17th St, Modesto, CA 95354", "Modesto", "(209) 548-6320", "Mon-Thu 8:00 AM-4:30 PM; Fri 8:00 AM-12:00 PM",
  "https://www.casaofstanco.org/contact.html", zip_="95354", description="Call ahead before stopping by.")
L("Boys & Girls Clubs of Stanislaus County", "youth", ["after-school programs"], "819 17th St, Ste 300, Modesto, CA 95354", "Modesto", "(209) 222-5826", NS, "https://www.bgcstan.org/",
  zip_="95354", eligibility="Ages 6-18", description="Administration office; after-school clubs at about 10 school sites across the county.")
L("Boys & Girls Clubs - West Modesto Club", "youth", ["after-school programs"], "924 Sunset Ave, Modesto, CA 95351", "Modesto", "(209) 222-5826", "Mon-Fri 2:30 PM-7:00 PM",
  "https://www.bgcstan.org/west-modesto-boys-and-girls-clubs", zip_="95351", eligibility="Ages 6-18 (grades K-12)")

# ---------------- Legal ----------------
L("Stanislaus County Bar Association Lawyer Referral Service", "legal", ["lawyer referral"], NS, "Modesto", "(209) 571-5727", NS, "https://www.stancounty.com/counsel/faq.shtm",
  cost="Referral consultation fee (the court lists $60 for 30 minutes)", description="Refers callers to a lawyer in the right practice area. Low-income callers: CRLA (209) 577-3811.")
L("Family Law Facilitator (Superior Court)", "legal", ["family law help", "child support forms"], "800 11th St, Room 220, Modesto, CA 95354", "Modesto", "(209) 558-6000", NS,
  "https://www.stanislaus-da.org/victim-services/legal-services.shtm", zip_="95354", cost="free")
