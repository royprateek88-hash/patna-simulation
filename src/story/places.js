// World coordinates and route polylines for Act 1, Part 1 ("Naya Shehar").
// All heights are sampled from `world` at runtime via storyPlaces(world) — nothing hard-coded against
// terrain assumptions. Coordinates are metres in the unified city frame (X north, Z east, Y up).
//
// Places summary (x, z in metres):
//   trainApproach  : Track 7 (Howrah–Delhi main line) approaching Platform 1  (-2080,-778 -> -1754,155)
//   platform       : Patna Junction Platform 1 (cinematicPlatform + main corridor exit to forecourt)
//   forecourt      : Station arch / main forecourt plaza                      (-1833.1, -257.8)
//   snatchPoint    : Forecourt plaza step-out (goggle snatch beat)            (-1835.0, -296.0)
//   autoStand      : Patna Junction prepaid auto bay on forecourt             (-1837.3, -315.9)
//   autoRoute      : Real streets Junction -> Fraser Rd -> Bailey Rd -> Boring Canal -> Ashok Rajpath -> Ganga Path -> Digha
//   village        : Isolated flat far-bank flashback site                    (5120.0, -5450.0)
//   mamaHouse      : Quiet Digha residential plot off local lane              (3358.4, -4693.4)
//   bulletRoute    : Real streets Digha house -> Ganga Path -> Marine Drive   (~1.1 km)
//   chaiStall      : Marine Drive Digha promenade (s ~ 750)                   (3595.1, -4794.1)

const TRAIN_TRACK_7 = [
  [-2079.92, -778.32],
  [-2018.12, -622.54],
  [-1809.72, -94.52],
  [-1799.42, -63.22],
  [-1788.92, -27.03],
  [-1780.22, 7.27],
  [-1770.72, 48.36],
  [-1763.32, 86.46],
  [-1753.62, 155.25],
];

const AUTO_ROUTE = [
  [-1775.8, -356.8], [-1767.4, -354.8], [-1743.6, -364.1], [-1726.8, -321.5], [-1715.2, -323.2],
  [-1700.2, -317.4], [-1693.6, -310.2], [-1689.8, -301.0], [-1604.2, -283.7], [-1506.8, -260.8],
  [-1500.0, -254.8], [-1490.4, -258.0], [-1464.5, -270.4], [-1450.6, -273.3], [-1388.6, -258.1],
  [-1381.9, -252.0], [-1360.6, -223.5], [-1281.9, -223.2], [-1146.3, -237.8], [-1127.0, -255.8],
  [-1122.1, -262.5], [-1113.7, -279.9], [-1100.5, -372.6], [-1084.5, -497.2], [-1071.9, -599.8],
  [-1045.8, -721.5], [-1032.3, -784.0], [-1023.7, -781.6], [-1001.9, -886.5], [-951.5, -873.6],
  [-935.5, -976.6], [-893.1, -975.3], [-883.8, -979.1], [-879.4, -986.8], [-854.9, -1067.9],
  [-829.6, -1147.8], [-821.5, -1167.5], [-814.5, -1176.5], [-803.6, -1185.5], [-749.6, -1216.6],
  [-698.7, -1254.0], [-628.8, -1295.3], [-561.4, -1338.6], [-508.9, -1370.1], [-468.1, -1384.3],
  [-439.2, -1385.8], [-436.2, -1470.6], [-421.3, -1530.1], [-399.4, -1573.3], [-341.8, -1565.6],
  [-301.4, -1554.3], [-272.4, -1635.7], [-261.9, -1667.0], [-199.3, -1648.7], [-189.2, -1648.4],
  [-136.7, -1782.7], [-69.3, -1750.6], [-58.6, -1772.3], [22.5, -1734.5], [123.8, -1687.2],
  [217.8, -1643.3], [306.2, -1603.8], [384.8, -1578.9], [400.1, -1577.2], [411.2, -1577.4],
  [417.1, -1587.4], [432.3, -1597.7], [445.1, -1603.8], [479.9, -1612.4], [519.4, -1617.5],
  [541.3, -1618.0], [567.3, -1615.2], [580.9, -1611.9], [602.7, -1611.3], [624.6, -1607.7],
  [644.1, -1606.9], [659.7, -1608.0], [669.6, -1610.0], [695.3, -1625.9], [791.1, -1728.6],
  [892.0, -1826.6], [968.0, -1899.1], [1017.9, -1945.9], [1034.8, -1970.0], [1045.5, -1980.5],
  [1087.6, -2045.7], [1115.9, -2082.7], [1150.7, -2115.3], [1168.3, -2128.4], [1178.3, -2130.7],
  [1232.4, -2172.2], [1254.1, -2195.2], [1265.5, -2194.8], [1276.4, -2189.3], [1340.9, -2116.3],
  [1416.7, -2040.5], [1435.7, -2019.7], [1491.9, -2076.6], [1548.1, -2133.6], [1604.2, -2190.6],
  [1660.2, -2247.8], [1715.8, -2305.3], [1771.5, -2362.7], [1827.4, -2419.9], [1883.3, -2477.1],
  [1939.2, -2534.4], [1994.8, -2591.9], [2050.2, -2649.6], [2105.3, -2707.6], [2160.0, -2766.0],
  [2170.3, -2780.7], [2181.7, -2789.6], [2234.7, -2849.4], [2286.9, -2910.0], [2339.1, -2970.7],
  [2390.4, -3032.0], [2442.4, -3092.8], [2493.8, -3154.2], [2545.0, -3215.6], [2596.2, -3277.1],
  [2647.4, -3338.6], [2698.5, -3400.1], [2749.6, -3461.6], [2800.8, -3523.2], [2851.9, -3584.7],
  [2903.2, -3646.1], [2954.5, -3707.5], [3005.8, -3768.8], [3057.1, -3830.2], [3108.5, -3891.6],
  [3159.8, -3952.9], [3211.1, -4014.3], [3263.1, -4075.1], [3317.0, -4134.2], [3370.6, -4193.7],
  [3423.2, -4253.9], [3443.5, -4278.6], [3451.9, -4292.2], [3457.3, -4307.2], [3461.8, -4325.4],
  [3462.9, -4335.2], [3467.1, -4344.1], [3473.8, -4351.3], [3482.5, -4355.9], [3504.0, -4360.7],
  [3517.3, -4369.5], [3569.7, -4429.9], [3551.2, -4447.7], [3506.2, -4467.8], [3405.0, -4542.2],
  [3385.8, -4555.7], [3377.5, -4567.6], [3358.3, -4612.0], [3354.9, -4643.3], [3358.1, -4659.2],
  [3363.4, -4670.6], [3369.0, -4682.0],
];

const BULLET_ROUTE = [
  [3365.0, -4673.86], [3363.4, -4670.6], [3358.1, -4659.2], [3354.9, -4643.3], [3358.3, -4612.0],
  [3377.5, -4567.6], [3385.8, -4555.7], [3446.6, -4512.9], [3495.3, -4475.2], [3506.2, -4467.8],
  // Turn left with westbound traffic. Take the Digha link and return
  // through the crossover to the promenade, never across the median.
  [3544,-4452], [3554,-4447], [3563,-4440], [3569,-4437],
  [3576,-4441], [3583,-4450], [3590,-4459], [3596,-4468], [3601,-4478], [3604,-4489],
  [3605,-4500], [3603,-4511], [3600,-4522], [3595,-4532], [3580,-4562], [3565,-4592],
  [3556,-4612], [3551,-4634], [3547,-4656], [3548,-4678], [3551,-4700], [3556,-4722],
  [3560,-4739], [3566,-4772], [3572,-4805], [3577,-4838], [3581,-4871], [3584,-4904],
  [3588,-4937], [3590,-4959], [3593,-4965], [3598,-4965], [3603,-4963], [3607,-4956],
  [3604,-4934], [3600,-4901], [3596,-4868], [3592,-4835], [3588,-4813], [3586.73,-4795.72],
];

export function storyPlaces(world) {
  const gY = (x, z, ref) => {
    const h = world?.heightAt?.(x, z, ref);
    return Number.isFinite(h) ? h : -10;
  };
  const wY = (x, z, ref) => {
    const h = world?.walkAt?.(x, z, ref) ?? world?.heightAt?.(x, z, ref);
    return Number.isFinite(h) ? h : gY(x, z, ref);
  };
  const dY = (x, z, ref) => {
    const h = world?.driveSurfaceAt?.(x, z, ref) ?? world?.heightAt?.(x, z, ref);
    return Number.isFinite(h) ? h : gY(x, z, ref);
  };
  const pt = (x, z, yaw = 0, fn = gY, ref) => ({ x, y: fn(x, z, ref), z, yaw });

  // Train approach: Track 7 rail top (~9.68m below y=0 -> -9.68m)
  const trainApproach = {
    path: TRAIN_TRACK_7.map(([x, z]) => [x, gY(x, z) + 0.32, z]),
  };

  // Platform 1: use live cinematicPlatform() when Junction district is active, else exact fallback
  const cine = world?.cinematicPlatform?.();
  const platX = cine?.x ?? -1906.08;
  const platZ = cine?.z ?? -369.51;
  const platY = cine?.y ?? -8.88;
  const platYaw = cine ? Math.atan2(cine.tx, cine.tz) : Math.atan2(0.369, 0.9293);
  const platform = {
    x: platX,
    y: platY,
    z: platZ,
    yaw: platYaw,
    railY: platY - 0.8,
    doorSide: 1,
    door: { x: platX, y: platY, z: platZ },
    // Walk along Platform 1 -> station entrance corridor -> arch -> forecourt
    exitPath: [
      [-1888.0, -334.0],
      [-1872.42, -301.44],
      [-1851.04, -309.90],
      [-1833.06, -318.84],
    ],
  };

  const fc = pt(-1833.06, -318.84, 1.15, wY);
  const snatchPoint = pt(-1831.2, -312.5, 1.25, wY);
  const pickpocketFlee = [
    [-1824.5, -299.0],
    [-1816.0, -282.0],
    [-1804.0, -262.0],
    [-1788.0, -238.0],
  ];

  const revealCamera = {
    from: [snatchPoint.x - 2.6, snatchPoint.y + 1.65, snatchPoint.z - 2.2],
    to: [snatchPoint.x + 18, snatchPoint.y + 165, snatchPoint.z + 48],
    look: [snatchPoint.x + 120, snatchPoint.y + 4, snatchPoint.z + 60],
  };

  // Reserved gap in the station's parked auto row, forecourtAt(-35.5, AUTO_BAY_U).
  const autoStand = pt(-1837.263, -315.877, 1.95, wY);

  const montageShots = [
    {
      label: 'Station Road · Patna Junction',
      path: AUTO_ROUTE.slice(6, 12),
      pose: (v) => [v.x + 7.5, v.y + 2.2, v.z - 6.0],
      lookOffset: [0, 1.0, 0],
    },
    {
      label: 'Boring Canal · Bailey Road',
      // Stay on the straight canal stretch. The earlier eased bend cut across a grass verge.
      path: AUTO_ROUTE.slice(53, 56),
      pose: (v) => [v.x - 8.0, v.y + 2.5, v.z + 6.5],
      lookOffset: [0, 1.0, 0],
    },
    {
      label: 'JP Ganga Path',
      path: AUTO_ROUTE.slice(99, 105),
      pose: (v) => [v.x + 9.0, v.y + 3.2, v.z + 7.5],
      lookOffset: [0, 1.0, 0],
    },
    {
      label: 'Digha · Arriving',
      // Start on the residential lane below the ramp, clear of the stacked road.
      path: AUTO_ROUTE.slice(149),
      pose: (v) => [v.x + 6.0, v.y + 2.3, v.z + 7.0],
      lookOffset: [0, 0.9, 0],
    },
  ];

  // Isolated flat far-bank site across the Ganga for the village flashback
  // Keep the cart and entire field walk clear of the streamed Mohalla lanes.
  const village = pt(5120, -5450, 0.35, gY);

  // Quiet Digha residential plot off a real lane (verified free of OSM/infill buildings)
  const hx = 3358.37, hz = -4693.36, hyaw = 1.0319;
  const hc = Math.cos(hyaw), hs = Math.sin(hyaw);
  const hLocal = (lx, lz, ly = 0) => {
    const wx = hx + lx * hc + lz * hs;
    const wz = hz - lx * hs + lz * hc;
    return { x: wx, y: gY(wx, wz) + ly, z: wz, yaw: hyaw };
  };
  const mamaHouse = {
    x: hx, y: gY(hx, hz), z: hz, yaw: hyaw,
    gate: hLocal(0.0, 7.6),
    stairsBottom: hLocal(5.3, 5.45, 0.06),
    stairsTop: hLocal(5.3, 0.85, 3.36),
    bulletPark: { ...hLocal(-3.0, 5.0, 0.08), yaw: hyaw + 0.45 },
    autoDrop: pt(3369.0, -4682.0, Math.atan2(3358.37 - 3369.0, -4693.36 - -4682.0), gY),
  };

  // Marine Drive chai stall at Digha promenade (s = 750)
  const parkX = 3586.73, parkZ = -4795.72;
  // Sample between sparse marks so deck selection follows the ramp up
  // from the local road instead of staying on the ground beneath it.
  let roadY = mamaHouse.autoDrop.y;
  const bulletGuide = BULLET_ROUTE.map(([x, z], i) => {
    const [prevX, prevZ] = BULLET_ROUTE[Math.max(0, i - 1)];
    const steps = Math.ceil(Math.hypot(x - prevX, z - prevZ) / 3);
    for (let j = 1; j <= steps; j++) {
      roadY = dY(prevX + (x - prevX) * j / steps, prevZ + (z - prevZ) * j / steps, roadY);
    }
    return { x, z, y: roadY };
  });
  const parkY = dY(parkX, parkZ, 0.02);
  const stallX = 3595.07, stallZ = -4794.08;
  const stallY = gY(stallX, stallZ, parkY + 0.2);
  const chaiStall = {
    x: stallX,
    y: stallY,
    z: stallZ,
    yaw: -0.19 - Math.PI / 2,
    park: { x: parkX, y: parkY, z: parkZ, yaw: -0.19 },
    counter: { x: stallX, y: stallY, z: stallZ, yaw: -0.19 - Math.PI / 2 },
  };

  return {
    trainApproach,
    platform,
    forecourt: fc,
    snatchPoint,
    pickpocketFlee,
    revealCamera,
    autoStand,
    autoRoute: AUTO_ROUTE,
    montageShots,
    village,
    mamaHouse,
    bulletRoute: BULLET_ROUTE,
    bulletGuide,
    chaiStall,
  };
}
export default storyPlaces;
