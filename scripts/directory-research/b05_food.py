import lib
from lib import L, S, D, NS
lib.ACCESS = "2026-12-12"
# Stanislaus County Health Services Agency, Community Food Resource Guide 2025 (revised 12/11/2025).
# Same document is mirrored by FIGS (foodinitiative.org); the county HSA copy is the source of record.
FG = "https://www.schsa.org/PublicHealth/pdf/Food-Resource-Guide-December-2025-English.pdf"
ALT = "County guide: ID or proof of residency may be required at some programs; call ahead to confirm eligibility and requirements."
FV = "Offers fruits and vegetables at least half the time (county guide)."

# (name, address, city, zip, phone, hours, extra-description, baseline)
pantries = [
    # Ceres
    ("American Legion Hall food pantry (Salvation Army)", "2609 Lawrence St, Ceres, CA 95307", "Ceres", "95307", "(209) 577-3600", "3rd Mon of the month 9:00 AM-10:30 AM", FV, "L56"),
    ("Echoes of Praise food pantry", "2928 4th St, Ceres, CA 95307", "Ceres", "95307", "(408) 829-9143", "2nd and 3rd Sat of the month 10:00 AM-12:00 PM", "Second phone (209) 227-3809.", None),
    ("Faith Home Teen Challenge food pantry", "6643 Faith Home Rd, Ceres, CA 95307", "Ceres", "95307", "(209) 537-0606", "1st and 3rd Mon of the month 9:00 AM-10:30 AM", "", None),
    ("Hope Tree Church food pantry", "2745 2nd St, Ceres, CA 95307", "Ceres", "95307", "(209) 531-2614", "1st and 3rd Tue of the month 10:00 AM-11:30 AM", "", None),
    ("St. Jude / St. Vincent de Paul food pantry", "3824 Mitchell Rd, Ceres, CA 95307", "Ceres", "95307", "(209) 537-0516", "Wed 2:30 PM-4:30 PM", "", None),
    # Denair, Empire
    ("Gateway Community Church food pantry", "3440 Lester Rd, Denair, CA 95316", "Denair", "95316", "(209) 652-6632", "Wed 5:15 PM-6:15 PM", "", None),
    ("Connecting Point Church of the Nazarene food pantry", "3200 E Monte Vista Ave, Denair, CA 95316", "Denair", "95316", "(209) 668-4080", "Mon-Thu 10:00 AM-2:00 PM", "", "L58"),
    ("Church of the Brethren food pantry", "5101 Yosemite Blvd, Empire, CA 95319", "Empire", "95319", "(209) 522-4302", "1st Wed of the month 8:00 AM-10:00 AM", FV, None),
    # Grayson, Hickman, Keyes
    ("United Community Center food pantry", "8900 Laird St, Grayson, CA 95363", "Grayson", "95363", "(209) 894-7079", "1st and 3rd Fri of the month 10:00 AM-12:00 PM", "", None),
    ("Hickman Community Church food pantry", "854 I St, Hickman, CA 95323", "Hickman", "95323", "(209) 874-1180", "1st and 3rd Sun of the month 10:30 AM-11:15 AM", FV, None),
    ("Keyes Fire Department food pantry (Salvation Army)", "5627 7th St, Keyes, CA 95328", "Keyes", "95328", "(209) 577-3600", "2nd Wed of the month 9:00 AM-10:00 AM", FV, None),
    # Modesto
    ("Modesto Central SDA Church food pantry", "710 16th St, Modesto, CA", "Modesto", None, "(209) 521-6460", "Tue 10:00 AM-11:30 AM", "The county guide prints ZIP 95454 for this address, which is not a Modesto ZIP; left blank.", None),
    ("St. Joseph's Food Pantry and Help Line", "1813 Oakdale Rd, Modesto, CA 95355", "Modesto", "95355", "(209) 551-4973", "Tue, Thu 9:00 AM-11:00 AM", "", "L60"),
    ("MoPride People's Pantry", "508 13th St, Modesto, CA 95354", "Modesto", "95354", "(209) 567-2124", "Wed, Fri 1:00 PM-6:00 PM", "", None),
    ("Salvation Army Red Shield Center food pantry", "1649 Las Vegas St, Modesto, CA 95358", "Modesto", "95358", "(209) 538-7111", "2nd Mon of the month 8:30 AM-12:00 PM", FV, None),
    ("The Well Community Fellowship GAP Food Ministry (TEFAP commodities)", "2500 Claus Rd, Modesto, CA 95355", "Modesto", "95355", "(209) 424-8474", "3rd Sun of the month 8:30 AM-9:30 AM", "", None),
    ("Modesto Christian Reformed Church food pantry", "2620 College Ave, Modesto, CA 95350", "Modesto", "95350", "(209) 523-1906", "2nd Tue of the month 9:00 AM-10:30 AM", "", None),
    ("Geneva Presbyterian Church food pantry", "1229 E Fairmont Ave, Modesto, CA 95350", "Modesto", "95350", "(209) 534-6841", "1st Mon of the month 8:30 AM-10:30 AM (2nd Mon when the 1st is a holiday)", FV, None),
    ("Modesto Love Center food pantry", "617 Winmoore Wy, Ste F, Modesto, CA 95358", "Modesto", "95358", "(209) 538-9700", "Tue, Thu 10:00 AM-12:00 PM", FV, None),
    ("Big Valley Grace Good Samaritan Ministry Food Bank", "4040 Tully Rd, Modesto, CA 95356", "Modesto", "95356", "(209) 577-1604", "By appointment only", "Call to make an appointment. " + FV, None),
    ("New Vision Church food pantry", "1850 E Hatch Rd, Modesto, CA 95351", "Modesto", "95351", "(209) 556-9723", "2nd and 4th Tue of the month 11:00 AM-12:00 PM", FV, None),
    ("Family Christian Center food pantry", "1901 W Rumble Rd, Modesto, CA 95350", "Modesto", "95350", "(209) 968-3221", "Sat 9:30 AM-11:00 AM", FV, None),
    ("House of Rest food pantry", "1231 7th St, Modesto, CA 95354", "Modesto", "95354", "(209) 565-3044", "4th Sat of the month 8:00 AM-12:00 PM", FV, None),
    ("Lunches & Moore (Salvation Army)", "525 16th St, Modesto, CA 95354", "Modesto", "95354", "(209) 577-3600", "Mon-Fri 8:00 AM-1:00 PM", FV, None),
    ("Calvary Pentecostal Church of God food pantry", "2101 Ustick Rd, Modesto, CA 95358", "Modesto", "95358", "(209) 537-0313", "Tue 4:30 PM-6:00 PM", FV, None),
    ("Support Life Foundation food pantry at the Islamic Center", "1445 N Carpenter Rd, Modesto, CA 95358", "Modesto", "95358", "(209) 650-8759", "Fri 10:00 AM-1:00 PM", FV, None),
    ("Neighborhood Church H Street Ministry Center food pantry (Salvation Army)", "126 H St, Modesto, CA 95351", "Modesto", "95351", "(209) 577-3600", "Wed 10:00 AM-11:00 AM", FV, None),
    ("The Rock Church food pantry", "1630 Mono Wy, Modesto, CA 95354", "Modesto", "95354", "(209) 613-9734", "Mon-Fri 10:00 AM-1:00 PM", FV, None),
    ("Trinity United Presbyterian Church food pantry", "1600 Carver Rd, Modesto, CA 95350", "Modesto", "95350", "(209) 529-3228", "3rd Fri of the month 9:00 AM-3:00 PM", FV, "L52"),
    ("Fruit of the Spirit Ministries food pantry", "1608 Sunrise Ave, Ste E, Modesto, CA", "Modesto", None, "(209) 416-1439", "By appointment only", "The county guide prints ZIP 95386 (a Waterford ZIP) for this Modesto address; left blank. " + FV, None),
    ("St. Paul's Episcopal Church food pantry", "1528 Oakdale Rd, Modesto, CA 95355", "Modesto", "95355", "(209) 522-3267", "1st Wed of the month 10:00 AM-11:00 AM", FV, None),
    ("Davis Park Church of Christ food pantry", "901 W Rumble Rd, Modesto, CA 95350", "Modesto", "95350", "(209) 522-7226", "Mon, Wed, Fri 10:30 AM-11:00 AM, 1:30 PM-2:00 PM", FV, "L51"),
    ("Nineveh Outreach: The House food pantry", "1601 Coffee Rd, Modesto, CA 95355", "Modesto", "95355", "(209) 529-7346", "Thu 7:30 AM-9:00 AM", FV, None),
    ("St. Vincent de Paul at St. Stanislaus Catholic Church food pantry", "709 J St, Modesto, CA 95354", "Modesto", "95354", "(209) 524-0983", "Wed 10:00 AM-12:00 PM", "", None),
    # Newman
    ("Orestimba Presbyterian Church food pantry", "1107 Kern St, Newman, CA 95360", "Newman", "95360", "(209) 862-2661", "4th Wed of the month 9:00 AM-12:00 PM", FV, None),
    ("Family Resource Center Newman food distribution", "1300 Patchett Dr, Newman, CA 95360", "Newman", "95360", "(209) 862-0295", "2nd Tue of the month 9:00 AM-10:00 AM", FV, None),
    ("St. Joachim's Catholic Church / St. Vincent de Paul Food Distribution Center", "1121 Main St, Newman, CA 95360", "Newman", "95360", "(209) 862-3528", "1st Mon of the month 10:00 AM-11:00 AM", FV, None),
    # Oakdale (also listed by the guide for Waterford residents)
    ("Oakdale Community Sharing Center food pantry", "565 Center St, Oakdale, CA 95361", "Oakdale", "95361", "(209) 847-3401", "Tue 8:00 AM-11:30 AM", "The county guide lists this pantry for Oakdale and Waterford residents. " + FV, None),
    ("CFHS Oakdale Family Resource Center food distribution", "631 W F St, Oakdale, CA 95361", "Oakdale", "95361", "(209) 847-0420", "1st Mon of the month 10:00 AM-12:00 PM", "The county guide lists this distribution for Oakdale and Waterford residents. " + FV, None),
    # Patterson
    ("Westside Food Pantry", "20 S 5th St, Patterson, CA 95363", "Patterson", "95363", "(209) 480-4323", "Thu 1:00 PM-3:30 PM", "", "L57"),
    ("Sacred Heart Catholic Church / St. Vincent de Paul food pantry (Patterson)", "529 I St, Patterson, CA 95363", "Patterson", "95363", "(209) 892-9321", "1st Tue of the month 10:00 AM-12:00 PM", FV, None),
    ("Patterson Seventh Day Adventist Church food pantry", "66 N El Circulo Ave, Patterson, CA 95363", "Patterson", "95363", "(209) 894-7696", "2nd and 4th of the month 11:00 AM-12:00 PM (weekday not stated)", FV, None),
    ("Center for Human Services Patterson food distribution", "1010 W Las Palmas Ave, Ste E, Patterson, CA 95363", "Patterson", "95363", "(209) 690-3100", "1st Mon of the month 1:00 PM-3:00 PM", FV, None),
    # Riverbank
    ("Riverbank Christian Food Sharing (Scout Hall)", "3017 High St, Riverbank, CA 95367", "Riverbank", "95367", "(209) 480-6548", "Fri 7:00 AM-10:00 AM", "", None),
    ("Assembly of God food pantry (Riverbank)", "3126 Stanislaus St, Riverbank, CA 95367", "Riverbank", "95367", "(209) 480-6548", "Tue 10:00 AM-12:00 PM", FV, None),
    ("St. Frances of Rome / St. Vincent de Paul Food Distribution Center", "2827 Topeka St, Riverbank, CA 95367", "Riverbank", "95367", "(209) 869-2996", "Mon, Thu 10:00 AM-12:00 PM", FV, None),
    ("Riverbank Community Center food pantry (Salvation Army)", "3600 Santa Fe St, Riverbank, CA 95367", "Riverbank", "95367", "(209) 577-3600", "1st Fri of the month 8:00 AM-9:00 AM", FV, None),
    # Salida
    ("Salida Food Pantry", "4942 Washington St, Salida, CA 95368", "Salida", "95368", "(209) 996-7549", "1st, 2nd and 3rd Tue of the month 11:00 AM-12:30 PM", "", None),
    ("First Congregational Church food pantry (Salida)", "4825 Broadway Ave, Salida, CA 95368", "Salida", "95368", "(209) 545-1156", "2nd Mon of the month 8:30 AM-9:30 AM", FV, None),
    # Turlock
    ("Enclave Community Church GAP (Grocery Assistance Program)", "581 E Canal Dr, Turlock, CA 95380", "Turlock", "95380", "(209) 667-5996", "2nd and last Tue of the month 1:30 PM-2:30 PM", "", None),
    ("Hope Church of Turlock food pantry", "316 S Laurel St, Turlock, CA 95380", "Turlock", "95380", "(209) 667-1191", "4th Sat of the month 9:00 AM-11:00 AM", "", None),
    ("Calvary Baptist Church food pantry (Turlock)", "700 E Monte Vista Rd, Turlock, CA 95382", "Turlock", "95382", "(209) 632-2391", "4th Wed of the month 8:00 AM-9:00 AM", FV, "L55"),
    ("Turlock Salvation Army food pantry", "893 Lander Ave, Turlock, CA 95382", "Turlock", "95382", "(209) 668-3363", "3rd Wed of the month 8:30 AM-12:00 PM", "", "L59"),
]
for name, addr, city, z, phone, hours, desc, base in pantries:
    L(name, "food", ["food pantry"], addr, city, phone, hours, FG, zip_=z, docs=NS, docs_alt=ALT, walk_in="appointment" if hours.startswith("By appointment") else NS,
      description=desc.strip(), baseline=base)

STU = "Students only."
L("MJC Pirates' Pantry drive-thru (students)", "food", ["food pantry", "college students"], "2201 Blue Gum Ave, Modesto, CA 95358 (MJC West Campus, Mary Stuart Rogers Building, Lot 209)", "Modesto", "(209) 575-7902", "By appointment only", FG,
  zip_="95358", eligibility="Modesto Junior College students only", walk_in="appointment", docs=NS, docs_alt=ALT, description=STU + " " + FV, extra_categories=["youth"])
L("Warrior Food Pantry, CSU Stanislaus (students)", "food", ["food pantry", "college students"], "One University Circle, Turlock, CA 95382 (Student Services Building)", "Turlock", "(209) 667-3132", "Mon, Wed, Fri 9:00 AM-4:00 PM; Tue 10:00 AM-6:00 PM", FG,
  zip_="95382", eligibility="CSU Stanislaus students only", docs=NS, docs_alt=ALT, description=STU, extra_categories=["youth"])
L("United Samaritans Foundation emergency food boxes (3-day supply)", "food", ["emergency food box"], "Alley between 219 and 221 S Broadway, Turlock, CA 95380", "Turlock", "(209) 668-4853", "Last Tue and last Fri of the month 9:00 AM-12:00 PM", FG,
  zip_="95380", docs=D(("other", "One of: proof of address, proof of income, ID, or Medi-Cal card"), level="required"), docs_alt="Any one of proof of address, income, ID or a Medi-Cal card (county guide wording: 'proof of address, Income, ID, or Medi-Cal card')", docs_disclosed="yes",
  description="Three-day emergency food box.", baseline="L50")
L("United Samaritans Foundation Daily Bread mobile food truck", "food", ["mobile meals"], "no fixed site", "Countywide", "(209) 668-4853", "Stops and times vary by route; see the county guide schedule", FG,
  docs=NS, description="Lunch truck stops across Stanislaus County communities on weekdays; route schedule printed in the county Food Resource Guide (pages 19-25).", web="https://unitedsamaritans.org")
L("FIGS Rolling Market mobile food truck", "food", ["mobile pantry"], "no fixed site", "Countywide", NS, "Stops and times vary; see the FIGS schedule", FG,
  docs=NS, description="The Food Initiative of Greater Stanislaus mobile market; daily stop schedule printed in the county Food Resource Guide (pages 27-29) and at foodinitiative.org/schedule.", web="https://foodinitiative.org/schedule/", baseline="L49")
L("Vine House Cafe community meal", "food", ["prepared meals", "walk-in meals"], "523 Martin Luther King Dr, Modesto, CA 95351", "Modesto", "(209) 578-1940", "Mon, Wed 9:00 AM-11:00 AM", FG,
  zip_="95351", walk_in="yes", eligibility="Open to all", docs=NS, description="Prepared community meal; open to all, walk-ins welcome (county guide).")
L("Victory in Praise Helping Hands Ministry community meal", "food", ["prepared meals", "walk-in meals"], "720 G St, Modesto, CA 95354", "Modesto", "(209) 522-1888", "Wed 5:00 PM-6:00 PM", FG,
  zip_="95354", walk_in="yes", eligibility="Open to all", docs=NS, description="Prepared community meal; open to all, walk-ins welcome (county guide).")
L("Stanislaus County Senior Luncheon and Meals on Wheels (Senior Information Line)", "seniors_disability", ["senior meals", "home-delivered meals"], "no fixed site", "Countywide", "(209) 558-8698", "Luncheon sites usually 10:00 AM-1:00 PM; days vary by site", FG,
  eligibility="Adults 60+ and a spouse of any age (or a disabled dependent adult living with them); Meals on Wheels needs age 60+ and primarily homebound",
  cost="Suggested $4 contribution per lunch; no eligible participant is turned away", docs=NS,
  description="Twelve luncheon cafes countywide (Modesto, Ceres, Oakdale, Patterson, Hughson, Newman, Riverbank, Turlock, Grayson); reservations required 1-2 days ahead before noon. Meals on Wheels delivers a weekly box of 7 frozen meals.", extra_categories=["food"])

S("USF Daily Bread and FIGS individual truck stops (about 90 stops)", "Folded into one listing each; stop-level rows would duplicate the printed schedule, which changes often", FG)
S("Patterson Seventh Day Adventist Church: weekday", "Kept, but the guide gives '2nd and 4th of the month' with no weekday; hours left as printed", FG)
S("Grace is the key (L53); Sacred Heart Church Turlock (L54)", "Not in the December 2025 county Food Resource Guide; no provider page found; audit rows remain as audit-only listings", FG)
S("WIC, BenefitsCal, CalFresh and Green Bag pages of the food guide", "Program information pages, not service sites; CalFresh offices already listed from CSA", FG)
