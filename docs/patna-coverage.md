# Patna map coverage

[Locality samples](patna-coverage.csv) cover a 750 m radius around each of 34 named points.
These circles can overlap. The first row measures the full extraction box once.
[Grid samples](patna-tiles.csv) split the box into 500 m squares and include
every square with a reference sample or a game footprint. Tile coordinates mark
the centre in game metres, with X north and Z east from 25.62° N, 85.14° E.
Edge squares are clipped to 25.555–25.668° N and 85.06–85.28° E.
The box covers only part of metropolitan Patna.

## What the numbers mean

- The reference is the 14 December 2026 Eastern Zone extract from Geofabrik,
  © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0.
  The sample includes motor road classes and their links, excluding tagged private
  or prohibited access and areas. It omits footways. Parallel carriageways count separately.
- Each way is divided into equal bins up to 10 m long. Each midpoint contributes
  its bin length. The game has a road line within 4 m for 2,555.683 of 2,640.405 km.
  Proximity can match the wrong level or a neighbouring lane. It cannot establish
  road width, connectivity, surface quality or live driving conditions.
- An OSM building counts as nearby when a point on its closed way falls inside
  or within 2 m of any game footprint. This includes satellite detections.
  Relations and standalone landmark models are outside this test. A match cannot
  confirm footprint shape, floor count or facade. OSM itself has incomplete coverage.
- Heights are grouped by the stored source. Only 73 footprint records in the box
  have recorded heights. The GOB25 column counts modelled heights. Other records
  use estimates or lack source data. A clipped building can generate multiple records.

## Remaining gaps

Across the extraction box, 84.722 km of reference roads are more than 4 m
from a game centreline. The largest gaps among the named samples are Patna
Junction (7.239 km) and Mithapur (6.571 km). These circles overlap.
Kurthoul has 2.197 km unmatched, Janaki Vihar Colony 0.508 km and Saim Chak
0.499 km. The Gandhi Maidan sample has eight building points outside the
footprint tolerance. Across the box, 234 OSM building points remain unmatched.

The far-bank villages have separate road networks. The map does not imply
a continuous driving route between them. Bank elevation inland of the river
is an estimate. Buildings shown in the CSV are source records before runtime
water, park and landmark filtering. Of 210,422 game footprint records, 210,400
are within the extraction box. A roof detection can be wrong or represent a
part of a building. The land cover layer estimates vegetation and cropland
from 2021 imagery and does not reflect every recent development.

The [import and reproduction commands](../CREDITS.md#southern-approaches-and-far-bank-settlements)
use the same underlying OSM release for generation and comparison. These are
internal consistency checks. Independent street imagery and survey data are
needed to verify a one-to-one recreation.

## Checking the playable map

After rebuilding the city assets, run these commands from the repository root.

```sh
node tools/patna-network-check.mjs
node tools/local-walk-check.mjs
node tools/market-check.mjs
node tools/map-footprints-check.mjs
node tools/building-audit.mjs /tmp/patna-buildings.json
node tools/road-sweep.mjs /tmp/patna-tiles.jsonl
node tools/road-sweep.mjs --streets /tmp/patna-roads.jsonl
```

The road sweeps sample surfaces and vehicle clearance. They do not drive
missions or establish connectivity at every junction. The local walk test
visits three neighbourhoods with traffic enabled and revisits the first after
streaming it out. The market check tests stalls against the currently loaded
building geometry and the remaining district overview.

The building audit counts 208,235 footprints after runtime filtering. It
reports 2,101 pairs sharing more than 4 m². None exceeds its duplicate
threshold of 30% of the smaller footprint. These pairs still warrant review
for intersecting walls. The distant skyline boxes leave about 3.3% of the
footprint area uncovered. Initial stall and vehicle placement therefore
also checks a temporary 2 m occupancy grid generated from the full map.
