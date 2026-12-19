"""Batch 09 (2026-12-18): additions from the 211 Stanislaus Resource Directory (Food and Housing sections)
and the county First Time Home Buyer contacts, supplied by the project owner.

Additive only: every listing here is a program not already in the directory. Programs that were already
listed are not duplicated; b98_211_fill.py only fills blank fields on them (never overwrites, never removes).
Source values are copied as the 211 page states them; nothing is staff-verified.
"""
import lib
from lib import L, NS

lib.ACCESS = "2026-12-18"
D211 = "https://www.211stanislaus.org/directory"
FTHB = "https://www.stancounty.com/planning/cdbg/first-time-home-buyer-contents.shtm"

# ---------- Food ----------
L("CSA Housing & Homeless Access Center CalFresh (homeless customers only)", "benefits", ["CalFresh", "SNAP"], "912 D St, Modesto, CA 95354", "Modesto",
  "1-877-652-0734", NS, D211, zip_="95354", extra_categories=["food", "shelter"], web="https://benefitscal.com/",
  eligibility="Homeless customers only",
  description="Community Services Agency site for CalFresh (monthly food benefits) for people experiencing homelessness. Online applications at BenefitsCal.com or GetCalFresh.org.")
L("WIC (Women, Infants, and Children) - Health Services Agency, Oakdale Rd", "food", ["WIC", "nutrition education", "breastfeeding support"], "917 Oakdale Rd, Modesto, CA 95353", "Modesto",
  "(209) 558-7377", NS, D211, zip_="95353", extra_categories=["youth", "health"], web="https://www.schsa.org/publichealth/programs/wic/",
  eligibility="Eligible pregnant and postpartum women, infants and children",
  description="Nutrition education, breastfeeding support and food benefits.")
L("Meals on Wheels (homebound seniors)", "seniors_disability", ["home-delivered meals"], "121 Downey Ave, Ste 102, Modesto, CA 95354", "Modesto",
  "(209) 558-8698", NS, D211, zip_="95354", extra_categories=["food"], eligibility="Homebound seniors",
  description="Delivers a box of 5 frozen entrees, milk or juice, fruit and bread. Call the Senior Information Line.")
L("Salvation Army Modesto Corps emergency food and meals", "food", ["emergency food", "meals"], "630 Janopaul Ln, Modesto, CA 95351", "Modesto",
  "(209) 522-3209", "Mon-Thu 8:30 AM-11:30 AM", D211, zip_="95351", extra_categories=["faith_based"],
  web="https://westernusa.salvationarmy.org/modesto_corps/cure-hunger/",
  description="Emergency food support, meals and other assistance programs.")
L("Salvation Army Turlock Corps (emergency food, meals, assistance)", "food", ["emergency food", "meals"], "893 Lander Ave, Turlock, CA 95380", "Turlock",
  "(209) 667-6091", NS, D211, zip_="95380", extra_categories=["faith_based"], web="https://turlock.salvationarmy.org/",
  description="Emergency food support, meals and other assistance programs.")
L("Modesto City Schools Summer Food Program", "food", ["free summer meals"], "426 Locust St, Modesto, CA 95351", "Modesto",
  "(209) 574-1600", NS, D211, zip_="95351", extra_categories=["youth"], web="https://www.mcs4kids.com/", cost="free",
  eligibility="Students", description="Free summer meals for students.")
L("The Food Initiative (FIGS) mobile pantry, homebound delivery and clothes closet", "food", ["mobile food pantry", "homebound delivery", "clothing"], "601 S Martin Luther King Dr, Modesto, CA 95351", "Modesto",
  "(209) 572-3117", "Sites, days and times vary; see the mobile pantry schedule", D211, zip_="95351", web="https://foodinitiative.org/schedule/",
  description="Mobile food pantry, homebound delivery and a mobile clothes closet. Some sites offer the Interfaith Clothes Closet.")

# ---------- Housing ----------
L("Camp2Home (with the Community Health and Assistance Team, CHAT)", "housing", ["street outreach", "shelter referral", "housing navigation"], "no fixed site", "Modesto",
  "(209) 750-1844", NS, D211, extra_categories=["shelter"], web="https://www.modestogov.com/2785/Outreach-Dashboard",
  eligibility="Unsheltered individuals",
  description="Helps unsheltered individuals with social services, shelters and housing programs. Dispatch (209) 552-2470.")
L("Community Impact Central Valley (CICV) housing resources", "housing", ["housing navigation", "HIV/AIDS housing"], "817 10th St, Modesto, CA 95354", "Modesto",
  "(209) 572-2437", "By appointment", D211, zip_="95354", extra_categories=["health"], walk_in="appointment", web="https://www.cicvca.org/about-cicv",
  description="Assists eligible clients with housing solutions, including housing resources for people living with HIV and AIDS. Call for an appointment.")
L("Senior Advocacy Network HomeShare Program", "housing", ["room rental matching", "home sharing"], "1020 15th St, Ste 20, Modesto, CA 95354", "Modesto",
  "(209) 497-6226", NS, D211, zip_="95354", extra_categories=["seniors_disability"], web="https://senioradvocacynetwork.org/",
  description="Matches Home Providers (people with a room to rent) with Home Seekers (people looking for a room).")
L("Faith Home Adult & Teen Challenge residential program (12-16 months)", "recovery", ["residential recovery", "Bible-based program"], "6643 Faith Home Rd, Ceres, CA 95307", "Ceres",
  "(209) 537-0606", NS, D211, zip_="95307", extra_categories=["housing", "faith_based"], web="https://www.fhtc.life/", eligibility="Men and women 18+",
  description="Intensive 12-16 month residential program with Bible-based instruction. Application, costs and policies are in the online Introductory Information Packet.")
L("Redwood Family Center faith-based sober living (women and mothers with children)", "recovery", ["sober living", "recovery residence"], "1030 California Ave, Modesto, CA 95351", "Modesto",
  "(209) 550-7352", NS, D211, zip_="95351", extra_categories=["housing", "faith_based"], web="https://redwoodfamilycenter.org/",
  eligibility="Women and mothers with children",
  description="Faith-based sober living community. Redwood also offers detox and substance use disorder treatment (Treatment Center (209) 521-1805).")
L("Stanislaus Equity Partners (STEP)", "housing", ["supportive housing", "affordable mortgages"], "1935 G St, Ste B, Modesto, CA 95354", "Modesto",
  "(209) 718-5032", NS, D211, zip_="95354", web="https://www.stanep.org/housing",
  description="Connects clients to supportive housing and fair and affordable mortgage options.")
L("Salvation Army Modesto Corps Day Center (meals, showers, clothing)", "shelter", ["day center", "meals", "showers", "clothing"], "320 9th St, Modesto, CA 95354", "Modesto",
  "(209) 525-8954", NS, D211, zip_="95354", extra_categories=["food", "hygiene", "faith_based"], web="https://westernusa.salvationarmy.org/modesto_corps/provide-shelter/",
  eligibility="People experiencing homelessness",
  description="Housing and shelter services for people experiencing homelessness. Day Center offers three meals daily, showers, clothing and resources.")
L("Bethany in Modesto (foster care, adoption, refugee services)", "youth", ["foster care", "adoption", "refugee services"], "3048 Hahn Dr, Modesto, CA 95350", "Modesto",
  "(209) 522-5121", NS, D211, zip_="95350", web="https://bethany.org/locations/us/california/modesto",
  description="Previously Bethany's House.")
L("American Red Cross - Heart of the Valley Chapter (24/7 disaster help)", "housing", ["disaster relief", "emergency preparedness"], "2301 Woodland Ave, Ste 7-8, Modesto, CA", "Modesto",
  "(800) 733-2767", "24/7 phone line", D211, extra_categories=["crisis"],
  web="https://www.redcross.org/local/california/northern-california-coastal/about-us/locations/heart-of-the-valley.html",
  description="Relief for people affected by disasters, and help preparing for, responding to and recovering from emergencies.")

# ---------- First time home buyer assistance (county homebuyer contacts) ----------
for city, contact, phone, email in [
    ("Turlock", "Maria Ramos, Housing Finance Specialist", "(209) 668-5542", "mramos@turlock.ca.us"),
    ("Modesto", None, "(209) 577-5211", "housing@modestogov.com"),
    ("Oakdale", "Colleen Andersen, Management Analyst", "(209) 845-3609", "candersen@ci.oakdale.ca.us"),
    ("Patterson", "Teresa Rodriguez, Associate Planner/Housing Program Coordinator", "(209) 895-8026", "trodriguez@ci.patterson.ca.us"),
    ("Riverbank", "Rosa Casas, Housing Programs", "(209) 863-7126", "rcasas@riverbank.org"),
]:
    who = f"Contact {contact}. " if contact else ""
    ext = " ext. 2236" if city == "Turlock" else ""
    ceres = " Also serves the City of Ceres (Ceres refers homebuyers to Turlock)." if city == "Turlock" else ""
    L(f"City of {city} First Time Home Buyer Assistance", "housing", ["first-time homebuyer", "down payment assistance"], "no fixed site", city,
      phone, NS, FTHB, description=f"{who}Phone {phone}{ext}, email {email}.{ceres}")
