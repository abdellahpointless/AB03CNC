import { describe, expect, it } from 'vitest';
import { analyzeGCode } from '../src/lib/gcodeProcessor';
import { defaultToolbox } from '../src/lib/defaultTools';

// Hunt R3B: a later clamping's shift ('G52 X-25. Y30. Z-9.') is no cut: the face mill after it goes 0.5 mm deep, not 9.
describe("the remapper's depth for a tool", () => {
  it('reads the cuts, not a shift or a machine-coordinate line', () => {
    const src = ['%', 'O1', 'N1 T3 M6', 'N2 (MESSERKOPF / MK_40.00_030_000_AL)', 'N3 G53 G49 Z0', 'N4 G52 X-25. Y30. Z-9.', 'N5 G00 G43 H3 Z50.', 'N6 G01 Z-.5 F800.', 'N7 G01 X40.', 'N8 G53 G49 Z0', 'N9 M30', '%'].join('\n');
    const a = analyzeGCode(src, defaultToolbox['HAAS-1']!, 'HAAS-1');
    expect(a.blocks[0].minZDepth).toBe(-0.5);
  });
});
