/*
 * Batch programming's queue (the owner, 2026-12-02, A088): every part uploaded is read, then made once prepared and
 * started, as many at a time as the computer takes; the others wait their turn in the list's order.
 */

/** Where a batch part is: its model being read (or failed to), prepared and not made, being made, made. */
export type BatchPhase = 'reading' | 'error' | 'idle' | 'busy' | 'done';

/** How many at once: the cores less one, one under 8 GB of memory, else 3 at most (each plan takes 1-2 GB). */
export function batchSlots(cores: number | undefined, memoryGb: number | undefined): number {
  return Math.max(1, Math.min((memoryGb ?? 8) < 8 ? 1 : 3, (cores || 2) - 1));
}

/**
 * A part as the queue sees it. mounted: its workspace is open (reading it began); phase: as its workspace last said
 * (null: not said yet); queued: started and waiting its turn; kick: just started, its workspace not yet saying so.
 */
export type BatchJob = { id: number; mounted: boolean; phase: BatchPhase | null; queued: boolean; kick: boolean };

/** The parts to read and to make now: as many as slots are free, reading first (preparing a part waits on it). */
export function batchNext(jobs: BatchJob[], slots: number): { read: number[]; make: number[] } {
  const running = jobs.filter((j) => j.kick || j.phase === 'busy' || (j.mounted && (j.phase === null || j.phase === 'reading'))).length;
  let free = Math.max(0, slots - running);
  const read = jobs.filter((j) => !j.mounted).slice(0, free).map((j) => j.id);
  free -= read.length;
  const make = jobs.filter((j) => j.mounted && j.queued && !j.kick && j.phase === 'idle').slice(0, free).map((j) => j.id);
  return { read, make };
}

/**
 * The smallest box around a picture's seen pixels (alpha over 8) in an RGBA buffer w x h; null when nothing is seen. The
 * batch list cuts a part's picture to it (you, 2026-12-04: "make sure the user can see the part well").
 */
export function alphaBox(rgba: ArrayLike<number>, w: number, h: number): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (rgba[(y * w + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}
