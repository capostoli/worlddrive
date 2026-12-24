import cities from '../data/cities.json';
import { styleId } from './cityStyle';
import { GARAGE, US_CARS } from './garage';

// Some newer Lee County maps don't yet have a dedicated city style.
const florida = new Set(cities.filter(c => c.region?.includes('Florida')).map(c => c.id));
export const trafficStyle = (id: string) => florida.has(id) ? 'florida' : styleId(id);

// Relative weights in US_CARS order. The original moving fleet has weight 100.
export const US_MIX: Record<string, number[]> = {
  florida: [39, 18, 35, 23, 34, 16, 3, 32],
  'new-york': [6, 12, 19, 16, 5, 6, 1, 15],
};

// Repetition weights the factory finishes without needing another random draw.
const finishes = [
  [12,12,12,12,13,13,14,14,15,15,16,17],
  [12,12,12,12,13,13,15,15,15,17,16],
  [12,12,12,13,13,14,14,15,15,18,17,16],
  [12,12,12,13,13,14,14,15,15,19,19,16,17],
  [12,12,12,12,13,13,14,14,15,15,16,16,17],
  [12,12,13,13,14,15,15,20,20,21,17],
  [22,22,22,23,24,24,12,12,13,13],
  [25,25,25,13,13,14,14,15,15,16,17],
];

export function factoryColor(variant: number, roll: number) {
  const palette = finishes[variant - 8];
  return palette[Math.floor(roll * palette.length)];
}

export function usModel(variant: number) {
  return GARAGE[US_CARS[variant - 8]];
}

export function parkingMix(city: string) {
  const weights = US_MIX[trafficStyle(city)];
  const total = weights?.reduce((a, b) => a + b, 100) ?? 100;
  return (roll: number, bay: boolean, color: number, size: number, gap = Infinity) => {
    // Reuse the three existing rolls so positions downstream stay identical.
    let value = roll * total;
    if (weights) for (let i = 0; i < weights.length; i++) {
      value -= weights[i];
      if (value >= 0) continue;
      const scale = .99 + size * .02;
      const model = usModel(i + 8);
      const variant = model.base === 'pickup' && gap < model.length * scale ? 10 : i + 8;
      return { variant, colorIdx: factoryColor(variant, color), scale };
    }
    const r = weights ? value / 100 : roll;
    const variant = bay ? (r < .08 ? 0 : r < .36 ? 1 : r < .92 ? 2 : 3)
      : (r < .27 ? 1 : r < .55 ? 0 : r < .86 ? 2 : 3);
    return { variant, colorIdx: Math.floor(color * 10), scale: (bay ? .94 : .92) + size * .1 };
  };
}
