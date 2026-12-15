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
  its bin length. The game has a road line within 4 m for 2,319.529 of 2,640.405 km.
  Proximity can match the wrong level or a neighbouring lane. It cannot establish
  road width, connectivity, surface quality or live driving conditions.
- An OSM building counts as nearby when a point on its closed way falls inside
  or within 2 m of any game footprint. This includes satellite detections.
  Relations and standalone landmark models are outside this test. A match cannot
  confirm footprint shape, floor count or facade. OSM itself has incomplete coverage.
- Heights are grouped by the stored source. Only 72 footprint records in the box
  have recorded heights. The GOB25 column counts modelled heights. Other records
  use estimates or lack source data. A clipped building can generate multiple records.

## Remaining gaps

Kurthoul, Saim Chak and Janaki Vihar Colony still have large unmatched segments.
Near Patna Junction, the station district also needs a separate check of elevated
and restricted connections. Gandhi Maidan has close road alignment in this sample,
but seven OSM building points are outside the footprint tolerance.

The [import and reproduction commands](../CREDITS.md#south-and-west-patna-road-network)
use the same underlying OSM release for generation and comparison. These are
internal consistency checks. Independent street imagery and survey data are
needed to verify a one-to-one recreation.
