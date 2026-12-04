import { describe, expect, it } from 'vitest';
import { alphaBox, batchNext, batchSlots, type BatchJob } from '../src/lib/cam/batch';

const job = (id: number, p: Partial<BatchJob> = {}): BatchJob => ({ id, mounted: true, phase: 'idle', queued: false, kick: false, ...p });

describe('batch programming queue (A088)', () => {
  it('runs the cores less one, one part under 8 GB of memory, 3 at most', () => {
    expect(batchSlots(8, 16)).toBe(3);
    expect(batchSlots(4, 16)).toBe(3);
    expect(batchSlots(3, 16)).toBe(2);
    expect(batchSlots(2, 16)).toBe(1);
    expect(batchSlots(16, 4)).toBe(1);
    expect(batchSlots(undefined, undefined)).toBe(1);
  });

  it('reads parts first, in the list order, as many as slots are free', () => {
    const jobs = [job(1, { mounted: false, phase: null }), job(2, { mounted: false, phase: null }), job(3, { mounted: false, phase: null }), job(4, { mounted: false, phase: null })];
    expect(batchNext(jobs, 3)).toEqual({ read: [1, 2, 3], make: [] });
  });

  it('counts a part being read, being made, or just started as taking a slot', () => {
    const jobs = [job(1, { phase: null }), job(2, { phase: 'reading' }), job(3, { phase: 'busy' }), job(4, { queued: true }), job(5, { mounted: false, phase: null })];
    expect(batchNext(jobs, 3)).toEqual({ read: [], make: [] });
    // One just started and not yet busy still holds its slot.
    expect(batchNext([job(1, { kick: true }), job(2, { queued: true })], 1)).toEqual({ read: [], make: [] });
  });

  it('makes only queued parts that are prepared and idle; the rest wait their turn', () => {
    const jobs = [job(1, { phase: 'done' }), job(2, { queued: true }), job(3, { queued: true, phase: 'error' }), job(4, { queued: true }), job(5, { queued: true })];
    expect(batchNext(jobs, 2)).toEqual({ read: [], make: [2, 4] });
    // A slot freed (part 2 made): the next queued one starts.
    expect(batchNext([job(2, { phase: 'done' }), job(4, { phase: 'busy' }), job(5, { queued: true })], 2)).toEqual({ read: [], make: [5] });
  });

  it("cuts a part's picture to its seen pixels: faint edges left out, an empty picture has no box", () => {
    const rgba = new Uint8ClampedArray(5 * 4 * 4);
    const seen = (x: number, y: number, a = 255) => (rgba[(y * 5 + x) * 4 + 3] = a);
    seen(1, 1);
    seen(3, 2);
    seen(4, 3, 8); // barely there: not part of the part
    expect(alphaBox(rgba, 5, 4)).toEqual({ x0: 1, y0: 1, x1: 3, y1: 2 });
    expect(alphaBox(new Uint8ClampedArray(5 * 4 * 4), 5, 4)).toBeNull();
  });
});
