/**
 * The owner's brief's invariants I1-I6, measured on a planned program (today's planner or the full-coverage one), and
 * whether they block it (A082: every gate, at the simulation's limit). Pure: it reads the plan, its check and its model.
 *
 * I1 no gouge: no cut into the part deeper than gougeBlockMm (the exact per-move check) and no cut piece on the grid.
 * I2 no wrong-setup cutting: no shape cut by a clamping that does not face it, no atomic shape split between clampings.
 * I3 no over-depth: no tool deeper than the part's bottom plus the breakthrough (and a drill's tip), none into a cale.
 * I4 no fixture intrusion: no collision (jaws, stop, holders), no misplaced part, every clamping held.
 * I5 coverage-or-flag: every piece of stock left is inside a shape flagged with a reason (or declared: corners).
 * I6 nothing silent: no shape left with stock in it and no reason (tools outside the machine are listed to load; stand-ins carry notes).
 */
import { apply, transpose } from '../orient';
import { modelShapes, type CamCheck, type CamInput, type CamResult } from '../cam/program';
import { exactFaces } from '../cam/faces';
import { feedPoints } from '../cam/depthCheck';
import { PLANNER_DEFAULTS, type PlannerConfig } from '../plan/config';
import type { ReasonCode } from '../plan/model';

export type GateId = 'I1' | 'I2' | 'I3' | 'I4' | 'I5' | 'I6';

export interface Gate {
  pass: boolean;
  /** How many violations. */
  count: number;
  /** The worst one's size where it has one (I1: mm deep; I5: mm³ unexplained). */
  worst?: number;
  detail: string[];
}

export interface GateReport {
  gates: Record<GateId, Gate>;
  /** Any gate failed: the program is not posted (A082). */
  blocked: boolean;
  /** Every flag the plan carries, with the brief's reason code. */
  flags: { reason: ReasonCode; detail: string; mm3?: number }[];
  /** Stock left where the model has none (mm³), and of it what no reason explains. */
  residualMm3: number;
  unexplainedMm3: number;
}

/** Shapes that are cut whole by one clamping (a through one too, unless the user split it). */
const ATOMIC = new Set(['hole', 'bore', 'counterbore', 'countersink', 'taper', 'pocket', 'slot', 'groove']);

/** Shapes a profile tool also makes along their edge (named by the sides their faces look toward). */
const EDGE = new Set(['round', 'fillet', 'chamfer', 'slope']);

/** Today's notes that say why something is left, as the brief's reason codes. */
const REASON: Partial<Record<string, ReasonCode>> = {
  shapeNoReach: 'NO_DIRECTION',
  chamferIgnored: 'NO_DIRECTION',
  chamferCorner: 'NO_DIRECTION',
  undercut: 'NEEDS_SPECIAL_TOOL',
  roundLeft: 'NEEDS_SPECIAL_TOOL',
  holeShort: 'REACH',
  holeShortAt: 'REACH',
  textOff: 'OUT_OF_SCOPE',
  sideEmpty: 'NEEDS_SETUP',
  setupsShort: 'NEEDS_SETUP',
};
/** A tool the plan needs and the shop lacks: the reason it names. */
const NEED_REASON: Record<string, ReasonCode> = { narrow: 'TOOL_RADIUS', hole: 'NEEDS_SPECIAL_TOOL', holeMilled: 'NEEDS_SPECIAL_TOOL', holeSmaller: 'NEEDS_SPECIAL_TOOL', chamfer: 'NEEDS_SPECIAL_TOOL', slope: 'NEEDS_SPECIAL_TOOL', round: 'NEEDS_SPECIAL_TOOL', face: 'NEEDS_SPECIAL_TOOL' };

const gate = (detail: string[], worst?: number): Gate => ({ pass: detail.length === 0, count: detail.length, worst, detail });

export function runGates(input: CamInput, r: CamResult & { check: CamCheck }, cfg: PlannerConfig = PLANNER_DEFAULTS): GateReport {
  const tris = input.tris;
  const n = tris.length / 9;
  const shapes = modelShapes(input) ?? [];
  const made = r.check.made ?? [];
  const flags: GateReport['flags'] = [];
  for (const note of r.notes) {
    const reason = REASON[note.key];
    if (reason) flags.push({ reason, detail: `${note.key}${note.shape ? ` ${note.shape}` : ''}${note.size ? ` ${note.size}` : ''}${note.side ? ` from ${note.side}` : ''}`, mm3: note.mm3 });
  }
  for (const need of r.missing) flags.push({ reason: NEED_REASON[need.why.key] ?? 'NEEDS_SPECIAL_TOOL', detail: `${need.category} Ø${need.diameter} x ${need.minLength} for ${need.why.key}` });

  // I1: the exact per-move depth (cutInto) and the grid's cut pieces.
  const cuts = r.notes.filter((x) => x.key === 'cutInto');
  const deepest = Math.max(0, ...cuts.map((x) => x.d ?? 0));
  const i1: string[] = [
    ...cuts.filter((x) => (x.d ?? 0) > cfg.gougeBlockMm).map((x) => `clamping ${x.setup}: Ø${x.used} ${x.d} mm into the part`),
    ...r.check.pieces.filter((p) => p.kind === 'cut').map((p) => `${p.mm3.toFixed(1)} mm³ cut away the model keeps`),
  ];

  // I2 and I6 (shapes): who cut each.
  const i2: string[] = [];
  const i6: string[] = [];
  // An edge's round, fillet or chamfer and a slope are named by the sides their faces look toward; a profile tool also
  // makes them with its side, along the edge (an outline's upright corner rounds, cut from above).
  const byId = input.faces && shapes.some((f) => EDGE.has(f.kind)) ? new Map(exactFaces(input.tris, input.faces, input.brep).map((e) => [e.id, e])) : undefined;
  const along = (f: (typeof shapes)[number]): string[] =>
    !byId || !EDGE.has(f.kind)
      ? []
      : f.faces.flatMap((id) => {
          const e = byId.get(id);
          if (!e) return [];
          // A cylinder's axis; a plane's edges: the one axis its normal has nothing along.
          const k = e.kind === 'cylinder' ? [0, 1, 2].find((a) => Math.abs(Math.abs(e.n[a]) - 1) < 1e-4) : e.kind === 'plane' && [0, 1, 2].filter((a) => Math.abs(e.n[a]) < 1e-4).length === 1 ? [0, 1, 2].find((a) => Math.abs(e.n[a]) < 1e-4) : undefined;
          return k === undefined ? [] : [`${'XYZ'[k]}+`, `${'XYZ'[k]}-`];
        });
  shapes.forEach((f, i) => {
    const by = made[i] ?? [];
    const sides = by.map((k) => r.setups[k]?.side).filter((s): s is string => !!s);
    const reach = new Set([...f.from, ...along(f)]);
    const wrong = sides.filter((s) => f.from.length > 0 && !reach.has(s));
    if (wrong.length) i2.push(`${f.kind} #${i} cut from ${wrong.join(', ')}, reached from ${f.from.join(' ') || 'none'}`);
    if (ATOMIC.has(f.kind) && new Set(sides).size > 1 && !input.splitShapes?.includes(i)) i2.push(`${f.kind} #${i} split between ${[...new Set(sides)].join(' and ')}`);
  });
  // I6: a shape left with stock in it and no reason for it (the planner names every shape it leaves stock in, shapeLeft,
  // but with no reason code). Which clamping made a shape is not asked: the final check's attribution can miss a
  // shape that was made, and a shape not made always has stock left.
  for (const x of r.notes)
    if (x.key === 'shapeLeft' && x.i !== undefined && !input.ignoreShapes?.includes(x.i)) i6.push(`${shapes[x.i]?.kind ?? x.shape} #${x.i}: ${x.mm3 ?? 0} mm³ left, no reason given`);
  // A tool outside the machine is no substitution: the page lists it to load. A stand-in of another Ø than the hole's
  // carries its own note (temporaryTool, holeSmaller).

  // I3: no tool deeper than the part's bottom in its clamping plus the breakthrough (a drill: its tip too).
  const c = [0, 1, 2].map((k) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let t = k; t < tris.length; t += 3) [lo, hi] = [Math.min(lo, tris[t]), Math.max(hi, tris[t])];
    return (lo + hi) / 2;
  });
  const i3: string[] = [];
  for (const s of r.setups) {
    let bottom = Infinity;
    for (let v = 0; v < n * 3; v++) bottom = Math.min(bottom, s.R[6] * (tris[v * 3] - c[0]) + s.R[7] * (tris[v * 3 + 1] - c[1]) + s.R[8] * (tris[v * 3 + 2] - c[2]) + s.t[2]);
    for (const o of s.ops) {
      let low = Infinity;
      feedPoints(o.lines, (_x, _y, z) => (low = Math.min(low, z)));
      const tip = o.purpose === 'drill' || o.purpose === 'pinHoles' ? 0.3 * o.tool.diameter : 0;
      if (low < bottom - cfg.breakthroughMm - tip - 0.01) i3.push(`clamping ${s.side}: ${o.purpose} Ø${o.tool.diameter} to ${(bottom - low).toFixed(2)} mm under the part`);
    }
  }
  if (r.check.cales) i3.push(`${r.check.cales} tool move(s) into a cale under the part`);
  for (const x of r.notes) if (x.key === 'floorHit') i3.push(`clamping ${x.setup ?? '?'}: a tool down to the parallels`);

  // I4: the vise, the stop, the holders.
  const i4: string[] = [];
  if (r.check.collisions) i4.push(`${r.check.collisions} collision(s) (jaws, stop, holders, rapids)`);
  if (r.check.misplaced) i4.push(`${r.check.misplaced} clamping(s) misplaced`);
  for (const s of r.setups) if (!s.physics.ok) i4.push(`clamping ${s.side} not held`);

  // I5: every piece left inside a shape flagged with a reason.
  const left = r.check.pieces.filter((p) => p.kind === 'left');
  const residualMm3 = left.reduce((t, p) => t + p.mm3, 0);
  const reasoned = new Set(r.notes.filter((x) => x.i !== undefined && REASON[x.key]).map((x) => x.i!));
  const i5: string[] = [];
  let unexplainedMm3 = 0;
  if (left.length) {
    const boxes = shapeBoxes(input, shapes);
    const Rt = r.pose ? transpose(r.pose.R) : null;
    for (const p of left) {
      let owner = -1;
      if (Rt && r.pose) {
        const pose = r.pose;
        const cs = [0, 1, 2, 3, 4, 5, 6, 7].map((b) => apply(Rt, [0, 1, 2].map((k) => ((b >> k) & 1 ? p.max[k] : p.min[k]) - pose.t[k]) as [number, number, number]));
        const lo = [0, 1, 2].map((k) => Math.min(...cs.map((q) => q[k])));
        const hi = [0, 1, 2].map((k) => Math.max(...cs.map((q) => q[k])));
        let most = 0;
        boxes.forEach((b, i) => {
          if (!b) return;
          const v = [0, 1, 2].reduce((t, k) => t * Math.max(0, Math.min(hi[k], b.hi[k]) - Math.max(lo[k], b.lo[k])), 1);
          if (v > most) [owner, most] = [i, v];
        });
      }
      const ok = owner >= 0 && (reasoned.has(owner) || input.ignoreShapes?.includes(owner));
      if (!ok) {
        unexplainedMm3 += p.mm3;
        i5.push(`${p.mm3.toFixed(1)} mm³ left ${owner >= 0 ? `in ${shapes[owner].kind} #${owner}, no reason given` : 'outside every shape'}`);
      }
    }
  }

  const gates: Record<GateId, Gate> = {
    I1: gate(i1, deepest),
    I2: gate(i2),
    I3: gate(i3),
    I4: gate(i4),
    I5: gate(i5, unexplainedMm3),
    I6: gate(i6),
  };
  return { gates, blocked: Object.values(gates).some((g) => !g.pass), flags, residualMm3, unexplainedMm3 };
}

/** Each shape's box in the model's frame, from its faces' triangles. */
function shapeBoxes(input: CamInput, shapes: ReturnType<typeof modelShapes> & object): ({ lo: number[]; hi: number[] } | null)[] {
  const faces = input.faces;
  if (!faces) return shapes.map(() => null);
  const byFace = new Map<number, number[]>();
  faces.forEach((f, t) => (byFace.get(f) ?? byFace.set(f, []).get(f)!).push(t));
  return shapes.map((f) => {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const id of f.faces)
      for (const t of byFace.get(id) ?? [])
        for (let v = 0; v < 9; v++) {
          lo[v % 3] = Math.min(lo[v % 3], input.tris[t * 9 + v]);
          hi[v % 3] = Math.max(hi[v % 3], input.tris[t * 9 + v]);
        }
    return lo[0] <= hi[0] ? { lo, hi } : null;
  });
}
