import type { Tool } from '../../types';
import type { Vec } from '../toolpath';
import { ALL, IDENTITY, apply, mul, transpose, type Mat3 } from '../orient';
import { differences, layModel, modelBox, partExtent, sizeFits, voxelize, type Piece } from '../modelCompare';
import { buildInput, carve, holderHits, KEPT, shopHolder, type Grid } from '../stockSim';
import { movePath } from '../playback';
import { parseToolpath, speedsFor, type MachineSpeeds } from '../toolpath';
import { analyseProgram, jawsFrom, OVERHANG, parallelWidth, stopHits, VISE, viseSpans } from '../setups';
import { CALE_HEIGHTS } from '../cales';
import { turnPhrase } from '../fixTurns';
import { faceText, FONTS, textOk, textStrokes, type FontName } from './strokeFont';
import { engravings, SIDES, sideFeatures, SPIN, upTurn, type Hole, type SideFeatures } from './features';
import { exactCylinders, exactFaces, faceEdges, type ExactFace } from './faces';
import type { Brep } from '../plan/stepBrep';
import { recognizeFaces, shapeEditable, shapeSize, shapeStack, throughCounterbores, type Feature, type Recognition } from './recognize';
import { roundFor, roundsOf, slopePasses, slopesOf, type Slope } from './slopes';
import { chamferCorners } from './chamferCorners';
import { area, bounds, components, difference, dragged, inside, intersection, offset, rect, simplify, slice, turnTris, union, type P2, type Region } from './geom';
import { clearLevel, filled, forgetRings, swept, thinParts, trim, wallRings, type Ring } from './clear';
import { GOUGE_MM3 } from './limits';
import { arcs, collinear, shopStyle, shorten, straighter } from './style';
import { clearOps, cutsInto, feedPoints, profileOf } from './depthCheck';
import { catalog, cutData, DEFAULT_LIMITS, FAMILY, handCode, knowledge, LIBRARY, MILLS, roundingOf, toolComment, usable, type CamMaterial, type CamNote, type CamTool, type Cut, type CutEdit, type Limits, type Need } from './tools';
import type { ToolDb } from './toolDb';
import type { OpKind } from './learn';
import type { PartType } from './partType';
import { checkSetup, DEFLECTION, drillThrust, wallDeflection, materialData, millForce, PARALLEL_LENGTH, PEAK, SQUEEZE, type Contact, type OpLoad, type SetupCheck } from './physics';
import { PROGRAM_MARK } from '../programMark';
import { allowedCales, blankTop, caleFor, clearOf, firstPick, firstWant, GRIP_MIN, GRIP_WANT, JAW, JAW_DEPTH, JAW_GAP, jawGap, stepHeight, TOP_MIN, underNeed, underStock } from './clamp';
import { editInRange, editOpLines, keepAbove, scaleSpeeds, type OpEdit } from './opEdit';
import { editParts } from './opParts';

/*
 * CAM AI: a program for a part from its 3D model, for one machine and its tools.
 *   1. The raw part: the model's box plus the shop's usual allowance (learned).
 *   2. The sides it is clamped on: the two faces of its thinnest side, then any other side
 *      needed to reach what is left (holes from the side, steps).
 *   3. Each setup: face the top, centre-drill and drill the holes, mill level by level with the
 *      largest end mill and then smaller ones where it could not reach, chamfer.
 *   4. Written like the shop's programs (header, M0 clamping in German, G52, T M6, comments).
 * The program is then read back and simulated against the model before anyone may use it.
 */

/** Typed text on a flat face (the model's frame, as given): centred on `at`, laid out as strokeFont.faceText lays it. */
export interface CamText {
  text: string;
  font: FontName;
  /** The point it is centred on, on the face, and the side the face looks to (the clamping that engraves it). */
  at: Vec;
  side: string;
  /** Capital height and the graver's depth (mm); the turn about the face's normal (0, 90, 180, 270). */
  height: number;
  depth: number;
  turn: number;
}

export interface CamInput {
  tris: ArrayLike<number>;
  material: string;
  tools: Tool[];
  brand?: string;
  limits?: Limits;
  name?: string;
  number?: number;
  /** Raw size along the model's X, Y, Z (null: the model plus the learned allowance). */
  raw?: Vec | null;
  /** The machine's rapid and tool change time (Admin > Machines), else its brand's. */
  speeds?: MachineSpeeds;
  /** How the part lies in the first setup (the operator's pick, see layouts.ts): the side up, turned a quarter or not. */
  orient?: { side: string; spin: boolean };
  /** The part's family (from its PDF title, confirmed by the operator): where precision matters. */
  partType?: PartType;
  /** Stock left on every wall and floor on purpose (CAM AI settings, mm; the templates' own stock is not used). */
  sideStock?: number;
  /** Clamping 1's gap from the outline cut (0.5 mm under the part) down to the jaw tops (CAM AI settings, 1 to 1.5 mm; 1 when not given). */
  jawGap?: number;
  /** A drill's holes made in another clamping (you): the clamping's side up it was made in, the drill's code, the side up of
   * the clamping to drill them in. Left where that clamping reaches the hole (the same hole from its side), else refused (moveRefused). */
  moves?: { from: string; code: string; to: string }[];
  /**
   * You (2026-12-03): a tool put in another's place by hand. In the clamping with `side` up, wherever the planner would use
   * the tool with code `from`, it uses this one: a tool of the shop by its code (the machine's or the tool database's), or
   * a Ø and length typed (a tool of the same type as `from`, numbered and coded as a hand tool: handCode). Of the same
   * kind and another Ø, its paths are planned for its own radius; a drill for a drill drills the same holes, whatever
   * its Ø (its tool says so: sizes); a drill for a mill drills the round holes that mill made, nothing else; a mill for
   * a drill mills its holes where it fits. What cannot be done so is said (the swap… notes), never dropped silently.
   */
  swaps?: { side: string; from: string; to: { code?: string; d: number; l: number } }[];
  /**
   * Step 4 (you): a STEP model's shapes (recognizeFaces' features, by index) left as they are: never cut, their room
   * kept as stock (the check accepts what is left in them, nothing cut into them).
   */
  ignoreShapes?: number[];
  /** Step 4 (you): a shape made in the clamping with that side up (one of the sides it is reached from); the clampings before keep its room as stock. */
  moveShapes?: { i: number; to: string }[];
  /** A STEP model's exact face of each triangle of tris (-1: none; step.ts: stepMesh): its shapes fitted exactly (faces.ts). */
  faces?: Int32Array;
  /** Template tool codes the operator does not have, and the ones picked in their place. */
  exclude?: string[];
  prefer?: string[];
  /** No other first side planned to suggest when a clamping holds badly (camProgram's own tries). */
  noSuggest?: boolean;
  /** The side up in setup 2, when the operator picked it on the model (else CAM AI's choice). */
  second?: string;
  /** The designer's sides for clampings 3 and on, in order (item 8): each taken after the first two, a side already
   * used or unknown left out; what is still left after them, CAM AI's as before. */
  sides?: string[];
  /** You (2026-12-01): how many clampings at most (2 or more): CAM AI's own sides stop there, the ones it would add for
   * what is left or for sharp corners too (fewer when another would cut nothing); none: CAM AI decides (today's way). */
  setupCount?: number;
  /** You (2026-12-01): asked for setupCount even though CAM AI needs fewer (it said so: setupsFewer): it makes that many,
   * the sides it adds taking what they reach better (from the first clamping on: their side's stock). */
  setupForce?: boolean;
  /** A STEP model's exact B-rep (plan/stepBrep.ts), read from its text and checked face for face against `faces`: its
   * exact planes, cylinders and cones in place of the ones fitted to the triangles. */
  brep?: Brep;
  /** The full-coverage planner (the owner's brief, A078): off, today's planner plans; on, the new one, once it passes every gate. */
  fullCoverage?: boolean;
  /** Shapes (recognize.ts order) the user split between clampings on purpose: the wrong-setup gate (I2) lets them. */
  splitShapes?: number[];
  /** You (A055): text the operator typed, engraved with the 90° graver on the face it was put on. */
  texts?: CamText[];
  /** The operator's cutting values per tool code (the tool inspector). */
  cuts?: Record<string, CutEdit>;
  /** You (2026-11-30): made with the tool database's fast cutting conditions where a tool has them (the Fast button). */
  fast?: boolean;
  /** The shop's tool database (the Tool database dialog): template tools removed or with their own data, tools added. */
  toolDb?: ToolDb;
  /** Operations the operator removed (CamOp.key): left out of the program, which is simulated and checked without them. */
  skip?: string[];
  /** Faces (model triangle indices) a clamping keeps RESERVE mm off: a later clamping finishes them whole (oneClamping). */
  reserve?: { side: string; tris: number[] }[];
  /** The blank centred on the part (camProgram's fallback when no plan with it 2 mm over the part passes). */
  centred?: boolean;
  /** The designer's blank (Beta 2): this much stock on each side of the part (model frame, centred on its box), as given. */
  margins?: { lo: Vec; hi: Vec };
  /**
   * The designer's parallels (Beta 2), by clamping (first, second, ...): a height of CALE_HEIGHTS, used as given, or a note
   * says why not (clampRefused) and CAM AI's own is used; 0 for none, the part on the table the parallels stand on (you:
   * "OHNE UNTERLAGE / TEIL AUF DEM TISCH"); unset: CAM AI's own.
   */
  clamps?: (number | null)[];
  /**
   * The designer's spacer between the stop and the part (Beta 2), by clamping: 15 or 50 mm, the shop's two ("15 MM
   * ZWISCHENLAGE IN X-"; docs/knowledge V2), the part that much further from the stop; anything else is refused (stopRefused).
   */
  stops?: (number | null)[];
  /**
   * The designer's spacer in the moving jaw (Y-), by clamping: 15 mm, the shop's ("15 MM ZWISCHENLAGE IN Y-", 7 of the
   * library's 8; 20 and 50 too, the owner: "sure if needed"), from the first level on; 0: none (not even CAM AI's own);
   * anything else is refused (spacerRefused). It moves nothing: the part rests on the fixed jaw and the stop.
   */
  spacersY?: (number | null)[];
  /**
   * The designer's spacer at the fixed jaw (Y+), by clamping: 15, 20 or 50 mm ("very special cases", the owner; the
   * library has none). The part rests on it, that much toward the operator: the clamping's G52 Y moves by it.
   */
  spacersYp?: (number | null)[];
  /**
   * The designer's turn of a later clamping (the owner): turned over about X or Y from the clamping before (only when
   * its side is the opposite one), then in the vise a quarter turn 1, 2 or 3 times; keyed as the other choices.
   */
  turns?: ({ flip?: 'X' | 'Y'; quarter?: 1 | 2 | 3 } | null)[];
  /**
   * The part as the operator turned it (you: +90 / -90 about the machine's X or Y, adding up), by clamping, keyed as the
   * other choices: the model -> clamping frame itself (one of the 24 turns, 9 numbers by rows), its side the one it puts
   * up. Wins over `turns` and over CAM AI's own way to lay that side; anything else is ignored.
   */
  frames?: (number[] | null)[];
  /**
   * The thickness where the parallels touch the part (you: as the engineers write it, "35 MM UNTERLAGE IN EP 8 MM"), by
   * clamping, keyed as the other choices: the depth (mm under Z0) of a step it rests on, its narrower body hanging between
   * the parallels; one of that clamping's `ledges` that fits so, else refused (stepRefused). Not asked: the deepest that fits.
   */
  steps?: (number | null)[];
  /**
   * You (2026-11-30, A063): the parallels' height under a step picked on the part (steps), by clamping: taken when it
   * holds the part so (stepFit), else refused (stepRefused). Not asked: the lowest that does.
   */
  stepCales?: (number | null)[];
  /** How holes are written (HoleOpts; the defaults when left out, `legacy` for the output before 2026-11-27). */
  holes?: HoleOpts;
  /**
   * The designer's rest on the jaw tops (you), by clamping: the depth (mm under Z0) of a face the part's wider part rests
   * on, its narrower body gripped below ("SANS CALE / EPAISSEUR DE 8 MM SUR L'ETAU"); one of that clamping's `ledges`,
   * else refused (jawRefused). Wins over `clamps` there.
   */
  jawRests?: (number | null)[];
  /**
   * The walls the operator picked to finish (shop rule: finishing only where it is asked for), as triangles of
   * `tris` (index k: the 9 numbers from 9k): the roughing leaves ALLOW on those and one pass finishes them; the
   * rest is roughed to size. None: no finishing pass. A seal cage's thin walls (under 3 mm) are finished too, gently.
   */
  finish?: number[];
  /** You (2026-12-03, a trial on one real cage: "Do as you recommend"): a seal cage's walls finished with one ring a level,
   * not three; the gentle cut along its thin walls stays. Whether a wall keeps its size so, only the part measured tells. */
  oneRing?: boolean;
  /** You (2026-12-03, "Try to do like the engineers sometimes"): in aluminium and PC GF the outline's walls count as picked
   * to finish (`finish`) in the clamping that cuts the outline, the first: ALLOW left on them, then one lap at size. */
  outlineLap?: boolean;
  /** You (2026-12-03, "Try to do like the engineers sometimes"): each clamping that mills ends with the 90° graver round
   * the sharp edges of its top face (the shop's ENTGRATEN: a 0.1 mm break), whether the model draws a chamfer or not. */
  deburr?: boolean;
  /** Who makes it (the signed-in admin), written as the programmer ("BEARBEITER"), as the shop's programs do. */
  author?: string;
  /** The machine's cooling (you: by machine, the same on every tool, never asked per tool): coolant (default) or air. */
  coolant?: 'flood' | 'air';
  /** The simpler face up in clamping 1 (CAM AI's fallback when no side was picked and the busiest face first fails the checks). */
  simplerFirst?: boolean;
  /** A top plate's white face (the operator's pick, a side name): never faced; the blank flush with it, all its stock on the other side. */
  white?: string;
  /** What is being done, as it is done: for the page's live console and 3D paths. */
  live?: (e: LiveEvent) => void;
}

/** The planner's steps (the live console) and each operation's feed moves (3D, model frame centred on its box). */
export type LiveEvent =
  | { kind: 'reset' }
  | { kind: 'stage'; stage: 'features' | 'stock' | 'setup' | 'check' | 'post'; setup?: number; of?: number; side?: string }
  | { kind: 'path'; setup: number; purpose: Purpose; pts: number[]; key: string; tool: string };

/**
 * An operation's feed moves as segments (x0 y0 z0 x1 y1 z1 ...) in its setup's frame: G01 moves,
 * and each drilled hole from its R plane down (G81/G83). CAM AI writes nothing else.
 */
export function opSegments(lines: string[]): number[] {
  const out: number[] = [];
  let [x, y, z] = [NaN, NaN, NaN];
  let feed = false;
  for (const l of lines) {
    const word = (c: string) => {
      const m = l.match(new RegExp(`${c}(-?\\d*\\.?\\d+)`));
      return m ? Number(m[1]) : null;
    };
    if (/\bG0?0\b/.test(l)) feed = false;
    else if (/\bG0?1\b/.test(l)) feed = true;
    const [nx, ny] = [word('X') ?? x, word('Y') ?? y];
    const r = word('R');
    if (r !== null) {
      // A drilling cycle line: the hole, from the R plane to its depth.
      const depth = word('Z');
      if (depth !== null) out.push(nx, ny, r, nx, ny, depth);
      [x, y] = [nx, ny];
      continue;
    }
    const nz = word('Z') ?? z;
    if (feed && [x, y, z, nx, ny, nz].every(Number.isFinite)) out.push(x, y, z, nx, ny, nz);
    [x, y, z] = [nx, ny, nz];
  }
  return out;
}

/** What an operation is for, in plain words (camAi.purpose.* on the page). */
export type Purpose = 'face' | 'centre' | 'drill' | 'pinHoles' | 'outline' | 'rough' | 'rest' | 'finish' | 'contour' | 'thinWalls' | 'chamfer' | 'round' | 'engrave' | 'slope' | 'flatten';

export interface CamOp {
  /** Stable name of the operation in the program (its setup's side, its name, its tool, which one of those): what the operator removes by. */
  key?: string;
  kind: OpKind;
  purpose: Purpose;
  name: string;
  tool: CamTool;
  cut: Cut;
  lines: string[];
  /** Moved by the operator before this tool (its T), which it was made to follow (reorderOps): the program locks. */
  orderLocked?: number;
  /** A drill's holes that are not its own Ø (you: said in yellow on its tool): the Ø drawn and the drill's (mm). */
  sizes?: { d: number; used: number }[];
  /** An extra pass the program is whole without (the smaller graver after the first): left out where, lifted, it would
   * still cut into the part (clearOfPart), as the program was before it was added. */
  spare?: boolean;
}

export interface CamSetup {
  side: string;
  /** Model -> setup frame (p' = R p + t). */
  R: Mat3;
  t: Vec;
  notes: string[];
  shift: Vec;
  cale: number;
  /** How deep the jaws grip (mm), and what the vise does to the part with it (physics.ts). */
  grip: number;
  physics: SetupCheck;
  /** Where precision matters, to show on the part (setup frame: outlines, from lo to hi in Z). */
  zones: Zone[];
  /** The part as held (setup frame: x0, y0, x1, y1; X along the jaws), and where the vise touches it. */
  box: [number, number, number, number];
  /** The faces the vise holds, between the parallels and the jaw tops (as box): the stop and the fixed jaw touch these. */
  held: [number, number, number, number];
  contact: Contact | null;
  ops: CamOp[];
  /** The model's chamfer triangles this clamping's FASE cut: no later clamping cuts them again. */
  chamfered?: number[];
  /** The exact faces (ids) its ball end mill finished as slopes: never again in a later clamping. */
  sloped?: number[];
  /** The model's round 3D shapes (their index in its shapes) its ball end mill made: never again later. */
  balled?: number[];
  /** The rounded edges' faces (a STEP model's exact faces) its corner-rounding mill made: never again later. */
  rounded?: number[];
  /** The model's countersinks of another angle (their index in its shapes) its 90° graver made: never again later. */
  sunk?: number[];
  /** The parallels the designer may choose here (the jaws grip 3 mm or more, under the part's top, never all of it). */
  cales: number[];
  /** CAM AI's own parallels, when the designer's are used instead. */
  own?: number;
  /** Resting on the jaw tops by a face this deep under Z0 (mm), no parallels (`cale` then is how far over the table its bottom hangs). */
  onJaw?: number;
  /** The faces it could rest on the jaw tops by here (depth under Z0, mm): wider than the body the jaws grip below them. */
  ledges: number[];
  /** The faces a step the operator picks may be (stepLedges): those, and those wider across X only. */
  stepLedges?: number[];
  /** Resting on the parallels by the step this deep under Z0 ("UNTERLAGE IN EP"), its body hanging between them. */
  step?: number;
  /** The steps it could rest on the parallels by here (depth under Z0) and the parallels each takes. */
  steps?: { depth: number; cale: number }[];
  /** The lowest of what is left of the part here (setup frame Z). */
  bottom?: number;
  /** You (2026-12-03): the holes a drill put in by hand makes here, whatever its Ø: its axis, from its point up (a tenth
   * of a mm round it: the drill's own feed points, no other tool's cut beside them). A cut into the part there is asked
   * for, never lifted clear of it (clearOfPart); the check still shows it. */
  asked?: { z: number; above: number; region: Region }[];
  /** What the vise check was made with (its cuts aside): to check it again when an operation is edited (editProgram). */
  vise?: { material: string; length: number; width: number; height: number; grip: number; thin: number; contact: Contact; squeeze: number; left: number; limits: Limits; floor: number; span?: number };
}

export interface Zone {
  kind: 'contour' | 'thinWall' | 'engraving';
  loops: P2[][];
  lo: number;
  hi: number;
}

/** The kinds of tool one can stand in for another of (CamInput.swaps): a ball, corner-rounding or T-slot cutter's paths
 * are its own shape's, never planned for another's. */
const SWAP_KIND: Record<string, string> = { SF: 'mill', SFH: 'mill', SB: 'drill', ST: 'graver', MK: 'face', ZB: 'spot', AB: 'spot' };

/** Pin plates: the pins' holes are drilled a little under (Ø1, Ø2, Ø3 with the shop's 0.98, 1.97, 2.96). */
const PIN_DRILLS: [number, number][] = [[1, 0.98], [2, 1.97], [3, 2.96]];

export interface CamResult {
  code: string;
  setups: CamSetup[];
  missing: Need[];
  /** What CAM AI did not program (to do by hand or with another tool). */
  notes: CamNote[];
  size: Vec;
  raw: Vec;
  /** Where the model lies in setup 1's program coordinates (p -> R p + t): how it was planned. */
  pose: { R: Mat3; t: Vec } | null;
  /** Where the blank was planned, along the model's axes (the model centred on its box): for the 3D view. */
  blank: { lo: Vec; hi: Vec };
  /** Through holes left closed at the far end: drilled short over the parallels, not finished from the other side. */
  short: number;
  /** Planned with the blank centred on the part (the fallback when none passes with it 2 mm over the part). */
  centred: boolean;
  /**
   * The inside corners left at a mill's radius on purpose (CORNER_R), each in its own clamping's frame: p' = M p + b
   * from setup 1's program frame, between heights z and above, in region. The check does not count them as left.
   */
  corners?: Corner[];
}
export interface Corner {
  M: Mat3;
  b: Vec;
  z: number;
  above: number;
  region: Region;
  /** Cut as well as left on purpose there (a countersink of another angle made with the 90° tool, the owner). */
  cut?: boolean;
}

const TABLE_Z = -57;
const STOP_X = -50;
/**
 * A later clamping's grip band at its least (mm over its bottom): GRIP_MIN, its tools 0.5 over the jaw tops, and the grid's
 * skin. What it still cuts there next to the faces it holds, its tools never reach (they keep off the jaws and the stop).
 */
const HELD_BAND = GRIP_MIN + 1;
const STOP_Y = 50;
const SAFE = 50;
/** Stands for the machining time in the end comment until the program is checked. */
const TIME = '?.?';

const n3 = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return Number.isInteger(r) ? `${r}.` : String(r);
};
const mm = (v: number) => String(Math.round(v * 100) / 100);

/** Which side of the model (index in SIDES) a model axis direction is. */
const sideOf = (axis: number, sign: number) => SIDES.findIndex((s) => s.d[axis] === sign);

/** Where the part must be cut away, seen from each side (removal samples reachable from it). */
export function reachable(tris: ArrayLike<number>, lo: Vec, hi: Vec) {
  const size = [0, 1, 2].map((k) => hi[k] - lo[k]);
  const step = Math.max(0.25, Math.cbrt((size[0] * size[1] * size[2]) / 400_000));
  const n = size.map((s) => Math.max(1, Math.ceil(s / step))) as [number, number, number];
  const g = { n, step: size.map((s, k) => s / n[k]) as Vec, origin: lo, size: step } as unknown as Grid;
  const occ = voxelize(tris, IDENTITY, [0, 0, 0], g);
  const [nx, ny, nz] = n;
  const idx = (i: number, j: number, k: number) => k * nx * ny + j * nx + i;
  const reach = SIDES.map(() => new Uint8Array(occ.length));
  SIDES.forEach((s, si) => {
    const a = s.d.findIndex((v) => v !== 0);
    const sign = s.d[a];
    const dims = [nx, ny, nz];
    const [u, v] = [0, 1, 2].filter((x) => x !== a);
    for (let p = 0; p < dims[u]; p++)
      for (let q = 0; q < dims[v]; q++) {
        let free = true;
        for (let w = 0; w < dims[a]; w++) {
          const c = [0, 0, 0];
          c[a] = sign > 0 ? dims[a] - 1 - w : w;
          c[u] = p;
          c[v] = q;
          const i = idx(c[0], c[1], c[2]);
          if (occ[i]) free = false;
          else if (free) reach[si][i] = 1;
        }
      }
  });
  return { occ, reach, cell: g.step[0] * g.step[1] * g.step[2], grid: g };
}

/** The cells within one cell of a filled one (26 neighbours). */
function grown(occ: Uint8Array, [nx, ny, nz]: number[]): Uint8Array {
  const out = new Uint8Array(occ.length);
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        if (!occ[k * nx * ny + j * nx + i]) continue;
        for (let c = Math.max(0, k - 1); c <= Math.min(nz - 1, k + 1); c++)
          for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++)
            for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) out[c * nx * ny + b * nx + a] = 1;
      }
  return out;
}

/**
 * The stock over the part on the first clamping's side, of `extra` mm of Z stock: 2 mm when 4 mm or more stay under it
 * (3 gripped, the outline 0.5 under the part and 0.5 over the jaws), else half of it, 2 at most (the shop: 2-3 mm).
 */

/**
 * The end mill to plan a clamping again with when the vise holds its biggest one's cuts only at `share` of their feed:
 * under half, the largest smaller mill whose push (about its Ø squared) it holds at half feed or more. The engineers
 * hold a tall part so (the study's, standing 70 mm tall, 37 mm deep, a Ø6 at most where CAM AI ran its Ø20).
 */
export function lighterMill(diameters: number[], used: number, share: number): number | undefined {
  if (share >= 0.5) return undefined;
  return diameters.filter((d) => d < used - 1e-6 && d <= used * Math.sqrt(share / 0.5) + 1e-6).sort((p, q) => q - p)[0];
}

/** One end mill per Ø (the longest), largest first. */
/** Without slivers thinner than 0.3 mm (what a round tool leaves in sharp inside corners). */
const opened = (r: Region) => offset(offset(r, -0.15), 0.15);
/**
 * You: inside corners are left at the radius of the pocket mill. What a mill of this radius or less leaves only in
 * corners is not chased with a smaller one (the study: a Ø1 ran 12 minutes in 0.4 mm corner slivers 30 mm deep).
 * The shop's pocket templates go up to Ø8; the engineers' pocket mills in the study: Ø6, Ø4 only where narrower.
 */
const CORNER_R = 4;
/**
 * Of what a mill of radius r left, all but the slivers in the model's sharp corners: a piece within 0.414 r of where
 * it went, no larger than a square corner's sliver (0.215 r²: a strip along a wall is larger), with a sharp corner of
 * the model in it: a vertex of its outline (keep) turning 40° or more. A corner the model draws with a radius turns in
 * small steps (its facets): a smaller mill makes it (you, "unless the drawing asks for less").
 */
function pastCorners(left: Region, gone: Region, r: number, keep: Region, drawn?: (p: P2) => boolean): Region {
  const far = difference(left, offset(gone, 0.42 * r + 0.02));
  const sliver = 0.215 * r * r;
  const sharp: P2[] = [];
  for (const loop of keep)
    loop.forEach((p, i) => {
      // On an arc the model draws (a STEP model's exact faces): its radius, however coarse its facets (you, 2026-12-01:
      // a small arc drawn in a few facets read as a sharp corner, left at a bigger mill's radius).
      if (drawn?.(p)) return;
      const a = loop[(i + loop.length - 1) % loop.length];
      const b = loop[(i + 1) % loop.length];
      const [ux, uy, vx, vy] = [p[0] - a[0], p[1] - a[1], b[0] - p[0], b[1] - p[1]];
      const n = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      if (n > 1e-9 && (ux * vx + uy * vy) / n <= Math.cos((40 * Math.PI) / 180)) sharp.push(p);
    });
  const corner = (l: P2[]) => {
    const e = extent([l])!;
    if (area([l]) > 1.2 * sliver || e.hi[0] - e.lo[0] > 1.5 * r || e.hi[1] - e.lo[1] > 1.5 * r || area(intersection([l], far)) > 0.01) return false;
    // The piece stops short of the corner: the grid's skin and the 0.15 mm opening round its tip off.
    const near = offset([l], 0.6);
    return sharp.some((p) => inside(near, p) !== 0);
  };
  const outers = left.filter((l) => area([l]) > 0 && !corner(l));
  return [...outers, ...left.filter((l) => area([l]) < 0 && outers.some((o) => inside([o], l[0]) === 1))];
}
const circle = (c: [number, number], r: number) => Array.from({ length: 48 }, (_, i) => [c[0] + r * Math.cos((i * Math.PI) / 24), c[1] + r * Math.sin((i * Math.PI) / 24)] as P2);
/**
 * What a drilled hole keeps solid at a level: its circle where the part stands round it (`part`: what stays there), cut
 * straight across where it is open (the hull of the part's points 0.1 mm out of the circle). Closed all round, or open
 * all round (a countersink over it), the whole circle.
 */
const walled = (h: { c: P2; r: number }, part: Region): Region => {
  // shortcut: read off circle()'s 48 sides; from Ø46 a side sags under the 0.05 and the cut ends up to 7.5° early.
  const at = intersection([circle(h.c, h.r + 0.1)], part).flat().filter((p) => Math.hypot(p[0] - h.c[0], p[1] - h.c[1]) > h.r + 0.05);
  if (at.length < 3) return [circle(h.c, h.r)];
  const turn = (p: P2) => Math.atan2(p[1] - h.c[1], p[0] - h.c[0]);
  return intersection([at.sort((p, q) => turn(p) - turn(q))], [circle(h.c, h.r)]);
};

/** What is left of the part, per level, in a setup's frame. */
interface Left {
  box: { lo: Vec; hi: Vec };
  /** The material between heights lo and hi (what the side of the tool sweeps down to lo). */
  at: (lo: number, hi: number) => Region;
  /** How far from the part the grid may show material that is not there (mm). */
  skin: number;
  /** How far at() grows the grid's cells (mm): the outline stands that far out of the faces. */
  grow: number;
  /** How far over the top at() shows the material may stand (mm): half a grid layer; 0 for the exact raw box. */
  above: number;
}

/**
 * A side of the grid's box or outline of what is left, put on the face it stands for: the part's own
 * or the raw block's, the one nearest where the grid puts it (less what it grew it by), within the
 * grid's reach (`skin`); else just drawn in. Left as the grid has it, a clamping's G52 and the size
 * written would sit that far off: 0.2 mm on a small part, 0.6 on a 300 mm plate.
 */
function onFace(v: number, low: boolean, faces: number[], skin: number, grown: number): number {
  const want = low ? v + grown : v - grown;
  const near = faces.filter((c) => Number.isFinite(c) && Math.abs(c - want) <= skin).sort((p, q) => Math.abs(p - want) - Math.abs(q - want))[0];
  return near ?? want;
}

/** The raw part as a box, seen from a setup. */
function boxLeft(R: Mat3, t: Vec, lo: Vec, hi: Vec): Left {
  const p = [apply(R, lo), apply(R, hi)];
  const box = { lo: [0, 1, 2].map((k) => Math.min(p[0][k], p[1][k]) + t[k]) as Vec, hi: [0, 1, 2].map((k) => Math.max(p[0][k], p[1][k]) + t[k]) as Vec };
  const r = rect(box.lo[0], box.lo[1], box.hi[0], box.hi[1]);
  return { box, at: (lo, hi) => (hi > box.lo[2] - 0.001 && lo < box.hi[2] + 0.001 ? r : []), skin: 0, grow: 0, above: 0 };
}

/**
 * What the setups so far leave of the part, simulated like the toolpath viewer does (their program
 * read back and cut on a grid), seen from the next setup (model -> its frame: p' = R p + t).
 */
/** The setups so far, read back and cut on a grid like the toolpath viewer does (setup 1's frame). */
function simulate(input: CamInput, done: CamSetup[], size: Vec, raw: Vec): Grid | null {
  const code = post(input, done, size, raw);
  // The same program cut again gives the same grid (a make again: the clampings before the one changed), read only after.
  const key = `${input.brand}\n${code}`;
  if (simMemo.has(key)) return simMemo.get(key)!;
  const tp = parseToolpath(code, speedsFor(input.brand));
  const an = analyseProgram(tp, { jawHeight: JAW });
  const sim = buildInput(tp, an);
  const g = sim ? carve({ ...sim, maxVoxels: 1_500_000, surfaceMoves: false, dropLoose: false }) : null;
  simMemo.set(key, g);
  // shortcut: the last 8 only (a grid is a few MB); enough for one make and the next.
  if (simMemo.size > 8) simMemo.delete(simMemo.keys().next().value!);
  return g;
}
const simMemo = new Map<string, Grid | null>();

/** Drops what earlier makes kept (a new model: nothing of the last one's will be asked again). */
export function forgetPlans(): void {
  simMemo.clear();
  forgetRings();
}

function remaining(input: CamInput, done: CamSetup[], size: Vec, raw: Vec, R: Mat3, t: Vec): Left | null {
  const g = simulate(input, done, size, raw);
  if (!g) return null;
  // Setup 1's frame (the grid's) to this setup's: p' = M p + c.
  const R1 = done[0].R;
  const t1 = done[0].t;
  const M = mul(R, transpose(R1));
  const c = (() => {
    const q = apply(M, t1);
    return [t[0] - q[0], t[1] - q[1], t[2] - q[2]] as Vec;
  })();
  const axisOf = (row: number) => [0, 1, 2].find((k) => M[row * 3 + k] !== 0)!;
  const [ax, ay, az] = [axisOf(0), axisOf(1), axisOf(2)];
  const sign = (row: number, k: number) => M[row * 3 + k];
  const [nx, ny] = g.n;
  const at3 = (i: [number, number, number]) => i[2] * nx * ny + i[1] * nx + i[0];
  const centre = (k: number, i: number) => g.origin[k] + (i + 0.5) * g.step[k];
  // Box of what is left.
  const lo: Vec = [Infinity, Infinity, Infinity];
  const hi: Vec = [-Infinity, -Infinity, -Infinity];
  for (let k3 = 0; k3 < g.n[2]; k3++)
    for (let j = 0; j < g.n[1]; j++)
      for (let i = 0; i < g.n[0]; i++) {
        if (g.removed[at3([i, j, k3])] !== KEPT) continue;
        const p = apply(M, [centre(0, i), centre(1, j), centre(2, k3)]);
        for (let a = 0; a < 3; a++) {
          const half = g.step[[ax, ay, az][a]] / 2;
          lo[a] = Math.min(lo[a], p[a] + c[a] - half);
          hi[a] = Math.max(hi[a], p[a] + c[a] + half);
        }
      }
  if (!Number.isFinite(lo[0])) return null;
  const cache = new Map<number, Region>();
  const layerOf = (z: number) => Math.floor(((z - c[2]) / sign(2, az) - g.origin[az]) / g.step[az]);
  const layerAt = (layer: number): Region => {
    {
      if (layer < 0 || layer >= g.n[az]) return [];
      if (cache.has(layer)) return cache.get(layer)!;
      const rects: Region = [];
      const idx: [number, number, number] = [0, 0, 0];
      idx[az] = layer;
      for (let b = 0; b < g.n[ay]; b++) {
        idx[ay] = b;
        let run = -1;
        for (let a = 0; a <= g.n[ax]; a++) {
          idx[ax] = a;
          const solid = a < g.n[ax] && g.removed[at3(idx)] === KEPT;
          if (solid && run < 0) run = a;
          if (!solid && run >= 0) {
            const x0 = sign(0, ax) * (g.origin[ax] + run * g.step[ax]) + c[0];
            const x1 = sign(0, ax) * (g.origin[ax] + a * g.step[ax]) + c[0];
            const y0 = sign(1, ay) * (g.origin[ay] + b * g.step[ay]) + c[1];
            const y1 = sign(1, ay) * (g.origin[ay] + (b + 1) * g.step[ay]) + c[1];
            rects.push(...rect(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)));
            run = -1;
          }
        }
      }
      // A sample further out: the grid is coarser than the part's walls.
      const r = offset(union(rects), Math.max(g.step[ax], g.step[ay]) * 0.75);
      cache.set(layer, r);
      return r;
    }
  };
  return {
    box: { lo, hi },
    skin: Math.max(...g.step) * 1.6,
    grow: Math.max(g.step[ax], g.step[ay]) * 0.75,
    // A layer is kept when its centre was not cut: the material can stand up to half a layer over the kept ones.
    above: g.step[az] / 2,
    at: (zLo, zHi) => {
      // Every grid layer between the two heights (and the one each is in).
      const [a, b] = [layerOf(zLo), layerOf(zHi)].sort((p, q) => p - q);
      let r: Region = [];
      for (let l = Math.max(0, a); l <= Math.min(g.n[az] - 1, b); l++) r = union(r, layerAt(l));
      return r;
    },
  };
}

/** Face the top from the stock's top down to Z0. */
function facing(fm: CamTool, mat: string, limits: Limits, sb: { lo: Vec; hi: Vec }, cy: number, clear: number): CamOp {
  const cut = cutData(fm, 'face', mat, limits);
  const lines: string[] = [];
  const r = fm.diameter / 2;
  const levels: number[] = [];
  for (let z = sb.hi[2] - cut.ap; z > 0.001; z -= cut.ap) levels.push(z);
  levels.push(0);
  // Passes along the longer side; one when the face mill covers the width, else 70 % of its Ø apart.
  const along = sb.hi[0] - sb.lo[0] >= sb.hi[1] - sb.lo[1] ? 0 : 1;
  const across = 1 - along;
  const span = sb.hi[across] - sb.lo[across];
  const mid = (sb.lo[across] + sb.hi[across]) / 2;
  const count = fm.diameter * 0.8 >= span + 2 ? 1 : Math.ceil((span + 2) / (fm.diameter * 0.7)) + 1;
  const passes = count === 1 ? [mid] : Array.from({ length: count }, (_, i) => sb.lo[across] - 1 + r * 0.6 + (i * (span + 2 - r * 1.2)) / (count - 1));
  const a0 = sb.lo[along] - r - 3;
  const a1 = sb.hi[along] + r + 3;
  const xy = (a: number, b: number) => (along === 0 ? `X${n3(a)} Y${n3(b)}` : `X${n3(b)} Y${n3(a)}`);
  const A = along === 0 ? 'X' : 'Y';
  const B = along === 0 ? 'Y' : 'X';
  lines.push(`G00 G90 ${xy(a0, passes[0])} S${cut.s} M03`);
  for (const z of levels) {
    lines.push(`G00 Z${n3(z + 2)}`, `G01 Z${n3(z)} F${cut.fz}.`);
    passes.forEach((p, i) => {
      if (i) lines.push(`G01 ${B}${n3(p)}`);
      lines.push(`G01 ${A}${n3(i % 2 ? a0 : a1)} F${cut.f}.`);
    });
    lines.push(`G00 Z${n3(clear)}`, `G00 ${xy(a0, passes[0])}`);
  }
  void cy;
  return { kind: 'face', purpose: 'face', name: 'PLAN', tool: fm, cut, lines };
}

/**
 * How holes are written (the owner's rules for the VF-4, 2026-11-27): R just over where the material over each hole
 * starts, the cycle by depth and material, the holes in nearest-neighbour order, G99 where the stock proves the way
 * between two holes at R clear; `legacy` writes them as before (R 2 mm over the material, G83 always, the order read,
 * G98 always, G43 before the first move).
 */
export interface HoleOpts {
  legacy?: boolean;
  /** R this far over where the material over a hole starts (mm). */
  rMargin?: number;
  /** G81 (one feed down) up to this many Ø deep (from where the material starts). */
  g81?: number;
  /** G73 (chip-breaking pecks) up to this many Ø deep in materials with short chips; G83 (full retracts) deeper or else. */
  g73?: number;
  /** G99 between two holes where the stock proves the way at R clear. */
  g99?: boolean;
}
export const HOLE_DEFAULTS: Required<HoleOpts> = { legacy: false, rMargin: 0.5, g81: 1, g73: 3, g99: true };
/** Short chips or dust (brass, aluminium, the laminates): chip-breaking pecks; the plastics' long chips want full retracts. */
const CHIP_FRIENDLY = new Set(['ALU', 'MS', 'FH', 'EPO', 'RESOPAL']);
/** You (an engineer's program, 2026-11-27): the plastics peck 4 mm (4 x Ø at most); the others the engineers' own pecks.
 * You (2026-12-03, the 27-part study): PC GF too keeps the engineers' pecks (its small drills peck far under 4 mm). */
const PLASTICS = new Set(['POM', 'PEEK']);
export const peckOf = (q: number, d: number, mat: string) => (PLASTICS.has(mat) ? Math.max(q, Math.min(4, 4 * d)) : q);
/** You: a drill up to this much smaller than the hole drills it (a Ø1.9 for a Ø2, a Ø3.4 for a Ø3.5), its tool marked;
 * smaller and the hole is milled (2026-12-01 from Ø2; 2026-12-04, "yes, use 0.1 under for holes below Ø2 too": every hole).
 * A bigger one only from Ø3 (drillOver; you, 2026-12-03: under Ø3 "take the next drill under, never over"). */
export const DRILL_UNDER = 0.1;
/** How far a hole's Ø read from the model's facets can be off (a drawn Ø2 reads Ø2.01): within it, the drill's own Ø. */
export const HOLE_READ = 0.015;
/**
 * You (2026-12-03): "keep that exception [Ø3.2 holes with Ø3.3], and for any hole that is bigger [...] like 3 or 4 or 5 or
 * anything bigger, it probably won't be a hole that needs a perfect fit, so they can be drilled with a slightly bigger
 * drill": from Ø3 a drill up to 0.12 mm over (the limit you gave before); under Ø3 never a bigger one.
 */
export const drillOver = (d: number) => (d >= 3 - HOLE_READ ? 0.12 : HOLE_READ);
/** The cycle for a hole `deep` mm from where its material starts, by a drill of Ø `d`. */
export function holeCycle(deep: number, d: number, mat: string, o: Required<HoleOpts> = HOLE_DEFAULTS): { cycle: 'G81' | 'G73' | 'G83'; why: string } {
  const xd = `${mm(Math.round((deep / d) * 10) / 10)} X D`;
  // Said in words (no G or X word in a comment: readers that look for them in a line must not find them there).
  if (o.legacy) return { cycle: 'G83', why: 'AS BEFORE' };
  if (deep <= o.g81 * d + 1e-9) return { cycle: 'G81', why: `ONE FEED DOWN, ${mm(deep)} MM DEEP = ${xd} OR LESS` };
  if (deep <= o.g73 * d + 1e-9 && CHIP_FRIENDLY.has(mat)) return { cycle: 'G73', why: `CHIP BREAKING PECKS, ${mm(deep)} MM DEEP = ${xd}, SHORT CHIPS` };
  return { cycle: 'G83', why: `PECKS WITH FULL RETRACT, ${mm(deep)} MM DEEP = ${xd}` };
}
/** Holes in nearest-neighbour order from the first: less travel between them. */
export function nearestOrder<T extends { h: { c: P2 } }>(hs: T[]): T[] {
  if (hs.length < 3) return hs;
  const rest = hs.slice(1);
  const out = [hs[0]];
  while (rest.length) {
    const at = out[out.length - 1].h.c;
    let k = 0;
    for (let i = 1; i < rest.length; i++) if (dist2(rest[i].h.c, at) < dist2(rest[k].h.c, at) - 1e-9) k = i;
    out.push(rest.splice(k, 1)[0]);
  }
  return out;
}

/** A smaller hole that starts in the floor of `b`, inside its circle (on its axis or beside it). */
const onFloorOf = (a: Hole, b: Hole) => a !== b && a.r < b.r && Math.abs(a.top - b.bottom) < 0.05 && Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1]) < b.r - a.r + 0.05;

/**
 * Centre-drill, then drill, one tool after the other. `surface`: where the material over a hole starts when it is
 * drilled. The shop drills before the pockets (143 of 157 library setups); a cycle starts over that material, never in
 * it (its way down to R is a rapid): R2 as the shop writes it (513 drill cycles) when `legacy`, else rMargin over it.
 * `clearAt(a, b, s, r)`: whether a tool of radius r goes from a to b with no material over height s on the way.
 */
export function drilling(list: { h: Hole; tool: CamTool; z: number; pin?: boolean }[], spot: CamTool | undefined, mat: string, limits: Limits, clear: number, stockTop: number, surface: (h: Hole) => number, opts: HoleOpts = {}, clearAt?: (a: P2, b: P2, s: number, r: number) => boolean, unsure?: (s: number) => number): CamOp[] {
  const o = { ...HOLE_DEFAULTS, ...opts };
  const over = o.legacy ? 2 : o.rMargin;
  // R: the margin over where the material starts, plus how far over the surface it may stand (a grid's half layer).
  const rOf = (s: number) => s + over + (o.legacy ? 0 : (unsure?.(s) ?? 0));
  const ops: CamOp[] = [];
  // Holes already there (finished from this side) need no centre; nor do holes too deep down for
  // the centre drill's holder to stay above the stock's top (drilled without one). The shop spots
  // only what it drills under 4 mm (docs/knowledge: strategy.spotSmallDrills, 1,572 of 1,636 holes).
  const fresh = list.filter((x) => x.tool.diameter < 4 && (!spot || spot.length >= stockTop - (surface(x.h) - Math.min(x.h.r, spot.diameter / 2)) + 2));
  if (spot && fresh.length) {
    const cut = cutData(spot, 'centre', mat, limits);
    const lines = [`G00 G90 X${n3(fresh[0].h.c[0])} Y${n3(fresh[0].h.c[1])} S${cut.s} M03`, `G00 Z${n3(clear)}`];
    (o.legacy ? fresh : nearestOrder(fresh)).forEach(({ h }, i) => {
      const s = surface(h);
      const z = s - Math.min(h.r, spot.diameter / 2) * 0.8;
      lines.push(i ? `X${n3(h.c[0])} Y${n3(h.c[1])} Z${n3(z)} R${n3(rOf(s))}` : `G98 G81 X${n3(h.c[0])} Y${n3(h.c[1])} Z${n3(z)} R${n3(rOf(s))} F${cut.fz}.`);
    });
    lines.push('G80');
    ops.push({ kind: 'centre', purpose: 'centre', name: 'ZENTRIERBOHREN', tool: spot, cut, lines });
  }
  const byTool = new Map<CamTool, { h: Hole; z: number; pin?: boolean }[]>();
  for (const { h, tool, z, pin } of list) (byTool.get(tool) ?? byTool.set(tool, []).get(tool)!).push({ h, z, pin });
  for (const [tool, all] of byTool) {
    const cut = cutData(tool, 'drill', mat, limits);
    // Holes not of the drill's own Ø (a pin plate's drills are chosen so), past what the model's facets can be off
    // (HOLE_READ): the Ø drawn and the drill's, once each.
    const sizes = [...new Set(all.filter((x) => !x.pin && Math.abs(x.h.r * 2 - tool.diameter) > HOLE_READ).map((x) => Math.round(x.h.r * 200) / 100))].map((d) => ({ d, used: tool.diameter }));
    const hs = o.legacy ? all : nearestOrder(all);
    const lines = [`G00 G90 X${n3(hs[0].h.c[0])} Y${n3(hs[0].h.c[1])} S${cut.s} M03`, `G00 Z${n3(clear)}`];
    const rows = hs.map(({ h, z }) => {
      const s = surface(h);
      return { h, z, s, ...holeCycle(s - z, tool.diameter, mat, o) };
    });
    // Each hole's cycle and why (the owner's rule), before the drilling.
    if (!o.legacy) rows.forEach((r, i) => lines.push(`(HOLE ${i + 1} AT ${n3(r.h.c[0])}/${n3(r.h.c[1])}: ${r.why})`));
    let before = 'G98';
    rows.forEach((r, i) => {
      const next = rows[i + 1];
      // Back to R only where the way on to the next hole at R is proven clear (else to the start height).
      const back = !o.legacy && o.g99 && next && clearAt?.(r.h.c, next.h.c, r.s, tool.diameter / 2) ? 'G99' : 'G98';
      // After a hole that stayed at R, a control may take R as the start height a G98 goes back to: over this hole at
      // R (that way is proven), up, the cycle again from there, so the way on is at the start height however it is read.
      if (back === 'G98' && before === 'G99' && next) lines.push('G80', `G00 X${n3(r.h.c[0])} Y${n3(r.h.c[1])}`, `G00 Z${n3(clear)}`);
      before = back;
      const q = r.cycle === 'G81' ? '' : ` Q${n3(Math.min(peckOf(cut.q, tool.diameter, mat), r.s - r.z))}`;
      lines.push(`${back} ${r.cycle} X${n3(r.h.c[0])} Y${n3(r.h.c[1])} Z${n3(r.z)} R${n3(rOf(r.s))}${q} F${cut.fz}.`);
    });
    lines.push('G80');
    ops.push({ kind: 'drill', purpose: list.some((x) => x.tool === tool && x.pin) ? 'pinHoles' : 'drill', name: `BOHREN_${mm(tool.diameter)}MM`, tool, cut, lines, ...(sizes.length ? { sizes } : {}) });
  }
  return ops;
}

/**
 * How steeply an end mill ramps into material (it never plunges straight into it): 15° in the SF Ø
 * range per material where the shop's engineers go in that steeply (15-20° ramps or straight plunges,
 * in two programs or more of the library), else 5°. The high-feed mills (SFH), the mills over Ø8 and
 * the smallest ones never go into material in the library (they go down beside it).
 */
const STEEP: Partial<Record<string, [number, number]>> = { ALU: [2, 8], FH: [3, 8], PCGF: [1, 8], PEEK: [2, 4], POM: [3, 8], RESOPAL: [3, 8] };
const steepOf = (tool: CamTool, mat: string) => {
  const s = STEEP[mat];
  // Only the shop's own (template) mills: a machine's mill without one has nothing in the library to go by (a review finding).
  return tool.type === 'SF' && !!tool.template && !!s && tool.diameter >= s[0] - 1e-6 && tool.diameter <= s[1] + 1e-6;
};
const rampOf = (tool: CamTool, mat: string) => Math.tan(((steepOf(tool, mat) ? 15 : 5) * Math.PI) / 180);
/** You: those mills go straight down into POM, FH and RESOPAL (the engineers' 2 mm plunges at the entry feed), not into the others. */
const PLUNGES = new Set(['POM', 'FH', 'RESOPAL']);
/**
 * How deep they go straight into material: the engineers' plunges (Z-1.75 to Z-3.75, Z2 to Z-2), a deeper pass ramping
 * the rest; in POM a whole pass (you).
 */
const plungeMm = (mat: string) => (mat === 'POM' ? Infinity : 2);
const plungesInto = (tool: CamTool, mat: string) => PLUNGES.has(mat) && steepOf(tool, mat);
/**
 * You (2026-12-03: "do as you recommend", asked "may an end mill of the hole's own Ø plunge straight down in aluminium
 * and PC GF? [...] I recommend allowing it when a drilled hole is underneath"): there too an end mill of a hole's own Ø
 * goes straight down onto a hole this clamping's drills made under its centre (a counterbore over its hole, a flat
 * floor's drill point), as the engineers do 51 times of 51. An allowance of its own for that mill on that hole: never
 * into solid material, which PLUNGES alone allows.
 */
const ONTO_HOLE = new Set(['ALU', 'PCGF']);
/** One point as a ring: milling() feeds straight down there pass by pass, lifted out between two, nothing sideways. */
const downAt = (c: P2, from?: number): Ring => ({ pts: [c], closed: false, outside: false, ...(from === undefined ? {} : { from }) });
type P3 = [number, number, number];
const dist2 = (a: P2, b: P2) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/**
 * Down from z0 to z1 at `slope` (dz per mm) from `start`, through the vertices `next(k)` gives
 * (k = 0, 1, …): the points passed, where it ends, and the vertex it was heading for.
 */
function ramp(start: P2, next: (k: number) => P2, z0: number, z1: number, slope: number): { pts: P3[]; end: P2; k: number } {
  const L = Math.max(0.01, (z0 - z1) / slope);
  const pts: P3[] = [];
  let p = start;
  let s = 0;
  for (let k = 0; k < 1_000_000; k++) {
    const q = next(k);
    const d = dist2(p, q);
    if (s + d >= L) {
      const t = d > 1e-9 ? (L - s) / d : 0;
      const end: P2 = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      pts.push([end[0], end[1], z1]);
      return { pts, end, k };
    }
    s += d;
    pts.push([q[0], q[1], z0 - ((z0 - z1) * s) / L]);
    p = q;
  }
  return { pts, end: p, k: 0 };
}

/**
 * Down from z0 to z1 back and forth over an open piece's first stretch, at `slope`: there and back over as
 * much of it as the ramp still needs (the whole piece, then a shorter stretch, when it is shorter). It ends
 * at the piece's start at z1, where the pass along it begins (the shop's zigzag: no walk back), no longer
 * than the ramp needs.
 */
export function zigzag(pts: P2[], z0: number, z1: number, slope: number): P3[] {
  const need = Math.max(0.01, (z0 - z1) / slope);
  const whole = pts.reduce((t, p, i) => (i ? t + dist2(pts[i - 1], p) : 0), 0);
  // The vertices within D of the start, and the point at D.
  const stretch = (D: number): P2[] => {
    const there: P2[] = [pts[0]];
    for (let i = 1, s = 0; i < pts.length; i++) {
      const d = dist2(pts[i - 1], pts[i]);
      if (s + d >= D - 1e-9) {
        const t = d > 1e-9 ? (D - s) / d : 0;
        there.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]);
        break;
      }
      there.push(pts[i]);
      s += d;
    }
    return there;
  };
  const out: P3[] = [];
  let [s, p, rest] = [0, pts[0], need];
  while (rest > 1e-6 && whole > 1e-9) {
    const there = stretch(Math.min(whole, rest / 2));
    for (const q of [...there.slice(1), ...there.slice(0, -1).reverse()]) {
      s += dist2(p, q);
      p = q;
      out.push([q[0], q[1], z0 - ((z0 - z1) * Math.min(s, need)) / need]);
    }
    rest = need - s;
  }
  if (out.length) out[out.length - 1][2] = z1;
  return out;
}

const perimeter = (g: Ring) => g.pts.reduce((t, p, i) => (i || g.closed ? t + dist2(g.pts[i ? i - 1 : g.pts.length - 1], p) : t), 0);

/** One level of an end mill: its rings, the level's bottom and top, and the part there (never touched). */
interface Work {
  z: number;
  above: number;
  rings: Ring[];
  keep: Region;
  /** Rings already cut at this level by an earlier operation (finishing enters from the roughing's). */
  done?: Ring[];
  /** Below the jaws: pockets only. Thin walls here (a seal cage's, under THIN mm). */
  inside?: boolean;
  thin?: Region;
  /** Its walls get a finishing pass. */
  finish?: boolean;
  /** Where its walls are finished, seen from the top: along the picked walls and a seal cage's thin ones. */
  zone?: Region;
}

/** The spacer the shop puts in the moving jaw (mm; docs/knowledge: 15 mm at Y- in 4 programs, 20 in 1). */
const SPACER_Y = 15;
/** The spacers the designer may put in a jaw (mm): the shop's 15 (and 20 and 50 when needed, the owner). */
const SPACERS_Y = [15, 20, 50] as const;
/** Radial stock the roughing leaves on the walls for the finishing (mm). */
const ALLOW = 0.15;
/** A seal cage's walls thinner than this are cut gently (mm). */
const THIN = 3;
/** The families whose precise contour is shown on the part (zones). */
const PRECISE: PartType[] = ['topPlate', 'contourInsert', 'sealCage'];

/** Thickness of the thinnest wall in a region (twice the deepest it can be shrunk). */
function thickness(region: Region): number {
  let lo = 0;
  let hi = THIN / 2;
  for (let i = 0; i < 8; i++) {
    const m = (lo + hi) / 2;
    if (area(offset(region, -m)) > 0.01) lo = m;
    else hi = m;
  }
  return Math.max(0.2, 2 * lo);
}

/**
 * Where a ring can be entered from the side: from a ring already cut down to this level (its path
 * is clear to the bottom), the nearest pair of points no more than two step-overs apart, the
 * straight move between them clear of the part.
 */
function sideEntry(g: Ring, done: Ring[], r: number, ae: number, keep: Region): { from: P2; at: number } | null {
  let best: { from: P2; at: number; d: number } | null = null;
  // An open piece is entered at one of its ends (it is cut from there), a closed ring anywhere.
  const at = g.closed ? g.pts.map((_, i) => i) : [0, g.pts.length - 1];
  for (const o of done)
    for (const p of o.pts)
      for (const i of at) {
        const d = dist2(p, g.pts[i]);
        if (d <= 2 * ae + 0.5 && (!best || d < best.d)) best = { from: p, at: i, d };
      }
  if (!best) return null;
  const b: { from: P2; at: number; d: number } = best;
  // The tool sweeping straight across must not touch what stays.
  if (area(intersection(swept([{ pts: [b.from, g.pts[b.at]], closed: false, outside: false }], r - 0.03), keep)) > 0.001) return null;
  return { from: b.from, at: b.at };
}

/**
 * You (Beta 2): one place finished to its bottom before the same mill goes to the next, not a level of each in
 * turn. The rings grouped by where they lie seen from the top (what the tool sweeps; a ring that touches two
 * places joins them, cut level by level then), each group top down. `fresh`: a group's first level.
 */
export function byPlace(work: Work[], r: number): (Work & { fresh?: boolean })[] {
  type Group = { foot: Region; box: number[]; items: { w: Work; ring: Ring; i: number }[] };
  const groups: Group[] = [];
  const meet = (a: number[], b: number[]) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
  const join = (a: number[], b: number[]) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  let i = 0;
  for (const w of work)
    for (const ring of w.rings) {
      const box = ring.pts.reduce((b, p) => [Math.min(b[0], p[0] - r), Math.min(b[1], p[1] - r), Math.max(b[2], p[0] + r), Math.max(b[3], p[1] + r)], [Infinity, Infinity, -Infinity, -Infinity]);
      const foot = swept([ring], r);
      const hit = groups.filter((g) => meet(g.box, box) && area(intersection(g.foot, foot)) > 1e-3);
      let g = hit[0];
      if (!g) groups.push((g = { foot: [], box, items: [] }));
      for (const o of hit.slice(1)) {
        g.items.push(...o.items);
        g.foot = union(g.foot, o.foot);
        g.box = join(g.box, o.box);
        groups.splice(groups.indexOf(o), 1);
      }
      g.items.push({ w, ring, i: i++ });
      g.foot = union(g.foot, foot);
      g.box = join(g.box, box);
    }
  return groups.flatMap((g) => {
    const out: (Work & { fresh?: boolean; from: Work })[] = [];
    for (const it of g.items.sort((p, q) => q.w.z - p.w.z || p.i - q.i)) {
      const last = out[out.length - 1];
      if (last?.from === it.w) last.rings.push(it.ring);
      else out.push({ ...it.w, rings: [it.ring], from: it.w, fresh: !out.length });
    }
    return out;
  });
}

/**
 * An end mill's rings, level by level, top down. Each ring is run in passes no deeper than the
 * tool's own depth per pass (its ring is clear of the part at every height above its level).
 * It never plunges into material: the first ring of a level ramps down along itself (a closed
 * one round and round, an open one back and forth), straight down only where its whole circle is
 * in the air (`material`: what is there between two heights at the start of the setup). Every
 * next ring is entered from the side, out of a ring already cut to the bottom (sideEntry): down
 * in that ring's path by rapid to 1 mm above the pass, across, round, and lifted and over by
 * rapid for an open piece's next pass (never back over the cut at feed).
 */
/**
 * A closed ring that is a circle smaller than the tool (a hole a little wider than the mill: the owner's "micro loop"),
 * every point within 0.005 mm of it: its centre (a least-squares fit), radius and way round; else null.
 */
export function microCircle(pts: P2[], toolR: number): { c: P2; r: number; ccw: boolean } | null {
  const n = pts.length;
  if (n < 6) return null;
  // Kasa fit: x² + y² + D x + E y + F = 0 by least squares (normal equations, 3 x 3).
  let [sx, sy, sxx, syy, sxy, sz, sxz, syz] = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const [x, y] of pts) {
    const z = x * x + y * y;
    sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sz += z; sxz += x * z; syz += y * z;
  }
  const A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]];
  const b = [-sxz, -syz, -sz];
  const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d0 = det(A);
  if (Math.abs(d0) < 1e-12) return null;
  const col = (k: number) => A.map((row, i) => row.map((v, j) => (j === k ? b[i] : v)));
  const [D, E, F] = [det(col(0)) / d0, det(col(1)) / d0, det(col(2)) / d0];
  const c: P2 = [-D / 2, -E / 2];
  const r = Math.sqrt(Math.max(0, c[0] * c[0] + c[1] * c[1] - F));
  if (r < 0.005 || r >= toolR || pts.some((p) => Math.abs(dist2(p, c) - r) > 0.005)) return null;
  let a = 0;
  for (let i = 0; i < n; i++) a += pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1];
  return { c, r, ccw: a > 0 };
}

function milling(tool: CamTool, planned: Work[], mat: string, limits: Limits, stockTop: number, clear: number, material: (lo: number, hi: number) => Region, purpose: Purpose, upTo?: (ring: Ring, z: number) => number | null, raised?: (ring: Ring, z: number, top: number) => void, helix = false): CamOp {
  const finish = purpose === 'finish' || purpose === 'contour' || purpose === 'thinWalls';
  // Each ring with as few points as keep its own within 0.005 mm (finishing 0.002), not every facet and
  // step of the model's curves (CAM AI wrote 27 % of its roughing moves under 0.01 mm, the shop 2 %).
  // The roughing's rings a finishing enters from, as the roughing wrote them.
  const fewer = (tol: number) => (g: Ring): Ring => ({ ...g, pts: simplify(g.pts, tol, g.closed) });
  const work = byPlace(planned.map((w) => ({ ...w, rings: w.rings.map(fewer(finish ? 0.002 : 0.005)), done: w.done?.map(fewer(0.005)) })), tool.diameter / 2);
  const cut = cutData(tool, finish ? 'finish' : 'pocket', mat, limits);
  // Round the outside the tool takes at most a step-over of material: the shop's contour depths
  // (much deeper than in a pocket, where the first ring is a full slot). Finishing: one cut.
  const side = finish ? cut : cutData(tool, 'contour', mat, limits);
  // A thin wall (seal cage): half the depth, 70 % of the feed, the spindle 20 % faster (a thinner
  // chip, less push on the wall).
  // And the wall (t thick, the cut's depth high, as wide as the cut) must not bend over 0.01 mm
  // under it: slower still if it would (physics.ts).
  const gentle = (c: Cut, t: number): Cut => {
    const ap = Math.max(0.2, Math.round(c.ap * 50) / 100);
    const s = Math.min(limits.maxRpm, Math.round((c.s * 1.2) / 50) * 50);
    let k = 0.7;
    const { kc, E } = materialData(mat);
    const bend = wallDeflection(PEAK * millForce(kc, ap, c.ae, c.f * k, s, tool.diameter), ap, t, Math.max(ap, tool.diameter), E);
    if (bend > DEFLECTION.finish) k = Math.max(0.3 * 0.7, (k * DEFLECTION.finish) / bend);
    return { ...c, ap, s, f: Math.max(10, Math.round((c.f * k) / 10) * 10), fz: Math.max(10, Math.round((c.fz * k) / 10) * 10) };
  };
  const r = tool.diameter / 2;
  const slope = rampOf(tool, mat);
  const straight = plungesInto(tool, mat);
  const airCache = new Map<string, Region>();
  const inAir = (p: P2, lo: number, hi: number) => {
    const key = `${lo.toFixed(3)}:${hi.toFixed(3)}`;
    let m = airCache.get(key);
    if (!m) airCache.set(key, (m = offset(material(lo, hi), r - 0.05)));
    return inside(m, p) === 0;
  };
  const xy = (p: P2) => `X${n3(p[0])} Y${n3(p[1])}`;
  const xyz = (p: P3) => `X${n3(p[0])} Y${n3(p[1])} Z${n3(p[2])}`;
  const first = work[0].rings[0].pts[0];
  const lines = [`G00 G90 X${n3(first[0])} Y${n3(first[1])} S${cut.s} M03`, `G00 Z${n3(clear)}`];
  let rpm = cut.s;
  let prevZ = stockTop;
  // Where the last ring left the tool, as written: the next one entered right there at that depth goes on from it,
  // with no lift and plunge back to the same place.
  let here: { at: string; z: string } | null = null;
  for (const { z, above, rings, keep, done: before, fresh } of work) {
    // A new place: nothing of it cut yet, whatever depth the last one went to.
    if (fresh) prevZ = stockTop;
    const top0 = Math.min(above, prevZ);
    const done: Ring[] = [...(before ?? [])];
    for (const ring of rings) {
      const c = ring.thin ? gentle(ring.outside ? side : cut, ring.thin) : ring.outside ? side : cut;
      // The spindle speed of this ring's cut (a gentle one runs faster).
      if (c.s !== rpm) lines.push(`S${(rpm = c.s)}`);
      // Ground a smaller mill takes above this level later is still there under this ring: from its top.
      const top = Math.min(Math.max(top0, upTo?.(ring, z) ?? -Infinity), ring.from ?? Infinity);
      // Run from above its own level: the ring as cut and where from.
      if (top > above + 1e-6) raised?.(ring, z, top);
      const n = Math.max(1, Math.ceil((top - z) / c.ap - 1e-6));
      const passes = Array.from({ length: n }, (_, i) => top - ((top - z) * (i + 1)) / n);
      // Finishing looks through all the roughing's rings at this level (its rings lie next to them).
      const entry = done.length ? sideEntry(ring, finish ? done : done.slice(-4), r, c.ae, keep) : null;
      done.push(ring);
      if (entry) {
        // Start the ring where it is entered (an open piece from its nearer end).
        const pts = ring.closed ? [...ring.pts.slice(entry.at), ...ring.pts.slice(0, entry.at)] : entry.at ? [...ring.pts].reverse() : ring.pts;
        const q = pts[0];
        let fset = false;
        const feed = () => (fset ? '' : ((fset = true), ` F${c.f}.`));
        let zNow = clear;
        passes.forEach((pz, pi) => {
          // Already at the entry at this depth (the last piece ended there): straight on into this ring.
          const on = (!pi || !ring.closed) && here?.at === xy(entry.from) && here.z === n3(pz);
          here = null;
          if (on) {
            lines.push(`G01 ${xy(q)} F${c.fz}.`);
            zNow = pz;
          } else {
            // Over the entry in the cut ring's path, first and after an open piece (lifted and over by
            // rapid as the shop does, never back over the cut at feed).
            if (!pi || !ring.closed) lines.push(`G00 Z${n3((zNow = clear))}`, `G00 ${xy(entry.from)}`);
            // Down in that path (its disc is cut to the level's bottom) by rapid, the last mm at the entry
            // feed, across into this ring, round.
            if (zNow - pz > 1 + 1e-6) lines.push(`G00 Z${n3(pz + 1)}`);
            lines.push(`G01 Z${n3(pz)} F${c.fz}.`, `G01 ${xy(q)}`);
          }
          fset = false;
          for (const p of pts.slice(1)) lines.push(`G01 ${xy(p)}${feed()}`);
          zNow = pz;
          // A closed ring: back across to the entry for its next pass.
          if (ring.closed && pi < passes.length - 1) lines.push(`G01 ${xy(q)}`, `G01 ${xy(entry.from)} F${c.fz}.`);
          else if (ring.closed) lines.push(`G01 ${xy(q)}`);
          here = { at: xy(ring.closed ? q : pts[pts.length - 1]), z: n3(pz) };
        });
        continue;
      }
      const pts = ring.pts;
      const m = pts.length;
      const tiny = m < 2 || perimeter(ring) < 1;
      // The owner's hole rule: a ring that is a circle smaller than the tool is written as arcs, a helix one G02/G03 a
      // turn down (never steeper than the ramp) and one full circle a level, not hundreds of tiny G01 chords.
      const circ = helix && ring.closed ? microCircle(pts, tool.diameter / 2) : null;
      const arc = (to: P2, z?: number) => `${circ!.ccw ? 'G03' : 'G02'} ${xy(to)}${z === undefined ? '' : ` Z${n3(z)}`} I${n3(circ!.c[0] - to[0])} J${n3(circ!.c[1] - to[1])}`;
      let at: P2 = pts[0];
      // Vertex index the closed ring continues from (the ramp ends between two of them).
      let k0 = 0;
      let zAt = top;
      lines.push(`G00 Z${n3(clear)}`, `G00 ${xy(at)}`, `G00 Z${n3(Math.max(top, prevZ) + 1)}`);
      passes.forEach((pz, pi) => {
        const from = pi ? passes[pi - 1] : top;
        const enter = pi === 0 || !ring.closed;
        if (enter && pi > 0) lines.push(`G00 Z${n3(clear)}`, `G00 ${xy(pts[0])}`, `G00 Z${n3(from + 1)}`);
        if (enter) {
          at = pts[0];
          k0 = 0;
          zAt = from;
          // Down to the material's top here (cleared above it) at the entry feed.
          lines.push(`G01 Z${n3(from)} F${c.fz}.`);
        }
        // Its whole circle in the air (or no ring to ramp along): straight down. A plunging material: straight down
        // plungeMm into it at most, the rest ramped.
        const z0 = tiny || (enter && inAir(pts[0], pz, from)) ? pz : straight ? Math.max(pz, (ring.closed ? zAt : from) - plungeMm(mat)) : null;
        if (z0 !== null) lines.push(`G01 Z${n3(z0)} F${c.fz}.`);
        const zs = z0 ?? (ring.closed ? zAt : from);
        if (zs > pz + 1e-6) {
          if (circ) {
            const turns = Math.max(1, Math.ceil((zs - pz) / slope / (2 * Math.PI * circ.r) - 1e-9));
            for (let t = 1; t <= turns; t++) lines.push(`${arc(at, zs - ((zs - pz) * t) / turns)}${t === 1 ? ` F${c.fz}.` : ''}`);
          } else if (ring.closed) {
            const start = k0;
            const rp = ramp(at, (k) => pts[(start + 1 + k) % m], zs, pz, slope);
            rp.pts.forEach((p, i) => lines.push(`G01 ${xyz(p)}${i ? '' : ` F${c.fz}.`}`));
            at = rp.end;
            k0 = (start + rp.k) % m;
          } else zigzag(pts, zs, pz, slope).forEach((p, i) => lines.push(`G01 ${xyz(p)}${i ? '' : ` F${c.fz}.`}`));
        }
        zAt = pz;
        // The ring at this depth, from where the tool is back to it.
        let fset = false;
        const feed = () => (fset ? '' : ((fset = true), ` F${c.f}.`));
        if (circ) lines.push(`${arc(at)}${feed()}`);
        else if (ring.closed) {
          for (let i = 1; i <= m; i++) lines.push(`G01 ${xy(pts[(k0 + i) % m])}${feed()}`);
          if (dist2(pts[k0 % m], at) > 1e-6) lines.push(`G01 ${xy(at)}`);
        } else for (const p of pts.slice(1)) lines.push(`G01 ${xy(p)}${feed()}`);
      });
      // Where its last pass left the tool (a closed ring back where its ramp ended, an open piece at its far end).
      here = { at: xy(ring.closed ? at : pts[m - 1]), z: n3(passes[passes.length - 1]) };
    }
    prevZ = z;
  }
  lines.push(`G00 Z${n3(clear)}`);
  return { kind: finish ? 'finish' : 'pocket', purpose, name: `${finish ? 'SCHLICHTEN' : 'FRAESEN'}_${mm(tool.diameter)}MM`, tool, cut, lines };
}

/**
 * Of the chamfer triangles (their index in P, 9 numbers each), the ones a graver's paths ran along: their middle
 * within `reach` of a path seen from the top. Where a path was cut short (the jaws, the part in the way) the
 * chamfer is not taken for cut: a later clamping may still cut it.
 */
export function cutTris(P: ArrayLike<number>, tris: number[], paths: { pts: P2[] }[], reach: number): number[] {
  const near = (p: P2, a: P2, b: P2) => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) <= reach;
  };
  return tris.filter((k) => {
    const m: P2 = [(P[k * 9] + P[k * 9 + 3] + P[k * 9 + 6]) / 3, (P[k * 9 + 1] + P[k * 9 + 4] + P[k * 9 + 7]) / 3];
    return paths.some(({ pts }) => pts.some((q, i) => (i ? near(m, pts[i - 1], q) : pts.length === 1 && near(m, q, q))));
  });
}

/**
 * The 90° graver's paths for 45° chamfers (setup frame, heights lo..hi): its tip E under the
 * chamfer and E off the wall below it, so its cone lies on the chamfer. Only along the edges
 * that have one, and only where the cone and the shank touch nothing else of the part. Below
 * the jaw limit only inside the part's outline (the stock and jaws are outside there).
 */
function chamferPaths(P: Float32Array, bands: { lo: number; hi: number }[], R: number, jawLimit: number, only?: Region[], floor = -Infinity, tipIn?: Region[]): { paths: { z: number; pts: P2[]; top: number }[]; missed: Region[] } {
  const out: { z: number; pts: P2[]; top: number; key: string }[] = [];
  const missed: Region[] = [];
  for (const [bi, { lo, hi }] of bands.entries()) {
    const wall = slice(P, lo - 0.02);
    let band = difference(wall, slice(P, (lo + hi) / 2));
    if (only) band = intersection(band, only[bi] ?? []);
    if (area(band) < 0.05) {
      missed.push([]);
      continue;
    }
    // You (2026-12-01, a 45° face at a slot's mouth stepped, not chamfered: the graver's cone, its tip 0.3 under the face,
    // would have cut the step beside it): where that pass is cut short, the tip goes deeper and further out along the
    // face's line (the cone then ends lower, under what it would hit), as long as the cone still spans the face.
    // Deeper 1.55 mm at most, checked every 0.1 mm, and only beside a wall that goes on straight down under the chamfer past
    // the tip (none of the cone's width from what more of the part there is).
    // (`floor`: the deepest tip the graver's length allows, its holder 2 mm over the stock.)
    for (let E = 0.3; E < 1.6 && hi - (lo - E) <= R && (E < 0.31 || lo - E >= floor) && area(band) >= (E < 0.31 ? 0.05 : 0.25); E += 0.25) {
      const t = lo - E;
      const below = E > 0.31 ? difference(slice(P, t - 0.1), wall) : [];
      // Where the tool touches more than its chamfer: at each height its cone (or shank) Ø.
      let hit: Region = [];
      for (let z = E > 0.31 ? t + 0.05 : t + 0.25; z < Math.max(0, hi) + 0.25; z += E > 0.31 ? 0.1 : 0.25) hit = union(hit, offset(slice(P, z), Math.min(R, z - t) - 0.05));
      let where = difference(offset(band, E + 0.3), hit);
      if (area(below) > 0.01) where = difference(where, offset(below, R));
      if (t < jawLimit) where = intersection(where, filled(wall));
      if (tipIn) where = intersection(where, tipIn[bi] ?? []);
      const loops = offset(wall, E).map((l) => [...l].reverse());
      // The usual pass whole; a deeper one only for 1 mm of chamfer or more (not the crumbs at a cut-short pass's ends).
      const found = add(trim(loops, where).filter((p) => p.length > 1 && (E < 0.31 || perimeter({ pts: p, closed: false, outside: false }) >= 1)), t, hi);
      if (found.length) band = difference(band, swept(found.map((pts) => ({ pts, closed: false, outside: false })), E + hi - lo + 0.05));
    }
    missed.push(area(band) >= 0.25 ? band : []);
  }
  return { paths: out.map(({ z, pts, top }) => ({ z, pts, top })), missed };

  function add(found: P2[][], t: number, hi: number): P2[][] {
    // Pieces that meet (a loop's seam): one pass, no lift and plunge at the same point.
    const pieces: (P2[] | null)[] = found;
    const meet = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
    for (let i = 0; i < pieces.length; i++)
      for (let j = 0; j < pieces.length; j++) {
        const [a, b] = [pieces[i], pieces[j]];
        if (i !== j && a && b && meet(a[a.length - 1], b[0])) {
          pieces[i] = [...a, ...b.slice(1)];
          pieces[j] = null;
          j = -1;
        }
      }
    const kept: P2[][] = [];
    for (const pts of pieces) {
      if (!pts) continue;
      kept.push(pts);
      // A faceted chamfer's bands that share its foot give the same loop at the same depth: once, from the highest approach.
      const key = `${n3(t)}|${pts.map((p) => `${n3(p[0])},${n3(p[1])}`).join(' ')}`;
      const same = out.find((o) => o.key === key);
      if (same) same.top = Math.max(same.top, hi);
      else out.push({ z: t, pts, top: hi, key });
    }
    return kept;
  }
}

/** Triangles seen from above (setup frame): the region they cover, grown d mm. */
function footprint(P: ArrayLike<number>, tris: number[], d: number): Region {
  const loops = tris.map((k): P2[] => {
    const q: P2[] = [0, 1, 2].map((c) => [P[k * 9 + c * 3], P[k * 9 + c * 3 + 1]]);
    // One winding for all (the union is non-zero): a triangle facing the other way would cancel its neighbour.
    return (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]) < 0 ? q.reverse() : q;
  });
  return offset(union(loops), d);
}

/**
 * Where the graver's tip may run for chamfer triangles (setup frame): each face's own triangles seen from above, swept
 * 2 mm the way it faces (its normal's level part: the side the tip lies on, E off the edge, 1.55 at the most). A flat face
 * whole; a curved one (a countersink's cone) triangle by triangle. Faces by the model's exact face of each triangle.
 */
function tipSide(P: ArrayLike<number>, tris: number[], faceOf?: ArrayLike<number>): Region {
  const level = (k: number): P2 | null => {
    const [a, b, c] = [0, 1, 2].map((j) => [P[k * 9 + j * 3], P[k * 9 + j * 3 + 1], P[k * 9 + j * 3 + 2]]);
    const [u, v] = [b.map((x, i) => x - a[i]), c.map((x, i) => x - a[i])];
    const n: P2 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2]];
    const len = Math.hypot(n[0], n[1]);
    return len > 1e-12 ? [n[0] / len, n[1] / len] : null;
  };
  const by = new Map<number, number[]>();
  for (const k of tris) {
    const id = faceOf ? faceOf[k] : -1 - k;
    (by.get(id) ?? by.set(id, []).get(id)!).push(k);
  }
  const swept: Region = [];
  for (const ts of by.values()) {
    const dirs = ts.map((k) => ({ k, d: level(k) })).filter((x): x is { k: number; d: P2 } => x.d !== null);
    if (!dirs.length) continue;
    const flat = dirs.every((x) => x.d[0] * dirs[0].d[0] + x.d[1] * dirs[0].d[1] > Math.cos((5 * Math.PI) / 180));
    if (flat) swept.push(...dragged(footprint(P, dirs.map((x) => x.k), 0.05), dirs[0].d, 2));
    else for (const x of dirs) swept.push(...dragged(footprint(P, [x.k], 0.05), x.d, 2));
  }
  return union(swept);
}

/** The shop's deburring (ENTGRATEN): the graver's tip this deep under the face, its axis this far outside the edge (mm). */
const DEBURR = { depth: 0.3, off: 0.2 };

/**
 * The deburring paths round the top face (z 0 of P): along every sharp edge, a 0.1 mm break (the
 * 90° graver of tip radius 0 at DEBURR). Where the cone would take more than that at any height (an
 * edge the model chamfers or rounds, a wall leaning out) the path is left out; and round what stands
 * `solid` there in this clamping where the model is open (a shape kept for later, a hole not made yet).
 */
function deburrPaths(P: Float32Array, R: number, sideStock = 0, solid: Region = []): { z: number; pts: P2[]; top: number }[] {
  const t = -DEBURR.depth;
  // The walls as cut: the operator's side stock stands on them.
  const at = (z: number) => (sideStock ? offset(slice(P, z), sideStock) : slice(P, z));
  const edge = at(-0.01);
  if (area(edge) < 0.05) return [];
  // At each height the cone (radius z - t) may reach DEBURR.off short of its radius into the material, no more.
  let hit: Region = solid.length ? offset(solid, DEBURR.off + 0.3) : [];
  for (let z = t + 0.05; z < 0.001; z += 0.05) {
    const r = Math.min(R, z - t, DEBURR.off) - 0.02;
    if (r > 0) hit = union(hit, offset(at(Math.min(z, -0.01)), r));
  }
  const loops = offset(edge, DEBURR.off).map((l) => [...l].reverse());
  const where = difference(offset(edge, DEBURR.off + 0.3), hit);
  return trim(loops, where)
    .filter((pts) => pts.length > 1)
    .map((pts) => ({ z: t, pts, top: 0 }));
}

function chamfering(tool: CamTool, paths: { z: number; pts: P2[]; top: number }[], mat: string, limits: Limits, clear: number, name = 'FASE'): CamOp {
  const cut = cutData(tool, name === 'FASE' ? 'chamfer' : 'deburr', mat, limits);
  const lines = [`G00 G90 X${n3(paths[0].pts[0][0])} Y${n3(paths[0].pts[0][1])} S${cut.s} M03`];
  for (const { z, pts, top } of paths) {
    // Down over the chamfer's top (clear of the corner it is about to take off), then in.
    lines.push(`G00 Z${n3(clear)}`, `G00 X${n3(pts[0][0])} Y${n3(pts[0][1])}`, `G00 Z${n3(top + 1)}`, `G01 Z${n3(z)} F${cut.fz}.`);
    pts.slice(1).forEach((p, i) => lines.push(`G01 X${n3(p[0])} Y${n3(p[1])}${i ? '' : ` F${cut.f}.`}`));
  }
  lines.push(`G00 Z${n3(clear)}`);
  return { kind: 'chamfer', purpose: 'chamfer', name, tool, cut, lines };
}

/**
 * H5 (you): a corner-rounding mill round a rounded edge's loop, as the shop's programs run it (SCHL-RADIUS, R2 and R3):
 * one pass, its tip the radius under the edge's top and its tip's radius off the wall. Plunged where it starts: its
 * profile widens upward, so a plunge takes no more than the pass. Climb milling, the material on its right.
 */
function rounding(tool: CamTool, paths: { z: number; top: number; pts: P2[] }[], mat: string, limits: Limits, clear: number): CamOp {
  const cut = cutData(tool, 'radius', mat, limits);
  const lines = [`G00 G90 X${n3(paths[0].pts[0][0])} Y${n3(paths[0].pts[0][1])} S${cut.s} M03`];
  for (const { z, top, pts } of paths) {
    lines.push(`G00 Z${n3(clear)}`, `G00 X${n3(pts[0][0])} Y${n3(pts[0][1])}`, `G00 Z${n3(top + 1)}`, `G01 Z${n3(z)} F${cut.fz}.`);
    pts.slice(1).forEach((p, i) => lines.push(`G01 X${n3(p[0])} Y${n3(p[1])}${i ? '' : ` F${cut.f}.`}`));
  }
  lines.push(`G00 Z${n3(clear)}`);
  return { kind: 'finish', purpose: 'round', name: `SCHL-RADIUS_R${mm(roundingOf(tool) ?? 0)}`, tool, cut, lines };
}

/** A loop's signed area: positive anticlockwise (an outside), negative clockwise (a hole). */
const signedArea = (l: P2[]) => l.reduce((a, p, i) => a + p[0] * l[(i + 1) % l.length][1] - l[(i + 1) % l.length][0] * p[1], 0) / 2;

/** The largest edge round a corner-rounding mill makes (the shape engine's: over it, the outline's own arc). */
const ROUND_MAX = 5;

/**
 * H5: a clamping's rounded loops: a STEP model's convex rounds lying flat in it on an edge's top side, by radius and
 * top; of the part's loops under them (its wall's), those rounded all round (every mm, just inside the edge 0.26 × the
 * radius under the top: no material, as an equal round leaves; a smaller one or a sharp edge leaves some), each as the
 * corner-rounding mill's path: the loop its tip's radius off the wall, climb, from the middle of its longest side.
 * Skipped: a loop the tip or the body (over the top) would touch the part on the way round.
 */
function roundedLoops(P: Float32Array, exact: ExactFace[], R: Mat3, t: Vec, done: Set<number>): { r: number; top: number; faces: number[]; loops: { wall: P2[] }[]; runs: P2[][] }[] {
  const groups = new Map<string, { r: number; top: number; faces: ExactFace[] }>();
  for (const e of exact) {
    if (e.kind !== 'cylinder' || e.concave || !e.r || e.r > ROUND_MAX + 0.01 || done.has(e.id) || Math.abs(apply(R, e.n)[2]) > 1e-3) continue;
    const zs = e.tris.flatMap((q) => [P[q * 9 + 2], P[q * 9 + 5], P[q * 9 + 8]]);
    const zt = Math.max(...zs);
    // The edge's top side: its top tangent a radius over its axis (a round under an edge: its axis at its top).
    if (zt - (apply(R, e.at)[2] + t[2]) < 0.9 * e.r) continue;
    const key = `${e.r.toFixed(3)}|${zt.toFixed(2)}`;
    (groups.get(key) ?? groups.set(key, { r: e.r, top: zt, faces: [] }).get(key)!).faces.push(e);
  }
  return [...groups.values()].map((g) => {
    const tops = slice(P, g.top - 0.26 * g.r);
    // The rounds seen from above, with the blends at their height that are no cylinder (a round along an arc, a corner's):
    // a stretch of wall is a rounded edge only under one. A window's sill at their height has nothing just inside the
    // wall either (a corner-rounding mill was asked for the wall under one, the part's own rounds too short for a pass).
    const lid = [...g.faces, ...exact.filter((e) => e.kind === 'other' && e.tris.every((q) => [2, 5, 8].every((c) => P[q * 9 + c] > g.top - g.r - 0.01 && P[q * 9 + c] < g.top + 0.01)))].flatMap((e) => e.tris.map((q): P2[] => [[P[q * 9], P[q * 9 + 1]], [P[q * 9 + 3], P[q * 9 + 4]], [P[q * 9 + 6], P[q * 9 + 7]]]));
    const under = (q: P2) => lid.some((tri) => inside([tri], q) !== 0);
    const loops: P2[][] = [];
    const runs: P2[][] = [];
    for (const ring of slice(P, g.top - g.r - 0.05)) {
      // Every mm round the wall (on it), and whether the edge over it is rounded there.
      const samples: { p: P2; q: P2; ok: boolean }[] = [];
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 1e-6) return;
        // Away from the material: the material lies left of every loop (outside CCW, holes CW).
        const [nx, ny] = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L];
        for (let s = Math.min(0.5, L / 2); s < L; s += 1) {
          const p: P2 = [a[0] + ((b[0] - a[0]) * s) / L, a[1] + ((b[1] - a[1]) * s) / L];
          const q: P2 = [p[0] - nx * 0.26 * g.r, p[1] - ny * 0.26 * g.r];
          samples.push({ p, q, ok: inside(tops, q) === 0 });
        }
      });
      const bad = samples.filter((x) => !x.ok).length;
      if (!samples.length) continue;
      if (bad <= 0.02 * samples.length) {
        loops.push(ring);
        continue;
      }
      // You (2026-11-30, A054): rounded on part of it only: each stretch rounded (3 radii long at the least), as an open
      // path along the wall, for the corner-rounding mill too (the caller sees it run clear of what stays sharp).
      const start = samples.findIndex((x) => !x.ok);
      const order = [...samples.slice(start), ...samples.slice(0, start)];
      let cur: P2[] = [];
      // Split where the wall turns (over 30°): the end of a round meets a sharp edge round the corner, its few samples
      // there no stretch of their own (the mill turning down that wall cut its sharp top), each straight-ish piece its own.
      const keep = (pts: P2[]) => {
        let piece: P2[] = [];
        const flush = () => piece.length > 1 && piece.length >= 3 * g.r && runs.push(piece);
        pts.forEach((p, i) => {
          if (piece.length >= 2) {
            const [a, b] = [piece[piece.length - 2], piece[piece.length - 1]];
            const turn = Math.abs(Math.atan2((b[0] - a[0]) * (p[1] - b[1]) - (b[1] - a[1]) * (p[0] - b[0]), (b[0] - a[0]) * (p[0] - b[0]) + (b[1] - a[1]) * (p[1] - b[1])));
            if (turn > Math.PI / 6) {
              flush();
              piece = [];
            }
          }
          piece.push(p);
          if (i === pts.length - 1) flush();
        });
      };
      for (const x of [...order, order[0]]) {
        if (x.ok && under(x.q)) cur.push(x.p);
        else {
          keep(cur);
          cur = [];
        }
      }
    }
    return { r: g.r, top: g.top, faces: g.faces.map((f) => f.id), loops: loops.map((wall) => ({ wall })), runs };
  }).filter((g) => g.loops.length || g.runs.length);
}

/**
 * A ball end mill over a clamping's flat slopes from the top (you, 2026-11-27), finished to a 0.01 mm scallop. First down
 * to them 0.5 mm at a time (square to the slope), from what the end mills' levels leave there (their step down × the
 * slope's cosine), a radius apart; zigzag, each pass at one Z, from 1 mm past the face's edges.
 */
function ballFinish(tool: CamTool, slopes: Slope[], P: Float32Array, mat: string, limits: Limits, clear: number, stepDown: number): CamOp {
  const cut = cutData(tool, 'ball', mat, limits);
  const r = tool.diameter / 2;
  const lines: string[] = [];
  for (const s of slopes) {
    // The end mills' levels leave steps on it, up to a level apart: that × the slope's cosine square to it (and the grid's margin);
    // on a rounded edge never more than the square corner its round replaces (0.42 R off it).
    const most = Math.min(stepDown * s.n[2], s.round ? 0.42 * s.round.R : Infinity) + 0.1;
    const stocks: number[] = [];
    for (let d = Math.ceil(most / 0.5) * 0.5; d > 0.25; d -= 0.5) stocks.push(d);
    for (const stock of [...stocks, 0]) {
      // Roughing: a radius apart (its scallop 0.134 r); finishing: 0.01 mm.
      const passes = slopePasses(P, s, r, stock ? r * (1 - Math.sqrt(0.75)) : 0.01, stock);
      passes.forEach((p, i) => {
        // A rounded edge's passes come in their order and way, with their link round the edge (slopes.ts: roundPasses).
        const [a, b] = i % 2 && !s.round ? [p.b, p.a] : [p.a, p.b];
        if (!lines.length) lines.push(`G00 G90 X${n3(a[0])} Y${n3(a[1])} S${cut.s} M03`);
        if (!i) lines.push(`G00 Z${n3(clear)}`, `G00 X${n3(a[0])} Y${n3(a[1])}`, `G00 Z${n3(p.z + 1)}`, `G01 Z${n3(p.z)} F${cut.fz}.`);
        else {
          for (const v of p.via ?? []) lines.push(`G01 X${n3(v[0])} Y${n3(v[1])} Z${n3(v[2])}`);
          lines.push(`G01 X${n3(a[0])} Y${n3(a[1])} Z${n3(p.z)}`);
        }
        lines.push(`G01 X${n3(b[0])} Y${n3(b[1])}${i ? '' : ` F${cut.f}.`}`);
      });
      lines.push(`G00 Z${n3(clear)}`);
    }
  }
  return { kind: 'finish', purpose: 'slope', name: `SCHLICHTEN_KUGEL_R${mm(r)}`, tool, cut, lines };
}

/**
 * A ball end mill round a STEP model's round 3D shapes, in a clamping's frame (phase 3, 3.4). A ball's recess (c its
 * centre, R its radius, top where it opens): levels down its axis, at each the circles from the middle out to where the
 * ball touches the wall, then the wall finished in fine levels (0.01 mm scallop); one plunge when the ball is its size.
 * A dome or a cone pin (top and foot, c the dome's centre): finished round from the top to as low as the ball's tip
 * stays over the foot, at 0.3 mm stock then on size.
 */
/** How far from a dome's or a cone's axis a ball of radius r goes (its 0.3 mm stock pass's edge). */
function ballReach(x: { kind: 'sphere' | 'dome' | 'cone'; c: Vec; R: number; r2?: number; top: number; low: number }, r: number): number {
  if (x.kind === 'dome') {
    const rho0 = x.R + r + 0.3;
    const lowest = Math.acos(Math.min(1, Math.max(-1, (x.low + r + 0.01 - x.c[2]) / rho0)));
    return rho0 * Math.sin(Math.min(lowest, Math.PI / 2)) + r;
  }
  const h = x.top - x.low;
  const half = Math.atan((x.R - (x.r2 ?? 0)) / h);
  const z = x.low + r * (1 - Math.sin(half)) + 0.01;
  return x.R - ((z - x.low) * (x.R - (x.r2 ?? 0))) / h + (r + 0.3) * Math.cos(half) + r;
}

/** Seen from above: how far a point (x, y) is from triangle q of P (0 inside it). */
function distToTri2(c: ArrayLike<number>, P: ArrayLike<number>, q: number): number {
  const v = [0, 1, 2].map((k) => [P[q * 9 + k * 3], P[q * 9 + k * 3 + 1]] as P2);
  const cross = (a: P2, b: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const s = [cross(v[0], v[1]), cross(v[1], v[2]), cross(v[2], v[0])];
  if (s.every((x) => x >= 0) || s.every((x) => x <= 0)) return 0;
  return Math.min(
    ...[0, 1, 2].map((k) => {
      const [a, b] = [v[k], v[(k + 1) % 3]];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const u = Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(c[0] - a[0] - u * dx, c[1] - a[1] - u * dy);
    }),
  );
}

function ballShapes(tool: CamTool, items: { kind: 'sphere' | 'dome' | 'cone'; c: Vec; R: number; r2?: number; top: number; low: number; room: number }[], mat: string, limits: Limits, clear: number): CamOp {
  const cut = cutData(tool, 'ball', mat, limits);
  const r = tool.diameter / 2;
  const lines: string[] = [];
  const at = (x: number, y: number) => `X${n3(x)} Y${n3(y)}`;
  const circle = (c: Vec, rho: number, z: number) => {
    // Chords within 5 µm of the circle.
    const m = rho < 0.01 ? 1 : Math.max(12, Math.ceil((2 * Math.PI) / (2 * Math.acos(Math.max(-1, 1 - 0.005 / rho)))));
    for (let q = 0; q <= m; q++) lines.push(`G01 ${at(c[0] + rho * Math.cos((2 * Math.PI * q) / m), c[1] + rho * Math.sin((2 * Math.PI * q) / m))} Z${n3(z)}`);
  };
  const start = (x: number, y: number, z: number) => {
    if (!lines.length) lines.push(`G00 G90 ${at(x, y)} S${cut.s} M03`);
    lines.push(`G00 Z${n3(clear)}`, `G00 ${at(x, y)}`, `G00 Z${n3(z + 1)}`, `G01 Z${n3(z)} F${cut.fz}.`, `G01 ${at(x, y)} F${cut.f}.`);
  };
  for (const x of items) {
    if (x.kind === 'sphere') {
      const rho0 = Math.max(0, x.R - r);
      const deep = x.c[2] - x.R;
      if (rho0 < 0.02) {
        // The ball its size: one plunge to the recess's bottom.
        start(x.c[0], x.c[1], x.top);
        lines.push(`G01 Z${n3(deep)} F${cut.fz}.`, `G00 Z${n3(clear)}`);
        continue;
      }
      // The wall's highest tangent point: where the recess opens (top), or the ball's centre level if over it.
      const phiMax = Math.acos(Math.min(1, Math.max(0, (x.c[2] - x.top) / x.R)));
      const ap = Math.min(cut.ap, r);
      // Roughing: levels a depth apart, each its circles from the middle out to the ball touching the wall (0.2 mm off).
      for (let tip = x.top - ap; tip > deep + 0.2 - 1e-9; tip -= ap) {
        const zc = tip + r;
        const out = Math.sqrt(Math.max(0, (rho0 - 0.2) ** 2 - Math.min(0, zc - x.c[2]) ** 2));
        start(x.c[0], x.c[1], tip);
        let last = 0;
        for (let rho = Math.min(r, out); rho <= out + 1e-9; rho += r) circle(x.c, (last = Math.min(rho, out)), tip);
        // Out to the wall, unless the last ring was there already (no second lap).
        if (out > 0 && last < out - 1e-6) circle(x.c, out, tip);
      }
      // Finishing: the ball's centre on the sphere R - r round the centre, from the top tangent point down, its tip at the
      // bottom last.
      const step = (2 * Math.sqrt(2 * r * 0.01)) / x.R;
      start(x.c[0] + rho0 * Math.sin(phiMax), x.c[1], x.c[2] - rho0 * Math.cos(phiMax) - r);
      for (let phi = phiMax; phi > 1e-9; phi -= step) circle(x.c, rho0 * Math.sin(phi), x.c[2] - rho0 * Math.cos(phi) - r);
      lines.push(`G01 ${at(x.c[0], x.c[1])} Z${n3(deep)}`, `G00 Z${n3(clear)}`);
      continue;
    }
    for (const stock of [0.3, 0]) {
      if (x.kind === 'dome') {
        const rho0 = x.R + r + stock;
        // Down to where the tip is 0.01 over the foot, or the ball 0.1 off what stands round it.
        const lowest = Math.acos(Math.min(1, Math.max(-1, (x.low + r + 0.01 - x.c[2]) / rho0)));
        const step = (2 * Math.sqrt(2 * r * 0.01)) / (x.R + r);
        // No ring clear of what stands round it: nothing for this dome (the check names what is left), no plunge in the air.
        if (step > lowest + 1e-9 || rho0 * Math.sin(step) + r > x.room - 0.1) continue;
        start(x.c[0], x.c[1], x.c[2] + rho0 - r);
        for (let phi = step; phi <= lowest + 1e-9 && rho0 * Math.sin(phi) + r <= x.room - 0.1; phi += step) circle(x.c, rho0 * Math.sin(phi), x.c[2] + rho0 * Math.cos(phi) - r);
      } else {
        // A cone narrowing up: its surface leans in by `half`; the ball's centre r out along its normal.
        const h = x.top - x.low;
        const half = Math.atan((x.R - (x.r2 ?? 0)) / h);
        const dz = 2 * Math.sqrt(2 * r * 0.01) * Math.cos(half);
        const zs: number[] = [];
        for (let z = x.top; z >= x.low + r * (1 - Math.sin(half)) + 0.01 - 1e-9; z -= dz) zs.push(z);
        let first = true;
        for (const z of zs) {
          const rho = x.R - ((z - x.low) * (x.R - (x.r2 ?? 0))) / h + (r + stock) * Math.cos(half);
          if (rho + r > x.room - 0.1) break;
          const tip = z + (r + stock) * Math.sin(half) - r;
          if (first) start(x.c[0] + rho, x.c[1], tip);
          first = false;
          circle(x.c, rho, tip);
        }
        if (first) continue;
      }
      lines.push(`G00 Z${n3(clear)}`);
    }
  }
  return { kind: 'finish', purpose: 'slope', name: `KUGEL_R${mm(r)}`, tool, cut, lines };
}

/** The outline of a region (min and max X, Y). */
function extent(r: Region): { lo: P2; hi: P2 } | null {
  const pts = r.flat();
  if (!pts.length) return null;
  return { lo: [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1]))], hi: [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))] };
}

/**
 * The faces a later clamping could rest on the jaw tops by (you: "the part's base rests on top of the 45 mm jaws and the
 * part is gripped below it"), as depths under Z0: a face of the part looking down, 3 to 43 mm over the stock's bottom
 * (its body never reaches the table) and 0.5 mm or more under Z0 (the jaw tops' rule), with what stands just over it
 * wider than the body under it by 1 mm or more on both held sides, and that body's held faces the same from its bottom up.
 * k: the held sides across Y as the part lies, or across X (a step the parallels take with the part turned a quarter).
 */
function ledgesOf(P: Float32Array, left: Left, sb: { lo: Vec; hi: Vec }, k: 0 | 1 = 1): number[] {
  const zs = new Set<number>();
  for (let i = 0; i < P.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = P.subarray(i, i + 9);
    if (Math.abs(az - bz) > 1e-4 || Math.abs(az - cz) > 1e-4 || (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) >= -1e-9) continue;
    if (az > -0.5 + 1e-6 || az < sb.lo[2] + 3 - 1e-6 || az > sb.lo[2] + JAW - 2 + 1e-6) continue;
    zs.add(Math.round(az * 100) / 100);
  }
  const e3 = extent(left.at(sb.lo[2], sb.lo[2] + 3));
  if (!e3) return [];
  return [...zs]
    .filter((z) => {
      // Clear of the face by two of the simulation's cells: a slice nearer takes the other side's cells too.
      const gap = Math.max(0.6, 2 * left.skin);
      const below = extent(left.at(z - gap - 0.5, z - gap));
      const above = extent(left.at(z + gap, z + gap + 0.5));
      return !!below && !!above && Math.abs(below.lo[k] - e3.lo[k]) <= 0.2 && Math.abs(below.hi[k] - e3.hi[k]) <= 0.2 && above.lo[k] <= below.lo[k] - 1 && above.hi[k] >= below.hi[k] + 1;
    })
    .map((z) => Math.round(-z * 100) / 100)
    .sort((a, b) => a - b);
}

/**
 * On the parallels by the step whose underside is at z, the part's narrower body hanging between them: the parallels
 * that hold it so, or null. They stand under the Y faces of the band over the step, 0.3 mm in (as the reader puts them),
 * each wholly under the step, as wide as the reader draws them or as the step leaves room for (2 mm at the least); the
 * body clear of them by 0.5 mm and over the vise floor (stepHeight: 5 mm where this clamping still cuts under the step,
 * else 1); the jaws 3 mm or more up the band and 1.3 mm or more under Z0 (the face mill's and the graver's room).
 */
function stepFit(left: Left, sb: { lo: Vec; hi: Vec }, P: Float32Array, z: number, k: 0 | 1 = 1, want?: number, asked = false): { cale: number; grip: number } | null {
  const gap = Math.max(0.6, 2 * left.skin);
  const over = extent(left.at(z + gap, Math.min(z + gap + 3, -1.3)));
  const body = extent(left.at(sb.lo[2], z - gap));
  if (!over || !body) return null;
  // k: the axis across the jaws (Y as the part lies; X: as it would lie turned a quarter in the vise).
  // shortcut: 0.5 mm between the body and a parallel as wide as the reader draws it; on a step the operator picked
  // (you, 2026-12-01: a seal cage's narrow flange, one each side) as thin as 2 mm. The shop's own widths unknown (A066).
  const usual = parallelWidth(over.hi[k] - over.lo[k]);
  const w = asked ? Math.min(usual, body.lo[k] - over.lo[k] - 0.8, over.hi[k] - body.hi[k] - 0.8) : usual;
  if (w < 2 || body.lo[k] < over.lo[k] + 0.3 + w + 0.5 || body.hi[k] > over.hi[k] - 0.3 - w - 0.5) return null;
  const strips = [over.lo[k] + 0.3, over.hi[k] - 0.3 - w].map((a) => (k === 1 ? rect(over.lo[0], a, over.hi[0], a + w) : rect(a, over.lo[1], a + w, over.hi[1])));
  // shortcut: 85 % of each parallel under the step bears it (holes and rounded ends of a flange over them); the shop's own figure unknown.
  // On a step the operator picked, half (a flange's counterbored holes over them).
  if (!strips.every((st) => area(intersection(left.at(z, z + 0.3), st)) >= (asked ? 0.5 : 0.85) * area(st))) return null;
  // The deepest this clamping still cuts under the step (stock more than the grid's own edge round the part): the floor
  // 5 mm under it. CAM AI's own choice takes the body's bottom whatever (A066: what is cut, only on a step picked).
  let deepest = -sb.lo[2];
  if (asked) {
    deepest = -z;
    for (let at = sb.lo[2] + 0.5; at < z - 1; at += 1)
      if (area(difference(left.at(at - 0.25, at + 0.25), offset(slice(P, at), left.skin + left.grow + 0.2))) > 1) {
        deepest = -at + 0.25;
        break;
      }
  }
  // The parallels asked for (you, A063), else the lowest: the body clear of the vise's floor, the jaws under the step.
  return stepHeight(-z, -sb.lo[2], deepest, want);
}

/**
 * Where the vise really touches what is left of the part (3-2-1): both jaws over the grip, the
 * parallels under it, the stop at its left. The jaws close on the widest material between the
 * part's bottom and their top; vise 1 holds it from the stop for 125 mm (jawsFrom), vise 2 from 175 to 300.
 */
function contactOf(left: Left, bottom: number, grip: number, twoVises: boolean, spacerX = 0, onJaw = false): { contact: Contact; width: number } {
  // On the jaw tops the band ends clear of the face resting on them (the simulation's cells there are the wider part's).
  const gap = Math.max(0.6, 2 * left.skin);
  const band = left.at(bottom, bottom + grip - (onJaw ? gap : 0));
  const e = extent(band);
  if (!e) return { contact: { jaws: 0, rest: [0, 0], stop: false }, width: 0 };
  // As thick as the simulation's grid steps: a flat face on the grid is a staircase that fine.
  const strip = Math.max(0.3, left.skin);
  // The vise and its parallels start at the stop: past a spacer there (Beta 2), that much left of the part.
  const x0 = e.lo[0] - spacerX;
  const spans = (len: number): [number, number][] => [[x0, x0 + len], ...(twoVises ? [[x0 + VISE.width + VISE.gap, x0 + VISE.width + VISE.gap + len] as [number, number]] : [])];
  const along = (r: Region, y0: number, y1: number, len: number) => spans(len).reduce((t, [a, b]) => t + area(intersection(r, rect(a, y0, b, y1))) / (y1 - y0), 0);
  const jaws = Math.min(along(band, e.lo[1], e.lo[1] + strip, VISE.width), along(band, e.hi[1] - strip, e.hi[1], VISE.width));
  const width = e.hi[1] - e.lo[1];
  const w = Math.min(6, width / 6);
  const floor = left.at(bottom, bottom + strip);
  // On the jaw tops: what lies on each (20 mm deep) beside the body they grip, just over their tops.
  const over = onJaw ? left.at(bottom + grip + gap, bottom + grip + gap + strip) : [];
  const eo = onJaw ? extent(over) : null;
  const rest: [number, number] = onJaw
    ? eo && eo.lo[1] < e.lo[1] - 0.5 && eo.hi[1] > e.hi[1] + 0.5
      ? [along(over, Math.max(eo.lo[1], e.lo[1] - JAW_DEPTH), e.lo[1], VISE.width), along(over, e.hi[1], Math.min(eo.hi[1], e.hi[1] + JAW_DEPTH), VISE.width)]
      : [0, 0]
    : [along(floor, e.lo[1], e.lo[1] + w, PARALLEL_LENGTH), along(floor, e.hi[1] - w, e.hi[1], PARALLEL_LENGTH)];
  // The part's own face against the stop (or the spacer there).
  const stop = area(intersection(band, rect(e.lo[0], e.lo[1], e.lo[0] + strip, e.hi[1]))) > 0.01;
  return { contact: { jaws, rest, stop }, width };
}

/** What an operation pushes the part with (physics.ts), and how far from its left face it works. */
function loadOf(op: CamOp, mat: string, left: number, width: number, limits: Limits): OpLoad {
  const { kc } = materialData(mat);
  const d = op.tool.diameter;
  const c = op.cut;
  let reach = 0;
  for (const l of op.lines) {
    if (l.startsWith('G00')) continue;
    const x = /X(-?[\d.]+)/.exec(l);
    if (x) reach = Math.max(reach, Number(x[1]) + d / 2 - left);
  }
  if (op.kind === 'drill' || op.kind === 'centre') return { side: 0, down: drillThrust(kc, d, c.fz, c.s), reach };
  const ae = op.kind === 'face' ? Math.min(d, width) : op.kind === 'pocket' ? d : c.ae;
  let side = PEAK * millForce(kc, c.ap, ae, c.f, c.s, d);
  // A milling op also runs round the outside with the contour's depth.
  if (op.kind === 'pocket') {
    const o = cutData(op.tool, 'contour', mat, limits);
    side = Math.max(side, PEAK * millForce(kc, o.ap, o.ae, o.f, o.s, d));
  }
  // Down: the helix pulls and pushes about half the side force; the mills ramp in (milling()).
  // shortcut: the same at 5° and 15° (the steeper ramp's end-tooth load is not modelled); model it if a part ever slips on an entry.
  // shortcut: a ring no longer than 1 mm is plunged like a drill and not counted here; rare (a hole the tool's size).
  return { side, down: side / 2, reach };
}

/** The operation at a share of its feed (the vise or the part cannot take more). */
function slowed(op: CamOp, k: number): CamOp {
  if (k >= 0.999) return op;
  const r = (v: number) => Math.max(1, Math.round((v * k) / 10) * 10);
  return { ...op, cut: { ...op.cut, f: r(op.cut.f), fz: r(op.cut.fz) }, lines: op.lines.map((l) => l.replace(/F(\d+(?:\.\d*)?)/g, (_, v: string) => `F${r(Number(v))}.`)) };
}

/**
 * The 90° graver along a top plate's lettering. With its tip h down, its cone is h wide each side
 * at the face: it runs h inside each groove's edge, then rings further in until the groove is
 * filled; strokes too thin for that are run again at half the depth.
 */
function engraving(tool: CamTool, grooves: { depth: number; region: Region; top: number }[], mat: string, limits: Limits, clear: number): CamOp | null {
  const cut = cutData(tool, 'engrave', mat, limits);
  const passes: { z: number; top: number; loop: P2[] }[] = [];
  for (const { depth, region, top } of grooves)
    for (const h of [depth, depth / 2]) {
      // What the deeper pass already covers is not run again.
      const covered = passes.length ? swept(passes.filter((p) => p.z === top - depth).map((p) => ({ pts: p.loop, closed: true, outside: false })), depth) : [];
      let rest = h === depth ? region : difference(region, covered);
      for (let k = 0; k < 20 && area(rest) > 0.005; k++) {
        const loops = offset(rest, -h).filter((l) => l.length > 2);
        if (!loops.length) break;
        for (const loop of loops) passes.push({ z: top - h, top, loop });
        rest = offset(rest, -1.6 * h);
      }
    }
  if (!passes.length) return null;
  const lines = [`G00 G90 X${n3(passes[0].loop[0][0])} Y${n3(passes[0].loop[0][1])} S${cut.s} M03`];
  for (const { z, top, loop } of passes) {
    lines.push(`G00 Z${n3(clear)}`, `G00 X${n3(loop[0][0])} Y${n3(loop[0][1])}`, `G00 Z${n3(top + 1)}`, `G01 Z${n3(z)} F${cut.fz}.`);
    [...loop.slice(1), loop[0]].forEach((p, i) => lines.push(`G01 X${n3(p[0])} Y${n3(p[1])}${i ? '' : ` F${cut.f}.`}`));
  }
  lines.push(`G00 Z${n3(clear)}`);
  return { kind: 'chamfer', purpose: 'engrave', name: 'GRAVIEREN', tool, cut, lines };
}

/** The check's pieces less the cuts wholly inside a typed text's room (textRooms). */
function notAsked(input: CamInput, pose: { R: Mat3; t: Vec } | null, pieces: Piece[]): Piece[] {
  const rooms = textRooms(input.texts ?? [], pose);
  return rooms.length ? pieces.filter((p) => !(p.kind === 'cut' && rooms.some((b) => [0, 1, 2].every((k) => p.min[k] >= b.min[k] && p.max[k] <= b.max[k])))) : pieces;
}

/**
 * The room each typed text may cut into the part, in the check's frame (pose): its square on its face (the text turned
 * any way) with its depth and 0.5 mm more.
 */
function textRooms(texts: CamText[], pose: { R: Mat3; t: Vec } | null): { min: Vec; max: Vec }[] {
  if (!pose) return [];
  return texts.map((tx) => {
    const d = SIDES.find((x) => x.name === tx.side)?.d ?? [0, 0, 1];
    const half = Math.max(textStrokes(tx.text, tx.font, tx.height).width, tx.height) / 2 + tx.depth + 1;
    const span = [0, 1, 2].map((k) => (d[k] === 0 ? [tx.at[k] - half, tx.at[k] + half] : d[k] > 0 ? [tx.at[k] - tx.depth - 0.5, tx.at[k] + 0.5] : [tx.at[k] - 0.5, tx.at[k] + tx.depth + 0.5]));
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => apply(pose.R, [span[0][i & 1], span[1][(i >> 1) & 1], span[2][(i >> 2) & 1]]).map((v, k) => v + pose.t[k]));
    return { min: [0, 1, 2].map((k) => Math.min(...corners.map((c) => c[k]))) as Vec, max: [0, 1, 2].map((k) => Math.max(...corners.map((c) => c[k]))) as Vec };
  });
}

/** The 90° graver along typed text's strokes, its tip `depth` under the face at `top`; up 1 mm over the face between strokes. */
function textOp(tool: CamTool, strokes: P2[][], top: number, depth: number, mat: string, limits: Limits, clear: number): CamOp {
  const cut = cutData(tool, 'engrave', mat, limits);
  const lines = [`G00 G90 X${n3(strokes[0][0][0])} Y${n3(strokes[0][0][1])} S${cut.s} M03`, `G00 Z${n3(clear)}`];
  for (const st of strokes) {
    lines.push(`G00 X${n3(st[0][0])} Y${n3(st[0][1])}`, `G00 Z${n3(top + 1)}`, `G01 Z${n3(top - depth)} F${cut.fz}.`);
    st.slice(1).forEach((p, i) => lines.push(`G01 X${n3(p[0])} Y${n3(p[1])}${i ? '' : ` F${cut.f}.`}`));
    lines.push(`G00 Z${n3(top + 1)}`);
  }
  lines.push(`G00 Z${n3(clear)}`);
  return { kind: 'chamfer', purpose: 'engrave', name: 'GRAVIEREN', tool, cut, lines };
}

/** How the program does once read back and simulated like the toolpath viewer does it. */
export interface CamCheck {
  /** How alike the simulated part and the model are (0..1), and where they differ. */
  match: number;
  pieces: Piece[];
  minutes: number;
  toolChanges: number;
  /** Tools or holders into the jaws or the part, rapids into material (all block it). */
  collisions: number;
  /** Of those: the shop's holder (Ø50 then Ø63 from the typed length) into material, rapids through material, tools or holders into the stop below the jaw tops. */
  holders: number;
  rapids: number;
  stops: number;
  /** The rapids (code lines) that only graze a sliver: run at feed by camProgram. */
  grazes: number[];
  /** Spots where a tool goes into a cale under the part (move that cale: a warning). */
  cales: number;
  /**
   * Clampings where the faces the vise holds (between the parallels and the jaw tops) lie more than
   * MISPLACED mm from where the program puts the part at the stop or the fixed jaw: on the machine the
   * part would sit that far off, which the simulation (it places the part by the size written) cannot
   * show. Blocks the program, like a collision.
   */
  misplaced: number;
  /**
   * The simulated part has the model's size (each axis within 1.5 mm or 5 %, the toolpath viewer's own test): false when
   * stock stands out of it (stubs left where two clampings' cuts meet). Blocks the program, as the viewer then says it is not this part.
   */
  sized: boolean;
  /** A STEP model's shapes (recognize.ts, in order): the clampings (0, 1, ...) that cut each (madeBy). */
  made?: number[][];
}

/** How far the held faces may lie from where the program puts them (mm): the simulation's grid. */
const MISPLACED = 0.5;
/**
 * The operator's minutes for one clamping (open the vise, turn the part, parallels, stop, close).
 * shortcut: an assumption, not measured at the shop; the shop's own figure replaces it.
 */
const CLAMPING_MIN = 2;
/** Plans whose times differ by no more than this are a tie, which the fewer clampings win (minutes). */
const TIE_MIN = 1;

/**
 * Plan p takes less time than q: the machine's minutes and the operator's for each clamping (turning the part
 * over, the parallels, the stop), so a clamping more must save more than that; within TIE_MIN of each other,
 * the fewer clampings win (you: fewer setups).
 */
export function cheaper(p: { minutes: number; clampings: number }, q: { minutes: number; clampings: number }): boolean {
  const [cp, cq] = [p.minutes + CLAMPING_MIN * p.clampings, q.minutes + CLAMPING_MIN * q.clampings];
  return p.clampings !== q.clampings && Math.abs(cp - cq) <= TIE_MIN ? p.clampings < q.clampings : cp < cq;
}

/** Samples of the finer last look at the tools' cuts into the part (the check's 300,000 see none under about 2 mm). */
const FINE_VOXELS = 2_000_000;

/**
 * Where the tools take material the model keeps, on a grid about 7 times finer than the check's: a difference counts
 * only 3 samples thick, so the check misses a cut under about 2 mm (the study's E1). Only cuts into the part: the
 * inside corners left at a mill's radius (the shop's way) would read as material left on this grid.
 */
export function fineCuts(tris: ArrayLike<number>, code: string, brand?: string, speeds?: MachineSpeeds, pose?: CamResult['pose']): Piece[] {
  const tp = parseToolpath(code, speeds ?? speedsFor(brand));
  const sim = buildInput(tp, analyseProgram(tp, { jawHeight: JAW }));
  if (!sim || !pose) return [];
  const g = carve({ ...sim, maxVoxels: FINE_VOXELS, surfaceMoves: false });
  return differences({ g, occ: voxelize(tris, pose.R, pose.t, g) }).pieces.filter((p) => p.kind === 'cut');
}

/** How far a clamping keeps off a face a later one finishes whole (more than the simulation's grid, so it sees the skin). */
export const RESERVE = 1;

/**
 * You: a face finished in two clampings shows a step where they meet (a turn is never exact). Of the program's faces
 * (coplanar model triangles), those two clampings or more finish (the clamping whose cut reaches furthest over the
 * stock just outside each sample, every ~0.5 mm, as the toolpath viewer cuts it; the second at least 10 % of the face
 * and 2 mm²), and for each one the last of them reaches whole (nothing of the part between the face and that
 * clamping's spindle, 95 % of its samples), the faces the earlier ones (not the first) are to keep off: 50 mm² or more.
 */
export function oneClamping(tris: ArrayLike<number>, code: string, brand: string | undefined, speeds: MachineSpeeds | undefined, pose: NonNullable<CamResult['pose']>, sides: string[]): { reserve: { side: string; tris: number[] }[]; splitMm2: number; uncutMm2: number } {
  const tp = parseToolpath(code, speeds ?? speedsFor(brand));
  const an = analyseProgram(tp, { jawHeight: JAW });
  const sim = buildInput(tp, an);
  if (!sim) return { reserve: [], splitMm2: 0, uncutMm2: 0 };
  const g = carve({ ...sim, maxVoxels: 600_000 });
  const occ = voxelize(tris, pose.R, pose.t, g);
  const [nx, ny, nz] = g.n;
  const at = (q: Vec) => {
    const i = [0, 1, 2].map((k) => Math.round((q[k] - g.origin[k]) / g.step[k]));
    return i[0] < 0 || i[1] < 0 || i[2] < 0 || i[0] >= nx || i[1] >= ny || i[2] >= nz ? -1 : (i[2] * ny + i[1]) * nx + i[0];
  };
  const toPart = (p: Vec): Vec => apply(pose.R, p).map((v, k) => v + pose.t[k]) as Vec;
  // Each clamping's spindle axis in the part's frame (machine = orient · part + offset).
  const up = an.setups.map((x) => [x.orient[6], x.orient[7], x.orient[8]] as Vec);
  const open = (q: Vec, u: Vec) => {
    for (let s = g.size; s < 400; s += g.size / 2) {
      const v = at([q[0] + u[0] * s, q[1] + u[1] * s, q[2] + u[2] * s]);
      if (v < 0) return true;
      if (occ[v]) return false;
    }
    return true;
  };
  // Per face also its samples where stock is still there just outside it (a skin a reserved face can be left with).
  const faces = new Map<string, { tris: number[]; area: number; samples: { q: Vec; n: Vec; by: number }[]; uncut: number; all: number }>();
  for (let i = 0; i + 8 < tris.length; i += 9) {
    const a = [tris[i], tris[i + 1], tris[i + 2]];
    const u = [tris[i + 3] - a[0], tris[i + 4] - a[1], tris[i + 5] - a[2]];
    const w = [tris[i + 6] - a[0], tris[i + 7] - a[1], tris[i + 8] - a[2]];
    const x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(x[0], x[1], x[2]);
    if (len < 1e-9) continue;
    const n = x.map((v) => v / len) as Vec;
    const key = `${n.map((v) => Math.round(v * 50)).join(',')}:${Math.round((n[0] * a[0] + n[1] * a[1] + n[2] * a[2]) * 20)}`;
    const f = faces.get(key) ?? faces.set(key, { tris: [], area: 0, samples: [], uncut: 0, all: 0 }).get(key)!;
    f.tris.push(i / 9);
    f.area += len / 2;
    const np = apply(pose.R, n) as Vec;
    const steps = Math.min(60, Math.max(2, Math.ceil(Math.sqrt(len / 2) / 0.5)));
    for (let s = 0; s < steps; s++)
      for (let t = 0; t < steps - s; t++) {
        const [p1, p2] = [(s + 0.33) / steps, (t + 0.33) / steps];
        const q = toPart([0, 1, 2].map((k) => a[k] + u[k] * p1 + w[k] * p2) as Vec).map((v, k) => v + np[k] * 0.7 * g.size) as Vec;
        const v = at(q);
        if (v < 0 || occ[v]) continue;
        f.all++;
        if (g.removed[v] === KEPT) {
          f.uncut++;
          continue;
        }
        const m = g.outer?.get(v) ?? g.removed[v];
        if (sim.moves[m]) f.samples.push({ q, n: np, by: sim.moves[m].setup });
      }
  }
  const reserve = new Map<string, number[]>();
  let splitMm2 = 0;
  let uncutMm2 = 0;
  for (const f of faces.values()) {
    if (f.all) uncutMm2 += (f.area * f.uncut) / f.all;
    const count = new Map<number, number>();
    for (const x of f.samples) count.set(x.by, (count.get(x.by) ?? 0) + 1);
    const by = [...count].sort((p, q) => q[1] - p[1]);
    if (f.samples.length < 8 || by.length < 2 || by[1][1] < 0.1 * f.samples.length || (f.area * by[1][1]) / f.samples.length < 2) continue;
    splitMm2 += f.area;
    // Only the large faces (a pocket's walls and floor): keeping off a small or curved one leaves slivers only tiny mills
    // reach (the study's part: a Ø1 for 4,906 lines).
    if (f.area < 50) continue;
    const last = Math.max(...by.map(([s]) => s));
    const u = up[last];
    if (!u || sides[last] === undefined) continue;
    const reach = f.samples.filter((x) => x.n[0] * u[0] + x.n[1] * u[1] + x.n[2] * u[2] >= -0.05 && open(x.q, u)).length;
    if (reach < 0.95 * f.samples.length) continue;
    // Never in the first clamping (the outline and most of the part): its faces left to a later one made the study's
    // part 26.6 minutes long against 20.1 (the later clampings chasing them with small mills); in the later ones 20.5.
    for (const [s] of by) if (s > 0 && s < last && sides[s] !== undefined) reserve.set(sides[s], [...(reserve.get(sides[s]) ?? []), ...f.tris]);
  }
  return { reserve: [...reserve].map(([side, t]) => ({ side, tris: t })), splitMm2: Math.round(splitMm2), uncutMm2: Math.round(uncutMm2) };
}

/**
 * Step 4: which clampings cut each shape (its model triangles): samples on its faces (every ~0.5 mm, 12 a side at most),
 * each a cell out of the part, and the clamping of the move that took that cell in the check's grid. The clampings
 * (0, 1, ...) with a tenth of its samples or more; none: nothing of it cut (the check names what is left).
 */
function madeBy(tris: ArrayLike<number>, list: number[][], g: ReturnType<typeof carve>, occ: Uint8Array, setupOf: (m: number) => number | undefined, pose: NonNullable<CamResult['pose']>): number[][] {
  const [nx, ny, nz] = g.n;
  const out = 0.7 * Math.max(...g.step);
  const at = (q: Vec) => {
    const i = [0, 1, 2].map((k) => Math.round((q[k] - g.origin[k]) / g.step[k]));
    return i[0] < 0 || i[1] < 0 || i[2] < 0 || i[0] >= nx || i[1] >= ny || i[2] >= nz ? -1 : (i[2] * ny + i[1]) * nx + i[0];
  };
  return list.map((ts) => {
    const count = new Map<number, number>();
    let all = 0;
    for (const t of ts) {
      const a = [0, 1, 2].map((k) => tris[t * 9 + k]);
      const u = [0, 1, 2].map((k) => tris[t * 9 + 3 + k] - a[k]);
      const w = [0, 1, 2].map((k) => tris[t * 9 + 6 + k] - a[k]);
      const x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const len = Math.hypot(x[0], x[1], x[2]);
      if (len < 1e-9) continue;
      const np = apply(pose.R, x.map((v) => v / len) as Vec);
      const steps = Math.min(12, Math.max(1, Math.ceil(Math.sqrt(len / 2) / 0.5)));
      for (let i = 0; i < steps; i++)
        for (let j = 0; j < steps - i; j++) {
          const [p1, p2] = [(i + 0.33) / steps, (j + 0.33) / steps];
          const q = apply(pose.R, [0, 1, 2].map((k) => a[k] + u[k] * p1 + w[k] * p2) as Vec).map((v, k) => v + pose.t[k] + np[k] * out) as Vec;
          const v = at(q);
          if (v < 0 || occ[v]) continue;
          all++;
          const s = g.removed[v] === KEPT ? undefined : setupOf(g.removed[v]);
          if (s !== undefined) count.set(s, (count.get(s) ?? 0) + 1);
        }
    }
    return [...count].filter(([, c]) => c >= 0.1 * all).map(([s]) => s).sort((p, q) => p - q);
  });
}

export function checkProgram(tris: ArrayLike<number>, code: string, brand?: string, speeds?: MachineSpeeds, pose?: CamResult['pose'], corners?: Corner[], shapeTris?: number[][], keepLeft?: (p: Vec) => boolean): CamCheck {
  const tp = parseToolpath(code, speeds ?? speedsFor(brand));
  const an = analyseProgram(tp, { jawHeight: JAW });
  const sim = buildInput(tp, an);
  // CAM AI's own program: the model where it was planned (a best fit could lay a nearly symmetric
  // part the wrong way round and hide or invent differences); anyone else's: the best fit.
  let diff: ReturnType<typeof differences> | null = null;
  let sized = false;
  let made: number[][] | undefined;
  if (sim && pose) {
    const base = { ...sim, maxVoxels: 300_000, surfaceMoves: false };
    const g = carve(base);
    sized = sizeFits(modelBox(tris), partExtent(base, g).map(([lo, hi]) => hi - lo) as Vec).length > 0;
    // A corner's region grown by a sample, where the two grids never quite agree.
    const e = Math.max(...g.step);
    const grown = corners?.map((c) => ({ ...c, region: offset(c.region, e) }));
    const within = (cs: NonNullable<typeof grown>) => (p: Vec) =>
      cs.some((c) => {
        const q = apply(c.M, p).map((v, k) => v + c.b[k]);
        return q[2] > c.z - e && q[2] < c.above + e && inside(c.region, [q[0], q[1]]) !== 0;
      });
    // Step 4: what is left in an ignored shape's room (keepLeft, the model's frame) is accepted as well.
    const Rt = transpose(pose.R);
    const kept = keepLeft && ((p: Vec) => keepLeft(apply(Rt, [p[0] - pose.t[0], p[1] - pose.t[1], p[2] - pose.t[2]])));
    const inCorner = grown?.length ? within(grown) : undefined;
    const accepted = inCorner && kept ? (p: Vec) => inCorner(p) || kept(p) : (inCorner ?? kept);
    const cutOk = grown?.some((c) => c.cut) ? within(grown.filter((c) => c.cut)) : undefined;
    const occ = voxelize(tris, pose.R, pose.t, g);
    diff = differences({ g, occ }, 2, accepted, cutOk);
    if (shapeTris?.length) made = madeBy(tris, shapeTris, g, occ, (m) => sim.moves[m]?.setup, pose);
  } else if (sim) {
    const laid = layModel(tris, sim, an.setups);
    diff = 'mismatch' in laid ? null : differences(laid);
    sized = !('mismatch' in laid);
  }
  const hits = an.setups.flatMap((x) => x.collisions);
  const stops = an.setups.reduce((n, x) => n + stopHits(tp, x).length, 0);
  // Check 1, geometric, on every move against the stock as it is then: the shop's holder above the
  // typed length; and a rapid must not take any material (cut as if it were a feed: what it would
  // remove first is a crash).
  let holders = 0;
  let rapids = 0;
  const grazes: number[] = [];
  if (sim) {
    const g = carve({ ...sim, maxVoxels: 600_000, surfaceMoves: false });
    holders = holderHits(sim, g, tp.moves.map(movePath), tp.moves.map((m) => m.reach), tp.moves.map((m) => m.dia), shopHolder).length;
    const all = carve({ ...sim, moves: tp.moves.map((m) => ({ setup: m.setup, tool: m.tool, points: movePath(m) })), maxVoxels: 300_000, surfaceMoves: false, dropLoose: false });
    // Each rapid that takes material, with the grid columns (x, y) it takes it in.
    const into = new Map<number, Set<number>>();
    const plane = all.n[0] * all.n[1];
    for (let v = 0; v < all.removed.length; v++) {
      const i = all.removed[v];
      if (i !== KEPT && tp.moves[i]?.kind === 'rapid') (into.get(i) ?? into.set(i, new Set()).get(i)!).add(v % plane);
    }
    rapids = into.size;
    // Straight down, its edge only grazing a sliver (two grid columns at most): fine at feed. Not a
    // drilling cycle's way down to its R plane: its line has no G00 to slow down, it stays a collision.
    for (const [i, cols] of into) {
      const [a, b] = [tp.moves[i].points[0], tp.moves[i].points[tp.moves[i].points.length - 1]];
      const cycle = tp.moves[i + 1]?.kind === 'drill' && tp.moves[i + 1].line === tp.moves[i].line;
      if (!cycle && cols.size <= 2 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) grazes.push(tp.moves[i].line);
    }
  }
  return {
    match: diff?.match ?? 0,
    pieces: diff?.pieces ?? [],
    ...(made ? { made } : {}),
    sized,
    minutes: tp.totalSeconds / 60,
    toolChanges: tp.toolChanges,
    // Unlike the remapper (a warning there), CAM AI's own program goes no more than CALE_TOUCH into a
    // parallel, never at rapid (shop rule): deeper through-cuts stop on them (overParallels); one still
    // going in blocks it.
    collisions: hits.filter((h) => h.what !== 'spacer').length + holders + rapids + stops,
    holders,
    rapids,
    stops,
    grazes,
    cales: hits.filter((h) => h.what === 'cale').length,
    misplaced: an.setups.filter((x) => x.grip && x.clampBox && Math.max(Math.abs(x.grip.stop - x.clampBox.min[0]), Math.abs(x.clampBox.max[1] - x.grip.back)) > MISPLACED).length,
  };
}

/**
 * The rapids down past stock the check's grid is too coarse to see (a rim through a thin skin left along a
 * wall: up to 0.1 mm, found at 2M voxels in Phase 6), on a finer grid: such a rapid stays a rapid down to
 * 1 mm above the highest stock it touches and feeds the rest, at the feed of the move after it. `rimOnly`:
 * only one that touches stock with its rim (half a mm, or a cell, in from its edge): deeper in, it stays a
 * rapid into material, which the check counts.
 */
export function finerRapids(code: string, brand?: string, speeds?: MachineSpeeds, voxels = 2_000_000, rimOnly = false): string {
  const tp = parseToolpath(code, speeds ?? speedsFor(brand));
  const sim = buildInput(tp, analyseProgram(tp, { jawHeight: JAW }));
  if (!sim) return code;
  const g = carve({ ...sim, moves: tp.moves.map((m) => ({ setup: m.setup, tool: m.tool, points: movePath(m) })), maxVoxels: voxels, surfaceMoves: false, dropLoose: false });
  // The highest stock each straight rapid down takes, in its program's Z (and the lines one takes deeper in than its rim).
  const plane = g.n[0] * g.n[1];
  const hit = new Map<number, number>();
  const deep = new Set<number>();
  for (let v = 0; v < g.removed.length; v++) {
    const i = g.removed[v];
    const m = i === KEPT ? undefined : tp.moves[i];
    if (m?.kind !== 'rapid') continue;
    const [a, b] = [m.points[0], m.points[m.points.length - 1]];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-6 || b[2] >= a[2]) continue;
    const { orient: R, offset: t } = sim.setups[m.setup];
    const p = [g.origin[0] + ((v % g.n[0]) + 0.5) * g.step[0], g.origin[1] + ((Math.floor(v / g.n[0]) % g.n[1]) + 0.5) * g.step[1], g.origin[2] + (Math.floor(v / plane) + 0.5) * g.step[2]];
    const path = movePath(m);
    // Up to a cell above the highest sample it takes: the stock reaches no higher.
    const z = R[6] * p[0] + R[7] * p[1] + R[8] * p[2] + t[2] - (path[path.length - 1][2] - b[2]) + g.step[2];
    hit.set(m.line, Math.max(hit.get(m.line) ?? -Infinity, z));
    const off = Math.hypot(R[0] * p[0] + R[1] * p[1] + R[2] * p[2] + t[0] - path[0][0], R[3] * p[0] + R[4] * p[1] + R[5] * p[2] + t[1] - path[0][1]);
    if (rimOnly && !(off >= (m.dia ?? 0) / 2 - Math.max(0.5, g.size))) deep.add(m.line);
  }
  for (const l of deep) hit.delete(l);
  if (!hit.size) return code;
  const lines = code.split('\n');
  const from = new Map(tp.moves.filter((m) => m.kind === 'rapid').map((m) => [m.line, m.points[0][2]]));
  const feedOf = (l: string) => l.replace(/\([^)]*\)/g, '').match(/(?<![A-Z])F(\d+\.?\d*)/)?.[1];
  const out: string[] = [];
  // The feed in force (the moves after the rest keep it).
  let feed: string | undefined;
  lines.forEach((l, i) => {
    const z = hit.get(i);
    const down = z === undefined ? null : l.match(/^N\d+ G0?0 Z(-?[\d.]+)$/);
    const z0 = from.get(i);
    if (z === undefined || !down || z0 === undefined) {
      out.push(l);
      feed = feedOf(l) ?? feed;
      return;
    }
    // At the feed the next move writes, else the one in force (a review finding: not the next one further on).
    const f = Number(feedOf(lines[i + 1] ?? '') ?? feed ?? feedOf(lines.slice(i + 1, i + 6).join(' ')) ?? 300);
    const stop = Math.round((z + 1) * 1000) / 1000;
    if (stop < z0 - 1e-3) out.push(`N0 G00 Z${n3(stop)}`);
    out.push(`N0 G01 Z${down[1]} F${n3(f)}`);
  });
  let n = 0;
  return out.map((l) => (/^N\d+ /.test(l) ? `N${++n} ${l.replace(/^N\d+ /, '')}` : l)).join('\n');
}

/**
 * The program checked. A rapid down whose edge only grazes a sliver the rings left (the tool's
 * own path misses it by less than a grid cell) runs at the feed of the move after it; checked again.
 * Any other rapid into material stays a collision (it blocks the program).
 */
/**
 * A made program with operations changed by hand (you, Beta 2: items 10 and 11), by operation key: the plan kept, those
 * operations' lines moved or taken deeper (opEdit.ts), the vise check of their clampings done again with the new cuts,
 * the program posted and checked again whole (later cuts and holders depend on what an edited one removed).
 */
/** A hole the same from any side: its axis, its middle on the model (0.05 mm) and its radius (0.025 mm). R: the side's turn. */
function holeKey(R: Mat3, h: { c: P2; r: number }): string {
  const c = apply(transpose(R), [h.c[0], h.c[1], 0]);
  const axis = apply(transpose(R), [0, 0, 1]).findIndex((v) => v !== 0);
  return `${axis}:${c.map((v, k) => (k === axis ? 0 : Math.round(v * 20))).join(',')}:${Math.round(h.r * 40)}`;
}

/** The operator's turn of clamping k (CamInput.frames), when it is one of the 24 turns of the part. */
function frameAt(input: CamInput, k: number): Mat3 | undefined {
  const f = k >= 0 ? input.frames?.[k] : undefined;
  return f && f.length === 9 && ALL.some((R) => R.every((v, i) => v === f[i])) ? (f.slice() as Mat3) : undefined;
}

/** Milling made for what the mills before it left: their order is the plan's own (a rest or finish mill first would cut full stock). */
const MILLING: Purpose[] = ['outline', 'rough', 'rest', 'finish', 'contour', 'thinWalls', 'chamfer', 'engrave', 'flatten'];

/** Where a drilling operation's cycles drill (X, Y), hole by hole. */
function drilledAt(lines: string[]): P2[] {
  const out: P2[] = [];
  let [x, y, cycle] = [NaN, NaN, false];
  for (const l of lines) {
    if (l.startsWith('(')) continue;
    x = Number(l.match(/X(-?[\d.]+)/)?.[1] ?? x);
    y = Number(l.match(/Y(-?[\d.]+)/)?.[1] ?? y);
    if (/G8[1-3]|G73/.test(l)) {
      cycle = true;
      out.push([x, y]);
    } else if (/G80/.test(l)) cycle = false;
    else if (cycle && /[XY]-?[\d.]/.test(l)) out.push([x, y]);
  }
  return out;
}

/**
 * You (2026-12-03): an end mill made to go straight down in a hole a drill makes before it (a counterbore's mill onto its
 * smaller hole, a flat floor's down its drilled hole) goes straight into solid material once that hole is no longer
 * drilled there before it: its toolpath deleted by hand, its drill deleted or moved. No check sees that (a feed into
 * material is a cut), so that mill locks the program like one dragged before its drill, by the same note (orderLocked).
 * `made`: the clamping's operations as planned; `ops`: as they are now. A straight feed down counts where the mill is
 * wholly in the drilled hole or on its axis over it, deeper than the mill itself has cut there.
 */
function plungeLocks(made: CamOp[], ops: CamOp[], setup: number): { ops: CamOp[]; notes: CamNote[] } {
  const onto = (mill: CamOp, at: P2[], r: number): P2[] => {
    const out = new Set<P2>();
    const low = new Map<P2, number>();
    let [x, y, z, g] = [NaN, NaN, NaN, 0];
    for (const l of mill.lines) {
      if (l.startsWith('(')) continue;
      const [px, py] = [x, y];
      g = Number(l.match(/\bG0?([0-3])\b/)?.[1] ?? g);
      x = Number(l.match(/X(-?[\d.]+)/)?.[1] ?? x);
      y = Number(l.match(/Y(-?[\d.]+)/)?.[1] ?? y);
      z = Number(l.match(/Z(-?[\d.]+)/)?.[1] ?? z);
      if (g < 1) continue;
      for (const h of at) {
        if (!(Math.hypot(x - h[0], y - h[1]) < Math.max(r - mill.tool.diameter / 2, 0) + 0.05)) continue;
        if (g === 1 && x === px && y === py && z < (low.get(h) ?? 0) - 0.05) out.add(h);
        low.set(h, Math.min(low.get(h) ?? 0, z));
      }
    }
    return [...out];
  };
  const notes: CamNote[] = [];
  const drills = made.filter((o) => o.purpose === 'drill' || o.purpose === 'pinHoles');
  const out = ops.map((m, i) => {
    if (m.orderLocked !== undefined || !MILLING.includes(m.purpose)) return m;
    for (const d of drills) {
      const need = onto(m, drilledAt(d.lines), d.tool.diameter / 2);
      // Still drilled before it: the same operation (by key), not changed by hand to a thinner drill (the mill's centre
      // would stand on solid round it), a hole of it within 0.05 mm.
      const still = drilledAt(ops.slice(0, i).find((o) => o.key === d.key && o.tool.diameter >= d.tool.diameter - HOLE_READ)?.lines ?? []);
      if (need.every((h) => still.some((q) => Math.hypot(q[0] - h[0], q[1] - h[1]) < 0.05))) continue;
      if (!notes.some((n) => n.used === m.tool.number)) notes.push({ key: 'orderLocked', setup, used: m.tool.number, d: d.tool.number });
      return { ...m, orderLocked: d.tool.number };
    }
    return m;
  });
  return { ops: out, notes };
}

/**
 * A clamping's operations in the operator's order (you: tools dragged in the list), `want` their keys: those listed run
 * in that order in the places they hold, the others stay where they were made. By key, never by tool: a tool changed by
 * hand keeps its place, and a tool used in two places is not pulled together when another one is moved. What runs before
 * an operation it was made after (the facing before all, a spot drill before the drills, the mills in their made order,
 * a mill before a drill whose holes it goes into) is not verified by any check: that one is marked orderLocked (the
 * program locks) and noted; its cutting data stays as made.
 */
export function reorderOps(ops: CamOp[], want: string[] | undefined, setup: number): { ops: CamOp[]; notes: CamNote[] } {
  const rank = (o: CamOp) => (o.key === undefined ? -1 : (want?.indexOf(o.key) ?? -1));
  if (!want?.length || !ops.some((o) => rank(o) >= 0)) return { ops, notes: [] };
  const listed = ops.filter((o) => rank(o) >= 0).sort((a, b) => rank(a) - rank(b));
  let j = 0;
  const out = ops.map((o) => (rank(o) >= 0 ? listed[j++] : o));
  const made = new Map(ops.map((o, i) => [o, i]));
  // A mill made after a drill that feeds inside one of its holes under Z0 (a counterbore's seat, a pocket's entry down
  // the hole) cuts air there only once the hole is drilled: never before it. Its edge inside the hole's circle counts
  // (2026-12-03: a slot's mill runs across the mouth of a hole drilled in the slot's wall; before the drill, that drill
  // would start in a hole open on one side).
  const holes = new Map<CamOp, P2[]>();
  const holesOf = (op: CamOp) => {
    let out = holes.get(op);
    if (!out) holes.set(op, (out = drilledAt(op.lines)));
    return out;
  };
  const entersHoles = (mill: CamOp, drill: CamOp) => {
    const at = holesOf(drill);
    const r = drill.tool.diameter / 2;
    let [x, y, z, g] = [NaN, NaN, NaN, 0];
    for (const l of mill.lines) {
      const [px, py] = [x, y];
      g = Number(l.match(/\bG0?([0-3])\b/)?.[1] ?? g);
      x = Number(l.match(/X(-?[\d.]+)/)?.[1] ?? x);
      y = Number(l.match(/Y(-?[\d.]+)/)?.[1] ?? y);
      z = Number(l.match(/Z(-?[\d.]+)/)?.[1] ?? z);
      if (g < 1 || !(z < -0.05)) continue;
      // A straight cut counts all along it (a slot's pass crosses the hole from far on either side), an arc at its end.
      const [dx, dy] = [x - px, y - py];
      const along = g === 1 && Number.isFinite(dx + dy) && dx * dx + dy * dy > 0;
      const off = ([hx, hy]: P2) => {
        const t = along ? Math.max(0, Math.min(1, ((hx - px) * dx + (hy - py) * dy) / (dx * dx + dy * dy))) : 1;
        return along ? Math.hypot(px + t * dx - hx, py + t * dy - hy) : Math.hypot(x - hx, y - hy);
      };
      if (at.some((h) => off(h) < r + mill.tool.diameter / 2 - 0.1)) return true;
    }
    return false;
  };
  const mustFollow = (a: CamOp, b: CamOp) =>
    a.purpose === 'face' ||
    (a.purpose === 'centre' && (b.purpose === 'drill' || b.purpose === 'pinHoles')) ||
    (MILLING.includes(a.purpose) && MILLING.includes(b.purpose)) ||
    ((a.purpose === 'drill' || a.purpose === 'pinHoles') && MILLING.includes(b.purpose) && entersHoles(b, a));
  const notes: CamNote[] = [];
  const ordered = out.map((b, i) => {
    // The first one made before b, and made for b to follow it, that now runs after it.
    const a = out.slice(i + 1).find((x) => made.get(x)! < made.get(b)! && mustFollow(x, b));
    if (!a) return b;
    if (!notes.some((n) => n.used === b.tool.number)) notes.push({ key: 'orderLocked', setup, used: b.tool.number, d: a.tool.number });
    return { ...b, orderLocked: a.tool.number };
  });
  return { ops: ordered, notes };
}

export function editProgram(input: CamInput, r: CamResult, edits: Record<string, OpEdit>, order?: Record<string, string[]>): CamResult & { check: CamCheck } {
  // A tool changed by hand gets a T number nothing else in the program uses (from 99 down) and a code no inventory has
  // (the shop's pattern, so the remapper reads its type, Ø and length, ending "_HAND"): only the remapper gives it a
  // machine tool, never Download by mistake.
  // Nor any number the machine has: the operator would load the tool sitting there.
  const used = new Set([...r.setups.flatMap((s) => s.ops.map((o) => o.tool.number)), ...input.tools.map((t) => t.number)]);
  const free = () => {
    let n = 99;
    while (used.has(n)) n--;
    used.add(n);
    return n;
  };
  const maxRpm = input.limits?.maxRpm ?? DEFAULT_LIMITS.maxRpm;
  // A tool of the shop picked by its code: in the machine or the tool database, else refused.
  const shelf = Object.values(edits).some((e) => e.tool?.code) ? catalog(input.material, input.tools, { toolDb: input.toolDb, fast: input.fast }) : [];
  const shopTool = (code: string) => {
    const x = shelf.find((c) => c.code === code);
    if (!x) throw new Error('An edit by hand out of range.');
    return x;
  };
  // Only sizes a hand would type: anything else is refused, never planned.
  if (!Object.values(edits).every(editInRange)) throw new Error('An edit by hand out of range.');
  // An edited cut that reaches the vise floor is noted and locks the program (checked, below).
  const orderNotes: CamNote[] = [];
  const setups = r.setups.map((s, si) => {
    let touched = false;
    const edited = s.ops.flatMap((op, k): CamOp[] => {
      const e = edits[op.key ?? `${s.side}|${op.name}|${op.tool.code}|${k}`];
      if (!e) return [op];
      touched = true;
      // Deleted: out of the program (the post writes a tool change only for a tool with operations left).
      if (e.off) return [];
      // You (2026-12-03): some of its toolpaths deleted, first, on its lines as made (the numbers are theirs); every one
      // of them is the operation deleted. A number it does not have, or lines that cannot be taken out for certain: refused.
      let made = op.lines;
      if (e.offParts?.length || e.moveParts?.length) {
        try {
          made = editParts(op.lines, op.tool.diameter, e.offParts ?? [], e.moveParts ?? []);
        } catch {
          throw new Error('An edit by hand out of range.');
        }
        if (!made.length) return [];
      }
      const lines = editOpLines(made, e);
      // Its last pass that much deeper: what the vise check loads it with.
      const moved = { ...op, lines, cut: { ...op.cut, ap: op.cut.ap + Math.max(0, e.deeper ?? 0) } };
      const pick = e.tool?.code ? shopTool(e.tool.code) : null;
      if (!e.tool || (pick ? pick.code === op.tool.code : e.tool.d === op.tool.diameter && e.tool.l === op.tool.length)) return [moved];
      const d = pick ? pick.diameter : e.tool.d;
      // The same surface speed as the tool it replaces, never over the machine's top rpm; the feed never over the made one.
      const k2 = Math.min(op.tool.diameter / d, maxRpm / Math.max(1, op.cut.s));
      const kf = Math.min(1, k2);
      const s2 = Math.max(100, Math.round((op.cut.s * k2) / 50) * 50);
      // The shop's tool keeps its own number in the machine; one from the database gets one nothing else in the program uses.
      const tool: CamTool = pick
        ? { ...pick, number: pick.inMachine ? pick.number : free() }
        : { ...op.tool, id: `hand-${e.tool.d}-${e.tool.l}`, number: free(), diameter: e.tool.d, length: e.tool.l, code: handCode(op.tool.type, e.tool.d, e.tool.l), inMachine: false, template: null };
      // The made step-down and step-over on a smaller tool: more than its Ø is too much for it (the program locks).
      const unsafe = !!op.cut.unsafe || (op.kind !== 'drill' && op.kind !== 'centre' && (moved.cut.ap > d || op.cut.ae > d));
      return [{ ...moved, tool, lines: scaleSpeeds(lines, k2, kf), cut: { ...moved.cut, s: s2, f: Math.round(op.cut.f * kf), fz: Math.round(op.cut.fz * kf), unsafe } }];
    });
    // Then the operator's order (the edits above went by the made keys).
    const re = reorderOps(edited, order?.[s.side], si + 1);
    // And a mill that goes straight down onto a drilled hole no longer drilled before it (plungeLocks).
    const pl = plungeLocks(s.ops, re.ops, si + 1);
    const ops = pl.ops;
    orderNotes.push(...re.notes, ...pl.notes);
    touched ||= ops.some((o, i) => o !== s.ops[i]) || ops.length !== s.ops.length;
    if (!touched || !s.vise) return touched ? { ...s, ops } : s;
    const v = s.vise;
    const loads = ops.map((op) => loadOf(op, v.material, v.left, v.width, v.limits));
    const physics = checkSetup({ material: v.material, length: v.length, width: v.width, height: v.height, grip: v.grip, thin: v.thin, contact: v.contact, loads, squeeze: v.squeeze, span: v.span });
    return { ...s, ops, physics };
  });
  const c = checked(input, { ...r, setups, notes: [...r.notes.filter((n) => n.key !== 'orderLocked'), ...orderNotes], code: post(input, setups, r.size, r.raw) });
  // Out as the make's: shorter, once more on the finer grid (the check's grid misses cuts under 2 mm), its time on M30.
  // The operator's own changes are not lifted (A061 is CAM AI's cuts; the check shows theirs, the tick accepts them).
  return shop(input, c);
}

/** The lowest Z an operation's lines go to (its own frame): its moves and drill cycles, not a machine position. */
const lowest = (lines: string[]) => Math.min(...lines.flatMap((l) => (/^\s*(T\d|M0|\()|G53|G28|G52|G43/.test(l) ? [] : [...l.split('(')[0].matchAll(/Z(-?\d*\.?\d*)/g)].map((m) => Number(m[1])))));

/**
 * The program as it goes out, made or changed by hand: shorter (moves to where the tool is left out, circles as arcs and
 * ramps as helices each checked again, straight moves along one line as one), rapids past stock the check cannot see fed,
 * once more on the finer grid, the time on its M30 line.
 */
/**
 * You (2026-11-30, A061): no cut into what the part keeps. The simulation's grid misses a cut under about 0.5 mm (a
 * mill's body grazing a tilted hole's rim 0.2 mm in); each operation is checked exactly against the model (depthCheck.ts:
 * every feed point, the tool's own shape, a 0.1 mm map) and lifted clear where it would go in, then checked again. What
 * the exact check still finds is named in red (cutInto) and locks the program until the operator accepts it: a backstop,
 * the lift leaving nothing it checks (T-slot cutters and taps are neither lifted nor checked). Not the cuts asked for: a
 * typed text's, a countersink of another angle with the 90° tool. The operator's own edits are not lifted (editProgram).
 */
function clearOfPart<T extends CamResult & { check: CamCheck }>(input: CamInput, r: T): T {
  if (!r.pose || !r.setups.length) return r;
  const rooms = textRooms(input.texts ?? [], r.pose);
  // The holes of a drill put in by hand (CamSetup.asked), each from its clamping's frame as the corners are.
  const asked = r.setups.flatMap((s) =>
    (s.asked ?? []).map((a) => {
      const M = mul(s.R, transpose(r.setups[0].R));
      const Mt = apply(M, r.setups[0].t);
      return { ...a, M, b: s.t.map((v, k) => v - Mt[k]) as Vec };
    }),
  );
  const sinks = [...(r.corners ?? []).filter((c) => c.cut), ...asked].map((c) => ({ ...c, region: offset(c.region, 0.1) }));
  const accepted = (p: number[]) =>
    rooms.some((b) => [0, 1, 2].every((k) => p[k] >= b.min[k] && p[k] <= b.max[k])) ||
    sinks.some((c) => {
      const q = apply(c.M, p as Vec).map((v, k) => v + c.b[k]);
      return q[2] > c.z - 0.1 && q[2] < c.above + 0.1 && inside(c.region, [q[0], q[1]]) !== 0;
    });
  const setups = clearOps(input.tris, r.setups, accepted);
  let out = (setups ? checked(input, { ...r, setups, code: post(input, setups, r.size, r.raw) }) : r) as T;
  let cuts = cutsInto(input.tris, out.setups, accepted);
  // A spare pass still cutting in once lifted: left out (its chamfers then show as left, as before it was added).
  const spare = new Set(cuts.filter((c) => out.setups[c.setup].ops[c.op].spare).map((c) => `${c.setup}:${c.op}`));
  if (spare.size) {
    const kept = out.setups.map((s, si) => (s.ops.some((_, oi) => spare.has(`${si}:${oi}`)) ? { ...s, ops: s.ops.filter((_, oi) => !spare.has(`${si}:${oi}`)) } : s));
    out = checked(input, { ...out, setups: kept, code: post(input, kept, r.size, r.raw) }) as T;
    cuts = cutsInto(input.tris, out.setups, accepted);
  }
  const left = cuts.map((c): CamNote => ({ key: 'cutInto', setup: c.setup + 1, d: Math.round(c.depth * 100) / 100, used: out.setups[c.setup].ops[c.op].tool.diameter }));
  return { ...out, notes: [...out.notes.filter((n) => n.key !== 'cutInto'), ...left] };
}

function shop<T extends CamResult & { check: CamCheck }>(input: CamInput, r: T): T {
  // With improvement O1 (approved): a move to where the tool already is is left out.
  let [code, check] = [shopStyle(r.code, input.brand, (c) => shorten(c, true)).code, r.check];
  // Circles as arcs, then ramps that go round as one helix: each step checked again on its own, so a helix
  // that makes a check worse never costs the flat arcs.
  for (const helix of [false, true]) {
    // With the flat arcs, straight feeds within their tolerance of one line as one line (straighter), checked with them.
    const arced = helix ? arcs(code, true) : straighter(arcs(code, false));
    if (arced === code) continue;
    const c = checkProgram(input.tris, arced, input.brand, input.speeds, r.pose, r.corners, shapeTrisOf(input), ignoredAt(input));
    // Nothing worse: the match (never from a pass to below 0.99), collisions, holders, rapids, grazes, cales, gouges.
    const ok =
      c.match >= check.match - 0.0005 &&
      (check.match < 0.99 || c.match >= 0.99) &&
      c.collisions <= check.collisions &&
      c.holders <= check.holders &&
      c.rapids <= check.rapids &&
      c.grazes.length <= check.grazes.length &&
      c.cales <= check.cales &&
      c.misplaced <= check.misplaced &&
      gougeOf(c) <= gougeOf(check);
    if (ok) [code, check] = [arced, c];
  }
  // Straight moves that go on along one line as one line (proved the same moves, so the check holds).
  code = shopStyle(code, input.brand, collinear).code;
  // Last, on a finer grid than the check's: a rapid down past stock it cannot see feeds the rest of the
  // way (checked again, kept when nothing is worse).
  const finer = finerRapids(code, input.brand, input.speeds);
  if (finer !== code) {
    const f = checkProgram(input.tris, finer, input.brand, input.speeds, r.pose, r.corners, shapeTrisOf(input), ignoredAt(input));
    if (f.match >= check.match - 0.0005 && f.collisions <= check.collisions && f.rapids <= check.rapids && f.cales <= check.cales && f.misplaced <= check.misplaced && gougeOf(f) <= gougeOf(check)) [code, check] = [finer, f];
  }
  // The program as it goes out, once more on the finer grid: its cuts into the part count as gouges too. Not the typed
  // texts' (you asked for them): a cut wholly in a text's room.
  check = { ...check, pieces: notAsked(input, r.pose, [...check.pieces, ...fineCuts(input.tris, code, input.brand, input.speeds, r.pose)]) };
  // A side the designer asked for that got no clamping (nothing left to cut there): said, never silently.
  const made = new Set(r.setups.map((x) => x.side));
  const empty = [...new Set(input.sides ?? [])].filter((x) => SIDES.some((y) => y.name === x) && !made.has(x)).map((side): CamNote => ({ key: 'sideEmpty', side }));
  return { ...r, notes: [...r.notes.filter((n) => n.key !== 'sideEmpty'), ...empty], code: code.replace(`=${TIME}MIN`, `=${(Math.round(check.minutes * 10) / 10).toFixed(1)}MIN`), check };
}

/** The program as the post writes it and the check takes it, before shop() shortens it (the proof tests' reference). */
export const posted = (input: CamInput, r: CamResult) => checked(input, { ...r, code: post(input, r.setups, r.size, r.raw) }).code;

function checked(input: CamInput, r: CamResult): CamResult & { check: CamCheck } {
  // The simulation has no vise floor (docs/knowledge): a clamping with a cut within 0.5 mm of it is noted, and locks the program.
  const floorHits: CamNote[] = r.setups.flatMap((s, i) => (s.vise && s.ops.some((op) => lowest(op.lines) < s.vise!.floor + 0.5 - 1e-6) ? [{ key: 'floorHit' as const, setup: i + 1 }] : []));
  r = { ...r, notes: [...r.notes.filter((n) => n.key !== 'floorHit'), ...floorHits] };
  const again = (code: string) => checkProgram(input.tris, code, input.brand, input.speeds, r.pose, r.corners, shapeTrisOf(input), ignoredAt(input));
  let code = r.code;
  let check = again(code);
  if (check.rapids && check.grazes.length === check.rapids) {
    const lines = code.split('\n');
    for (const i of check.grazes) {
      const f = lines.slice(i + 1, i + 6).join(' ').match(/F(\d+)/)?.[1] ?? '300';
      lines[i] = `${lines[i].replace(/\bG00\b/, 'G01')} F${f}.`;
    }
    check = again((code = lines.join('\n')));
  }
  // A rapid down whose rim grazes stock (the check's own grid, its 300k voxels): fed the rest of the way from
  // 1 mm above it, and kept when nothing else is worse (the validation found one 0.2 mm in, from a floor's edge).
  if (check.rapids) {
    const fed = finerRapids(code, input.brand, input.speeds, 300_000, true);
    const c = fed === code ? check : again(fed);
    if (c.rapids < check.rapids && c.collisions < check.collisions && c.match >= check.match - 0.0005 && gougeOf(c) <= gougeOf(check)) [code, check] = [fed, c];
  }
  // Through-cuts over a parallel stop on it (the part's bottom rests there): checked again.
  if (check.cales) check = again((code = overParallels(code, input.speeds ?? speedsFor(input.brand))));
  // A STEP model's shapes (recognize.ts), each checked: the material the program leaves in one is named on it.
  // The general undercut note goes where they name what it is.
  // The typed texts' cuts are asked for: no gouge, here either (the plans are judged on this check).
  check = { ...check, pieces: notAsked(input, r.pose, check.pieces) };
  const shapes = shapeNotes(input, r.pose, check.pieces);
  const named = new Set(shapes.map((n) => n.i!));
  const rounds = roundNotes(input, r, named);
  const seats = seatNotes(input, r, named);
  const drop = (n: CamNote) => n.key === 'shapeLeft' || n.key === 'shapeNoReach' || n.key === 'roundLeft' || n.key === 'chamferIgnored' || n.key === 'chamferCorner' || (n.key === 'holeShortAt' && named.has(n.i!)) || (shapes.length > 0 && n.key === 'undercut');
  // The chamfers no straight tool reaches: ignored (the check accepts them, above), named.
  const all = modelShapes(input) ?? [];
  const chamfers = [...(chamferReach(input)?.faces ?? [])].map(([i, f]): CamNote => ({ key: 'chamferIgnored', shape: all[i].kind, size: shapeSize(all[i]), i, count: f.off.length, of: f.of }));
  // The chamfer corners no tool makes as drawn: named, for the operator to accept or take back to the designer.
  const corners = modelCorners(input)
    .filter((c) => !input.ignoreShapes?.includes(c.i))
    .map((c): CamNote => ({ key: 'chamferCorner', shape: all[c.i].kind, size: shapeSize(all[c.i]), i: c.i, count: c.faces.length, faces: c.faces }));
  return { ...r, notes: [...r.notes.filter((n) => !drop(n)), ...shapes, ...rounds, ...seats, ...chamfers, ...corners], code, check };
}

/**
 * A STEP model's rounded edges the corner-rounding mill did not make (a loop rounded on part of it only, no mill of its
 * radius, no room): left sharp, named on the shape, as the check is blind to so thin a strip (hunt R2B-5). A round standing
 * up in a clamping is a wall's corner: the end mills make it there.
 */
function roundNotes(input: CamInput, r: CamResult, named: Set<number>): CamNote[] {
  const shapes = modelShapes(input);
  if (!shapes?.some((f) => f.kind === 'round') || !input.faces) return [];
  const exact = new Map(exactFaces(input.tris, input.faces, input.brep).map((e) => [e.id, e]));
  // Made by the corner-rounding mill, or by the ball end mill along it (A054: its faces among the slopes it finished).
  const done = new Set(r.setups.flatMap((s) => [...(s.rounded ?? []), ...(s.sloped ?? [])]));
  // The rim of a shape left as it is (ignored: a pocket never cut) has no edge to round.
  const kept = (input.ignoreShapes ?? []).flatMap((k) => (shapes[k]?.box ? [shapes[k].box!] : []));
  const onKept = (e: ExactFace) => kept.some((b) => e.tris.every((t) => [0, 1, 2].every((c) => [0, 1, 2].every((k) => Math.abs(input.tris[t * 9 + c * 3 + k] - (b[k] + b[k + 3]) / 2) <= (b[k + 3] - b[k]) / 2 + e.r! + 0.1))));
  return shapes.flatMap((f, i): CamNote[] => {
    if (f.kind !== 'round' || named.has(i) || input.ignoreShapes?.includes(i)) return [];
    // What a round of span θ leaves of the sharp edge it replaces: r² (tan(θ/2) - θ/2) along its length (area / rθ).
    const mm3 = f.faces.reduce((sum, id) => {
      const e = exact.get(id);
      const th = ((e?.span ?? 90) * Math.PI) / 180;
      if (!e || e.kind !== 'cylinder' || e.concave || !e.r || th > 0.9 * Math.PI || done.has(id) || onKept(e) || r.setups.some((s) => Math.abs(apply(s.R, e.n)[2]) > 0.999)) return sum;
      return sum + (e.area * e.r * (Math.tan(th / 2) - th / 2)) / th;
    }, 0);
    return mm3 >= 1 ? [{ key: 'roundLeft', shape: f.kind, size: shapeSize(f), side: f.from.join(' '), mm3: Math.round(mm3), i }] : [];
  });
}

/**
 * A STEP model's counterbores no tool is as wide as, down at their floor: the ring left round the drilled hole, named on
 * the shape, as the check is blind to one that thin (a difference shows three of its cells thick, 2 mm on a 50 mm part;
 * four Ø4 seats on Ø3 holes never milled read as a match of 1). From the plan's own moves, each clamping in its frame.
 */
function seatNotes(input: CamInput, r: CamResult, named: Set<number>): CamNote[] {
  const shapes = modelShapes(input);
  const tris = shapeTrisOf(input);
  if (!shapes || !tris) return [];
  const b = bounds(input.tris);
  // Each one's floor's middle in the model centred on its box (as the clampings lay it), and the side it opens to.
  const seats = shapes.flatMap((f, i) => {
    const a = 'XYZ'.indexOf(f.axis ?? '-');
    const d = SIDES.find((x) => x.name === f.from[0])?.d;
    if (f.kind !== 'counterbore' || a < 0 || !f.at || !f.d || !f.depth || !d || named.has(i) || input.ignoreShapes?.includes(i)) return [];
    const along = tris[i].flatMap((t) => [0, 1, 2].map((c) => input.tris[t * 9 + c * 3 + a]));
    if (!along.length) return [];
    const c = [0, 1, 2].map((k) => (k === a ? (d[a] > 0 ? Math.min(...along) : Math.max(...along)) : f.at![k > a ? k - 1 : k]) - (b.min[k] + b.max[k]) / 2) as Vec;
    return [{ f, i, d, c, R: f.d / 2, depth: f.depth, wide: 0 }];
  });
  for (const s of r.setups) {
    const here = seats.filter((x) => apply(s.R, x.d)[2] > 0.999).map((x) => ({ x, p: apply(s.R, x.c).map((v, k) => v + s.t[k]) }));
    if (!here.length) continue;
    for (const op of s.ops) {
      const rad = profileOf(op.tool);
      if (!rad) continue;
      // A tool inside one, its tip at the floor or under it (the hole's drill): how wide it is at the counterbore's top.
      feedPoints(op.lines, (px, py, pz) => {
        for (const { x, p } of here) {
          const off = Math.hypot(px - p[0], py - p[1]);
          if (pz < p[2] + 0.05 && off < x.R) x.wide = Math.max(x.wide, off + rad(p[2] + x.depth - pz));
        }
      });
    }
  }
  // The operator's side stock stays on its wall on purpose.
  const short = 0.06 + (input.sideStock ?? 0);
  return seats.flatMap(({ f, i, R, depth, wide }): CamNote[] => {
    const mm3 = wide < R - short ? Math.PI * (R * R - wide * wide) * depth : 0;
    return mm3 >= 1 ? [{ key: 'shapeLeft', shape: f.kind, size: shapeSize(f), side: f.from.join(' '), mm3: Math.round(mm3), i }] : [];
  });
}

/** A STEP model's shapes, once per model (its faces' array). */
const shapesOf = new WeakMap<Int32Array, Feature[]>();
export function modelShapes(input: CamInput): Feature[] | undefined {
  const f = input.faces;
  if (!f || f.length !== input.tris.length / 9) return undefined;
  return shapesOf.get(f) ?? shapesOf.set(f, recognizeFaces(input.tris, f, exactFaces(input.tris, f, input.brep)).features).get(f)!;
}

/** A STEP model's chamfer corners no tool makes as drawn (chamferCorners.ts), once per model. */
const cornersOf = new WeakMap<Int32Array, { i: number; faces: number[] }[]>();
function modelCorners(input: CamInput): { i: number; faces: number[] }[] {
  const f = input.faces;
  const shapes = modelShapes(input);
  if (!f || !shapes) return [];
  return cornersOf.get(f) ?? cornersOf.set(f, chamferCorners(exactFaces(input.tris, f, input.brep), faceEdges(input.tris, f), shapes)).get(f)!;
}

/** A STEP model's shapes' triangles, in their order (step 4: which clampings cut each). */
function shapeTrisOf(input: CamInput): number[][] | undefined {
  const found = modelShapes(input);
  if (!found || !input.faces) return undefined;
  const hit = trisOf.get(input.faces);
  if (hit) return hit;
  const of = new Map<number, number[]>();
  input.faces.forEach((f, t) => (of.get(f) ?? of.set(f, []).get(f)!).push(t));
  const out = found.map((f) => f.faces.flatMap((id) => of.get(id) ?? []));
  trisOf.set(input.faces, out);
  return out;
}
const trisOf = new WeakMap<Int32Array, number[][]>();

/** A STEP model's shapes' rooms (recognize.ts, opts.rooms: the same shapes, in the same order): step 4's kept rooms. */
function modelRooms(input: CamInput): Recognition['rooms'] {
  const f = input.faces;
  if (!f || f.length !== input.tris.length / 9) return undefined;
  if (!roomsOf.has(f)) roomsOf.set(f, recognizeFaces(input.tris, f, exactFaces(input.tris, f, input.brep), { rooms: true }).rooms);
  return roomsOf.get(f);
}
const roomsOf = new WeakMap<Int32Array, Recognition['rooms']>();

/**
 * Step 4: only the shapes the operator may change (shapeEditable), each once; a hole's line (shapeStack: the hole, its
 * countersink, its counterbore) together, ignored whole, or moved whole to a side every one of them is reached from.
 */
export function shapeEditsOf(input: CamInput): CamInput {
  if (!input.ignoreShapes?.length && !input.moveShapes?.length) return input;
  const shapes = modelShapes(input);
  if (!shapes) return { ...input, ignoreShapes: undefined, moveShapes: undefined };
  const box = bounds(input.tris);
  const ok = (i: number) => Number.isInteger(i) && i >= 0 && i < shapes.length && shapeStack(shapes, i).every((j) => shapeEditable(shapes[j], box));
  const ignore = [...new Set((input.ignoreShapes ?? []).filter(ok).flatMap((i) => shapeStack(shapes, i)))];
  const move: { i: number; to: string }[] = [];
  for (const m of input.moveShapes ?? []) {
    if (!ok(m.i) || ignore.includes(m.i) || move.some((x) => x.i === m.i)) continue;
    const line = shapeStack(shapes, m.i);
    if (line.every((j) => shapes[j].from.includes(m.to) && !ignore.includes(j))) move.push(...line.filter((j) => !move.some((x) => x.i === j)).map((j) => ({ i: j, to: m.to })));
  }
  return { ...input, ignoreShapes: ignore.length ? ignore : undefined, moveShapes: move.length ? move : undefined };
}

/** Step 4: the shapes a clamping keeps as stock: those ignored, and those moved to a clamping still to come (not this one). */
export function keptShapes(input: Pick<CamInput, 'ignoreShapes' | 'moveShapes'>, side: string, before: string[]): number[] {
  const out = new Set(input.ignoreShapes ?? []);
  for (const m of input.moveShapes ?? []) if (m.to !== side && !before.includes(m.to)) out.add(m.i);
  return [...out];
}

/**
 * Step 4: a clamping's kept rooms (keptShapes) as stock seen from its top (frame: the model's point -> the clamping's):
 * at a level, each column of their cells (the recognizer's grid) whose top is over it (nothing is cut under kept stock
 * either), joined, less half a cell (a neighbour's room is never held). Null: none kept here.
 */
function keptRooms(input: CamInput, kept: number[], frame: (p: Vec) => Vec): ((z: number) => Region) | null {
  const rooms = kept.length ? modelRooms(input) : undefined;
  if (!rooms) return null;
  const { min, st, off, n } = rooms;
  const centre = (i: number, j: number, k: number): Vec => [min[0] + (i + 0.5 + off[0]) * st[0], min[1] + (j + 0.5 + off[1]) * st[1], min[2] + (k + 0.5 + off[2]) * st[2]];
  // Which model axis lies along the clamping's X, Y, Z (a turn of the 24), and the cells' size along them.
  const o = frame(centre(0, 0, 0));
  const ax = [0, 1, 2].map((a) => [0, 1, 2].find((k) => Math.abs(frame(centre(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0))[a] - o[a]) > 1e-9)!);
  const ext = ax.map((k) => st[k]);
  const cols = new Map<number, { x: number; y: number; top: number }>();
  for (const i of kept)
    for (const id of rooms.cells[i] ?? []) {
      const idx = [id % n[0], Math.floor(id / n[0]) % n[1], Math.floor(id / (n[0] * n[1]))];
      const q = frame(centre(idx[0], idx[1], idx[2]));
      const key = idx[ax[0]] * n[ax[1]] + idx[ax[1]];
      const c = cols.get(key);
      // Its top cell's centre (half a cell under the room's top: a level at a floor the room starts at, a hole's under
      // a pocket, never keeps the slab over it).
      if (!c) cols.set(key, { x: q[0], y: q[1], top: q[2] });
      else c.top = Math.max(c.top, q[2]);
    }
  if (!cols.size) return null;
  const list = [...cols.values()].sort((p, q) => p.y - q.y || p.x - q.x);
  const e = Math.min(ext[0], ext[1]) / 2;
  return (z: number) => {
    // Runs along X in each row, one rectangle each.
    const rects: Region = [];
    let run: { x0: number; x1: number; y: number } | null = null;
    for (const c of list) {
      if (c.top < z - 1e-6) continue;
      if (run && Math.abs(c.y - run.y) < 1e-6 && Math.abs(c.x - ext[0] - run.x1) < 1e-6) run.x1 = c.x;
      else {
        if (run) rects.push([[run.x0 - ext[0] / 2, run.y - ext[1] / 2], [run.x1 + ext[0] / 2, run.y - ext[1] / 2], [run.x1 + ext[0] / 2, run.y + ext[1] / 2], [run.x0 - ext[0] / 2, run.y + ext[1] / 2]]);
        run = { x0: c.x, x1: c.x, y: c.y };
      }
    }
    if (run) rects.push([[run.x0 - ext[0] / 2, run.y - ext[1] / 2], [run.x1 + ext[0] / 2, run.y - ext[1] / 2], [run.x1 + ext[0] / 2, run.y + ext[1] / 2], [run.x0 - ext[0] / 2, run.y + ext[1] / 2]]);
    return rects.length ? offset(union(rects, []), -e) : [];
  };
}

/**
 * You (2026-12-01: "if there is a chamfer that the app cant ever reach from any direction then it can be ignored but
 * mentioned"): a STEP model's chamfer faces no straight tool along any axis reaches (one inside an undercut), by chamfer
 * shape (the recognizer groups chamfers of one size: a part's 23 are one shape), and the room round them the check
 * accepts (their own faces' only: no neighbour's uncut material). A face is reached when the removal grid's cell just
 * off it (1.5 cells, either way: inside is never reached) is reached from some side. The recognizer's `from` cannot tell:
 * it says which way a face looks, not what stands in front of it.
 */
function chamferReach(input: CamInput): { faces: Map<number, { off: number[]; of: number }>; at: (p: Vec) => boolean } | null {
  const shapes = modelShapes(input);
  const faces = input.faces;
  if (!faces || !shapes?.some((f) => f.kind === 'chamfer')) return null;
  const was = chamfersOf.get(faces);
  if (was !== undefined) return was;
  const b = bounds(input.tris);
  const { occ, reach, grid } = reachable(input.tris, b.min.map((v) => v - 2) as Vec, b.max.map((v) => v + 2) as Vec);
  const [gx, gy] = [grid.n[0], grid.n[1]];
  const T = input.tris;
  const cellOf = (q: number[]) => {
    const c = [0, 1, 2].map((k) => Math.floor((q[k] - grid.origin[k]) / grid.step[k]));
    return c.some((x, k) => x < 0 || x >= grid.n[k]) ? -1 : c[2] * gx * gy + c[1] * gx + c[0];
  };
  const normal = (t: number) => {
    const a = [0, 1, 2].map((k) => T[t * 9 + k]);
    const u = [0, 1, 2].map((k) => T[t * 9 + 3 + k] - a[k]);
    const v = [0, 1, 2].map((k) => T[t * 9 + 6 + k] - a[k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(n[0], n[1], n[2]);
    return len < 1e-12 ? null : n.map((x) => x / len);
  };
  const mid = (t: number) => [0, 1, 2].map((k) => (T[t * 9 + k] + T[t * 9 + 3 + k] + T[t * 9 + 6 + k]) / 3);
  const reached = (t: number) => {
    const n = normal(t);
    if (!n) return false;
    const m = mid(t);
    return [1, -1].some((sign) => {
      const i = cellOf([0, 1, 2].map((k) => m[k] + sign * n[k] * 1.5 * grid.step[k]));
      return i >= 0 && reach.some((r) => r[i] === 1);
    });
  };
  const byFace = new Map<number, number[]>();
  for (let t = 0; t < faces.length; t++) (byFace.get(faces[t]) ?? byFace.set(faces[t], []).get(faces[t])!).push(t);
  const out = new Map<number, { off: number[]; of: number }>();
  const mask = new Uint8Array(reach[0].length);
  shapes.forEach((f, i) => {
    if (f.kind !== 'chamfer') return;
    const off = f.faces.filter((id) => !(byFace.get(id) ?? []).some(reached));
    if (!off.length) return;
    out.set(i, { off, of: f.faces.length });
    // Its room: what is off each such face (free cells only: the material it would have cut, never the part), within its
    // size and a cell.
    const depth = ((f as { size?: number }).size ?? 1) + Math.max(...grid.step);
    for (const id of off)
      for (const t of byFace.get(id) ?? []) {
        const n = normal(t);
        if (!n) continue;
        const pts = [mid(t), ...[0, 1, 2].map((c) => [0, 1, 2].map((k) => T[t * 9 + c * 3 + k]))];
        for (const q of pts)
          for (let d = -depth; d <= depth; d += Math.min(...grid.step) / 2) {
            const i2 = cellOf([0, 1, 2].map((k) => q[k] + n[k] * d));
            if (i2 >= 0 && !occ[i2]) mask[i2] = 1;
          }
      }
  });
  const res = out.size ? { faces: out, at: (p: Vec) => { const i = cellOf(p); return i >= 0 && mask[i] === 1; } } : null;
  chamfersOf.set(faces, res);
  return res;
}
const chamfersOf = new WeakMap<Int32Array, ReturnType<typeof chamferReach>>();

/** The chamfer shapes with faces no straight tool reaches (chamferReach). */
export const unreachedChamfers = (input: CamInput): number[] => [...(chamferReach(input)?.faces.keys() ?? [])];

/** Step 4: whether a point of the model's frame lies in an ignored shape's room (a cell of it, or next to one). */
function ignoredAt(input: CamInput): ((p: Vec) => boolean) | undefined {
  // And the chamfer faces no straight tool reaches (you, 2026-12-01: "ignored but mentioned").
  const chamfers = chamferReach(input);
  const own = operatorIgnored(input);
  return own && chamfers ? (p) => own(p) || chamfers.at(p) : (own ?? chamfers?.at);
}

/** The operator's ignored shapes' rooms (a cell of one, or next to one). */
function operatorIgnored(input: CamInput): ((p: Vec) => boolean) | undefined {
  const ids = input.ignoreShapes ?? [];
  const rooms = ids.length ? modelRooms(input) : undefined;
  if (!rooms) return undefined;
  const { min, st, off, n } = rooms;
  const mask = new Uint8Array(n[0] * n[1] * n[2]);
  for (const i of ids)
    for (const id of rooms.cells[i] ?? []) {
      const [a, b, c] = [id % n[0], Math.floor(id / n[0]) % n[1], Math.floor(id / (n[0] * n[1]))];
      for (let dk = -1; dk <= 1; dk++)
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const [i2, j2, k2] = [a + di, b + dj, c + dk];
            if (i2 >= 0 && j2 >= 0 && k2 >= 0 && i2 < n[0] && j2 < n[1] && k2 < n[2]) mask[(k2 * n[1] + j2) * n[0] + i2] = 1;
          }
    }
  return (p) => {
    const q = [0, 1, 2].map((k) => Math.round((p[k] - min[k]) / st[k] - 0.5 - off[k]));
    return q.every((v, k) => v >= 0 && v < n[k]) && mask[(q[2] * n[1] + q[1]) * n[0] + q[0]] === 1;
  };
}

/**
 * Phase 3's check (A045): each of the model's shapes against the simulated part. The material left (the check's pieces,
 * in the program's frame: pose) goes to the shape whose box holds most of it; a shape left with 1 mm³ or more is named,
 * as one no straight tool along an axis reaches when it has no side (a hole at an angle).
 */
export function shapeNotes(input: CamInput, pose: CamResult['pose'], pieces: Piece[]): CamNote[] {
  const shapes = modelShapes(input);
  if (!shapes || !pose) return [];
  const Rt = transpose(pose.R);
  const boxes = shapes.map((f) => {
    if (f.box) return { lo: f.box.slice(0, 3) as Vec, hi: f.box.slice(3) as Vec };
    const pts = f.faces.flatMap((id) => [...Array(input.tris.length / 9).keys()].filter((t) => input.faces![t] === id)).flatMap((t) => [0, 1, 2].map((c) => [0, 1, 2].map((k) => input.tris[t * 9 + c * 3 + k]) as Vec));
    return pts.length ? { lo: [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))) as Vec, hi: [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]))) as Vec } : null;
  });
  const left = new Map<number, number>();
  for (const p of pieces) {
    if (p.kind !== 'left') continue;
    // Its box back in the model's frame.
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((b) => apply(Rt, [0, 1, 2].map((k) => ((b >> k) & 1 ? p.max[k] : p.min[k]) - pose.t[k]) as Vec));
    const lo = [0, 1, 2].map((k) => Math.min(...corners.map((c) => c[k])));
    const hi = [0, 1, 2].map((k) => Math.max(...corners.map((c) => c[k])));
    // The shape holding most of it; of two holding it alike (a groove inside a bore's box), the smaller: the one it is.
    let best = -1;
    let most = 0;
    const size = (i: number) => [0, 1, 2].reduce((t, k) => t * (boxes[i]!.hi[k] - boxes[i]!.lo[k]), 1);
    boxes.forEach((b, i) => {
      if (!b) return;
      const v = [0, 1, 2].reduce((t, k) => t * Math.max(0, Math.min(hi[k], b.hi[k]) - Math.max(lo[k], b.lo[k])), 1);
      if (v > most * 1.01 || (v >= most * 0.99 && v > 0 && best >= 0 && size(i) < size(best))) [best, most] = [i, Math.max(v, most)];
    });
    if (best >= 0) left.set(best, (left.get(best) ?? 0) + p.mm3);
  }
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return [...left]
    .filter(([i, mm3]) => mm3 >= 1 && !input.ignoreShapes?.includes(i) && !(chamferReach(input)?.faces.get(i)?.off.length === shapes[i].faces.length))
    .map(([i, mm3]) => {
      const f = shapes[i];
      const b = boxes[i]!;
      const size = shapeSize(f) || [0, 1, 2].map((k) => r1(b.hi[k] - b.lo[k])).join(' × ');
      return { key: f.from.length ? ('shapeLeft' as const) : ('shapeNoReach' as const), shape: f.kind, size, side: f.from.join(' '), mm3: Math.round(mm3), i };
    });
}

/**
 * Shop rule: no tool more than CALE_TOUCH into a parallel. When one goes deeper, every feed move over one (within the tool's radius, inside
 * the vise) and below its top is raised to its top, the part's bottom resting there: a through-cut
 * stops there, not 0.2 below. A move that runs onto or off one is split at the edge, going up or
 * down beside it. Moves only ever go higher. A drilled hole over one keeps its depth (its point
 * would still go in): it stays a collision.
 */
function overParallels(code: string, speeds: MachineSpeeds): string {
  const tp = parseToolpath(code, speeds);
  const an = analyseProgram(tp, { jawHeight: JAW });
  const lines = code.split('\n');
  const z3 = (p: number[], q: number[], t: number) => p.map((v, k) => v + (q[k] - v) * t);
  for (const s of an.setups) {
    if (!s.cales?.length || !s.moves || !s.clampBox) continue;
    const spans: [number, number][] = s.jawTopZ !== null ? viseSpans(s) : [[s.clampBox.min[0], s.clampBox.max[0]]];
    let at: number | null = null; // the height the tool is really at after the last rewritten move
    for (let mi = s.moves[0]; mi <= s.moves[1]; mi++) {
      const m = tp.moves[mi];
      if (m.setup !== s.index) continue;
      if (m.kind !== 'feed' || m.points.length !== 2) {
        at = null;
        continue;
      }
      const r = (m.dia ?? 0) / 2 + 0.05;
      const boxes = s.cales.flatMap((c) => spans.map(([a, b]) => ({ x: [a - r, b + r], y: [c.y[0] - r, c.y[1] + r], top: c.top })));
      const [p, q] = m.points;
      // Split where it crosses a box's edge or its top; each piece over a box below its top goes up to it.
      const ts = [0, 1];
      for (const bx of boxes) {
        for (const k of [0, 1] as const) for (const e of k ? bx.y : bx.x) if (q[k] !== p[k]) ts.push((e - p[k]) / (q[k] - p[k]));
        if (q[2] !== p[2]) ts.push((bx.top - p[2]) / (q[2] - p[2]));
      }
      const cuts = [...new Set(ts.filter((t) => t >= 0 && t <= 1).map((t) => Math.round(t * 1e9) / 1e9))].sort((u, v) => u - v);
      const lift = (t0: number, t1: number) => {
        const mid = z3(p, q, (t0 + t1) / 2);
        return Math.max(-Infinity, ...boxes.filter((bx) => mid[0] > bx.x[0] && mid[0] < bx.x[1] && mid[1] > bx.y[0] && mid[1] < bx.y[1] && mid[2] < bx.top - 1e-6).map((bx) => bx.top));
      };
      const pieces = cuts.slice(1).map((t1, i) => ({ t0: cuts[i], t1, top: lift(cuts[i], t1) }));
      if (pieces.every((pc) => pc.top === -Infinity)) {
        // Back to its own height (a line without a height of its own would stay up).
        if (at !== null && Math.abs(at - p[2]) > 1e-6 && !/Z-?[\d.]/.test(lines[m.line])) lines[m.line] += ` Z${n3(q[2])}`;
        at = null;
        continue;
      }
      const n = lines[m.line].match(/^N\d+\s*/)?.[0] ?? '';
      const f = lines[m.line].match(/F[\d.]+/)?.[0];
      const out: string[] = [];
      let z = at ?? p[2];
      for (const pc of pieces) {
        const [a, b] = [z3(p, q, pc.t0), z3(p, q, pc.t1)];
        const [za, zb] = [Math.max(a[2], pc.top), Math.max(b[2], pc.top)];
        if (Math.abs(za - z) > 1e-6) out.push(`G01 Z${n3(za)}`); // up or down beside the parallel
        out.push(`G01 X${n3(b[0])} Y${n3(b[1])} Z${n3(zb)}`);
        z = zb;
      }
      out[0] = `${n}${out[0]}${f ? ` ${f}` : ''}`;
      lines[m.line] = out.join('\n');
      at = z;
    }
  }
  return lines.join('\n');
}

/** All the pieces cut out of the part that the model keeps, added up (mm³): an overcut (four small ones are one bad part). */
export const gougeOf = (c: CamCheck) => Math.round(c.pieces.reduce((t, p) => t + (p.kind === 'cut' ? p.mm3 : 0), 0));

/**
 * The program for a part: planned with each of its sides as the height in the vise (thinnest
 * first), each checked like the toolpath viewer checks it, the right one (99 % like the model, no
 * collision, held safely) that takes the least time kept. `progress` after each try.
 */
export function camProgram(input: CamInput, progress: (done: number, of: number) => void = () => {}): CamResult & { check: CamCheck } {
  input = shapeEditsOf(input);
  const r = planOnce(input, progress);
  const tries = holdTries(input, r);
  if (!tries) return r;
  for (const [k, alt] of tries.inputs.entries()) {
    let plan: CamResult & { check: CamCheck };
    try {
      plan = planOnce(alt, () => {});
    } catch {
      continue;
    }
    if (goodPlan(plan)) return withHold(r, tries.weak, tries.sides[k]);
  }
  return r;
}

/**
 * You (2026-11-27): a clamping with no good way of holding the part (the vise does not hold it) with
 * the operator's side up first is an error, and the first side that holds every clamping in the vise is suggested (the
 * opposite one tried first): each planned fresh with that side up (none of this layout's own choices). They do
 * not depend on each other: the page plans them side by side (cam.worker: tries).
 */
export function holdTries(input: CamInput, r: CamResult): { weak: number; sides: string[]; inputs: CamInput[] } | null {
  const weak = r.setups.findIndex((s) => !s.physics.ok);
  if (!input.orient || input.noSuggest || weak < 0) return null;
  const up = SIDES.find((x) => x.name === input.orient!.side)!;
  const flip = SIDES.find((x) => x.d.every((v, k) => v === -up.d[k]))!.name;
  const sides = [flip, ...SIDES.map((x) => x.name).filter((x) => x !== flip && x !== up.name)];
  const inputs = sides.map((side): CamInput => ({ ...input, orient: { side, spin: false }, noSuggest: true, live: undefined, second: undefined, sides: undefined, clamps: undefined, jawRests: undefined, steps: undefined, stops: undefined, spacersY: undefined, spacersYp: undefined, turns: undefined, frames: undefined, moves: undefined, swaps: undefined, moveShapes: undefined, skip: undefined, finish: undefined, reserve: undefined }));
  return { weak, sides, inputs };
}

/** The program with the side suggested for the clamping that holds badly (holdTries). */
export const withHold = <T extends CamResult>(r: T, weak: number, side: string): T => ({ ...r, notes: [...r.notes, { key: 'holdOther', setup: weak + 1, side }] });

/** Right: like the model, nothing hit, and the vise holds the part safely in every setup. */
export function goodPlan(r: CamResult & { check: CamCheck }): boolean {
  return r.check.match >= 0.99 && r.check.collisions === 0 && r.check.misplaced === 0 && gougeOf(r.check) < GOUGE_MM3 && r.setups.every((x) => x.physics.ok);
}

function planOnce(asked: CamInput, progress: (done: number, of: number) => void): CamResult & { check: CamCheck } {
  // You (2026-12-03): a tool put in by hand may leave the part unlike the model on purpose (a drill of another Ø): that
  // never chooses the plan. The way it is planned (the blank, a face left to one clamping) is found without the swaps,
  // as the program was made before them; then that plan is made once with them.
  const input: CamInput = asked.swaps?.length ? { ...asked, swaps: undefined } : asked;
  const b = bounds(input.tris);
  // The operator's layout is planned alone; else each side as the height, thinnest first.
  const order = input.orient ? [SIDES.find((s) => s.name === input.orient!.side)!.d.findIndex((v) => v !== 0)] : [0, 1, 2].sort((p, q) => b.max[p] - b.min[p] - (b.max[q] - b.min[q]));
  let best: (CamResult & { check: CamCheck }) | null = null;
  // Right: like the model, nothing hit, and the vise holds the part safely in every setup.
  const good = goodPlan;
  let bestAxis = order[0];
  const at = (r: CamResult & { check: CamCheck }) => ({ minutes: r.check.minutes, clampings: r.setups.length });
  let bestInput = input;
  // A blank too thin under the part for the 0.5 mm method that way up: that way is not planned (thinBlank); none: refused.
  let thin: Error | null = null;
  const plans = (inp: CamInput) =>
    order.forEach((axis, i) => {
      let r: CamResult;
      try {
        r = planFor(inp, axis);
      } catch (e) {
        if (!/^thinBlank/.test((e as Error).message)) throw e;
        thin ??= e as Error;
        // The live view back where the program made stands (this way was dropped after it began).
        input.live?.({ kind: 'stage', stage: 'post' });
        progress(i + 1, order.length);
        return;
      }
      input.live?.({ kind: 'stage', stage: 'check' });
      const now = checked(inp, r);
      input.live?.({ kind: 'stage', stage: 'post' });
      progress(i + 1, order.length);
      const better = !best || (good(now) && (!good(best) || cheaper(at(now), at(best)))) || (!good(now) && !good(best) && now.check.match > best.check.match);
      if (better) [best, bestAxis, bestInput] = [now, axis, inp];
    });
  plans(input);
  // No side picked and the busiest face first fails the checks: the other face first (the 0.5 mm method holds either way).
  if ((!best || !good(best)) && !input.orient && !input.white) plans({ ...input, simplerFirst: true });
  if (!best && thin) throw thin;
  // None passes with the blank 2 mm over the part (e.g. the outside cut through first leaves the next clamping
  // only a narrow face to hold, where the shop rests the part on a ledge): planned again with it centred.
  if (!good(best!) && !input.margins) plans({ ...input, centred: true });
  // You: a face finished in two clampings shows a step where they meet. Planned again with each such face the last
  // clamping reaches whole left to it (the others keep RESERVE off it); kept when it passes, splits less and takes at
  // most a tenth longer.
  if (good(best!) && best!.pose && !input.reserve) {
    const was = oneClamping(input.tris, best!.code, input.brand, input.speeds, best!.pose, best!.setups.map((x) => x.side));
    if (was.reserve.length) {
      const inp = { ...bestInput, reserve: was.reserve };
      const now = checked(inp, planFor(inp, bestAxis));
      const after = now.pose ? oneClamping(input.tris, now.code, input.brand, input.speeds, now.pose, now.setups.map((x) => x.side)) : null;
      // Never for stock left on a face (a reserved skin no clamping cut): the check's grid is too coarse to see 1 mm.
      if (good(now) && after && after.splitMm2 < was.splitMm2 && after.uncutMm2 <= was.uncutMm2 + 1 && now.check.minutes <= best!.check.minutes * 1.1) [best, bestInput] = [now, inp];
    }
  }
  if (asked.swaps?.length) {
    const inp = { ...bestInput, swaps: asked.swaps };
    progress(0, 1);
    const r = planFor(inp, bestAxis);
    input.live?.({ kind: 'stage', stage: 'check' });
    best = checked(inp, r);
    input.live?.({ kind: 'stage', stage: 'post' });
    progress(1, 1);
  }
  // Written the shop's way at the end: the same moves in the shop's words (style.ts proves them
  // alike, the check holds), then circles as arcs, checked again in the simulation and taken only
  // when nothing is worse than before.
  return shop(input, clearOfPart(input, best!));
}

/** The program with the part's `vertical` model axis as its height in the first two setups. */
function planFor(input: CamInput, vertical: number): CamResult {
  input.live?.({ kind: 'reset' });
  const limits = input.limits ?? DEFAULT_LIMITS;
  const mat = input.material;
  const missing: Need[] = [];
  const notes: CamNote[] = [];
  // The walls left inside held faces where the jaws or the stop keep the tools off, in their setup's frame.
  const walls: { R: Mat3; t: Vec; z: number; above: number; region: Region }[] = [];
  // The inside corners left at a mill's radius on purpose (CORNER_R), in their setup's frame: no clamping more for them.
  const corners: { R: Mat3; t: Vec; z: number; above: number; region: Region; cut?: boolean }[] = [];
  const needOnce = (n: Need) => {
    if (!missing.some((m) => m.category === n.category && Math.abs(m.diameter - n.diameter) < 0.01)) missing.push(n);
    else {
      const m = missing.find((x) => x.category === n.category && Math.abs(x.diameter - n.diameter) < 0.01)!;
      m.minLength = Math.max(m.minLength, n.minLength);
    }
  };

  // A later clamping's narrow rest open to its opposite side (a through window's far end past its mills): the mill is asked
  // for at the end, only when no clamping came from that side (one planned later, or added for what is left, cuts it).
  const farEnds: { side: string; need: Need }[] = [];
  // The relief corners each clamping left a post round (its side: their axes, in the model's frame), for the turned-over one.
  const postsBy = new Map<string, { m: Vec; d: Vec; r: number; a: Vec; b: Vec }[]>();

  // The model centred on its box.
  const b0 = bounds(input.tris);
  const c0: Vec = [0, 1, 2].map((k) => -(b0.min[k] + b0.max[k]) / 2) as Vec;
  const tris = turnTris(input.tris, IDENTITY, c0);
  const size = [0, 1, 2].map((k) => b0.max[k] - b0.min[k]) as Vec;
  // Raw: the thinnest side gets the thickness allowance, the others the side allowance.
  const order = [0, 1, 2].sort((a, b) => size[a] - size[b]);
  const allow = knowledge.allowance ?? [10, 4, 4];
  // Clamping 1's gap from the outline cut down to the jaw tops (you: 1 mm, up to 1.5 in the settings; never under 1).
  const gap = jawGap(input.jawGap);
  // The designer's blank: never any stock on a top plate's white face (it is never faced).
  const white = SIDES.find((x) => x.name === input.white);
  // A side under 0 puts the blank's face inside the part: never planned (the page checks each side too).
  if (input.margins && ![...input.margins.lo, ...input.margins.hi].every((v) => Number.isFinite(v) && v >= 0 && v <= 200)) throw new Error('The blank: stock on each side must be 0 to 200 mm.');
  const margins = input.margins && {
    lo: input.margins.lo.map((v, k) => (white && white.d[k] < 0 ? 0 : v)) as Vec,
    hi: input.margins.hi.map((v, k) => (white && white.d[k] > 0 ? 0 : v)) as Vec,
  };
  const raw: Vec = margins ? (size.map((s, k) => s + margins.lo[k] + margins.hi[k]) as Vec) : (input.raw ?? (size.map((s, k) => s + allow[order.indexOf(k)]) as Vec));
  const rawLo = (margins ? size.map((s, k) => -s / 2 - margins.lo[k]) : raw.map((v) => -v / 2)) as Vec;
  const rawHi = (margins ? size.map((s, k) => s / 2 + margins.hi[k]) : raw.map((v) => v / 2)) as Vec;

  // Sides: the two faces of the chosen height, then whichever reaches most of what is left.
  // The operator's layout: its side first (then the opposite one), both turned as chosen.
  const first = input.orient ? SIDES.findIndex((s) => s.name === input.orient!.side) : -1;
  const thin = first >= 0 ? SIDES[first].d.findIndex((v) => v !== 0) : vertical;
  // The operator's pair of sides turns as chosen; any other side turns a quarter when the jaws would
  // otherwise hold it by its short faces, if it fits one vise turned (the engineers hold the long faces
  // in 21 of 24 clampings: more surface held, sturdier).
  const across = (si: number) => {
    const e = apply(upTurn(SIDES[si].d), size).map(Math.abs);
    return e[0] < e[1] - 0.5 && e[1] <= VISE.width + OVERHANG;
  };
  const spun = (si: number) => (first >= 0 && SIDES[si].d[thin] !== 0 ? !!input.orient?.spin : across(si));
  // A STEP model's exact faces (faces.ts): its holes taken from them, exact.
  const exact = input.faces && input.faces.length === tris.length / 9 ? exactFaces(tris, input.faces, input.brep, c0) : undefined;
  // Which of them meet in inside corners (a slope next to a wall is left: the ball would cut into the wall).
  const edges = exact && input.faces ? faceEdges(tris, input.faces) : [];
  // Its shapes (recognize.ts): its holes taken from them (phase 3).
  const shapes = exact ? modelShapes(input) : undefined;
  // Step 4 (you): a shape ignored is no side's; one moved, only the side it was moved to's (its holes drilled there).
  const shapesFor = (side: string) => shapes?.filter((_, i) => !input.ignoreShapes?.includes(i) && !input.moveShapes?.some((m) => m.i === i && m.to !== side));
  const featuresOf = (side: (typeof SIDES)[number], spin = false, turn?: Mat3) => sideFeatures(tris, side, spin, turn, exact, shapesFor(side.name));
  const feats = SIDES.map((s, si) => featuresOf(s, spun(si)));
  // The operator's turn of clamping 1 (its side up the one asked, orient), used as given.
  const frame0 = frameAt(input, 0);
  if (frame0 && first >= 0 && apply(frame0, SIDES[first].d)[2] === 1) feats[first] = featuresOf(SIDES[first], false, frame0);
  input.live?.({ kind: 'stage', stage: 'features' });
  input.live?.({ kind: 'stage', stage: 'stock' });
  // The busiest face first (most floors and holes; you: the 0.5 mm method, after the turn only the face mill).
  const [a, bSide] = [sideOf(thin, 1), sideOf(thin, -1)];
  // A STEP model's: the shapes reached from it (phase 3).
  const busy = (si: number) => (shapes ? shapes.filter((x) => x.from.includes(SIDES[si].name)).length : feats[si].floors.length + feats[si].holes.length);
  // The operator's pick for setup 2 (any other side than the first), else the first's opposite.
  const second = input.second ? SIDES.findIndex((x) => x.name === input.second) : -1;
  // A top plate's white face up first whatever else (never faced: all the Z stock is on the other side, under the part
  // in clamping 1, where the 0.5 mm method's jaws grip it).
  const whiteUp = [a, bSide].find((si) => SIDES[si].name === input.white);
  // You (2026-12-03: "Okay go ahead"): before the busiest face, the one with more counterbores over a through hole (the
  // engineers: 15 of 15 parts; the hole is drilled from there into the stock under the part). The other face still the fallback.
  const bores = throughCounterbores(shapes ?? []);
  const bored = (si: number) => bores.get(SIDES[si].name) ?? 0;
  const aFirst = bored(a) !== bored(bSide) ? bored(a) > bored(bSide) : busy(a) >= busy(bSide);
  const pair = first >= 0 ? [first, second >= 0 && second !== first ? second : first === a ? bSide : a] : whiteUp !== undefined ? [whiteUp, whiteUp === a ? bSide : a] : aFirst !== !!input.simplerFirst ? [a, bSide] : [bSide, a];
  // The blank 2 mm over the part on the first clamping's side, as the shop faces it (2-3 mm in 64 of 95 first
  // clampings), the rest under the part, where the jaws grip it and the outside goes through (a centred blank
  // left the jaws only the foot of the part's wall).
  // You: the outline is cut whole in the first clamping, so 6.5 mm under the part where the Z stock allows it (5 gripped,
  // the outline 0.5 under the part and the gap, 1 mm, over the jaws) and 0.5 to 2 over it; else 0.5 over it.
  const top0 = blankTop(raw[thin] - size[thin], gap);
  if (!margins && !input.centred && SIDES[pair[0]].d[thin] > 0) [rawLo[thin], rawHi[thin]] = [size[thin] / 2 + top0 - raw[thin], size[thin] / 2 + top0];
  else if (!margins && !input.centred) [rawLo[thin], rawHi[thin]] = [-size[thin] / 2 - top0, -size[thin] / 2 - top0 + raw[thin]];
  // A top plate's white face (shop rule): the blank flush with it, so nothing faces it; the stock on the other side.
  if (white && !margins) {
    const k = white.d.findIndex((v) => v !== 0);
    [rawLo[k], rawHi[k]] = white.d[k] > 0 ? [size[k] / 2 - raw[k], size[k] / 2] : [-size[k] / 2, -size[k] / 2 + raw[k]];
  }
  const { occ, reach, cell, grid } = reachable(tris, rawLo, rawHi);
  const covered = new Uint8Array(occ.length);
  const chosen: number[] = [];
  const take = (si: number) => {
    chosen.push(si);
    for (let i = 0; i < occ.length; i++) if (reach[si][i]) covered[i] = 1;
  };
  for (const si of pair) take(si);
  for (const name of [...(input.sides ?? []), ...(input.texts ?? []).map((x) => x.side)]) {
    const si = SIDES.findIndex((x) => x.name === name);
    if (si >= 0 && !chosen.includes(si)) take(si);
  }
  // You (2026-12-01, a test part: "those surfaces must face the tool to be produced"): two flat walls standing along the
  // first clampings' axis that meet in a sharp inside corner (square, no round between them) 1 mm long or more: from above
  // or below any end mill leaves its radius there. A wall between two such corners (a slot's back) with nothing of the
  // part in front of it is a floor seen from the side it faces: that side is taken, its corners then sharp; and what its
  // clamping reaches much shallower the clampings before leave it (faceSides, addSetup).
  const count = input.setupCount && input.setupCount >= 2 ? Math.round(input.setupCount) : undefined;
  const faceSides: number[] = [];
  // Each such side's walls, their boxes (model frame): what stands right in front of one is that side's clamping's. All of
  // them (a slot's back a groove splits in two is two walls).
  const faceWalls = new Map<number, { lo: Vec; hi: Vec }[]>();
  const dotv = (u: Vec, v: Vec) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  // Nothing of the part in front of a face: the cells just off it seen from that side (the side's reach).
  const [gx, gy] = [grid.n[0], grid.n[1]];
  const open = (f: ExactFace, si: number) => {
    let yes = 0;
    let all = 0;
    for (const t of f.tris) {
      const m = [0, 1, 2].map((k) => (tris[t * 9 + k] + tris[t * 9 + 3 + k] + tris[t * 9 + 6 + k]) / 3 + f.n[k] * 1.5 * grid.step[k]);
      const c = [0, 1, 2].map((k) => Math.floor((m[k] - grid.origin[k]) / grid.step[k]));
      if (c.some((v, k) => v < 0 || v >= grid.n[k])) continue;
      all++;
      if (reach[si][c[2] * gx * gy + c[1] * gx + c[0]]) yes++;
    }
    return all > 0 && yes >= 0.7 * all;
  };
  const boxOf = (f: ExactFace) => {
    const lo: Vec = [Infinity, Infinity, Infinity];
    const hi: Vec = [-Infinity, -Infinity, -Infinity];
    for (const t of f.tris)
      for (let c = 0; c < 9; c++) {
        lo[c % 3] = Math.min(lo[c % 3], tris[t * 9 + c]);
        hi[c % 3] = Math.max(hi[c % 3], tris[t * 9 + c]);
      }
    return { lo, hi };
  };
  if (exact && (!count || chosen.length < count)) {
    const axis = SIDES[pair[0]].d;
    const byId = new Map(exact.map((e) => [e.id, e]));
    const along = (f: ExactFace) => {
      let lo = Infinity;
      let hi = -Infinity;
      for (const t of f.tris)
        for (let c = 0; c < 3; c++) {
          const v = dotv([tris[t * 9 + c * 3], tris[t * 9 + c * 3 + 1], tris[t * 9 + c * 3 + 2]], axis);
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
      return hi - lo;
    };
    // You (2026-12-02): every such corner, a single one too (a step's at the part's edge), not only a slot's back between
    // two: "make that into its own operation [...] flip the part to make that 90-degree angle look up to the tool". A
    // side facing either of its walls, nothing of the part in front of it, makes it sharp; the fewest sides that make
    // them all (a corner no side reaches, a closed pocket's, keeps the mill's radius).
    const cornerSides: { si: number; f: ExactFace }[][] = [];
    for (const e of edges) {
      const [A, B] = [byId.get(e.a), byId.get(e.b)];
      if (!e.concave || A?.kind !== 'plane' || B?.kind !== 'plane') continue;
      if (Math.abs(dotv(A.n, axis)) > 0.01 || Math.abs(dotv(B.n, axis)) > 0.01 || Math.abs(dotv(A.n, B.n)) > 0.05) continue;
      if (Math.min(along(A), along(B)) < 1) continue;
      const by = [A, B].flatMap((f) => {
        const si = SIDES.findIndex((x) => dotv(x.d, f.n) > 0.999);
        return si >= 0 && !pair.includes(si) && open(f, si) ? [{ si, f }] : [];
      });
      if (by.length) cornerSides.push(by);
    }
    // Each side's walls: what stands right in front of one is that side's clamping's (earlier ones leave it).
    const facing = (si: number) => {
      if (!faceSides.includes(si)) faceSides.push(si);
      for (const by of cornerSides) for (const x of by) if (x.si === si) (faceWalls.get(si) ?? faceWalls.set(si, []).get(si)!).push(boxOf(x.f));
    };
    // A side already taken (asked for) makes its corners sharp already.
    for (const si of new Set(cornerSides.flatMap((by) => by.map((x) => x.si)))) if (chosen.includes(si)) facing(si);
    let todo = cornerSides.filter((by) => !by.some((x) => chosen.includes(x.si)));
    while (todo.length && (!count || chosen.length < count)) {
      // The side making the most of them sharp; of two alike, the one with more wall to face.
      const score = new Map<number, { n: number; area: number }>();
      for (const by of todo)
        for (const x of by) {
          const s = score.get(x.si) ?? { n: 0, area: 0 };
          score.set(x.si, { n: s.n + 1, area: s.area + x.f.area });
        }
      const [si] = [...score].sort((p, q) => q[1].n - p[1].n || q[1].area - p[1].area)[0];
      take(si);
      facing(si);
      notes.push({ key: 'sideForCorners', side: SIDES[si].name });
      todo = todo.filter((by) => !by.some((x) => x.si === si));
    }
  }
  // Turned over about the machine's X, as the shop mostly does (docs/knowledge: X180 in 63 of 100
  // second clampings, Y180 in 31): the second side is the first one turned 180° about X.
  const [s1, s2] = chosen;
  if (SIDES[s2].d.every((v, k) => v === -SIDES[s1].d[k])) feats[s2] = featuresOf(SIDES[s2], false, mul([1, 0, 0, 0, -1, 0, 0, 0, -1], feats[s1].R));
  // Then the side that reaches most of what is left; of sides within a tenth of it, a STEP model's the one that cuts
  // whole the most shapes no side taken reaches whole (phase 3: a shape made in one clamping).
  const whole = (si: number) => (shapes ?? []).filter((x) => x.from.includes(SIDES[si].name) && !chosen.some((c) => x.from.includes(SIDES[c].name))).length;
  for (;;) {
    const gains = SIDES.map((_, si) => {
      if (chosen.includes(si)) return 0;
      let g = 0;
      for (let i = 0; i < occ.length; i++) if (reach[si][i] && !covered[i] && !occ[i]) g++;
      return g;
    });
    const most = Math.max(...gains);
    // The clampings asked (setupCount): as many, no more; else while one reaches 2 mm³ or more.
    if (count ? chosen.length >= count || most === 0 : most * cell < 2) break;
    const near = gains.map((g, si) => ({ si, g, w: whole(si) })).filter((x) => x.g >= 0.9 * most);
    take(near.sort((p, q) => q.w - p.w || q.g - p.g)[0].si);
  }
  // You (2026-12-01: "if he asks for 4 and the app already found 3 it asks the user if he wants 4 or 3, he can choose and
  // the app must adapt to what he picked"). Asked again for them (setupForce), the sides still missing are taken: the one
  // that looks at most of the part, its inner walls first. Each takes what stands in front of every face it looks at, from
  // the first clamping on (that one leaves it its side's stock to face), where it reaches it shallower (addSetup).
  const forced = new Set<number>();
  if (count && input.setupForce && chosen.length < count) {
    const mb = bounds(tris);
    const wallsOf = (si: number) => {
      const d = SIDES[si].d;
      const a = d.findIndex((v) => v !== 0);
      const edge = d[a] > 0 ? mb.max[a] : mb.min[a];
      const faces = (exact ?? []).filter((f) => f.kind === 'plane' && dotv(f.n, d) > 0.999 && open(f, si));
      const walls = faces.map((f) => ({ ...boxOf(f), inner: Math.abs(f.at[a] - edge) > 0.05, area: f.area }));
      // No exact faces (a mesh): the part's own face that side.
      if (!walls.length) {
        const lo = [...mb.min] as Vec;
        const hi = [...mb.max] as Vec;
        lo[a] = hi[a] = edge;
        walls.push({ lo, hi, inner: false, area: [0, 1, 2].filter((k) => k !== a).reduce((p, k) => p * (mb.max[k] - mb.min[k]), 1) });
      }
      return walls;
    };
    while (chosen.length < count) {
      const scored = SIDES.map((_, si) => ({ si, walls: chosen.includes(si) ? [] : wallsOf(si) }))
        .filter((x) => x.walls.length)
        .map((x) => ({ ...x, score: x.walls.reduce((p, w) => p + w.area * (w.inner ? 10 : 1), 0) }))
        .sort((p, q) => q.score - p.score);
      if (!scored.length) break;
      const { si, walls } = scored[0];
      take(si);
      forced.add(si);
      faceSides.push(si);
      faceWalls.set(si, [...(faceWalls.get(si) ?? []), ...walls.map(({ lo, hi }) => ({ lo, hi }))]);
      notes.push({ key: 'sideForced', side: SIDES[si].name });
    }
    // Made right after the turn-over: they face their side's stock before a later clamping rests or grips on it.
    if (forced.size) chosen.splice(2, chosen.length - 2, ...chosen.slice(2).filter((si) => forced.has(si)), ...chosen.slice(2).filter((si) => !forced.has(si)));
  }
  let left = 0;
  for (let i = 0; i < occ.length; i++) if (!occ[i] && !covered[i]) left++;
  if (left * cell > 2) notes.push({ key: 'undercut', mm3: Math.round(left * cell) });

  // Holes drilled so far, with how much of their far end is still narrow (0: done).
  const drilled = new Map<string, number>();
  // Holes a clamping left to the one asked (CamInput.moves): that one drills them whatever else would leave them.
  const movedIn = new Set<string>();
  const setups: CamSetup[] = [];
  let prevR: Mat3 | null = null;
  // The shop's template tools for this material, plus the machine's special ones (machine's first).
  const tools = catalog(mat, input.tools, input);
  // Of one Ø, the mills with the shop's roughing data first: the SFH 16 roughs at 2,800 mm/min, the
  // SF 16 has only its finishing data (850) and finishes the walls (docs/knowledge: T4).
  // The tool database's finishing tools likewise (item 14).
  const finishOnly = (t: CamTool) => t.role === 'finish' || (!!t.template && t.template.ops.every((o) => o.kind === 'finish'));
  // Then the machine's own, its roughing mill before its finishing one (HAAS-1: T2 roughs, T21 finishes).
  const role = (t: CamTool) => (t.role === 'rough' || t.category === 'fraise ebauche' ? 0 : t.role === 'finish' || t.category === 'fraise finition' ? 2 : 1);
  // You (2026-11-30, A060): of one Ø, the machine's first, then (a finishing-only one last) the shortest that reaches.
  const allMills = usable(tools, MILLS).sort((a, b) => b.diameter - a.diameter || Number(b.inMachine) - Number(a.inMachine) || Number(finishOnly(a)) - Number(finishOnly(b)) || role(a) - role(b) || a.length - b.length);
  // You (2026-12-03): "it should compensate for that diameter change by actually changing the toolpath to be wider or
  // narrower depending on the tool. And if that tool was a drill [...] the app must just recreate that hole by drilling
  // using that exact diameter". The tools put in others' places by hand (CamInput.swaps), by clamping side and the code of
  // the tool the planner would use: `same`, one of its kind, planned in its place; `drill`, a drill for a mill; `mill`, a
  // mill for a drill. Only a tool of the shop or a size a hand would type, of a kind that can: the rest is said, not planned.
  const swaps = new Map<string, { to: CamTool; way: 'same' | 'drill' | 'mill' }>();
  const swapNote = (key: 'swapUnknown' | 'swapKind' | 'swapNoHole' | 'swapRefused' | 'swapShort', at: string, d: number) => {
    const [side, code] = [at.slice(0, at.indexOf('|')), at.slice(at.indexOf('|') + 1)];
    if (!notes.some((n) => n.key === key && n.side === side && n.code === code)) notes.push({ key, side, code, d });
  };
  // A tool typed by hand: a code no inventory has (handCode: only the remapper gives it a machine tool), the cutting data
  // the planner gives a tool of that type and Ø (no template: cutData's learned values), never the old tool's. While
  // planning, a T number no tool of the shop or the machine has; in the program, editProgram's (below).
  const hands = new Map<string, CamTool>();
  {
    const taken = new Set([...tools, ...input.tools].map((x) => x.number));
    const typed = (from: CamTool, d: number, l: number): CamTool => {
      const code = handCode(from.type, d, l);
      let h = hands.get(code);
      if (!h) {
        const n = [...Array.from({ length: 99 }, (_, i) => 99 - i), ...Array.from({ length: 101 }, (_, i) => 200 - i)].find((x) => !taken.has(x)) ?? 0;
        taken.add(n);
        hands.set(code, (h = { id: `hand-${d}-${l}`, number: n, category: from.category, description: code, diameter: d, length: l, code, type: from.type, template: null, inMachine: false, ...(input.cuts?.[code] ? { edit: input.cuts[code] } : {}) }));
      }
      return h;
    };
    for (const s of input.swaps ?? []) {
      const at = `${s.side}|${s.from}`;
      const from = tools.find((x) => x.code === s.from);
      const sane = !!s.to && editInRange({ tool: s.to }) && SIDES.some((x) => x.name === s.side);
      const to = !sane || !from ? undefined : s.to.code ? tools.find((x) => x.code === s.to.code) : typed(from, s.to.d, s.to.l);
      if (!from || !to) {
        swapNote('swapUnknown', at, sane ? s.to.d : 0);
        continue;
      }
      if (to === from) continue;
      const [a, b] = [SWAP_KIND[from.type], SWAP_KIND[to.type]];
      const way = a && a === b ? 'same' : a === 'mill' && b === 'drill' ? 'drill' : a === 'drill' && b === 'mill' ? 'mill' : null;
      // A graver of another angle than the 90° one the chamfers are planned for is no stand-in for it.
      if (!way || (b === 'graver' && !!to.template && to.template.shape !== 'G45')) swapNote('swapKind', at, to.diameter);
      else swaps.set(at, { to, way });
    }
  }
  // Swaps a clamping could not use (the note to say it with): that clamping is planned without them. And the round
  // holes a mill made in its clamping, found by planning it once: what a drill put in its place drills (by hole key).
  const swapOff = new Map<string, 'swapNoHole' | 'swapRefused'>();
  const drillHoles = new Map<string, Set<string>>();
  // Sides planned again turned a quarter (no grip held them as they lay): once each.
  const quartered = new Set<number>();
  // Sides turned a quarter, or not, for their sharp corners' walls (below): decided once each.
  const faceTurned = new Set<number>();
  // A053: sides planned again with one rest mill (its Ø), the smallest any of their levels needed.
  const onlyRest = new Map<number, number>();
  // How many end mills each side's clamping used before it was planned again with one rest mill (onlyRest).
  const restsBefore = new Map<number, number>();
  // And how long its milling took then (millSecs): the one-rest-mill plan is kept only when it takes no longer.
  const usualSecs = new Map<number, number>();
  // CAM AI's own parallels where the designer's are used instead, by clamping.
  const ownCales = new Map<number, number>();
  // cap: the largest end mill this clamping may use (planned again lighter when the vise cannot hold the bigger ones).
  // rest: resting on the jaw tops by the face this deep under Z0 (planned again so, at grip `fixed`).
  // The designer's choices for clamping 3 and on go with the side they were made for: an asked side with nothing to
  // cut gets no clamping, and its choices never slide onto the next one (a review found that). With sides named
  // (the page names every clamping that carries a choice), a side no one named takes no choice (-1).
  const choiceIndex = (si: number): number => {
    const sidesAsked = input.sides ?? [];
    if (setups.length < 2 || !sidesAsked.length) return setups.length;
    const k = sidesAsked.indexOf(SIDES[si].name);
    return k >= 0 ? k + 2 : -1;
  };
  // Sides turned as the designer asked: once each (a side planned again keeps its turn).
  const turnedAsked = new Set<number>();
  // Sides whose rest on a step did not hold: planned again on their bottom; and those turned a quarter for a step.
  const stepless = new Set<number>();
  const turnedForStep = new Set<number>();
  // live: planned with the tools put in by hand (swaps). A clamping is first planned without them, until its own plan
  // stands (its one rest mill, A053); then once more with them, each cutting where the tool it replaces was chosen. So
  // the planner's choices stay its own, and a swap that comes to nothing leaves the clamping exactly as it was.
  // listed: how many tools were listed as missing before this clamping's plan began: planned again with or without a tool
  // put in by hand, it lists its own afresh (a hole a drill then makes is no longer one milled for want of its drill).
  const addSetup = (si: number, fixed?: number, cap?: number, rest?: number, live = false, listed = missing.length): boolean => {
    // Never a tool the tool database keeps for finishing (item 14): it finishes (below), it does not rough.
    const mills = (cap === undefined ? allMills : allMills.filter((m) => m.diameter <= cap + 1e-6)).filter((m) => m.role !== 'finish');
    // The designer's turn for this clamping, checked as given (flip X or Y, quarter 1 to 3; anything else ignored).
    const turnRaw = prevR && setups.length >= 1 ? input.turns?.[choiceIndex(si)] : undefined;
    const turnAsked = turnRaw && (turnRaw.flip === 'X' || turnRaw.flip === 'Y' || turnRaw.quarter === 1 || turnRaw.quarter === 2 || turnRaw.quarter === 3) ? turnRaw : undefined;
    // A later clamping: of its two frames with the same footprint (as found, and turned 180° about Z),
    // the one the operator reaches from the clamping before with fewer turns. Once: the designer's turn is counted
    // from this frame (the one shown), and a side planned again keeps it.
    // The operator's own turn of this clamping (frames): as given, once, whatever else would turn it.
    const frame = setups.length >= 1 ? frameAt(input, choiceIndex(si)) : undefined;
    const framed = frame && apply(frame, SIDES[si].d)[2] === 1 ? frame : undefined;
    if (framed && !turnedAsked.has(si)) {
      turnedAsked.add(si);
      feats[si] = featuresOf(SIDES[si], false, framed);
    }
    if (!framed && prevR && setups.length >= 2 && !turnedAsked.has(si)) {
      const turns = (R: Mat3) => {
        const phrase = turnPhrase(mul(R, transpose(prevR!)));
        return phrase ? phrase.match(/DREHEN/g)!.length : R.every((v, k) => Math.abs(v - prevR![k]) < 1e-9) ? 0 : 3;
      };
      const other = mul([-1, 0, 0, 0, -1, 0, 0, 0, 1], feats[si].R);
      if (turns(other) < turns(feats[si].R)) feats[si] = featuresOf(SIDES[si], false, other);
    }
    if (!framed && turnAsked && prevR && !turnedAsked.has(si)) {
      turnedAsked.add(si);
      let R = feats[si].R;
      // Turned over from the clamping before: about the machine's X, or its Y (the same side up, turned 180° about Z).
      const prevSide = SIDES.findIndex((x) => x.name === setups[setups.length - 1].side);
      if (turnAsked.flip && prevSide >= 0 && SIDES[si].d.every((v, k) => v === -SIDES[prevSide].d[k])) {
        const overX = mul([1, 0, 0, 0, -1, 0, 0, 0, -1], prevR);
        R = turnAsked.flip === 'X' ? overX : mul([-1, 0, 0, 0, -1, 0, 0, 0, 1], overX);
      }
      for (let q = 0; q < (turnAsked.quarter ?? 0); q++) R = mul(SPIN, R);
      feats[si] = featuresOf(SIDES[si], false, R);
    }
    // You (2026-12-05, part 2: "option 1"): a clamping taken for sharp corners (faceSides) whose walls run out to faces
    // its jaws or its stop would stand at, low in its grip band (HELD_BAND): there no tool of it reaches their corners
    // (it keeps off the vise). Turned a quarter, the jaws stand at the other pair of faces and the stop at one end of
    // these, the other end free: the turn leaving the fewest wall ends at the vise, once; never one the operator set.
    if (!framed && !turnAsked && prevR && setups.length >= 1 && !faceTurned.has(si) && faceWalls.has(si)) {
      faceTurned.add(si);
      const R = feats[si].R;
      const a = SIDES[si].d.findIndex((v) => v !== 0);
      // The walls are boxes of the centred model's faces.
      const mb = bounds(tris);
      const low = (w: { lo: Vec; hi: Vec }) => (SIDES[si].d[a] > 0 ? w.lo[a] - mb.min[a] : mb.max[a] - w.hi[a]) < HELD_BAND;
      // The walls at the face where the frame's row `r` (0: X, 1: Y) is least (end 0) or most (end 1).
      const at = (r: number, end: number) =>
        faceWalls.get(si)!.filter(low).filter((w) => {
          const k = [0, 1, 2].find((k) => R[r * 3 + k] !== 0)!;
          return (R[r * 3 + k] > 0) === (end === 0) ? w.lo[k] <= mb.min[k] + 0.1 : w.hi[k] >= mb.max[k] - 0.1;
        }).length;
      const [xl, xh, yl, yh] = [at(0, 0), at(0, 1), at(1, 0), at(1, 1)];
      // SPIN: the jaws on the X faces, the stop at the Y+ one; turned the other way, at the Y- one.
      const ways = [{ n: yl + yh + xl, R }, { n: xl + xh + yh, R: mul(SPIN, R) }, { n: xl + xh + yl, R: mul(transpose(SPIN), R) }];
      const best = ways.reduce((p, q) => (q.n < p.n ? q : p));
      if (best.R !== R) feats[si] = featuresOf(SIDES[si], false, best.R);
    }
    // What this try changes, to undo when the vise asks for another grip and it is planned again.
    const was = { drilled: new Map(drilled), notes: notes.length, corners: corners.length };
    input.live?.({ kind: 'stage', stage: 'setup', setup: setups.length, of: Math.max(chosen.length, setups.length + 1), side: SIDES[si].name });
    const side = SIDES[si];
    // The swap of a tool in this clamping (CamInput.swaps) when it is planned with them (live), unless this clamping could
    // not use it (swapOff: said again on every try, as a try planned again resets the notes); `put`: the tool of its own
    // kind put in its place, else itself.
    const swapOf = (tool: CamTool | undefined) => (live && tool && !swapOff.has(`${side.name}|${tool.code}`) ? swaps.get(`${side.name}|${tool.code}`) : undefined);
    const put = (tool: CamTool): CamTool => {
      const s = swapOf(tool);
      return s?.way === 'same' ? s.to : tool;
    };
    for (const [at, key] of swapOff) if (at.startsWith(`${side.name}|`)) swapNote(key, at, swaps.get(at)!.to.diameter);
    const f = feats[si];
    const R = f.R;
    const top = f.max[2];
    const t: Vec = [0, 0, -top];
    const P = turnTris(tris, R, t);
    // What is left of the part now, in this setup's frame: the raw box, or what the setups before
    // really left (simulated like the toolpath viewer does).
    const left = setups.length ? remaining(input, setups, size, raw, R, t) : boxLeft(R, t, rawLo, rawHi);
    if (!left) {
      notes.push({ key: 'notSimulated', side: side.name });
      return false;
    }
    const H = f.max[2] - f.min[2];
    // What is left, on the faces it stands for: the part's (in this frame) or the raw block's.
    const rb = boxLeft(R, t, rawLo, rawHi).box;
    // The operator's side stock stands on every wall the clampings cut, the faces across the first
    // clamping's height (the two faces along it are faced to size).
    const v1 = (setups[0]?.R ?? R).slice(6, 9).findIndex((x) => x !== 0);
    const ss = (k: number) => (input.sideStock && R.slice(k * 3, k * 3 + 3).findIndex((x) => x !== 0) !== v1 ? input.sideStock : 0);
    const pb = { lo: [f.min[0] - ss(0), f.min[1] - ss(1), -H - ss(2)] as Vec, hi: [f.max[0] + ss(0), f.max[1] + ss(1), ss(2)] as Vec };
    const sb = { lo: left.box.lo.map((v, k) => onFace(v, true, [pb.lo[k], rb.lo[k]], left.skin, 0)) as Vec, hi: left.box.hi.map((v, k) => onFace(v, false, [pb.hi[k], rb.hi[k]], left.skin, 0)) as Vec };
    const stockH = sb.hi[2] - sb.lo[2];
    // The jaw tops stay 0.5 mm under the top face (Z0): the face mill, wider than the vise, faces down to it (and the
    // 90° graver runs round a chamfered top edge). A part too thin for that with a 3 mm grip is not held
    // safely (faceAtJaws, below).
    const most = -0.5 - sb.lo[2];
    // Grip only what is below the part (and as little of it as holds): the outside is cut down to its bottom.
    // The first clamping with stock under the part: on 40 mm parallels (5 mm), as the shop holds it (79 of 95
    // first clampings, also where that grips the foot of the part's wall), as long as the outside cuts of both
    // clampings still meet (each 1 mm over its jaws, the next one gripping 3 mm). Else: what is under the part.
    const waste = -H - sb.lo[2];
    // You (the 0.5 mm method, always): clamping 1 cuts the outline 0.5 mm under the part, its jaw tops stand the gap
    // under that and grip 3 mm at the least: a blank with less under the part is refused (a thicker one is needed).
    if (!setups.length && underStock(waste, gap) === 'tooThin') throw new Error(`thinBlank: ${Math.round(waste * 100) / 100} mm under the part, ${underNeed(gap)} needed`);
    // And 0.5 mm over it at the least, to face (you), but on a top plate's white face (never faced).
    if (!setups.length && side.name !== input.white && sb.hi[2] < TOP_MIN - 1e-6) throw new Error(`thinBlank: ${Math.round(Math.max(0, sb.hi[2]) * 100) / 100} mm over the part, ${TOP_MIN} needed`);
    // A later clamping: as deep as its own cuts beside the held faces allow, as the shop holds it (jaw tops under
    // every such cut in 159 of 160 later clampings, the deepest such grip in 101): 1 mm under the lowest stock
    // still outside the part (what its outside cuts take, slivers under 0.3 mm left out) and under its chamfers
    // near the held faces, 1.3 mm under Z0 (room for the 90° graver at the top edge), and on the faces it holds at 3 mm
    // (1 mm short of where they change).
    // Stock the jaws or the stop would be in the way of: within the smallest mill's radius (and 1 mm) of the held faces
    // (the stock's Y faces) or the stop's (X-). Stock farther in, beside the part but out of the jaws' way (the study's
    // part: slivers in an end pocket 18 mm from the jaws, a strip at its free end), is cut below the jaw tops by a mill
    // small enough, the jaws kept off, and limits no grip.
    // The faces held, not the whole stock: a waste block over the part, wider than what the jaws hold, put the stock
    // beside a fin or a foot out of their reach on paper, and the jaws gripped over it (your test parts, 2026-11-27).
    const reachR = Math.max(1.5, (mills[mills.length - 1]?.diameter ?? 2) / 2 + 1);
    const nearOf = (b: { lo: ArrayLike<number>; hi: ArrayLike<number> }): Region =>
      union([
        ...rect(b.lo[0] - 60, b.lo[1] - 60, b.hi[0] + 60, b.lo[1] + reachR),
        ...rect(b.lo[0] - 60, b.hi[1] - reachR, b.hi[0] + 60, b.hi[1] + 60),
        ...rect(b.lo[0] - 60, b.lo[1] - 60, b.lo[0] + reachR, b.hi[1] + 60),
      ]);
    // Where a hole open all the way down leaves the part: the first height under it with no part round it (1 mm), as
    // the drill finds it (beside a step that is over the stock's bottom, maybe over a jaw); undefined: it does not.
    const exitOf = (h: Hole): number | undefined => {
      const at = (s: Region, rr: number) => [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].some(([dx, dy]) => inside(s, [h.c[0] + dx * rr, h.c[1] + dy * rr]) !== 0);
      for (let z = h.bottom - 0.25; z > -H + 0.05; z -= 0.5) {
        const s = slice(P, z);
        if (at(s, h.r * 0.9)) return undefined;
        if (!at(s, h.r + 1)) return z;
      }
      return -H;
    };
    // Over a jaw: beside the faces it holds (Y), wholly.
    const overJaw = (h: { c: P2; r: number }, e: { lo: P2; hi: P2 } | null) => !!e && (h.c[1] - h.r > e.hi[1] || h.c[1] + h.r < e.lo[1]);
    // How deep the jaws may go under the stock this clamping still cuts beside the faces they hold (deepest sets it).
    let cutGrip = Infinity;
    const deepest = () => {
      let jaw = -1.3;
      // The faces the jaws would hold: the stock's from its bottom up (the loop below keeps them the same).
      const e3 = extent(left.at(sb.lo[2], sb.lo[2] + 3));
      // Beside those faces only where the jaws stand along X (from the stop, both vises for a long part): past their
      // end the tools cut down beside the part (the jaws kept off where they stand), no limit to the grip.
      const f3 = e3 ?? { lo: [sb.lo[0], sb.lo[1]], hi: [sb.hi[0], sb.hi[1]] };
      const spans: [number, number][] = [[f3.lo[0] - 60, f3.lo[0] + VISE.width], ...(f3.hi[0] - f3.lo[0] > VISE.width + OVERHANG ? [[f3.lo[0] + VISE.width + VISE.gap, f3.lo[0] + 2 * VISE.width + VISE.gap] as [number, number]] : [])];
      const nearHeld: Region = union([
        ...spans.flatMap(([a, b]) => [...rect(a, f3.lo[1] - 60, b, f3.lo[1] + reachR), ...rect(a, f3.hi[1] - reachR, b, f3.hi[1] + 60)]),
        ...rect(f3.lo[0] - 60, f3.lo[1] - 60, f3.lo[0] + reachR, f3.hi[1] + 60),
      ]);
      // A hole still to drill that comes out of the part over a jaw: the jaw tops 1 mm under the drill's point, 0.3 x its
      // Ø and 0.5 mm past where it comes out (your part, 2026-11-27: a Ø3.2 hole over the moving jaw, the jaws on a tab).
      for (const h of f.holes) {
        if (drilled.get(holeKey(R, h)) !== undefined || !overJaw(h, e3)) continue;
        const out = h.through ? h.bottom : exitOf(h);
        if (out !== undefined) jaw = Math.min(jaw, out - (0.6 * h.r + 0.5) - 1);
      }
      // What stands over a level seen from the top: the part's slices above it, every 1 mm, its openings left
      // open (stock under one is reached through it). Stock beside the part but under that is not this
      // clamping's to cut: a later one takes it.
      const shade: { z: number; r: Region }[] = [];
      for (let z = -0.5; z > Math.max(sb.lo[2], -H); z -= 1) shade.push({ z, r: union(shade.at(-1)?.r ?? [], slice(P, z)) });
      const over = (z: number) => shade.filter((s) => s.z > z + 0.5).at(-1)?.r ?? [];
      // From the part's bottom: the stock under it is never cut here, the jaws may grip it (a review finding).
      const under = (near: Region) => {
        for (let z = Math.max(sb.lo[2], -H) + 0.05; z < jaw + 1; z += 0.25)
          if (area(intersection(opened(difference(left.at(z - 0.02, z + 0.02), offset(union(filled(slice(P, z)), over(z)), Math.max(0.05, left.skin)))), near)) > 1) return z - 1;
        return jaw;
      };
      // Stock the jaws cannot stay under with a 3 mm grip (a pocket opening onto the face they hold, down its whole
      // height): as before, from the stock's own faces (the wall left by the jaws, noted: jawWall).
      const held3 = under(nearHeld);
      jaw = held3 - sb.lo[2] >= GRIP_MIN ? held3 : under(nearOf(sb));
      // Its chamfers within a graver's reach (and 1 mm) of the faces it holds, outside or in: the graver's cone
      // stands beside the jaws there (the validation found one 0.95 mm into a jaw, from an inner edge).
      const reach = Math.max(4, ...usable(tools, ['ST']).map((g) => put(g).diameter / 2)) + 1;
      for (const c of f.chamfers) {
        const lo = c.lo - top;
        if (lo < jaw + 1 && (!e3 || c.min[1] < e3.lo[1] + reach || c.max[1] > e3.hi[1] - reach || c.min[0] < e3.lo[0] + reach)) jaw = Math.min(jaw, lo - 1);
      }
      let same = 3;
      let held = e3;
      // The heights of the part's flat faces looking down over its bottom (a step's underside, a boss's shoulder).
      const downs: number[] = [];
      for (let i = 0; i < P.length; i += 9) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = P.subarray(i, i + 9);
        if (Math.abs(az - bz) < 1e-4 && Math.abs(az - cz) < 1e-4 && (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) < -1e-9 && az > sb.lo[2] + 0.3) downs.push(az);
      }
      for (const g of CALE_HEIGHTS.map((c) => JAW - c).filter((g) => g > 3).sort((p, q) => p - q)) {
        const e = extent(left.at(sb.lo[2], sb.lo[2] + g + 1));
        // The faces the jaws hold (Y) only: an end along the jaws that changes (a step, stock left there) is not held.
        // You (2026-11-30, A059): a bottom edge rounded or chamfered (an edge's round is 5 mm at most) is no step: the
        // jaws hold the full faces over it, not 3 mm of the round (the part standing 17 mm over them). A step widens at a
        // flat face looking down (a boss under a plate): still held under it.
        const step = downs.some((z) => z < sb.lo[2] + g + 1.5);
        if (held && e && !step && g <= ROUND_MAX + 1 && (e.lo[1] < held.lo[1] - 0.2 || e.hi[1] > held.hi[1] + 0.2)) {
          held = e;
          same = g;
          continue;
        }
        if (!held || !e || Math.abs(e.lo[1] - held.lo[1]) > 0.2 || Math.abs(e.hi[1] - held.hi[1]) > 0.2) break;
        same = g;
      }
      cutGrip = jaw - sb.lo[2];
      return Math.min(cutGrip, same);
    };
    // Clamping 1: the outline cut whole, 0.5 mm under the part (clamp.ts: firstWant).
    const want = !setups.length
      ? firstWant(sb.lo[2], H, gap)
      : fixed !== undefined
        ? 3
        : deepest();
    // Clamping 1 clear of the seam where its outline meets the next clamping's cut (clamp.ts: firstPick, clearOf).
    let pick = !setups.length && fixed === undefined ? firstPick(stockH, sb.lo[2], H, gap) : caleFor(stockH, fixed ?? want, fixed ?? 3);
    // The designer's parallels (input.clamps): only those the jaws hold the part on (3 mm or more, never all of it, under its top).
    const cales = allowedCales(stockH, sb.lo[2], !setups.length ? H : undefined, gap);
    // The faces it could rest on the jaw tops by: never in the first clamping (the raw block has none).
    const ledges = setups.length ? ledgesOf(P, left, sb) : [];
    // The faces a step the operator picks may be (you, 2026-12-01): those, and those wider only across X (the parallels
    // then under it with the part turned a quarter: a seal cage's flange ends, its teeth between).
    const stepLedges = setups.length ? [...new Set([...ledges, ...ledgesOf(P, left, sb, 0)])].sort((p, q) => p - q) : [];
    // The designer's choices for this clamping (choiceIndex).
    const choiceAt = choiceIndex(si);
    const jawAsked = input.jawRests?.[choiceAt] ?? undefined;
    const onJaw = rest ?? (jawAsked !== undefined ? ledges.find((d) => Math.abs(d - jawAsked) < 0.05) : undefined);
    if (rest === undefined && jawAsked !== undefined && onJaw === undefined) notes.push({ key: 'jawRefused', setup: setups.length + 1, cale: jawAsked });
    const asked = onJaw === undefined ? (input.clamps?.[choiceAt] ?? undefined) : undefined;
    // Planned again for lighter mills (below), at the designer's grip: still theirs.
    const theirs = asked !== undefined && cales.includes(asked) && (fixed === undefined || fixed === JAW - asked);
    if (asked !== undefined && !theirs) notes.push({ key: 'clampRefused', setup: setups.length + 1, cale: asked });
    if (theirs && fixed === undefined && pick.cale !== asked) ownCales.set(setups.length, pick.cale);
    if (theirs) {
      pick = { cale: asked, grip: JAW - asked };
      // The outside of clamping 1 ends within 0.5 mm of the part's bottom: a small step where the next clamping's cut meets it.
      if (!setups.length && waste > 0.5 && !clearOf(sb.lo[2], H, pick.grip, gap)) notes.push({ key: 'clampSeam', setup: 1, cale: asked });
    }
    // On the jaw tops by that face: its body gripped from its bottom up to it, the table 45 mm under it.
    if (onJaw !== undefined) {
      if (jawAsked !== undefined && fixed === undefined) ownCales.set(setups.length, pick.cale);
      pick = { cale: JAW - (-onJaw - sb.lo[2]), grip: -onJaw - sb.lo[2] };
    }
    // You (a picture): on the parallels by a wider step, its narrower body hanging between them ("41 MM UNTERLAGE IN EP
    // 6 MM", the engineers' way), never by that narrow body: at the thickness typed (steps), else the deepest that fits.
    const stepAsked = setups.length ? (input.steps?.[choiceAt] ?? undefined) : undefined;
    const stepCale = stepAsked !== undefined ? (input.stepCales?.[choiceAt] ?? undefined) : undefined;
    let step: { d: number; cale: number; grip: number } | undefined;
    // The part may be turned a quarter for a step (once, never one the operator turned).
    const mayQuarter = !framed && !turnAsked && !quartered.has(si);
    let quarterForStep = false;
    if (setups.length && onJaw === undefined && fixed === undefined && !stepless.has(si)) {
      if (stepAsked !== undefined) {
        const d = stepLedges.find((x) => Math.abs(x - stepAsked) < 0.05);
        let fit = d !== undefined ? stepFit(left, sb, P, -d, 1, stepCale, true) : null;
        // The parallels asked for do not hold it on that step (its body under the vise's floor, or no grip): on CAM AI's.
        if (!fit && d !== undefined && stepCale !== undefined && (fit = stepFit(left, sb, P, -d, 1, undefined, true))) notes.push({ key: 'stepCaleRefused', setup: setups.length + 1, cale: stepCale, d });
        if (fit) step = { d: d!, ...fit };
        else if (d !== undefined && mayQuarter && stepFit(left, sb, P, -d, 0, stepCale, true)) quarterForStep = true;
        else notes.push({ key: 'stepRefused', setup: setups.length + 1, cale: stepAsked });
      } else if (!theirs)
        for (const d of [...ledges].sort((p, q) => q - p)) {
          const fit = stepFit(left, sb, P, -d);
          if (fit) {
            step = { d, ...fit };
            break;
          }
        }
    } else if (stepAsked !== undefined && stepless.has(si)) notes.push({ key: 'stepHold', setup: setups.length + 1, cale: stepAsked });
    // A step the parallels only fit under with the part turned a quarter (its overhang along the jaws): turned so, once,
    // the jaws then on its other pair of faces. Also a side of the operator's pair (you: never on the narrow body; the
    // operator picked which face is up, the turn note says the quarter turn), never one the operator turned by hand.
    if (quarterForStep || (!step && stepAsked === undefined && !theirs && setups.length && onJaw === undefined && fixed === undefined && !stepless.has(si) && mayQuarter && ledges.some((d) => stepFit(left, sb, P, -d, 0)))) {
      quartered.add(si);
      turnedForStep.add(si);
      feats[si] = featuresOf(side, false, mul(SPIN, feats[si].R));
      drilled.clear();
      was.drilled.forEach((v, k) => drilled.set(k, v));
      notes.length = was.notes;
      corners.length = was.corners; // its corners too: planned again, they would be pushed twice
      return addSetup(si, undefined, cap);
    }
    if (step) pick = { cale: step.cale, grip: step.grip };
    // Where the part rests: its bottom, or the step's underside (the body under it hangs between the parallels).
    const base = step ? -step.d : sb.lo[2];
    const stepGap = step ? Math.max(0.6, 2 * left.skin) : 0;
    const { cale, grip } = pick;
    // The 0.5 mm method, whatever chose the grip: clamping 1's jaw tops the gap or more under its outline cut (0.5 under the part).
    if (!setups.length && sb.lo[2] + grip > -H - 0.5 - gap + 1e-6) throw new Error(`method: clamping 1's jaws ${Math.round((sb.lo[2] + grip + H) * 100) / 100} mm from the part's bottom`);
    const jawTop = base + grip;
    const floor = base - cale;
    // The vise holds the part by its faces between the parallels and the jaw tops (as contactOf and the
    // app's reader take them): the stop and the fixed jaw touch those, so the shift and the size written
    // come from them, as the shop writes the size after a turn (docs/knowledge/cam-gaps.md, P1). Not from
    // the whole stock: after the first clamping, what stands above the jaws is wider than what they hold.
    const band = extent(left.at(base + stepGap, jawTop - (onJaw !== undefined ? Math.max(0.6, 2 * left.skin) : 0)));
    // Below the jaw tops: the stock out of the jaws' and the stop's reach (the jaws themselves are kept off where they stand, below).
    const nearVise = nearOf(sb);
    // The part's own outline over that height, for the faces of the band.
    const nz = Math.max(2, Math.ceil(jawTop - base) + 1);
    const zs = Array.from({ length: nz }, (_, i) => base + stepGap + 0.05 + ((jawTop - base - stepGap - 0.1) * i) / (nz - 1));
    const own = band && left.grow ? extent(zs.reduce((r: Region, z) => union(r, slice(P, Math.min(z, -0.01))), [])) : null;
    const held = band
      ? {
          lo: [0, 1].map((k) => onFace(band.lo[k], true, [(own?.lo[k] ?? NaN) - ss(k), rb.lo[k]], left.skin, left.grow)) as P2,
          hi: [0, 1].map((k) => onFace(band.hi[k], false, [(own?.hi[k] ?? NaN) + ss(k), rb.hi[k]], left.skin, left.grow)) as P2,
        }
      : { lo: [sb.lo[0], sb.lo[1]] as P2, hi: [sb.hi[0], sb.hi[1]] as P2 };
    const hold: [number, number] = [held.hi[0] - held.lo[0], held.hi[1] - held.lo[1]];
    // The designer's spacer at the stop: the part that much off it (only in the vise; the shop's 15 or 50 mm).
    const stopAsked = input.stops?.[choiceAt] ?? undefined;
    // The designer's spacer at the fixed jaw: the part that much toward the operator (only in the vise).
    const ypAsked = input.spacersYp?.[choiceAt] ?? undefined;
    // Part and spacers within the vise's opening (a review: nothing checked it).
    const spacerYp = ypAsked !== undefined && (SPACERS_Y as readonly number[]).includes(ypAsked) && hold[1] + ypAsked <= VISE.opening ? ypAsked : 0;
    if (ypAsked !== undefined && ypAsked !== 0 && !spacerYp) notes.push({ key: 'spacerRefused', setup: setups.length + 1, cale: ypAsked, side: 'Y+' });
    const spacerX = (stopAsked === 15 || stopAsked === 50) ? stopAsked : 0;
    // Pushed on every try: a try planned again resets the notes to before it.
    if (stopAsked !== undefined && !spacerX) notes.push({ key: 'stopRefused', setup: setups.length + 1, cale: stopAsked });
    const cx = (held.lo[0] + held.hi[0]) / 2;
    const cy = (held.lo[1] + held.hi[1]) / 2;
    const shift: Vec = [STOP_X + spacerX + hold[0] / 2 - cx, STOP_Y - spacerYp - hold[1] / 2 - cy, TABLE_Z - floor];
    const turn = prevR ? turnPhrase(mul(R, transpose(prevR))) : '';
    const sizes = `${mm(hold[0])} IN X UND ${mm(hold[1])} IN Y`;
    // "Z+ IN 2MM": the raw top that far above Z0 (what the facing takes off), as the shop writes it.
    const raised = sb.hi[2] > 0.01 ? `/Z+ IN ${mm(sb.hi[2])}MM` : '';
    const setupNotes = [`${prevR ? (turn ? `${turn}/${sizes}` : sizes) : `TEIL MIT ${sizes} EINSPANNEN`}${raised}`, onJaw !== undefined ? `SANS CALE / EPAISSEUR DE ${mm(onJaw)} MM SUR L'ETAU` : step ? `${cale} MM UNTERLAGE IN EP ${mm(step.d)} MM` : cale ? `${cale} MM UNTERLAGE` : 'OHNE UNTERLAGE / TEIL AUF DEM TISCH', ...(spacerX ? [`${spacerX} MM ZWISCHENLAGE IN X-`] : []), ...(spacerYp ? [`${spacerYp} MM ZWISCHENLAGE IN Y+`] : [])];
    // Too long for one vise (with the spacer at the stop): both, as the checker reads it back (setups.ts).
    const twoVises = hold[0] + spacerX > VISE.width + OVERHANG;
    if (twoVises) setupNotes.push(`MIT 2 SCHRAUBSTOECKEN ${VISE.gap} MM ABSTAND`);
    const ops: CamOp[] = [];
    const clear = Math.max(sb.hi[2], 0) + 2;
    // Below their tops the jaws stand at the held Y faces and the stop at the X- one (kept off from 0.1 mm
    // inside them: the first ring runs 0.02 mm into what it keeps off). Held by a band narrower than what
    // stands above it, the part overhangs them, and a pocket in that overhang reaches over a jaw or the
    // stop. The jaws stand along the vise from the stop, and the
    // second vise's beyond its gap, as the check takes them (viseSpans); kept off 1 mm past their ends, to spare.
    // shortcut: only the end mills keep off them; a drill or graver there is left to the check, which
    // locks the program (none in the reference library); keep those off too if one ever is.
    // The spacer at the stop stands where the stop would (its face kept off like the stop's), the vise that much further left.
    const spans = viseSpans({ jawX: jawsFrom(held.lo[0] - spacerX), twoVises });
    // A spacer in the moving jaw (Y-, "15 MM ZWISCHENLAGE IN Y-") moves that jaw out by its thickness: the spacer
    // is there to be cut into, and the part stays where the program puts it (it rests on the fixed jaw and the stop).
    // The designer's from the start, or none at all; else CAM AI's own where a wall would stay at that jaw (below).
    const yAsked = input.spacersY?.[choiceAt] ?? undefined;
    const yOk = yAsked !== undefined && (SPACERS_Y as readonly number[]).includes(yAsked) && hold[1] + spacerYp + yAsked <= VISE.opening;
    if (yAsked !== undefined && yAsked !== 0 && !yOk) notes.push({ key: 'spacerRefused', setup: setups.length + 1, cale: yAsked, side: 'Y-' });
    let spacerY = yOk ? yAsked! : 0;
    if (spacerY) setupNotes.push(`${spacerY} MM ZWISCHENLAGE IN Y-`);
    // Each jaw 50 mm deep from its face (past any spacer: a review found a 50 mm spacer leaving the moving jaw's band empty).
    const beside = (d: number, end: number): Region =>
      union([
        ...spans.flatMap(([a, b]) => [...rect(a - end, held.lo[1] - spacerY - 50, b + end, held.lo[1] - spacerY + d), ...rect(a - end, held.hi[1] + spacerYp - d, b + end, held.hi[1] + spacerYp + 50)]),
        ...rect(sb.lo[0] - 50, held.lo[1] - 50, held.lo[0] + d, held.hi[1] + 50),
      ]);
    let jaws = beside(0.1, 1);
    let pastJaws = beside(-0.05, 0);
    // The 0.1 mm inside the held faces: what opens onto one keeps a wall that thin across it.
    let wallBand = difference(jaws, beside(0, 1));
    // The moving jaw's held face, for a wall there (the spacer frees it).
    const atMovingJaw = rect(sb.lo[0] - 50, held.lo[1] - 1, sb.hi[0] + 50, held.lo[1] + 0.2);
    // Where the operator leaves 0.1 mm or more on a held face, that wall lies in what is left there: not noted.
    const leftOn = union([
      ...(ss(1) >= 0.1 ? [...rect(sb.lo[0] - 50, held.lo[1] - 1, sb.hi[0] + 50, held.lo[1] + 0.1), ...rect(sb.lo[0] - 50, held.hi[1] - 0.1, sb.hi[0] + 50, held.hi[1] + 1)] : []),
      ...(ss(0) >= 0.1 ? rect(held.lo[0] - 1, held.lo[1] - 1, held.lo[0] + 0.1, held.hi[1] + 1) : []),
    ]);
    const mine: { z: number; above: number; region: Region }[] = [];
    const myCorners: { z: number; above: number; region: Region }[] = [];

    // 1. Face the top (the face mill, else the largest end mill).
    if (sb.hi[2] > 0.01) {
      const fm = usable(tools, ['MK'])[0] ?? mills[0];
      if (!fm) needOnce({ category: 'tourteau', diameter: 50, minLength: 0, why: { key: 'face' } });
      else ops.push(facing(put(fm), mat, limits, sb, cy, clear));
    }
    // Its passes at Z0 cover the whole stock: nothing stands above Z0 after it, so the end mills start
    // there (the shop faces first: strategy.faceFirst). From the raw top only if the operator removed it.
    const facedTop = ops.some((o) => o.kind === 'face') && !input.skip?.some((k) => k.startsWith(`${side.name}|PLAN|`));
    const millTop = facedTop ? 0 : sb.hi[2];
    // The plane the tool moves over between cuts, and every drill cycle starts from: 2 mm above the
    // faced top, as the shop's programs (95 % of their links, 3,024 of 3,024 cycle lines), else above the raw top.
    const plane = facedTop ? 2 : clear;

    // 2. Holes from this side: drilled when the inventory has the drill, else milled with the rest.
    const holes = f.holes.map((h) => ({ ...h, top: h.top - top, bottom: h.bottom - top }));
    const keyOf = (h: Hole) => holeKey(R, h);
    // You: a drill's holes made in another clamping (moves), when that clamping reaches the same hole from its side.
    const moveOf = (code: string, k: string) => {
      const m = input.moves?.find((x) => x.from === side.name && x.code === code && x.to !== side.name);
      if (!m) return null;
      const ti = SIDES.findIndex((x) => x.name === m.to);
      return { to: m.to, ok: ti >= 0 && chosen.includes(ti) && feats[ti].holes.some((g) => holeKey(feats[ti].R, g) === k) };
    };
    const drills = usable(tools, ['SB']);
    // The drill of that Ø, else the nearest: smaller by DRILL_UNDER at most (you: never drilled small
    // and milled to size), a bigger one only from Ø3 (drillOver); its tool says so (sizes). Long
    // enough that its holder (Ø50 from the typed length) stays above the stock's top down to zEnd.
    const stockTop = Math.max(sb.hi[2], 0);
    const reachTo = (zEnd: number) => stockTop - zEnd + 2;
    // The end mill that goes straight down onto a drilled hole of Ø D (you, 2026-12-03): a plain one (SF) of that very Ø
    // (HOLE_READ) that reaches, Ø8 at the most (the widest the engineers plunge, and the library sends into material: STEEP).
    // It makes the hole's size: never a roughing mill (the machine's comes first among the mills of a Ø).
    const plunger = (D: number, zEnd: number) => mills.find((m) => m.type === 'SF' && m.role !== 'rough' && m.category !== 'fraise ebauche' && m.diameter <= 8 + 1e-6 && Math.abs(m.diameter - D) <= HOLE_READ && m.length >= reachTo(zEnd));
    const pinOf = (h: Hole) => (input.partType === 'pinPlate' ? PIN_DRILLS.find(([n]) => Math.abs(h.r * 2 - n) < 0.03)?.[1] : undefined);
    const drillFor = (h: Hole, zEnd: number) => {
      const long = drills.filter((x) => x.length >= reachTo(zEnd));
      const pin = pinOf(h);
      const pinned = pin !== undefined ? long.find((x) => Math.abs(x.diameter - pin) < 0.005) : undefined;
      const D = h.r * 2;
      // A bigger drill (drillOver) never for a through hole that comes out over a jaw: it would stop over the jaw and the
      // grip be refused (drillAtJaws), where the end mill that makes it otherwise holds (a library part's Ø3.2).
      const over = h.through && overJaw(h, band) ? HOLE_READ : drillOver(D);
      return pinned ?? long.filter((x) => x.diameter >= D - DRILL_UNDER - HOLE_READ && x.diameter <= D + over).sort((p, q) => Math.abs(p.diameter - D) - Math.abs(q.diameter - D) || p.diameter - q.diameter)[0];
    };
    // done: down to where the hole is finished by the drill. A plain blind hole to the drill's tip (a flat bottom's point is
    // flattened apart, below: flat); else to where its full Ø ends.
    // hand: by a drill put in by hand (its hole its own Ø, the user's call).
    const toDrill: { h: Hole; tool: CamTool; z: number; pin?: boolean; done: number; flat?: boolean; hand?: boolean }[] = [];
    let drillAtJaws = false;
    // The parallels stand under the held Y faces, 0.3 mm in, as wide as the app's reader puts them
    // (setups.ts placeCales), where the underside lies flat on them; else the reader may move them in.
    const caleW = parallelWidth(hold[1]);
    const strips = [held.lo[1] + 0.3, held.hi[1] - 0.3 - caleW].map((y0) => rect(held.lo[0], y0, held.hi[0], y0 + caleW));
    const flat = strips.every((st) => area(intersection(left.at(base, base + 0.3), st)) >= 0.95 * area(st));
    // A hole clear of both by half a mm: drilled out over the gap between them.
    const betweenCales = (h: Hole) => flat && h.c[1] - h.r - 0.5 > held.lo[1] + 0.3 + caleW && h.c[1] + h.r + 0.5 < held.hi[1] - 0.3 - caleW;
    const keepHoles: Hole[] = [];
    // Holes made from the other side with their counterbore (you), or in the clamping a drill's holes were moved to:
    // solid here down through their bottom, so no mill
    // goes down one to what lies under it (an end mill of the hole's Ø would drill it, and take the levels under it).
    const otherSide = new Set<Hole>();
    // The counterbores left to the milling (below): exact circles in stock no clamping before cut.
    const seats: Hole[] = [];
    // A hole made by a tool put in by hand (a drill of another Ø, a mill for its drill) is that tool's alone: no mill
    // makes it the drawn size or flattens its point after it, from its top to its bottom (what goes on under it is still made).
    const handHoles = new Set<Hole>();
    // The round holes left to the end mills here (a counterbore, a hole with no drill of its Ø): what a drill put in the
    // place of the mill that makes them would drill (drillHoles). And the holes whose drill was changed to an end mill.
    const milled: Hole[] = [];
    const milledBy: { h: Hole; tool: CamTool; rings: Ring[]; keep: Region }[] = [];
    // The holes an end mill of their own Ø goes straight down into, onto a hole drilled under its centre (below).
    const plunges: { h: Hole; tool: CamTool }[] = [];
    // An end mill's rings in a round hole it makes alone (the planner's own way into one: down its first ring, out to
    // the wall); none when it does not go in (nothing to ramp along, as attempt() below refuses it).
    const holeRings = (h: Hole, tool: CamTool) => {
      const cut = cutData(tool, 'pocket', mat, limits);
      const D = 2 * h.r;
      const keep = difference(rect(h.c[0] - D, h.c[1] - D, h.c[0] + D, h.c[1] + D), [circle(h.c, h.r)]);
      const plunged = plungesInto(tool, mat) && cut.ap <= plungeMm(mat);
      return { keep, rings: clearLevel(keep, [circle(h.c, h.r)], tool.diameter / 2, cut.ae, true).filter((g) => plunged || !g.closed || perimeter({ ...g, pts: simplify(g.pts, 0.005, true) }) >= 1) };
    };
    // You: a hole with a bigger one round it (a counterbore) is made in the same clamping as that one. One opening
    // in the opposite face, on its axis, down to where this hole ends: both are made from there, never one from
    // either side after a turn (they would not meet on one axis).
    const opp = feats[SIDES.findIndex((x) => x.d.every((v, k) => v === -side.d[k]))];
    const inModel = (M: Mat3, c: P2) => apply(transpose(M), [c[0], c[1], 0]);
    const axis = apply(transpose(R), [0, 0, 1]).findIndex((v) => v !== 0);
    const counterbored = (h: Hole) => {
      const p = inModel(R, h.c);
      return opp.holes.some((g) => {
        const q = inModel(opp.R, g.c);
        return g.r > h.r + 0.05 && !g.through && g.top - opp.max[2] > -0.1 && Math.abs(h.bottom + H - (g.top - g.bottom)) < 0.1 && [0, 1, 2].every((k) => k === axis || Math.abs(p[k] - q[k]) < 0.05);
      });
    };
    for (const hole of holes) {
      let h = hole;
      const k = keyOf(h);
      if (drilled.get(k) === undefined && counterbored(h) && !movedIn.has(k)) {
        keepHoles.push(h);
        otherSide.add(h);
        continue;
      }
      // A blind hole CAD draws with a drill point (its middle open under where the wall ends, no smaller hole on
      // from there, and solid 0.75 r off its middle at that height, under a point's cone: not a cross hole or a
      // cavity): drilled to that point, 0.3 x its Ø lower, as the engineers do (the study's E3).
      // You (2026-12-03, a drill's shape left in a bore): a point starts as wide as the hole. Just under where the wall
      // ends (0.1 r: a cone of 90° to 140° is 0.7 r wide or more there) the middle is open 0.35 r round; a narrow hole or
      // slot going on from a flat floor is not (four pin holes each over a 1 mm slot were drilled past their floors).
      const pointedAt = (g: Hole) => {
        const under = slice(P, g.bottom - 0.3 * g.r);
        const near = slice(P, g.bottom - 0.1 * g.r);
        const round = [[1, 0], [0, 1], [-1, 0], [0, -1]];
        return inside(under, g.c) === 0 && round.every(([dx, dy]) => inside(under, [g.c[0] + 0.75 * g.r * dx, g.c[1] + 0.75 * g.r * dy]) !== 0 && inside(near, [g.c[0] + 0.35 * g.r * dx, g.c[1] + 0.35 * g.r * dy]) === 0);
      };
      // A counterbore's floor: a smaller hole goes on from its bottom (a seat, kept flat).
      const seat = holes.some((o) => o !== h && o.r < h.r && Math.hypot(o.c[0] - h.c[0], o.c[1] - h.c[1]) < 0.05 && Math.abs(o.top - h.bottom) < 0.05);
      // You (2026-12-03, a drill's shape left in a bore): a smaller hole going on from its floor beside its axis (0.5 mm
      // off, over its middle) is no drawn point either: a flat floor with a hole in it, drilled to it and flattened.
      let pointed = !h.through && !seat && !holes.some((o) => onFloorOf(o, h)) && pointedAt(h);
      // You: no end mill after a drill where the drill could have made the hole. A blind hole whose whole disc stays open
      // in the model under where the reader ended it (a cross hole or a drawn thread splits it; Pf2990f37, P242c06c0,
      // P5295c45b) goes on as one hole: through the part's bottom, drilled through (the through hole's limits over a
      // parallel and the vise floor kept); else to where the model closes, found to 0.02 mm, its point there if drawn.
      const open = (z: number) => {
        const s = slice(P, z);
        return [[0, 0], [0.9, 0], [0, 0.9], [-0.9, 0], [0, -0.9]].every(([dx, dy]) => inside(s, [h.c[0] + dx * h.r, h.c[1] + dy * h.r]) === 0);
      };
      // A through hole whose rim in the far face is chamfered: its wall ends at the chamfer, 0.3 mm or less over the
      // bottom, where the walk below has no room to look (it was drilled that much short and "flattened"). Open half way
      // from there to the bottom, it goes on through like any other; a floor that thin stays one.
      if (!h.through && !seat && !pointed && (h.bottom > -H + 0.3 || open((h.bottom - H) / 2))) {
        let z = h.bottom - 0.25;
        while (z > -H + 0.05 && open(z)) z -= 0.5;
        // Through. Over a jaw: where it leaves the part (beside a step it can be over the stock's bottom), not that bottom.
        // Elsewhere through the stock's bottom, as before: the drill makes the whole column, so no end mill of its Ø goes
        // down it into a cavity under it that another clamping cuts (Pf2990f37, P6b923b7f).
        if (z <= -H + 0.05) h = { ...h, bottom: (overJaw(h, band) ? exitOf(h) : undefined) ?? -H, through: true };
        else if (z < h.bottom - 0.5) {
          let [lo, hi] = [z, z + 0.5];
          while (hi - lo > 0.02) {
            const m = (lo + hi) / 2;
            if (open(m)) hi = m;
            else lo = m;
          }
          h = { ...h, bottom: hi };
          pointed = pointedAt(h);
          // A drawn point's cone reaches 0.9 r of the middle 0.06 r under where its wall ends (118°): the wall's end.
          if (pointed) h = { ...h, bottom: hi + 0.06 * h.r };
        }
      }
      const depth = h.top - h.bottom + (h.through ? 0.3 * h.r * 2 + 0.5 : pointed ? 0.6 * h.r : 0);
      const lip = drilled.get(k);
      // Drilled already. You: a hole through the part is made in one clamping. The far end one left narrow over a
      // parallel is not drilled from here (it would not meet the hole on one axis): the operator is told (holeShort).
      if (lip !== undefined) {
        keepHoles.push(h);
        continue;
      }
      // Neither a drill of its Ø nor an end mill to mill it (item 15): the nearest smaller drill of the shop, down to
      // 80 % of its Ø, flagged temporary (the right drill stays listed as missing); the hole is that much smaller.
      const millsIt = mills.length > 0 && mills[mills.length - 1].diameter <= h.r * 2 - 0.2;
      // You (2026-12-03): a drill put in by hand "just recreate[s] that hole by drilling using that exact diameter",
      // "even if it is smaller or wider than what is supposed to be". To the depth a drill of that Ø gets here: its
      // point past a through hole's end, a blind hole's never deeper than drawn. Too short for it: said, the planner's own.
      const tipOf = (x: CamTool) => (h.through ? h.bottom - (0.3 * x.diameter + 0.5) : pointed ? h.bottom - 0.3 * Math.min(x.diameter, 2 * h.r) : h.bottom);
      const byHand = (at: string, x: CamTool) => {
        if (x.length >= reachTo(tipOf(x))) return x;
        swapNote('swapShort', at, x.diameter);
        return undefined;
      };
      // In the place of the mill that made this hole (drillHoles: found as the clamping was planned without the swaps).
      const forMill = live ? [...drillHoles].find(([at, keys]) => at.startsWith(`${side.name}|`) && !swapOff.has(at) && keys.has(k))?.[0] : undefined;
      const instead = forMill ? byHand(forMill, swaps.get(forMill)!.to) : undefined;
      // You: a counterbore is made by an end mill after its smaller hole is drilled, never by a drill of its Ø (whose
      // point the mill then had to flatten): left to the milling, no drill listed for it.
      if (seat && millsIt && !instead) {
        seats.push(h);
        milled.push(h);
        continue;
      }
      // You (2026-12-03: "do as you recommend", to "if these are fit holes, I recommend the engineers' way for pin
      // plates"; they are not, below): where the shop has no drill of their Ø, a pin plate's Ø6 and Ø8 through holes are
      // made as its engineers make them (14 of 14): a pilot drill right through, the largest of 0.68 to 0.9 x the hole's Ø, then the end mill of the hole's Ø
      // straight down the pilot (plunges, below), its flat end 0.5 mm past the part's bottom. Only where both end in
      // stock: the pilot's point over the stock's underside (so no limit of a through hole over a parallel or the table
      // applies) and never out over a jaw; the flat end stops above that point. Else as before (A036: its drill, or milled).
      const fit = !instead && input.partType === 'pinPlate' && h.through && h.closed && h.bottom < -H + 0.01 && [6, 8].some((n) => Math.abs(h.r * 2 - n) <= HOLE_READ) && !overJaw(h, band) ? plunger(h.r * 2, -H - 0.5) : undefined;
      const pilot = fit && drills.filter((x) => x.diameter >= 0.68 * fit.diameter - 1e-6 && x.diameter <= 0.9 * fit.diameter + 1e-6 && -H - (0.3 * x.diameter + 0.5) >= base + 0.1 && x.length >= reachTo(-H - (0.3 * x.diameter + 0.5))).sort((p, q) => q.diameter - p.diameter)[0];
      // You (2026-12-03): "6 and 8 holes are not holes that are supposed to be exactly that diameter, but its preferable for
      // the app to find a tool that will exactly drill that hole with 6 or 8 diameter drills": the drill of its Ø first
      // (drillFor: an Ø8.1 by the Ø8); the pilot and the end mill only where the shop has none.
      const exact = instead ? undefined : drillFor(h, h.top - depth) ?? (pilot || undefined);
      const stand0 = instead || exact || millsIt ? undefined : drills.filter((x) => x.length >= reachTo(h.top - depth) && x.diameter < h.r * 2 && x.diameter >= h.r * 2 * 0.8).sort((p, q) => q.diameter - p.diameter)[0];
      // The planner's own drill for it, and the one put in its place by hand (the same hole, its Ø the user's call).
      const own = exact ?? stand0;
      const sw = swapOf(own);
      const d = instead ?? (own && sw?.way === 'same' ? byHand(`${side.name}|${own.code}`, sw.to) : undefined) ?? own;
      const stand = d === stand0 ? stand0 : undefined;
      if (stand) {
        needOnce({ category: 'foret', diameter: Math.round(h.r * 200) / 100, minLength: Math.ceil(reachTo(h.top - depth)), why: { key: 'holeSmaller', d: Math.round(h.r * 200) / 100, depth: Math.round((h.top - h.bottom) * 10) / 10, used: stand.diameter } });
        const note = { key: 'temporaryTool' as const, setup: setups.length + 1, d: Math.round(h.r * 200) / 100, used: stand.diameter };
        if (!notes.some((n) => n.key === note.key && n.setup === note.setup && n.d === note.d)) notes.push(note);
      }
      // (Asked for its drill as made, or for the one the drill put in by hand stands for.)
      const move = d ? (moveOf(d.code, k) ?? (own ? moveOf(own.code, k) : null)) : null;
      if (move?.ok) {
        // Kept here, solid down through its bottom (no mill into it or under it): the clamping asked drills it.
        movedIn.add(k);
        keepHoles.push(h);
        otherSide.add(h);
        continue;
      }
      if (move && !notes.some((n) => n.key === 'moveRefused' && n.side === move.to && n.d === d!.diameter)) notes.push({ key: 'moveRefused', setup: setups.length + 1, side: move.to, d: d!.diameter });
      // You (2026-12-03): an end mill put in its drill's place by hand mills the hole (below: milledBy), where it goes
      // into it and reaches its bottom, never out over a jaw; else said, and the hole is drilled as before.
      if (own && sw?.way === 'mill') {
        const { keep, rings } = holeRings(h, sw.to);
        if (rings.length && sw.to.length >= reachTo(h.through ? -H - 0.5 : h.bottom) && !(h.through && overJaw(h, band))) {
          milledBy.push({ h, tool: sw.to, rings, keep });
          keepHoles.push(h);
          handHoles.add(h);
          drilled.set(k, 0);
          continue;
        }
        swapNote('swapShort', `${side.name}|${own.code}`, sw.to.diameter);
      }
      if (d) {
        // Through the part and past the stock's bottom: between the parallels it comes out at full size; over
        // one its point goes 0.95 mm in (the shop allows 1: CALE_TOUCH).
        // What that leaves narrow at the far end is noted (never drilled from the other side).
        let z = d !== own ? tipOf(d) : h.through ? h.bottom - (0.3 * d.diameter + 0.5) : pointed ? h.bottom - 0.6 * h.r : h.bottom;
        let rest = 0;
        if (h.through && z < base + 0.1) {
          // You: the shop's full 1 mm into a parallel (0.95: the check's margin); a narrow end under 0.05 mm is nothing.
          // Resting on the jaw tops nothing is under its body: like between the parallels.
          if ((onJaw === undefined && !betweenCales(h)) || z < floor + 1) z = Math.max(z, base - 0.95);
          // On the table (no parallels): never into it, 0.5 mm over it.
          if (!cale) z = Math.max(z, floor + 0.5);
          rest = z + 0.3 * d.diameter - h.bottom;
          rest = rest < 0.05 ? 0 : rest;
        }
        // Coming out over a jaw (the grip could not stay under it, 3 mm the least): never into it, 1 mm over its top; the
        // grip is refused for it (drillAtJaws, below).
        if (h.through && overJaw(h, band) && z < jawTop + 1) {
          z = jawTop + 1;
          rest = Math.max(rest, z + 0.3 * d.diameter - h.bottom);
          drillAtJaws = true;
        }
        // A hole drilled on across a cavity (above) ends on the cavity's far wall, in open room: no wall of its own round
        // the drill's point, so no floor of its own to flatten (a mill then "flattened" it in air). Any other hole has
        // its wall just over where it ends, somewhere round it (an open hole too); and a relief groove round a bore's
        // floor is no room: the part stands all round it a hole's width out, the drill's cone on that floor is the bore's.
        const end = slice(P, h.bottom + 0.1 * h.r);
        const solidAt = (d: number) => [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => inside(end, [h.c[0] + d * Math.cos((i * Math.PI) / 4), h.c[1] + d * Math.sin((i * Math.PI) / 4)]) !== 0).length;
        const ownFloor = solidAt(h.r + 0.05) > 0 || solidAt(2 * h.r) === 8;
        // A drill put in by hand only drills (you: "just recreate that hole by drilling"): no end mill flattens its point
        // after it (one sized to a wider drill would cut the drawn wall, and be lifted out of the hole for it).
        toDrill.push({ h, tool: d, z, pin: pinOf(h) !== undefined && Math.abs(d.diameter - pinOf(h)!) < 0.005, done: !h.through && !seat ? z : z + 0.3 * d.diameter, ...(!h.through && !seat && !pointed && ownFloor && d === own ? { flat: true } : {}), ...(d !== own ? { hand: true } : {}) });
        keepHoles.push(h);
        if (d !== own) handHoles.add(h);
        else if (fit && d === pilot) {
          // The hole is that mill's alone, from its top down through the part: no level's mill goes into it (handHoles).
          plunges.push({ h, tool: fit });
          handHoles.add(h);
        }
        drilled.set(k, rest);
      } else {
        // No drill: milled when an end mill fits (slower). The drill is listed where the shop's list has one of that Ø (too
        // short for this hole, or one the operator does not have); a Ø the shop has no drill of at any length (a Ø16
        // bore) is an end mill's work and nothing is asked: its engineers neither have nor ask for such a drill.
        const millable = mills.length && mills[mills.length - 1].diameter <= h.r * 2 - 0.2;
        const D = h.r * 2;
        const owned = [...LIBRARY[FAMILY[mat as CamMaterial]].filter((x) => x.type === 'SB').map((x) => x.d), ...drills.map((x) => x.diameter)].some((d) => d >= D - DRILL_UNDER - HOLE_READ && d <= D + drillOver(D));
        if (!millable || owned) needOnce({ category: 'foret', diameter: Math.round(h.r * 200) / 100, minLength: Math.ceil(reachTo(h.top - depth)), why: { key: millable ? 'holeMilled' : 'hole', d: Math.round(h.r * 200) / 100, depth: Math.round((h.top - h.bottom) * 10) / 10 } });
        if (!millable) {
          keepHoles.push(h);
          drilled.set(k, 0);
        } else milled.push(h);
      }
    }
    // You (2026-11-30, A056): an open arc a mill would go into (a pocket's or a closed slot's round end, 120° round or
    // more, short of a hole; Ø12 at most) is drilled first, the largest drill under its Ø (60 % of it at the least,
    // 0.05 under it at the most: the mill finishes the wall), and the milling takes only what the drill left. Only where
    // the drill's circle is the part's inside at every level (no outline cut opens it), clear of the part over it, all
    // stock where it starts; a blind one 0.1 mm over its floor, a through one past the bottom only between the parallels.
    const arcsFrom = toDrill.length;
    const cyls = exact ? exactCylinders(exact, R) : [];
    if (exact)
      // You (2026-12-03: "okay", to "pre-drill slot ends and relief corners at the arc's own Ø instead of under it"): each
      // arc is tried twice, first for the drill of its own Ø (within HOLE_READ; the drilled circle is then its wall, A073:
      // no arc left to mill), then, where the shop has none that reaches or it is refused below, for the largest under it.
      for (const [a, own] of cyls.flatMap((a) => [[a, true], [a, false]] as const)) {
        const [lo, hi] = [a.lo - top, a.hi - top];
        // A closed hole is not (you, 2026-11-27: never a smaller drill and then a mill to size for a hole).
        if (!a.concave || a.closed || a.r > 6 || hi > 0.01) continue;
        // A hole drilled, or kept solid (made in another clamping, or left), is not this rule's.
        if ([...keepHoles, ...toDrill.map((x) => x.h)].some((h) => Math.hypot(h.c[0] - a.c[0], h.c[1] - a.c[1]) < h.r + a.r)) continue;
        const through = lo <= -H + 0.01;
        const bottom = through ? lo : lo + 0.1;
        const d0 = drills.filter((x) => x.length >= reachTo(through ? bottom - (0.3 * x.diameter + 0.5) : bottom) && (own ? Math.abs(x.diameter - a.r * 2) <= HOLE_READ && x.diameter >= 1 : x.diameter <= a.r * 2 - 0.05 && x.diameter >= Math.max(1, 1.2 * a.r))).sort((p, q) => q.diameter - p.diameter)[0];
        if (!d0) continue;
        // The drill put in its place by hand, where it reaches (its own circle then checked like any, below).
        const d = put(d0).length >= reachTo(through ? bottom - (0.3 * put(d0).diameter + 0.5) : bottom) ? put(d0) : d0;
        // The 27-part study (2026-12-03: a short slot's two round ends both drilled, 0.3 mm left between the two holes, the
        // second drill running into the first one's side; the engineers drill one end): of two arcs whose drills would
        // meet or leave too little between them, only the first is drilled; the mill makes the other. Too little: under a
        // fifth of the drill's Ø, 1 mm at the most (two Ø1 reliefs 2 mm apart are both drilled, as the engineers do).
        if (toDrill.slice(arcsFrom).some((o) => Math.hypot(o.h.c[0] - a.c[0], o.h.c[1] - a.c[1]) < o.h.r + d.diameter / 2 + Math.min(1, 0.2 * d.diameter))) continue;
        // Nor one of its own Ø with another arc of that Ø that close (a short slot's other end, left to the mill): all the
        // mill had there was a ring too short to ramp along (milling's tiny ring), so it went straight down, its centre
        // beside the drilled hole, not over it. There the largest under it, as before. (The same end at another height
        // is no other end.)
        if (own && cyls.some((b) => b.concave && !b.closed && Math.abs(b.r - a.r) < 0.005 && Math.hypot(b.c[0] - a.c[0], b.c[1] - a.c[1]) > 0.01 && Math.hypot(b.c[0] - a.c[0], b.c[1] - a.c[1]) < a.r + d.diameter / 2 + Math.min(1, 0.2 * d.diameter))) continue;
        const h: Hole = { c: a.c, r: d.diameter / 2, top: hi, bottom, through, closed: false };
        // Through: as a hole is (its point past the bottom, 0.95 mm into a parallel at most, never onto the table); never
        // out over a jaw (a hole's grip refusal is not worth an arc: the mill takes it).
        if (through && overJaw(h, band)) continue;
        let z = through ? bottom - (0.3 * d.diameter + 0.5) : bottom;
        if (through && z < base + 0.1) {
          if ((onJaw === undefined && !betweenCales(h)) || z < floor + 1) z = Math.max(z, base - 0.95);
          if (!cale) z = Math.max(z, floor + 0.5);
        }
        // A drill of the arc's own Ø cannot stand 0.02 mm clear of the arc's own wall: tested 0.03 mm inside the arc's
        // circle, as far as the model's facets along the arc itself stand inside it (the STEP reader's deflection; they
        // alone refused a Ø10 drill in an R5 end). So it takes nothing of the part but that wall: anything else would
        // have to stand within 0.03 mm of it.
        const disc: Region = [circle(a.c, Math.abs(d.diameter - a.r * 2) <= HOLE_READ ? a.r - 0.03 : d.diameter / 2 + 0.02)];
        const free = (at: number) => area(intersection(disc, slice(P, at))) < 0.01;
        let ok = area(difference(disc, left.at(Math.max(hi - 0.5, base), hi))) < 0.01;
        for (let at = 0; ok && at > hi; at -= 0.5) ok = free(Math.max(at - 0.01, hi + 0.01));
        // You (2026-12-05, the seal cage's relief corners): a relief a clamping before left a post round (below) may stand out of
        // the part's outline, its drill entering whole stock and led down by its own hole.
        const axis = apply(transpose(R), [a.c[0], a.c[1], 0]);
        const held = [...postsBy].some(([s, list]) => s !== side.name && setups.some((st) => st.side === s) && list.some((q) => Math.abs(q.r - a.r) < 0.005 && Math.hypot(...([0, 1, 2].map((k) => (axis[k] - q.m[k]) - q.d[k] * [0, 1, 2].reduce((v, j) => v + (axis[j] - q.m[j]) * q.d[j], 0)) as Vec)) < 0.02));
        for (let at = hi - 0.01; ok && at > bottom; at -= 0.5) ok = free(at) && (held || area(difference(disc, filled(slice(P, at)))) < 0.01);
        if (!ok) continue;
        toDrill.push({ h, tool: d, z, done: z + 0.3 * d.diameter });
      }
    // Where the material over each hole starts when it is drilled: the faced top, or lower where the
    // setups before already took it (sampled every 0.5 mm, from the grid of what they left).
    // Not faced (the operator removed the facing): the raw top (a review finding: R stood on it).
    const faced = facedTop ? Math.min(sb.hi[2], 0) : sb.hi[2];
    const tops = new Map<Hole, number>();
    const surface = (h: Hole) => {
      let s = tops.get(h);
      if (s === undefined) {
        const disc: Region = [circle(h.c, h.r)];
        s = h.top;
        for (let z = faced; z > h.top + 0.05; z -= 0.5) {
          if (area(intersection(left.at(Math.max(z - 0.5, h.top), z), disc)) > 0.01) {
            s = z;
            break;
          }
        }
        tops.set(h, s);
      }
      return s;
    };
    // Between two holes at R (s + margin): clear when no material stands over s along the way, the tool's radius and
    // half a mm round it (the facing takes all over the faced top; jaws and stop stand outside the stock).
    const clearAt = (a: P2, b: P2, s: number, r: number) => {
      if (s >= faced - 1e-6) return true;
      const m = offset(left.at(s + 0.001, faced), r + 0.5);
      const n = Math.max(2, Math.ceil(dist2(a, b) / 0.5));
      for (let i = 0; i <= n; i++) if (inside(m, [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]) !== 0) return false;
      return true;
    };
    // The faced top is where the facing cut; under it, what the earlier clampings left is known to a grid layer.
    const unsure = (s: number) => (s >= faced - 1e-6 ? 0 : left.above);
    // A hole going on from a bigger drilled hole's floor is drilled first, from the solid top (the deepest start first):
    // its drill would start on the bigger drill's cone, off its middle, and walk (the engineers drill it first too).
    const onFloor = toDrill.filter((a) => toDrill.some((b) => onFloorOf(a.h, b.h))).sort((p, q) => p.h.top - q.h.top);
    if (onFloor.length) toDrill.splice(0, toDrill.length, ...onFloor, ...toDrill.filter((d) => !onFloor.includes(d)));
    const spot = usable(tools, ['ZB'])[0] ?? usable(tools, ['AB'])[0];
    if (toDrill.length) ops.push(...drilling(toDrill, spot && put(spot), mat, limits, plane, stockTop, surface, input.holes, clearAt, unsure));
    // The holes this clamping's drills make: not one whose drilling the operator removed (its op goes after planning).
    // Such a hole stays solid down through its bottom: no mill is sent under it (nothing drilled to reach it by).
    const drilledHere = toDrill.filter((d) => !input.skip?.some((k) => k.startsWith(`${side.name}|BOHREN_${mm(d.tool.diameter)}MM|${d.tool.code}|`)));
    const undrilled = new Set(toDrill.filter((d) => !drilledHere.includes(d)).map((d) => d.h));

    // Lettering cut into a face this clamping looks at (you, A055: on any part, its top or a floor open from above):
    // grooves 0.6 mm deep at most (a top plate's 1, as before), of two letters or more each 12 mm across at most, each
    // beside one of about its size (one groove alone, a ring or a short slot, is an end mill's). The 90° graver engraves them (step 5) and no end mill goes
    // into them, where the graver's cone and body stand clear of the part, above the jaws, its holder over the stock.
    // The 90° graver (the lettering here, the chamfers and the typed texts below): the one put in its place by hand when
    // one is, its paths then its own cone's.
    const graver0 = usable(tools, ['ST']).find((g) => g.template?.shape === 'G45' || !g.template);
    const graver = graver0 && put(graver0);
    const graverClear = (band: Region, face: number, tip: number): boolean => {
      if (!graver || tip < jawTop + 0.6 || graver.length < stockTop - tip + 2) return false;
      for (let z = face + 0.05; z <= 0.001; z += 0.5) if (area(intersection(offset(band, Math.min(graver.diameter / 2, z - tip)), slice(P, Math.min(z, -0.01)))) > 0.01) return false;
      return true;
    };
    const floorZs = f.floors.map((x) => x.z - top);
    const across = (ring: P2[]) => Math.max(...[0, 1].map((k) => Math.max(...ring.map((p) => p[k])) - Math.min(...ring.map((p) => p[k]))));
    // shortcut: letters told from other grooves by their size and their neighbours only (two like grooves side by side
    // pass); a groove's flat floor or a V's is not looked at.
    const boxOf = (ring: P2[]) => [0, 1].flatMap((k) => [Math.min(...ring.map((p) => p[k])), Math.max(...ring.map((p) => p[k]))]);
    const neighbours = (a: P2[], b: P2[]) => {
      const [p, q] = [boxOf(a), boxOf(b)];
      const [sa, sb] = [across(a), across(b)];
      const gap = Math.max(0, p[0] - q[1], q[0] - p[1], p[2] - q[3], q[2] - p[3]);
      return Math.max(sa, sb) <= 1.6 * Math.min(sa, sb) && gap <= Math.max(sa, sb);
    };
    const letters = (region: Region): Region => {
      if (input.partType === 'topPlate') return region;
      const small = region.filter((ring) => signedArea(ring) > 0 && across(ring) <= 12);
      const outers = small.filter((o) => small.some((q) => q !== o && neighbours(o, q)));
      if (outers.length < 2) return [];
      return [...outers, ...region.filter((ring) => signedArea(ring) < 0 && outers.some((o) => inside([o], ring[0]) !== 0))];
    };
    const lettering = [0, ...floorZs.filter((z) => z < -0.05)].flatMap((L) =>
      engravings(P, L, floorZs)
        .filter((g) => input.partType === 'topPlate' || g.depth <= 0.6 + 1e-6)
        .map((g) => ({ ...g, region: letters(g.region), top: L }))
        .filter((g) => g.region.length && area(intersection(g.region, slice(P, L + 0.05))) < 0.01)
        .filter((g) => !graver || graverClear(g.region, L, L - g.depth)),
    );
    const engraved = (z: number): Region => (graver ? union(lettering.filter((g) => z < g.top - 0.001 && z > g.top - g.depth - 0.01).flatMap((g) => g.region)) : []);

    // 3. Milling level by level: the largest end mill, then smaller ones only where it could not reach.
    const floors = f.floors.map((x) => x.z - top).filter((z) => z < -0.005 && z > -H - 0.01);
    const bottom = -H - 0.5;
    // Also a level at the jaw limit: the outside is cut down to there, never lower.
    const jawLimit = jawTop + 0.5;
    // The opposite side is a clamping still to come: what only the part over it keeps from this one's mills is its
    // (round 1 below). A level at the underside of what stands over open ground (a tooth's, a body's over its foot),
    // so no level's band reaches from beside it to under it.
    const oppName = SIDES.find((x) => x.d.every((v, k) => v === -side.d[k]))!.name;
    const laterBelow = chosen.some((ci) => SIDES[ci].name === oppName) && !setups.some((st) => st.side === oppName);
    // The clampings still to come turned a quarter from this one: their tools come along this one's levels (as P2 here).
    const laterAcross = chosen
      .filter((ci) => ci !== si && !setups.some((st) => st.side === SIDES[ci].name))
      .map((ci) => apply(R, SIDES[ci].d))
      .filter((d) => Math.abs(d[2]) < 0.01)
      .map((d): P2 => [Math.round(d[0]), Math.round(d[1])]);
    // Of those, the ones taken for walls with sharp corners (faceSides): they take over more (below).
    const laterFace = faceSides
      .filter((ci) => ci !== si && !setups.some((st) => st.side === SIDES[ci].name))
      .flatMap((ci) =>
        faceWalls.get(ci)!.map((f) => {
          // The wall's box in this frame: its corners turned.
          const cs = [0, 1, 2, 3, 4, 5, 6, 7].map((m) => apply(R, [m & 1 ? f.hi[0] : f.lo[0], m & 2 ? f.hi[1] : f.lo[1], m & 4 ? f.hi[2] : f.lo[2]]).map((v, k) => v + t[k]));
          const lo = [0, 1, 2].map((k) => Math.min(...cs.map((c) => c[k])));
          const hi = [0, 1, 2].map((k) => Math.max(...cs.map((c) => c[k])));
          return { d: apply(R, SIDES[ci].d), lo, hi };
        }),
      )
      .filter(({ d }) => Math.abs(d[2]) < 0.01)
      .map(({ d, lo, hi }) => ({ d: [Math.round(d[0]), Math.round(d[1])] as P2, lo, hi }))
      // Only where that clamping reaches the wall shallower than this one reaches its foot (a slot's back 4 mm in from a
      // side, 15 down from the top): a square-ended keyway 20 long and 5 deep is still this one's, the end's clamping
      // then only squaring its corners.
      .filter(({ d: [dx, dy], lo, hi }) => (dx < 0 ? hi[0] - pb.lo[0] : dx > 0 ? pb.hi[0] - lo[0] : dy < 0 ? hi[1] - pb.lo[1] : pb.hi[1] - lo[1]) < -lo[2]);
    // You (2026-12-01: "it can be skipped until the next operation"): what is left at a level in front of a wall a clamping
    // still to come faces for its sharp corners (faceSides), nothing of the part between it and that side at this level
    // (a slot open to it), is that clamping's: it takes it down to the wall with a bigger mill, and no small mill chases
    // it down here. Right in front of the wall only, as wide and as tall as it (a groove in it behind, a rounded notch
    // beside it are still this clamping's); a level whose band (z up to `above`) reaches the wall counts, the one under
    // the part's bottom too (measured at the part's lowest).
    // You (2026-12-05, part 2: "make sure it works perfectly"): that clamping holds the part by faces this one's top may
    // be (its jaws or its stop there), and under their tops its tools keep off them: what lies in front of such a wall in
    // its grip band (HELD_BAND over its bottom) next to this top, it never reaches (a slot running out of that face). This
    // clamping cuts that, down as far as that clamping's smallest mill keeps off the vise (its radius and a millimetre).
    const heldDepth = Math.max(2, (allMills.at(-1)?.diameter ?? 2) / 2 + 1);
    const inBand = (dx: number, dy: number, lo: number[], hi: number[]) => (dx > 0 ? lo[0] - pb.lo[0] : dx < 0 ? pb.hi[0] - hi[0] : dy > 0 ? lo[1] - pb.lo[1] : pb.hi[1] - hi[1]) < HELD_BAND;
    // You (2026-12-05, part 2): the walls this clamping was taken for (faceSides), in its frame: what stands over them is
    // the slot it makes, by the vise too (a slot through the part splits its outline, the slot then read as stock outside it).
    // Only those low in its grip band (HELD_BAND): higher up its tools reach them by the vise as anywhere.
    const ownFloors = (faceWalls.get(si) ?? [])
      .map((f) => {
        const cs = [0, 1, 2, 3, 4, 5, 6, 7].map((m) => apply(R, [m & 1 ? f.hi[0] : f.lo[0], m & 2 ? f.hi[1] : f.lo[1], m & 4 ? f.hi[2] : f.lo[2]]).map((v, k) => v + t[k]));
        return { lo: [0, 1, 2].map((k) => Math.min(...cs.map((c) => c[k]))), hi: [0, 1, 2].map((k) => Math.max(...cs.map((c) => c[k]))) };
      })
      .filter((f) => f.lo[2] - pb.lo[2] < HELD_BAND);
    const overFloors = (z: number): Region => union(ownFloors.filter((f) => f.hi[2] - f.lo[2] < 0.05 && z >= f.lo[2] - 0.01).flatMap((f) => rect(f.lo[0] - 0.2, f.lo[1] - 0.2, f.hi[0] + 0.2, f.hi[1] + 0.2)));
    const edgeW = HELD_BAND + 1;
    const edgeBand = ownFloors.length ? difference(rect(pb.lo[0] - 60, pb.lo[1] - 60, pb.hi[0] + 60, pb.hi[1] + 60), rect(pb.lo[0] + edgeW, pb.lo[1] + edgeW, pb.hi[0] - edgeW, pb.hi[1] - edgeW)) : [];
    const heldNear = laterFace.some(({ d: [dx, dy], lo, hi }) => hi[2] > -heldDepth && inBand(dx, dy, lo, hi));
    const L = 1000;
    // Right in front of such a wall, as wide as it; and that clamping's grip band, at a level next to this top.
    const halfOf = ([dx, dy]: P2, lo: number[], hi: number[]) => (dx < 0 ? rect(-L, lo[1], hi[0] - 0.05, hi[1]) : dx > 0 ? rect(lo[0] + 0.05, lo[1], L, hi[1]) : dy < 0 ? rect(lo[0], -L, hi[0], hi[1] - 0.05) : rect(lo[0], lo[1] + 0.05, hi[0], L));
    const heldOf = ([dx, dy]: P2, lo: number[], hi: number[], above: number): Region =>
      above > -heldDepth + 0.01 && inBand(dx, dy, lo, hi) ? (dx > 0 ? rect(-L, -L, pb.lo[0] + HELD_BAND, L) : dx < 0 ? rect(pb.hi[0] - HELD_BAND, -L, L, L) : dy > 0 ? rect(-L, -L, L, pb.lo[1] + HELD_BAND) : rect(-L, pb.hi[1] - HELD_BAND, L, L)) : [];
    // What this clamping keeps of those at a level (its top `above`), grown over the walls' corners: those corners no
    // clamping makes sharper, so its rest mills go into them as into a drawn arc (not left at the radius of a bigger one).
    const heldZone = (z: number, above: number): Region =>
      heldNear ? offset(union(laterFace.filter(({ lo, hi }) => above >= lo[2] + 0.01 && z <= hi[2] - 0.01).flatMap(({ d, lo, hi }) => intersection(halfOf(d, lo, hi), heldOf(d, lo, hi, above)))), 0.2) : [];
    // And under the jaw tops of a later clamping (`vise`), the part's corners at the jaws and the stop: what a mill leaves
    // there is the vise's shadow, not a corner of the part (you, 2026-12-05, part 2: a slot's end against the stop).
    const sparedAt = (z: number, top: number, vise: boolean) => {
      const drawn = drawnAt(z, top);
      const held = union(heldZone(z, top), vise ? offset(difference(jaws, pastJaws), 0.2) : []);
      return held.length ? (p: P2) => !!drawn?.(p) || inside(held, p) !== 0 : drawn;
    };
    const forFace = (todo: Region, later: Region, z: number, above: number): Region => {
      let out: Region = [];
      if (!laterFace.length) return out;
      const part = slice(P, Math.max(z, -H + 0.01));
      for (const { d: [dx, dy], lo, hi } of laterFace) {
        if (above < lo[2] + 0.01 || z > hi[2] - 0.01) continue;
        const half = halfOf([dx, dy], lo, hi);
        const held = heldOf([dx, dy], lo, hi, above);
        const reached = difference(intersection(difference(todo, union(union(later, out), held)), half), dragged(part, [-dx, -dy], L));
        for (const piece of components(reached)) if (area(piece) > 0.05) out = union(out, piece);
      }
      return out;
    };
    // A tooth is small (you: "this small tooth"): 6 mm across at most. A tab, a body over its foot or a T-slot's lip is
    // cut as before (their clamping already reaches round them).
    const teeth = (region: Region): Region => region.filter((ring) => signedArea(ring) > 0 && across(ring) <= 6);
    const undersides: number[] = [];
    if (laterBelow) {
      const byZ = new Map<number, P2[][]>();
      for (let i = 0; i < P.length; i += 9) {
        const [ux, uy, uz] = [P[i + 3] - P[i], P[i + 4] - P[i + 1], P[i + 5] - P[i + 2]];
        const [vx, vy, vz] = [P[i + 6] - P[i], P[i + 7] - P[i + 1], P[i + 8] - P[i + 2]];
        const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const len = Math.hypot(n[0], n[1], n[2]);
        if (len < 1e-12 || n[2] / len > -0.999) continue;
        const z = Math.round(((P[i + 2] + P[i + 5] + P[i + 8]) / 3) * 1000) / 1000;
        // Not the part's own bottom (-H): only what stands over open ground.
        if (z >= -0.05 || z <= -H + 0.05) continue;
        // Facing down: its corners turned counter-clockwise seen from above.
        (byZ.get(z) ?? byZ.set(z, []).get(z)!).push([[P[i], P[i + 1]], [P[i + 6], P[i + 7]], [P[i + 3], P[i + 4]]]);
      }
      for (const [z, tris] of byZ) if (teeth(offset(offset(union(tris), -0.05), 0.05)).some((r) => area([r]) >= 0.5)) undersides.push(z);
    }
    // You (2026-12-05, the seal cage: "drilled first with the arc's diameter, then only milled the excess"): a relief corner
    // under the part here (its wall over it), open at the bottom, is the turned-over clamping's to drill (A056). That
    // clamping comes after this one's outline cut, which would leave a tenth of its circle in stock: this one leaves a post
    // round it, from under the part up to the relief's ceiling at most (a level stops there: no higher, where the next
    // one's jaws stand), so the drill there enters whole stock, its own hole leading it on, and its mills then take the post
    // with the rest. Never up past anything of the part under it that this level does not have (a tooth's top: the post
    // would stand over ground only this clamping reaches). Only where a drill of the arc's own Ø, or one A056 takes under
    // it, reaches its depth from there.
    const posts = (laterBelow && exact ? cyls : []).flatMap((a) => {
      const [lo, hi] = [a.lo - top, a.hi - top];
      if (!a.concave || a.closed || a.r > 6 || hi > -0.5 || lo > -H + 0.01) return [];
      // A relief: its axis out in front of the wall (out of the part's outline), no hole's (an open counterbore is the hole rules').
      if (inside(filled(slice(P, (lo + hi) / 2)), a.c) !== 0) return [];
      if ([...keepHoles, ...toDrill.map((x) => x.h), ...milled].some((h) => Math.hypot(h.c[0] - a.c[0], h.c[1] - a.c[1]) < h.r + a.r)) return [];
      const disc: Region = [circle(a.c, a.r - 0.03)];
      let over = false;
      for (let at = -0.01; !over && at > hi; at -= 0.5) over = area(intersection(disc, slice(P, Math.max(at, hi + 0.01)))) >= 0.01;
      const D = a.r * 2;
      if (!over || !drills.some((x) => x.length >= H + hi + 3 && (Math.abs(x.diameter - D) <= HOLE_READ || (x.diameter <= D - 0.05 && x.diameter >= Math.max(1, 1.2 * a.r))))) return [];
      const region: Region = [circle(a.c, a.r + 0.5)];
      let under: Region = [];
      let up = -H;
      // Nor near the turned-over clamping's grip: a relief ending within its jaws' wanted hold, their gap and a mm more of
      // the far face is milled as before (a post there was clamped on, or left by the jaw tops; a tooth up to 17 of 20).
      const cap = -(GRIP_WANT + JAW_GAP + 1);
      if (hi > cap) return [];
      for (let at = -H + 0.25; at < cap - 0.01; at += 0.5) {
        const here = slice(P, at);
        if (area(difference(intersection(region, under), here)) > 0.05) break;
        under = union(under, here);
        up = Math.min(cap, at + 0.25);
      }
      return up - -H >= 1 ? [{ region, top: up, c: a.c, r: a.r }] : [];
    });
    postsBy.set(side.name, posts.map((q) => ({ m: apply(transpose(R), [q.c[0], q.c[1], 0]), d: apply(transpose(R), [0, 0, 1]), r: q.r, a: apply(transpose(R), [q.c[0], q.c[1], -H + top]), b: apply(transpose(R), [q.c[0], q.c[1], q.top + top]) })));
    const postsAt = (z: number): Region => union(posts.filter((q) => z < q.top - 0.01).flatMap((q) => q.region));
    // The posts the clampings before left, where this one's level reaches them (axes upright here).
    const heldPosts = (z: number, above: number): Region =>
      union(
        [...postsBy]
          .filter(([s]) => s !== side.name && setups.some((st) => st.side === s))
          .flatMap(([, list]) => list)
          .flatMap((q) => {
            const [pa, pb] = [apply(R, q.a), apply(R, q.b)];
            if (Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) > 0.01) return [];
            const [lo, hi] = [Math.min(pa[2], pb[2]) - top, Math.max(pa[2], pb[2]) - top];
            return above > lo + 0.01 && z < hi - 0.01 ? [circle([pa[0], pa[1]], q.r + 0.5)] : [];
          }),
      );
    const stops = [...new Set([...floors, ...undersides, ...posts.map((q) => q.top), bottom, ...(jawLimit < 0 && jawLimit > bottom ? [jawLimit] : []), ...(heldNear && -heldDepth > bottom ? [-heldDepth] : [])])].sort((p, q) => q - p);
    const maxAp = mills.length ? cutData(mills[0], 'contour', mat, limits).ap : 2;
    const levels: number[] = [];
    let from = Math.min(0, sb.hi[2]);
    for (const st of stops) {
      if (st > from) continue;
      const n = Math.max(1, Math.ceil((from - st) / maxAp - 1e-6));
      for (let i = 1; i <= n; i++) levels.push(from - ((from - st) * i) / n);
      from = st;
    }
    // What stays at a level: everything of the part above it (sampled every 0.5 mm and at every
    // floor, so a hole running across is not taken for a pocket) and the holes drilled.
    const samples = [...new Set([...Array.from({ length: Math.ceil(H / 0.5) + 1 }, (_, i) => -i * 0.5), ...floors.flatMap((z) => [z + 0.002, z - 0.002])])].filter((z) => z <= 0 && z >= -H).sort((p, q) => q - p);
    let above: Region = [];
    let si2 = 0;
    // Step 4 (you): the shapes ignored, or moved to a clamping still to come: their rooms kept as stock here.
    const kept = shapes ? keptShapes(input, side.name, setups.map((x) => x.side)) : [];
    const keptAt = keptRooms(input, kept, (p) => apply(R, [p[0] + c0[0], p[1] + c0[1], p[2] + c0[2]]).map((v, k) => v + t[k]) as Vec);
    const keepAt = (z: number): Region => {
      while (si2 < samples.length && samples[si2] > z + 0.001) above = union(above, slice(P, samples[si2++]));
      let k = union(above, slice(P, z + 0.001));
      if (keptAt) k = union(k, keptAt(z));
      const e = engraved(z);
      if (e.length) k = union(k, e);
      // The 27-part study (2026-12-03: a Ø1.5 mill ran five minutes on slivers beside a drilled hole standing in a slot's
      // wall, where the engineers' Ø8 runs across it): what the drill took is air, not something to keep off. A hole made
      // by a drill keeps only what the part closes in (walled): the mill of the shape beside it runs straight across its
      // mouth, and still none goes down it (A023). One no drill has made yet (its drilling removed, or a clamping still
      // to come's) stays whole, and one made by a tool put in by hand (its own, above).
      const disks = keepHoles.filter((h) => h.top > z + 0.001 && (h.bottom < z || undrilled.has(h) || otherSide.has(h) || (handHoles.has(h) && zAbove > h.bottom + 0.001))).flatMap((h) => (undrilled.has(h) || otherSide.has(h) || handHoles.has(h) ? [circle(h.c, h.r)] : walled(h, k)));
      if (disks.length) k = union(k, disks);
      // The operator's side stock: the walls are left that much out.
      return input.sideStock ? offset(k, input.sideStock) : k;
    };
    // The arcs a STEP model draws upright in this clamping (its concave cylinders along Z): a corner on one is its radius,
    // never a sharp corner left at a mill's (pastCorners).
    const arcs = (exact ?? [])
      .filter((e) => e.kind === 'cylinder' && e.concave && e.r !== undefined && Math.abs(apply(R, e.n)[2]) > 0.999)
      .map((e) => {
        const a = apply(R, e.n);
        const c = apply(R, e.at).map((v, k) => v + t[k]);
        const [z1, z2] = [c[2] + a[2] * (e.lo ?? -1e9), c[2] + a[2] * (e.hi ?? 1e9)];
        // The angles it spans round its axis: all but the widest gap between its corners' (a pocket's 90° corner is not
        // its whole circle).
        const angs = e.tris.flatMap((i) => [0, 1, 2].map((j) => {
          const q = apply(R, [tris[i * 9 + j * 3], tris[i * 9 + j * 3 + 1], tris[i * 9 + j * 3 + 2]]);
          return Math.atan2(q[1] + t[1] - c[1], q[0] + t[0] - c[0]);
        })).sort((p, q) => p - q);
        let gap = angs[0] + 2 * Math.PI - angs[angs.length - 1];
        let from = angs[angs.length - 1];
        for (let i = 1; i < angs.length; i++) if (angs[i] - angs[i - 1] > gap) [gap, from] = [angs[i] - angs[i - 1], angs[i - 1]];
        return { c: [c[0], c[1]] as P2, r: e.r!, lo: Math.min(z1, z2), hi: Math.max(z1, z2), a0: from + gap, sweep: 2 * Math.PI - gap };
      });
    // Its sector, out to `out` from its axis and in to `inner` (2° more each end).
    const sector = (a: (typeof arcs)[number], out: number, inner = 0): Region => {
      const sweep = a.sweep + 0.07;
      let disc: Region;
      if (sweep >= 2 * Math.PI - 0.01) disc = [circle(a.c, out)];
      else {
        const n = Math.max(4, Math.ceil(sweep / 0.05));
        disc = [[a.c, ...Array.from({ length: n + 1 }, (_, i): P2 => [a.c[0] + out * Math.cos(a.a0 - 0.035 + (sweep * i) / n), a.c[1] + out * Math.sin(a.a0 - 0.035 + (sweep * i) / n)])]];
      }
      return inner > 0 ? difference(disc, [circle(a.c, inner)]) : disc;
    };
    // The arcs drawn in a level, from its bottom z up to its top: a level reaching under an arc's lower end (the through
    // cut's under the part, one across a ceiling no level stops at) still has it along its upper part. By the bottom alone,
    // a later clamping's last level lost its corners (its stock skin-short of the walls): 1 to 3 mm left at a window's end.
    const arcsIn = (z: number, top: number) => arcs.filter((a) => top > a.lo + 0.1 && z < a.hi + 0.1);
    const drawnAt = (z: number, top: number) => {
      const here = arcsIn(z, top);
      return here.length ? (p: P2) => here.some((a) => Math.abs(Math.hypot(p[0] - a.c[0], p[1] - a.c[1]) - a.r) < 0.05) : undefined;
    };
    // What is left at a level along such an arc (inside it, in the angles it spans): however small, a mill of its
    // radius makes it (you, 2026-12-01: a notch's arc left at a bigger mill's radius, a sliver under the levels' 0.5 mm²,
    // then cut from the side in steps by a later clamping).
    // Only the arcs tighter than `r` (the mill just used could not follow them): what it left there is real however thin,
    // not the grid's skin that `opened` takes off.
    // Under 0.04 mm thick is no stock: a drilled hole's own circle against its arc's, or a mill within 0.03 of the arc.
    const onArcs = (todo: Region, z: number, top: number, r = Infinity): Region => {
      const here = arcsIn(z, top).filter((a) => a.r < r - 0.03);
      if (!here.length || !todo.length) return [];
      return offset(offset(intersection(todo, union(here.flatMap((a) => sector(a, a.r + 0.01)))), -0.02), 0.02);
    };

    const perTool = new Map<CamTool, Work[]>();
    // The mills that took enough of some level to be worth their tool change.
    const worth = new Set<CamTool>();
    // The round holes each mill made here (hole keys, by `side|code`), for a mill a drill was put in the place of.
    const holesOf = new Map<string, Set<string>>();
    // You (2026-12-03: "do as you recommend"): a counterbore of an end mill's own Ø, in aluminium or PC GF, is made by that
    // mill going straight down at its centre to the seat, nothing sideways, in an operation of its own after the levels
    // (plunges, below). The levels are planned as before and choose their mills as before; only the rings that would
    // cut nothing but such a counterbore are not run. Only onto its smaller hole really drilled here before it (not
    // removed, moved or the other side's: drilledHere), its full Ø down past the seat (not left short over a jaw or a
    // parallel), and a third of the mill's Ø wide or more for the mill's centre (the study's narrowest: Ø2.96 under a
    // Ø8, 0.37). And never where its circle reaches a jaw or the stop below the jaw tops (one open onto a held face): the
    // levels' rings keep off them, this mill would not. Else left to the levels as before (a smaller mill ramps round it).
    if (ONTO_HOLE.has(mat))
      for (const h of seats.filter((x) => x.closed || x.bottom >= jawTop - 1e-6 || area(intersection([circle(x.c, x.r + 0.05)], jaws)) < 1e-3)) {
        const own = plunger(h.r * 2, h.bottom);
        // (The mill put in its place by hand plunges when it is of that Ø and reaches; another Ø is the levels' work.)
        const tool = own && Math.abs(put(own).diameter - own.diameter) <= HOLE_READ && put(own).length >= reachTo(h.bottom) ? put(own) : undefined;
        if (!tool || !drilledHere.some((x) => Math.hypot(x.h.c[0] - h.c[0], x.h.c[1] - h.c[1]) < 0.05 && Math.abs(x.h.top - h.bottom) < 0.05 && x.z + 0.3 * x.tool.diameter <= h.bottom + 1e-6 && x.tool.diameter >= tool.diameter / 3)) continue;
        plunges.push({ h, tool });
        // A drill put in that mill's place by hand drills it, as any round hole a mill makes (drillHoles, below).
        const at = `${side.name}|${own!.code}`;
        if (!live && swaps.get(at)?.way === 'drill') (holesOf.get(at) ?? holesOf.set(at, new Set()).get(at)!).add(keyOf(h));
      }
    // The walls the operator picked to finish: the roughing leaves ALLOW on them for the finishing (that
    // strip counts as done for the smaller tools that follow). Every other wall is roughed to size (0.02 mm
    // in): leaving ALLOW everywhere kept the largest mill out of pockets of its own width, and finishing
    // every wall cost P441ba43c 52 of its 69 minutes. A seal cage's thin walls are finished too, gently (needed:
    // roughed to size at full depth they would bend).
    const precise = !!input.partType && PRECISE.includes(input.partType);
    // Only where it stands as a wall in this clamping (facing sideways): a wall picked in setup 1 is a floor on its side.
    const sideways = (t: Float32Array) => {
      const [u, v] = [[t[3] - t[0], t[4] - t[1], t[5] - t[2]], [t[6] - t[0], t[7] - t[1], t[8] - t[2]]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const len = Math.hypot(n[0], n[1], n[2]);
      return len > 0 && Math.abs(n[2]) / len <= 0.3;
    };
    const picked = (input.finish ?? []).filter((k) => k >= 0 && k * 9 + 8 < P.length).map((k) => P.subarray(k * 9, k * 9 + 9)).filter(sideways);
    // The picked walls between two heights, seen from the top: each triangle's outline (a wall's is a line).
    const wallsAt = (lo: number, hi: number): Ring[] =>
      picked.flatMap((t) =>
        Math.max(t[2], t[5], t[8]) < lo - 0.01 || Math.min(t[2], t[5], t[8]) > hi + 0.01 ? [] : [{ pts: [[t[0], t[1]], [t[3], t[4]], [t[6], t[7]]] as P2[], closed: false, outside: false }],
      );
    // Faces a later clamping finishes whole (oneClamping): kept RESERVE off, walls along their edges, floors over them.
    const reservedTris = (input.reserve ?? [])
      .filter((x) => x.side === side.name)
      .flatMap((x) => x.tris)
      .filter((k) => k >= 0 && k * 9 + 8 < P.length)
      .map((k) => P.subarray(k * 9, k * 9 + 9));
    const reservedAt = (lo: number): Region => {
      const lines: Ring[] = [];
      const floors: Region = [];
      for (const t of reservedTris) {
        const [u, v] = [[t[3] - t[0], t[4] - t[1], t[5] - t[2]], [t[6] - t[0], t[7] - t[1], t[8] - t[2]]];
        const nz = u[0] * v[1] - u[1] * v[0];
        const len = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], nz);
        const zmax = Math.max(t[2], t[5], t[8]);
        const pts = [[t[0], t[1]], [t[3], t[4]], [t[6], t[7]]] as P2[];
        if (len < 1e-9) continue;
        if (Math.abs(nz / len) <= 0.3) {
          // Above the level too, as the part is kept (keepAt): a ring is run down from a higher top when ground is left there.
          if (zmax >= lo - RESERVE) lines.push({ pts, closed: false, outside: false });
        } else if (nz > 0 && lo < zmax + RESERVE) floors.push(pts);
      }
      return union([...(lines.length ? swept(lines, RESERVE) : []), ...(floors.length ? offset(union(floors), RESERVE) : [])]);
    };
    let narrow = 0;
    let narrowDepth = 0;
    let far = 0;
    let farDepth = 0;
    let zAbove = Math.max(millTop, 0);
    // Each level's ground and what each end mill took of it. The mills run largest first, each
    // top down: one coming to a level can meet, above it, ground a smaller one takes there later.
    const ground: { z: number; above: number; todo: Region; took: { dia: number; gone: Region }[] }[] = [];
    // The rest mills the levels picked (after their main one): more than one, the clamping is planned again with the smallest.
    const restDias = new Set<number>();
    // Every rest mill the levels used (the bulk ones too): what planning again with one must lower.
    const restUsed = new Set<number>();
    // The part's shadow from below at a level: every sample under it, joined (from the bottom up, once).
    const below: { z: number; r: Region }[] = [];
    const belowOf = (z: number): Region => {
      if (!below.length) {
        let acc: Region = [];
        for (const s of [...samples].reverse()) below.push({ z: s, r: (acc = union(acc, slice(P, s))) });
      }
      let r: Region = [];
      for (const b of below) if (b.z < z - 0.001) r = b.r;
      return r;
    };
    for (const z of levels) {
      const keep = keepAt(z);
      // All the material between this level and the one above: the side of the tool takes it.
      // Thinner than the simulation's grid next to the part is the grid, not material.
      let todo = difference(left.at(z, zAbove), left.skin ? offset(keep, left.skin) : keep);
      // A post a clamping before left round a relief (below): all of it is this one's, out to the part (the grid's skin
      // would hide its rim against the wall and the tooth).
      const postsHere = heldPosts(z, zAbove);
      if (postsHere.length) todo = union(todo, difference(intersection(postsHere, left.at(z, zAbove)), keep));
      // So too what it keeps of a later clamping's grip band (heldZone): out to the walls, as that one never comes back to it.
      const heldHere = left.skin ? heldZone(z, zAbove) : [];
      if (heldHere.length) todo = union(todo, difference(intersection(heldHere, left.at(z, zAbove)), keep));
      // And over this clamping's own walls next to the part's faces, where the clampings before cut that band (their tops):
      // what they left in its corners is thinner than the grid's skin, so out to the part too, its corners then square.
      const ownEdge = left.skin && ownFloors.length ? intersection(overFloors(z), edgeBand) : [];
      if (ownEdge.length) todo = union(todo, difference(intersection(ownEdge, left.at(z, zAbove)), keep));
      // You (Beta 2): what a drill of this clamping took is done (the grid, left, knows only the clampings before): a
      // ring that would only sweep a drilled hole is not run, down to where the hole is done (toDrill's done): a
      // counterbore's floor and a through hole's narrow end under that are still milled.
      // Within 0.05 mm: a narrow end that short is nothing (holeShort's own limit), never a rest mill's work.
      const bored: Region = drilledHere.filter((d) => d.done <= z + 0.05).map((d) => circle(d.h.c, d.tool.diameter / 2 + 0.15));
      const levelTop = zAbove;
      zAbove = z;
      const inside = z < jawLimit - 0.001;
      // Below the jaw tops: inside the part, and in a later clamping what lies out of the jaws' and the stop's reach.
      if (inside) todo = setups.length ? union(intersection(todo, union(filled(keep), overFloors(z))), difference(todo, nearVise)) : intersection(todo, filled(keep));
      // The rings: in pockets only in the first clamping. A later one keeps its tools off the jaws and the stop (off,
      // below) and may go round the outside out of their reach: CUST-D's R4 notch, open at the part's free end, was
      // left half deep (no ring there), then cut from below in steps.
      const pocketsOnly = inside && !setups.length;
      // A hole drilled here is no mill's work either (a Ø3 picked for a drilled Ø3.3 hole would then mill the whole level):
      // its drill's own circle, no more (the 0.15 mm above is the rings' margin, not stock the drill took).
      const drilledOut: Region = drilledHere.filter((d) => d.done <= z + 0.05).map((d) => circle(d.h.c, d.tool.diameter / 2));
      // A later clamping's todo stops `skin` short of the part (the grid's own skin, 0.4 mm and more): a counterbore's
      // ring round its drilled hole thinner than that (Ø4 on a Ø3 hole, 0.5 mm) was gone, no mill came for it, and the
      // check's coarser grid saw nothing missing. A counterbore's own disc is real stock, as in the first clamping.
      const seated: Region = left.skin ? seats.filter((h) => h.bottom < z + 0.001 && h.top > z + 0.001).map((h) => circle(h.c, h.r)) : [];
      // Below the jaw tops never where the jaws stand (no tool goes there, as `off` below): an open counterbore's circle
      // reaching past the part's edge to the jaw read as a wall left at the jaws. Above them the ring is restored whole.
      if (seated.length) todo = union(todo, difference(difference(intersection(seated, left.at(z, levelTop)), keep), inside ? jaws : []));
      todo = opened(drilledOut.length ? difference(todo, drilledOut) : todo);
      // What the tool keeps off: the part, and below the jaw tops the jaws and the stop where the part above reaches over them.
      const over = () => inside && jaws.length > 0 && area(intersection(keep, pastJaws)) > 0.01;
      // A wall the moving jaw would leave across a pocket opening onto the face it holds: a spacer there instead
      // (the shop's, 15 mm), from this level on; it moves nothing, so it needs no other reason (a fixed jaw's or
      // the stop's would shift the part: not used).
      if (!spacerY && yAsked !== 0 && hold[1] + spacerYp + SPACER_Y <= VISE.opening && over() && area(intersection(intersection(todo, wallBand), atMovingJaw)) > 0.01) {
        spacerY = SPACER_Y;
        jaws = beside(0.1, 1);
        pastJaws = beside(-0.05, 0);
        wallBand = difference(jaws, beside(0, 1));
        setupNotes.push(`${SPACER_Y} MM ZWISCHENLAGE IN Y-`);
      }
      // Below the jaw tops of a later clamping the tools keep off the jaws and the stop wherever they cut (also out of
      // the part's outline, the stock out of their way).
      const offJ = over() || (inside && setups.length > 0 && jaws.length > 0) ? union(keep, jaws) : keep;
      // Where no tool may go is not left to cut (no smaller end mill would reach it either).
      if (offJ !== keep) {
        const wall = intersection(todo, wallBand);
        if (area(wall) > 0.01) mine.push({ z, above: levelTop, region: wall });
        todo = opened(difference(todo, jaws));
      }
      // The relief corners' posts (above): kept off like the part, so the rings, their links and the walls' finishing go round them.
      const post = posts.length ? postsAt(z) : [];
      const off = post.length ? union(offJ, post) : offJ;
      if (post.length) todo = opened(difference(todo, post));
      // The stock left on the walls to finish here (ALLOW, along them only): not cut now, kept off like the part.
      const walls = wallsAt(z, levelTop);
      const thin = input.partType === 'sealCage' ? thinParts(keep, THIN) : undefined;
      const zone = union([...(walls.length ? swept(walls, ALLOW + 0.5) : []), ...(thin && area(thin) > 0.5 ? offset(thin, ALLOW + 0.5) : [])]);
      // You (2026-12-03, "Try to do like the engineers sometimes"): asked for, the outline too, in aluminium and PC GF (not
      // POM, FH), where this clamping's rings go round the outside (the first, above the jaws): a band outside the part's
      // filled outline only (no pocket's or window's wall), as the largest mill goes round it (no notch it does not
      // enter, no corner tighter than it: those are a smaller mill's, roughed to size as before). The level's first mill
      // alone finishes it (lapZone on its work only): one lap, no rest mill called back for its end of it.
      const lapR = input.outlineLap && !setups.length && !inside && (mat === 'ALU' || mat === 'PCGF') && mills.length ? mills[0].diameter / 2 + ALLOW + 0.05 : 0;
      const outer = lapR ? offset(offset(filled(keep), lapR), -lapR) : [];
      const lapZone = outer.length ? union(zone, difference(offset(outer, ALLOW + 0.5), outer)) : zone;
      const strip = lapZone.length ? intersection(offset(keep, ALLOW), lapZone) : [];
      const resv = reservedTris.length ? reservedAt(z) : [];
      const offR = strip.length || resv.length ? union(union(off, strip), resv) : off;
      if (strip.length) todo = opened(difference(todo, strip));
      if (resv.length) todo = opened(difference(todo, resv));
      const level = { z, above: levelTop, todo, took: [] as { dia: number; gone: Region }[] };
      ground.push(level);
      // The largest end mill first. Then, on what it left (corners, narrow pockets), the smallest it needs (below).
      // Long enough from the stock's top, 2 mm to spare for the holder. A machine tool with no length typed
      // (0) never goes down: its holder could not be checked.
      // A later clamping (its outline made in the first): that, before even its main mill (the leftovers it has are often
      // only what a Ø3 reaches, all down the wall's corners). The first clamping too (you, 2026-12-02: "on any part that
      // has a shape that is exactly 90 degrees sharp, always do the milling in [...] any operation that has that side
      // up"): its main mill was often a Ø2, the biggest that fits, chasing the corner's slot level by level.
      {
        const early = forFace(todo, [], z, levelTop);
        if (area(early) > 0.05) todo = opened(difference(todo, early));
      }
      // You (2026-12-01, a notch's arc made by a bigger mill in the turned-over clamping, 0.2 mm left and then cut from
      // the side in steps): a later clamping's todo stops `skin` short of the part (the grid's own skin), and so short of
      // the drawn arcs a bigger mill leaves stock in. Where this level really cuts inside such an arc's circle, the band
      // along it is its work too, out to the arc (onArcs then has a mill of its radius take what the bigger ones leave).
      if (left.skin && todo.length) {
        // Its own band only: within the skin of the arc, in the angles it spans (not a neighbouring wall's).
        const near = union(arcsIn(z, levelTop).filter((a) => area(intersection(todo, sector(a, a.r + 0.01))) > 0.05).flatMap((a) => sector(a, a.r + 0.01, a.r - left.skin - 0.05)));
        if (near.length) {
          const band = difference(intersection(difference(left.at(z, levelTop), keep), intersection(near, offset(todo, left.skin + 0.05))), union([...strip, ...resv, ...post, ...drilledOut, ...(offJ !== keep ? jaws : [])]));
          if (area(band) > 0.005) todo = union(todo, band);
        }
      }
      let cands = mills.filter((m) => m.length >= Math.max(0, sb.hi[2]) - z + 2);
      let mainR = 0;
      // The last mill's radius: what it left along an arc tighter than it is what onArcs keeps (not any sliver in a round).
      let lastR = Infinity;
      for (let round = 0; round < 6 && cands.length && (area(todo) > 0.5 || (round > 0 && area(onArcs(todo, z, levelTop, lastR)) > 0.005)); round++) {
        // You (2026-11-30): what the main mill left only because the part stands over it (a tooth over a slot), where
        // nothing of the part is under it, is the turned-over clamping's: its bigger mills come at it from below, as the
        // engineers leave it. A small mill would only chase the tooth's shadow all the way down.
        if (round === 1 && (laterBelow || laterAcross.length)) {
          // The part itself over this level (keepAt's `above`: no hole kept solid, no lettering, no side stock), less
          // the facets' slivers (a cone's or a hole's, under 0.1 mm thick): only what really stands over it.
          // A level under the part's bottom (a through cut's) is measured at the part's lowest: the whole part is not over it.
          const zIn = Math.max(z, -H + 0.01);
          const over = teeth(offset(offset(difference(above, slice(P, zIn + 0.001)), -0.05), 0.05));
          const near = area(over) > 0.01 ? intersection(todo, offset(over, mainR + 0.5)) : [];
          let later = laterBelow && near.length ? difference(near, belowOf(zIn)) : [];
          // You (2026-12-01, the seal cage: "fix how the app makes it extend all the way down"): a flange under the
          // teeth, nothing from below reaches their shadow, and the rest mills ran beside it down to the flange. A
          // clamping still to come that comes along this level from outside takes it (nothing of the part this level
          // between it and there): its tools reach under the tooth, so this one's stop at it.
          if (laterAcross.length && near.length) {
            const part = slice(P, z);
            for (const piece of components(intersection(near, belowOf(zIn)))) {
              const e = extent(piece);
              const L = 1000;
              const reach = e && laterAcross.some(([dx, dy]) => area(intersection(rect(e.lo[0] + Math.min(0, dx) * L, e.lo[1] + Math.min(0, dy) * L, e.hi[0] + Math.max(0, dx) * L, e.hi[1] + Math.max(0, dy) * L), part)) < 0.01);
              if (reach) later = union(later, piece);
            }
          }
          later = union(later, forFace(todo, later, z, levelTop));
          // What the main mill left along a drawn arc tighter than it stays, however thin (onArcs).
          if (area(later) > 0.05) todo = union(opened(difference(todo, later)), onArcs(difference(todo, later), z, levelTop, mainR));
          if (area(todo) <= 0.5 && area(onArcs(todo, z, levelTop, mainR)) <= 0.005) break;
        }
        const all = area(todo);
        // `slot`: the candidate it is tried as (the planner's choice), when another tool cuts in its place (by hand, below).
        const attempt = (tool: CamTool, slot = tool) => {
          const cut = cutData(tool, 'pocket', mat, limits);
          // A closed ring under 1 mm round (a hole the tool's size, as milling() simplifies it) has nothing to ramp along:
          // it would go straight down a whole pass. Only where the material takes that (POM; FH, RESOPAL 2 mm): else a
          // smaller mill ramps round it.
          const plunged = plungesInto(tool, mat) && cut.ap <= plungeMm(mat);
          let rings = clearLevel(offR, todo, tool.diameter / 2, cut.ae, pocketsOnly).filter((g) => plunged || !g.closed || perimeter({ ...g, pts: simplify(g.pts, 0.005, true) }) >= 1);
          if (!rings.length) return null;
          // You (2026-12-03, a counterbore open at the part's edge): "it is enough for the mill to do the counter bore
          // directly without the need for another toolpath to finish it from the outside". A piece of a ring round the
          // outside that takes nothing the rings inside leave (only the mouth, already cut from inside) is not run.
          const inner = rings.filter((g) => !g.outside);
          if (inner.length && rings.some((g) => g.outside && !g.closed)) {
            const done = swept(inner, tool.diameter / 2);
            rings = rings.filter((g) => !g.outside || g.closed || area(difference(intersection(todo, swept([g], tool.diameter / 2)), done)) >= 0.05);
          }
          const gone = swept(rings, tool.diameter / 2);
          return { tool: slot, use: tool, rings, gone, share: area(intersection(todo, gone)) / all };
        };
        let pick: { tool: CamTool; use: CamTool; rings: Ring[]; gone: Region; share: number } | null = null;
        // This round's pick is the level's smallest mill (A053: one a clamping), not its main or a bulk one.
        let finisher = false;
        if (round === 0) {
          // The first: of the mills that clear about as much as the largest, the one that takes the most a minute,
          // not the largest (the study: the shop's POM Ø30 runs 1000 rpm, F500; its Ø20, which the engineers took, 4000, F1200).
          const rate = (t: CamTool) => {
            const c = cutData(t, 'pocket', mat, limits);
            return c.ap * c.ae * c.f;
          };
          let big: ReturnType<typeof attempt> = null;
          for (const tool of cands) if ((big = attempt(tool))) break;
          // Only a mill of the same kind (type, the shop's template or the machine's own, a roughing one): the shop's
          // own choices stand (the SFH 16 roughs aluminium, HAAS-1's T2 roughs), and a finishing template's data is no rate.
          const like = (t: CamTool) => !!big && t.type === big.tool.type && !!t.template === !!big.tool.template && !!t.inMachine === !!big.tool.inMachine && !finishOnly(t);
          if (big) for (const tool of cands.filter(like).sort((p, q) => rate(q) - rate(p))) {
            if (rate(tool) <= rate(big.tool)) break;
            const a = attempt(tool);
            if (a && a.share >= big.share - 0.05) {
              pick = a;
              break;
            }
          }
          pick ??= big;
          // You (2026-11-30, A060): of the Ø that won, the machine's own mill (the shortest that reaches: cands' order)
          // when it clears as much: the speed rule above compares mills of one kind, and a larger one not in the machine
          // led it to a 20 x 55 not in the machine over the machine's 20 x 65.
          if (pick && !pick.tool.inMachine) {
            const was = pick;
            const own = cands.find((t) => t.inMachine && t.type === was.tool.type && Math.abs(t.diameter - was.tool.diameter) < 0.01 && t.role !== 'finish');
            const a = own ? attempt(own) : null;
            if (a && a.share >= was.share - 0.05) pick = a;
          }
        } else if (!onlyRest.get(si)) {
          // As planned first: the largest mill that takes 80 % of what is left, else the one that takes most.
          for (const tool of cands) {
            const a = attempt(tool);
            if (!a) continue;
            if (!pick || a.share > pick.share + 0.02) pick = a;
            if (a.share >= 0.8) break;
          }
          finisher = true;
        } else {
          // You (2026-11-30, A053), planned again with one rest mill: after the main mill, straight to the smallest mill
          // this level needs, not every size in between (Ø8, then Ø3 roughing and finishing its own corners, not Ø6, Ø5 and
          // Ø3: each one a tool change). From the smallest up: the largest that leaves within 0.5 mm² of what the smallest
          // leaves (the slivers a mill of CORNER_R or less leaves in the model's sharp corners not counted, as below).
          const tries: { a: NonNullable<ReturnType<typeof attempt>>; left: number }[] = [];
          let least = Infinity;
          const only = onlyRest.get(si);
          const alone = cands.filter((m) => m.diameter === only);
          // The one rest mill of this clamping where it can cut this level (long enough, room for it), else as before.
          for (const list of [alone, [...cands].reverse()]) {
            for (const tool of list) {
              const a = attempt(tool);
              if (!a) continue;
              const raw = difference(todo, a.gone);
              const rest = opened(raw);
              // What it leaves along a drawn arc tighter than it counts whole (a mill that cannot follow it is no rest mill
              // for that level, however thin the sliver).
              const left = area(tool.diameter / 2 <= CORNER_R + 1e-6 ? pastCorners(rest, a.gone, tool.diameter / 2, keep, sparedAt(z, levelTop, offJ !== keep)) : rest) + (area(onArcs(raw, z, levelTop, tool.diameter / 2)) > 0.005 ? 1 : 0);
              if (left > least + 0.5) break;
              least = Math.min(least, left);
              tries.push({ a, left });
              // Of the one rest mill's Ø, the first that cuts it (the machine's, the shortest: A060), not the last.
              if (list === alone) break;
            }
            if (tries.length) break;
          }
          const enough = tries.filter((x) => x.left <= least + 0.5).map((x) => x.a);
          const small = enough.find((a) => worth.has(a.tool) || worth.has(put(a.tool))) ?? enough[enough.length - 1] ?? null;
          // Open ground left (more than 10 d² of the small mill's): a mill that takes 80 % of it first, the largest such,
          // as the shop clears a pocket before its corners (a Ø3 clearing a whole pocket is the slowest program there is).
          let bulk: ReturnType<typeof attempt> = null;
          if (small && all > 10 * small.tool.diameter ** 2)
            for (const tool of cands) {
              if (tool.diameter <= small.tool.diameter + 1e-6) break;
              const a = attempt(tool);
              if (a && a.share >= 0.8) {
                bulk = a;
                break;
              }
            }
          pick = bulk ?? small;
          finisher = !bulk;
        }
        if (!pick) break;
        // You (2026-12-03): "compensate for that diameter change by actually changing the toolpath to be wider or narrower
        // depending on the tool". Where the planner picks a mill another was put in the place of by hand, that one cuts
        // instead, its rings planned for its own radius and step-over on what is left here: a bigger one stays off the
        // walls and leaves what it cannot enter to the mills after it, a smaller one takes more rings. Where it is too
        // short or does not go in at all, the planner's own mill does this level (said: swapShort).
        if (put(pick.tool) !== pick.tool) {
          const a = put(pick.tool).length >= Math.max(0, sb.hi[2]) - z + 2 ? attempt(put(pick.tool), pick.tool) : null;
          if (a) pick = a;
        }
        // The tool that cuts it: from here on, its sizes.
        const used = pick.use;
        if (round === 0) mainR = used.diameter / 2;
        // Smaller tools only from here on (a bigger one cannot do better on what is left).
        cands = cands.filter((m) => m.diameter < Math.min(pick!.tool.diameter, used.diameter));
        // A tool not used yet in this setup must take enough to be worth its tool change.
        if (!worth.has(used) && pick.share * all < 0.5 && area(intersection(onArcs(todo, z, levelTop, lastR), pick.gone)) < 0.005) continue;
        worth.add(used);
        if (used === pick.tool && put(used) !== used) swapNote('swapShort', `${side.name}|${used.code}`, put(used).diameter);
        // (The one rest mill of a clamping is looked up among the candidates: by the picked one's Ø.)
        if (finisher) restDias.add(pick.tool.diameter);
        if (round > 0) restUsed.add(pick.tool.diameter);
        const r = used.diameter / 2;
        const pointOf = (g: Ring) => drilledHere.find((x) => x.done > z + 1e-6 && area(difference(swept([g], r), [circle(x.h.c, x.tool.diameter / 2 + 0.15)])) < 0.05);
        // Nor a ring that would cut nothing of this level's ground but a hole the mill of its Ø goes straight down
        // (plunges: that mill's work, after the levels).
        const seatsDown: Region = plunges.filter(({ h }) => h.bottom < z + 0.001 && h.top > z + 0.001).map(({ h }) => circle(h.c, h.r + 0.15));
        const rings = (bored.length ? pick.rings.filter((g) => area(difference(swept([g], r), bored)) > 0.05) : pick.rings)
          .filter((g) => !seatsDown.length || area(difference(intersection(todo, swept([g], r)), seatsDown)) > 0.05)
          // You: no end mill after a drill where nothing of the part is left to cut: a drill's point under the part's
          // bottom (a through hole drilled over a parallel, the stock under the part) is never cleaned.
          .filter((g) => z >= -H - 1e-6 || !pointOf(g))
          .map((g) => {
            // A ring that only cleans a drill's point: its passes start where the drill's full Ø ends (air above).
            const d = pointOf(g);
            return d ? { ...g, from: d.z + 0.3 * d.tool.diameter } : g;
          });
        if (rings.length) (perTool.get(used) ?? perTool.set(used, []).get(used)!).push({ z, above: levelTop, rings, keep: off, inside: pocketsOnly, thin, finish: area(strip) > 0.01, zone: round ? zone : lapZone });
        // A drill put in this mill's place by hand drills the round holes it makes: which ones (drillHoles, below). A
        // hole left to the mills at one of its levels, where this mill takes most of what is to cut in its circle (a
        // counterbore open at the part's edge too: its rings run out of its mouth).
        if (!live && rings.length && swaps.get(`${side.name}|${pick.tool.code}`)?.way === 'drill')
          for (const h of milled) {
            if (z > h.top - 1e-6 || levelTop < h.bottom + 1e-6) continue;
            const inHole = intersection(todo, [circle(h.c, h.r)]);
            if (area(inHole) < 0.05 || area(intersection(inHole, pick.gone)) < 0.5 * area(inHole)) continue;
            const at = `${side.name}|${pick.tool.code}`;
            (holesOf.get(at) ?? holesOf.set(at, new Set()).get(at)!).add(keyOf(h));
          }
        level.took.push({ dia: used.diameter, gone: pick.gone });
        const rest = difference(todo, pick.gone);
        todo = union(opened(rest), onArcs(rest, z, levelTop, used.diameter / 2));
        lastR = used.diameter / 2;
        if (used.diameter / 2 <= CORNER_R + 1e-6) {
          const past = pastCorners(todo, pick.gone, used.diameter / 2, keep, sparedAt(z, levelTop, offJ !== keep));
          const dropped = difference(todo, past);
          if (area(dropped) > 0.01) myCorners.push({ z, above: levelTop, region: dropped });
          todo = past;
        }
      }
      // What no end mill here could reach: listed once it adds up to more than slivers. Not, under the part's bottom, a
      // hole drilled through it (only its drill's point is left there, never cleaned: above).
      const rest = z < -H - 1e-6 && area(todo) > 0.5 ? difference(todo, drilledHere.filter((x) => x.z < -H).map((x) => circle(x.h.c, x.tool.diameter / 2 + 0.15))) : todo;
      if (area(rest) > 0.5) {
        // With nothing of the part under it and no clamping from the opposite side yet, it is that side's (farEnds). Only
        // what is seen through the grid's skin, as that clamping will see it: the first clamping's rest, at its true width,
        // can be too thin for a later one's grid, and is asked for here as before.
        const open = !left.skin || setups.some((st) => st.side === oppName) ? 0 : z < -H - 1e-6 ? area(rest) : area(difference(rest, belowOf(z)));
        far += open * (levelTop - z);
        if (open > 0.5) farDepth = Math.max(farDepth, -z);
        narrow += (area(rest) - open) * (levelTop - z);
        if (area(rest) - open > 0.5) narrowDepth = Math.max(narrowDepth, -z);
      }
    }
    const thinMill = (mm3: number, depth: number): Need => ({ category: 'fraise', diameter: mills.length ? Math.max(1, Math.floor(mills[mills.length - 1].diameter / 2)) : 6, minLength: Math.ceil(depth + 2), why: { key: 'narrow', mm3: Math.round(mm3) } });
    if (narrow > 5) needOnce(thinMill(narrow, narrowDepth));
    if (far > 0 && narrow + far > 5) farEnds.push({ side: oppName, need: thinMill(narrow + far, Math.max(narrowDepth, farDepth)) });
    // A053 (you, 2026-11-30): one rest mill a clamping, not one a level: planned again once with the smallest any level
    // needed (the operator prepares one tool, not three of sizes in between).
    // Where the smallest cannot cut every level the others come back for those: when that saves no tool, planned the
    // usual way again (0: none chosen), as the smallest one doing more of the work would only be slower.
    // Judged on every end mill the clamping uses (a rest mill saved is no gain if another takes its place on the levels).
    const millsUsed = new Set([...perTool.keys()].map((m) => m.diameter)).size;
    // You (2026-12-03, "ok", to "keep the one rest mill only where it costs no time": 76 min saved over the 27 parts):
    // nor when it mills longer than the usual plan did. Each plan's levels timed alike: their rings at the mill's feed, a
    // pass per depth of cut, a tool change a mill (the program's own links and lifts left out of both).
    const toolChange = (input.speeds ?? speedsFor(input.brand)).toolChange;
    const millSecs = [...perTool].reduce((t, [tool, works]) => {
      const c = cutData(tool, 'pocket', mat, limits);
      return t + toolChange + works.reduce((u, w) => u + Math.max(1, Math.ceil((w.above - w.z) / c.ap - 1e-6)) * w.rings.reduce((v, g) => v + perimeter(g), 0), 0) * (60 / c.f);
    }, 0);
    // (Not when planned with the tools put in by hand: the clamping's own plan stands by then, they only cut in it.)
    const again = live ? undefined : restUsed.size > 1 && !onlyRest.has(si) ? Math.min(...restDias) : onlyRest.get(si) && (millsUsed >= (restsBefore.get(si) ?? Infinity) || millSecs > (usualSecs.get(si) ?? Infinity)) ? 0 : undefined;
    if (again !== undefined) {
      if (!onlyRest.has(si)) {
        restsBefore.set(si, millsUsed);
        usualSecs.set(si, millSecs);
      }
      onlyRest.set(si, again);
      drilled.clear();
      was.drilled.forEach((v, k) => drilled.set(k, v));
      notes.length = was.notes;
      corners.length = was.corners; // planned again: they would be pushed twice
      return addSetup(si, fixed, cap, rest, false, listed);
    }
    // This try put away and the clamping planned again: with the tools put in by hand (toLive), or without one it could not use.
    const planAgain = (toLive: boolean) => {
      drilled.clear();
      was.drilled.forEach((v, k) => drilled.set(k, v));
      notes.length = was.notes;
      corners.length = was.corners;
      missing.length = listed;
      return addSetup(si, fixed, cap, rest, toLive, listed);
    };
    // You (2026-12-03): the clamping's own plan stands: now once more with the tools put in by hand for it. A drill put
    // in the place of a mill drills the round holes that mill made here (holesOf: holes, counterbores, bores it cut
    // inside), nothing else, what else the mill did still its own; it made no round hole here: said, nothing changed.
    if (!live) {
      const mine = [...swaps].filter(([at]) => at.startsWith(`${side.name}|`) && !swapOff.has(at));
      for (const [at, s] of mine) {
        if (s.way !== 'drill') continue;
        const found = holesOf.get(at);
        if (found) drillHoles.set(at, found);
        else {
          swapOff.set(at, 'swapNoHole');
          swapNote('swapNoHole', at, s.to.diameter);
        }
      }
      if (mine.some(([at]) => !swapOff.has(at))) return planAgain(true);
    }
    // One tool per Ø in a setup: the longest one needed does all the levels of that Ø (one tool
    // change instead of two; the levels stay top down).
    const byDia = new Map<number, CamTool[]>();
    for (const tool of perTool.keys()) (byDia.get(tool.diameter) ?? byDia.set(tool.diameter, []).get(tool.diameter)!).push(tool);
    // A mill put in by hand is its own tool, in its Ø's place among them, never joined with another of its Ø (it was asked for).
    const hand = new Set(mills.map(put).filter((m, i) => m !== mills[i]));
    for (const tool of hand.size ? [...new Set([...mills, ...hand])].sort((p, q) => q.diameter - p.diameter) : mills) {
      const same = !hand.size ? byDia.get(tool.diameter) : byDia.get(tool.diameter)?.filter((o) => (hand.has(tool) ? o === tool : !hand.has(o)));
      if (!same?.includes(tool) || same.some((o) => o.length > tool.length)) continue;
      const work = same.flatMap((o) => perTool.get(o)!).sort((p, q) => q.z - p.z);
      // What is still there when this Ø comes: each level's ground less what this Ø and the larger
      // ones took (highest level first). A ring under some of it starts from that level's top.
      const still = ground
        .map((g) => ({ ...g, rest: g.took.filter((t) => t.dia >= tool.diameter).reduce((rest, t) => difference(rest, t.gone), g.todo) }))
        .filter((g) => area(g.rest) > 0.05);
      const r = tool.diameter / 2;
      const upTo = (ring: Ring, z: number) => {
        const sw = swept([ring], r - 0.02);
        return still.find((g) => g.z > z + 1e-6 && area(intersection(sw, g.rest)) > 0.05)?.above ?? null;
      };
      // A ring run from a higher top (upTo) cut its way down there: what it swept is gone at those levels too (the
      // ring as cut, the tool's own sweep, never a wall's allowance), so a smaller mill is not sent up there for it.
      const raised = (ring: Ring, z: number, from: number) => {
        const gone = swept([ring], r - 0.01);
        for (const g of ground) if (g.z > z + 1e-6 && g.above <= from + 1e-6) g.took.push({ dia: tool.diameter, gone });
        // The 27-part study (2026-12-03: a Ø2 ran one slot from the stock's top again for every level under ground left over
        // it, an hour on one part): what this ring cut on its way down is gone for this mill's own next rings too.
        for (const g of still) if (g.z > z + 1e-6 && g.above <= from + 1e-6) g.rest = difference(g.rest, gone);
      };
      const purpose = ops.some((o) => o.kind === 'pocket') ? 'rest' : 'rough';
      // You (2026-12-03: "compare the operations sequencing [...] if you decide that an engineer solution is better,
      // then use it"): every spot drill and drill of a clamping before its first mill, the outline included (the
      // engineers: 40 of 47 clampings that drill and mill on the 27 parts, 132 of 166 in the library). The drill stands
      // in the solid block, never beside a thin free wall near the edge; the spot drill always meets the faced top;
      // the mill is called once. Before: the first mill's passes outside the part first, then the drills.
      ops.push(milling(tool, work, mat, limits, millTop, plane, left.at, purpose, upTo, raised, !input.holes?.legacy));
    }
    // You (2026-12-03): a hole whose drill was changed to an end mill by hand: milled by that mill alone, in an operation of
    // its own after the levels (what stands over the hole is cut by then), from where its material starts down to its
    // bottom (a through hole's as the levels go: half a mm under the part), the planner's own way into a hole.
    const holeWork = new Map<CamTool, Work[]>();
    for (const { h, tool, rings, keep } of milledBy) (holeWork.get(tool) ?? holeWork.set(tool, []).get(tool)!).push({ z: h.through ? -H - 0.5 : h.bottom, above: surface(h), rings, keep, inside: true });
    for (const [tool, work] of holeWork) ops.push(milling(tool, work, mat, limits, millTop, plane, left.at, ops.some((o) => o.kind === 'pocket') ? 'rest' : 'rough', undefined, undefined, !input.holes?.legacy));
    // You (2026-12-01: "the app can add the mill to flatten the bottom since the user can still just remove that
    // operation"): a plain flat-bottomed blind hole's drill point, flattened after its drill by the largest end mill under
    // its Ø that reaches its bottom, from where the drill's full Ø ends, in an operation of its own (removed alone, the
    // point stays). Apart from the levels: their one rest mill (A053) is never chosen for a small hole's point. None that
    // fits (a Ø1 hole): the point stays.
    const flats = new Map<CamTool, Work[]>();
    // The hole as drilled (a drill up to 0.1 under the model's Ø: its wall is left as the drill made it); never a pin's
    // (a press fit is not opened at its bottom).
    for (const d of drilledHere.filter((x) => x.flat && !x.pin && x.z > -H + 0.01)) {
      const D = d.tool.diameter;
      // You (2026-12-03: "do as you recommend", to "the flatten tool would then be the hole's own Ø when the shop has that
      // mill, else the largest under it"): on the drill of the hole's own Ø (HOLE_READ; never on one under it, whose
      // smaller hole no mill opens), in the materials that take it, the end mill of that Ø goes straight down at the
      // centre to the floor, nothing sideways (a smaller mill going round swept Ø2.536 in a Ø2.5 fit hole).
      const own = Math.abs(D - d.h.r * 2) <= HOLE_READ && (ONTO_HOLE.has(mat) || PLUNGES.has(mat)) ? plunger(D, d.z) : undefined;
      const slot = own ?? mills.find((m) => m.diameter < D - 0.1 && m.length >= Math.max(0, sb.hi[2]) - d.z + 2);
      if (!slot) continue;
      // The mill put in its place by hand, where that one goes into the hole and reaches its bottom.
      const tool = (own ? Math.abs(put(slot).diameter - D) <= HOLE_READ : put(slot).diameter < D - 0.1) && put(slot).length >= Math.max(0, sb.hi[2]) - d.z + 2 ? put(slot) : slot;
      const full = d.z + 0.3 * d.tool.diameter;
      // Everything round the hole as drilled is kept (keepAt keeps a drilled hole solid, and walks the levels top down only).
      const [cx, cy] = d.h.c;
      const keepHere = difference(rect(cx - D, cy - D, cx + D, cy + D), [circle(d.h.c, D / 2)]);
      const rings = own ? [downAt(d.h.c, full)] : clearLevel(keepHere, [circle(d.h.c, D / 2)], tool.diameter / 2, cutData(tool, 'pocket', mat, limits).ae, true).map((g) => ({ ...g, from: full }));
      if (rings.length) (flats.get(tool) ?? flats.set(tool, []).get(tool)!).push({ z: d.z, above: full, rings, keep: keepHere, inside: true });
    }
    for (const [tool, work] of flats) ops.push(milling(tool, work, mat, limits, millTop, plane, left.at, 'flatten', undefined, undefined, !input.holes?.legacy));
    // You (2026-12-03): the holes an end mill of their own Ø goes straight down into (plunges), each from where its
    // material starts to its seat (a pin plate's fit hole: through, half a mm under the part), after the levels' mills
    // and the flattening (a mill that does both keeps its two runs together). Never one whose pilot's operation was
    // removed: nothing is drilled there to go down.
    const down = new Map<CamTool, Work[]>();
    for (const { h, tool } of plunges.filter((x) => !undrilled.has(x.h))) (down.get(tool) ?? down.set(tool, []).get(tool)!).push({ z: h.through ? -H - 0.5 : h.bottom, above: surface(h), rings: [downAt(h.c)], keep: [], inside: true });
    for (const [tool, work] of down) ops.push(milling(tool, work, mat, limits, millTop, plane, left.at, ops.some((o) => o.kind === 'pocket') ? 'rest' : 'rough', undefined, undefined, !input.holes?.legacy));
    // 3b. The walls are finished from the side out of their roughing: one pass (shop rule: more cost
    // too much time); a top plate's or contour insert's pockets only. A seal cage's
    // walls, gently: semi-finish (0.05 left all round), finish, a spring pass (what the tool's bending
    // left). A high-feed mill's walls are finished by the plain mill of its Ø (the shop: SFH 16
    // roughs, SF 16 finishes), the machine's first.
    // Once per Ø (the outline and the inside are two operations of one mill).
    for (const op of ops.filter((o, i) => o.kind === 'pocket' && ops.findIndex((q) => q.kind === 'pocket' && q.tool.diameter === o.tool.diameter) === i)) {
      const roughed = (byDia.get(op.tool.diameter) ?? []).flatMap((o) => perTool.get(o)!).filter((w) => w.finish);
      if (!roughed.length) continue;
      const deepest = Math.min(...roughed.map((w) => w.z));
      // Never a tool the tool database keeps for roughing (item 14); one it gives finishing to first.
      const plain = op.tool.type === 'SFH' ? allMills.filter((m) => m.type === 'SF' && m.role !== 'rough' && Math.abs(m.diameter - op.tool.diameter) < 0.01 && m.length >= Math.max(0, sb.hi[2]) - deepest + 2) : [];
      // Of the shop's templates, the one with its usual finishing data: the SF 16's SCHLICHT at 1,200 mm/min
      // and 10 mm deep (90 % of its SF 16 finishing operations), not the one at 850 and 5.
      const fin = (m: CamTool) => m.template?.ops.filter((o) => o.kind === 'finish').reduce((b, o) => Math.max(b, o.feed * (o.ap ?? 0)), 0) ?? 0;
      const fin0 = plain.find((m) => m.role === 'finish') ?? plain.find((m) => m.inMachine && m.category === 'fraise finition') ?? plain.find((m) => m.inMachine && m.category !== 'fraise ebauche') ?? [...plain].sort((p, q) => fin(q) - fin(p)).find((m) => fin(m) > 0) ?? op.tool;
      // A mill put in the finishing one's place by hand finishes when it is of its Ø (the finishing rings lie along the
      // roughing's: another Ø's would not meet them).
      const tool = Math.abs(put(fin0).diameter - fin0.diameter) < 0.01 ? put(fin0) : fin0;
      const r = tool.diameter / 2;
      const work: Work[] = [];
      let thinAny = false;
      let lastFin: Ring[] = [];
      for (const w of roughed.sort((p, q) => q.z - p.z)) {
        const near = (g: Ring) => !!w.thin && area(w.thin) > 0.5 && area(intersection(swept([g], r + 0.5), w.thin)) > 0.01;
        const t = w.thin && area(w.thin) > 0.5 ? thickness(w.thin) : 0;
        // Only along the walls to finish (the tool's centre within its radius of them).
        const ring = (d: number) => wallRings(w.keep, w.rings, d, ALLOW, !!w.inside, offset(w.zone ?? [], d + 0.1)).map((g) => (near(g) ? ((thinAny = true), { ...g, thin: t }) : g));
        const fin = ring(r);
        // You (2026-12-03, the trial: "Do as you recommend"): asked for one ring, a seal cage gets the finish alone.
        const rings = input.partType !== 'sealCage' || input.oneRing ? fin : [...ring(r + 0.05), ...fin, ...fin.map((g) => ({ ...g }))];
        if (!rings.length) continue;
        // A straight wall (the level just above finished by this tool on the very same path): one
        // run from the wall's top in the finish's own depth per pass, no step at each level.
        const prev = work[work.length - 1];
        const [a, b] = [swept(lastFin, r), swept(fin, r)];
        const straight = prev && Math.abs(prev.z - w.above) < 1e-6 && fin.length === lastFin.length && area(difference(a, b)) + area(difference(b, a)) < 0.01;
        work[straight ? work.length - 1 : work.length] = { z: w.z, above: straight ? prev.above : w.above, rings, keep: w.keep, done: w.rings };
        lastFin = fin;
      }
      if (work.length) ops.push(milling(tool, work, mat, limits, millTop, plane, left.at, thinAny ? 'thinWalls' : input.partType === 'sealCage' ? 'finish' : 'contour', undefined, undefined, !input.holes?.legacy));
    }
    // 4. Chamfers on the edges facing up, with the 90° graver.
    let sloped: number[] | undefined;
    // 4b. You (2026-11-27): a flat slope this clamping sees from above, a ball end mill's from the top (never a clamping on
    // the side cutting it as a wall). A STEP model's only (its exact faces), above the jaws, never one cut before. Never a
    // chamfer corner no tool makes as drawn (you, 2026-12-02: no ball end mill where an end mill and the graver do).
    if (exact) {
      const done = new Set([...setups.flatMap((x) => x.sloped ?? []), ...modelCorners(input).flatMap((c) => c.faces)]);
      const found = slopesOf(P, exact, edges).filter((x) => x.lo > jawLimit + 1 && !done.has(x.id));
      if (found.length) {
        const low = Math.min(...found.map((x) => x.lo));
        const ball = usable(tools, ['KF']).find((b) => b.length >= stockTop - low + 2);
        // Aluminium (the owner): no ball end mill asked for; one an admin adds to the tool database is used.
        if (!ball) {
          if (FAMILY[mat as CamMaterial] !== 'ALU') needOnce({ category: 'fraise boule', diameter: 6, minLength: Math.ceil(stockTop - low + 2), why: { key: 'slope', count: found.length } });
        } else {
          ops.push(ballFinish(ball, found, P, mat, limits, plane, maxAp));
          sloped = found.map((x) => x.id);
        }
      }
    }
    // 4c. Phase 3: a STEP model's round 3D shapes this clamping faces (a ball's recess, a dome, a cone pin), by a ball
    // end mill: the recess roughed and finished in levels round its centre (one plunge when the ball is its size), a dome
    // or a cone finished round its axis down to its foot (the end mills' levels left it in steps). Above the jaws, once.
    let balled: number[] | undefined;
    if (shapes) {
      const doneBall = new Set(setups.flatMap((x) => x.balled ?? []));
      // Shapes are in the model's own frame; the planner's model is centred on its box (c0).
      const toFrame = (p: Vec): Vec => apply(R, [p[0] + c0[0], p[1] + c0[1], p[2] + c0[2]]).map((v, k) => v + t[k]) as Vec;
      type BallItem = { i: number; kind: 'sphere' | 'dome' | 'cone'; c: Vec; R: number; r2?: number; top: number; low: number; room: number };
      // How far from a dome's or a cone's axis the ball may go: to the nearest of the part over its foot (a wall, another
      // boss) that is not the shape itself. A recess is open over itself: no limit.
      const roomOf = (sh: (typeof shapes)[number], c: Vec, low: number) => {
        const own = new Set(sh.faces);
        let room = Infinity;
        for (let q = 0; q < P.length / 9; q++) {
          if (own.has(input.faces![q]) || Math.max(P[q * 9 + 2], P[q * 9 + 5], P[q * 9 + 8]) <= low + 0.01) continue;
          room = Math.min(room, distToTri2(c, P, q));
        }
        return room;
      };
      const items = shapes.flatMap((sh, i): BallItem[] => {
        if (kept.includes(i)) return [];
        if (doneBall.has(i) || sh.from[0] !== side.name || !['sphere', 'dome', 'cone'].includes(sh.kind) || sh.d === undefined) return [];
        const b = sh.box ? [0, 1, 2, 3, 4, 5, 6, 7].map((q) => toFrame([0, 1, 2].map((k) => sh.box![(q >> k) & 1 ? k + 3 : k]) as Vec)) : [];
        const lo = b.length ? [0, 1, 2].map((k) => Math.min(...b.map((p) => p[k]))) : [];
        const hi = b.length ? [0, 1, 2].map((k) => Math.max(...b.map((p) => p[k]))) : [];
        if (sh.kind === 'sphere' && sh.on) {
          const c = toFrame(sh.on);
          return [{ i, kind: 'sphere' as const, c, R: sh.d / 2, top: c[2] - sh.d / 2 + (sh.depth ?? sh.d / 2), low: c[2] - sh.d / 2, room: Infinity }];
        }
        if (!b.length) return [];
        const c: Vec = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2] - sh.d / 2];
        const room = roomOf(sh, c, lo[2]);
        return sh.kind === 'dome' ? [{ i, kind: 'dome' as const, c, R: sh.d / 2, top: hi[2], low: lo[2], room }] : [{ i, kind: 'cone' as const, c, R: sh.d / 2, r2: (sh.d2 ?? 0) / 2, top: hi[2], low: lo[2], room }];
      }).filter((x) => x.low > jawLimit + 1);
      if (items.length) {
        const low = Math.min(...items.map((x) => x.low));
        const balls = usable(tools, ['KF']).filter((b) => b.length >= stockTop - low + 2).sort((p, q) => q.diameter - p.diameter);
        // A recess: the largest ball no larger than it (none: left, named). A dome or a cone: the largest ball whose widest
        // pass (the 0.3 mm one) stays 0.1 mm clear of what stands round it; none: the smallest, as far down as it goes
        // clear, the rest left (the owner, 2026-11-28: in a tight pocket, what the ball can do; the check names the rest).
        const pick = (x: BallItem) => (x.kind === 'sphere' ? balls.find((b) => b.diameter / 2 <= x.R + 0.02) : balls.find((b) => x.R + b.diameter + 0.4 <= x.room) ?? balls[balls.length - 1]);
        // Aluminium (the owner): no ball end mill asked for; one an admin adds to the tool database is used.
        if (!balls.length && FAMILY[mat as CamMaterial] !== 'ALU') needOnce({ category: 'fraise boule', diameter: 6, minLength: Math.ceil(stockTop - low + 2), why: { key: 'slope', count: items.length } });
        // One operation a ball, the largest first.
        for (const ball of balls) {
          const mine = items.filter((x) => pick(x) === ball);
          if (!mine.length) continue;
          ops.push(ballShapes(ball, mine, mat, limits, plane));
          balled = [...(balled ?? []), ...mine.map((x) => x.i)];
        }
      }
    }
    // H5 (you): a STEP model's rounded edges, each loop rounded all round, by a corner-rounding mill of their radius
    // (the shop's UDM): after the walls, before the chamfers. None of that radius: asked for, the end mills' levels left.
    let rounded: number[] | undefined;
    const roundTris = new Set<number>();
    // The part's rounds standing upright in clamping 1 (the outline's arcs, a slot's round end): its contour makes them as
    // drawn (you, 2026-12-02: "an outside arc that could be done in the first operation with the contouring"), never a
    // corner-rounding mill's or a ball's again in a clamping they lie flat in.
    const firstAxis = SIDES[chosen[0]].d;
    const flatHere = (e: ExactFace) => !(e.kind === 'cylinder' && Math.abs(dotv(e.n, firstAxis)) > 0.999);
    if (exact) {
      const doneR = new Set(setups.flatMap((x) => x.rounded ?? []));
      const udms = usable(tools, ['UDM']);
      const byTool = new Map<CamTool, { z: number; top: number; pts: P2[] }[]>();
      for (const g of roundedLoops(P, exact.filter(flatHere), R, t, doneR)) {
        const zTip = g.top - g.r;
        // Every facet of its band (the rounds and the blends at its corners) is a round's, made or not: never a chamfer
        // for the graver (it ran round a round when no corner-rounding mill was there: hunt R2B-7), a stretch rounded on
        // part of a loop's too (it chamfered a flange's rounded corners under a box standing on it: you, 2026-12-04).
        const mark = (band: Region) => {
          for (let k = 0; k * 9 < P.length; k++) {
            const z = (P[k * 9 + 2] + P[k * 9 + 5] + P[k * 9 + 8]) / 3;
            if (z >= zTip - 0.01 && z <= g.top + 0.01 && inside(band, [(P[k * 9] + P[k * 9 + 3] + P[k * 9 + 6]) / 3, (P[k * 9 + 1] + P[k * 9 + 4] + P[k * 9 + 7]) / 3]) !== 0) roundTris.add(k);
          }
          return band;
        };
        const bands = g.loops.map((l) => {
          const own: Region = Math.sign(signedArea(l.wall)) > 0 ? [l.wall] : [[...l.wall].reverse()];
          return mark(Math.sign(signedArea(l.wall)) > 0 ? difference(offset(own, 0.05), offset(own, -(g.r + 0.05))) : difference(offset(own, g.r + 0.05), offset(own, -0.05)));
        });
        const runBands = g.runs.map((run) => mark(union(run.map((p) => circle(p, g.r + 0.05)))));
        // A loop no corner-rounding mill makes here is left sharp on purpose, as the inside corners at a mill's radius
        // are: no clamping more steps it off from the sides (two did once the graver no longer ran round it: hunt R3A),
        // and the shapes list names it (roundNotes).
        const made = new Set<number>();
        const madeRuns: P2[][] = [];
        // A stretch rounded on part of a loop, the same (A054: never a clamping more for it): the band within its radius.
        const leave = () => {
          g.loops.forEach((_, j) => made.has(j) || corners.push({ R, t, z: zTip - 0.05, above: g.top + 0.05, region: bands[j] }));
          g.runs.forEach((run, j) => madeRuns.includes(run) || corners.push({ R, t, z: zTip - 0.05, above: g.top + 0.05, region: runBands[j] }));
        };
        const tool = udms.find((u) => Math.abs((roundingOf(u) ?? 0) - g.r) < 0.01 && u.length >= stockTop - zTip + 2);
        if (!tool) {
          needOnce({ category: 'fraise rayon', diameter: Math.round(2 * g.r + 6), minLength: Math.ceil(stockTop - zTip + 2), why: { key: 'round', r: Math.round(g.r * 100) / 100, count: g.faces.length } });
          leave();
          continue;
        }
        const rho = tool.diameter / 2 - g.r;
        if (zTip < jawLimit + 0.5 || rho < 0.5) {
          leave();
          continue;
        }
        // Clear of the part: the tip at its level, the body over the edge's top.
        const atTip = offset(slice(P, zTip + 0.02), rho - 0.03);
        let over: Region = [];
        for (let z = g.top + 0.05; z <= Math.max(g.top + 0.05, 0); z += 0.5) over = union(over, slice(P, z));
        const body = over.length ? offset(over, tool.diameter / 2 - 0.03) : [];
        const grown = offset(slice(P, zTip - 0.05), rho);
        for (const [j, l] of g.loops.entries()) {
          // Its path: the grown loop nearest it (as far as the tip's radius), the same way round.
          const sign = Math.sign(signedArea(l.wall));
          const q = grown
            .filter((x) => Math.sign(signedArea(x)) === sign)
            .map((x) => ({ x, d: Math.min(...x.map((p) => Math.hypot(p[0] - l.wall[0][0], p[1] - l.wall[0][1]))) }))
            .sort((a, b) => a.d - b.d)[0];
          if (!q || Math.abs(q.d - rho) > 0.05) continue;
          if (q.x.some((p) => inside(atTip, p) !== 0 || (body.length && inside(body, p) !== 0))) continue;
          // A shape ignored or moved to a clamping still to come keeps its room as stock here: its rim is not rounded
          // (the mill plunged 2 mm into the solid stock of an ignored pocket: hunt R2B-2).
          const keptHere = keptAt?.(zTip);
          if (keptHere?.length && q.x.some((p) => inside(keptHere, p) !== 0)) continue;
          // Climb: the material on its right, the loop reversed; from the middle of its longest side.
          const pts = [...q.x].reverse();
          const longest = pts.map((p, i) => ({ i, L: Math.hypot(pts[(i + 1) % pts.length][0] - p[0], pts[(i + 1) % pts.length][1] - p[1]) })).sort((a, b) => b.L - a.L)[0].i;
          const a = pts[longest];
          const b = pts[(longest + 1) % pts.length];
          const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const ring = [mid, ...pts.slice(longest + 1), ...pts.slice(0, longest + 1), mid];
          (byTool.get(tool) ?? byTool.set(tool, []).get(tool)!).push({ z: zTip, top: g.top, pts: ring });
          made.add(j);
        }
        // You (2026-11-30, A054: the corner-radius mill, not a clamping more to cut it as a wall): an edge rounded along
        // part of the wall only, the mill along that stretch its tip's radius off the wall, on straight past its ends by
        // its radius and a mm, where its profile (the tip's radius at the tip, the body's at the edge's top) touches nothing
        // the model keeps at any height between (past an outside corner, the air; never along an edge left sharp).
        const profile = (h: number) => rho + g.r - Math.sqrt(Math.max(0, g.r * g.r - (h - zTip) ** 2));
        const levels = [0, 0.25, 0.5, 0.75, 1].map((k) => zTip + 0.02 + k * (g.r - 0.04));
        const cuts = levels.map((h) => ({ h, part: slice(P, h) }));
        const clear = (pts: P2[]) => cuts.every(({ h, part }) => area(intersection(union(pts.map((p) => circle(p, profile(h) - 0.03))), part)) < 0.01) && !(body.length && pts.some((p) => inside(body, p) !== 0));
        for (const run of g.runs) {
          // The wall's outward side is on the right of the run (the material on its left).
          const off = run.map((p, i) => {
            const a = run[Math.max(0, i - 1)];
            const b = run[Math.min(run.length - 1, i + 1)];
            const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
            return [p[0] + ((b[1] - a[1]) / L) * rho, p[1] - ((b[0] - a[0]) / L) * rho] as P2;
          });
          const ext = (p: P2, q: P2): P2[] => {
            const L = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
            const far = tool.diameter / 2 + 1;
            return Array.from({ length: Math.ceil(far / 0.5) }, (_, k) => [p[0] + ((p[0] - q[0]) / L) * (k + 1) * 0.5, p[1] + ((p[1] - q[1]) / L) * (k + 1) * 0.5] as P2);
          };
          const before = ext(off[0], off[1]).reverse();
          const after = ext(off[off.length - 1], off[off.length - 2]);
          // Nor stock kept for a shape ignored or still to come (hunt R2B-2), the whole body clear of it on the way past.
          const keptHere = keptAt?.(zTip);
          const path = [...before, ...off, ...after];
          if (!clear(path) || (keptHere?.length && area(intersection(union(path.map((p) => circle(p, tool.diameter / 2))), keptHere)) > 0.01)) continue;
          // Climb: the material on its right, so the run backwards.
          (byTool.get(tool) ?? byTool.set(tool, []).get(tool)!).push({ z: zTip, top: g.top, pts: [...path].reverse() });
          madeRuns.push(run);
        }
        // A stretch made: its faces (within the radius of its wall), made.
        if (madeRuns.length) {
          const near = (c: P2) => madeRuns.some((run) => run.some((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) <= g.r + 1));
          rounded = [
            ...(rounded ?? []),
            ...g.faces.filter((id) => {
              const k = exact.find((e) => e.id === id)?.tris[0];
              return k !== undefined && near([(P[k * 9] + P[k * 9 + 3] + P[k * 9 + 6]) / 3, (P[k * 9 + 1] + P[k * 9 + 4] + P[k * 9 + 7]) / 3]);
            }),
          ];
        }
        // Done: the faces of the loops made (a face in no band: when they all are), so roundNotes names the rest.
        if (made.size) {
          const loopOf = (id: number) => {
            const k = exact.find((e) => e.id === id)?.tris[0];
            if (k === undefined) return -1;
            const c: P2 = [(P[k * 9] + P[k * 9 + 3] + P[k * 9 + 6]) / 3, (P[k * 9 + 1] + P[k * 9 + 4] + P[k * 9 + 7]) / 3];
            return bands.findIndex((b) => inside(b, c) !== 0);
          };
          rounded = [...(rounded ?? []), ...g.faces.filter((id) => { const j = loopOf(id); return j < 0 ? made.size === g.loops.length : made.has(j); })];
        }
        leave();
      }
      for (const [tool, paths] of byTool) ops.push(rounding(tool, paths, mat, limits, plane));
    }
    // 4d. You (2026-11-30, A054): a round facing up in this clamping no corner-rounding mill takes, by a ball end mill from the
    // top as a flat slope is: the end mills' levels leave it in steps, and a clamping more only to cut it as a wall is what
    // the shop would not do. Not in aluminium, brass or PC GF (A049). Only one too big for a corner-rounding mill (you,
    // 2026-12-02: "ball end mill should be only used for very extreme parts"): an edge rounded up to ROUND_MAX is the
    // corner-rounding mill's (asked for when the shop has none of its radius, left sharp meanwhile), never the ball's.
    if (exact && FAMILY[mat as CamMaterial] !== 'ALU') {
      const done = new Set([...setups.flatMap((x) => [...(x.sloped ?? []), ...(x.rounded ?? [])]), ...(rounded ?? [])]);
      const edgesUp = roundsOf(P, exact.filter(flatHere), edges).filter((x) => !done.has(x.id) && x.round!.R > ROUND_MAX + 0.01);
      if (edgesUp.length) {
        const low = Math.min(...edgesUp.map((x) => x.lo));
        // A ball no bigger than the edges' radius (a larger one reaches on down beside the part, toward the jaws), the
        // largest of those; else the smallest there is.
        const balls = usable(tools, ['KF']).filter((b) => b.length >= stockTop - low + 2);
        const R = Math.min(...edgesUp.map((x) => x.round!.R));
        const ball = balls.find((b) => b.diameter / 2 <= R + 1e-6) ?? balls[balls.length - 1];
        // Its bottom a mm over the jaws' tops at the least (the passes lower are left to the end mills' levels).
        const found = ball ? edgesUp.flatMap((x) => roundFor(x, ball.diameter / 2, jawLimit + 1) ?? []) : edgesUp;
        if (!ball) needOnce({ category: 'fraise boule', diameter: 6, minLength: Math.ceil(stockTop - low + 2), why: { key: 'slope', count: edgesUp.length } });
        else if (found.length) {
          ops.push(ballFinish(ball, found, P, mat, limits, plane, maxAp));
          sloped = [...(sloped ?? []), ...found.map((x) => x.id)];
        }
      }
    }
    // You (Beta 2): a chamfer is cut once. A 45° face is a chamfer from two sides; one a clamping before cut is done.
    const cutBefore = new Set(setups.flatMap((x) => x.chamfered ?? []));
    const keptTris = new Set(kept.flatMap((i) => shapeTrisOf(input)?.[i] ?? []));
    const fresh = f.chamfers.filter((c) => c.tris.some((k) => !cutBefore.has(k)) && !c.tris.every((k) => keptTris.has(k) || roundTris.has(k)));
    let chamfered: number[] | undefined;
    // The owner (2026-11-28): a countersink of another angle than 90° is made with the 90° tool, to its Ø at the face.
    // A STEP model's, this clamping facing it, once: the graver round the hole as for a 90° one (its tip 0.3 under, 0.3
    // in), the difference to the model's cone accepted (left or cut) by the check.
    let sunk: number[] | undefined;
    const sinks: { i: number; c: P2; d: number; dh: number; top: number; deep: number }[] = [];
    if (shapes && exact) {
      const done = new Set(setups.flatMap((x) => x.sunk ?? []));
      const byId = new Map(exact.map((e) => [e.id, e]));
      shapes.forEach((sh, i) => {
        if (sh.kind !== 'countersink' || Math.abs((sh.angle ?? 90) - 90) <= 1 || done.has(i) || kept.includes(i) || sh.from[0] !== side.name || sh.d === undefined) return;
        const cone = byId.get(sh.faces[0]);
        const hole = shapes.find((x) => (x.kind === 'hole' || x.kind === 'bore') && x.axis === sh.axis && x.at && sh.at && Math.hypot(x.at[0] - sh.at[0], x.at[1] - sh.at[1]) < 0.01);
        if (!cone || !hole?.d) return;
        const zs = cone.tris.flatMap((q) => [P[q * 9 + 2], P[q * 9 + 5], P[q * 9 + 8]]);
        const c = apply(R, cone.at);
        const deep = Math.max((sh.d - hole.d) / 2, (sh.d - hole.d) / 2 / Math.tan((((sh.angle ?? 90) / 2) * Math.PI) / 180));
        sinks.push({ i, c: [c[0] + t[0], c[1] + t[1]], d: sh.d, dh: hole.d, top: Math.max(...zs), deep });
      });
    }
    if (fresh.length || sinks.length) {
      // Only the chamfers the graver reaches with its holder above the stock's top.
      const reachable = fresh.filter((c) => !graver || graver.length >= stockTop - (c.lo - top - 0.3) + 2);
      const bands = reachable.map((c) => ({ lo: c.lo - top, hi: c.hi - top }));
      // You (2026-12-02, the graver running inside half holes and over edges a clamping before chamfered): each band only
      // where its own chamfer faces lie, those not cut before (a band's height alone takes every face that slopes there).
      const own = reachable.map((c) => footprint(P, c.tris.filter((k) => !cutBefore.has(k)), 0.05));
      // And the graver's tip only on the side each chamfer faces (never in a hole beside the bevel's foot).
      const tipIn = reachable.map((c) => tipSide(P, c.tris.filter((k) => !cutBefore.has(k)), input.faces));
      const first = graver ? chamferPaths(P, bands, graver.diameter / 2, jawLimit, own, stockTop + 2 - graver.length, tipIn) : { paths: [], missed: [] };
      const paths = first.paths;
      // The countersinks its cone takes (no wider than it), above the jaws.
      const takes = graver ? sinks.filter((k) => (k.d - k.dh) / 2 + 0.3 <= graver.diameter / 2 && k.top - k.deep > jawLimit && graver.length >= stockTop - (k.top - k.deep - 0.3) + 2) : [];
      for (const k of takes) {
        const z = k.top - (k.d - k.dh) / 2 - 0.3;
        const rho = k.dh / 2 - 0.3;
        const m = Math.max(24, Math.ceil((2 * Math.PI) / (2 * Math.acos(Math.max(-1, 1 - 0.005 / Math.max(rho, 0.01))))));
        paths.push({ z, top: k.top, pts: Array.from({ length: m + 1 }, (_, q) => [k.c[0] + rho * Math.cos((2 * Math.PI * q) / m), k.c[1] + rho * Math.sin((2 * Math.PI * q) / m)] as P2) });
        corners.push({ R, t, z: k.top - k.deep - 0.3, above: k.top + 0.3, region: [circle(k.c, k.d / 2 + 0.3)], cut: true });
      }
      if (!graver) needOnce({ category: 'chanfrein', diameter: 4, minLength: 25, why: { key: 'chamfer', count: fresh.length + sinks.length } });
      else if (paths.length) {
        ops.push(chamfering(graver, paths, mat, limits, plane));
        chamfered = cutTris(P, reachable.flatMap((c) => c.tris), paths, graver.diameter / 2 + 0.5);
        if (takes.length) sunk = takes.map((k) => k.i);
      }
      // You (2026-12-01): what that graver cannot reach without touching more than the chamfer (its cone too wide by a
      // step beside it), the shop's next smaller one where it can, long enough for its deepest tip.
      let missed = first.missed;
      // (Never the graver another was put in the place of by hand: it is out of this clamping.)
      for (const g of graver ? usable(tools, ['ST']).filter((x) => x.diameter < graver.diameter - 0.01 && (x.template?.shape === 'G45' || !x.template) && put(x) === x) : []) {
        const ok = bands.map((b, i) => area(missed[i] ?? []) >= 0.25 && g.length >= stockTop - (b.lo - 0.3) + 2);
        if (!ok.some(Boolean)) continue;
        const more = chamferPaths(P, bands, g.diameter / 2, jawLimit, missed.map((m, i) => (ok[i] ? m : [])), stockTop + 2 - g.length, tipIn);
        if (more.paths.length) {
          ops.push({ ...chamfering(g, more.paths, mat, limits, plane), spare: true });
          chamfered = [...(chamfered ?? []), ...cutTris(P, reachable.filter((_, i) => ok[i]).flatMap((c) => c.tris), more.paths, g.diameter / 2 + 0.5)];
        }
        missed = more.missed.map((m, i) => (ok[i] ? m : missed[i]));
      }
    }
    // 5. The model's lettering on the faces this clamping looks at: the graver along its grooves (engraving()).
    const zones: Zone[] = [];
    if (lettering.length && graver) {
      const op = engraving(graver, lettering, mat, limits, plane);
      if (op) ops.push(op);
      zones.push({ kind: 'engraving', loops: union(lettering.flatMap((g) => g.region)), lo: Math.min(...lettering.map((g) => g.top - g.depth)), hi: Math.max(...lettering.map((g) => g.top)) });
    } else if (lettering.length) needOnce({ category: 'chanfrein', diameter: 4, minLength: 25, why: { key: 'chamfer', count: lettering.length } });
    // The operator's typed text on a face this clamping looks at (you, A055): its strokes at its depth, where the face is
    // flat under the whole text and nothing of the part stands over it; else said (textOff), never cut elsewhere.
    for (const [ti, tx] of (input.texts ?? []).entries()) {
      if (tx.side !== side.name) continue;
      // From the page, checked here too: what the fonts have, sizes a graver cuts.
      const sane = textOk(tx.text) && FONTS.includes(tx.font) && tx.height >= 0.5 && tx.height <= 50 && tx.depth >= 0.02 && tx.depth <= 1.5 && tx.at.length === 3 && tx.at.every(Number.isFinite);
      const toSetup = (p: readonly number[]) => apply(R, p.map((v, k) => v + c0[k]) as Vec).map((v, k) => v + t[k]);
      const cz = sane ? toSetup(tx.at)[2] : 0;
      const lines = sane ? faceText(tx, side.d).map((st) => st.map((p) => toSetup(p).slice(0, 2) as P2)) : [];
      const band = swept(lines.map((pts) => ({ pts, closed: false, outside: false })), tx.depth + 0.1);
      const flat = area(difference(band, slice(P, cz - 0.02))) < 0.01 && [cz + 0.05, ...Array.from({ length: Math.max(0, Math.ceil(-cz / 0.5)) }, (_, i) => -i * 0.5)].filter((z) => z > cz).every((z) => area(intersection(band, slice(P, z))) < 0.01) && graverClear(band, cz, cz - tx.depth);
      if (!lines.length || !flat || !graver) {
        notes.push({ key: 'textOff', side: side.name, index: ti + 1 });
        if (!graver) needOnce({ category: 'chanfrein', diameter: 4, minLength: 25, why: { key: 'chamfer', count: 1 } });
        continue;
      }
      ops.push(textOp(graver, lines, cz, tx.depth, mat, limits, plane));
      zones.push({ kind: 'engraving', loops: band, lo: cz - tx.depth, hi: cz });
    }
    // 6. No deburring pass (the shop's ENTGRATEN round every sharp top edge): you (Beta 2), no chamfer where the model
    // has none. You (2026-12-03, "Try to do like the engineers sometimes"): asked for (deburr), a clamping that mills ends
    // with it as the engineers' do (64 of 72: not one that only drills, nor a third or later one of one or two mills):
    // this clamping's graver straight on from its chamfers (one visit), else the smallest 90° one, the machine's first
    // (the shop's Ø4), its tip over the jaws and its holder over the stock (as graverClear).
    if (input.deburr && new Set(ops.filter((o) => o.kind === 'face' || o.kind === 'pocket' || o.kind === 'finish').map((o) => o.tool)).size > (setups.length < 2 ? 0 : 2)) {
      const small = usable(tools, ['ST']).filter((g) => g.template?.shape === 'G45' || !g.template).sort((a, b) => Number(b.inMachine) - Number(a.inMachine) || a.diameter - b.diameter)[0];
      const tool = graver && ops.some((o) => o.tool === graver) ? graver : small && put(small);
      // Not round what stands solid here where the model is open: a shape kept for later, lettering, a hole this clamping
      // does not drill (another's, its drilling removed, a tool put in by hand of another Ø).
      const solid = union([...(keptAt?.(-0.01) ?? []), ...engraved(-0.01), ...keepHoles.filter((h) => h.top > -0.02 && (undrilled.has(h) || otherSide.has(h) || handHoles.has(h))).map((h) => circle(h.c, h.r))]);
      const paths = -DEBURR.depth >= jawTop + 0.6 ? deburrPaths(P, (tool?.diameter ?? 4) / 2, input.sideStock ?? 0, solid) : [];
      if (!tool && paths.length) needOnce({ category: 'chanfrein', diameter: 4, minLength: 25, why: { key: 'chamfer', count: paths.length } });
      else if (tool && paths.length && tool.length >= stockTop + DEBURR.depth + 2) {
        const last = ops.map((o) => o.tool).lastIndexOf(tool);
        ops.splice(last < 0 ? ops.length : last + 1, 0, chamfering(tool, paths, mat, limits, plane, 'ENTGRATEN'));
      }
    }
    // Where precision matters: the contour a top plate or contour insert takes its part in (the
    // pockets' walls, not round holes), a seal cage's thin walls.
    if (precise && (input.partType === 'topPlate' || input.partType === 'contourInsert')) {
      const inner = slice(P, -0.05).filter((l) => {
        const a = -area([l]);
        const perim = l.reduce((t, p, i) => t + Math.hypot(p[0] - l[(i + 1) % l.length][0], p[1] - l[(i + 1) % l.length][1]), 0);
        // A hole (clockwise) that is not round (a circle's 4πA/L² is 1).
        return a > 10 && (4 * Math.PI * a) / (perim * perim) < 0.95;
      });
      if (inner.length) zones.push({ kind: 'contour', loops: inner, lo: -H, hi: 0 });
    }
    if (input.partType === 'sealCage') {
      const thinLevels = [...perTool.values()].flat().filter((w) => w.thin && area(w.thin) > 0.5);
      if (thinLevels.length) zones.push({ kind: 'thinWall', loops: union(thinLevels.flatMap((w) => w.thin!)), lo: Math.min(...thinLevels.map((w) => w.z)), hi: Math.max(...thinLevels.map((w) => w.above)) });
    }
    // Less the rounded loops the corner-rounding mill finished (their facets counted as 3D surface), and the drawn points
    // of the model's holes: a point is the drill's own shape, seen from the hole's side and half of it from the sides
    // across (two Ø6 points said 63 mm² of "3D surface" more).
    let freeform = f.freeform;
    const pointTris = (shapes ?? []).filter((x) => x.point !== undefined).flatMap((x) => x.faces).flatMap((id) => exact!.filter((e) => e.id === id && e.kind === 'cone').flatMap((e) => e.tris));
    for (const k of new Set([...roundTris, ...pointTris])) {
      const [u, v] = [[P[k * 9 + 3] - P[k * 9], P[k * 9 + 4] - P[k * 9 + 1], P[k * 9 + 5] - P[k * 9 + 2]], [P[k * 9 + 6] - P[k * 9], P[k * 9 + 7] - P[k * 9 + 1], P[k * 9 + 8] - P[k * 9 + 2]]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const len = Math.hypot(n[0], n[1], n[2]);
      if (len < 1e-12) continue;
      const nv = n.map((c) => c / len);
      if (nv[2] > 0.02 && nv[2] <= 0.999 && !(nv[2] > 0.69 && nv[2] < 0.72) && nv.every((c) => Math.abs(c) > 0.02 && Math.abs(Math.abs(c) - Math.SQRT1_2) > 0.01)) freeform -= len / 2;
    }
    if (freeform > 20) notes.push({ key: 'surface', side: side.name, mm2: Math.round(freeform) });

    // You (2026-12-03): a tool put in by hand that cuts nothing here after all (too big to go in, too short, nothing the
    // planner gives its place): said (swapRefused), and the clamping planned again as it is without it.
    const idle = live ? [...swaps].filter(([at, s]) => at.startsWith(`${side.name}|`) && !swapOff.has(at) && !ops.some((o) => o.tool === s.to)) : [];
    if (idle.length) {
      for (const [at] of idle) swapOff.set(at, 'swapRefused');
      return planAgain(false);
    }
    // Each operation gets its name in the program, then the ones the operator removed go.
    const seen = new Map<string, number>();
    for (const o of ops) {
      const base = `${side.name}|${o.name}|${o.tool.code}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      o.key = `${base}|${n}`;
    }
    if (input.skip?.length) {
      const gone = ops.filter((o) => input.skip!.includes(o.key!));
      // A finishing pass goes with the roughing of its Ø: alone it would plunge into what that roughing leaves.
      const kept = ops.filter((o) => !gone.includes(o) && !(o.kind === 'finish' && gone.some((g) => g.kind === 'pocket' && Math.abs(g.tool.diameter - o.tool.diameter) < 0.01)));
      ops.length = 0;
      ops.push(...kept);
    }

    // Nothing to do from this side after all: no setup.
    if (!ops.length) {
      corners.length = was.corners;
      return false;
    }
    // 5. The vise and the part (physics.ts): held without slipping, tipping, crushing or squeezing
    // it out of size, nothing bending past its limit. A deeper grip first (planned again), then
    // slower cuts.
    // shortcut: the plate checks use the whole part's thickness, not thin pocket floors (part families, step 7).
    const thin = Math.min(stockH, H);
    const squeeze = input.partType === 'topPlate' || input.partType === 'contourInsert' || input.partType === 'sealCage' ? SQUEEZE.precise : SQUEEZE.normal;
    let contact: Contact | null = null;
    const physicsAt = (g: number, jaw = onJaw !== undefined) => {
      const c = contactOf(left, base + stepGap, g - stepGap, twoVises, spacerX, jaw);
      contact = c.contact;
      // How far from the stop each cut works (the parallels' end): past a spacer, that much further.
      const loads = ops.map((op) => loadOf(op, mat, sb.lo[0] - spacerX, c.width || hold[1], limits));
      return checkSetup({ material: mat, length: hold[0], width: c.width || hold[1], height: sb.hi[2] - base, grip: g, thin, contact: c.contact, loads, squeeze, span: sb.hi[0] - sb.lo[0] });
    };
    const physics = physicsAt(grip);
    // On a step that does not hold at full feed: planned again on its bottom (CAM AI's way before).
    if (step && (physics.feed < 1 || !physics.ok)) {
      stepless.add(si);
      // Turned a quarter for the step only: back as it lay.
      if (turnedForStep.has(si)) feats[si] = featuresOf(side, false, mul(transpose(SPIN), feats[si].R));
      drilled.clear();
      was.drilled.forEach((v, k) => drilled.set(k, v));
      notes.length = was.notes;
      corners.length = was.corners; // its corners too: planned again, they would be pushed twice
      return addSetup(si, undefined, cap);
    }
    if (fixed === undefined && (physics.feed < 1 || !physics.ok || drillAtJaws)) {
      // The designer's parallels stay: only lighter mills at their grip.
      // Clamping 1 (the 0.5 mm method): the jaw tops never less than the gap under its outline cut (0.5 under the part).
      const grips = theirs || onJaw !== undefined ? [] : CALE_HEIGHTS.map((c) => JAW - c).filter((g) => g >= 3 && g !== grip && g <= stockH - 1 && g <= most && (setups.length > 0 || g <= waste - 0.5 - gap + 1e-6));
      // A later clamping never deeper than the stock it still cuts beside the faces it holds allows (deepest).
      const deeper = grips.filter((g) => g > grip && (!setups.length || g <= cutGrip + 1e-6)).sort((p, q) => p - q);
      // A deep band that loses its contact (it reaches material narrower or wider than the faces held): shallower first.
      const lost = physics.issues.some((i) => i.key === 'jawContact' || i.key === 'restContact' || i.key === 'stopContact');
      const other = (lost ? [...grips.filter((g) => g < grip).sort((p, q) => q - p), ...deeper] : deeper).find((g) => {
        const p = physicsAt(g);
        return p.feed >= 1 && !p.issues.some((i) => i.key === 'cannotHold' || i.key === 'jawContact' || i.key === 'restContact' || i.key === 'stopContact');
      });
      if (other !== undefined) {
        drilled.clear();
        was.drilled.forEach((v, k) => drilled.set(k, v));
        notes.length = was.notes;
        corners.length = was.corners; // its corners too: planned again, they would be pushed twice
        return addSetup(si, other, cap);
      }
      // No parallels hold it: resting on the jaw tops by one of its faces, its body gripped below (the shop holds a part
      // that cannot stand on its narrow face so), the one that holds best, the lowest when alike.
      if (onJaw === undefined && !theirs && jawAsked === undefined) {
        const onTop = ledges
          .map((d) => ({ d, p: physicsAt(-d - sb.lo[2], true) }))
          .filter(({ p }) => p.feed >= 1 && !p.issues.some((i) => i.key === 'cannotHold' || i.key === 'jawContact' || i.key === 'restContact' || i.key === 'stopContact'))
          .sort((a, b) => b.p.feed - a.p.feed || b.d - a.d)[0];
        if (onTop) {
          drilled.clear();
          was.drilled.forEach((v, k) => drilled.set(k, v));
          notes.length = was.notes;
          corners.length = was.corners; // its corners too: planned again, they would be pushed twice
          return addSetup(si, -onTop.d - sb.lo[2], cap, onTop.d);
        }
      }
      // No grip holds it as it lies: turned a quarter, the jaws on its other pair of faces (the long faces are
      // preferred, but not over a clamping that holds), once; never against the operator's layout: their first
      // clamping, a turn they set. The side after it too (you, 2026-11-27: a face a counterbore broke into teeth is
      // no face to grip, turn it about Z first).
      // The operator's second side only where the jaws then touch more of it (your part held by a tab's 3.5 mm ends
      // when turned).
      const pairSecond = first >= 0 && SIDES[si].d[thin] !== 0;
      const jawsOf = (l: Left) => contactOf(l, base + stepGap, grip - stepGap, twoVises, spacerX, onJaw !== undefined).contact.jaws;
      // Turned, the jaws close across what is now along them: never across a thin wall under a wider body (a 2 mm fin
      // under a 40 mm base), a third of the stock's width there at the least.
      const turnedBetter = () => !!band && band.hi[0] - band.lo[0] >= (sb.hi[0] - sb.lo[0]) / 3 && jawsOf({ ...left, at: (a, b) => left.at(a, b).map((poly) => poly.map(([x, y]) => [-y, x] as P2)) }) > jawsOf(left) + 0.5;
      if (!theirs && !turnAsked && !framed && !quartered.has(si) && !(first >= 0 && si === first) && (!pairSecond || turnedBetter())) {
        quartered.add(si);
        feats[si] = featuresOf(side, false, mul(SPIN, feats[si].R));
        drilled.clear();
        was.drilled.forEach((v, k) => drilled.set(k, v));
        notes.length = was.notes;
        corners.length = was.corners; // its corners too: planned again, they would be pushed twice
        return addSetup(si, undefined, cap);
      }
      // Still not at full feed: of the grips the cuts allow (as deep as the stock still to cut beside the part), the one
      // that holds best (the deepest when alike), its contact kept. Where even that one holds the cuts only under half
      // their feed, lighter ones (lighterMill), planned again once at that grip.
      const best = [grip, ...grips]
        .filter((g) => g <= Math.max(grip, want) + 1e-6)
        .map((g) => ({ g, p: physicsAt(g) }))
        .filter(({ p }) => !p.issues.some((i) => i.key === 'jawContact' || i.key === 'restContact' || i.key === 'stopContact'))
        .sort((a, b) => b.p.feed - a.p.feed || b.g - a.g)[0];
      if (best) {
        const width = contactOf(left, sb.lo[2], best.g, twoVises, spacerX, onJaw !== undefined).width || hold[1];
        const loads = ops.map((op) => loadOf(op, mat, sb.lo[0] - spacerX, width, limits).side);
        const worst = ops[loads.indexOf(Math.max(...loads))];
        const d = worst && (worst.kind === 'pocket' || worst.kind === 'finish') ? worst.tool.diameter : 0;
        const lighter = d ? lighterMill(allMills.map((m) => m.diameter), d, best.p.feed) : undefined;
        if (lighter !== undefined || best.g !== grip) {
          drilled.clear();
          was.drilled.forEach((v, k) => drilled.set(k, v));
          notes.length = was.notes;
          corners.length = was.corners; // its corners too: planned again, they would be pushed twice
          return addSetup(si, best.g, lighter ?? cap, onJaw);
        }
      }
    }
    // The contact of the grip used (the retry tried others; a review finding: it kept the last one's).
    physicsAt(grip);
    if (grip > most + 1e-6) {
      physics.issues.push({ key: 'faceAtJaws' });
      physics.ok = false;
    }
    if (drillAtJaws) {
      physics.issues.push({ key: 'drillAtJaws' });
      physics.ok = false;
    }
    // No cut within 0.5 mm of the vise floor (the table the parallels, or the part, stand on): the simulation has none.
    const done = ops.map((op, i) => slowed(op, physics.opFeed[i])).map((op) => ({ ...op, lines: keepAbove(op.lines, floor + 0.5) }));
    const wallMm3 = mine.reduce((v, w) => v + area(leftOn.length ? difference(w.region, leftOn) : w.region) * (w.above - w.z), 0);
    // shortcut: decided as this clamping is planned; a later one that cuts the wall (holding the part by another
    // face) leaves the note standing. Decide it after the last clamping if one ever does.
    if (wallMm3 > 0.5) notes.push({ key: 'jawWall', side: side.name, mm3: Math.max(1, Math.round(wallMm3)) });
    walls.push(...mine.map((w) => ({ R, t, ...w })));
    // What a drill put in by hand leaves in its hole (a smaller Ø, its point on a flat floor) is the user's call: no clamping more for it.
    walls.push(...drilledHere.filter((x) => x.hand).map((x) => ({ R, t, z: Math.min(x.z, x.h.bottom), above: x.h.top, region: [circle(x.h.c, Math.max(x.h.r, x.tool.diameter / 2))] })));
    corners.push(...myCorners.map((w) => ({ R, t, ...w })));
    const viseIn = { material: mat, length: hold[0], width: contactOf(left, base + stepGap, grip - stepGap, twoVises, spacerX, onJaw !== undefined).width || hold[1], height: sb.hi[2] - base, grip, thin, contact: contact!, squeeze, left: sb.lo[0] - spacerX, limits, floor, span: sb.hi[0] - sb.lo[0] };
    setups.push({ side: side.name, R, t, notes: setupNotes, shift, cale, grip, physics, vise: viseIn, zones, box: [sb.lo[0], sb.lo[1], sb.hi[0], sb.hi[1]], held: [held.lo[0], held.lo[1], held.hi[0], held.hi[1]], contact, ops: done, ...(chamfered && done.some((o) => o.name === 'FASE') ? { chamfered } : {}), ...(sloped && done.some((o) => o.purpose === 'slope') ? { sloped } : {}), ...(balled && done.some((o) => o.purpose === 'slope') ? { balled } : {}), ...(sunk && done.some((o) => o.name === 'FASE') ? { sunk } : {}), ...(rounded && done.some((o) => o.purpose === 'round') ? { rounded } : {}), ...(drilledHere.some((x) => x.hand) ? { asked: drilledHere.filter((x) => x.hand).map((x) => ({ z: x.z - 0.1, above: stockTop + 1, region: [circle(x.h.c, 0.05)] })) } : {}), cales, ledges, stepLedges, ...(onJaw !== undefined ? { onJaw } : {}), ...(step ? { step: step.d } : {}), steps: setups.length ? ledges.flatMap((d) => { const fit = stepFit(left, sb, P, -d); return fit ? [{ depth: d, cale: fit.cale }] : []; }) : [], bottom: sb.lo[2], ...((theirs || (onJaw !== undefined && jawAsked !== undefined)) && ownCales.has(setups.length) ? { own: ownCales.get(setups.length) } : {}) });
    if (input.live) {
      // Back to the model (centred): p = Rᵀ (p' - t).
      const Rt = transpose(R);
      for (const op of done) {
        const seg = opSegments(op.lines);
        const pts: number[] = [];
        for (let i = 0; i < seg.length; i += 3) pts.push(...apply(Rt, [seg[i] - t[0], seg[i + 1] - t[1], seg[i + 2] - t[2]]));
        input.live({ kind: 'path', setup: setups.length - 1, purpose: op.purpose, pts, key: op.key ?? op.name, tool: op.tool.code });
      }
    }
    prevR = R;
    return true;
  };
  for (const si of chosen) addSetup(si);
  // Material still there that should not be (under the jaws, out of a tool's reach): one more
  // setup from the unused side that reaches most of it, simulated again, at most three more.
  // Cells touching the part are left out: the two grids never quite agree there (a skin of
  // cells all round the part, not material left).
  const near = grown(occ, grid.n);
  for (let extra = 0; extra < 3 && setups.length && !(count && setups.length >= count); extra++) {
    const g = simulate(input, setups, size, raw);
    if (!g) break;
    const R1 = setups[0].R;
    const t1 = setups[0].t;
    const gain = SIDES.map(() => 0);
    const { n: rn, origin: ro, step: rs } = grid;
    // Nor the walls the jaws and the stop leave (noted): a clamping more for them costs more than they
    // are; nor the inside corners left at a mill's radius (you: the shop's way). Grown by a cell of either
    // grid, which never quite agree with them.
    const e = Math.max(...g.step, ...rs);
    const thinWalls = [...walls, ...corners].map((w) => ({ ...w, region: offset(w.region, e) }));
    // The model on the simulation's own, finer grid (made when a cell is left at all).
    let own: Uint8Array | undefined;
    for (let i = 0; i < occ.length; i++) {
      if (near[i]) continue;
      const ix = i % rn[0];
      const iy = Math.floor(i / rn[0]) % rn[1];
      const iz = Math.floor(i / (rn[0] * rn[1]));
      const p0: Vec = [ro[0] + (ix + 0.5) * rs[0], ro[1] + (iy + 0.5) * rs[1], ro[2] + (iz + 0.5) * rs[2]];
      const q = apply(R1, p0);
      const c = [0, 1, 2].map((k) => Math.floor((q[k] + t1[k] - g.origin[k]) / g.step[k]));
      if (c.some((v, k) => v < 0 || v >= g.n[k])) continue;
      const at = c[2] * g.n[0] * g.n[1] + c[1] * g.n[0] + c[0];
      if (g.removed[at] !== KEPT) continue;
      // The part's own, where these cells miss it: a wall thinner than one (a seal cage's rim, 0.25 mm between two rows
      // of 0.3 mm cells) is in no cell of `occ`; it was taken for stock left and got a side clamping, whose cuts into it
      // A061 then lifted (two clampings, 4,850 lines that cut nothing).
      if ((own ??= voxelize(tris, R1, t1, g))[at]) continue;
      const inWall = thinWalls.some((w) => {
        const p = apply(w.R, p0);
        const z = p[2] + w.t[2];
        return z > w.z - e && z < w.above + e && inside(w.region, [p[0] + w.t[0], p[1] + w.t[1]]) !== 0;
      });
      if (inWall) continue;
      for (let si = 0; si < 6; si++) if (reach[si][i]) gain[si]++;
    }
    const best = gain.map((v, si) => ({ v, si })).filter((x) => !setups.some((st) => st.side === SIDES[x.si].name)).sort((a2, b2) => b2.v - a2.v)[0];
    if (!best || best.v * cell < 5) break;
    if (!addSetup(best.si)) break;
  }
  // A tool put in by hand for a clamping this plan does not have: said too.
  for (const [at, s] of swaps) if (!setups.some((st) => at.startsWith(`${st.side}|`))) swapNote('swapRefused', at, s.to.diameter);
  // The tools typed by hand, numbered as editProgram numbers one: from 99 down, a T number nothing else in the program
  // uses, nor the machine has (the operator would load the tool sitting there).
  const typedHere = new Set(setups.flatMap((st) => st.ops.map((o) => o.tool)).filter((x) => hands.get(x.code) === x));
  if (typedHere.size) {
    const numbers = new Set([...setups.flatMap((st) => st.ops.map((o) => o.tool)).filter((x) => !typedHere.has(x)), ...input.tools].map((x) => x.number));
    for (const h of typedHere) {
      let n = 99;
      while (numbers.has(n)) n--;
      numbers.add(n);
      h.number = n;
    }
  }
  for (const f of farEnds) if (!setups.some((st) => st.side === f.side)) needOnce(f.need);
  // You (2026-12-01): the clampings asked are made, or the operator is asked (fewer needed: N anyway, or those?) or told
  // (asked again for N, a side had nothing left to cut: the blank has no stock that side).
  if (count && setups.length < count) notes.push({ key: input.setupForce ? 'setupsShort' : 'setupsFewer', count, used: setups.length });
  // A side taken for the count that had nothing to cut after all: not said to be made.
  for (let i = notes.length - 1; i >= 0; i--) if (notes[i].key === 'sideForced' && !setups.some((st) => st.side === notes[i].side)) notes.splice(i, 1);

  // The model as planned: centred, turned as setup 1, its top at Z0.
  const pose = setups.length ? { R: setups[0].R, t: [0, 1, 2].map((k) => apply(setups[0].R, c0)[k] + setups[0].t[k]) as Vec } : null;
  // Each corner's clamping frame from setup 1's: p = R1 c + t1 (c the centred model), the corner's q = R c + t.
  const cornersOut: Corner[] = setups.length
    ? corners.map((w) => {
        const M = mul(w.R, transpose(setups[0].R));
        const Mt = apply(M, setups[0].t);
        return { M, b: [0, 1, 2].map((k) => w.t[k] - Mt[k]) as Vec, z: w.z, above: w.above, region: w.region, ...(w.cut ? { cut: true } : {}) };
      })
    : [];
  const short = [...drilled.values()].filter((rest) => rest > 0).length;
  // A STEP model's through hole drilled short is named on its shape, with what its drill point leaves (about 2/3 of the
  // hole's section along the narrow end): the check is blind to so thin a ring (hunt R2B-10). The rest are counted.
  const named = new Set<string>();
  for (const [k, rest] of drilled) {
    if (!(rest > 0) || !shapes) continue;
    const [axis, at, r40] = k.split(':');
    const c = at.split(',').map(Number);
    const i = shapes.findIndex((f) => f.kind === 'hole' && f.through && f.axis && f.at && f.d && 'XYZ'.indexOf(f.axis) === Number(axis) && Math.abs(f.d * 20 - Number(r40)) <= 1
      && [0, 1, 2].filter((a) => a !== Number(axis)).every((a, j) => Math.abs((f.at![j] + c0[a]) * 20 - c[a]) <= 1));
    if (i < 0) continue;
    const f = shapes[i];
    notes.push({ key: 'holeShortAt', shape: f.kind, size: shapeSize(f), i, mm3: Math.max(1, Math.round(((2 / 3) * Math.PI * (f.d! / 2) ** 2 * rest))) });
    named.add(k);
  }
  if (short > named.size) notes.push({ key: 'holeShort', count: short - named.size });
  return { code: post(input, setups, size, raw), setups, missing, notes, size, raw, pose, blank: { lo: rawLo, hi: rawHi }, short, centred: !!input.centred, corners: cornersOut };
}

/** The coolant word after the tool's first move: the machine's (CamInput.coolant), the same for every tool. */
const COOLANT = { flood: ' M08', air: ' M83', off: '' } as const;

/** The program text, like the shop's. */
/**
 * Text from outside (the model's file name) made safe for a G-code comment: only letters, digits,
 * spaces and `_ . -`. A ')' would end the comment and turn the rest of the name into commands the
 * machine runs but the simulation never sees (for example "#5223=#5223-30", the G54 Z offset).
 */
export function commentSafe(text: string | undefined, fallback = 'TEIL'): string {
  const clean = (text ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9 _.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean || fallback;
}

/** Each tool's start (the owner's rule): plane, metric, no radius comp, no cycle, absolute, before anything moves. */
export const SAFE_START = 'G00 G17 G21 G40 G80 G90';

function post(input: CamInput, setups: CamSetup[], size: Vec, raw: Vec): string {
  const s0 = setups[0];
  const fin = apply(s0?.R ?? IDENTITY, size).map(Math.abs);
  const rw = apply(s0?.R ?? IDENTITY, raw).map(Math.abs);
  const d = new Date();
  const date = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getFullYear()).slice(2)}`;
  const out: string[] = [
    PROGRAM_MARK,
    // Who made it, and that CAM AI did (the owner, 2026-12-02: A090, even though operators then see the name).
    `(DATUM DER ERSTELLUNG: ${date} / BEARBEITER: ${commentSafe(input.author, 'CNC')} / MADE BY CAM AI)`,
    `(${commentSafe(input.name)} ${commentSafe(input.material, '')} / ${fin.map(mm).join('X')} / ZUSCHNITT:${rw.map(mm).join('X')})`,
    '(ERSTES TEIL MIT REDUZIERTEM VORSCHUB FAHREN)',
    'G40 G17 G53 G49 G80 G90',
    'G54',
  ];
  for (const s of setups) {
    const first = s === setups[0];
    const clamp = [...s.notes.map((n) => `M0 (${n})`), `G52 X${n3(s.shift[0])} Y${n3(s.shift[1])} Z${n3(s.shift[2])}`];
    // The first clamping: before anything moves. A flip: after the next tool change (it stops the
    // spindle and the coolant, as in the shop's programs), with G53 Y0 bringing the table out.
    // A setup without operations has no tool change to wait for: spindle and coolant off first.
    if (first) out.push(...clamp);
    else if (!s.ops.length) out.push('M05', 'M09', 'G53 Y0', ...clamp);
    s.ops.forEach((op, k) => {
      const t = op.tool;
      // The owner's tool start (unless legacy): every modal state set before the first move, the tool over its first
      // point with the spindle on, then its length and the coolant. Legacy: the length first, as the engineers write it.
      const legacy = !!input.holes?.legacy;
      const at = !legacy && /^G00 G90 X\S+ Y\S+ S\d+ M0?3$/.test(op.lines[0] ?? '') ? 1 : 0;
      const g43 = `G00 G43 H${String(t.number).padStart(2, '0')} Z${SAFE}.${COOLANT[input.coolant ?? 'flood']}`;
      // The same tool again right after itself in this clamping (an operation moved or deleted between): no second tool
      // change; it goes on from SAFE, its first line setting the spindle again (hunt B1-6).
      const prev = k > 0 ? s.ops[k - 1].tool : undefined;
      if (at && prev && prev.number === t.number && prev.code === t.code) {
        out.push(`(TOOLPATH ${op.name})`, SAFE_START, op.lines[0]);
        const end = op.lines.length - (endsUp(op.lines) ? 1 : 0);
        for (let i = 1; i < end; i++) out.push(op.lines[i]);
        out.push(`G00 Z${SAFE}.`);
        return;
      }
      out.push(
        'M09',
        `(TOOLPATH ${op.name})`,
        `T${t.number} M6`,
        // The tool check stop on the tool's comment, as the shop's FANUC programs write it; after a flip's clamping notes.
        `${!first && k === 0 ? '' : 'M01 '}(${toolComment(t)})`,
        `(DIAMETER ${t.diameter.toFixed(2)} MM/LENGTH ${(t.length || 0).toFixed(2)} MM)`,
        ...(!first && k === 0 ? ['G53 Y0', ...clamp, 'M01 (CHECK TOOL)'] : []),
        ...(at ? [SAFE_START, op.lines[0], g43] : legacy ? [g43] : [SAFE_START, g43]),
      );
      // One line at a time: an operation can have hundreds of thousands, too many arguments for one push.
      // Its own last rapid up is left to the retract to SAFE: the same rapid straight up.
      const end = op.lines.length - (endsUp(op.lines) ? 1 : 0);
      for (let i = at; i < end; i++) out.push(op.lines[i]);
      out.push(`G00 Z${SAFE}.`);
    });
  }
  // The shop's HAAS end: table out, offset cancelled, through-spindle coolant off; the time (set once checked).
  out.push('M09', 'G0 G53 G49 Y0 Z0 M89', `M30 ( Gesamt-Bearbeitungszeit =${TIME}MIN )`);
  // The coolant off on the retract to SAFE before it, as the tool leaves the cut (the first one, after the G52, stays).
  const lines: string[] = [];
  for (const l of out)
    if (l === 'M09' && lines.at(-1) === `G00 Z${SAFE}.`) lines[lines.length - 1] += ' M09';
    else lines.push(l);
  return ['%', `O${String(input.number ?? 1).padStart(4, '0')}`, ...lines.map((l, i) => `N${i + 1} ${l}`), '%'].join('\n');
}

/** An operation that ends on a rapid straight up, under SAFE, from lower down (no drilling cycle in it). */
function endsUp(lines: string[]): boolean {
  const up = /^G00 Z(-?[\d.]+)$/.exec(lines.at(-1) ?? '');
  if (!up || Number(up[1]) >= SAFE || lines.some((l) => /G(8[1-9]|73)/.test(l))) return false;
  for (let i = lines.length - 2; i >= 0; i--) {
    const z = /(?<![A-Z])Z(-?[\d.]+)/.exec(lines[i]);
    if (z) return Number(z[1]) < Number(up[1]);
  }
  return false;
}

/** Every turn the part can lie (for the check). */
export const TURNS = ALL;

