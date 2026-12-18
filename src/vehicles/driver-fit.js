// Vehicle-local metres, +Z forward. Seat heights are the loaded cushion
// surface, not the pelvis joint. Controls are centre and half grip span.
// Named wheel meshes override the control coordinates when available.
function fit(x, cushion, z, roof, pitch, controlY, controlZ, span, floor, ankleZ) {
  return { x, cushion, z, roof, pitch, controlY, controlZ, span, floor, ankleZ };
}

export const driverFits = {
  Swift: fit(-0.35, 0.54, -0.1, 1.47, -0.09, 0.94, 0.32, 0.16, 0.32, 0.45),
  Baleno: fit(-0.36, 0.55, -0.1, 1.48, -0.1, 0.95, 0.32, 0.16, 0.31, 0.44),
  Alto: fit(-0.29, 0.47, -0.12, 1.39, -0.08, 0.88, 0.28, 0.14, 0.27, 0.39),
  Creta: fit(-0.38, 0.66, -0.04, 1.57, -0.09, 1.03, 0.36, 0.17, 0.37, 0.52),
  Brezza: fit(-0.34, 0.63, -0.09, 1.54, -0.08, 1.05, 0.33, 0.16, 0.35, 0.46),
  Ertiga: fit(-0.33, 0.61, 0.15, 1.67, -0.06, 0.99, 0.55, 0.17, 0.35, 0.69),
  Innova: fit(-0.39, 0.7, 0.04, 1.63, -0.07, 1.1, 0.46, 0.18, 0.43, 0.59),
  Scorpio: fit(-0.38, 0.77, -0.04, 1.73, -0.07, 1.2, 0.41, 0.16, 0.47, 0.54),
  Bolero: fit(-0.37, 0.798, -0.02, 1.67, -0.04, 1.17, 0.35, 0.17, 0.57, 0.44),
  Fortuner: fit(-0.4, 0.79, -0.045, 1.76, -0.12, 1.16, 0.31, 0.17, 0.5, 0.52),
  ScorpioS11: fit(-0.4, 0.86, -0.105, 1.815, -0.08, 1.19, 0.3, 0.19, 0.55, 0.47),
  Thar: fit(-0.4, 0.99, -0.165, 1.8, 0.055, 1.27, 0.215, 0.19, 0.62, 0.34),
  Roxx: fit(-0.4, 0.99, -0.165, 1.8, 0.055, 1.27, 0.215, 0.19, 0.62, 0.34),
  Bus: fit(-0.84, 1.78, 4.29, 3.13, 0.01, 2.14, 4.71, 0.23, 1.42, 4.78),
  Truck: fit(-0.61, 1.93, 3.105, 2.99, 0.015, 2.24, 3.48, 0.22, 1.56, 3.56),
  Auto: fit(0, 0.71, 0.445, 1.59, 0.095, 1.1, 0.88, 0.36, 0.36, 0.72),
  Erick: fit(0, 0.8, 0.48, 1.75, 0.04, 1.12, 0.92, 0.37, 0.38, 0.78),
  Motorbike_02: fit(0, 0.76, -0.22, 1.79, 0.055, 1.02, 0.25, 0.25, 0.33, 0.14),
  Motorbike_03: fit(0, 0.74, -0.25, 1.83, 0.09, 1.03, 0.29, 0.29, 0.25, -0.34),
};
