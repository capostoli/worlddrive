import type { BodyStyle, GeneratedBody, EngineVoice, RimStyle } from '../settings';

// Reference dimensions in metres. Performance and paint are game presets.
interface Model {
  name: string;
  make: string;
  model: string;
  trim: string;
  base: GeneratedBody;
  glb?: boolean;
  character: string;
  length: number;
  width: number;
  height: number;
  badge: string;
  paint: string;
  wheelbase: number;
  acceleration: number;
  braking: number;
  speed: number;
  voice: EngineVoice;
  rims: RimStyle;
}

export const GARAGE: Record<BodyStyle, Model> = {
  crossover: {
    make: 'Mazda', model: 'CX-30', trim: '2023 2.5 S', base: 'crossover',
    name: 'Mazda CX-30', character: 'Crossover · Balanced steering',
    length: 4.395, width: 1.795, height: 1.579, badge: 'CX-30', paint: '#981726',
    wheelbase: 2.653, acceleration: 5.1, braking: 9.3, speed: 37.5, voice: 'hatch', rims: 'twin',
  },
  hatch: {
    make: 'Volkswagen', model: 'Golf GTI', trim: '2023 S', base: 'hatch',
    name: 'Volkswagen Golf GTI', character: 'Hot hatch · Quick turns',
    length: 4.287, width: 1.789, height: 1.463, badge: 'GTI', paint: '#c6202c',
    wheelbase: 2.631, acceleration: 6.2, braking: 10.3, speed: 42, voice: 'hatch', rims: 'five',
  },
  saloon: {
    make: 'BMW', model: '330i', trim: '2023 Sport', base: 'saloon',
    name: 'BMW 330i', character: 'Saloon · Fast and composed',
    length: 4.709, width: 1.827, height: 1.442, badge: '330i', paint: '#164984',
    wheelbase: 2.851, acceleration: 6.6, braking: 10.6, speed: 46, voice: 'hatch', rims: 'multi',
  },
  suv: {
    make: 'Porsche', model: 'Cayenne', trim: '2023 Base', base: 'suv',
    name: 'Porsche Cayenne', character: 'SUV · Strong acceleration',
    length: 4.93, width: 1.983, height: 1.698, badge: 'P O R S C H E', paint: '#484f55',
    wheelbase: 2.895, acceleration: 7.0, braking: 10.1, speed: 45, voice: 'v6', rims: 'twin',
  },
  pickup: {
    make: 'Ford', model: 'Ranger', trim: '2023 Wildtrak', base: 'pickup',
    name: 'Ford Ranger', character: 'Pickup · Wide turns',
    length: 5.37, width: 1.918, height: 1.884, badge: 'R A N G E R', paint: '#dd641f',
    wheelbase: 3.27, acceleration: 4.7, braking: 8.6, speed: 36, voice: 'v6', rims: 'five',
  },
  van: {
    make: 'Ford', model: 'Transit Custom', trim: '2024 L2', base: 'van',
    name: 'Ford Transit Custom', character: 'Van · Long braking distance',
    length: 5.45, width: 2.032, height: 1.995, badge: 'TRANSIT', paint: '#e3e5e4',
    wheelbase: 3.5, acceleration: 3.9, braking: 7.9, speed: 33, voice: 'hatch', rims: 'steel',
  },
  f150: {
    make: 'Ford', model: 'F-150', trim: '2024 STX SuperCrew', base: 'pickup', glb: true,
    name: 'Ford F-150', character: 'Pickup · Strong pull, wide turns',
    length: 5.885, width: 2.03, height: 1.961, badge: 'F-150', paint: '#e9ebec',
    wheelbase: 3.694, acceleration: 4.9, braking: 8.3, speed: 38, voice: 'v8', rims: 'factory',
  },
  modely: {
    make: 'Tesla', model: 'Model Y', trim: '2023 Long Range', base: 'crossover', glb: true,
    name: 'Tesla Model Y', character: 'Electric SUV · Instant torque',
    length: 4.75, width: 1.92, height: 1.624, badge: 'Model Y', paint: '#f2f3f3',
    wheelbase: 2.89, acceleration: 8.1, braking: 10.5, speed: 49, voice: 'electric', rims: 'factory',
  },
  rav4: {
    make: 'Toyota', model: 'RAV4', trim: '2023 XLE Premium', base: 'suv', glb: true,
    name: 'Toyota RAV4', character: 'SUV · Light steering',
    length: 4.595, width: 1.855, height: 1.7, badge: 'RAV4', paint: '#7d8a84',
    wheelbase: 2.69, acceleration: 5, braking: 9.2, speed: 38, voice: 'hatch', rims: 'factory',
  },
  civic: {
    make: 'Honda', model: 'Civic', trim: '2024 Sport sedan', base: 'saloon', glb: true,
    name: 'Honda Civic', character: 'Sedan · Nimble in traffic',
    length: 4.674, width: 1.801, height: 1.415, badge: 'Civic', paint: '#8d9296',
    wheelbase: 2.735, acceleration: 5.8, braking: 10, speed: 42, voice: 'hatch', rims: 'factory',
  },
  silverado: {
    make: 'Chevrolet', model: 'Silverado 1500', trim: '2023 Custom Crew Cab', base: 'pickup', glb: true,
    name: 'Chevrolet Silverado 1500', character: 'Pickup · Heavy and steady',
    length: 5.885, width: 2.063, height: 1.92, badge: 'Silverado 1500', paint: '#b01c22',
    wheelbase: 3.745, acceleration: 4.5, braking: 8.1, speed: 37, voice: 'v8', rims: 'factory',
  },
  wrangler: {
    make: 'Jeep', model: 'Wrangler Unlimited', trim: '2023 Sport S', base: 'suv', glb: true,
    name: 'Jeep Wrangler Unlimited', character: 'Off-roader · Tall and rugged',
    length: 4.785, width: 1.875, height: 1.868, badge: 'Wrangler Unlimited', paint: '#5b6349',
    wheelbase: 3.008, acceleration: 5.2, braking: 8.7, speed: 36, voice: 'v6', rims: 'factory',
  },
  corvette: {
    make: 'Chevrolet', model: 'Corvette', trim: '2023 Stingray', base: 'saloon', glb: true,
    name: 'Chevrolet Corvette', character: 'Sports car · Explosive acceleration',
    length: 4.63, width: 1.933, height: 1.235, badge: 'Corvette', paint: '#c8102e',
    wheelbase: 2.723, acceleration: 10.2, braking: 12.3, speed: 64, voice: 'v8', rims: 'factory',
  },
  rogue: {
    make: 'Nissan', model: 'Rogue', trim: '2023 SV', base: 'suv', glb: true,
    name: 'Nissan Rogue', character: 'SUV · Smooth cruising',
    length: 4.648, width: 1.839, height: 1.689, badge: 'Rogue', paint: '#f0efeb',
    wheelbase: 2.705, acceleration: 5.3, braking: 9.4, speed: 39, voice: 'hatch', rims: 'factory',
  },
};

// Stable traffic variant order, starting at 8.
export const US_CARS = ['f150', 'modely', 'rav4', 'civic', 'silverado', 'wrangler', 'corvette', 'rogue'] as const;
