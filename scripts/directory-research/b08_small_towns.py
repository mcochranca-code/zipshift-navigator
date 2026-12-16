"""Batch 08 (2026-12-15): east-county and small-community gaps (Oakdale, Riverbank, Waterford, Keyes, south Modesto)."""
import lib
from lib import L, S, NS

lib.ACCESS = "2026-12-15"

OV = dict(cost="accepts Medicare, Medi-Cal, Health Plan of San Joaquin, Health Net and most commercial insurance", walk_in="walk-in or appointment")
L("Oak Valley Community Health Center - Oakdale (primary care, women's health)", "health", ["primary care", "women's health", "prenatal care"], "1420 W H St, Oakdale, CA 95361", "Oakdale", "(209) 848-4180",
  "Mon-Sun 8:00 AM-6:00 PM", "https://oakvalleyhospital.com/oakdale-clinic", zip_="95361", **OV)
L("Oak Valley Community Health Center - Riverbank", "health", ["primary care"], "2603 Patterson Rd, Ste 3, Riverbank, CA 95367", "Riverbank", "(209) 869-8102",
  "Mon-Sun 8:00 AM-6:00 PM", "https://oakvalleyhospital.com/riverbank-community-health-center", zip_="95367", **OV)
L("Oak Valley Community Health Center - Waterford", "health", ["primary care"], "12146 Yosemite Blvd, Waterford, CA 95386", "Waterford", "(209) 874-9254",
  "Mon-Sun 8:00 AM-6:00 PM", "https://oakvalleyhospital.com/waterford-community-health-center", zip_="95386", **OV)

LW = "https://lovewaterford.org/About-Us/Waterford-Community-Resources-Information/Community-Resources"
L("Sierra Vista Waterford Family Resource Center", "youth", ["family resource center", "parenting classes", "CalFresh help", "referrals"], "12617 Bentley St, Waterford, CA 95386", "Waterford", "(209) 874-8450",
  NS, LW, zip_="95386", cost="free", description="Parent and youth support groups, pregnancy and infant classes, CalFresh application help, referrals for legal help, transportation, child care and housing.",
  extra_categories=["benefits"])
L("First Southern Baptist Church Waterford free food pick-up", "food", ["food pantry"], "116 E St, Waterford, CA 95386", "Waterford", "(209) 874-1812", "Wed 9:30 AM", LW, zip_="95386",
  docs=[], docs_disclosed="yes", cost="free", description="No paperwork required. Call to confirm the current time and location.")
L("Sierra Vista South Modesto Wellness Center", "youth", ["family resource center", "wellness"], "906 Imperial Ave, Modesto, CA 95358", "Modesto", "(209) 252-3700", NS,
  "https://svcfs.org/familyresourcecenters/", zip_="95358", cost="free")
L("Keyes Haven of Hope food pantry", "food", ["food pantry"], "5450 7th St, Keyes, CA 95328", "Keyes", "(209) 669-9065", NS,
  "https://www.csustan.edu/basic-needs/stanislaus-county-food-resources", zip_="95328", description="Call for days and requirements.")
L("HSA Sexual and Reproductive Health Clinic", "health", ["sexual health", "STI testing", "family planning"], NS, "Modesto", "(209) 558-7777", NS, "https://www.schsa.org/contact/",
  description="County Health Services Agency clinic line; call for location and appointment.")
S("Lighthouse Ministries (Waterford) food; Community Bible Church (Waterford) AA and Celebrate Recovery", "Only a phone number is published on the Waterford community page; no address or schedule", LW)
S("Oak Valley Community Health Center - Escalon", "Outside Stanislaus County (San Joaquin County)", "https://oakvalleyhospital.com/")
S("Turning Point Empowerment Center (peer drop-in)", "Only third-party directory listings found this session; Turning Point's own program page does not list it", "https://www.tpcp.org/all-programs/")
