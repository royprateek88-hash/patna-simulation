# Boring Road · reference pack

Gathered 2026-12-18 for the Boring Road area art pass. The in-game Boring Road corridor currently reads as blank,
generic blocks and does not feel like the real street. This file is the brief and the source list.

## What Boring Road is

- Official name **Jai Prakash Narayan (J.P.N.) Path**, Hindi बोरिंग रोड. One of Patna's two most upmarket shopping
  streets (with Fraser Road). Named after the city's first British-era water boring, near A.N. College.
- Ends: **Patna Women's College** corner, where it meets Bailey Road near Patna High Court and Hartali Mor, and
  **A.N. College** at the other end. **Boring Road Chauraha** (crossing with Boring Canal Road) is the busiest node:
  "heavy traffic is witnessed always at Boring Road Chauraha"; jams and kerbside parking are part of daily life.
- Adjacent colonies: **Sri Krishna Puri, North S.K. Puri, Nageshwar Colony, Anandpuri** (Heera Panna Complex is a
  landmark in Anandpuri), Patliputra Colony beyond the A.N. College end. Policed by S.K. Puri police station.
- **Coaching hub**: most of Patna's big coaching institutes (IIT-JEE, NEET, CA, govt exams) are on Boring Road and
  Boring Canal Road: the street is plastered with coaching banners, topper photo hoardings and students in the evening.
- **Lohia Path Chakra** at **Hartali Mor**: a multi-level elevated/underpass interchange where Serpentine Road,
  Boring Road, High Court Road, Boring Canal Road and Kautilya Marg meet at close intervals (phase 2 opened Nov 2023,
  with a dedicated U-turn near Boring Canal Road).

## Landmarks and famous spots

| Spot | Kind | Notes for art |
|---|---|---|
| Boring Road Chauraha | Junction | Dense 4–7 storey commercial blocks, traffic island, police booth, signal, layered hoardings, momo and chai carts at the corners |
| Patna Women's College | Campus | Historic campus at the Bailey Road end; boundary wall, gate with name arch, trees |
| A.N. College | Campus | Large college gate and boundary wall at the far end |
| G.V. Mall | Mall | Near the chauraha; The Hangout Cafe on its ground floor |
| Vasundhara Metro Mall, Orchid Mall | Malls | Glass/ACP façades, brand signage, rooftop hoardings |
| Nath Tower | Commercial | The Boring Café on the 3rd–4th floors |
| Heera Panna Complex | Mixed use | Anandpuri landmark |
| Harilal's | Sweet shop / bakery | Street food stalls cluster around it; Sanjay Chicken Litti Corner directly opposite |
| Siddhi Vinayak Sweets, Litti Hut | Food | Litti-chokha, sweets |
| Café 13, Barista, The Boring Café, Momo shops | Cafés | Student/young-crowd hangouts |
| Coaching institutes | Education | Multi-storey buildings with full-façade vinyl banners, topper photos, stairwell entrances, cycle/bike parking |

Exact positions must come from OpenStreetMap (names/footprints in the game's baked data under `assets/osm/city/`, or
an Overpass query), not guessed. If a named place cannot be located, dress a plausible plot in the right stretch and
note it.

## Visual language (from Patna street photos)

- Ground floor: continuous shopfronts, rolling shutters, tiled steps, glass doors, display mannequins, mobile/phone
  shops, jewellers, sweet shops, clinics, pharmacies, ATMs, bank branches.
- Upper floors: ACP cladding and blue/green glass on newer blocks; plastered and painted older 3–4 storey buildings with
  balconies, grilles, AC units, water tanks and dish antennas on roofs; tangled overhead cables.
- Signage everywhere: illuminated flex boards in Hindi and English, stacked vertical signs, rooftop hoardings, coaching
  banners covering whole façades. At night, backlit boards and LED strips make the street glow.
- Street: kerbside parking of bikes and cars, e-rickshaws and autos waiting at corners, street carts (momo, chai, litti,
  fruit, golgappa), footpath vendors, police barricades, divider with plants, street lights.

## Sources

- [Boring Road, Wikipedia](https://en.wikipedia.org/wiki/Boring_Road)
- [Patna place-name history, Patna Press](https://patnapress.com/patna-place-names-history/)
- [Boring Road named after the first boring, Prabhat Khabar (Hindi)](https://www.prabhatkhabar.com/patna/first-boring-of-patna-was-done-in-british-era-at-boring-road-dpk-axs)
- [Lohia Path Chakra phase 2, Patna Press](https://patnapress.com/bihar-cm-nitish-kumar-inaugurates-phase-2-of-lohia-path-chakra-project-in-patna/)
- [Lohia Path Chakra underground roundabout, Khabar Infra](https://khabarinfra.com/?p=10932)
- [Bailey Road, Wikipedia](https://en.wikipedia.org/wiki/Bailey_Road,_Patna)
- [Boring Road food guide](https://travell-xyz.pages.dev/bihar/boring-road-food-guide)
- [Street food near Boring Road, Slurrp](https://slurrp.com/food-trails/best-places-for-street-food-near-boring-road-patna-1722950210167)
- [Cafés around Boring Road, Slurrp](https://www.slurrp.com/food-trails/top-cafes-to-unwind-around-boring-road-patna-1721482134015)
- [The Boring Café, Nath Tower](https://yappe.in/bihar/patna/the-boring-cafe/187169)
- [The Hangout Cafe, G V Mall](https://yappe.in/bihar/patna/the-hangout-cafe/13095)
- [Heera Panna Complex](https://www.explurger.com/pd/vodw8u71eyd5fhtkg)
- [Boring Road overview and malls, Housing.com](https://housing.com/boring-road-patna-overview-P6thf1knphkm8lvgp)
- [Patna coaching hub relocation plan, Patna Press](https://patnapress.com/bihar-patna-coaching-institutes-relocation-hub/)

## OpenStreetMap survey (scraped 2026-12-18)

`osm-corridor.json` holds the Boring Road centreline (OSM ways named "Boring Road", lat/lon) and 53 named places
within 180 m of it, from the Overpass API (© OpenStreetMap contributors, ODbL). `x`/`z` are approximate game metres
(equirectangular about 25.62 N, 85.14 E, X north, Z east). Re-project with `cityFrame.project(lat, lon)` from
`src/locations/geography.js` before placing anything. Highlights along the corridor, A.N. College end (west) first:

| Place | Kind | approx x, z |
|---|---|---|
| Anugrah Narayan (A.N.) College, Central Library, A.N. College Police Station | college / library / police | -139, -3008 |
| Bharat Petroleum pump, SBI/PNB/Syndicate banks | fuel, banks | -56, -2997 |
| Kokomojo | café | -223, -2816 |
| Patna Municipal Corporation office, HDFC, Union Bank | govt, banks | -531, -2578 |
| Dominic's Public School, Burger King, Underground Café | school, fast food | -489, -2497 |
| PW Online Center, Planet Success | coaching | -578, -2462 |
| Chunilal Mega Mart, Vimal, Sevika Jewellers, Jyoti Punj Hospital | retail, hospital | -610, -2400 |
| G V Mart (G.V. Mall) | mall | -827, -2198 |
| Khan Global Studies, Chartered Commerce, Eduteria | coaching | -880, -2180 / -994, -2024 |
| V Mart, Domino's, Quality Corner, Hanuman temple | retail, food, temple | -860, -2110 |
| Harihar Chamber | commercial | -992, -1975 |
| East Boring Canal Road flyover / underpass | road | -995, -2080 |
| Mount Carmel High School (towards Bailey Road / Patna Women's College end) | school | -1074, -1670 |

Not in OSM (place by street reference instead): Patna Women's College campus gate, Harilal's and the food stalls
opposite it, Nath Tower / The Boring Café, Vasundhara Metro Mall, Heera Panna Complex.
