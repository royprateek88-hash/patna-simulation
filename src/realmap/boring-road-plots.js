// Boring Road (J.P.N. Path) landmark plots, city frame metres (X north, Z east), yaw turns the model's +Z front.
// Pure data: landmark-patch.js reads it inside the street worker to clear the generic footprints these models
// replace; boring-road.js places the models from assets/models/boring-road/boring-road.glb.
// Sources (docs/boring-road/references.md, osm-corridor.json, © OpenStreetMap contributors, ODbL):
//   G V Mall    OSM way 1102659556 footprint (about 24 x 40 m) with the G V mart point 11698646017
//   A.N. College gate     on the campus edge of OSM way 258106319 that runs along Boring Road
//   Patna Women's College gate  on the campus edge of OSM way 320695581 at the Bailey Road end
//   Nath Tower, Harilal's  not mapped on Boring Road: plots either side of the road near Boring Road chauraha
export const BORING_PLOTS = [
  { id: 'gv_mall', n: 'G V Mall', x: -824, z: -2204, yaw: 1.27, w: 24, d: 40, h: 19, clear: 22,
    verified: 'OSM footprint way 1102659556 and the G V mart point', approx: 'storey count, curtain wall and signage' },
  { id: 'nath_tower', n: 'Nath Tower', x: -373, z: -2615, yaw: -2.29, w: 14, d: 16, h: 21, clear: 10,
    verified: 'The Boring Café listing (3rd and 4th floor, Nath Tower, Boring Road)', approx: 'plot near the chauraha, height and facade' },
  { id: 'harilals', n: "Harilal's", x: -434, z: -2604, yaw: 0.85, w: 12, d: 12, h: 11, clear: 8,
    verified: 'Boring Road food guides place Harilal’s and its stalls near the chauraha', approx: 'plot, frontage and storeys' },
  { id: 'an_college_gate', n: 'A.N. College gate', x: -65.6, z: -3032.8, yaw: 0.877, w: 66, d: 2, h: 7.6, clear: 0,
    verified: 'campus boundary of OSM way 258106319 along Boring Road', approx: 'gate position along the boundary and its design' },
  { id: 'pwc_gate', n: "Patna Women's College gate", x: -1079.7, z: -1802.2, yaw: -2.28, w: 66, d: 2, h: 8.8, clear: 0,
    verified: 'campus boundary of OSM way 320695581 along Boring Road', approx: 'gate position and its design' },
];
