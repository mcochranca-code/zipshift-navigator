# 211 Stanislaus directory import, 2026-12-18

Source: the Food and Housing sections of the 211 Stanislaus Resource Directory (https://www.211stanislaus.org/directory) and the county First Time Home Buyer contacts (https://www.stancounty.com/planning/cdbg/first-time-home-buyer-contents.shtm), supplied by the project owner.

**Additive only.** Nothing was removed and no existing value was overwritten.

- `scripts/directory-research/b09_211_directory.py` adds 21 programs that were not in the directory (ZS-D-0352 to ZS-D-0372).
- `scripts/directory-research/b98_211_fill.py` fills 31 blank fields (mostly websites, plus a few descriptions) on listings that were already there.
- Programs already listed with matching details (CalFresh CSA sites in Modesto, Turlock, Oakdale and Patterson; all 12 senior luncheon cafes and their days; Second Harvest; United Samaritans; Modesto Love Center; Vine House; MoPride; Access Center; Housing Authority; Project Sentinel; Modesto and Turlock Gospel Missions; Youth Navigation Center; Family Promise; STANCO; We Care) were not duplicated.

## Differences, resolved in favor of 211

On 2026-12-18 the project owner set 211 Stanislaus as a verified source. Each difference below now uses 211's value (OVERRIDE_211 in `b98_211_fill.py`); every listing keeps its ZS-D number. The Day Center ZIP stays 95354 because 211's 96353 is not a Stanislaus ZIP, and the Turlock Salvation Army pantry keeps its own pantry phone (the Corps number is on the Corps listing).

| Listing | Directory has | 211 says |
|---|---|---|
| ZS-D-0209 Riverbank Christian Food Sharing | 3017 High St, (209) 480-6548 | 3718 High St, (209) 869-3710 |
| ZS-D-0203 Oakdale Community Sharing Center | 565 Center St; Tue 8:00-11:30 AM | 579 Center St; also 1st Thu of the month 8:00-10:30 AM |
| ZS-D-0205 Westside Food Pantry (Patterson) | (209) 480-4323; Thu 1:00-3:30 PM | (209) 892-8221; 1:00-3:30 PM (no day given) |
| ZS-D-0137 Community Housing and Shelter Services | 708 H St | 708 8th St |
| ZS-D-0139 Central Valley Opportunity Center | 1801 H St, Ste A-4 | 1231 8th St, Ste 425 (same as Project Sentinel, likely a 211 copy error) |
| ZS-D-0242 Catholic Charities Veteran's Support Services | 2351 Tenaya Dr, Ste D; (209) 529-3784 | 1506 H St; (209) 444-5943 or (209) 529-3784 |
| ZS-D-0142 American Red Cross - Modesto | 1230 6th St; (209) 523-6451 | Heart of the Valley Chapter, 2301 Woodland Ave, Ste 7-8; (800) 733-2767 (added as its own listing, ZS-D-0367) |
| ZS-D-0218 Turlock Salvation Army food pantry | 893 Lander Ave, Turlock 95382; (209) 668-3363 | 893 Lander Ave, Turlock 95380; (209) 667-6091 (Corps office added as its own listing) |
| New: Salvation Army Modesto Corps Day Center | 320 9th St, Modesto 95354 | 211 prints the ZIP as 96353 (typo); 95354 used |
| New: WIC, 917 Oakdale Rd | ZIP 95353 as 211 states | Other county listings at 917 Oakdale Rd use 95355 |

## Not pinned on the map

Camp2Home and the five city homebuyer contacts are phone-based with no street address, so they have no map pin.
