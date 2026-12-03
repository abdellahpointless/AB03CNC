import { readMesh } from '../model';
import type { ModelError } from '../modelLimits';
import { parseToolpath, speedsFor } from '../toolpath';
import { partLessonOf } from '../lessons';
import { JAW } from './clamp';
import { camProgram, editProgram, forgetPlans, goodPlan, gougeOf, holdTries, opSegments, shapeEditsOf, withHold, type CamInput, type LiveEvent, type Purpose, type Zone } from './program';
import { rememberCarves } from '../stockSim';
import type { OpEdit } from './opEdit';
import { partsShown } from './opParts';
import type { CamNote, Coolant, Need } from './tools';
import type { Contact, SetupCheck } from './physics';
import { layouts, type Layout } from './layouts';
import { recognize, type Shape } from './shapes';
import { exactFaces, faceEdges } from './faces';
import { chamferCorners } from './chamferCorners';
import { toolFor, type ToolNeed } from './shapeTool';
import { recognizeFaces, shapeEditable, shapeSize, shapeStack, type Feature, type FeatureKind } from './recognize';
import { bounds } from './geom';
import { meshBrep, type Brep } from '../plan/stepBrep';
import { pdfInfo } from '../pdfTitle';
import { partTypeOf, type PartType } from './partType';
import { heldByHand } from './held';

/*
 * CAM AI away from the screen (a part takes from seconds to a few minutes):
 *   { type: 'prepare', model } -> { type: 'step', step } ..., then { type: 'prepared', title, sap, partType, size, layouts, tris, shapes, features, faceOf, corners }
 *     (the model read, the name and family from its PDF, the ways it can lie in the vise), or
 *   CamRequest -> { type: 'progress', done, of } ..., then { type: 'done', result, lesson }
 *   or { type: 'error', error }.
 * lesson: the part record (lib/lessons) of the program made, for the learning records.
 */

/** sendPlan: the plan made is posted too ('kept', before 'done'): batch programming frees this worker and restores it later. */
export type CamRequest = Omit<CamInput, 'tris' | 'live'> & { model: { name: string; bytes: Uint8Array }; sendPlan?: true };
export type PrepareRequest = { type: 'prepare'; model: { name: string; bytes: Uint8Array } };
/** The last program made, its operations changed by hand (by operation key): answered with 'edited'. */
/** toolDb: the shop's tool database as it is now (a tool added since the make can be swapped in). */
/** order: each clamping's operation keys in the operator's order, by its side (editProgram, reorderOps). */
export type EditRequest = { type: 'edit'; edits: Record<string, OpEdit>; order?: Record<string, string[]>; toolDb?: CamRequest['toolDb'] };
/** The plan of a program shown again (a make again stopped: the worker that held it was stopped with it). */
export type RestoreRequest = { type: 'restore'; plan: Plan };
export type Plan = { input: CamInput; r: ReturnType<typeof camProgram> };
/** One side for the hold suggestion, planned by a helper worker (the page runs several side by side): answered with 'held'. */
export type TryRequest = { type: 'try'; model: { name: string; bytes: Uint8Array }; input: Omit<CamInput, 'tris' | 'faces' | 'brep' | 'live'> };
/** The page's answer to 'tries': each side's plan good, bad, or not planned (null: a side before it was good). */
export type TriedRequest = { type: 'tried'; good: (boolean | null)[] };

export interface Prepared {
  /** From the PDF's title block (null for an STL or no title). */
  title: string | null;
  sap: string | null;
  partType: PartType | null;
  /** The model's size along its own X, Y, Z (mm). */
  size: number[];
  /** Best first (layouts.ts). */
  layouts: Layout[];
  /** The model's triangles, for the views of each layout. */
  tris: Float32Array;
  /** What the part is made of, named (shapes.ts; an STL's or a PDF's: a STEP model's are `features`). */
  shapes: Shape[];
  /** A STEP model's shapes (recognize.ts), in the planner's order: CamNote.i is an index here. */
  features: ShapeRow[] | null;
  /** A STEP model's exact face of each triangle (-1: none), to show a shape's faces. */
  faceOf: Int32Array | null;
  /** A STEP model's chamfer corners no tool makes as drawn (chamferCorners.ts): the page warns of them. */
  corners: { i: number; faces: number[] }[];
}

/** A STEP model's shape as the page lists it. */
export interface ShapeRow {
  kind: FeatureKind;
  /** Its sizes (recognize.ts: shapeSize). */
  size: string;
  /** The sides a straight tool reaches all of it from (none: a hole at an angle, an undercut). */
  from: string[];
  through: boolean;
  /** Alike edges counted in it (a chamfer round four edges). */
  count: number;
  /** Its exact faces (faceOf's ids). */
  faces: number[];
  /** The operator may ignore it or move it to another clamping (recognize.ts: shapeEditable, its whole line too). */
  editable: boolean;
  /** A hole's line (recognize.ts: shapeStack, this one too): ignored or moved together. */
  stack: number[];
  /** The tool it needs, from its sizes (shapeTool.ts): the shape picker says it. */
  tool: ToolNeed;
}

/** What the page shows of the result (the program and its proof, without the paths). */
export interface CamSummary {
  code: string;
  match: number;
  /** The page's (never the worker's): shapes the last make with no operation removed cut whole that keep material now. */
  lost?: number;
  /** Moved by hand (X, Y, Z, deeper): the check sees no cut into the part under about 1 mm, so never 'like the model' alone. */
  blind?: boolean;
  /** The page's too (2026-12-03): a drill put in by hand drills its holes at its own Ø, not the drawn one: under about
   * half a mm the check does not see it, so never 'like the model' alone either. */
  offSize?: boolean;
  minutes: number;
  toolChanges: number;
  collisions: number;
  /** Of them, tools or holders into the X stop below the jaw tops (the toolpath viewer does not mark these). */
  stops: number;
  cales: number;
  /** Clampings where the vise would hold the part off where the program puts it (CamCheck.misplaced). */
  misplaced: number;
  /** The simulated part has the model's size (CamCheck.sized): else stock stands out of it. */
  sized: boolean;
  /** The largest piece cut out of the part that the model keeps (mm³): a gouge. */
  gouge: number;
  /** Where the finished part differs from the model (the program's check, with the pose it was planned in; part frame): left more material, cut missing. */
  pieces: { kind: 'left' | 'cut'; mm3: number; min: number[]; max: number[] }[];
  /** A STEP model's shapes (Prepared.features, in order): the clampings (0, 1, ...) that cut each; null: not a STEP model. */
  made: number[][] | null;
  size: number[];
  raw: number[];
  /** Where the blank was planned (model frame, centred on its box). */
  blank: { lo: number[]; hi: number[] };
  missing: Need[];
  notes: CamNote[];
  setups: {
    side: string;
    /** Its frame (machine = R · part + t): a hand move is carried to a new program only where it is the same. */
    R: number[];
    /** With R: the part (centred on its box) in this clamping's frame, its top at Z0. */
    t: number[];
    notes: string[];
    /** The part as held (setup frame: x0, y0, x1, y1; X along the jaws) and where the vise touches it. */
    box: [number, number, number, number];
    contact: Contact | null;
    /** Jaw grip (mm) and what the vise does to the part (clamp force, pressure, issues). */
    grip: number;
    physics: SetupCheck;
    /** You (2026-12-03, A094): held as the operator set it by hand (its parallels, jaw rest, step, stop, spacers or turn): the
     * vise check's verdict on it is theirs to overrule, and no longer locks the program (CamAiResult: held). */
    byHand?: true;
    /** Its parallels (mm), the ones the designer may choose here, and CAM AI's own when the designer's are used. */
    cale: number;
    cales: number[];
    own?: number;
    /** Resting on the jaw tops by the face this deep under Z0 (no parallels). */
    onJaw?: number;
    /** The faces it could rest on the jaw tops by here, and how high each holds it (as the parallels' height would). */
    jaws: { depth: number; cale: number }[];
    /** Resting on the parallels by a step this deep under Z0 ("UNTERLAGE IN EP"), and the steps it could rest by here. */
    step?: number;
    steps: { depth: number; cale: number }[];
    /** The faces a rest picked on the part may be (depth under Z0): the jaw-top faces and those wider across X only. */
    stepLedges?: number[];
    /** learned: cutting data from the shop's templates or programs (false: a careful default). */
    ops: {
      /** The operation's name in the program (CamInput.skip removes by it). */
      key: string;
      name: string;
      /** Its time in the program: the tool change, the moves at their feed and rapid (s). */
      seconds: number;
      purpose: Purpose;
      tool: number;
      diameter: number;
      length: number;
      code: string;
      type: string;
      inMachine: boolean;
      learned: boolean;
      /** Cutting values as programmed (rpm, mm/min, mm), its coolant, the deepest it goes (Z, setup frame). */
      s: number;
      f: number;
      ae: number;
      ap: number;
      coolant: Coolant;
      zMin: number;
      /** Its lines in short (a hash): two that match are the same cut. */
      sig: string;
      /** The operator's values are more than the tool takes. */
      unsafe: boolean;
      /** Cut with the tool database's fast conditions (the Fast button). */
      fast?: boolean;
      /** Moved before this tool (its T), which it was made to follow: locked until moved back. */
      orderLocked?: number;
      /** A drill's holes not of its own Ø: the Ø drawn and the drill's (mm), said in yellow on its tool. */
      sizes?: { d: number; used: number }[];
      /**
       * You (2026-12-03): its toolpaths as made, where it has more than one (opParts.ts), in their order: each one's X/Y
       * box (x0, y0, x1, y1) and Z range as made (setup frame), its time now (s), and where its moves are in `code` now
       * (the first and last line, from 0, of each stretch; none: deleted by hand). Absent: one toolpath, or not told
       * apart for certain (then none is offered).
       */
      parts?: { box: number[]; z: number[]; seconds: number; lines: [number, number][] }[];
    }[];
    /** Where precision matters (setup frame): the contour, thin walls, engraving. */
    zones: Zone[];
  }[];
}

export type CamMessage =
  | ({ type: 'prepared' } & Prepared)
  /** Reading a model: the step it is at (the page's loading screen), the shapes found once found. */
  | { type: 'step'; step: 'model' | 'shapes' | 'layouts'; shapes?: number }
  | { type: 'progress'; done: number; of: number }
  | { type: 'live'; e: LiveEvent }
  | { type: 'done'; result: CamSummary; lesson: unknown }
  | { type: 'edited'; result: CamSummary }
  | { type: 'error'; error: ModelError | 'failed' | 'thinBlank' }
  /** The plan of the program shown, as a make again begins on this worker: the page keeps it in case that make is stopped. */
  | { type: 'plan'; plan: Plan }
  /** The plan just made, when the make asked for it (sendPlan): the page keeps it to check changes by hand on a new worker. */
  | { type: 'kept'; plan: Plan }
  /** The sides to plan for the hold suggestion (in order), those not known yet: the page plans them side by side ('tried'). */
  | { type: 'tries'; tries: TryRequest['input'][]; known: (boolean | undefined)[] }
  /** A helper's side planned: whether it holds every clamping in the vise (null: it could not be planned there). */
  | { type: 'held'; good: boolean | null };

const post = (m: CamMessage) => postMessage(m);

/** The last program made here, for edits by hand (you, Beta 2: items 10 and 11). */
let last: Plan | null = null;

// This worker stays between makes of one part: a make again reuses what the clampings before the one changed cut.
rememberCarves(true);
/** Each side planned for the hold suggestion, by what it was planned from (the same part): good or not. */
const held = new Map<string, boolean>();
const triedKey = (q: TryRequest['input']) => JSON.stringify(q);
/** A make waiting for the page's tries ('tried'). */
let waiting: ((good: (boolean | null)[]) => void) | null = null;
/** The first side that holds, in order, once every one before it is known not to: its index; -1: none; undefined: not known yet. */
function firstHeld(good: (boolean | null | undefined)[]): number | undefined {
  for (let i = 0; i < good.length; i++) {
    if (good[i] === true) return i;
    if (good[i] !== false) return undefined;
  }
  return -1;
}

/** The last model read, read once: the same file again is the same model (and its shapes' order). */
type Mesh = Awaited<ReturnType<typeof readMesh>>;
/** A model as read, with a STEP file's exact B-rep when it matches the mesh (exact faces: faces.ts). */
type Read = Exclude<Mesh, { error: unknown }> & { brep?: Brep };
let read: { bytes: Uint8Array; mesh: Read | { error: ModelError } } | null = null;
async function meshOf(bytes: Uint8Array): Promise<Read | { error: ModelError }> {
  if (read && read.bytes.length === bytes.length && read.bytes.every((b, i) => b === bytes[i])) return read.mesh;
  // Another part: nothing kept for the last one will be asked again.
  forgetPlans();
  last = null;
  held.clear();
  rememberCarves(true);
  const mesh = await readMesh(bytes);
  read = { bytes: bytes.slice(), mesh: 'error' in mesh || !mesh.faces ? mesh : { ...mesh, brep: meshBrep(bytes, mesh.tris, mesh.faces) } };
  return read.mesh;
}

self.onmessage = async (e: MessageEvent<CamRequest | PrepareRequest | EditRequest | RestoreRequest | TryRequest | TriedRequest>) => {
  if ('type' in e.data && e.data.type === 'prepare') return prepare(e.data.model);
  if ('type' in e.data && e.data.type === 'try') {
    // A helper: one side planned, as camProgram plans it in turn (holdTries); stopped after, so it keeps no snapshots.
    try {
      const mesh = await meshOf(e.data.model.bytes);
      rememberCarves(false);
      if ('error' in mesh) return post({ type: 'held', good: null });
      return post({ type: 'held', good: goodPlan(camProgram({ ...e.data.input, tris: mesh.tris, faces: mesh.faces, brep: mesh.brep })) });
    } catch {
      // Out of memory, say: the main worker plans this side itself.
      return post({ type: 'held', good: null });
    }
  }
  if ('type' in e.data && e.data.type === 'tried') {
    const done = waiting;
    waiting = null;
    return done?.(e.data.good);
  }
  if ('type' in e.data && e.data.type === 'restore') {
    last = e.data.plan;
    return;
  }
  if ('type' in e.data && e.data.type === 'edit') {
    if (!last) return post({ type: 'error', error: 'failed' });
    try {
      // Always from the program as made: the edits are the whole set the page has now.
      const r = editProgram(e.data.toolDb ? { ...last.input, toolDb: e.data.toolDb } : last.input, last.r, e.data.edits, e.data.order);
      return post({ type: 'edited', result: summaryOf(r, last.input, { made: last.r, edits: e.data.edits }) });
    } catch (err) {
      console.error(err);
      return post({ type: 'error', error: 'failed' });
    }
  }
  const { model, sendPlan, ...input } = e.data as CamRequest;
  // The plan of the program shown, first thing: the page keeps it in case this make is stopped.
  if (last) post({ type: 'plan', plan: last });
  try {
    // A STEP model's exact faces too (faces.ts): its holes are taken from them.
    const mesh = await meshOf(model.bytes);
    if ('error' in mesh) return post({ type: 'error', error: mesh.error });
    const { tris, faces, brep } = mesh;
    post({ type: 'progress', done: 0, of: 3 });
    // The operator's shape edits as the planner takes them (shapeEditsOf), kept so for hand edits' checks too.
    const asked = shapeEditsOf({ ...input, tris, faces, brep });
    const made = camProgram({ ...asked, noSuggest: true, live: (ev) => post({ type: 'live', e: ev }) }, (done, of) => post({ type: 'progress', done, of }));
    // The hold suggestion (camProgram does it in turn): the sides not planned before for this part, side by side by the page.
    const tries = holdTries(asked, made);
    let r = made;
    if (tries) {
      const asks = tries.inputs.map(({ tris: _t, faces: _f, brep: _b, live: _l, ...q }) => q);
      const known = asks.map((q) => held.get(triedKey(q)));
      let k = firstHeld(known);
      if (k === undefined) {
        post({ type: 'tries', tries: asks, known });
        const good = await new Promise<(boolean | null)[]>((done) => (waiting = done));
        good.forEach((g, i) => g !== null && held.set(triedKey(asks[i]), g));
        const all = good.map((g, i) => g ?? known[i]);
        // A side no helper could plan (it failed to load, ran out of memory): planned here, in turn, as camProgram does.
        k = -1;
        for (let i = 0; i < all.length && k < 0; i++) {
          if (all[i] === undefined) {
            try {
              all[i] = goodPlan(camProgram(tries.inputs[i]));
              held.set(triedKey(asks[i]), all[i]!);
            } catch {
              all[i] = false;
            }
          }
          if (all[i]) k = i;
        }
      }
      if (k >= 0) r = withHold(made, tries.weak, tries.sides[k]);
    }
    const tp = parseToolpath(r.code, input.speeds ?? speedsFor(input.brand));
    const lesson = await partLessonOf({ code: r.code, tp, model, match: r.check.match, pieces: r.check.pieces, brand: input.brand, source: 'cam' }).catch(() => null);
    // Kept for edits by hand (editProgram): the plan and what it was made from.
    last = { input: asked, r };
    if (sendPlan) post({ type: 'kept', plan: last });
    post({ type: 'done', lesson, result: summaryOf(r, input) });
  } catch (err) {
    console.error(err);
    // The blank too thin under the part for the 0.5 mm method: said as such (a thicker blank), never a plain failure.
    post({ type: 'error', error: /^thinBlank/.test((err as Error).message) ? 'thinBlank' : 'failed' });
  }
};

/**
 * Each operation's time in its program: its moves (the program writes an operation as one run of
 * moves under its "(TOOLPATH name)" line) and the tool change that starts it; and which moves they are (from..to).
 * Key: setup|operation.
 */
function opSeconds(tp: ReturnType<typeof parseToolpath>, code: string, setups: { ops: { name: string; tool: { number: number; code: string } }[] }[], toolChange: number): Map<string, { seconds: number; from: number; to: number }> {
  // A run is a TOOLPATH section: two of one name in a row (the same tool's two operations joined) are two (hunt R2A-10).
  const starts = code.split('\n').flatMap((l, i) => (/\(TOOLPATH\b/i.test(l) ? [i] : []));
  const runs: { setup: number; op: string; seconds: number; section: number; from: number; to: number }[] = [];
  let section = 0;
  for (const [n, m] of tp.moves.entries()) {
    while (section < starts.length && starts[section] <= m.line) section++;
    const last = runs[runs.length - 1];
    if (last && last.setup === m.setup && last.op === (m.op ?? '') && last.section === section) [last.seconds, last.to] = [last.seconds + m.seconds, n];
    else runs.push({ setup: m.setup, op: m.op ?? '', seconds: m.seconds, section, from: n, to: n });
  }
  const out = new Map<string, { seconds: number; from: number; to: number }>();
  setups.forEach((s, i) => {
    let at = 0;
    s.ops.forEach((o, k) => {
      const j = runs.findIndex((r, n) => n >= at && r.setup === i && r.op === o.name);
      if (j < 0) return;
      at = j + 1;
      // Joined to the same tool's operation before it: no tool change of its own.
      const prev = s.ops[k - 1]?.tool;
      const joined = prev && prev.number === o.tool.number && prev.code === o.tool.code;
      out.set(`${i}|${k}`, { seconds: Math.round(runs[j].seconds + (joined ? 0 : toolChange)), from: runs[j].from, to: runs[j].to });
    });
  });
  return out;
}

/** FNV-1a of the lines, in hex. */
function sigOf(lines: string[]): string {
  let h = 0x811c9dc5;
  for (const l of lines) {
    for (let i = 0; i < l.length; i++) h = Math.imul(h ^ l.charCodeAt(i), 0x01000193);
    h = Math.imul(h ^ 10, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

/** The lowest Z an operation's cuts reach (its setup frame, Z0 the top). */
function deepest(lines: string[]): number {
  const seg = opSegments(lines);
  let z = 0;
  for (let i = 2; i < seg.length; i += 3) z = Math.min(z, seg[i]);
  return Math.round(z * 100) / 100;
}

async function prepare(model: { name: string; bytes: Uint8Array }) {
  try {
    post({ type: 'step', step: 'model' });
    const mesh = await meshOf(model.bytes);
    if ('error' in mesh) return post({ type: 'error', error: mesh.error });
    const { tris, faces, brep } = mesh;
    // A STEP model's shapes as the planner finds them (the same model read the same way: the same order).
    let features: ShapeRow[] | null = null;
    let corners: Prepared['corners'] = [];
    // The shapes, for the ways it can lie too (a counterbored through hole's face first).
    let all: Feature[] | undefined;
    try {
      if (faces) {
        post({ type: 'step', step: 'shapes' });
        const exact = exactFaces(tris, faces, brep);
        const found = (all = recognizeFaces(tris, faces, exact).features);
        corners = chamferCorners(exact, faceEdges(tris, faces), found);
        const box = bounds(tris);
        features = found.map((f, i) => {
          const stack = shapeStack(found, i);
          return { kind: f.kind, size: shapeSize(f), from: f.from, through: !!f.through, count: f.count ?? 1, faces: f.faces, editable: stack.every((j) => shapeEditable(found[j], box)), stack, tool: toolFor(f) };
        });
      }
    } catch (err) {
      console.error(err);
    }
    post({ type: 'step', step: 'layouts', shapes: features?.length });
    const faceOf = features && faces ? new Int32Array(faces) : null;
    const info = /\.pdf$/i.test(model.name) ? await pdfInfo(model.bytes).catch(() => null) : null;
    const b = bounds(tris);
    const list = layouts(tris, all);
    const out = new Float32Array(tris);
    (postMessage as (m: CamMessage, transfer: Transferable[]) => void)(
      { type: 'prepared', title: info?.title ?? null, sap: info?.sap ?? null, partType: partTypeOf(info?.title), size: [0, 1, 2].map((k) => b.max[k] - b.min[k]), layouts: list, tris: out, shapes: features ? [] : recognize(out), features, faceOf, corners },
      faceOf ? [out.buffer, faceOf.buffer] : [out.buffer],
    );
  } catch (err) {
    console.error(err);
    post({ type: 'error', error: 'failed' });
  }
}

/**
 * The page's view of a program (what the worker keeps is the whole plan, for edits).
 * hand: a program changed by hand, the plan as made and the changes (an operation's toolpaths are counted as made).
 */
function summaryOf(r: ReturnType<typeof camProgram>, input: Omit<CamRequest, 'model'>, hand?: { made: ReturnType<typeof camProgram>; edits: Record<string, OpEdit> }): CamSummary {
  const tp = parseToolpath(r.code, input.speeds ?? speedsFor(input.brand));
  const secondsOf = opSeconds(tp, r.code, r.setups, (input.speeds ?? speedsFor(input.brand)).toolChange);
  const keyOf = (side: string, o: { key?: string; name: string; tool: { code: string } }, k: number) => o.key ?? `${side}|${o.name}|${o.tool.code}|${k}`;
  const madeOps = new Map((hand?.made ?? r).setups.flatMap((s) => s.ops.map((o, k) => [keyOf(s.side, o, k), o] as const)));
  // An operation's toolpaths (as made) and where each is in this program, or nothing (opParts.ts: partsShown).
  const partsOf = (key: string, lines: string[], run: { from: number; to: number } | undefined) => {
    const was = madeOps.get(key);
    const parts = was && run && partsShown(was.lines, was.tool.diameter, hand?.edits[key]?.offParts ?? [], lines, tp.moves.slice(run.from, run.to + 1));
    const mm = (v: number) => Math.round(v * 1000) / 1000;
    return parts ? { parts: parts.map((p) => ({ box: p.box.map(mm), z: p.z.map(mm), seconds: Math.round(p.seconds), lines: p.lines })) } : {};
  };
  return {
    code: r.code,
    match: r.check.match,
    minutes: r.check.minutes,
    toolChanges: r.check.toolChanges,
    collisions: r.check.collisions,
    stops: r.check.stops,
    cales: r.check.cales,
    misplaced: r.check.misplaced,
    sized: r.check.sized,
    gouge: gougeOf(r.check),
    pieces: r.check.pieces.map(({ kind, mm3, min, max }) => ({ kind, mm3, min: [...min], max: [...max] })),
    made: r.check.made ?? null,
    size: r.size,
    raw: r.raw,
    blank: r.blank,
    missing: r.missing,
    notes: r.notes,
    setups: r.setups.map((s, i) => ({
      side: s.side,
      R: [...s.R],
      t: [...s.t],
      notes: s.notes,
      grip: s.grip,
      physics: s.physics,
      ...(heldByHand(input, i) ? { byHand: true as const } : {}),
      cale: s.cale,
      cales: s.cales,
      ...(s.own !== undefined ? { own: s.own } : {}),
      ...(s.onJaw !== undefined ? { onJaw: s.onJaw } : {}),
      // The stock's bottom over the table is floor + cale; on a face d deep the jaws grip -d - bottom of it.
      jaws: s.vise ? s.ledges.map((d) => ({ depth: d, cale: JAW - (-d - (s.bottom ?? s.vise!.floor + s.cale)) })) : [],
      ...(s.step !== undefined ? { step: s.step } : {}),
      steps: s.steps ?? [],
      stepLedges: s.stepLedges ?? s.ledges,
      zones: s.zones,
      box: s.box,
      contact: s.contact,
      ops: s.ops.map((o, k) => ({
        key: keyOf(s.side, o, k),
        seconds: secondsOf.get(`${i}|${k}`)?.seconds ?? 0,
        name: o.name,
        purpose: o.purpose,
        tool: o.tool.number,
        diameter: o.tool.diameter,
        length: o.tool.length,
        code: o.tool.code,
        type: o.tool.type,
        inMachine: o.tool.inMachine,
        learned: o.cut.from !== 'default',
        s: o.cut.s,
        f: o.cut.f,
        ae: o.cut.ae,
        ap: o.cut.ap,
        // The machine's, on every tool (never per tool).
        coolant: input.coolant ?? 'flood',
        zMin: deepest(o.lines),
        sig: sigOf(o.lines),
        unsafe: !!o.cut.unsafe,
        ...(o.cut.fast ? { fast: true } : {}),
        orderLocked: o.orderLocked,
        sizes: o.sizes,
        ...partsOf(keyOf(s.side, o, k), o.lines, secondsOf.get(`${i}|${k}`)),
      })),
    })),
  };
}
