// Split-tone curves for the in-engine composite. All values are scene-referred.
const grades = {
  dawn: { tint: [.91, .97, 1.07], saturation: .79, flare: 0 },
  sunrise: { tint: [1.075, 1.015, .89], saturation: 1.07, flare: .33 },
  day: { tint: [1.035, 1, .956], saturation: 1.02, flare: 0 },
  rain: { tint: [.87, .97, 1.1], saturation: .72, flare: 0 },
  night: { tint: [.97, .995, 1.065], saturation: 1.12, flare: 0 },
};

export function shotGrade(shot) {
  return grades[shot.grade];
}
