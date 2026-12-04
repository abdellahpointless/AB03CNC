import { describe, expect, it } from 'vitest';
import { catalog, roundingMills, roundingOf } from '../src/lib/cam/tools';
import type { Tool } from '../src/types';

// Hunt R2B-3 / R2B-4: a corner-rounding mill keeps its radius as written (R2.5 is no R3), and a description that is the
// shop's code itself is read too.
const mill = (description: string, diameter = 11): Tool => ({ id: description, number: 11, category: 'fraise rayon', description, diameter, length: 30 }) as Tool;
const radiusOf = (description: string, diameter = 11) => {
  const t = catalog('ALU', [mill(description, diameter)]).find((x) => x.type === 'UDM' && x.inMachine);
  return t ? roundingOf(t) : undefined;
};

describe("a corner-rounding mill's radius", () => {
  it('keeps its decimals, with a point or a comma', () => {
    expect(radiusOf('Fraise rayon R2.5')).toBe(2.5);
    expect(radiusOf('Fraise rayon R2,5')).toBe(2.5);
    expect(radiusOf('Fraise rayon R3')).toBe(3);
  });

  it("is read from the shop's code written as the description", () => {
    expect(radiusOf('UDM_11.00_030_R03_ALHS')).toBe(3);
  });

  // You (2026-12-04): the edge on a part's top is the corner-rounding mill's; the shop's Ø10 ones say no radius.
  it("none written: the shop's sizes, Ø = 2R + 6 (its Ø12 is the R3), none under Ø7", () => {
    expect(radiusOf('New Tool for T22 (Dia: 10, L: 30)', 10)).toBe(2);
    expect(radiusOf('Fraise rayon', 12)).toBe(3);
    expect(radiusOf('Fraise rayon', 6)).toBeNull();
  });

  it('is taken from every machine of Tool Inventory once a size, and only corner-rounding mills', () => {
    const a = { ...mill('New Tool for T22 (Dia: 10, L: 30)', 10), id: 'a', number: 92 };
    const b = { ...mill('New Tool for T22 (Dia: 10, L: 30)', 10), id: 'b', number: 11 };
    const c = { ...mill('Fraise rayon R3', 12), id: 'c', number: 94 };
    const endMill = { ...mill('Fraise', 10), id: 'd', category: 'fraise' } as Tool;
    expect(roundingMills([a, b, c, endMill]).map((m) => m.id)).toEqual(['b', 'c']);
  });
});
