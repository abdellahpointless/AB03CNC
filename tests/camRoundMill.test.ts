import { describe, expect, it } from 'vitest';
import { catalog, roundingOf } from '../src/lib/cam/tools';
import type { Tool } from '../src/types';

// Hunt R2B-3 / R2B-4: a corner-rounding mill keeps its radius as written (R2.5 is no R3), and a description that is the
// shop's code itself is read too.
const mill = (description: string): Tool => ({ id: description, number: 11, category: 'fraise rayon', description, diameter: 11, length: 30 }) as Tool;
const radiusOf = (description: string) => {
  const t = catalog('ALU', [mill(description)]).find((x) => x.type === 'UDM' && x.inMachine);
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

  it('is none when the description gives none', () => {
    expect(radiusOf('Fraise rayon')).toBeNull();
  });
});
