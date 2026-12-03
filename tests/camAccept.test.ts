import { describe, expect, it } from 'vitest';
import { badToolNumber, passed, safe } from '../src/components/CamAiResult';
import type { CamSummary } from '../src/lib/cam/cam.worker';
import { heldByHand } from '../src/lib/cam/held';

// You (2026-11-27): a tool changed by hand to another Ø may leave the part bigger, so the vise holds it off where a
// later clamping's zero assumes ("misplaced"). The operator knows why: their tick accepts it. Nothing that hits is.
const base = { collisions: 0, cales: 0, misplaced: 0, match: 1, sized: true, gouge: 0, notes: [], setups: [{ physics: { ok: true }, ops: [{ unsafe: false }] }] } as unknown as CamSummary;

describe('a part changed by hand, accepted as it is', () => {
  it('passes with the tick when the vise holds it off its zero, never without', () => {
    const off = { ...base, misplaced: 1, match: 0.97 } as CamSummary;
    expect(safe(off)).toBe(false);
    expect(passed(off)).toBe(false);
    expect(passed(off, true)).toBe(true);
  });
  it('never passes what hits the machine or the vise, tick or not', () => {
    for (const bad of [{ collisions: 1 }, { cales: 1 }]) expect(passed({ ...base, ...bad, misplaced: 1 } as CamSummary, true)).toBe(false);
  });
  it('never passes a tool moved before the one it follows, tick or not (its cutting data as made)', () => {
    const moved = { ...base, setups: [{ physics: { ok: true }, ops: [{ unsafe: false, orderLocked: 9 }] }] } as unknown as CamSummary;
    expect(passed(moved, true)).toBe(false);
  });
  it('passes as before without changes', () => {
    expect(passed(base)).toBe(true);
    expect(passed({ ...base, match: 0.97 } as CamSummary)).toBe(false);
  });
});

// You (2026-12-03, A094): a part the vise check refuses stayed locked even after the operator set its hold by hand. A
// clamping set by hand is theirs to judge: the hold verdict on it no longer locks the program. What hits still does.
describe('a clamping held as set by hand', () => {
  const unheld = (byHand: boolean, more: object = {}) =>
    ({ ...base, ...more, setups: [{ physics: { ok: true }, ops: [{ unsafe: false }] }, { physics: { ok: false }, ...(byHand ? { byHand: true } : {}), ops: [{ unsafe: false }] }] }) as unknown as CamSummary;
  it('locks while the hold is CAM AI\'s own, and passes once the operator set that clamping by hand', () => {
    expect(passed(unheld(false))).toBe(false);
    expect(passed(unheld(true))).toBe(true);
  });
  it('drops the other first side suggested for a clamping set by hand, and keeps it for any other clamping', () => {
    expect(passed(unheld(true, { notes: [{ key: 'holdOther', setup: 2, side: 'Z+' }] }))).toBe(true);
    expect(passed(unheld(true, { notes: [{ key: 'holdOther', setup: 1, side: 'Z+' }] }))).toBe(false);
    expect(passed(unheld(false, { notes: [{ key: 'holdOther', setup: 2, side: 'Z+' }] }))).toBe(false);
  });
  it('never passes what hits the machine, a hold asked for that was refused, or a part unlike the model', () => {
    for (const bad of [{ collisions: 1 }, { cales: 1 }, { misplaced: 1 }, { match: 0.97 }, { notes: [{ key: 'clampRefused', setup: 2, cale: 30 }] }, { notes: [{ key: 'jawRefused', setup: 2, cale: 5 }] }, { notes: [{ key: 'floorHit', setup: 2 }] }])
      expect(passed(unheld(true, bad))).toBe(false);
  });
  it('knows a clamping set by hand from any of its hold choices in the request, and only that clamping', () => {
    expect(heldByHand({}, 1)).toBe(false);
    expect(heldByHand({ clamps: [null, 40] }, 1)).toBe(true);
    expect(heldByHand({ clamps: [null, 40] }, 0)).toBe(false);
    expect(heldByHand({ clamps: [0] }, 0)).toBe(true); // 0: on the table, a choice too
    for (const input of [{ jawRests: [null, 3] }, { steps: [null, 5] }, { stops: [null, 12] }, { spacersY: [null, 15] }, { spacersYp: [null, 15] }, { turns: [null, { quarter: 1 as const }] }, { frames: [null, [1, 0, 0, 0, 1, 0, 0, 0, 1]] }])
      expect(heldByHand(input as Parameters<typeof heldByHand>[0], 1)).toBe(true);
  });
});

// The hole rules (2026-11-27) are the VF-4's: a Haas takes T and H 1-200 only, so Download refuses others there. A FANUC
// keeps its own 6-digit tool numbers (the shop's pointeurs): never refused for them.
describe('tool numbers a machine takes', () => {
  const withTool = (n: number) => ({ ...base, setups: [{ physics: { ok: true }, ops: [{ unsafe: false, tool: 5 }, { unsafe: false, tool: n }] }] }) as unknown as CamSummary;
  it('refuses a number outside 1-200 on a Haas, never on a FANUC', () => {
    expect(badToolNumber(withTool(1000038), 'HAAS')).toBe(1000038);
    expect(badToolNumber(withTool(0), 'HAAS')).toBe(0);
    expect(badToolNumber(withTool(200), 'HAAS')).toBeUndefined();
    expect(badToolNumber(withTool(250550), 'FANUC')).toBeUndefined();
    expect(badToolNumber(withTool(250550), undefined)).toBeUndefined();
  });
});
