# Boring Road art pass

Boring Road (J.P.N. Path) read as a quiet residential street: wide grass setbacks, plain blocks and one
repeated tuition shop board. This pass adds its landmarks and a commercial street kit. Research and sources are in
[references.md](references.md); the OpenStreetMap survey of the corridor is [osm-corridor.json](osm-corridor.json).

## What was built

`tools/assets/build-boring-road.mjs` generates one GLB, `assets/models/boring-road/boring-road.glb` (5,526 triangles,
about 600 KB). Each landmark and street-kit item is a named node sharing one signage atlas
([signs-atlas.png](signs-atlas.png) is a review copy and is not shipped).

| Node | What it is | Where |
|---|---|---|
| `gv_mall` | 5-storey mall, curtain wall, V-Mart, Domino's and The Hangout Cafe at ground level, rooftop hoarding | OSM footprint, way 1102659556 |
| `nath_tower` | 6 storeys, ground-floor shops, The Boring Café across floors 3–4 | approximate plot by the chauraha |
| `harilals` | Sweet shop frontage with glass counter, red awning and rooftop hoarding | approximate plot by the chauraha |
| `an_college_gate` | Gate, name board, boundary wall with railing | campus edge of OSM way 258106319 |
| `pwc_gate` | Pedimented gate and wall | campus edge of OSM way 320695581 |
| `unipole_*` (8) | Double-sided hoardings for the area's coaching institutes, shops and hospitals | every third slot along the road |
| `vsign_a`–`vsign_e` | Stacked shop signs with the real shop names mapped along the road | every 38 m, alternate sides |
| `police_booth` | Traffic police booth | one per crossing with a main road |
| `cart_momo`, `cart_litti`, `cart_chai` | Food carts on the kerb | in front of Harilal's, G V Mall and Nath Tower |

| `flex_board` | 1 × 1 m shop board, instanced per bay on the buildings fronting the road | street tiles, see below |
| `gantry_bailey`, `gantry_boring`, `gantry_court` | Green Lohia Path Chakra direction gantries | ground approaches to Hartali Mor |
| `chakra_monument` | 24-spoke steel chakra with the लोहिया पथ चक्र plaque | open ground beside the interchange |

Material names drive the night look in `src/realmap/boring-road.js`: `sign_lit` boards are backlit, and
`window_lit` carries a pane-only glow map so frames and plaster stay dark.

## Code

- `src/realmap/boring-road-plots.js`: landmark plots (position, yaw, size, clearing radius). Pure data, also read by
  `landmark-patch.js` in the street worker so the generic footprints under each landmark are removed.
- `src/realmap/boring-road.js`: places the landmarks, walks the `Boring Road` centrelines from `W.streets` to space
  the street kit, keeps junction mouths and landmark plots clear, adds colliders, and instances the kit per item type
  and 400 m block (a few dozen draw calls for the corridor). Called from `cityLandmarks` in `src/realmap/cityside.js`.
- `src/locations/boring-road/index.js`: a Boring Road start (`?loc=boring-road`), kept from earlier work for testing.

## View and rebuild

```sh
node tools/assets/build-boring-road.mjs                     # regenerate the GLB and the atlas preview
node tools/boring-road-shots.mjs <outDir> [hour]            # street-level views of each landmark (needs Chrome)
python -m http.server 5330 --bind 127.0.0.1                 # then open http://localhost:5330/?loc=boring-road
```

## Also fixed in this pass

City median jersey barriers (uncommitted earlier work) were instanced but invisible: the world streamer measured
the 2 m source block at the origin instead of the instances, so every batch was culled as distant. They now stream
by their instance bounds (`src/locations/marine-drive/world.js`).

## Shop boards on the frontages

`frontageBoards` in `src/realmap/boring-road.js` wraps `W.streetTiles.onInstall` / `onDrop`. For each footprint edge
that runs parallel to Boring Road within the footpath reach, every 3.2 m bay gets a board above its shutter (a real
shop or coaching name from the corridor, picked by position so it is stable), and about a third of the 3+ storey
blocks get a coaching banner across their first floor. Each tile is one `InstancedMesh` for the faces and one for the
frames; an `aRect` instance attribute maps the unit board UVs into the atlas rect for colour and night glow (the rects
ship in the GLB's scene extras as `signRects`). Boards are removed with their tile.

## Lohia Path Chakra

The interchange's decks already exist: they are the mapped flyovers in `assets/osm/city/bridges.json` (Serpentine
Road Flyover 1198565248, Bailey Road Flyover 1272593831–33, link 1304383459), driveable through the city bridge code.
This pass names it: green overhead direction gantries on the ground approaches (placed 110–340 m out, clear of the
decks, spanning the inbound carriageway) and a chakra monument on open ground beside the junction.

## Next steps

- Confirm Nath Tower and Harilal's plots on the ground; they are not mapped on Boring Road in OSM.
- Only two gantries find a clear approach (Bailey Road, Serpentine Road); a third on Kautilya Marg needs its name in
  the street data.
- The monument's placement is the nearest open ground to the junction centre, not a surveyed island.
