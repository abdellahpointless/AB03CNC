import { describe, expect, it } from 'vitest';
import { hasProgramMark, markedHeader, PROGRAM_MARK } from '../src/lib/programMark';
import { NAMES_IT } from '../vite-private-chunks';

describe("the planner's mark on its programs (the remapper keeps their tool numbers)", () => {
  it('is read on its own line, numbered or not, and the older mark too', () => {
    expect(hasProgramMark(`%\nO0001\nN1 ${PROGRAM_MARK}\nN2 G90`)).toBe(true);
    expect(hasProgramMark(`%\nO0001\n${PROGRAM_MARK}\n`)).toBe(true);
    expect(hasProgramMark('%\nO0001\nN1 (CAM AI)\n')).toBe(true);
    // Not inside another comment, not a look-alike.
    expect(hasProgramMark('%\nO0001\nN1 (PLATE 3D-MODELL)\n')).toBe(false);
    expect(hasProgramMark('%\nO0001\nN1 (DATUM DER ERSTELLUNG: 01.01.26 / BEARBEITER: X)\n')).toBe(false);
  });
});

describe('the build check that keeps the lab feature unnamed in files everyone loads (hunt F1-1)', () => {
  it('reads its escaped spellings too, never the mark or the neutral names', () => {
    for (const s of ['CAM AI', 'CAM_AI', 'CAMAI', 'CAM\\x20AI', 'CAM\\u0020AI', 'CAM\\u{20}AI', 'CAM&#32;AI', 'CAM%20AI', 'camAi', 'CamAi', 'cam_ai', 'cnc-camai-inspector', 'cam-ai']) expect(NAMES_IT.test(s), s).toBe(true);
    for (const s of ['3D-MODELL', 'LAB_RELEASES', 'cnc-lab-side-stock', 'features.lab']) expect(NAMES_IT.test(s), s).toBe(false);
  });
  it('the mark module reads the older mark without spelling it', async () => {
    const { readFileSync } = await import('node:fs');
    expect(NAMES_IT.test(readFileSync('src/lib/programMark.ts', 'utf8'))).toBe(false);
    expect(markedHeader(['CAM AI'])).toBe(true);
    expect(markedHeader(['CAM  AI', 'CAMXAI'])).toBe(false);
  });
});
