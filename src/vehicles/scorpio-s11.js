import * as THREE from 'three';

// Mahindra Scorpio Classic S11 in Stealth Black. The GLB carries the authored finishes.
export const SCORPIO_S11 = 'ScorpioS11';
export const Z_BLACK = new THREE.Color().setRGB(0.0043, 0.00475, 0.0053);   // linear; about #0b0c0d in sRGB
// Seat and glass positions in the S11 GLB. Vehicle forward is +Z.
export const SCORPIO_S11_CABIN = { front: -.12, rear: -1.02, roof: 1.815, fore: .65, aft: -1.60, side: .72, hip: .89 };
