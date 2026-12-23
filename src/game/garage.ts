import type { BodyStyle, EngineVoice, RimStyle } from '../settings';

// Reference dimensions in metres. Performance and paint are game presets.
interface Model {
  name: string;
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
    name: 'Mazda CX-30', character: 'Crossover · Balanced steering',
    length: 4.395, width: 1.795, height: 1.579, badge: 'CX-30', paint: '#981726',
    wheelbase: 2.653, acceleration: 5.1, braking: 9.3, speed: 37.5, voice: 'hatch', rims: 'twin',
  },
  hatch: {
    name: 'Volkswagen Golf GTI', character: 'Hot hatch · Quick turns',
    length: 4.287, width: 1.789, height: 1.463, badge: 'GTI', paint: '#c6202c',
    wheelbase: 2.631, acceleration: 6.2, braking: 10.3, speed: 42, voice: 'hatch', rims: 'five',
  },
  saloon: {
    name: 'BMW 330i', character: 'Saloon · Fast and composed',
    length: 4.709, width: 1.827, height: 1.442, badge: '330i', paint: '#164984',
    wheelbase: 2.851, acceleration: 6.6, braking: 10.6, speed: 46, voice: 'hatch', rims: 'multi',
  },
  suv: {
    name: 'Porsche Cayenne', character: 'SUV · Strong acceleration',
    length: 4.93, width: 1.983, height: 1.698, badge: 'P O R S C H E', paint: '#484f55',
    wheelbase: 2.895, acceleration: 7.0, braking: 10.1, speed: 45, voice: 'v6', rims: 'twin',
  },
  pickup: {
    name: 'Ford Ranger', character: 'Pickup · Wide turns',
    length: 5.37, width: 1.918, height: 1.884, badge: 'R A N G E R', paint: '#dd641f',
    wheelbase: 3.27, acceleration: 4.7, braking: 8.6, speed: 36, voice: 'v6', rims: 'five',
  },
  van: {
    name: 'Ford Transit Custom', character: 'Van · Long braking distance',
    length: 5.45, width: 2.032, height: 1.995, badge: 'TRANSIT', paint: '#e3e5e4',
    wheelbase: 3.5, acceleration: 3.9, braking: 7.9, speed: 33, voice: 'hatch', rims: 'steel',
  },
};
