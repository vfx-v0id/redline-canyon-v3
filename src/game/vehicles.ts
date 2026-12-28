import type { BuggyModelTier, VehicleType } from './types';

export interface VehicleSpec {
  number: number;
  id: string;
  name: string;
  category: string;
  modelTier: BuggyModelTier;
  vehicleType: VehicleType;
  description: string;
  supportsCustomPaint: boolean;
}

export const VEHICLE_CATALOG: ReadonlyArray<VehicleSpec> = [
  {
    number: 1,
    id: 'redline-buggy',
    name: 'Redline Buggy',
    category: 'Desert Off-Road Buggy',
    modelTier: 'low',
    vehicleType: 'buggy',
    description:
      'Tubular roll-cage rally buggy with exposed long-travel suspension, knobby off-road tires, and twin exhausts.',
    supportsCustomPaint: true,
  },
  {
    number: 2,
    id: 'trophy-truck',
    name: 'Trophy Truck',
    category: 'Heavy Desert Trophy Truck',
    modelTier: 'low',
    vehicleType: 'trophy-truck',
    description:
      'Wide-body Baja trophy truck with flared fenders, vented hood, roof LED bar, dual rear spare tires, and twin shock reservoirs.',
    supportsCustomPaint: true,
  },
  {
    number: 3,
    id: 'expedition-van',
    name: 'Expedition Van',
    category: 'Off-Road Expedition Van',
    modelTier: 'low',
    vehicleType: 'expedition-van',
    description:
      'Lifted 4x4 overland cargo van with high-roof rack, rear barn doors, ladder, snorkel, winch bumper, and LED floodlights.',
    supportsCustomPaint: true,
  },
  {
    number: 4,
    id: 'desert-bike',
    name: 'Desert Dirt Bike',
    category: 'Off-Road Enduro Dirt Bike',
    modelTier: 'low',
    vehicleType: 'desert-bike',
    description:
      'Tubular-frame desert rally enduro bike with pivoting telescopic forks, knobby tires, upswept exhaust, and an articulated leaning rider.',
    supportsCustomPaint: true,
  },
];
