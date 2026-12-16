import { bikes } from './bike-specs.js';
const PLAYER_CARS = new Map([
  ['Fortuner', 'Toyota Fortuner', 'suv'],
  ...Object.entries(bikes).map(([id, bike]) => [id, bike.name, 'bike']),
  ['ScorpioS11', 'Mahindra Scorpio Classic S11', 'suv'],
  ['Scorpio', 'Mahindra Scorpio', 'suv'],
  ['Thar', 'Mahindra Thar', 'suv'],
  ['Roxx', 'Mahindra Thar Roxx', 'suv'],
  ['Bolero', 'Mahindra Bolero', 'suv'],
  ['Swift', 'Maruti Suzuki Swift Dzire', 'hatch'],
  ['Baleno', 'Maruti Suzuki Baleno', 'hatch'],
  ['Alto', 'Maruti Suzuki Alto', 'hatch'],
  ['Brezza', 'Maruti Suzuki Brezza', 'sedan'],
  ['Ertiga', 'Maruti Suzuki Ertiga', 'sedan'],
  ['Creta', 'Hyundai Creta', 'sedan'],
  ['Innova', 'Toyota Innova', 'sedan'],
  // Built into traffic.glb. These models already have wheels and lamp meshes.
  ['Hatchback_01', 'Tata Nano', 'hatch'],
  ['Hatchback_02', 'Maruti Suzuki Wagon R', 'hatch'],
  ['EV_01', 'MG Comet EV', 'hatch'],
  ['EV_02', 'Tata Punch EV', 'suv'],
  ['SUV_04', 'Tata Nexon', 'suv'],
  ['Luxury_02', 'Škoda Superb', 'sedan'],
  ['Luxury_01', 'Mercedes-Benz C-Class', 'sedan'],
].map(([id, name, type]) => [id, { name, type }]));

export const vehicleVariants = () => PLAYER_CARS.keys();
export const vehicleName = variant => PLAYER_CARS.get(variant)?.name;
export const vehicleType = variant => PLAYER_CARS.get(variant)?.type;
