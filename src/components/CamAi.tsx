import { lazy, Suspense, useEffect, useImperativeHandle, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { IconArrowDown as ArrowDown, IconArrowUp as ArrowUp, IconArrowsMaximize as JawsOpen, IconArrowsMinimize as JawsClose, IconChevronDown as ChevronDown, IconChevronUp as ChevronUp, IconAlertTriangle as AlertTriangle, IconBolt as Bolt, IconBox as Box, IconCheck as Check, IconCircleCheck as CheckCircle2, IconCircle as Circle, IconCpu as Cpu, IconDownload as Download, IconRuler as Ruler, IconFileCode as FileCode2, IconFilePlus as FilePlus2, IconLoader2 as Loader2, IconLock as Lock, IconClick as MousePointerClick, IconPencil as Pencil, IconPlayerPlay as Play, IconRefresh as RefreshCw, IconRoute as Route, IconSend as Send, IconSettings as Settings2, IconSquare as Square, IconUpload as Upload, IconArrowLeft as ArrowLeft, IconCube as Cube, IconX as X, IconDots as Dots, IconClockHour4 as Clock, IconLayoutSidebarLeftCollapse as SidebarLeftCollapse, IconLayoutSidebarLeftExpand as SidebarLeftExpand, IconLayoutSidebarRightCollapse as SidebarRightCollapse, IconLayoutSidebarRightExpand as SidebarRightExpand, IconStack2 as Parallels, IconPlayerPlay as PlayerPlay, IconDatabase as Database, IconTrash as Trash, IconRotate as RotateCcw, IconFocusCentered as Fit, IconShape as ShapeIcon, IconCylinder as Cylinder, IconChevronRight as ChevronRight } from '@tabler/icons-react';
import { Dialog, Popover } from 'radix-ui';
import { useSync } from '../contexts/SyncContext';
import { useTranslation } from 'react-i18next';
import '../i18n/camLocales';
import { fmtNumber as fmt, locale } from '../i18n/format';
import { api } from '../lib/api';
import { downloadBlob } from '../lib/download';
import { currentRegion } from '../lib/instance';
import { MODEL_MAX_BYTES, type ModelError } from '../lib/modelLimits';
import { speedsFor } from '../lib/toolpath';
import { DEFAULT_LIMITS } from '../lib/cam/limits';
import { isLockedMachine, type MachineBrand } from '../regions';
import { brandMachine, coolantFor, forMachine, PROBLEM, safeFileName, withConfirmed } from '../lib/cam/export';
import { ReportDialog, ReportsDialog, viewShot } from './CamReports';
import CamBatch, { growIn, shrinkOut, type BatchHandle, type BatchProps, type BatchStatus } from './CamBatch';
import { alternatives, CAM_MATERIALS, catalog, FAMILY, handCode, roundingMills, swapKeepsPath, type CamMaterial } from '../lib/cam/tools';
import { PART_TYPES, type PartType } from '../lib/cam/partType';
import { renderViews } from '../lib/cam/thumbs';
import type { CamMessage, CamRequest, CamSummary, Plan, Prepared, ShapeRow, TryRequest } from '../lib/cam/cam.worker';
import type { ToolNeed } from '../lib/cam/shapeTool';
import type { Tool } from '../types';
import type { CamText, Purpose } from '../lib/cam/program';
import { faceText, FONTS, textOk, textStrokes, type FontName } from '../lib/cam/strokeFont';
import { CALE_HEIGHTS } from '../lib/cales';
import { SIDES } from '../lib/cam/features';
import { liveStep, NO_LIVE, type Live } from '../lib/cam/live';
import type { MeasureMode } from '../lib/measure';
import type { Measurement } from '../lib/measure3d';
import { IDENTITY, type Mat3 } from '../lib/orient';
import { alike, badToolNumber, fmtTime, held, passed, ProgramPanel, safe, safeButHold, SetupPanel, ToolCard, useToolName, useVerdict, writtenTurns } from './CamAiResult';
import type { ClampAct, FacePick, TextBox } from './CamPartView';
import CamStockBox, { STOCK_SIDES } from './CamStockBox';
import CamSim, { COLORS as SIM_COLORS, type RestPick, type SimFocus } from './CamSim';
import CamOpened from './CamOpened';
import CamToolDb, { loadToolDb, type Stored as StoredToolDb } from './CamToolDb';
import { FEATURE_FR, FRENCH as SHAPE_FR, type Shape } from '../lib/cam/shapes';
import { allowedCales, blankSides, clearOf, firstPick, GRIP_WANT, JAW, JAW_GAP, JAW_GAP_MAX, jawGap, jawMove, refusedHold, stepCale, TOP_MIN, underNeed, underStock, whyNot } from '../lib/cam/clamp';
import type { CutEdit } from '../lib/cam/tools';
import type { OpEdit } from '../lib/cam/opEdit';
import { useAuth } from '../contexts/AuthContext';
import { changesAt } from './CamAiResult';

const CamPartView = lazy(() => import('./CamPartView'));
const CamTurnGhost = lazy(() => import('./CamTurnGhost'));
/**
 * A clamping's operations in the order the operator asked (their keys): those listed run in that order in the places
 * they hold, the others stay where they were made (as program.ts reorderOps does).
 */
const inOrder = <T extends { key: string }>(side: string, ops: T[], asked: Record<string, string[]>) => {
  const want = asked[side] ?? [];
  const rank = (o: T) => want.indexOf(o.key);
  const listed = ops.filter((o) => rank(o) >= 0).sort((a, b) => rank(a) - rank(b));
  let j = 0;
  return ops.map((o) => (rank(o) >= 0 ? listed[j++] : o));
};
/** Its tools (by code), one row each, where each first runs. */
const toolOrder = (side: string, ops: { key: string; code: string }[], asked: Record<string, string[]>) => [...new Set(inOrder(side, ops, asked).map((o) => o.code))];
/** The tool an operation was made with (its key: side|name|code|n), whatever it was changed to by hand. */
const madeCode = (key: string) => key.split('|')[2];
/** A quarter turn about the machine's X, Y or Z, + or - (you: the presses add up; Z turns it in the vise, the same side up). */
const QUARTER: Record<string, Mat3> = { 'X+': [1, 0, 0, 0, 0, -1, 0, 1, 0], 'X-': [1, 0, 0, 0, 0, 1, 0, -1, 0], 'Y+': [0, 0, 1, 0, 1, 0, -1, 0, 0], 'Y-': [0, 0, -1, 0, 1, 0, 1, 0, 0], 'Z+': [0, -1, 0, 1, 0, 0, 0, 0, 1], 'Z-': [0, 1, 0, -1, 0, 0, 0, 0, 1] };
const mul3 = (a: Mat3, b: Mat3): Mat3 => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j])) as Mat3;
/** The model side a turn puts up. */
const upOf = (R: Mat3) => (['Z+', 'Z-', 'X+', 'X-', 'Y+', 'Y-'] as const).find((n) => { const k = 'XYZ'.indexOf(n[0]); const sg = n[1] === '+' ? 1 : -1; return R[6 + k] * sg === 1; })!;
/** The presses, the ones in a row about one axis added up: "X +180°, Y -90°". */
const pressText = (ps: string[]) => {
  const out: { axis: string; deg: number }[] = [];
  for (const p of ps) {
    const deg = p[1] === '+' ? 90 : -90;
    const last = out[out.length - 1];
    if (last && last.axis === p[0]) last.deg += deg;
    else out.push({ axis: p[0], deg });
  }
  // 0, 90, 180 or 270 (-90) each.
  const said = (deg: number) => ({ 90: '+90°', 180: '180°', 270: '−90°' })[(((deg % 360) + 360) % 360) as 90 | 180 | 270];
  return out.filter((x) => x.deg % 360 !== 0).map((x) => `${x.axis} ${said(x.deg)}`).join(', ');
};

/** The automatic raw block: the part plus 4 mm in X and Y and 7 mm in Z (in the vise), centred. */
const AUTO_EXCESS = [4, 4, 7];
/** The side facing the other way ('Z+' -> 'Z-'). */
const opposite = (side: string) => side[0] + (side[1] === '+' ? '-' : '+');

type Model = { name: string; bytes: Uint8Array };
type Run = { state: 'idle' } | { state: 'preparing' } | { state: 'busy'; done: number; of: number } | { state: 'error'; error: ModelError | 'failed' | 'toolDb' | 'thinBlank' } | { state: 'done'; result: CamSummary };
type Family = 'ALU' | 'POM' | 'FH';

// Neutral names (a shared PC's browser shows them to whoever signs in next); the older ones moved over once.
const SIDE_STOCK_KEY = 'cnc-lab-side-stock';
const JAW_GAP_KEY = 'cnc-lab-jaw-gap';
const TOOLS_PANEL_KEY = 'cnc-lab-tools';
const INSPECTOR_KEY = 'cnc-lab-inspector';
try {
  for (const [old, now] of [['cnc-camai-side-stock', SIDE_STOCK_KEY], ['cnc-camai-jaw-gap', JAW_GAP_KEY], ['cnc-camai-tools', TOOLS_PANEL_KEY], ['cnc-camai-inspector', INSPECTOR_KEY]]) {
    const v = localStorage.getItem(old);
    if (v !== null && localStorage.getItem(now) === null) localStorage.setItem(now, v);
    localStorage.removeItem(old);
  }
} catch {
  /* a convenience: the defaults work without it */
}
const readSideStock = () => {
  try {
    const v = Number(localStorage.getItem(SIDE_STOCK_KEY));
    return Number.isFinite(v) && v >= 0 && v <= 0.5 ? v : 0;
  } catch {
    return 0;
  }
};
// Clamping 1's gap from the outline cut down to the jaw tops (CAM AI settings: 1 to 1.5 mm).
const readJawGap = () => {
  try {
    const v = localStorage.getItem(JAW_GAP_KEY);
    return v === null ? JAW_GAP : jawGap(Number(v));
  } catch {
    return JAW_GAP;
  }
};

/** Excess given along the vise's X, Y, Z, back on the model's own axes (as layouts.ts: toModelAxes). */
const toModelAxes = (R: Mat3, v: number[]) => [0, 1, 2].map((k) => v[[0, 1, 2].find((j) => R[j * 3 + k] !== 0)!]);
/** Stock on each side of clamping 1 (lo: X-, Y-, Z-; hi: X+, Y+, Z+) as the model's sides (as layouts.ts: toModelSides). */
const toModelSides = (R: Mat3, lo: number[], hi: number[]) => {
  const j = [0, 1, 2].map((k) => [0, 1, 2].find((i) => R[i * 3 + k] !== 0)!);
  const up = j.map((i, k) => R[i * 3 + k] > 0);
  return { lo: j.map((i, k) => (up[k] ? lo : hi)[i]) as Vec3, hi: j.map((i, k) => (up[k] ? hi : lo)[i]) as Vec3 };
};
type Vec3 = [number, number, number];
/** A side of the model ('X-', 'Z+', ...) as a side of clamping 1, 0..5 in the order X-, X+, Y-, Y+, Z-, Z+. */
const viseSide = (R: Mat3, side: string) => {
  const k = 'XYZ'.indexOf(side[0]);
  const j = [0, 1, 2].find((i) => R[i * 3 + k] !== 0)!;
  return 2 * j + (R[j * 3 + k] * (side[1] === '-' ? -1 : 1) > 0 ? 1 : 0);
};

/**
 * CAM AI, step by step: the part's 3D model; its name and type (from the PDF, the operator
 * confirms or changes it); how it lies in the vise (best first, each shown); the raw part (as the
 * part, or the excess left on it); the machine and material (inox asks to use the MS templates, any
 * other material asks for the family to program it with). Then the program, simulated and checked
 * (lib/cam/program.ts); Download and Send only once every check passes (CamAiResult).
 */

/** inBatch: one part of batch programming (CamBatch, A088): its model, its machine, material and part type kept there. */
export default function CamAi({ onSend, onExit, inBatch }: { onSend: (code: string, fileName: string, machine: string) => void; onExit: () => void; inBatch?: BatchProps }) {
  const { user } = useAuth();
  const batchRef = useRef(inBatch);
  batchRef.current = inBatch;
  const { t } = useTranslation(['cam', 'remapper', 'common']);
  const { toolbox, toolMachines: allMachines } = useSync();
  // DMG machines are not programmed in the app for now (shop decision).
  const toolMachines = useMemo(() => allMachines.filter((m) => !isLockedMachine(m)), [allMachines]);
  const [model, setModel] = useState<Model | null>(null);
  const [prep, setPrep] = useState<Prepared | null>(null);
  // Reading a model: the step the worker is at (the loading screen), and whether it is a STEP file (its shapes are found).
  const [prepStep, setPrepStep] = useState<{ step: 'model' | 'shapes' | 'layouts'; shapes?: number; isStep: boolean } | null>(null);
  const [views, setViews] = useState<string[]>([]);
  // In a batch the part's type, machine and material are the batch's (its ⋯ menu and this page edit the same values).
  const [partTypeOwn, setPartTypeOwn] = useState<PartType | ''>('');
  const partType = inBatch ? inBatch.part.partType : partTypeOwn;
  const setPartType = (v: PartType | '') => (inBatch ? inBatch.onPart({ partType: v }) : setPartTypeOwn(v));
  const [layout, setLayout] = useState(0);
  // Setups, one after the other: setup 1's top face (the layout's side, or a face picked on the
  // model), confirmed; then setup 2's (CAM AI proposes the opposite side), confirmed.
  const [face1, setFace1] = useState<string | undefined>();
  // The walls the operator picks to finish (each its model triangles): only those get a finishing pass.
  const [finishWalls, setFinishWalls] = useState<number[][]>([]);
  // Typed texts to engrave (you, A055): the one being typed, those put on the part, and placing one by a click.
  const [texts, setTexts] = useState<CamText[]>([]);
  const [textDraft, setTextDraft] = useState<{ text: string; font: FontName; height: string; depth: string; turn: number }>({ text: '', font: 'plain', height: '3', depth: '0.2', turn: 0 });
  const [placing, setPlacing] = useState(false);
  // You (2026-11-30): made with the tool database's fast cutting conditions where a tool has them (the Fast button).
  const [fast, setFast] = useState(false);
  // You (2026-12-03): finishing asked for part by part (each off unless switched on; made again when switched, as Fast):
  // the edges deburred, the outline's finishing lap (aluminium and PC GF), a seal cage's one finishing pass (a trial).
  const [deburr, setDeburr] = useState(false);
  const [outlineLap, setOutlineLap] = useState(false);
  const [oneRing, setOneRing] = useState(false);
  // You (2026-12-01): how many clampings at most (undefined: CAM AI decides, as before).
  const [setupCount, setSetupCount] = useState<number | undefined>(undefined);
  // You (2026-12-01): that many even though CAM AI needs fewer (asked when it said so).
  const [setupForce, setSetupForce] = useState(false);
  const textLines = useMemo(() => texts.flatMap((x) => faceText(x, SIDES.find((y) => y.name === x.side)!.d, 0.1)), [texts]);
  // You (A063): picking on the part where a later clamping's parallels touch (its index), and a pick that does not rest on them.
  // You (2026-12-01): the later clamping whose rest is being picked in the simulation, a pick refused (its words), and the
  // part's lowest point by each clamping's picked face (the preview's parallels).
  const [parallelPick, setParallelPick] = useState<number | null>(null);
  const [pickBad, setPickBad] = useState<string | null>(null);
  const [restBottom, setRestBottom] = useState<Record<number, number>>({});
  // You (A062): the placed texts as the 3D view moves them (dragged, turned by the round handle, sized by the square one).
  const textBoxes = useMemo<TextBox[]>(() => texts.map((x) => ({ at: [x.at[0], x.at[1], x.at[2]], side: x.side, d: SIDES.find((y) => y.name === x.side)!.d, width: textStrokes(x.text, x.font, x.height).width, height: x.height, turn: x.turn })), [texts]);
  const editText = (i: number, next: Partial<Pick<TextBox, 'at' | 'side' | 'turn' | 'height'>>) => setTexts((l) => l.map((x, j) => (j === i ? { ...x, ...next } : x)));
  const finishTris = useMemo(() => finishWalls.flat(), [finishWalls]);
  // A STEP model's shapes, alike ones (kind, sizes, sides) in one row; the row picked (or under the mouse) shown pink.
  const [shapeOn, setShapeOn] = useState<string | null>(null);
  // Step 4 (you): shapes left uncut, and shapes made in another clamping (by the side it has up).
  const [shapeIgnore, setShapeIgnore] = useState<number[]>([]);
  const [shapeMove, setShapeMove] = useState<{ i: number; to: string }[]>([]);
  const [shapeHover, setShapeHover] = useState<string | null>(null);
  const shapeRows = useMemo(() => {
    const rows = new Map<string, { key: string; ids: number[] } & NonNullable<Prepared['features']>[number]>();
    prep?.features?.forEach((f, i) => {
      const key = `${f.kind}|${f.size}|${f.from.join(' ')}|${f.through}`;
      const row = rows.get(key);
      if (row) row.ids.push(i);
      else rows.set(key, { ...f, key, ids: [i] });
    });
    return [...rows.values()];
  }, [prep]);
  const shapeTris = useMemo(() => {
    const row = shapeRows.find((r) => r.key === (shapeHover ?? shapeOn));
    const faceOf = prep?.faceOf;
    if (!row || !faceOf) return undefined;
    const ids = new Set(row.ids.flatMap((i) => prep!.features![i].faces));
    const out: number[] = [];
    for (let k = 0; k < faceOf.length; k++) if (ids.has(faceOf[k])) out.push(k);
    return out;
  }, [shapeRows, shapeHover, shapeOn, prep]);
  // You (2026-12-02): the chamfer corners no tool makes as drawn, warned of when the part is read and shown on it until
  // the operator ignores them (or stops and takes the part back to its designer).
  const [cornerShow, setCornerShow] = useState(true);
  const [cornerOff, setCornerOff] = useState(false);
  const cornerFaces = useMemo(() => new Set(prep?.corners?.flatMap((c) => c.faces) ?? []), [prep]);
  const cornerTris = useMemo(() => {
    const faceOf = prep?.faceOf;
    if (!cornerFaces.size || !faceOf) return undefined;
    const out: number[] = [];
    for (let k = 0; k < faceOf.length; k++) if (cornerFaces.has(faceOf[k])) out.push(k);
    return out;
  }, [prep, cornerFaces]);
  const cornersOn = cornerTris && !cornerOff && cornerShow ? cornerTris : undefined;
  // Each corner face's triangles: a marker over each (some are a tenth of a mm², too small to see pink).
  const cornerFlags = useMemo(() => {
    const faceOf = prep?.faceOf;
    if (!cornerTris || !faceOf) return undefined;
    const by = new Map<number, number[]>();
    for (const k of cornerTris) (by.get(faceOf[k]) ?? by.set(faceOf[k], []).get(faceOf[k])!).push(k);
    return [...by.values()];
  }, [prep, cornerTris]);
  const [pickWalls, setPickWalls] = useState(false);
  // A top plate's white face (a side name), never faced: picked on the model.
  const [white, setWhite] = useState<string | undefined>();
  const [pickWhite, setPickWhite] = useState(false);
  const [locked1, setLocked1] = useState(false);
  const [second, setSecond] = useState<{ side: string; face?: string } | null>(null);
  const [locked2, setLocked2] = useState(false);
  const [pickNote, setPickNote] = useState<'' | 'noFit' | 'same'>('');
  // The raw block: automatic (+4, +4, +7), or typed as totals (centred) or side by side (X-, X+, Y-, Y+, Z-, Z+ of clamping 1).
  const [autoStock, setAutoStock] = useState(true);
  const [stockMode, setStockMode] = useState<'total' | 'side'>('total');
  const [totals, setTotals] = useState(['', '', '']);
  const [sides, setSides] = useState(['2', '2', '2', '2', '5', '2']);
  // The designer's parallels for clamping 1 (you, Beta 2): a height, 0 for none, null for CAM AI's own; the jaw's
  // opening and the part's slide toward the operator are the view's only (mm); refused moves flash the jaws.
  const [clamp1, setClamp1] = useState<number | null>(null);
  // Operations changed by hand on the program made (by key), one being checked, the part accepted as it then is.
  const [opEdits, setOpEdits] = useState<Record<string, OpEdit>>({});
  const [checking, setChecking] = useState(false);
  // Edits sent to the worker and not answered yet: checking until the last one is (two quick Undos send two).
  const pendingEdits = useRef(0);
  const [accepted, setAccepted] = useState(false);
  const madeLeft = useRef<{ model: Model | null; left: Set<number> } | null>(null);
  const [editsDropped, setEditsDropped] = useState(false);
  // A change by hand the worker refused: the program shown stays, without it (never thrown away, nor carried on).
  const [editRefused, setEditRefused] = useState(false);
  // The edits the program shown was checked with, and those sent to be checked since (oldest first, each with the last
  // change listed when it was sent): what a refused one goes back to.
  const checkedEdits = useRef<{ edits: Record<string, OpEdit>; order: Record<string, string[]> }>({ edits: {}, order: {} });
  const sentEdits = useRef<{ edits: Record<string, OpEdit>; order: Record<string, string[]>; id: number }[]>([]);
  // The operation an edit was applied to, to keep it picked when the edited program comes back.
  const following = useRef<string | null>(null);
  // The spacer between the stop and the part in clamping 1 (the shop's 15 or 50 mm), 0 for none.
  const [stop1, setStop1] = useState<0 | 15 | 50>(0);
  // Later clampings' parallels, by clamping (1: the second), chosen on the program made: used when it is made again.
  const [later, setLater] = useState<Record<number, Hold>>({});
  // Spacers asked by clamping (item 3): at the stop (X-, later clampings; clamping 1 has stop1) and in the moving jaw
  // (Y-: 15, or 0 for none; absent: CAM AI decides).
  const [laterX, setLaterX] = useState<Record<number, LaterX>>({});
  // A change upstream: what the later clampings hold changes, so their choices go (clamping 1's own spacer stays).
  const resetLater = () => {
    setLater({});
    setLaterX((x): Record<number, LaterX> => (x[0] ? { 0: x[0] } : {}));
    setTurned((x): Record<number, { R: Mat3; presses: string[] }> => (x[0] ? { 0: x[0] } : {}));
  };
  // Each clamping as the operator turned it (you: +90 / -90 about X or Y in its settings), and the presses that made it.
  const [turned, setTurned] = useState<Record<number, { R: Mat3; presses: string[] }>>({});
  // Every clamping choice, as one value; and the one the program shown was made with (hunt B1-10).
  const holdKey = JSON.stringify({ clamp1, stop1, later, laterX, turned });
  const madeHold = useRef<string | null>(null);
  const [jaw, setJaw] = useState({ open: 0, slide: 0 });
  const [flash, setFlash] = useState(0);
  const [nextHint, setNextHint] = useState<number | undefined>();
  const hintTimer = useRef(0);
  const [live, setLive] = useState<Live>(NO_LIVE);
  const [cuts, setCuts] = useState<Record<string, CutEdit>>({});
  // Operations the operator removed: in the program already (skip), and marked since (skipDraft, for the next time it is made).
  const [skip, setSkip] = useState<string[]>([]);
  const [skipDraft, setSkipDraft] = useState<string[]>([]);
  const [skipLabels, setSkipLabels] = useState<Record<string, string>>({});
  // What each deleted operation was (you: a deleted one stays in the lists, crossed out, until restored), by key.
  type GoneOp = { side: string; code: string; tool: number; type: string; diameter: number; length: number; purpose: Purpose };
  const [gone, setGone] = useState<Record<string, GoneOp>>({});
  // The clamping whose settings are open (its OP's settings button, or Adjust): after a program is made, clamping 1's
  // parallels editor opens only so (you: never just by going to OP10).
  const [setupOpen, setSetupOpen] = useState<number | null>(null);
  // Tools changed by hand, by clamping side and the tool they replace (you: a tool change always applies, also after Make
  // again: where the plan made again still uses the old tool there, the new one takes its paths).
  const [toolSwaps, setToolSwaps] = useState<Record<string, { d: number; l: number; code?: string }>>({});
  // You (2026-12-03): of those, the ones of another Ø or kind the program shown was made with (its paths planned for
  // them: CamInput.swaps), by clamping side, the tool replaced and the new one's code.
  const [madeSwaps, setMadeSwaps] = useState<{ side: string; from: string; code: string }[]>([]);
  // The tool to show once that make is done (the one put in, else the one it was to replace): its clamping's side, its codes.
  const pickAfter = useRef<{ side: string; codes: string[] } | null>(null);
  // A drill's holes made in another clamping (you): by the side up it was made in and its code, the side up asked.
  const [moves, setMoves] = useState<{ from: string; code: string; to: string }[]>([]);
  // The operator's order of each clamping's tools (you: dragged in the list), by side: sent with every change by hand,
  // kept after Make again for the tools still there (program.ts reorderOps).
  const [opOrder, setOpOrder] = useState<Record<string, string[]>>({});
  const orderRef = useRef(opOrder);
  orderRef.current = opOrder;
  const editsRef = useRef<Record<string, OpEdit>>({});
  editsRef.current = opEdits;
  // The tool row being dragged, and the row it would land before.
  const [dragCode, setDragCode] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  // The changes since the program was made, newest last: listed by the one Make again button and undone one at a time,
  // newest first (the owner). A change can carry what the next make takes from it: a shop tool preferred, operations
  // left out; a typed cutting value or an operation removed is shown only while it is still pending.
  // now: in the program shown already (checked again); the others wait for Make again.
  // sideStock: the side stock the program shown was made with (one change for it, however many keys are typed).
  // part: one toolpath of an operation deleted (its key and number): off the list again when it is put back.
  // tool: a tool put in another's place and the program made again with it (its toolSwaps key): off the list if the planner refuses it.
  type Change = { id: number; label: string; undo?: () => void; swap?: { exclude: string; prefer: string }; skip?: Record<string, string>; cuts?: string; removed?: string; now?: true; sideStock?: number; jawGap?: number; shape?: string; hold?: true; part?: string; tool?: string };
  const [changes, setChanges] = useState<Change[]>([]);
  const changeId = useRef(0);
  // The later clampings' turns the program shown was made with (the panel's "until it is made again").
  const [madeTurns, setMadeTurns] = useState<Record<number, Pick<LaterX, 'flip' | 'quarter'>>>({});
  const turnsAsked = useRef<Record<number, Pick<LaterX, 'flip' | 'quarter'>>>({});
  const addChange = (c: Omit<Change, 'id'>) => setChanges((l) => [...l, { ...c, id: ++changeId.current }]);
  // Hand edits carried over to the next program made (where their operation is still in it).
  const carry = useRef<Record<string, OpEdit> | null>(null);
  // The last program as made (never one changed by hand): what carried edits are checked against.
  const plain = useRef<CamSummary | null>(null);
  // A clamping changed on a made program: listed, its Undo back to every hold choice as it was before this change.
  const holdChanged = (label: string) => {
    if (!result) return;
    // The later clampings' turns too (the change cleared them: resetLater).
    const was = { clamp1, stop1, later, laterX, turned };
    addChange({
      label,
      hold: true,
      undo: () => {
        setClamp1(was.clamp1);
        setStop1(was.stop1);
        setLater(was.later);
        setLaterX(was.laterX);
        setTurned(was.turned);
      },
    });
  };
  // What a clamping's change was, in words.
  // A later clamping's hold and spacers asked (its index, 0-based): the clampings after it hold what it leaves, their choices go.
  const askLater = (i: number, v: Hold | null, x: LaterX) => {
    holdChanged(holdLabel(i + 1, later[i], laterX[i] ?? {}, v, x));
    const keep = <T,>(l: Record<number, T>) => Object.fromEntries(Object.entries(l).filter(([k]) => Number(k) < i)) as Record<number, T>;
    setLater((l) => ({ ...keep(l), ...(v !== null ? { [i]: v } : {}) }));
    setLaterX((l) => ({ ...keep(l), ...(Object.keys(x).length ? { [i]: x } : {}) }));
  };
  const holdLabel = (n: number, wasHold: Hold | undefined, wasX: LaterX, hold: Hold | null, x: LaterX): string => {
    if (hold === null && !Object.keys(x).length) return t('camAi.changes.own', { n });
    if (hold && JSON.stringify(hold) !== JSON.stringify(wasHold ?? null))
      return 'jaw' in hold ? t('camAi.changes.jaw', { n, mm: fmt(hold.jaw, 1) }) : 'step' in hold ? (hold.height ? t('camAi.changes.stepOn', { n, mm: fmt(hold.step, 1), cale: hold.height }) : t('camAi.changes.step', { n, mm: fmt(hold.step, 1) })) : hold.cale === 0 ? t('camAi.changes.table', { n }) : t('camAi.changes.parallels', { n, mm: fmt(hold.cale, 0) });
    if (x.side !== wasX.side) return x.side ? t('camAi.changes.side', { n, side: x.side }) : t('camAi.changes.own', { n });
    if (x.stop !== wasX.stop) return x.stop ? t('camAi.changes.stop', { n, mm: x.stop }) : t('camAi.changes.stopNone', { n });
    if (x.y !== wasX.y) return x.y === undefined ? t('camAi.changes.yAuto', { n }) : x.y ? t('camAi.changes.y', { n, mm: x.y }) : t('camAi.changes.yNone', { n });
    if (x.flip !== wasX.flip) return x.flip ? t('camAi.changes.flip', { n, axis: x.flip }) : t('camAi.changes.flipAuto', { n });
    if (x.quarter !== wasX.quarter) return t('camAi.changes.quarter', { n, deg: (x.quarter ?? 0) * 90 });
    return t('camAi.hold.changed', { n });
  };
  // A tool's row asked to be deleted (its clamping, its code): confirmed in a dialog, then made again without it.
  const [dropAsk, setDropAsk] = useState<{ i: number; code: string; tool: number } | null>(null);
  // The removed operations' paths, from the program before (shown faded), and the one picked in the list.
  const [ghosts, setGhosts] = useState<Live['paths']>([]);
  const [ghostOn, setGhostOn] = useState<string | null>(null);
  const pendingSkips = [...new Set([...skip, ...skipDraft])].filter((k) => skip.includes(k) !== skipDraft.includes(k)).length;
  // HAAS or FANUC, no machine (A089): the material sets the coolant.
  const [brandOwn, setBrandOwn] = useState<MachineBrand>('HAAS');
  const brand = inBatch?.part.brand ?? brandOwn;
  const setBrand = (v: MachineBrand) => (inBatch ? inBatch.onPart({ brand: v }) : setBrandOwn(v));
  // None until chosen (a default material warned against the default machine before anything was chosen).
  const [materialOwn, setMaterialOwn] = useState<CamMaterial | 'INOX' | 'OTHER' | ''>('');
  const material = inBatch ? inBatch.part.material : materialOwn;
  const setMaterial = (v: CamMaterial | 'INOX' | 'OTHER') => (inBatch ? inBatch.onPart({ material: v }) : setMaterialOwn(v));
  const [familyOwn, setFamilyOwn] = useState<Family>('ALU');
  const family = inBatch?.part.family ?? familyOwn;
  const setFamily = (v: Family) => (inBatch ? inBatch.onPart({ family: v }) : setFamilyOwn(v));
  const [sideStock, setSideStock] = useState(readSideStock);
  // The side stock as typed (null: as kept): only 0 to 0.5 mm is kept, anything else is said, never changed under the caret.
  const [sideText, setSideText] = useState<string | null>(null);
  const sideTextOk = sideText === null || (sideText.trim() !== '' && Number(sideText) >= 0 && Number(sideText) <= 0.5);
  // Clamping 1's jaw gap, kept and as typed (the same way).
  const [gapMm, setGapMm] = useState(readJawGap);
  const [gapText, setGapText] = useState<string | null>(null);
  const gapTextOk = gapText === null || (gapText.trim() !== '' && Number(gapText) >= JAW_GAP && Number(gapText) <= JAW_GAP_MAX);
  const [swap, setSwap] = useState<{ exclude: string[]; prefer: string[] }>({ exclude: [], prefer: [] });
  const [run, setRun] = useState<Run>({ state: 'idle' });
  // The simulation open, and how it opens: playing, on the weak spots or in the NX view.
  const worker = useRef<Worker | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const name = model ? model.name.replace(/\.(pdf|stl|step|stp)$/i, '') : '';
  // The name typed for the program's file (A091), for the part it was typed on; else the part's name.
  const [outName, setOutName] = useState<{ part: string; typed: string } | null>(null);
  // A problem report on this part (its picture taken when asked), and the list of every report (A087).
  const [reporting, setReporting] = useState<{ shot: Blob | null } | null>(null);
  const [reportsOpen, setReportsOpen] = useState(false);
  // Batch programming (A088): many parts at once, over this page (its own part kept).
  const [batchOpen, setBatchOpen] = useState(false);
  const [openReports, setOpenReports] = useState(0);
  const typedName = outName?.part === name ? outName.typed : '';
  // The file's name being typed in the header (null: not being changed); left with Escape: not kept.
  const [renaming, setRenaming] = useState<string | null>(null);
  const renameLeft = useRef(false);
  const fileName = safeFileName(typedName) ?? `${name || 'PROGRAMM'}.nc`;
  // The material the templates are taken for (inox waits for the operator's yes to MS).
  const templatesFor: CamMaterial | null = material === 'INOX' || material === '' ? null : material === 'OTHER' ? family : material;
  const cooling = templatesFor ? coolantFor(templatesFor) : null;
  // The outline's finishing lap is the engineers' way in aluminium and PC GF only (not offered for another material).
  const lapOffered = material === 'ALU' || material === 'PCGF';
  // The program's machine: the brand's, written with its rules (null: FANUC with an air material, refused).
  const machine = useMemo(() => (cooling ? brandMachine(brand, cooling, toolMachines, currentRegion().id) : null), [brand, cooling, toolMachines]);
  const refusedBrand = !!cooling && !machine;
  // No machine's inventory (A089): the shop's standard tools for the material and the tool database (catalog), with the
  // corner-rounding mills of Tool Inventory (you, 2026-12-04: the edge on a part's top is the corner-rounding mill's).
  const tools = useMemo(() => roundingMills(toolMachines.flatMap((m) => toolbox[m.id] ?? [])), [toolbox, toolMachines]);
  const busy = run.state === 'busy' || run.state === 'preparing';
  const picked = prep?.layouts[layout];
  // Clamping 1 turned by hand (its settings): its blank, its sides and its parallels as it lies so, never as picked.
  const chosen =
    picked && prep && turned[0]
      ? { ...picked, R: turned[0].R, side: upOf(turned[0].R), spin: false, size: [0, 1, 2].map((j) => [0, 1, 2].reduce((a, k) => a + Math.abs(turned[0].R[j * 3 + k]) * prep.size[k], 0)) as typeof picked.size }
      : picked;
  // A top plate's white face as a side of clamping 1 (0..5 as X-, X+, Y-, Y+, Z-, Z+): no stock on it, ever.
  const whiteAt = chosen && partType === 'topPlate' && white ? viseSide(chosen.R, white) : -1;
  // An empty box is no value (it counted as 0 without a word: hunt A1-12).
  const sideValue = (i: number) => (i === whiteAt ? 0 : String(sides[i]).trim() === '' ? NaN : Number(sides[i]));
  // What is added to the part in the vise's X, Y, Z (centred: half on each side).
  const excess: number[] | null = !chosen
    ? null
    : autoStock
      ? AUTO_EXCESS
      : stockMode === 'total'
        ? totals.map((v, k) => Number(v) - chosen.size[k])
        : [0, 1, 2].map((k) => sideValue(k * 2) + sideValue(k * 2 + 1));
  // Side by side: each side on its own (a side under 0 would put the blank's face inside the part).
  const sidesOk = autoStock || stockMode !== 'side' || [0, 1, 2, 3, 4, 5].every((i) => Number.isFinite(sideValue(i)) && sideValue(i) >= 0 && sideValue(i) <= 200);
  const excessOk = !!excess && sidesOk && excess.every((v) => Number.isFinite(v) && v >= 0 && v <= 200);
  const raw = prep && chosen && excess && excessOk ? (toModelAxes(chosen.R, excess).map((e, k) => prep.size[k] + e) as [number, number, number]) : null;
  // The blank side by side in clamping 1 (X-, X+, Y-, Y+, Z-, Z+): as typed, or where the planner puts Auto and totals
  // (clamp.ts); as the model's sides, and the blank it makes (model frame, centred on the part) that the 3D view draws.
  const shown = chosen && excess && raw ? (!autoStock && stockMode === 'side' ? [0, 1, 2, 3, 4, 5].map(sideValue) : blankSides(excess, whiteAt, gapMm)) : null;
  const shownSides = chosen && shown ? toModelSides(chosen.R, [0, 2, 4].map((i) => shown[i]), [1, 3, 5].map((i) => shown[i])) : null;
  const sideBlank = prep && shownSides ? { lo: prep.size.map((s, k) => -s / 2 - shownSides.lo[k]), hi: prep.size.map((s, k) => s / 2 + shownSides.hi[k]) } : null;
  // Clamping 1's parallels (clamp.ts, as the planner takes them): those the jaws hold the blank on, lowest first, and CAM AI's own.
  const lo1 = chosen && shown ? -(chosen.size[2] + shown[4]) : 0;
  const stockH1 = chosen && shown ? chosen.size[2] + shown[4] + shown[5] : 0;
  const cales1 = chosen && shown ? allowedCales(stockH1, lo1, chosen.size[2], gapMm).sort((p, q) => p - q) : [];
  // The 0.5 mm method (you): 6.5 mm under the part wanted (a 5 mm grip under the 1 mm gap), 4.5 taken (3 mm, yellow), less refused.
  const under1 = chosen && shown ? underStock(shown[4], gapMm) : null;
  // And 0.5 mm over the part to face (you), but on a top plate's white face.
  const topThin = !!chosen && !!shown && whiteAt !== 5 && shown[5] < TOP_MIN - 1e-6;
  const own1 = chosen && shown && cales1.length ? firstPick(stockH1, lo1, chosen.size[2], gapMm).cale : null;
  // The program made says what CAM AI used (its blank may have gone centred); before one, the page's own pick.
  const cale1 = clamp1 ?? (run.state === 'done' ? run.result.setups[0]?.cale : undefined) ?? own1;
  // Sent to the planner when typed side by side, or with the designer's parallels (the blank they were chosen for, never
  // the centred fallback); else it places Auto and totals itself, centred when that fails.
  const margins = shownSides && ((!autoStock && stockMode === 'side') || clamp1 !== null) ? shownSides : undefined;
  const side2 = second?.side ?? (chosen ? opposite(chosen.side) : '');
  const picking = !prep || busy ? null : !locked1 ? 0 : !locked2 ? 1 : null;
  const picks: FacePick[] = chosen ? [{ side: chosen.side, face: face1, locked: locked1 }, ...(locked1 ? [{ side: side2, face: second?.face, locked: locked2 }] : [])] : [];
  // Parallels that cannot hold the part are shown (yellow) but never made: why, if so.
  const refused1 = chosen && clamp1 !== null ? whyNot(clamp1, stockH1, lo1, chosen.size[2], gapMm) : null;
  const ready = !!prep && !!partType && !!chosen?.fits && locked1 && locked2 && !!raw && !!machine && !!templatesFor && !refused1 && under1 !== 'tooThin' && !topThin;

  // Made again over a program shown: the page as it was, and that program's plan, back on Stop (you: Stop cancels only
  // the new make); gone once the new one is made or fails. The make again runs on the worker that made the program (what
  // the clampings before the one changed cut is kept there); it sends that plan as it begins (plan). Only while it still
  // checks a change by hand is the new make given a new worker, this one kept aside (worker).
  const remake = useRef<{ run: Run; changes: Change[]; swap: typeof swap; cuts: typeof cuts; skip: string[]; skipDraft: string[]; skipLabels: Record<string, string>; live: Live; ghosts: Live['paths']; worker: Worker | null; plan: Plan | null; toolSwaps: typeof toolSwaps } | null>(null);
  const endRemake = () => {
    remake.current?.worker?.terminate();
    remake.current = null;
  };
  // A batch part's last plan made (its worker is freed while hidden): a change by hand restores it on a new worker.
  const keptPlan = useRef<Plan | null>(null);
  // Each make, counted: one stopped while the tool database loads never goes on to make.
  const makeSeq = useRef(0);
  // The worker reads a model or makes a program: a new one is then needed (it cannot be stopped another way).
  const workerBusy = useRef(false);
  // Helpers planning the hold suggestion's sides side by side (each a CAM worker of its own): stopped with their make.
  const helpers = useRef<Worker[]>([]);
  const endHelpers = () => {
    for (const h of helpers.current) h.terminate();
    helpers.current = [];
  };
  useEffect(
    () => () => {
      worker.current?.terminate();
      remake.current?.worker?.terminate();
      endHelpers();
    },
    [],
  );

  /**
   * The hold suggestion's sides not known yet (camProgram plans them in turn), planned side by side on the cores this
   * computer has to spare (at most 3: each holds the part in memory). Answered when the first side in order that holds is
   * known, or every side is: the worker then finishes the make as camProgram would.
   */
  const tryHolds = (w: Worker, part: { name: string; bytes: Uint8Array }, tries: TryRequest['input'][], known: (boolean | undefined)[]) => {
    endHelpers();
    const res = [...known];
    const queue = tries.map((_, i) => i).filter((i) => known[i] === undefined);
    let finished = false;
    const finish = () => {
      finished = true;
      endHelpers();
      w.postMessage({ type: 'tried', good: res.map((g) => g ?? null) });
    };
    const settle = () => {
      if (finished) return;
      for (const g of res) {
        if (g === true) return finish();
        if (g === undefined) return;
      }
      finish();
    };
    const run = (h: Worker) => {
      const i = queue.shift();
      if (i === undefined || finished) return h.terminate();
      const done = (good: boolean | null) => {
        // A helper that could not plan its side (it failed to load, ran out of memory): the worker plans the sides not known.
        if (good === null) return finished || finish();
        res[i] = good;
        settle();
        run(h);
      };
      h.onmessage = (e: MessageEvent<CamMessage>) => e.data.type === 'held' && done(e.data.good);
      h.onerror = () => done(null);
      h.postMessage({ type: 'try', model: { name: part.name, bytes: part.bytes.slice() }, input: tries[i] });
    };
    // Memory too: a computer with under 8 GB (as the browser says; not every browser does) gets one helper.
    const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
    const n = Math.max(1, Math.min(memory < 8 ? 1 : 3, (navigator.hardwareConcurrency || 2) - 1, queue.length));
    for (let k = 0; k < n; k++) {
      const h = new Worker(new URL('../lib/cam/cam.worker.ts', import.meta.url), { type: 'module' });
      helpers.current.push(h);
      run(h);
    }
    settle();
  };

  const newWorker = () => {
    // Idle, the worker is kept: it holds this part's model and what its clampings cut, for the next make.
    if (worker.current && !workerBusy.current && pendingEdits.current === 0) {
      workerBusy.current = true;
      return worker.current;
    }
    worker.current?.terminate();
    endHelpers();
    workerBusy.current = true;
    // A worker replaced or failed answers no edit sent to it: nothing is being checked any more.
    pendingEdits.current = 0;
    setChecking(false);
    const w = new Worker(new URL('../lib/cam/cam.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onerror = () => {
      if (worker.current === w) endRemake();
      w.terminate();
      worker.current = null;
      workerBusy.current = false;
      pendingEdits.current = 0;
      setChecking(false);
      setRun({ state: 'error', error: 'failed' });
    };
    return w;
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MODEL_MAX_BYTES) return setRun({ state: 'error', error: 'tooBig' });
    load({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
  };
  /** A part's model read anew: nothing of the part before goes on with it. */
  const load = (m: Model) => {
    endRemake();
    setModel(m);
    setChanges([]);
    // A new part starts with Measure off: a face click picks its top (hunt C1-13).
    setMeasuring(false);
    setMeasured(null);
    // Nothing by hand from the part before goes on with this one (a review: they reached its program).
    setOpEdits({});
    setGone({});
    setToolSwaps({});
    setMadeSwaps([]);
    setMoves([]);
    setOpOrder({});
    setTurned({});
    orderRef.current = {};
    editsRef.current = {};
    setEditsDropped(false);
    setEditRefused(false);
    carry.current = null;
    plain.current = null;
    setPrep(null);
    setPrepStep(null);
    setShapePicking(false);
    setShapeAt(null);
    setViews([]);
    setFace1(undefined);
    setFinishWalls([]);
    setPickWalls(false);
    setDeburr(false);
    setOutlineLap(false);
    setOneRing(false);
    setTexts([]);
    setSetupCount(undefined);
    setSetupForce(false);
    setPlacing(false);
    setShapeOn(null);
    setShapeHover(null);
    setShapeIgnore([]);
    setShapeMove([]);
    setWhite(undefined);
    setPickWhite(false);
    setLocked1(false);
    setSecond(null);
    setLocked2(false);
    setPickNote('');
    setTotals(['', '', '']);
    setClamp1(null);
    setStop1(0);
    setLater({});
    setLaterX({});
    setJaw({ open: 0, slide: 0 });
    setLive(NO_LIVE);
    setCuts({});
    setDraft({});
    setSkip([]);
    setSkipDraft([]);
    setSkipLabels({});
    setSwap({ exclude: [], prefer: [] });
    setRun({ state: 'preparing' });
    // Read in the worker: the model, its name and family from the PDF, the ways it can lie.
    const w = newWorker();
    w.onmessage = (e: MessageEvent<CamMessage>) => {
      const msg = e.data;
      workerBusy.current = false;
      if (msg.type === 'error') {
        w.terminate();
        worker.current = null;
        return setRun({ state: 'error', error: msg.error });
      }
      if (msg.type === 'step') return setPrepStep({ step: msg.step, shapes: msg.shapes, isStep: /\.(step|stp)$/i.test(m.name) });
      if (msg.type !== 'prepared') return;
      setPrepStep(null);
      setPrep(msg);
      setCornerShow(true);
      setCornerOff(false);
      // In a batch, the type read from the part fills the batch's only when none was chosen there.
      if (batchRef.current) {
        if (msg.partType) batchRef.current.onPart({ partType: msg.partType }, true);
      } else setPartTypeOwn(msg.partType ?? '');
      const first = Math.max(0, msg.layouts.findIndex((l) => l.fits));
      setLayout(first);
      setTotals(msg.layouts[first].size.map((v, k) => String(Math.round((v + AUTO_EXCESS[k]) * 10) / 10)));
      setRun({ state: 'idle' });
      // The pictures after the page has shown the steps (one offscreen renderer, a moment).
      // A batch part's pictures sharper: its list shows them big (you, 2026-12-04).
      setTimeout(() => setViews(renderViews(msg.tris, msg.layouts.map((l) => l.R), batchRef.current ? 240 : 168, document.documentElement.classList.contains('dark'))), 30);
    };
    w.postMessage({ type: 'prepare', model: { name: m.name, bytes: m.bytes.slice() } });
  };
  // A batch part reads its model as it is first shown or kept (CamBatch mounts it when a slot is free).
  useEffect(() => {
    if (inBatch) load(inBatch.model);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** A change by hand checked again on the plan the worker kept, or refused: true when the message was one of those. */
  const editReply = (m: CamMessage): boolean => {
    if (m.type === 'edited') {
      const sent = sentEdits.current.shift();
      if (sent) checkedEdits.current = { edits: sent.edits, order: sent.order };
      pendingEdits.current = Math.max(0, pendingEdits.current - 1);
      setChecking(pendingEdits.current > 0);
      // The operation just changed stays picked, under its new tool if its tool was changed (its key does not change).
      const key = following.current;
      following.current = null;
      const i = key ? m.result.setups.findIndex((s) => s.ops.some((o) => o.key === key)) : -1;
      if (i >= 0) setSel({ kind: 'tool', i, code: m.result.setups[i].ops.find((o) => o.key === key)!.code, op: key! });
      setRun({ state: 'done', result: m.result });
      return true;
    }
    const refused = m.type === 'error' ? sentEdits.current.shift() : undefined;
    if (!refused) return false;
    // A change by hand refused (out of range, a tool gone): back to the edits the program shown was checked with;
    // that program and the plan the worker keeps stay, and the refused change is neither listed nor made again.
    const back = checkedEdits.current;
    setOpEdits(back.edits);
    editsRef.current = back.edits;
    setOpOrder(back.order);
    orderRef.current = back.order;
    following.current = null;
    setChanges((l) => l.filter((c) => !c.now || c.id <= refused.id));
    pendingEdits.current = Math.max(0, pendingEdits.current - 1);
    setChecking(pendingEdits.current > 0);
    setEditRefused(true);
    return true;
  };

  const stop = () => {
    makeSeq.current++;
    endHelpers();
    // A make under way stops with its worker; one not begun yet (the tool database still loading) leaves it holding the plan.
    const making = workerBusy.current;
    if (making) {
      worker.current?.terminate();
      worker.current = null;
    }
    workerBusy.current = false;
    const was = remake.current;
    remake.current = null;
    pickAfter.current = null;
    if (!was) return setRun({ state: 'idle' });
    // The program shown before, its changes as listed and its plan (for changes by hand): on the worker kept aside, or
    // given to a new one (the one making was stopped with it).
    if (was.worker) worker.current = was.worker;
    else if (making && was.plan) {
      const w = newWorker();
      workerBusy.current = false;
      w.onmessage = (e: MessageEvent<CamMessage>) => void editReply(e.data);
      w.postMessage({ type: 'restore', plan: was.plan });
    }
    setRun(was.run);
    setChanges(was.changes);
    // A tool put in for the make stopped (made again at once with it) goes with it.
    setToolSwaps(was.toolSwaps);
    setSwap(was.swap);
    setCuts(was.cuts);
    setSkip(was.skip);
    setSkipDraft(was.skipDraft);
    setSkipLabels(was.skipLabels);
    setLive(was.live);
    setGhosts(was.ghosts);
  };

  const generate = async (with_ = swap, edits = cuts, skips = skip, force = setupForce, swapsAll = toolSwaps) => {
    // Every clamping choice this program is made with, as typed (no reading of what CAM AI would have chosen).
    const holdAsked = holdKey;
    // The hand edits Make again carries (this make only), and the program they were made on.
    const carrying = carry.current;
    carry.current = null;
    const before = plain.current;
    if (!model || !machine || !ready || !chosen || !templatesFor || !partType) return;
    // The page as this render has it, before Make again changed it (its setters take effect on the next render).
    endRemake();
    if (run.state === 'done') {
      const aside = pendingEdits.current > 0 ? worker.current : null;
      // A batch part's worker may be gone (freed while hidden): the plan kept here is what Stop goes back to.
      remake.current = { run, changes, swap, cuts, skip, skipDraft, skipLabels, live, ghosts, worker: aside, plan: inBatch ? keptPlan.current : null, toolSwaps };
      if (aside) worker.current = null;
    }
    setRun({ state: 'busy', done: 0, of: 1 });
    const seq = ++makeSeq.current;
    // The shop's tool database as it is now (it may have changed since): never a program made without it.
    let db: StoredToolDb;
    try {
      db = await loadToolDb();
    } catch {
      if (seq !== makeSeq.current) return;
      endRemake();
      return setRun({ state: 'error', error: 'toolDb' });
    }
    if (seq !== makeSeq.current) return;
    setToolDb(db);
    // A tool changed by hand that the shop no longer has here (another machine, the database changed): not carried, said.
    const shelf = catalog(templatesFor, tools, { toolDb: db.db, fast });
    const swapsNow = Object.fromEntries(Object.entries(swapsAll).filter(([, x]) => !x.code || shelf.some((c) => c.code === x.code)));
    const swapsLost = Object.keys(swapsNow).length < Object.keys(swapsAll).length;
    // You (2026-12-03): one of another Ø or kind keeps no path: the planner plans with it (swaps), each by its clamping's
    // side and the tool it replaces. The others (the same Ø and kind) take the old tool's paths again once made, below.
    const sideOf = (k: string) => k.slice(0, k.indexOf('|'));
    const fromOf = (k: string) => k.slice(k.indexOf('|') + 1);
    const planned = Object.entries(swapsNow).filter(([k, x]) => !swapKeepsPath(fromOf(k), x));
    // An operation's key under the tool put in its tool's place: its name carries the Ø, then comes the code (a typed
    // tool's: handCode). Another kind of tool's operations have other names: those keys stay as they are.
    const mm2 = (v: number) => String(Math.round(v * 100) / 100);
    const keyUnder = (key: string, k: string, tool: { d: number; l: number; code?: string }) =>
      key.startsWith(`${sideOf(k)}|`) ? key.replace(`_${mm2(Number(fromOf(k).split('_')[1]))}MM|${fromOf(k)}|`, `_${mm2(tool.d)}MM|${tool.code ?? handCode(fromOf(k).split('_')[0], tool.d, tool.l)}|`) : key;
    const w = newWorker();
    // Edits sent to the worker just replaced are never answered: none counts as refused.
    sentEdits.current = [];
    setChecking(false);
    const speeds = speedsFor(machine.brand);
    const request: CamRequest = {
      model,
      material: templatesFor,
      tools,
      brand: machine.brand,
      // The material's coolant on every tool (A089).
      coolant: cooling === 'air' ? 'air' : 'flood',
      name: name.slice(0, 40),
      author: user?.username,
      raw,
      margins,
      stops: stop1 || Object.values(laterX).some((x) => x.stop) ? Array.from({ length: Math.max(0, ...Object.keys(laterX).map(Number)) + 1 }, (_, k) => (k === 0 ? stop1 || null : (laterX[k]?.stop ?? null))) : undefined,
      spacersY: Object.values(laterX).some((x) => x.y !== undefined) ? Array.from({ length: Math.max(0, ...Object.keys(laterX).map(Number)) + 1 }, (_, k) => laterX[k]?.y ?? null) : undefined,
      // The sides asked for clamping 3 and on (item 8); every clamping that carries a choice named by its side (as
      // made, when not asked), so its choices go with that side (program.ts: choiceAt).
      sides: (() => {
        // A clamping turned by hand asks for the side its turn puts up.
        const asked = [...Object.entries(laterX).filter(([k, x]) => Number(k) >= 2 && x.side).map(([k]) => Number(k)), ...Object.keys(turned).map(Number).filter((k) => k >= 2)];
        if (!asked.length) return undefined;
        const carried = [...Object.keys(laterX), ...Object.keys(later)].map(Number).filter((k) => k >= 2);
        const made = run.state === 'done' ? run.result.setups : [];
        return Array.from({ length: Math.max(...asked, ...carried) - 1 }, (_, j) => (turned[j + 2] ? upOf(turned[j + 2].R) : undefined) ?? laterX[j + 2]?.side ?? made[j + 2]?.side ?? '').filter(Boolean);
      })(),
      turns: Object.values(laterX).some((x) => x.flip || x.quarter)
        ? Array.from({ length: Math.max(0, ...Object.keys(laterX).map(Number)) + 1 }, (_, k) => (laterX[k]?.flip || laterX[k]?.quarter ? { ...(laterX[k].flip ? { flip: laterX[k].flip } : {}), ...(laterX[k].quarter ? { quarter: laterX[k].quarter } : {}) } : null))
        : undefined,
      spacersYp: Y_PLUS && Object.values(laterX).some((x) => x.yp) ? Array.from({ length: Math.max(0, ...Object.keys(laterX).map(Number)) + 1 }, (_, k) => laterX[k]?.yp ?? null) : undefined,
      clamps: clamp1 !== null || Object.keys(later).length ? Array.from({ length: Math.max(0, ...Object.keys(later).map(Number)) + 1 }, (_, k) => (k === 0 ? clamp1 : (later[k] && 'cale' in later[k] ? later[k].cale : null))) : undefined,
      jawRests: Object.values(later).some((h) => 'jaw' in h) ? Array.from({ length: Math.max(0, ...Object.keys(later).map(Number)) + 1 }, (_, k) => (later[k] && 'jaw' in later[k] ? later[k].jaw : null)) : undefined,
      // The thickness where the parallels touch the part, typed or picked (you; "UNTERLAGE IN EP").
      steps: Object.values(later).some((h) => 'step' in h) ? Array.from({ length: Math.max(0, ...Object.keys(later).map(Number)) + 1 }, (_, k) => (later[k] && 'step' in later[k] ? later[k].step : null)) : undefined,
      // You (A063): the parallels' height chosen under a step picked on the part.
      stepCales: Object.values(later).some((h) => 'step' in h && h.height) ? Array.from({ length: Math.max(0, ...Object.keys(later).map(Number)) + 1 }, (_, k) => (later[k] && 'step' in later[k] ? (later[k].height ?? null) : null)) : undefined,
      partType,
      // Clamping 1 turned by hand: the side its turn puts up (the turn itself in frames).
      orient: turned[0] ? { side: upOf(turned[0].R), spin: false } : { side: chosen.side, spin: chosen.spin },
      frames: Object.keys(turned).length ? Array.from({ length: Math.max(...Object.keys(turned).map(Number)) + 1 }, (_, k) => turned[k]?.R ?? null) : undefined,
      sideStock: sideStock || undefined,
      jawGap: gapMm,
      moves: moves.length ? moves : undefined,
      swaps: planned.length ? planned.map(([k, to]) => ({ side: sideOf(k), from: fromOf(k), to })) : undefined,
      ignoreShapes: shapeIgnore.length ? shapeIgnore : undefined,
      moveShapes: shapeMove.length ? shapeMove : undefined,
      exclude: with_.exclude,
      prefer: with_.prefer,
      second: turned[1] ? upOf(turned[1].R) : second && second.side !== opposite(chosen.side) ? second.side : undefined,
      cuts: edits,
      toolDb: db.db,
      // An operation removed from a tool since changed to another Ø stays removed under the new one.
      skip: skips.map((key) => planned.reduce((x, [k, tool]) => keyUnder(x, k, tool), key)),
      finish: finishTris.length ? finishTris : undefined,
      texts: texts.length ? texts : undefined,
      fast: fast || undefined,
      // Each only where it is offered (the planner holds to the same: the lap's materials, the trial's part type).
      deburr: deburr || undefined,
      outlineLap: (outlineLap && lapOffered) || undefined,
      oneRing: (oneRing && partType === 'sealCage') || undefined,
      setupCount,
      setupForce: (setupCount !== undefined && force) || undefined,
      white: partType === 'topPlate' ? white : undefined,
      limits: { maxRpm: machine.maxRpm ?? DEFAULT_LIMITS.maxRpm, maxFeed: machine.maxFeed ?? DEFAULT_LIMITS.maxFeed },
      speeds: { rapid: machine.rapid ?? speeds.rapid, toolChange: machine.toolChange ?? speeds.toolChange },
      // A batch part frees its worker once made: the plan comes back to be checked against on a new one.
      ...(inBatch ? { sendPlan: true as const } : {}),
    };
    w.onmessage = (e: MessageEvent<CamMessage>) => {
      const m = e.data;
      if (m.type === 'progress') return setRun({ state: 'busy', done: m.done, of: m.of });
      if (m.type === 'kept') {
        keptPlan.current = m.plan;
        return;
      }
      if (m.type === 'prepared' || m.type === 'step') return;
      if (m.type === 'live') return setLive((l) => liveStep(l, m.e));
      // The hold suggestion's sides, planned side by side; in a batch the worker plans them itself (the cores make other parts).
      if (m.type === 'tries') return inBatch ? w.postMessage({ type: 'tried', good: m.tries.map(() => null) }) : tryHolds(w, model, m.tries, m.known);
      if (m.type === 'held') return;
      // The plan of the program shown, as this make again begins on its worker: back on Stop.
      if (m.type === 'plan') {
        if (remake.current) remake.current.plan = m.plan;
        return;
      }
      // Changes by hand, checked again on the plan the worker kept (or refused).
      if (m.type === 'edited' || (m.type === 'error' && sentEdits.current.length)) return void editReply(m);
      workerBusy.current = false;
      if (m.type === 'error') {
        endHelpers();
        w.terminate();
        worker.current = null;
        pendingEdits.current = 0;
        setChecking(false);
        endRemake();
        return setRun({ state: 'error', error: m.error });
      }
      // Made: the worker stays, holding the plan, for changes by hand (items 10 and 11); a new make drops the old ones.
      endRemake();
      setRun({ state: 'done', result: m.result });
      plain.current = m.result;
      madeHold.current = holdAsked;
      // What this make leaves in the shapes, when no operation is removed: what a removed one may not lose (hunt B1-1).
      // Nor one made with a tool put in by hand: what its hole keeps (a smaller drill) is a change to accept, not the planner's own.
      if (!skips.length && !planned.length) madeLeft.current = { model, left: new Set(m.result.notes.flatMap((n) => (n.key === 'shapeLeft' && n.i !== undefined ? [n.i] : []))) };
      // A tool put in by hand the planner could not use (its note says why) is asked no more, and is off the list of changes.
      const off = new Set(m.result.notes.flatMap((n) => (n.key === 'swapUnknown' || n.key === 'swapKind' || n.key === 'swapNoHole' || n.key === 'swapRefused' ? [`${n.side}|${n.code}`] : [])));
      if (off.size) {
        setToolSwaps((w) => Object.fromEntries(Object.entries(w).filter(([k]) => !off.has(k))));
        setChanges((l) => l.filter((c) => !c.tool || !off.has(c.tool)));
      }
      setMadeSwaps(planned.filter(([k]) => !off.has(k)).map(([k, x]) => ({ side: sideOf(k), from: fromOf(k), code: x.code ?? handCode(fromOf(k).split('_')[0], x.d, x.l) })));
      // The tool just changed stays picked, under the one now in its place (its operations have that one's names).
      const want = pickAfter.current;
      pickAfter.current = null;
      const wi = want ? m.result.setups.findIndex((st) => st.side === want.side) : -1;
      const wc = want?.codes.find((c) => m.result.setups[wi]?.ops.some((o) => o.code === c));
      if (wc) setSel({ kind: 'tool', i: wi, code: wc });
      checkedEdits.current = { edits: {}, order: {} };
      sentEdits.current = [];
      setEditRefused(false);
      setMadeTurns(turnsAsked.current);
      // The tools changed by hand, on every operation of the new plan that still uses the old tool in that clamping.
      const swapped: Record<string, OpEdit> = {};
      for (const [k, tool] of Object.entries(swapsNow)) {
        const [side, code] = [sideOf(k), fromOf(k)];
        // (Not one the planner planned with: its operations are the new tool's own already.)
        if (planned.some(([p]) => p === k)) continue;
        for (const st of m.result.setups) if (st.side === side) for (const o of st.ops) if (o.code === code) swapped[o.key] = { tool };
      }
      // A tool changed by hand keeps its place in the order asked: made again with the one that took its paths, the
      // operations of that one stand there now.
      for (const [k, tool] of Object.entries(swapsNow)) {
        const side = sideOf(k);
        const list = orderRef.current[side];
        const st = m.result.setups.find((x) => x.side === side);
        if (!list || !st) continue;
        const keys = new Set(st.ops.map((o) => o.key));
        const moved = list.map((key) => {
          const now = keyUnder(key, k, tool);
          return !keys.has(key) && keys.has(now) ? now : key;
        });
        if (moved.some((key, n) => key !== list[n])) orderRef.current = { ...orderRef.current, [side]: moved };
      }
      if (orderRef.current !== opOrder) setOpOrder(orderRef.current);
      // The order dragged, for the operations this program still has in that clamping.
      const ordered = Object.entries(orderRef.current).some(([side, keys]) => m.result.setups.some((st) => st.side === side && st.ops.some((o) => keys.includes(o.key))));
      if (carrying || Object.keys(swapped).length || ordered) {
        // Changes by hand go on with the new program where their operation is the same cut (its lines as made match:
        // a key only counts operations of one name and tool, so after a re-plan it can name another cut) in a clamping
        // with the same side and frame (a move is in the clamping's own X, Y, Z: turned, it would cut elsewhere, a
        // review found); the rest are said gone.
        const clampingOf = (r: CamSummary, key: string) => r.setups.find((x) => x.ops.some((o) => o.key === key));
        const same = (key: string) => {
          const [a, b] = [before && clampingOf(before, key), clampingOf(m.result, key)];
          const sig = (x: CamSummary['setups'][number]) => x.ops.find((o) => o.key === key)!.sig;
          return !!a && !!b && a.side === b.side && a.R.every((v, k) => Math.abs(v - b.R[k]) < 1e-9) && sig(a) === sig(b);
        };
        const kept = Object.fromEntries(Object.entries(carrying ?? {}).filter(([k]) => same(k)));
        const keep: Record<string, OpEdit> = { ...kept };
        for (const [k, e] of Object.entries(swapped)) keep[k] = { ...keep[k], ...e };
        if (Object.keys(keep).length || ordered) applyEdits(keep, '');
        else setOpEdits({});
        setEditsDropped(swapsLost || Object.keys(kept).length < Object.keys(carrying ?? {}).length);
      } else
        setOpEdits((was) => {
          if (Object.keys(was).length || swapsLost) setEditsDropped(true);
          return {};
        });
      setAccepted(false);
      // A later clamping's hold the program refused (its note says so) is asked no more: its panel shows the hold used,
      // the 3D view no longer previews it, and the next make does not ask it again.
      setLater((l) => {
        const kept = Object.fromEntries(Object.entries(l).filter(([k, h]) => !m.result.notes.some((n) => n.setup === Number(k) + 1 && refusedHold(n, h))));
        return Object.keys(kept).length === Object.keys(l).length ? l : kept;
      });
      // A part record for the learning records (Admin > Data). Best effort; only programs that
      // passed every check (a failed run would teach the wrong thing).
      // Never one made with a tool put in by hand (a hole of another Ø the check does not see would teach the wrong thing).
      if (m.lesson && passed(m.result) && !planned.length) void api('/toolpath/lessons', { body: { kind: 'part', fileName, start: m.result.match, match: m.result.match, data: m.lesson }, timeoutMs: 120_000 }).catch(() => {});
    };
    setRun({ state: 'busy', done: 0, of: 1 });
    // What a removed operation cut: kept from the program it was in, to show where it was.
    setGhosts((g) => [...g.filter((p) => p.key && skips.includes(p.key) && !live.paths.some((q) => q.key === p.key)), ...live.paths.filter((p) => p.key && skips.includes(p.key))]);
    setLive(NO_LIVE);
    turnsAsked.current = Object.fromEntries(Object.entries(laterX).map(([k, x]) => [k, { flip: x.flip, quarter: x.quarter }]));
    w.postMessage(request);
  };

  const generateRef = useRef(generate);
  generateRef.current = generate;
  const result = run.state === 'done' ? run.result : null;
  // Leaving CAM AI (back, or Send to the remapper) keeps nothing of it: with a program made or being made, asked first.
  const [leaveAsk, setLeaveAsk] = useState<{ go: () => void; send: boolean; fresh?: boolean; change?: boolean; close?: boolean } | null>(null);
  // An opened program too (its changes by hand go with it: hunt B1-12).
  const leave = (go: () => void, send = false) => (result || busy || opened ? setLeaveAsk({ go, send }) : go());
  // New program over a program made: asked first, as leaving (the dialog's choices replace it at once; hunt A1-2).
  const askNew = (opener?: HTMLElement | null) => (result ? setLeaveAsk({ go: () => openDialog(opener ?? undefined), send: false, fresh: true }) : openDialog(opener ?? undefined));
  // The machine's own program, as Send and Process in the remapper give it (forMachine).
  const engineId = machine?.engine ?? '';
  const download = () => {
    if (!judged || !machine || checking || waiting || handTool || badNumber !== undefined || !(passed(judged, mayAccept) || allOwned)) return;
    // The material it was cut as (for OTHER the chosen family), as the program's header names it.
    downloadBlob(fileName, new Blob([forMachine(signed(judged.code), engineId, fileName, templatesFor ?? undefined)], { type: 'text/plain' }));
    countMade(judged.code, 'download');
  };
  const storeSideStock = (v: number) => {
    setSideStock(v);
    try {
      localStorage.setItem(SIDE_STOCK_KEY, String(v));
    } catch {
      /* a convenience: the default works without it */
    }
  };
  // The part type and the side stock are what the program is made for: changed on a program made, listed until it is
  // made again (Download and Send wait), Undo back to what it was made with.
  const saveSideStock = (v: number) => {
    const ok = Number.isFinite(v) ? Math.min(0.5, Math.max(0, v)) : 0;
    if (result && ok !== sideStock && !changes.some((c) => c.sideStock !== undefined)) {
      const was = sideStock;
      addChange({ label: t('camAi.changes.sideStock', { mm: fmt(was, 2) }), sideStock: was, undo: () => storeSideStock(was) });
    }
    storeSideStock(ok);
  };
  const storeGap = (v: number) => {
    setGapMm(v);
    try {
      localStorage.setItem(JAW_GAP_KEY, String(v));
    } catch {
      /* a convenience: the default works without it */
    }
  };
  // As the side stock: one change for it on a program made, Undo back to what it was made with.
  const saveGap = (v: number) => {
    const ok = jawGap(v);
    if (result && ok !== gapMm && !changes.some((c) => c.jawGap !== undefined)) {
      const was = gapMm;
      addChange({ label: t('camAi.changes.jawGap', { mm: fmt(was, 2) }), jawGap: was, undo: () => storeGap(was) });
    }
    storeGap(ok);
  };
  const choosePartType = (v: PartType) => {
    const was = partType;
    setPartType(v);
    if (result && v !== was) addChange({ label: t('camAi.changes.partType', { type: t(`camAi.part.types.${v}`) }), undo: () => setPartType(was) });
  };

  // A face clicked on the model: the top of the setup being chosen.
  const pickFace = (side: string, face: string) => {
    if (!prep || !chosen) return;
    setPickNote('');
    if (picking === 0) {
      // The best way to lay it with that side up, keeping the quarter turn when it can.
      const ways = prep.layouts.map((l, i) => ({ l, i })).filter(({ l }) => l.side === side && l.fits);
      if (!ways.length) return setPickNote('noFit');
      const pick = ways.find(({ l }) => l.spin === chosen.spin) ?? ways[0];
      chooseLayout(pick.i, face);
    } else if (picking === 1) {
      if (side === chosen.side) return setPickNote('same');
      setSecond({ side, face });
    }
  };
  const chooseLayout = (i: number, face?: string) => {
    setLayout(i);
    setFace1(face);
    // Which faces are walls depends on how the part lies: picks for another layout would be stale.
    if (i !== layout) setFinishWalls([]);
    setSecond(null);
    setLocked2(false);
    // Parallels chosen for another way of lying are not for this one, nor turns by hand.
    if (i !== layout) {
      setClamp1(null);
      setStop1(0);
      setLater({});
      setLaterX({});
      setTurned({});
      setMoves([]);
      setShapeMove([]);
    }
    if (prep) setTotals(prep.layouts[i].size.map((v, k) => String(Math.round((v + AUTO_EXCESS[k]) * 10) / 10)));
  };

  // The browser's selected item, what the properties panel edits.
  const [sel, setSel] = useState<Sel>({ kind: 'part' });
  // Leaving the clamping whose settings are open closes them.
  useEffect(() => {
    if (setupOpen !== null && (sel.kind !== 'setup' || sel.i !== setupOpen)) setSetupOpen(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel.kind, sel.kind === 'setup' ? sel.i : -1]);
  // A program opened from a file (an engineer's): shown and changed by hand in its own view (CamOpened).
  const [opened, setOpened] = useState<{ name: string; code: string } | null>(null);
  // Reload or closing the tab with a program made or being made, or one opened: the browser asks first (hunts A1-5, R2A-6).
  useEffect(() => {
    // A batch asks for all its parts (CamBatch).
    if (inBatch || (!result && !busy && !opened)) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [result, busy, opened]);
  const [openError, setOpenError] = useState(false);
  const programRef = useRef<HTMLInputElement>(null);
  const openProgram = async (file: File | undefined) => {
    if (!file) return;
    setOpenError(false);
    const text = await file.text();
    // A program: G-code lines with moves, not a 3D model or a document.
    if (file.size > 8_000_000 || !/\bG0?[0123]\b/.test(text) || /\u0000/.test(text)) return setOpenError(true);
    setOpened({ name: file.name, code: text.replace(/\r\n?/g, '\n') });
  };
  // The panels (you: collapsed with [ and ], remembered); under 1400 px the inspector, under 1100 px the tools, are drawers.
  const [leftOpen, setLeftOpen] = useStoredFlag(TOOLS_PANEL_KEY, true);
  const [rightOpen, setRightOpen] = useStoredFlag(INSPECTOR_KEY, true);
  const [leftDrawer, setLeftDrawer] = useState(false);
  const [rightDrawer, setRightDrawer] = useState(false);
  const width = useWindowWidth();
  const wide = width >= 1400;
  const narrow = width < 1100;
  // The clamping whose tools the list shows, when no tool or clamping is picked.
  const [opTab, setOpTab] = useState(0);
  // The NX view in the simulation (every path over the finished part).
  const [nx, setNx] = useState(false);
  // A tool right-clicked: its card opens on changing it.
  const [swapAsk, setSwapAsk] = useState<string | null>(null);
  // Measuring the model in the view, as in a CAD program (before or after a program is made).
  const [measuring, setMeasuring] = useState(false);
  // Codes made by CAM AI: its programs that left the app (downloaded or sent to the remapper), each counted once by the
  // server (the program's SHA-256); null until read, and stays so if it cannot be (the counter is then not shown).
  const [madeCount, setMadeCount] = useState<number | null>(null);
  useEffect(() => {
    if (inBatch) return;
    let alive = true;
    api<{ count: number }>('/lab/made').then((r) => alive && setMadeCount(r.count), () => {});
    api<{ reports: { doneAt: number | null }[] }>('/lab/reports').then((r) => alive && setOpenReports(r.reports.filter((x) => x.doneAt === null).length), () => {});
    return () => {
      alive = false;
    };
  }, []);
  const countMade = (code: string, via: 'download' | 'send') => {
    void crypto.subtle
      .digest('SHA-256', new TextEncoder().encode(code))
      .then((buf) => api<{ count: number }>('/lab/made', { method: 'POST', body: { hash: [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join(''), via } }))
      .then((r) => setMadeCount(r.count), () => {});
  };
  // Naming shapes (the Shape button): a click on a surface picks its exact face and the shape it belongs to (null: none).
  const [shapePicking, setShapePicking] = useState(false);
  const [shapeAt, setShapeAt] = useState<{ face: number; i: number | null } | null>(null);
  const pickShapeAt = (tri: number) => {
    const face = prep?.faceOf?.[tri] ?? -1;
    if (face < 0) return setShapeAt(null);
    const i = prep?.features?.findIndex((f) => f.faces.includes(face)) ?? -1;
    setShapeAt({ face, i: i >= 0 ? i : null });
  };
  // The picked shape's triangles (or the face's alone), shown pink as the shapes list shows a row.
  const pickedTris = useMemo(() => {
    const faceOf = prep?.faceOf;
    if (!shapePicking || !shapeAt || !faceOf) return undefined;
    const ids = new Set(shapeAt.i !== null ? prep!.features![shapeAt.i].faces : [shapeAt.face]);
    const out: number[] = [];
    for (let k = 0; k < faceOf.length; k++) if (ids.has(faceOf[k])) out.push(k);
    return out;
  }, [shapePicking, shapeAt, prep]);
  const [fitKey, setFitKey] = useState(0);
  // A tool picked in a made program: the simulation at its first move in that clamping (a new pick asks again).
  const focusSeq = useRef(0);
  // The simulation played or moved by hand into another clamping: its tab and chip follow, a tool picked in another
  // clamping is let go (the inspector showed it while another one was simulated). Kept with the program it was on: a
  // program made again (the simulation started anew) is still sent to it.
  const followed = useRef<{ sel: Sel; run: Run } | null>(null);
  const selNow = useRef(sel);
  selNow.current = sel;
  const followSim = (i: number) => {
    setOpTab(i);
    const s = selNow.current;
    if ((s.kind !== 'setup' && s.kind !== 'tool') || s.i === i) return;
    const next: Sel = { kind: 'setup', i };
    followed.current = { sel: next, run };
    setSel(next);
  };
  // Or a later clamping picked: the part as the clampings before left it, the finished part over it (you, Beta 2).
  const focusTool = useMemo(() => {
    if (run.state !== 'done') return null;
    // Picked by the simulation itself (played or moved there): it is there already.
    if (followed.current?.sel === sel && followed.current.run === run) return null;
    // Clamping 1 too (its parallels editor opens only from its settings now).
    if (sel.kind === 'setup' && run.result.setups[sel.i]) return { setup: sel.i, key: ++focusSeq.current };
    if (sel.kind !== 'tool') return null;
    const op = run.result.setups[sel.i]?.ops.find((o) => o.code === sel.code);
    return op ? { setup: sel.i, tool: op.tool, key: ++focusSeq.current } : null;
  }, [run, sel]);
  const [simFocus, setSimFocus] = useState<SimFocus | null>(null);
  useEffect(() => {
    if (focusTool) setSimFocus(focusTool);
  }, [focusTool]);
  // You (2026-12-03): one toolpath of an operation picked (a click on it in the simulation, or in its tool's list), by
  // the operation's key and the toolpath's number as made; and the one pointed at in the list, shown bright meanwhile.
  const [partPick, setPartPick] = useState<{ key: string; part: number } | null>(null);
  const [partShow, setPartShow] = useState<{ key: string; part: number } | null>(null);
  // What it is in the program shown (null: not in it, or deleted): its clamping, its operation, its lines there, and
  // how many of the operation's toolpaths are still in the program.
  const partOf = (p: { key: string; part: number } | null) => {
    for (const [i, st] of (p && result ? result.setups : []).entries()) {
      const o = st.ops.find((x) => x.key === p!.key);
      const lines = o?.parts?.[p!.part]?.lines;
      if (o && lines?.length) return { i, o, n: p!.part, lines, left: o.parts!.filter((x) => x.lines.length).length };
    }
    return null;
  };
  const partPicked = partOf(partPick);
  // Another program (made again, or changed by hand): its toolpaths are counted anew, the pick goes.
  useEffect(() => {
    setPartPick(null);
    setPartShow(null);
  }, [result?.code]);
  // Escape puts the pick away (not under an open menu or dialog, nor under the batch screen).
  useEffect(() => {
    if (!partPick || batchOpen || (inBatch && !inBatch.shown)) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role=dialog],[role=menu],[data-radix-popper-content-wrapper]')) setPartPick(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [partPick, batchOpen, inBatch?.shown]);
  // [ and ] fold the tool list and the inspector away (never while typing).
  useEffect(() => {
    // Only the page shown: the batch screen over this one, or a batch part not shown, leaves the panels alone.
    if (batchOpen || (inBatch && !inBatch.shown)) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))) return;
      if (document.querySelector('[role=dialog],[role=menu],[data-radix-popper-content-wrapper]')) return; // hunt C1-8
      if (e.key === '[') (narrow ? setLeftDrawer((x) => !x) : setLeftOpen(!leftOpen));
      if (e.key === ']') (wide ? setRightOpen(!rightOpen) : setRightDrawer((x) => !x));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  // The clamping editor: clamping 1 picked and confirmed, its blank known, nothing being made.
  // Measuring before a program keeps the vise: its bed, jaw faces and tops, and the stop are planes to measure to
  // (item 17). Once made, Measure goes to the simulation, as before.
  // Holds asked for and not made yet, by clamping: the simulation draws them whatever is picked (you: a tool of OP20
  // picked, or OP10 and back, kept the old parallels). Clamping 1's from its panel, the later ones' from theirs.
  const previews = useMemo(() => {
    const out: Record<number, { cale?: number; stop?: number; y?: number; yp?: number }> = {};
    if (run.state !== 'done') return out;
    // Made with exactly these choices: nothing is waiting, so nothing is a preview (it said "until made again" after it was).
    for (const k of holdKey === madeHold.current ? [] : new Set([...Object.keys(later), ...Object.keys(laterX)].map(Number))) {
      if (k === 0 || !(later[k] || laterX[k])) continue;
      const h = later[k];
      const step = h && 'step' in h ? h : undefined;
      out[k] = { cale: h && 'cale' in h ? (h as { cale: number }).cale : undefined, stop: laterX[k]?.stop ?? 0, y: laterX[k]?.y, yp: laterX[k]?.yp ?? 0, ...(step ? { step: step.step, height: step.height, bottom: restBottom[k] } : {}) };
    }
    const made0 = run.result.setups[0];
    const stop0 = Number(made0?.notes.join(' ').match(/(\d+) MM ZWISCHENLAGE IN X-/)?.[1] ?? 0);
    if (made0 && ((clamp1 !== null && clamp1 !== made0.cale) || laterX[0] || stop1 !== stop0)) out[0] = { cale: clamp1 ?? undefined, stop: stop1, y: laterX[0]?.y, yp: laterX[0]?.yp ?? 0 };
    return out;
  }, [run, later, laterX, clamp1, stop1, restBottom]);
  const clampMode = sel.kind === 'setup' && sel.i === 0 && locked1 && !!raw && !busy && (!measuring || !result) && cales1.length > 0 && (!result || setupOpen === 0);
  const [measureMode, setMeasureMode] = useState<MeasureMode>('faces');
  const [measured, setMeasured] = useState<Measurement>(null);
  const [dialog, setDialog] = useState(false);
  // What opened New program, focused again when it closes (no Dialog.Trigger: Radix would leave focus on the page).
  const dialogOpener = useRef<HTMLElement | null>(null);
  const openDialog = (from = document.activeElement as HTMLElement | null) => {
    dialogOpener.current = from;
    setDialog(true);
  };
  // The shop's tool database (item 20): loaded once, fresh again each time its dialog opens.
  const [toolDb, setToolDb] = useState<StoredToolDb>({ db: {}, by: {} });
  // The tool database as it is now, for changes by hand made after the program (a tool added since).
  const toolDbRef = useRef(toolDb);
  toolDbRef.current = toolDb;
  const [dbOpen, setDbOpen] = useState(false);
  useEffect(() => {
    // A batch part loads it when it is made (generate).
    if (!inBatch) loadToolDb().then(setToolDb, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Cutting values typed and not yet in the program: it must be made again before it goes out.
  const [draft, setDraft] = useState<Record<string, CutEdit>>({});
  const changed = Object.keys({ ...draft, ...cuts }).filter((k) => JSON.stringify(draft[k] ?? {}) !== JSON.stringify(cuts[k] ?? {}));
  const toolName = useToolName();
  // A part changed by hand may be accepted as it is (the tick), never what could hit the machine (safe()).
  const handEdited = Object.keys(opEdits).length > 0 || Object.values(opOrder).some((c) => c.length > 0);
  // Shapes the last make with no operation removed cut whole, now keeping material (an operation removed or deleted):
  // not like the model until accepted (hunt B1-1). CAM AI's own leftovers (ignored, a ball too big...) were left then too.
  // You (2026-12-01): CAM AI needs fewer clampings than asked (still asked: the select says so).
  const fewer = result?.notes.find((n) => n.key === 'setupsFewer' && n.count === setupCount) as { count: number; used: number } | undefined;
  const lostShapes = result && madeLeft.current?.model === model ? result.notes.filter((n) => n.key === 'shapeLeft' && n.i !== undefined && !madeLeft.current!.left.has(n.i)).length : 0;
  // An operation moved by hand (X, Y, Z or deeper): a cut under about 1 mm into the part is below what the check sees.
  const handMoved = Object.values(opEdits).some((e) => !!(e.dx || e.dy || e.dz || e.deeper));
  // You (2026-12-03): a drill put in by hand drills its holes at its own Ø ("the user knows better"): under about half
  // a mm the check does not see the difference, so the part is never 'like the model' alone: accepted by the tick.
  const handDrill = !!result?.setups.some((st) => st.ops.some((o) => !!o.sizes?.length && madeSwaps.some((x) => x.side === st.side && x.code === o.code)));
  const judged = result && (lostShapes || handMoved || handDrill) ? { ...result, ...(lostShapes ? { lost: lostShapes } : {}), ...(handMoved ? { blind: true } : {}), ...(handDrill ? { offSize: true } : {}) } : result;
  // Operations removed (made again without them) may leave what the operator finishes by hand: accepted so too (hunt B1-14).
  // You (A061): a cut into the part CAM AI could not lift clear: downloaded only once the operator accepts it.
  const cutInto = !!result?.notes.some((n) => n.key === 'cutInto');
  const mayAccept = (handEdited || madeSwaps.length > 0 || lostShapes > 0 || skip.length > 0 || cutInto) && accepted;
  // A tool changed by hand has no machine number: only the remapper gives it one (Send), never Download.
  const handTool = !!result?.setups.some((s) => s.ops.some((o) => o.code.endsWith('_HAND')));
  // The owner's rule: T and H a Haas takes (1-200), else no file (the remapper gives the tool a machine number).
  const badNumber = result ? badToolNumber(result, machine?.brand) : undefined;
  const verdict = useVerdictOrNull(judged, changed.length + pendingSkips, mayAccept);
  // The first side CAM AI suggests when a clamping holds badly with this one (camProgram: holdOther), as one of the ways it can lie.
  const holdOther = result?.notes.find((n) => n.key === 'holdOther');
  const holdAt = holdOther && prep ? [...prep.layouts.keys()].sort((a, b) => Number(prep.layouts[a].spin) - Number(prep.layouts[b].spin)).find((i) => prep.layouts[i].side === holdOther.side) ?? -1 : -1;
  const ok = !!verdict?.ok;
  // What still stands before the program can be made (the status bar says it).
  const next = !prep ? 'model' : !partType ? 'partType' : !locked1 ? 'setup1' : !locked2 ? 'setup2' : !raw || under1 === 'tooThin' || topThin ? 'stock' : !templatesFor ? 'material' : !machine ? 'cooling' : refused1 ? 'clamp' : null;
  // A setup picked again after a program was made: that program is no longer the one shown.
  const unlock = (k: 0 | 1) => {
    if (k === 0) {
      setLocked1(false);
      setSecond(null);
    }
    setLocked2(false);
    if (result) setRun({ state: 'idle' });
    setSel({ kind: 'setup', i: k });
  };
  // Another machine, material or stock: the program made (its tools, speeds, coolant, blank) is not for it.
  // set runs after the question: callers read an event's value first (the select is back on the old one by then, hunt R2A-1).
  const choose = (set: () => void) => {
    const go = () => {
      set();
      if (result) dropMade();
    };
    // A program made goes with a change of the part's settings: asked first (in New program, asked when it opened): hunt B1-13.
    if (result && !dialog) setLeaveAsk({ go, send: false, change: true });
    else go();
  };
  /** The program made put away, with every change by hand made on it. */
  const dropMade = () => {
    setRun({ state: 'idle' });
    // Later clampings' parallels were chosen on that program: their panels go with it.
    resetLater();
    // Every change by hand goes with it too, as the question says (hunt R2A-12).
    setChanges([]);
    setOpEdits({});
    setGone({});
    setToolSwaps({});
    setMadeSwaps([]);
    setMoves([]);
    setOpOrder({});
    orderRef.current = {};
    editsRef.current = {};
    carry.current = null;
    setCuts({});
    setDraft({});
    setSkip([]);
    setSkipDraft([]);
    setSkipLabels({});
    setSwap({ exclude: [], prefer: [] });
    setShapeIgnore([]);
    setShapeMove([]);
    setAccepted(false);
    // Its paths go from the view too (they stayed drawn: hunt R2C).
    setLive(NO_LIVE);
    setGhosts([]);
  };
  // The clamping editor (3D view, keys and buttons): taller or shorter parallels (none below the lowest), the part
  // back or toward the operator between the jaws, the moving jaw open or closed (pushing the part back to the fixed one).
  const refuse = () => setFlash((f) => f + 1);
  const clampAct = (act: ClampAct) => {
    if (act === 'up' || act === 'down') {
      const v = stepCale(cale1, act === 'up' ? 1 : -1);
      if (v === null) return refuse();
      // Later clampings hold what this one leaves: their choices go. A program made stays until it is made again
      // (one wheel notch must not throw it away), with Undo and Make again offered.
      holdChanged(v ? t('camAi.changes.parallels', { n: 1, mm: fmt(v, 0) }) : t('camAi.changes.table', { n: 1 }));
      setClamp1(v);
      resetLater();
      // The next taller parallels, faintly, for a moment.
      window.clearTimeout(hintTimer.current);
      setNextHint(stepCale(v, 1) ?? undefined);
      hintTimer.current = window.setTimeout(() => setNextHint(undefined), 1100);
      return;
    }
    const next = jawMove(jaw, act);
    if (next) setJaw(next);
    else refuse();
  };
  // A click on a wall: picked, or taken off again.
  const toggleWall = (wall: number[]) => choose(() => setFinishWalls((now) => (now.some((w) => w[0] === wall[0]) ? now.filter((w) => w[0] !== wall[0]) : [...now, wall])));
  // Make again with every change listed: a shop tool picked preferred, operations deleted or removed left out, typed
  // values used; changes by hand to operations (moved, deeper, a size typed) go on with the new program where their
  // operation is still in it.
  const makeAgain = () => remakeWith(setupForce);
  // force: the clampings asked even though CAM AI needs fewer (the question's Make N).
  // swapsNext: the tools changed by hand to make it with (one just put in: its state is set on the next render). Whether it began.
  const remakeWith = (force = setupForce, swapsNext = toolSwaps): boolean => {
    // Not makeable as set (a clamping refused, parallels too low...): the changes and their Undo stay, Download stays locked.
    if (!ready) return false;
    // The latest choice for each tool wins; back to CAM AI's tool (prefer '') cancels the ones before it.
    const picked = new Map<string, string>();
    for (const c of changes) if (c.swap) picked.set(c.swap.exclude, c.swap.prefer);
    // Preferred only, the old tool not left out (you: a tool change always applies; where the plan keeps the old tool,
    // the new one takes its paths, toolSwaps).
    const pr = [...picked.values()].filter(Boolean);
    const nextSwap = pr.length ? { exclude: swap.exclude, prefer: [...new Set([...swap.prefer, ...pr])] } : swap;
    const dropped = Object.assign({}, ...changes.map((c) => c.skip ?? {})) as Record<string, string>;
    const nextSkip = [...new Set([...skipDraft, ...Object.keys(dropped)])];
    if (Object.keys(dropped).length) setSkipLabels((l) => ({ ...l, ...dropped }));
    const hand: Record<string, OpEdit> = {};
    for (const [k, e] of Object.entries(opEdits)) {
      const rest: OpEdit = { ...e };
      delete rest.off;
      // A tool changed by hand comes back by its clamping and the tool it replaced (toolSwaps), never by this cut.
      delete rest.tool;
      if (Object.keys(rest).length) hand[k] = rest;
    }
    carry.current = Object.keys(hand).length ? hand : null;
    setChanges([]);
    setSwap(nextSwap);
    setCuts(draft);
    setSkipDraft(nextSkip);
    setSkip(nextSkip);
    generate(nextSwap, draft, nextSkip, force, swapsNext);
    return true;
  };
  const remakeRef = useRef(remakeWith);
  remakeRef.current = remakeWith;
  // You (2026-12-03): a tool put in another's place with another Ø or kind keeps no path: the program is made again at
  // once with it, like Make again (its progress and Stop, every change listed going into it, the other changes by hand
  // carried where their operation is still the same cut). Listed, its Undo forgets it and makes the program again
  // without it (on the page as it is then: remakeRef). Not makeable as set: it waits for Make again like any change.
  const swapAndMake = (key: string, next: typeof toolSwaps, label: string) => {
    const was = toolSwaps;
    const [side, from] = [key.slice(0, key.indexOf('|')), key.slice(key.indexOf('|') + 1)];
    const codeOf = (x: (typeof next)[string] | undefined) => (x ? [x.code ?? handCode(from.split('_')[0], x.d, x.l)] : []);
    setToolSwaps(next);
    pickAfter.current = { side, codes: [...codeOf(next[key]), from] };
    if (remakeWith(setupForce, next))
      addChange({
        now: true,
        tool: key,
        label,
        undo: () => {
          setToolSwaps(was);
          pickAfter.current = { side, codes: [...codeOf(was[key]), from] };
          if (!remakeRef.current(undefined, was)) addChange({ label: t('camAi.bar.swapUndone') });
        },
      });
    else addChange({ tool: key, label: t('camAi.bar.swapWaits'), undo: () => setToolSwaps(was) });
  };
  // Every clamping choice back exactly as the program shown was made with (turned back, a value typed back): its hold
  // changes go and Download opens again; the same choices make the same program (hunt B1-10).
  useEffect(() => {
    if (result && madeHold.current !== null && holdKey === madeHold.current) setChanges((l) => (l.some((c) => c.hold) ? l.filter((c) => !c.hold) : l));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdKey]);
  const shownChanges = changes.filter((c) => (c.cuts === undefined || changed.includes(c.cuts)) && (c.removed === undefined || (skipDraft.includes(c.removed) && !skip.includes(c.removed))));
  // You: every change reaches the program downloaded. Those that wait for Make again lock Download and Send until then.
  const waiting = shownChanges.some((c) => !c.now);

  // A lock with no row of its own: one row for it (you, 2026-12-04: any problem may be confirmed).
  const noteLock = result?.notes.find((n) => n.key === 'clampRefused' || n.key === 'clampAsk' || n.key === 'jawRefused' || n.key === 'floorHit' || (n.key === 'holdOther' && !result.setups[(n.setup ?? 0) - 1]?.byHand));
  // What the checks say, row by row (the status chip's popover). What the accept tick covers is no issue once ticked,
  // as Download then says (the chip stayed red: hunt R2C).
  const checks = result
    ? [
        { key: 'match', label: t('camAi.ws.check.match'), value: t('camAi.percent', { v: fmt(result.match * 100, 2) }), bad: result.match < 0.99 && !mayAccept },
        { key: 'size', label: t('camAi.ws.check.size'), value: t(result.sized ? 'camAi.ws.check.sizeOk' : 'camAi.ws.check.sizeBad'), bad: !result.sized && !mayAccept },
        { key: 'collisions', label: t('camAi.ws.check.collisions'), value: result.collisions - result.stops ? String(result.collisions - result.stops) : t('camAi.ws.check.none'), bad: result.collisions - result.stops > 0 },
        { key: 'cales', label: t('camAi.ws.check.cales'), value: result.cales ? String(result.cales) : t('camAi.ws.check.none'), bad: result.cales > 0 },
        { key: 'stops', label: t('camAi.ws.check.stops'), value: result.stops ? String(result.stops) : t('camAi.ws.check.none'), bad: result.stops > 0 },
        { key: 'misplaced', label: t('camAi.ws.check.misplaced'), value: result.misplaced ? String(result.misplaced) : t('camAi.ws.check.none'), bad: result.misplaced > 0 && !mayAccept },
        { key: 'gouge', label: t('camAi.ws.check.gouge'), value: result.gouge >= 1 ? `${fmt(result.gouge, 0)} mm³` : t('camAi.ws.check.none'), bad: result.gouge >= 1 && !mayAccept },
        { key: 'shapesLost', label: t('camAi.ws.check.shapesLost'), value: lostShapes ? String(lostShapes) : t('camAi.ws.check.none'), bad: lostShapes > 0 && !mayAccept },
        // A clamping set by hand that the vise check does not pass (A094): said, not counted as an issue.
        { key: 'hold', label: t('camAi.ws.check.hold'), value: t(result.setups.every((s) => s.physics.ok) ? 'camAi.ws.check.yes' : result.setups.every(held) ? 'camAi.ws.check.byHand' : 'camAi.ws.check.no'), bad: !result.setups.every(held) },
        { key: 'cutting', label: t('camAi.ws.check.cutting'), value: t(result.setups.some((s) => s.ops.some((o) => o.unsafe)) ? 'camAi.ws.check.no' : 'camAi.ws.check.yes'), bad: result.setups.some((s) => s.ops.some((o) => o.unsafe)) },
        { key: 'order', label: t('camAi.ws.check.order'), value: t(result.setups.some((s) => s.ops.some((o) => o.orderLocked !== undefined)) ? 'camAi.ws.check.no' : 'camAi.ws.check.yes'), bad: result.setups.some((s) => s.ops.some((o) => o.orderLocked !== undefined)) },
        // A lock with no row of its own (a hold asked for that could not be used, the floor hit, another side to lay it on).
        ...(noteLock ? [{ key: 'other', label: t('camAi.ws.check.other'), value: t('camAi.ws.check.no'), bad: true }] : []),
      ]
    : [];
  // You (2026-12-04): a problem the check shows, confirmed by the user ("I checked, I confirm"): it no longer locks the
  // program, which then says at its top who confirmed what and when (export.ts withConfirmed). For the program shown only:
  // a make again is checked again. What the accept tick takes (a part changed by hand) stays the tick's.
  const [owned, setOwned] = useState<{ of: CamSummary | null; keys: string[] }>({ of: null, keys: [] });
  const ownedNow = owned.of === result ? owned.keys : [];
  const badRows = checks.filter((c) => c.bad);
  const unrowed = !!judged && !mayAccept && (!!judged.blind || !!judged.offSize || judged.notes.some((n) => n.key === 'cutInto'));
  const allOwned = badRows.length > 0 && badRows.every((c) => ownedNow.includes(c.key)) && !unrowed;
  const okNow = ok || (allOwned && !(changed.length + pendingSkips));
  const own = (key: string, on: boolean) => setOwned({ of: result, keys: on ? [...ownedNow, key] : ownedNow.filter((k) => k !== key) });
  // What the program says of each problem confirmed: the check's words, and where (the clampings) or how many.
  const confirmedLines = allOwned && result
    ? badRows.map((c) => {
        const where = c.key === 'hold' ? result.setups.filter((st) => !held(st)).map((st) => st.side).join(' ') : c.key === 'other' ? (noteLock?.key ?? '') : ['match', 'collisions', 'cales', 'stops', 'misplaced', 'gouge', 'shapesLost'].includes(c.key) ? c.value : '';
        return `${PROBLEM[c.key] ?? c.key}${where ? ` ${where}` : ''}`;
      })
    : [];
  const stamp = () => {
    const d = new Date();
    const two = (n: number) => String(n).padStart(2, '0');
    return `${two(d.getDate())}.${two(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)} ${two(d.getHours())}.${two(d.getMinutes())}`;
  };
  const signed = (code: string) => withConfirmed(code, user?.username ?? 'CNC', stamp(), confirmedLines);

  // A batch part (CamBatch, A088): confirmed as its program is shown (the checks Download asks for), for the batch to
  // download; an edit or a make after it is another program, confirmed again.
  const [confirmedOf, setConfirmedOf] = useState<CamSummary | null>(null);
  const passedNow = !!judged && okNow && (passed(judged, mayAccept) || allOwned) && !handTool && badNumber === undefined;
  const confirmed = !!inBatch && !!result && confirmedOf === result && passedNow && !waiting && !checking;
  const confirmedOut = useMemo(() => (confirmed && judged ? { code: forMachine(signed(judged.code), engineId, fileName, templatesFor ?? undefined), made: judged.code, fileName } : null), [confirmed, judged?.code, engineId, fileName, templatesFor, confirmedLines.join('\n')]);
  const runError = run.state !== 'error' ? undefined : run.error === 'failed' ? t('camAi.failed') : run.error === 'thinBlank' ? t('camAi.stock.thinRefused') : run.error === 'toolDb' ? t('camAi.db.loadFailed') : t(`camAi.modelErrors.${run.error}`);
  const phase: BatchStatus['phase'] = !prep ? (run.state === 'error' ? 'error' : 'reading') : run.state === 'busy' ? 'busy' : result ? 'done' : 'idle';
  const thumb = views[layout] ?? views[0];
  useEffect(() => {
    batchRef.current?.onStatus({ phase, ready, next, pct: live.pct, thumb, minutes: result?.minutes, passed: passedNow, error: runError, out: confirmedOut });
  }, [phase, ready, next, live.pct, thumb, result?.minutes, passedNow, runError, confirmedOut]);
  // Not shown and idle, its worker is freed (each holds the part's model): read or made again on a new one.
  useEffect(() => {
    if (!inBatch || inBatch.shown || busy || workerBusy.current || pendingEdits.current > 0) return;
    worker.current?.terminate();
    worker.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inBatch?.shown, busy, checking]);
  // What the batch starts and changes from its list (always on this render's state).
  const batchFns = useRef<BatchHandle>({ make: () => false, dropMade: () => {} });
  batchFns.current = {
    make: () => {
      if (!ready || busy || result) return false;
      makeAgain();
      return true;
    },
    dropMade: () => void (result && dropMade()),
  };
  useImperativeHandle(inBatch?.handle, () => ({ make: () => batchFns.current.make(), dropMade: () => batchFns.current.dropMade() }), []);
  const undoLast = () => {
    const c = [...shownChanges].reverse().find((x) => x.undo);
    if (!c) return;
    setChanges((l) => l.filter((x) => x.id !== c.id));
    c.undo!();
  };
  // Removing an operation (or keeping it after all): it stays in the browser, struck through, until the program is made again.
  const remember = (i: number, ops: CamSummary['setups'][number]['ops']) => {
    const side = result?.setups[i]?.side;
    if (side) setGone((g) => ({ ...g, ...Object.fromEntries(ops.map((o) => [o.key, { side, code: o.code, tool: o.tool, type: o.type, diameter: o.diameter, length: o.length, purpose: o.purpose }])) }));
  };
  const toggleOp = (o: { key: string; purpose: Purpose; tool: number }, remove: boolean) => {
    if (remove && result) {
      const i = result.setups.findIndex((x) => x.ops.some((y) => y.key === o.key));
      if (i >= 0) remember(i, result.setups[i].ops.filter((y) => y.key === o.key));
    }
    setSkipDraft((d) => (remove ? [...new Set([...d, o.key])] : d.filter((k) => k !== o.key)));
    const label = `T${o.tool} · ${t(`camAi.purpose.${o.purpose}`)} (${o.key.split('|')[0]})`;
    if (remove) {
      setSkipLabels((l) => ({ ...l, [o.key]: label }));
      addChange({ label: t('camAi.changes.removed', { what: label }), removed: o.key, undo: () => setSkipDraft((d) => d.filter((k) => k !== o.key)) });
    } else setChanges((l) => l.filter((c) => c.removed !== o.key));
  };
  // A tool deleted from a clamping (item 4): its operations there taken out of the program as made, checked again;
  // the bar offers Undo, or Make again (CAM AI plans without them).
  const dropTool = (i: number, code: string) => {
    const ops = result?.setups[i]?.ops.filter((o) => o.code === code) ?? [];
    if (!ops.length) return;
    const was = opEdits;
    const next: Record<string, OpEdit> = { ...opEdits };
    for (const o of ops) next[o.key] = { off: true };
    remember(i, ops);
    setSel({ kind: 'setup', i });
    applyEdits(next, ops[0].key);
    addChange({
      now: true,
      label: t('camAi.bar.deleted', { tool: ops[0].tool, n: i + 1 }),
      undo: () => applyEdits(was, ops[0].key),
      // Made again: CAM AI plans without them.
      skip: Object.fromEntries(ops.map((o) => [o.key, `T${o.tool} · ${t(`camAi.purpose.${o.purpose}`)} (${o.key.split('|')[0]})`])),
    });
  };
  // A tool moved in its clamping's list (you: drag and drop, or Alt + arrows): its operations there run in that place,
  // checked again (an order no check covers locks it, program.ts reorderOps); kept after Make again for its tools.
  // to: the place it goes before (0 to the number of tools).
  const moveTool = (i: number, code: string, to: number) => {
    const s = result?.setups[i];
    if (!s || busy) return;
    // From the order last asked for (a move made before the one before it is checked builds on it), as the list shows it.
    const seq = inOrder(s.side, s.ops, orderRef.current);
    const list = [...new Set(seq.map((o) => o.code))];
    const from = list.indexOf(code);
    if (from < 0 || to < 0 || to > list.length) return;
    // Only this tool's operations move, together, before the first of the tool now at that place; the others keep
    // their order (a tool used in two places stays in both).
    const rows = list.filter((c) => c !== code);
    const at = to > from ? to - 1 : to;
    const rest = seq.filter((o) => o.code !== code);
    const cut = at < rows.length ? rest.findIndex((o) => o.code === rows[at]) : rest.length;
    const next = [...rest.slice(0, cut), ...seq.filter((o) => o.code === code), ...rest.slice(cut)].map((o) => o.key);
    if (next.every((k, n) => k === seq[n].key)) return;
    const was = orderRef.current;
    const order = { ...was, [s.side]: next };
    setOpOrder(order);
    applyEdits(editsRef.current, '', order);
    addChange({
      now: true,
      label: t('camAi.bar.moved', { tool: s.ops.find((o) => o.code === code)!.tool, n: i + 1 }),
      undo: () => {
        setOpOrder(was);
        applyEdits(editsRef.current, '', was);
      },
    });
  };
  // A turn button pressed for clamping i (you): added to its presses before; the clampings after it hold what it leaves,
  // so their choices go (as for any hold choice). Undo steps back one press.
  const turnBy = (i: number, press: string) => {
    const s = result?.setups[i];
    if (!s) return;
    const was = { later, laterX, turned };
    const now = turned[i] ?? { R: s.R as Mat3, presses: [] };
    const keep = <T,>(l: Record<number, T>, upTo: number) => Object.fromEntries(Object.entries(l).filter(([k]) => Number(k) <= upTo)) as Record<number, T>;
    const R = mul3(QUARTER[press], now.R);
    // Turned back to how it was made (four presses, or one and its opposite): its turn as made, so the changes go (hunt B1-10).
    const madeTurn = madeHold.current ? (JSON.parse(madeHold.current) as { turned: typeof turned }).turned[i] : undefined;
    const back = R.every((v, k) => Math.abs(v - (s.R as Mat3)[k]) < 1e-9);
    setTurned({ ...keep(turned, i - 1), ...(back ? (madeTurn ? { [i]: madeTurn } : {}) : { [i]: { R, presses: [...now.presses, press] } }) });
    setLater((l) => keep(l, i));
    setLaterX((l) => keep(l, i));
    addChange({
      hold: true,
      label: t('camAi.changes.turned', { op: (i + 1) * 10, turn: `${press[0]} ${press[1] === '+' ? '+90°' : '−90°'}` }),
      undo: () => {
        setLater(was.later);
        setLaterX(was.laterX);
        setTurned(was.turned);
      },
    });
  };
  const turnOwn = (i: number) => {
    const was = turned;
    setTurned(Object.fromEntries(Object.entries(turned).filter(([k]) => Number(k) < i)));
    addChange({ hold: true, label: t('camAi.changes.turnOwn', { op: (i + 1) * 10 }), undo: () => setTurned(was) });
  };
  // Deleted operations still deleted (by hand now, or for the next program made), and bringing them back.
  const isGone = (k: string) => !!opEdits[k]?.off || skipDraft.includes(k);
  const restore = (keys: string[], what: string) => {
    const offs = keys.filter((k) => opEdits[k]?.off);
    if (offs.length) {
      const next = { ...opEdits };
      for (const k of offs) delete next[k];
      applyEdits(next, '');
      setChanges((l) => l.filter((c) => !c.skip || !Object.keys(c.skip).some((k) => offs.includes(k))));
    }
    const drafted = keys.filter((k) => skipDraft.includes(k));
    if (drafted.length) {
      setSkipDraft((d) => d.filter((k) => !drafted.includes(k)));
      setChanges((l) => l.filter((c) => c.removed === undefined || !drafted.includes(c.removed)));
      // Gone from the program as made: back the next time it is made.
      if (drafted.some((k) => skip.includes(k))) addChange({ label: t('camAi.changes.restored', { what }), undo: () => setSkipDraft((d) => [...new Set([...d, ...drafted])]) });
    }
  };
  // A clamping's deleted tools no operation of which is left in the program shown: crossed-out rows (by tool).
  const goneTools = (i: number) => {
    const s = result?.setups[i];
    if (!s) return [];
    const live = new Set(s.ops.map((o) => o.code));
    const by = new Map<string, { g: GoneOp; keys: string[] }>();
    for (const [k, g] of Object.entries(gone)) {
      if (g.side !== s.side || live.has(g.code) || !(isGone(k) || skip.includes(k))) continue;
      const e = by.get(g.code) ?? { g, keys: [] };
      e.keys.push(k);
      by.set(g.code, e);
    }
    return [...by.values()];
  };
  // Changes by hand, checked again on the plan the worker kept (the operation `key` stays picked).
  const applyEdits = (next: Record<string, OpEdit>, key: string, order = orderRef.current) => {
    // A batch part whose worker was freed: a new one gets the plan kept, then the change.
    if (!worker.current && keptPlan.current) {
      const w = newWorker();
      workerBusy.current = false;
      w.onmessage = (e: MessageEvent<CamMessage>) => void editReply(e.data);
      w.postMessage({ type: 'restore', plan: keptPlan.current });
    }
    setOpEdits(next);
    editsRef.current = next;
    orderRef.current = order;
    setEditsDropped(false);
    setEditRefused(false);
    setAccepted(false);
    pendingEdits.current++;
    setChecking(true);
    following.current = key;
    sentEdits.current.push({ edits: next, order, id: changeId.current });
    worker.current?.postMessage({ type: 'edit', edits: next, order, toolDb: toolDbRef.current.db });
  };
  // You (2026-12-03): one toolpath of an operation deleted, or put back: its lines alone out of the program as made
  // (offParts), checked again like every change by hand; the bar lists it, with Undo.
  // The edits as they are now with that one toolpath off or back, nothing else of them touched: Undo and Put back are
  // two ways to bring one back, and neither may delete again what the other restored (a snapshot would).
  const withPart = (key: string, part: number, off: boolean) => {
    const now = editsRef.current;
    const list = [...(now[key]?.offParts ?? []).filter((n) => n !== part), ...(off ? [part] : [])].sort((a, b) => a - b);
    const e: OpEdit = { ...now[key], offParts: list };
    if (!list.length) delete e.offParts;
    const next = { ...now };
    if (Object.keys(e).length) next[key] = e;
    else delete next[key];
    return next;
  };
  const setPartOff = (key: string, part: number, off: boolean) => {
    const i = result?.setups.findIndex((st) => st.ops.some((o) => o.key === key)) ?? -1;
    const o = result?.setups[i]?.ops.find((x) => x.key === key);
    if (!o) return;
    applyEdits(withPart(key, part, off), key);
    const tag = `${key}#${part}`;
    if (off) addChange({ now: true, part: tag, label: t('camAi.bar.pathDeleted', { n: part + 1, tool: o.tool, clamp: i + 1 }), undo: () => applyEdits(withPart(key, part, false), key) });
    else setChanges((l) => l.filter((c) => c.part !== tag));
  };
  // You (2026-12-04): one toolpath moved alone (dragged by its arrows in the view, or typed): its move as made added to,
  // checked again like every change by hand; the bar lists it, with Undo (back to the move it had before).
  const withMoves = (key: string, list: NonNullable<OpEdit['moveParts']>) => {
    const now = editsRef.current;
    const e: OpEdit = { ...now[key], moveParts: list };
    if (!list.length) delete e.moveParts;
    const next = { ...now };
    if (Object.keys(e).length) next[key] = e;
    else delete next[key];
    return next;
  };
  const setPartMove = (key: string, part: number, d: [number, number, number]) => {
    const i = result?.setups.findIndex((st) => st.ops.some((o) => o.key === key)) ?? -1;
    const o = result?.setups[i]?.ops.find((x) => x.key === key);
    if (!o) return;
    const was = editsRef.current[key]?.moveParts ?? [];
    const prev = was.find((m) => m.part === part);
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    const moved = { part, dx: r3((prev?.dx ?? 0) + d[0]), dy: r3((prev?.dy ?? 0) + d[1]), dz: r3((prev?.dz ?? 0) + d[2]) };
    const list = [...was.filter((m) => m.part !== part), ...(moved.dx || moved.dy || moved.dz ? [moved] : [])].sort((a, b) => a.part - b.part);
    applyEdits(withMoves(key, list), key);
    addChange({ now: true, label: t('camAi.bar.pathMoved', { n: part + 1, tool: o.tool, clamp: i + 1, x: fmt(moved.dx, 2), y: fmt(moved.dy, 2), z: fmt(moved.dz, 2) }), undo: () => applyEdits(withMoves(key, was), key) });
  };
  // The browser's setups: the two picked ones before a program, the program's after.
  const setupNodes = result ? result.setups.map((s, i) => ({ i, side: s.side })) : chosen ? [{ i: 0, side: chosen.side }, ...(locked1 ? [{ i: 1, side: side2 }] : [])] : [];
  const paths =
    sel.kind === 'tool'
      ? live.paths.filter((p) => p.setup === sel.i && p.tool === sel.code && (!sel.op || p.key === sel.op))
      : sel.kind === 'setup'
        ? live.paths.filter((p) => p.setup === sel.i)
        : live.paths;


  // Parallels asked for the next make, drawn so in the 3D view (a preview, as `previews`): clamping 1's from its panel.
  // Asked and not made yet: a clamping made on the parallels asked for is no longer a preview.
  const askedCale = (i: number) => {
    const asked = i === 0 ? clamp1 : later[i] && 'cale' in later[i] ? (later[i] as { cale: number }).cale : null;
    return asked !== null && asked !== result?.setups[i]?.cale ? asked : undefined;
  };
  // The clampings as the step chips and tabs show them: "2 · 180° X · 28".
  const stepName = (i: number) => {
    const made = result?.setups[i];
    const s = made && { ...made, cale: askedCale(i) ?? made.cale };
    if (!s) return { n: i + 1, turn: setupNodes.find((x) => x.i === i)?.side ?? '', rest: '' };
    // Every turn the note writes (a flip, then a quarter turn for a step: "180° X + 90° Z").
    const turn = writtenTurns(s.notes.join(' ')).join(' + ');
    const rest = s.notes.some((x) => /SUR L'ETAU/.test(x)) ? t('camAi.sim.onJaw') : s.cale === 0 ? t('camAi.sim.onTable') : fmt(s.cale, 0);
    return { n: i + 1, turn: i === 0 ? t('camAi.ws.vise') : turn || s.side, rest };
  };
  const parallelsText = (i: number) => {
    const s = result?.setups[i];
    if (!s) return '';
    if (s.notes.some((x) => /SUR L'ETAU/.test(x))) return t('camAi.sim.onJaw');
    // Asked for the next make: drawn so in the 3D view (a preview), and said so here.
    const asked = askedCale(i);
    if (asked !== undefined) return `${asked === 0 ? t('camAi.sim.onTable') : t('camAi.sim.parallels', { mm: fmt(asked, 0) })} · ${t('camAi.hold.preview')}`;
    return s.cale === 0 ? t('camAi.sim.onTable') : t('camAi.sim.parallels', { mm: fmt(s.cale, 0) });
  };
  // The tools in program order, one colour each (CamSim gives the same).
  const toolColor = useMemo(() => {
    const order: number[] = [];
    for (const s of result?.setups ?? []) for (const o of s.ops) if (!order.includes(o.tool)) order.push(o.tool);
    return (n: number) => SIM_COLORS[Math.max(0, order.indexOf(n)) % SIM_COLORS.length];
  }, [result]);
  const runLabel = (setup: number, toolNo: number | null) => {
    const ops = result?.setups[setup]?.ops.filter((o) => o.tool === toolNo) ?? [];
    if (!ops.length) return toolNo === null ? '' : `T${toolNo}`;
    return `T${toolNo} · ${t(`camAi.tools.${ops[0].type}`, { defaultValue: ops[0].type })} — ${[...new Set(ops.map((o) => t(`camAi.purpose.${o.purpose}`)))].join(', ')}`;
  };
  const opNow = sel.kind === 'setup' || sel.kind === 'tool' ? sel.i : opTab;
  // One row per tool: a tool that comes in more than once (an outline, then the roughing after the drills) says where.
  const comesIn = changesAt(inOrder(result?.setups[opNow]?.side ?? '', result?.setups[opNow]?.ops ?? [], opOrder).map((o) => o.code));
  // Changes waiting for Make again (any kind: typed, removed, a clamping) are no issue: the chip says they wait, alike for all.
  const pendingMake = waiting || changed.length + pendingSkips > 0;
  // A lock with no row of its own (a hold refused, the floor hit) stays an issue: only the changes waiting are not.
  const issues = Math.max(judged && !passed(judged, mayAccept) && !allOwned ? 1 : 0, badRows.filter((c) => !ownedNow.includes(c.key)).length);
  const collapseBtn = 'no-glass w-8 h-8 grid place-items-center rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[rgba(var(--ov),0.08)]';
  const barBtn = 'no-glass h-8 shrink-0 whitespace-nowrap inline-flex items-center gap-2 px-3 rounded-[8px] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] hover:bg-[rgba(var(--ov),0.08)] disabled:opacity-40 disabled:hover:bg-transparent';
  const menuItem = 'no-glass w-full flex items-center gap-2.5 h-9 px-2.5 rounded-[6px] text-[13px] text-left text-[var(--text-primary)] hover:bg-[rgba(var(--ov),0.08)] disabled:opacity-40';
  const rowAct = 'no-glass h-8 min-w-8 px-2 inline-flex items-center justify-center gap-1.5 rounded-[6px] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[rgba(var(--ov),0.08)] disabled:opacity-50';
  const row = (active: boolean) => `no-glass w-full h-11 flex items-center gap-2.5 px-2 rounded-[8px] text-left transition-colors ${active ? 'bg-[var(--accent-primary)]/15' : 'hover:bg-[rgba(var(--ov),0.06)]'}`;
  const toolsOpen = narrow ? leftDrawer : leftOpen;
  const inspectorOpen = wide ? rightOpen : rightDrawer;
  // On a narrow screen both are drawers over the view: one at a time (two covered Play and the clock: hunt B1-9, C1-1).
  const drawerBottom = result && !clampMode ? 'bottom-[76px]' : 'bottom-0'; // the simulation's timeline is 76 px
  const openRight = () => {
    if (wide) return setRightOpen(true);
    setRightDrawer(true);
    if (narrow) setLeftDrawer(false);
  };
  // A row picked shows its panel, a drawer under 1400 px too (it seemed to do nothing there: hunt R2B-8).
  const show = (x: Sel) => {
    setSel(x);
    openRight();
  };
  const toggleTools = () => (narrow ? (setLeftDrawer((x) => !x), setRightDrawer(false)) : setLeftOpen(!leftOpen));
  const toggleInspector = () => (wide ? setRightOpen(!rightOpen) : rightDrawer ? setRightDrawer(false) : openRight());

  const toolList = (
    <>
      {result ? (
        <>
          <div className="flex items-center gap-2 p-2">
            {/* Three a row at most: more side by side ran together, and each one's settings button covered it (a review). */}
            <div role="tablist" aria-label={t('camAi.ws.clampings')} className="flex-1 grid gap-0.5 p-0.5 rounded-[8px] border border-[var(--border-subtle)] bg-[rgba(var(--ov),0.03)]" style={{ gridTemplateColumns: `repeat(${Math.min(3, result.setups.length)}, minmax(0, 1fr))` }}>
              {result.setups.map((_, i) => (
                <div key={i} className="group relative grid">
                <button type="button" role="tab" aria-selected={opNow === i} onClick={() => { setOpTab(i); setSel({ kind: 'setup', i }); }} className={`no-glass h-8 rounded-[6px] text-[13px] group-hover:pr-7 group-focus-within:pr-7 ${opNow === i ? 'bg-[rgba(var(--ov),0.12)] text-[var(--text-primary)] font-semibold' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
                  OP{(i + 1) * 10}
                </button>
                {/* Its settings on hover (you): parallels and how the part lies; also from the keyboard. */}
                {/* A span holds its place: every button is position: relative (index.css), over Tailwind's absolute. */}
                <span className="absolute right-0.5 top-0 bottom-0 flex items-center">
                  <button
                    type="button"
                    onClick={() => { setOpTab(i); setSel({ kind: 'setup', i }); setSetupOpen(i); openRight(); }}
                    aria-label={t('camAi.ws.opSettings', { op: (i + 1) * 10 })}
                    title={t('camAi.ws.opSettings', { op: (i + 1) * 10 })}
                    className="no-glass grid place-items-center w-7 h-7 rounded-[6px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[rgba(var(--ov),0.1)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Settings2 size={14} stroke={1.8} aria-hidden />
                  </button>
                </span>
                </div>
              ))}
            </div>
            {!narrow && (
              <button type="button" className={collapseBtn} onClick={toggleTools} aria-label={t('camAi.ws.hideTools')} title={`${t('camAi.ws.hideTools')}  [`}>
                <SidebarLeftCollapse size={18} stroke={1.6} />
              </button>
            )}
          </div>
          {result.setups[opNow] && (
            <p className="px-4 pb-2 flex justify-between gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
              <span className="min-w-0">{stepName(opNow).turn} · {parallelsText(opNow)}</span>
              <span title={t('camAi.ws.timeHelp')}>{fmtTime(result.setups[opNow].ops.reduce((a, o) => a + o.seconds, 0))}</span>
            </p>
          )}
          <ul aria-label={t('camAi.ws.tools')} className="px-2 space-y-0.5">
            {(() => {
              // One row per tool, in the order asked (shown at once, before it is checked), else as made.
              const ops = result.setups[opNow]?.ops ?? [];
              const byCode = new Map(ops.map((o) => [o.code, o] as const));
              return toolOrder(result.setups[opNow]?.side ?? '', ops, opOrder).map((c) => byCode.get(c)!);
            })().map((o, idx, all) => {
              const on = sel.kind === 'tool' && sel.i === opNow && sel.code === o.code;
              const secs = result.setups[opNow].ops.filter((x) => x.code === o.code).reduce((a, x) => a + x.seconds, 0);
              const label = `T${o.tool}`;
              return (
                <li
                  key={o.code}
                  // Dragged to another place in the clamping (you); the line shows where it lands.
                  draggable={!busy}
                  onDragStart={(e) => { setDragCode(o.code); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', o.code); }}
                  onDragOver={(e) => {
                    if (!dragCode) return;
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    setDropAt(e.clientY < r.top + r.height / 2 ? idx : idx + 1);
                  }}
                  onDrop={(e) => { e.preventDefault(); if (dragCode && dropAt !== null) moveTool(opNow, dragCode, dropAt); setDragCode(null); setDropAt(null); }}
                  onDragEnd={() => { setDragCode(null); setDropAt(null); }}
                  className={`rounded-[8px] ${dragCode === o.code ? 'opacity-50' : ''} ${dragCode && dropAt === idx ? 'shadow-[inset_0_2px_0_var(--accent-primary)]' : dragCode && dropAt === all.length && idx === all.length - 1 ? 'shadow-[inset_0_-2px_0_var(--accent-primary)]' : ''}`}
                >
                  <button
                    type="button"
                    // A tool CAM AI took from the database, not in the chosen machine (you): yellow.
                    // It grows when its size and 'not in machine' take two lines (they sat on its border: hunt R3A).
                    className={`${row(on)} !h-auto min-h-11 py-1 ${o.code.endsWith('_HAND') ? 'ring-1 ring-inset ring-[#facc15]/70 bg-[#facc15]/[0.08]' : ''} ${busy ? '' : 'cursor-grab active:cursor-grabbing'}`}
                    aria-current={on || undefined}
                    onClick={() => { setSwapAsk(null); setSel({ kind: 'tool', i: opNow, code: o.code }); if (!wide) openRight(); }}
                    // Right click: straight to changing the tool (you, Beta 2).
                    onContextMenu={(e) => { e.preventDefault(); setSwapAsk(o.code); setSel({ kind: 'tool', i: opNow, code: o.code }); }}
                    // Alt + arrows: the same as dragging it one place.
                    onKeyDown={(e) => {
                      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
                      e.preventDefault();
                      moveTool(opNow, o.code, e.key === 'ArrowUp' ? idx - 1 : idx + 2);
                    }}
                    title={`${t('camAi.rightClickSwap')} · ${t('camAi.ws.dragHint')}`}
                  >
                    {/* The tool's colour as the tint; its number in that colour on the dark theme, in the text colour on the light one (readable). */}
                    <span title={label} className={`w-[52px] h-[22px] shrink-0 grid place-items-center rounded-[6px] font-mono ${label.length > 5 ? 'text-[10px] tracking-tighter' : 'text-xs'} overflow-hidden whitespace-nowrap text-[var(--text-primary)] dark:text-[var(--tool)]`} style={{ background: `${toolColor(o.tool)}26`, '--tool': toolColor(o.tool) } as CSSProperties}>
                      {/* A FANUC's six-digit numbers whole, smaller (T130600 and T130500 both read 'T130…': hunt R3B). */}
                      {label}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13px] font-medium text-[var(--text-primary)] truncate">{t(`camAi.tools.${o.type}`, { defaultValue: o.type })}</span>
                      {/* The size stays whole; "not in machine" goes under it when the row is short of room (it read 'Ø.': hunt
                          B1-16). Amber text on the light theme. */}
                      <span className="flex flex-wrap text-xs text-[var(--text-secondary)] tabular-nums">
                        <span className="shrink-0 whitespace-nowrap">Ø{fmt(o.diameter, 2)} · L{fmt(o.length, 0)}
                          {(comesIn.get(o.code)?.length ?? 0) > 1 && <span title={t('camAi.ws.runs', { count: comesIn.get(o.code)!.length, at: comesIn.get(o.code)!.join(', ') })}> · {t('camAi.ws.runsShort', { count: comesIn.get(o.code)!.length, at: comesIn.get(o.code)!.join(', ') })}</span>}
                        </span>
                        {o.code.endsWith('_HAND') && <span className="shrink-0 whitespace-pre text-[#854d0e] dark:text-[#facc15]" title={t('camAi.notInMachineHand')}> · {t('camAi.notInMachine')}</span>}
                      </span>
                    </span>
                    {(changed.includes(o.code) || o.unsafe || result.setups[opNow].ops.some((x) => x.code === o.code && x.orderLocked !== undefined)) && <AlertTriangle size={14} className="shrink-0 text-[var(--orange-text)]" aria-label={t('camAi.changedBadge')} />}
                    <span className="text-xs text-[var(--text-secondary)] tabular-nums" title={t('camAi.ws.timeHelp')}>{fmtTime(secs)}</span>
                  </button>
                  {/* The picked tool's own actions: play it alone, its settings, delete it (asked first). */}
                  {on && (
                    <div role="group" aria-label={label} className="flex gap-1 px-1 pt-1 pb-1.5">
                      <button type="button" className={`${rowAct} whitespace-nowrap`} onClick={() => setSimFocus({ setup: opNow, tool: o.tool, key: Date.now(), play: true })} disabled={busy}>
                        <PlayerPlay size={14} stroke={1.8} aria-hidden />
                        {t('camAi.ws.rowPlay')}
                      </button>
                      <button type="button" className={rowAct} onClick={openRight} aria-label={t('camAi.ws.rowSettings')} title={t('camAi.ws.rowSettings')}>
                        <Settings2 size={14} stroke={1.8} aria-hidden />
                      </button>
                      <button type="button" className={rowAct} onClick={() => moveTool(opNow, o.code, idx - 1)} disabled={busy || idx === 0} aria-label={t('camAi.ws.rowUp', { tool: o.tool })} title={t('camAi.ws.rowUp', { tool: o.tool })}>
                        <ArrowUp size={14} stroke={1.8} aria-hidden />
                      </button>
                      <button type="button" className={rowAct} onClick={() => moveTool(opNow, o.code, idx + 2)} disabled={busy || idx === all.length - 1} aria-label={t('camAi.ws.rowDown', { tool: o.tool })} title={t('camAi.ws.rowDown', { tool: o.tool })}>
                        <ArrowDown size={14} stroke={1.8} aria-hidden />
                      </button>
                      <button type="button" className={`${rowAct} hover:!text-red-400`} onClick={() => setDropAsk({ i: opNow, code: o.code, tool: o.tool })} disabled={busy} aria-label={t('camAi.ws.rowDelete')} title={t('camAi.ws.rowDelete')}>
                        <Trash size={14} stroke={1.8} aria-hidden />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
            {/* Deleted tools (you): crossed out, never gone from the list; Restore brings them back. */}
            {goneTools(opNow).map(({ g, keys }) => {
              const label = `T${g.tool}`;
              const still = keys.some(isGone);
              return (
                <li key={`gone-${g.code}`} className="flex items-center gap-2 px-2 min-h-11 rounded-[8px] text-[var(--text-secondary)]">
                  <span className="w-[52px] h-[22px] shrink-0 grid place-items-center rounded-[6px] font-mono text-xs line-through opacity-60 text-[var(--text-primary)] dark:text-[var(--tool)]" style={{ background: `${toolColor(g.tool)}14`, '--tool': toolColor(g.tool) } as CSSProperties}>
                    {label}
                  </span>
                  <span className={`flex-1 min-w-0 ${still ? 'line-through opacity-70' : ''}`}>
                    <span className="block text-[13px] truncate">{t(`camAi.tools.${g.type}`, { defaultValue: g.type })}</span>
                    <span className="block text-xs tabular-nums">Ø{fmt(g.diameter, 2)} · L{fmt(g.length, 0)}{still ? '' : ` · ${t('camAi.ws.backNext')}`}</span>
                  </span>
                  {still && (
                    <button type="button" className={rowAct} onClick={() => restore(keys, label)} disabled={busy} aria-label={t('camAi.ws.rowRestore', { tool: label })} title={t('camAi.ws.rowRestore', { tool: label })}>
                      <RotateCcw size={14} stroke={1.8} aria-hidden />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="flex-1" />
          <ul className="px-2 py-2 border-t border-[var(--border-subtle)] space-y-0.5">
            <li>
              <button type="button" className={row(sel.kind === 'part')} onClick={() => show({ kind: 'part' })}>
                <Cube size={16} stroke={1.6} className="shrink-0 text-[var(--text-secondary)]" aria-hidden />
                <span className="flex-1 min-w-0 truncate text-[13px] text-[var(--text-primary)]">{prep?.title ?? name}</span>
              </button>
            </li>
            <li>
              <button type="button" className={row(sel.kind === 'program')} onClick={() => show({ kind: 'program' })}>
                <FileCode2 size={16} stroke={1.6} className="shrink-0 text-[var(--text-secondary)]" aria-hidden />
                <span className="flex-1 min-w-0 truncate text-[13px] text-[var(--text-primary)]">{fileName}</span>
              </button>
            </li>
          </ul>
        </>
      ) : prep ? (
        <>
          <div className="flex items-center gap-2 p-2">
            <span className="flex-1 px-2 text-[13px] font-semibold text-[var(--text-primary)]">{t('camAi.ws.prepare')}</span>
            {!narrow && (
              <button type="button" className={collapseBtn} onClick={toggleTools} aria-label={t('camAi.ws.hideTools')} title={`${t('camAi.ws.hideTools')}  [`}>
                <SidebarLeftCollapse size={18} stroke={1.6} />
              </button>
            )}
          </div>
          <ul className="px-2 space-y-0.5">
            <li>
              <button type="button" className={row(sel.kind === 'part')} aria-current={sel.kind === 'part' || undefined} onClick={() => show({ kind: 'part' })}>
                <Cube size={16} stroke={1.6} className="shrink-0 text-[var(--text-secondary)]" aria-hidden />
                <span className="flex-1 min-w-0 truncate text-[13px] text-[var(--text-primary)]">{prep.title ?? name}</span>
                {!partType && <AlertTriangle size={14} className="text-[var(--orange-text)]" aria-label={t('camAi.ws.needs')} />}
              </button>
            </li>
            <li>
              <button type="button" className={row(sel.kind === 'stock')} aria-current={sel.kind === 'stock' || undefined} onClick={() => show({ kind: 'stock' })}>
                <Box size={16} stroke={1.6} className="shrink-0 text-[#f5a524]" aria-hidden />
                <span className="flex-1 text-[13px] text-[var(--text-primary)]">{t('camAi.ws.stock')}</span>
                {chosen && excess && <span className="tabular-nums text-xs text-[var(--text-secondary)]">{[0, 1, 2].map((k) => fmt(chosen.size[k] + excess[k], 1)).join('×')}</span>}
              </button>
            </li>
            <li className="px-2 pt-3 pb-1 text-xs text-[var(--text-secondary)]">{t('camAi.ws.clampings')}</li>
            {setupNodes.map(({ i, side }) => {
              const done = i === 0 ? locked1 : i === 1 ? locked2 : true;
              return (
                <li key={i}>
                  <button type="button" className={row(sel.kind === 'setup' && sel.i === i)} aria-current={(sel.kind === 'setup' && sel.i === i) || undefined} onClick={() => setSel({ kind: 'setup', i })}>
                    {done ? <CheckCircle2 size={16} stroke={1.6} className="shrink-0 text-[var(--green-text,#1fb257)]" aria-hidden /> : <span className="w-4 h-4 shrink-0 grid place-items-center" aria-hidden><span className="w-2 h-2 rounded-full bg-[var(--accent-primary)]" /></span>}
                    <span className="flex-1 text-[13px] text-[var(--text-primary)]">{t('camAi.setupStep', { n: i + 1, op: (i + 1) * 10 })}</span>
                    <span className="font-mono text-xs text-[var(--text-secondary)]">{side}</span>
                    <span className="sr-only">{t(done ? 'camAi.stepState.done' : 'camAi.stepState.now')}</span>
                  </button>
                </li>
              );
            })}
            {locked1 && locked2 && <li className="px-2 py-1 text-xs text-[var(--text-secondary)]">{t('camAi.restByAi')}</li>}
            {!locked1 && (
              <li className="flex items-center gap-2.5 px-2 h-11 text-[13px] text-[var(--text-secondary)]">
                <Lock size={16} stroke={1.6} aria-hidden /> {t('camAi.setupStep', { n: 2, op: 20 })}
                <span className="sr-only">{t('camAi.stepState.locked')}</span>
              </li>
            )}
          </ul>
          <div className="flex-1" />
          <MadeCounter count={madeCount} className="px-4 py-2.5 border-t border-[var(--border-subtle)]" />
          <p className="px-4 py-3 border-t border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]" role="status">{run.state === 'busy' ? t('camAi.ws.checking') : next ? t(`camAi.ws.next.${next}`) : t('camAi.ws.ready')}</p>
        </>
      ) : (
        <div className="p-4 space-y-3">
          <p className="text-[13px] text-[var(--text-secondary)]">{t('camAi.ws.empty')}</p>
          <button type="button" className="btn-primary text-[13px] h-9 px-4 inline-flex items-center gap-2" onClick={() => askNew()} disabled={busy}>
            <FilePlus2 size={16} /> {t('camAi.ws.new')}
          </button>
          <button type="button" className="btn-secondary text-[13px] h-9 px-4 inline-flex items-center gap-2" onClick={() => programRef.current?.click()} disabled={busy}>
            <FileCode2 size={16} /> {t('camAi.open.menu')}
          </button>
          {openError && <p className="text-xs text-[var(--orange-text)]" role="alert">{t('camAi.open.read')}</p>}
          <MadeCounter count={madeCount} className="pt-3 border-t border-[var(--border-subtle)]" />
        </div>
      )}
    </>
  );

  const inspectorBody = (
    <>
      {result && sel.kind === 'tool' ? null : (
        <div className="h-12 shrink-0 flex items-center gap-2 pl-4 pr-2 border-b border-[var(--border-subtle)]">
          <h2 id="cam-props" className="flex-1 min-w-0 truncate text-[15px] font-semibold text-[var(--text-primary)]">
            {sel.kind === 'part' ? t('camAi.ws.partProps') : sel.kind === 'stock' ? t('camAi.ws.stock') : sel.kind === 'program' ? fileName : sel.kind === 'setup' ? t('camAi.setupStep', { n: sel.i + 1, op: (sel.i + 1) * 10 }) : t('camAi.ws.toolProps')}
          </h2>
          <button type="button" className={collapseBtn} onClick={toggleInspector} aria-label={t(wide ? 'camAi.ws.hideInspector' : 'camAi.ws.close')} title={wide ? `${t('camAi.ws.hideInspector')}  ]` : t('camAi.ws.close')}>
            {wide ? <SidebarRightCollapse size={18} stroke={1.6} /> : <X size={18} stroke={1.6} />}
          </button>
        </div>
      )}
      <div className="flex-1 min-h-0 overflow-y-auto relative">
            {result && sel.kind === 'tool' && (() => {
              const s = result.setups[sel.i];
              const ops = s?.ops.filter((o) => o.code === sel.code) ?? [];
              if (!ops.length || !machine || !templatesFor) return null;
              return (
                <>
                  <ToolCard
                    aside={
                      <button type="button" className={collapseBtn} onClick={toggleInspector} aria-label={t(wide ? 'camAi.ws.hideInspector' : 'camAi.ws.close')} title={wide ? `${t('camAi.ws.hideInspector')}  ]` : t('camAi.ws.close')}>
                        {wide ? <SidebarRightCollapse size={18} stroke={1.6} /> : <X size={18} stroke={1.6} />}
                      </button>
                    }
                    key={`${sel.code}|${swapAsk === sel.code}`}
                    ask={swapAsk === sel.code}
                    opEdits={opEdits}
                    checking={checking}
                    onOpEdit={(key, e) => {
                      const was = opEdits;
                      const next = { ...opEdits };
                      // Its toolpaths deleted or moved stay so, whatever is applied or undone here (they are their own change).
                      const { offParts, moveParts } = opEdits[key] ?? {};
                      if (e || offParts || moveParts) next[key] = { ...e, ...(offParts ? { offParts } : {}), ...(moveParts ? { moveParts } : {}) };
                      else delete next[key];
                      applyEdits(next, key);
                      addChange({ now: true, label: t('camAi.bar.edited'), undo: () => applyEdits(was, key) });
                    }}
                    shop={catalog(templatesFor, tools, { exclude: swap.exclude, toolDb: toolDb.db, fast })}
                    hits={result.collisions}
                    byHand={madeSwaps.some((x) => x.side === s.side && x.code === sel.code)}
                    onUse={(tool) => {
                      // You (2026-12-03): the tool this one stands for when it was itself put in by hand and planned with
                      // (madeSwaps): a change to it is a change of that swap. Of another Ø or kind than the tool replaced,
                      // or changing such a swap (back to the planner's own too): no path is kept, made again with it.
                      const made = madeSwaps.find((x) => x.side === s.side && x.code === sel.code);
                      const from = made?.from ?? madeCode(ops[0].key);
                      const at = `${s.side}|${from}`;
                      if (made || (tool && !swapKeepsPath(from, tool))) {
                        const swaps = { ...toolSwaps };
                        // Back to the tool it replaced (asked for, or picked again in the list): the swap is gone.
                        if (tool && tool.code !== from) swaps[at] = tool;
                        else delete swaps[at];
                        return swapAndMake(at, swaps, swaps[at] ? t('camAi.bar.swapMade', { tool: ops[0].tool, d: fmt(swaps[at].d, 2) }) : t('camAi.changes.back', { tool: ops[0].tool }));
                      }
                      const was = opEdits;
                      const next = { ...opEdits };
                      for (const o of ops) {
                        const e: OpEdit = { ...next[o.key] };
                        delete e.tool;
                        if (tool) e.tool = tool;
                        if (Object.keys(e).length) next[o.key] = e;
                        else delete next[o.key];
                      }
                      applyEdits(next, ops[0].key);
                      // By the tool they were made with (a second change, or Back, replaces the first).
                      const sk = `${result.setups[sel.i].side}|${madeCode(ops[0].key)}`;
                      const swapsWas = toolSwaps;
                      setToolSwaps((w) => {
                        const n = { ...w };
                        if (tool) n[sk] = tool;
                        else delete n[sk];
                        return n;
                      });
                      addChange({
                        now: true,
                        label: tool ? t('camAi.bar.swapped', { tool: ops[0].tool }) : t('camAi.changes.back', { tool: ops[0].tool }),
                        undo: () => {
                          applyEdits(was, ops[0].key);
                          setToolSwaps(swapsWas);
                        },
                        // Made again: the plan as before, this tool on the old one's paths again (toolSwaps), never planned around.
                      });
                    }}
                    ops={ops}
                    draft={draft[sel.code] ?? {}}
                    changed={changed.includes(sel.code)}
                    busy={busy}
                    onEdit={(v) => {
                      const code = sel.code;
                      setDraft((d) => ({ ...d, [code]: { ...d[code], ...v } }));
                      // One line a tool: its entry stays listed (hidden while the values are as made) however often the values pass back.
                      if (!changes.some((c) => c.cuts === code))
                        addChange({
                          label: t('camAi.changes.cuts', { tool: ops[0].tool }),
                          cuts: code,
                          undo: () =>
                            setDraft((d) => {
                              const n = { ...d };
                              if (cuts[code]) n[code] = cuts[code];
                              else delete n[code];
                              return n;
                            }),
                        });
                    }}
                    part={partPick}
                    onPart={(o, n, off) => setPartOff(o.key, n, off)}
                    onPartPick={setPartPick}
                    onPartShow={setPartShow}
                    removing={skipDraft}
                    onRemove={toggleOp}
                    gone={Object.entries(gone)
                      .filter(([k, g]) => g.side === result.setups[sel.i]?.side && g.code === sel.code && !result.setups[sel.i].ops.some((o) => o.key === k) && (isGone(k) || skip.includes(k)))
                      .map(([k, g]) => ({ key: k, purpose: g.purpose, still: isGone(k) }))}
                    onRestore={(k) => restore([k], `T${gone[k]?.tool ?? ''}`)}
                    focus={sel.op ?? null}
                    onFocus={(op) => setSel({ kind: 'tool', i: sel.i, code: sel.code, op: op ?? undefined })}
                    options={alternatives(templatesFor, tools, sel.code, swap.exclude, toolDb.db)}
                    toolName={toolName}
                    onSwap={(_code, standIn) => {
                      // Listed like every change (the owner: one Make again for all); made with the others. Kept too: where
                      // the plan made again still uses the old tool in this clamping, the new one takes its paths (you).
                      const st = catalog(templatesFor, tools, { toolDb: toolDb.db, fast }).find((x) => x.code === standIn);
                      // (By the tool the planner chose there, also when this one was itself put in its place by hand.)
                      const made = madeSwaps.find((x) => x.side === s.side && x.code === sel.code)?.from ?? madeCode(ops[0].key);
                      const sk = `${result.setups[sel.i].side}|${made}`;
                      const swapsWas = toolSwaps;
                      if (st) setToolSwaps((w) => ({ ...w, [sk]: { d: st.diameter, l: st.length, code: st.code } }));
                      addChange({ label: t('camAi.bar.swapped', { tool: ops[0].tool }), undo: () => setToolSwaps(swapsWas), swap: { exclude: made, prefer: standIn } });
                    }}
                  />
                  {ops.some((o) => o.purpose === 'drill') && result.setups.length > 1 && (() => {
                    const from = s.side;
                    const code = madeCode(ops[0].key);
                    const now = moves.find((m) => m.from === from && m.code === code)?.to ?? '';
                    return (
                      <label className="block px-4 pb-3 space-y-1">
                        <span className="block text-xs text-[var(--text-secondary)]">{t('camAi.moveTo.label')}</span>
                        <select
                          className="aurora-input w-full h-9 py-0 text-[13px]"
                          value={now}
                          disabled={busy}
                          onChange={(e) => {
                            const v = e.target.value;
                            const was = moves;
                            setMoves([...moves.filter((m) => !(m.from === from && m.code === code)), ...(v ? [{ from, code, to: v }] : [])]);
                            const op = (result.setups.findIndex((x) => x.side === v) + 1) * 10;
                            addChange({ label: v ? t('camAi.changes.moved', { tool: ops[0].tool, op }) : t('camAi.changes.movedBack', { tool: ops[0].tool }), undo: () => setMoves(was) });
                          }}
                        >
                          <option value="">{t('camAi.moveTo.here', { op: (sel.i + 1) * 10 })}</option>
                          {result.setups.map((x, j) => (j === sel.i ? null : <option key={x.side} value={x.side}>{t('camAi.moveTo.op', { op: (j + 1) * 10, side: x.side })}</option>))}
                        </select>
                        <span className="block text-xs text-[var(--text-secondary)]">{t('camAi.moveTo.hint')}</span>
                      </label>
                    );
                  })()}
                  <p className="px-4 pb-4 text-xs text-[var(--text-secondary)]">{t('camAi.everywhere')}</p>
                </>
              );
            })()}
        <div className="p-4 space-y-3 text-[13px]">
            {!prep && <p className="text-[var(--text-secondary)]">{t('camAi.ws.empty')}</p>}

            {prep && sel.kind === 'part' && (
              <>
                {prep.title ? (
                  <dl className="space-y-1">
                    <div><dt className="inline text-[var(--text-secondary)]">{t('camAi.part.title')}: </dt><dd className="inline font-medium text-[var(--text-primary)]">{prep.title}</dd></div>
                    {prep.sap && <div><dt className="inline text-[var(--text-secondary)]">{t('camAi.part.sap')}: </dt><dd className="inline font-mono text-[var(--text-primary)]">{prep.sap}</dd></div>}
                  </dl>
                ) : (
                  // The type chosen: only the fact stays, neutral (a step no longer missing).
                  partType ? <p className="text-[var(--text-secondary)]">{t('camAi.part.noName')}</p> : <p className="text-[var(--orange-text)]">{t('camAi.part.noTitle')}</p>
                )}
                {partFields()}
                {shapesList()}
                {whiteFields()}
                {finishFields()}
                {textFields()}
              </>
            )}

            {judged && (handEdited || madeSwaps.length > 0 || lostShapes > 0 || skip.length > 0 || cutInto) && (
              <section className="space-y-1.5 rounded-[var(--radius-md)] border border-[var(--accent-primary)]/40 p-2.5" aria-live="polite">
                <p className="text-[var(--text-primary)]">
                  {[
                    Object.keys(opEdits).length ? t('camAi.opEdit.changed', { count: Object.keys(opEdits).length }) : '',
                    Object.values(opOrder).some((c) => c.length > 0) ? t('camAi.opEdit.moved') : '',
                    cutInto ? (({ key: _k, ...v }) => t('camAi.note.cutInto', v))(judged.notes.find((n) => n.key === 'cutInto')!) : alike(judged) ? t('camAi.opEdit.alike', { pct: fmt(judged.match * 100, 1) }) : judged.blind && alike({ ...judged, blind: false, offSize: false }) ? t('camAi.opEdit.blind') : judged.offSize && alike({ ...judged, offSize: false }) ? t('camAi.opEdit.handDrill') : t('camAi.opEdit.differs', { pct: fmt(judged.match * 100, 1), mm3: fmt(judged.gouge, 0) }),
                    // Its 'Download is blocked until you accept' goes once accepted (it stayed: hunt R2C-4).
                    lostShapes && !accepted ? t('camAi.shapesLost', { count: lostShapes }) : '',
                  ].filter(Boolean).join(' ')}
                </p>
                {safeButHold(judged) && (!alike(judged) || judged.misplaced > 0) && (
                  <label className="flex items-center gap-2 min-h-9 text-[var(--text-primary)]">
                    <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
                    {t('camAi.opEdit.accept')}
                  </label>
                )}
              </section>
            )}
            {/* You (2026-12-01): asked for more clampings than CAM AI needs: that many anyway, or as many as it needs. */}
            {fewer && (
              <section className="space-y-2 rounded-[var(--radius-md)] border border-[var(--accent-primary)]/40 p-2.5" aria-live="polite">
                <p className="text-[var(--text-primary)]">{t('camAi.setupCount.ask', { count: fewer.count, used: fewer.used })}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-primary text-xs min-h-9 px-3"
                    disabled={busy}
                    onClick={() => {
                      setSetupForce(true);
                      remakeWith(true);
                    }}
                  >
                    {t('camAi.setupCount.makeN', { count: fewer.count })}
                  </button>
                  {/* Asked for those, CAM AI plans the same program (camRules): nothing to make again. */}
                  <button type="button" className="btn-secondary text-xs min-h-9 px-3" disabled={busy} onClick={() => setSetupCount(fewer.used)}>
                    {t('camAi.setupCount.keep', { used: fewer.used })}
                  </button>
                </div>
              </section>
            )}
            {editsDropped && <p className="text-[var(--text-secondary)]" role="status">{t('camAi.opEdit.dropped')}</p>}
            {editRefused && <p className="text-[var(--orange-text)]" role="alert">{t('camAi.opEdit.refused')}</p>}
            {/* A tool put in by hand the planner did not use as asked (you, 2026-12-03): why, here too. */}
            {result?.notes.filter((n) => n.key === 'swapUnknown' || n.key === 'swapKind' || n.key === 'swapNoHole' || n.key === 'swapRefused' || n.key === 'swapShort').map(({ key, ...v }, i) => (
              <p key={i} className="text-[var(--orange-text)]" role="alert">{t(`camAi.note.${key}`, v)}</p>
            ))}
            {prep && chosen && sel.kind === 'stock' && (
              <>
                <button type="button" role="switch" aria-checked={autoStock} onClick={() => choose(() => setAutoStock(!autoStock))} disabled={busy} className="no-glass flex items-center gap-2 text-xs text-[var(--text-primary)] min-h-11">
                  <span className={`relative w-9 h-5 rounded-full transition-colors ${autoStock ? 'bg-[var(--accent-primary)]' : 'bg-[rgba(var(--ov),0.22)]'}`} aria-hidden>
                    <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${autoStock ? 'translate-x-4' : ''}`} />
                  </span>
                  {t('camAi.stock.auto')}
                </button>
                {!autoStock && (
                  <fieldset
                    className="space-y-2"
                    disabled={busy}
                    // Over a made program the first touch or key asks first and changes nothing: typed per key, the
                    // question took the keys after the first ('13' became 1: hunt R2C-2).
                    onPointerDownCapture={(e) => { if (result && !dialog && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); choose(() => {}); } }}
                    onKeyDownCapture={(e) => { if (result && !dialog && (e.target as HTMLElement).tagName === 'INPUT' && e.key.length === 1) { e.preventDefault(); choose(() => {}); } }}
                  >
                    <legend className="sr-only">{t('camAi.stock.manual')}</legend>
                    <div className="inline-flex rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-0.5" role="radiogroup" aria-label={t('camAi.stock.manual')}>
                      {(['total', 'side'] as const).map((m) => (
                        <button key={m} type="button" role="radio" aria-checked={stockMode === m} onClick={() => choose(() => setStockMode(m))} className={`no-glass text-xs px-3 min-h-9 rounded-[calc(var(--radius-md)-2px)] ${stockMode === m ? 'bg-[var(--accent-primary)]/15 text-[var(--text-primary)] font-medium' : 'text-[var(--text-secondary)]'}`}>
                          {t(`camAi.stock.${m}`)}
                        </button>
                      ))}
                    </div>
                    {stockMode === 'total' ? (
                      (['X', 'Y', 'Z'] as const).map((axis, k) => (
                        <label key={axis} className="grid grid-cols-[1fr_7rem] items-center gap-2">
                          <span className="text-[var(--text-secondary)]">{t('camAi.stock.totalAxis', { axis })}</span>
                          <input className="aurora-input w-full min-w-0 text-xs px-2 tabular-nums" type="text" inputMode="decimal" value={totals[k]} onChange={(e) => { const typed = e.target.value.replace(',', '.'); choose(() => setTotals(totals.map((v, i) => (i === k ? typed : v)))); }} />
                        </label>
                      ))
                    ) : (
                      <>
                        <CamStockBox size={chosen.size} values={sides.map((v, i) => (i === whiteAt ? '0' : v))} locked={whiteAt} onChange={(i, v) => choose(() => setSides(sides.map((x, k) => (k === i ? v : x))))} />
                        {whiteAt >= 0 && <p className="text-[var(--text-secondary)]">{t('camAi.stock.whiteNone', { side: STOCK_SIDES[whiteAt] })}</p>}
                      </>
                    )}
                    {!excessOk && <p className="text-[var(--orange-text)]" role="alert">{t(sidesOk ? 'camAi.stock.tooSmall' : 'camAi.stock.sideRange')}</p>}
                  </fieldset>
                )}
                {shown && under1 === 'tooThin' && <p className="flex gap-2 text-[var(--orange-text)]" role="alert"><AlertTriangle size={15} className="shrink-0" aria-hidden />{whiteAt === 4 ? t('camAi.stock.whiteDown') : t('camAi.stock.tooThin', { mm: fmt(shown[4], 1), gap: fmt(gapMm, 2), need: fmt(underNeed(gapMm), 2) })}</p>}
                {shown && topThin && under1 !== 'tooThin' && <p className="flex gap-2 text-[var(--orange-text)]" role="alert"><AlertTriangle size={15} className="shrink-0" aria-hidden />{t('camAi.stock.topThin', { mm: fmt(shown[5], 1) })}</p>}
                {shown && under1 === 'lowGrip' && <p className="flex gap-2 text-[#facc15]" role="status"><AlertTriangle size={15} className="shrink-0" aria-hidden />{t('camAi.stock.lowGrip', { mm: fmt(shown[4], 1), want: fmt(underNeed(gapMm, GRIP_WANT), 2) })}</p>}
                {raw && excess && (
                  <dl className="grid grid-cols-3 gap-2">
                    {(['X', 'Y', 'Z'] as const).map((axis, k) => (
                      <div key={axis} className="rounded-[var(--radius-md)] border border-[#f5a524]/40 px-2 py-1.5">
                        <dt className="text-xs text-[var(--text-secondary)]">{axis}</dt>
                        <dd className="font-semibold tabular-nums text-[var(--text-primary)]">{fmt(chosen.size[k] + excess[k], 1)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {excess && excessOk && !margins && <p className="text-[var(--text-secondary)]">{t('camAi.stock.added', { x: fmt(excess[0], 1), y: fmt(excess[1], 1), z: fmt(excess[2], 1), top: fmt(shown?.[5] ?? 0, 1) })}</p>}
                {whiteFields()}
                {finishFields()}
                {textFields()}
              </>
            )}

            {prep && chosen && sel.kind === 'setup' && (
              <>
                {sel.i < 2 && !result && (
                  <>
                    {((sel.i === 0 && !locked1) || (sel.i === 1 && locked1 && !locked2)) && <p className="flex gap-2 text-[var(--text-primary)]"><MousePointerClick size={15} className="shrink-0 text-[var(--blue-text)]" aria-hidden />{t('camAi.pickHint', { n: sel.i + 1 })}</p>}
                    <dl className="space-y-1 text-[var(--text-secondary)]">
                      <div className="flex justify-between gap-2"><dt>{t('camAi.ws.top')}</dt><dd className="text-[var(--text-primary)] text-right"><span className="font-mono">{sel.i === 0 ? chosen.side : side2}</span>{sel.i === 0 && chosen.spin ? ` · ${t('camAi.layout.turned')}` : sel.i === 1 && !second ? ` · ${t('camAi.proposed')}` : ''}</dd></div>
                      {sel.i === 0 && <div className="flex justify-between gap-2"><dt>{t('camAi.ws.inVise')}</dt><dd className="tabular-nums text-[var(--text-primary)]">{t('camAi.layout.size', { x: fmt(chosen.size[0], 1), y: fmt(chosen.size[1], 1), z: fmt(chosen.size[2], 1) })}</dd></div>}
                    </dl>
                    <div className="flex flex-wrap gap-2">
                      {sel.i === 0 && !locked1 && (
                        <button type="button" onClick={() => { setLocked1(true); setSel({ kind: 'setup', i: 1 }); }} disabled={!chosen.fits} className="btn-primary text-xs min-h-11 px-4 flex items-center gap-1.5">
                          <Check size={14} /> {t('camAi.confirmSetup', { n: 1 })}
                        </button>
                      )}
                      {/* Why Confirm is off (hunt A1-6): this face up, or no way at all. */}
                      {sel.i === 0 && !locked1 && !chosen.fits && (
                        <p role="alert" className="basis-full text-xs text-[var(--orange-text)]">{prep.layouts.some((l) => l.fits) ? t('camAi.pickNote.noFit') : t('camAi.layout.fitsNoWay')}</p>
                      )}
                      {sel.i === 1 && locked1 && !locked2 && (
                        <>
                          <button type="button" onClick={() => { setLocked2(true); setSel({ kind: 'stock' }); }} className="btn-primary text-xs min-h-11 px-4 flex items-center gap-1.5">
                            <Check size={14} /> {t('camAi.confirmSetup', { n: 2 })}
                          </button>
                          {second && <button type="button" onClick={() => setSecond(null)} className="btn-secondary text-xs min-h-11 px-3">{t('camAi.useProposal')}</button>}
                        </>
                      )}
                      {((sel.i === 0 && locked1) || (sel.i === 1 && locked2)) && !busy && (
                        <button type="button" onClick={() => unlock(sel.i as 0 | 1)} className="btn-secondary text-xs min-h-11 px-3 flex items-center gap-1.5">
                          <Pencil size={13} /> {t('camAi.changeSetup', { n: sel.i + 1 })}
                        </button>
                      )}
                    </div>
                    {sel.i === 0 && !locked1 && (
                      <details>
                        <summary className="cursor-pointer min-h-9 flex items-center text-[var(--text-secondary)]">{t('camAi.layout.others')}</summary>
                        <fieldset className="grid grid-cols-3 gap-1.5 mt-1" disabled={busy}>
                          <legend className="sr-only">{t('camAi.layout.others')}</legend>
                          {prep.layouts.map((l, i) => (
                            <label key={i} title={`${t('camAi.layout.up', { side: l.side })}${l.spin ? `, ${t('camAi.layout.turned')}` : ''}`} className={`relative rounded-[6px] border p-1 cursor-pointer ${layout === i ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/8' : 'border-[var(--border-subtle)]'} ${l.fits ? '' : 'opacity-40 cursor-not-allowed'}`}>
                              <input type="radio" name="cam-layout" className="sr-only" checked={layout === i} disabled={!l.fits} onChange={() => chooseLayout(i)} aria-label={`${t('camAi.layout.up', { side: l.side })}${l.spin ? `, ${t('camAi.layout.turned')}` : ''}`} />
                              {views[i] ? <img src={views[i]} alt="" className="w-full aspect-square object-contain" /> : <div className="w-full aspect-square" aria-hidden />}
                              <span className="block text-center font-mono text-xs text-[var(--text-secondary)]">{l.side}{l.spin ? ' ⟲' : ''}</span>
                            </label>
                          ))}
                        </fieldset>
                      </details>
                    )}
                  </>
                )}
                {/* Its settings (you): how the part lies, turned by quarter turns about X and Y, with your model's green figure. */}
                {result?.setups[sel.i] && setupOpen === sel.i && !busy && (
                  <TurnPanel
                    key={sel.i}
                    n={sel.i + 1}
                    made={result.setups[sel.i].R as Mat3}
                    turned={turned[sel.i]}
                    tris={prep.tris}
                    used={result.setups.slice(0, sel.i).map((x) => x.side)}
                    onPress={(p) => turnBy(sel.i, p)}
                    onOwn={() => turnOwn(sel.i)}
                  />
                )}
                {sel.i === 0 && (clampMode || (!!result && !busy)) && cale1 !== null && <ClampPanel key={setupOpen === 0 ? 'open' : 'shut'} cale={cale1} own={clamp1 !== null ? own1 : null} mine={clamp1 !== null} grip={JAW - cale1} intoPart={cale1 > 0 && chosen ? JAW - cale1 - (-chosen.size[2] - lo1) : 0} seam={!!chosen && -chosen.size[2] - lo1 > 0.5 && cale1 > 0 && !clearOf(lo1, chosen.size[2], JAW - cale1, gapMm)} gap={gapMm} jaw={jaw} onAct={clampAct} pending={result && clamp1 !== null && clamp1 !== result.setups[0]?.cale ? clamp1 : undefined} refused={refused1} stop={stop1} stopPending={!!result && stop1 !== Number(result.setups[0]?.notes.join(' ').match(/(\d+) MM ZWISCHENLAGE IN X-/)?.[1] ?? 0)} onStop={(v) => { holdChanged(v ? t('camAi.changes.stop', { n: 1, mm: v }) : t('camAi.changes.stopNone', { n: 1 })); setStop1(v); resetLater(); }} onOwn={() => { holdChanged(t('camAi.changes.own', { n: 1 })); setClamp1(null); resetLater(); }} cales={cales1} onCale={(v) => { holdChanged(v ? t('camAi.changes.parallels', { n: 1, mm: fmt(v, 0) }) : t('camAi.changes.table', { n: 1 })); setClamp1(v); resetLater(); }} y={laterX[0]?.y} onY={(v) => { holdChanged(v === undefined ? t('camAi.changes.yAuto', { n: 1 }) : v ? t('camAi.changes.y', { n: 1, mm: v }) : t('camAi.changes.yNone', { n: 1 })); setLaterX((x) => ({ ...x, 0: { ...x[0], y: v } })); }} yp={laterX[0]?.yp} onYp={(v) => { holdChanged(t('camAi.hold.changed', { n: 1 })); setLaterX((x) => ({ ...x, 0: { ...x[0], yp: v } })); resetLater(); }} made={!!result && setupOpen !== 0} onOpenChange={(o) => setSetupOpen(o ? 0 : null)} />}
                {sel.i > 0 && result?.setups[sel.i] && !busy && (
                  <LaterClampPanel
                    key={`${sel.i}-${setupOpen === sel.i}`}
                    openAt={setupOpen === sel.i}
                    n={sel.i + 1}
                    made={result.setups[sel.i]}
                    used={result.setups.slice(0, sel.i).map((x) => x.side)}
                    asked={later[sel.i]}
                    spacers={laterX[sel.i] ?? {}}
                    madeTurn={madeTurns[sel.i] ?? {}}
                    emptySide={!!laterX[sel.i]?.side && result.notes.some((x) => x.key === 'sideEmpty' && x.side === laterX[sel.i]?.side)}
                    refusals={result.notes.filter((x) => x.setup === sel.i + 1 && (x.key === 'clampRefused' || x.key === 'jawRefused' || x.key === 'stepRefused' || x.key === 'stepCaleRefused' || x.key === 'stepHold' || x.key === 'stopRefused' || x.key === 'spacerRefused'))}
                    onAsk={(v, x) => askLater(sel.i, v, x)}
                    picking={parallelPick === sel.i}
                    pickBad={parallelPick === sel.i ? pickBad : null}
                    onPickParallels={(on) => { setPickBad(null); setParallelPick(on ? sel.i : null); }}
                  />
                )}
                {result?.setups[sel.i] && <SetupPanel setup={result.setups[sel.i]} />}
              </>
            )}

            {result && sel.kind === 'program' && (
              <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                {t('camAi.fileName')}
                <input
                  type="text"
                  value={typedName}
                  placeholder={`${name || 'PROGRAMM'}.nc`}
                  onChange={(e) => setOutName({ part: name, typed: e.target.value })}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={120}
                  className="h-8 px-2 rounded-[6px] border border-[var(--border-subtle)] bg-transparent font-mono text-[13px] text-[var(--text-primary)]"
                />
                <span>{t('camAi.fileNameHint')}</span>
              </label>
            )}
            {result && sel.kind === 'program' && machine && (
              <ProgramPanel
                result={judged ?? result}
                accepted={mayAccept}
                sideStock={changes.find((c) => c.sideStock !== undefined)?.sideStock ?? sideStock}
                machineName={machine.name}
                changed={changed.length + pendingSkips}
                removed={skipDraft.map((k) => ({ key: k, label: skipLabels[k] ?? k }))}
                onRestore={(k) => {
                  setSkipDraft((d) => d.filter((x) => x !== k));
                  setChanges((l) => l.filter((c) => c.removed !== k));
                }}
                shown={ghostOn}
                onShow={setGhostOn}
              />
            )}

            {run.state === 'error' && (
              <p className="badge-danger text-xs py-1.5 px-3" role="alert">
                {run.error === 'failed' ? t('camAi.failed') : run.error === 'thinBlank' ? t('camAi.stock.thinRefused') : run.error === 'toolDb' ? t('camAi.db.loadFailed') : t(`camAi.modelErrors.${run.error}`)}
              </p>
            )}
        </div>
      </div>
    </>
  );

  // A batch part not shown: its state kept, nothing drawn (its 3D views free their graphics).
  if (inBatch && !inBatch.shown) return null;
  if (batchOpen) return <CamBatch Workspace={CamAi} onClose={() => shrinkOut(() => setBatchOpen(false))} />;

  if (opened)
    return (
      <>
        <CamOpened name={opened.name} code={opened.code} model={model} machine={machine ?? brandMachine(brand, 'lubricant', toolMachines, currentRegion().id) ?? undefined} onSend={(...a) => leave(() => onSend(...a), true)} onExit={() => leave(onExit)} onClose={(changed) => (changed ? setLeaveAsk({ go: () => setOpened(null), send: false, close: true }) : setOpened(null))} />
        {leaveDialog()}
      </>
    );

  return (
    <div className="cam-ws h-full w-full flex flex-col bg-[var(--bg-page)] text-[13px] text-[var(--text-primary)]">
      <input ref={programRef} type="file" accept=".nc,.txt,.tap,.mpf,.ngc,.cnc,.h,.min,.x20,.c96,.000,text/plain" className="hidden" onChange={(e) => { void openProgram(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={fileRef} type="file" accept=".pdf,.stl,.step,.stp" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); setDialog(true); e.target.value = ''; }} />

      {/* One bar: back to the app, the file, its stock and checks, its time, Download and Send. Its least important words go
          first as the window narrows (the app's name, Beta, the stock chip, Send's word): the ⋯ menu ran off the edge under 1366 px. */}
      <header className="h-12 shrink-0 flex items-center gap-1 sm:gap-2 px-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)]">
        {/* A batch part: back to the batch, where it stays as it is. */}
        <button type="button" onClick={() => (inBatch ? inBatch.onBack() : leave(onExit))} title={t(inBatch ? 'camAi.batch.toList' : 'camAi.ws.backTitle')} aria-label={t(inBatch ? 'camAi.batch.toList' : 'camAi.ws.backTitle')} className="no-glass h-8 flex items-center gap-2 pl-1.5 pr-2.5 rounded-[8px] hover:bg-[rgba(var(--ov),0.08)]">
          <ArrowLeft size={16} stroke={1.8} className="text-[var(--text-secondary)]" aria-hidden />
          <span className="w-6 h-6 rounded-[6px] bg-gradient-to-br from-[var(--blue-500)] to-violet-700 hidden sm:grid place-items-center text-white font-mono font-bold text-xs" aria-hidden>//</span>
          <span className="text-[13px] font-semibold text-[var(--text-primary)] whitespace-nowrap hidden 2xl:inline">{t('camAi.ws.back')}</span>
        </button>
        <span className="text-[var(--text-secondary)] hidden sm:inline" aria-hidden>/</span>
        <span className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
          <Cpu size={16} stroke={1.6} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />
          <span className="text-[13px] font-semibold sr-only sm:not-sr-only">CAM AI</span>
          <span className="text-xs text-[var(--orange-text)] hidden 2xl:inline">{t('camAi.beta')}</span>
        </span>
        {prep && (
          <>
            <span className="text-[var(--text-secondary)] hidden sm:inline" aria-hidden>/</span>
            {renaming !== null ? (
              // You (2026-12-03): the file's name changed right here, by the button next to it. Enter or a click away keeps it, Escape leaves it.
              <input
                autoFocus
                type="text"
                value={renaming}
                aria-label={t('camAi.fileName')}
                title={t('camAi.fileNameHint')}
                placeholder={`${name || 'PROGRAMM'}.nc`}
                onFocus={(e) => e.target.setSelectionRange(0, e.target.value.lastIndexOf('.') > 0 ? e.target.value.lastIndexOf('.') : e.target.value.length)}
                onChange={(e) => setRenaming(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                  else if (e.key === 'Escape') {
                    renameLeft.current = true;
                    setRenaming(null);
                  }
                }}
                onBlur={(e) => {
                  if (!renameLeft.current) setOutName({ part: name, typed: e.target.value.trim() === `${name || 'PROGRAMM'}.nc` ? '' : e.target.value });
                  setRenaming(null);
                }}
                spellCheck={false}
                autoComplete="off"
                maxLength={120}
                className="h-8 w-[15rem] max-w-[40vw] px-2 rounded-[6px] border border-[var(--blue-500)] bg-transparent font-mono text-[13px] text-[var(--text-primary)]"
              />
            ) : (
              <>
                <button type="button" onClick={() => setSel({ kind: result ? 'program' : 'part' })} className="no-glass h-8 px-1.5 rounded-[6px] font-mono text-[13px] truncate min-w-0 max-w-[16rem] hover:bg-[rgba(var(--ov),0.08)] hidden sm:block">{result || typedName ? fileName : name}</button>
                <button
                  type="button"
                  onClick={() => {
                    renameLeft.current = false;
                    setRenaming(fileName);
                  }}
                  title={t('camAi.renameHint')}
                  aria-label={t('camAi.rename')}
                  className="no-glass h-7 shrink-0 whitespace-nowrap hidden sm:inline-flex items-center gap-1.5 px-2 rounded-[6px] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[rgba(var(--ov),0.08)]"
                >
                  {/* Its word only where the header has room: under 1536 px the buttons after it ran off the edge. */}
                  <Pencil size={14} stroke={1.6} aria-hidden /> <span className="hidden 2xl:inline">{t('camAi.rename')}</span>
                </button>
              </>
            )}
          </>
        )}
        {chosen && excess && (
          <button type="button" onClick={() => show({ kind: 'stock' })} title={t('camAi.ws.stockTitle')} className="no-glass h-7 shrink-0 whitespace-nowrap hidden xl:inline-flex items-center gap-1.5 px-2 rounded-[6px] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] tabular-nums hover:text-[var(--text-primary)]">
            <Box size={14} stroke={1.6} aria-hidden />
            {[0, 1, 2].map((k) => fmt(chosen.size[k] + excess[k], 1)).join('×')}
          </button>
        )}
        <Popover.Root>
          <Popover.Trigger asChild>
            <button type="button" className={`no-glass h-7 shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 rounded-[8px] border text-xs font-medium ${run.state === 'busy' || checking || (result && !issues && pendingMake) ? 'border-[var(--blue-500)]/40 text-[var(--blue-text)]' : !result ? 'border-[var(--border-subtle)] text-[var(--text-secondary)]' : !issues && ownedNow.length && !ok ? 'border-[var(--orange-text)]/50 bg-[var(--orange-text)]/10 text-[var(--orange-text)]' : !issues ? 'border-[#4ade80]/40 bg-[#4ade80]/10 text-[var(--green-text,#1fb257)]' : 'border-[#f87171]/45 bg-[#f87171]/12 text-[#f87171]'}`}>
              {run.state === 'busy' || checking ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden /> : !result ? null : issues ? <AlertTriangle size={14} stroke={2} aria-hidden /> : pendingMake ? <RefreshCw size={14} stroke={2} aria-hidden /> : <CheckCircle2 size={14} stroke={2} aria-hidden />}
              {/* On a phone its icon alone once it has one (the popover says it all): hunt A1-4. */}
              <span className={run.state === 'busy' || checking || result ? 'sr-only sm:not-sr-only' : ''}>{run.state === 'busy' ? t('camAi.ws.checking') : checking ? t('camAi.opEdit.checking') : !result ? t('camAi.ws.notMade') : issues ? t('camAi.ws.issues', { count: issues }) : pendingMake ? t('camAi.ws.waiting') : ownedNow.length && !ok ? t('camAi.ws.byYou', { count: ownedNow.length }) : t('camAi.ws.checked', { pct: fmt(result.match * 100, 1) })}</span>
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content align="start" sideOffset={6} className="cam-pop z-[1000] w-[22rem] p-2">
              <p className={`px-2 pt-1 pb-2 text-[13px] font-semibold ${!result ? 'text-[var(--text-primary)]' : !issues && pendingMake ? 'text-[var(--blue-text)]' : ok ? 'text-[var(--green-text,#1fb257)]' : 'text-[var(--orange-text)]'}`} role="status">
                {checking ? t('camAi.opEdit.checking') : verdict ? (!issues && pendingMake ? t('camAi.makeFirst') : !ok && okNow ? t('camAi.ws.ownedText') : verdict.text) : next ? t(`camAi.ws.next.${next}`) : t('camAi.ws.ready')}
              </p>
              {/* You: another side up first holds every clamping in the vise: one click lays the part so, turns by hand undone, the
                  program made put away (asked first), then its setups confirmed and Make as for a new part (it stuck: hunt B1-5). */}
              {holdOther && holdAt >= 0 && !busy && (
                <button type="button" onClick={() => choose(() => { chooseLayout(holdAt); setTurned({}); })} className="no-glass mx-2 mb-2 h-8 px-2.5 rounded-[6px] border border-[var(--blue-500)]/40 text-[13px] font-medium text-[var(--blue-text)] hover:bg-[rgba(var(--ov),0.08)]">
                  {t('camAi.holdOtherUse', { side: holdOther.side })}
                </button>
              )}
              {checks.length > 0 && !checking && (
                <ul aria-label={t('camAi.ws.checksTitle')}>
                  {checks.map((c) => {
                    const mine = c.bad && ownedNow.includes(c.key);
                    return (
                      <li key={c.key} className="flex flex-wrap items-center gap-x-2 gap-y-1 min-h-8 py-1 px-2 border-t border-[var(--border-subtle)] text-[13px]">
                        <span className={`w-2 h-2 rounded-full ${!c.bad ? 'bg-[#4ade80]' : mine ? 'bg-[var(--orange-text)]' : 'bg-[#f87171]'}`} aria-hidden />
                        <span className="flex-1 text-[var(--text-primary)]">{c.label}</span>
                        <span className="text-xs text-[var(--text-secondary)] tabular-nums">{c.value}</span>
                        {/* You (2026-12-04): any problem the user takes on ("I checked, I confirm"); undone by the same button. */}
                        {c.bad && (
                          <button
                            type="button"
                            className={`no-glass basis-full ml-4 h-7 px-2.5 rounded-[6px] border text-xs font-medium inline-flex items-center gap-1.5 justify-center ${mine ? 'border-[var(--orange-text)]/50 text-[var(--orange-text)] bg-[var(--orange-text)]/10' : 'border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[rgba(var(--ov),0.08)]'}`}
                            aria-pressed={mine}
                            aria-label={t(mine ? 'camAi.ws.unconfirmFor' : 'camAi.ws.confirmFor', { what: c.label })}
                            title={t('camAi.ws.confirmHelp')}
                            onClick={() => own(c.key, !mine)}
                            disabled={busy || checking}
                          >
                            {mine ? <CheckCircle2 size={14} stroke={1.8} aria-hidden /> : <Check size={14} stroke={1.8} aria-hidden />}
                            {t(mine ? 'camAi.ws.confirmed' : 'camAi.ws.confirm')}
                          </button>
                        )}
                      </li>
                    );
                  })}
                  <li className="flex items-center gap-2 h-8 px-2 border-t border-[var(--border-subtle)] text-[13px]">
                    <span className="w-2 h-2 rounded-full bg-[var(--text-tertiary)]" aria-hidden />
                    <span className="flex-1 text-[var(--text-primary)]">{t('camAi.ws.check.program')}</span>
                    <span className="text-xs text-[var(--text-secondary)] tabular-nums">{machine?.name} · {templatesFor ?? material}</span>
                  </li>
                </ul>
              )}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <span className="flex-1" />
        {/* Under 1400 px the Inspector button takes its place (the header would overflow). */}
        {result && wide && (
          <span className="hidden 2xl:inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 px-2 text-xs text-[var(--text-secondary)] tabular-nums" title={t('camAi.ws.timeChip', { min: fmt(result.minutes, 0), n: result.toolChanges })}>
            <Clock size={15} stroke={1.6} aria-hidden />
            {t('camAi.ws.timeChip', { min: fmt(result.minutes, 0), n: result.toolChanges })}
          </span>
        )}
        {!wide && (
          <button type="button" className={barBtn} onClick={toggleInspector} aria-expanded={inspectorOpen}>
            {/* Under 900 px the bar's buttons show their icon only (their names stay for screen readers): hunt A1-4, B1-8. */}
            <SidebarRightExpand size={16} stroke={1.6} aria-hidden /> <span className="sr-only min-[900px]:not-sr-only">{t('camAi.ws.inspector')}</span>
          </button>
        )}
        {/* Fast: the tool database's fast cutting conditions (a faster program, more risk to the tools); made again when switched. */}
        <button type="button" className={`${barBtn} ${fast ? '!border-[#f5a524]/70 !text-[#f5a524] bg-[#f5a524]/10' : ''}`} aria-pressed={fast} onClick={() => choose(() => setFast((v) => !v))} disabled={busy} title={t(fast ? 'camAi.fast.on' : 'camAi.fast.off')}>
          <Bolt size={16} stroke={1.8} aria-hidden /> <span className="sr-only min-[900px]:not-sr-only">{t('camAi.fast.button')}</span>
        </button>
        {/* You (2026-12-01): how many clampings, or CAM AI decides; made again when changed. */}
        <label className="flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]" title={t('camAi.setupCount.help')}>
          <span className="sr-only min-[900px]:not-sr-only">{t('camAi.setupCount.label')}</span>
          <select
            className="aurora-input h-8 py-0 px-2 text-[13px] cursor-pointer"
            aria-label={t('camAi.setupCount.label')}
            value={setupCount ?? ''}
            disabled={busy}
            onChange={(e) => {
              const v = e.target.value ? Number(e.target.value) : undefined;
              choose(() => {
                setSetupCount(v);
                setSetupForce(false);
              });
            }}
          >
            <option value="" className="bg-[var(--bg-panel)]">{t('camAi.setupCount.auto')}</option>
            {[2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n} className="bg-[var(--bg-panel)]">{n}</option>
            ))}
          </select>
        </label>
        {!inBatch && (
          <button type="button" className={barBtn} onClick={download} disabled={!okNow || busy || checking || waiting || handTool || badNumber !== undefined} title={checking ? t('camAi.opEdit.checking') : handTool ? t('camAi.opEdit.handTool') : badNumber !== undefined ? t('camAi.opEdit.badNumber', { t: badNumber }) : waiting ? t('camAi.makeFirst') : ok ? undefined : t('camAi.locked')}>
            <Download size={16} stroke={1.6} aria-hidden /> <span className="sr-only min-[900px]:not-sr-only">{t('camAi.download')}</span>
          </button>
        )}
        {inBatch ? (
          // A batch part: Done once prepared (made with the others from the batch), then Reject or Confirm once made.
          result ? (
            <>
              <button type="button" className={barBtn} onClick={() => void viewShot().then(inBatch.onReject)} disabled={busy}>
                <X size={16} stroke={1.8} aria-hidden /> <span className="sr-only min-[900px]:not-sr-only">{t('camAi.batch.reject')}</span>
              </button>
              <button
                type="button"
                className="btn-primary h-8 px-3.5 text-[13px] shrink-0 whitespace-nowrap inline-flex items-center gap-2"
                onClick={() => {
                  setConfirmedOf(result);
                  inBatch.onBack();
                }}
                disabled={!passedNow || busy || checking || waiting}
                title={checking ? t('camAi.opEdit.checking') : handTool ? t('camAi.opEdit.handTool') : badNumber !== undefined ? t('camAi.opEdit.badNumber', { t: badNumber }) : waiting ? t('camAi.makeFirst') : passedNow ? t('camAi.batch.confirmHint') : t('camAi.locked')}
              >
                {confirmed ? <CheckCircle2 size={16} stroke={1.8} aria-hidden /> : <Check size={16} stroke={1.8} aria-hidden />} {t(confirmed ? 'camAi.batch.confirmed' : 'camAi.batch.confirm')}
              </button>
            </>
          ) : run.state === 'busy' ? (
            <button type="button" className={barBtn} onClick={stop}>
              <Square size={15} aria-hidden /> <span className="sr-only min-[900px]:not-sr-only">{t('camAi.stop')}</span>
            </button>
          ) : (
            <button type="button" className="btn-primary h-8 px-3.5 text-[13px] shrink-0 whitespace-nowrap inline-flex items-center gap-2" onClick={inBatch.onDone} disabled={!ready || busy} title={ready ? t('camAi.batch.doneHint') : next ? t(`camAi.ws.next.${next}`) : undefined}>
              <Check size={16} stroke={1.8} aria-hidden /> {t('camAi.batch.done')}
            </button>
          )
        ) : result ? (
          <button type="button" className="btn-primary h-8 px-3.5 text-[13px] shrink-0 whitespace-nowrap inline-flex items-center gap-2" onClick={() => result && okNow && !waiting && machine && leave(() => { countMade(result.code, 'send'); onSend(signed(result.code), fileName, machine.id); }, true)} disabled={!okNow || busy || checking || waiting} title={waiting ? t('camAi.makeFirst') : ok ? t('camAi.send') : t('camAi.locked')}>
            {/* Its icon alone under 1100 px (the tools a drawer), so the ⋯ menu and the file name keep their room. */}
            <Send size={16} stroke={1.8} aria-hidden /> <span className="sr-only xl:not-sr-only">{t('camAi.send')}</span>
          </button>
        ) : run.state === 'busy' ? (
          <button type="button" className={barBtn} onClick={stop}>
            <Square size={15} aria-hidden /> <span className="sr-only min-[900px]:not-sr-only">{t('camAi.stop')}</span>
          </button>
        ) : (
          <button type="button" className="btn-primary h-8 px-3.5 text-[13px] shrink-0 whitespace-nowrap inline-flex items-center gap-2" onClick={makeAgain} disabled={!ready || busy}>
            <Play size={16} stroke={1.8} aria-hidden /> <span className="sr-only min-[900px]:not-sr-only">{t('camAi.generate')}</span>
          </button>
        )}
        {/* Closed with Escape while typing, no blur came: the typed drafts go too (they showed after an Undo: hunt R2C). */}
        <Popover.Root onOpenChange={(o) => { if (!o) { setSideText(null); setGapText(null); } }}>
          <Popover.Trigger asChild>
            <button type="button" className="no-glass w-8 h-8 shrink-0 grid place-items-center rounded-[8px] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[rgba(var(--ov),0.08)]" aria-label={t('camAi.ws.more')} title={t('camAi.ws.more')}>
              <Dots size={18} stroke={1.8} aria-hidden />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content align="end" sideOffset={6} className="cam-pop z-[1000] w-72 p-1">
              {!inBatch && (
                <>
                  <Popover.Close asChild>
                    <button type="button" className={menuItem} onClick={() => askNew(document.querySelector<HTMLElement>('[aria-haspopup="dialog"][aria-expanded="true"]'))} disabled={busy}>
                      <FilePlus2 size={16} stroke={1.6} aria-hidden /> {t('camAi.ws.new')}
                    </button>
                  </Popover.Close>
                  <Popover.Close asChild>
                    <button type="button" className={menuItem} onClick={() => programRef.current?.click()} disabled={busy}>
                      <FileCode2 size={16} stroke={1.6} aria-hidden /> {t('camAi.open.menu')}
                    </button>
                  </Popover.Close>
                </>
              )}
              <Popover.Close asChild>
                <button type="button" className={menuItem} onClick={() => void viewShot().then((shot) => setReporting({ shot }))} disabled={!model}>
                  <AlertTriangle size={16} stroke={1.6} aria-hidden /> {t('camAi.reports.menu')}
                </button>
              </Popover.Close>
              {!inBatch && (
                <>
                  <Popover.Close asChild>
                    <button type="button" className={menuItem} onClick={() => setBatchOpen(true)} disabled={busy}>
                      <Cpu size={16} stroke={1.6} aria-hidden /> {t('camAi.batch.menu')}
                    </button>
                  </Popover.Close>
                  <Popover.Close asChild>
                    <button type="button" className={menuItem} onClick={() => setReportsOpen(true)}>
                      <Database size={16} stroke={1.6} aria-hidden /> {openReports ? t('camAi.reports.listCount', { count: openReports }) : t('camAi.reports.list')}
                    </button>
                  </Popover.Close>
                </>
              )}
              {result && (
                <>
                  <Popover.Close asChild>
                    <button type="button" className={menuItem} onClick={makeAgain} disabled={!ready || busy || checking}>
                      <RefreshCw size={16} stroke={1.6} aria-hidden /> {t('camAi.ws.againKey')}
                    </button>
                  </Popover.Close>
                  {run.state === 'busy' && (
                    <Popover.Close asChild>
                      <button type="button" className={menuItem} onClick={stop}>
                        <Square size={15} aria-hidden /> {t('camAi.stop')}
                      </button>
                    </Popover.Close>
                  )}
                  <Popover.Close asChild>
                    <button type="button" className={menuItem} onClick={() => { setSetupOpen(null); setSimFocus({ setup: 0, play: true, key: Date.now() }); }}>
                      {/* The clamping editor closes (its changes stay listed): the run is seen, not played under it (hunt C1-3). */}
                      <PlayerPlay size={16} stroke={1.6} aria-hidden /> {t('camAi.ws.simulateStart')}
                    </button>
                  </Popover.Close>
                  <Popover.Close asChild>
                    <button type="button" role="menuitemcheckbox" aria-checked={nx} className={menuItem} onClick={() => setNx(!nx)}>
                      <Route size={16} stroke={1.6} aria-hidden /> <span className="flex-1">{t('camAi.ws.nxView')}</span> {nx && <Check size={15} aria-hidden />}
                    </button>
                  </Popover.Close>
                </>
              )}
              <div className="mt-1 pt-2 px-2.5 pb-2 border-t border-[var(--border-subtle)] space-y-1.5">
                <span className="flex items-center gap-2 text-[13px] font-medium"><Settings2 size={16} stroke={1.6} aria-hidden /> {t('camAi.settings')}</span>
                <label className="block space-y-1">
                  <span className="block text-xs text-[var(--text-secondary)]">{t('camAi.sideStock')}</span>
                  <input
                    className="aurora-input w-full h-8 py-0 text-[13px]"
                    type="text"
                    inputMode="decimal"
                    value={sideText ?? sideStock}
                    aria-invalid={!sideTextOk || undefined}
                    onChange={(e) => {
                      const v = e.target.value.replace(',', '.');
                      setSideText(v);
                      if (v.trim() !== '' && Number(v) >= 0 && Number(v) <= 0.5) saveSideStock(Number(v));
                    }}
                    onBlur={() => setSideText(null)}
                  />
                </label>
                {!sideTextOk && <p className="text-xs text-[var(--orange-text)]" role="alert">{t('camAi.sideStockBad', { mm: fmt(sideStock, 2) })}</p>}
                <p className="text-xs text-[var(--text-secondary)]">{t('camAi.sideStockHint')}</p>
                <label className="block space-y-1 pt-1">
                  <span className="block text-xs text-[var(--text-secondary)]">{t('camAi.jawGap')}</span>
                  <input
                    className="aurora-input w-full h-8 py-0 text-[13px]"
                    type="text"
                    inputMode="decimal"
                    value={gapText ?? gapMm}
                    aria-invalid={!gapTextOk || undefined}
                    onChange={(e) => {
                      const v = e.target.value.replace(',', '.');
                      setGapText(v);
                      if (v.trim() !== '' && Number(v) >= JAW_GAP && Number(v) <= JAW_GAP_MAX) saveGap(Number(v));
                    }}
                    onBlur={() => setGapText(null)}
                  />
                </label>
                {!gapTextOk && <p className="text-xs text-[var(--orange-text)]" role="alert">{t('camAi.jawGapBad', { mm: fmt(gapMm, 2) })}</p>}
                <p className="text-xs text-[var(--text-secondary)]">{t('camAi.jawGapHint', { need: fmt(underNeed(gapMm, GRIP_WANT), 2) })}</p>
                <Popover.Close asChild>
                  <button type="button" className={`${menuItem} -mx-2.5 w-[calc(100%+1.25rem)]`} onClick={() => setDbOpen(true)}>
                    <Database size={16} stroke={1.6} aria-hidden /> {t('camAi.db.menu')}
                  </button>
                </Popover.Close>
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </header>

      <div className="flex-1 min-h-0 flex relative">
        {/* The tools of one clamping (or, before a program, what is being prepared). */}
        {!narrow && (leftOpen ? (
          <nav aria-label={t('camAi.ws.tools')} className="w-[260px] shrink-0 flex flex-col overflow-y-auto border-r border-[var(--border-subtle)] bg-[var(--bg-panel)]">{toolList}</nav>
        ) : (
          <div className="w-10 shrink-0 flex flex-col items-center pt-2 border-r border-[var(--border-subtle)] bg-[var(--bg-panel)]">
            <button type="button" className={collapseBtn} onClick={toggleTools} aria-label={t('camAi.ws.showTools')} title={`${t('camAi.ws.showTools')}  [`}>
              <SidebarLeftExpand size={18} stroke={1.6} />
            </button>
          </div>
        ))}

        <main className="flex-1 min-w-0 flex flex-col" aria-label={t('camAi.ws.viewport')}>
          {/* The clampings, one chip each. */}
          {(result || setupNodes.length > 0) && (
            // Wrapped onto a second row when they do not fit: every clamping's chip in sight (a sixth was cut at the edge).
            <div className="min-h-12 shrink-0 flex flex-wrap items-center gap-2 px-3 py-2 border-b border-[var(--border-subtle)]">
              {narrow && (
                <button type="button" className={barBtn} onClick={toggleTools} aria-expanded={toolsOpen}>
                  <SidebarLeftExpand size={16} stroke={1.6} aria-hidden /> {t('camAi.ws.tools')}
                </button>
              )}
              {(result ? result.setups.map((_, i) => i) : setupNodes.map((x) => x.i)).map((i) => {
                const on = (sel.kind === 'setup' || sel.kind === 'tool') && sel.i === i;
                const st = stepName(i);
                return (
                  <button key={i} type="button" onClick={() => { setOpTab(i); setSel({ kind: 'setup', i }); }} aria-pressed={on} className={`no-glass shrink-0 h-8 inline-flex items-center gap-2 px-2.5 rounded-[8px] border text-[13px] ${on ? 'border-[var(--accent-primary)]/60 bg-[var(--accent-primary)]/12 text-[var(--text-primary)]' : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
                    <span className={`w-[18px] h-[18px] rounded-full grid place-items-center text-xs font-semibold ${on ? 'bg-[var(--accent-primary)] text-white' : 'bg-[rgba(var(--ov),0.12)]'}`}>{st.n}</span>
                    {st.turn}
                    {st.rest && (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Parallels size={14} stroke={1.6} aria-hidden /> {st.rest}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          <div className="relative flex-1 min-h-0">
            {/* Every change since the program was made, and the one way to make it again with them (the owner).
                It steps aside while measuring: the measure panel takes the same corner (hunt C1-4). */}
            {result && shownChanges.length > 0 && !measuring && (
              <section aria-labelledby="cam-changes" className="absolute z-20 right-3 bottom-[124px] w-[min(320px,calc(100%-1.5rem))] rounded-[12px] border border-[var(--blue-500)]/40 bg-[var(--bg-panel)]/95 backdrop-blur shadow-[0_8px_24px_rgba(0,0,0,0.45)] p-3 space-y-2">
                <h3 id="cam-changes" className="text-[13px] font-semibold text-[var(--text-primary)]">{t('camAi.changes.title', { count: shownChanges.length })}</h3>
                <ol className="max-h-40 overflow-y-auto list-decimal pl-5 space-y-1 text-xs text-[var(--text-secondary)]" aria-live="polite">
                  {shownChanges.map((c) => (
                    <li key={c.id}>{c.label}</li>
                  ))}
                </ol>
                <div className="flex items-center justify-between gap-2">
                  <button type="button" className="no-glass min-h-9 px-1 text-xs text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--text-primary)] disabled:opacity-40" disabled={busy || checking || !shownChanges.some((c) => c.undo)} onClick={undoLast} title={t('camAi.changes.undoHint')}>
                    {t('camAi.changes.undo')}
                  </button>
                  <button type="button" className="btn-primary h-9 px-4 text-[13px] inline-flex items-center gap-1.5" disabled={!ready || busy || checking} onClick={makeAgain}>
                    <RefreshCw size={14} className={busy ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden /> {t('camAi.changes.make')}
                  </button>
                </div>
              </section>
            )}
            {prep && chosen ? (
              <>
                {/* The simulation stays alive under the clamping 1 editor: its cut part and the part built ahead are kept
                    (coming back must not cut the program again). */}
                {result && (
                  <div className={clampMode ? 'invisible pointer-events-none absolute inset-0' : 'contents'} aria-hidden={clampMode || undefined}>
                <Suspense fallback={null}>
                  <CamSim
                    hidden={clampMode}
                    code={result.code}
                    brand={machine?.brand}
                    model={model}
                    pieces={result.pieces}
                    marked={shapeTris}
                    focus={simFocus}
                    onPickTool={(i, tool, line) => {
                      // The toolpath under the pointer, where its operation has more than one: picked with its tool.
                      const ops = result.setups[i]?.ops ?? [];
                      const of = ops.find((o) => o.parts?.some((x) => x.lines.some(([a, b]) => line >= a && line <= b)));
                      const op = of ?? ops.find((o) => o.tool === tool);
                      if (op) setSel({ kind: 'tool', i, code: op.code });
                      setPartPick(of ? { key: of.key, part: of.parts!.findIndex((x) => x.lines.some(([a, b]) => line >= a && line <= b)) } : null);
                    }}
                    onPickNone={() => setPartPick(null)}
                    lit={(partOf(partShow) ?? partPicked)?.lines ?? null}
                    partBar={
                      partPicked && {
                        label: t('camAi.paths.where', { tool: partPicked.o.tool, n: partPicked.n + 1, of: partPicked.o.parts!.length }),
                        // The last one left goes with the operation, never alone.
                        onDelete: partPicked.left > 1 ? () => setPartOff(partPicked.o.key, partPicked.n, true) : undefined,
                        onMove: (d) => setPartMove(partPicked.o.key, partPicked.n, d),
                        why: t('camAi.paths.last'),
                        busy: busy || checking,
                        onClose: () => setPartPick(null),
                      }
                    }
                    onSetup={followSim}
                    selected={sel.kind === 'tool' ? { setup: sel.i, tool: result.setups[sel.i]?.ops.find((o) => o.code === sel.code)?.tool ?? -1 } : null}
                    runLabel={runLabel}
                    stepLabel={(i) => { const st = stepName(i); return `OP${(i + 1) * 10} · ${st.turn}${st.rest ? ` · ${st.rest}` : ''}`; }}
                    parallels={parallelsText}
                    previews={previews}
                    nx={nx}
                    measure={{ on: measuring, mode: measureMode, onMeasure: setMeasured }}
                    onMeasureToggle={() => { setMeasuring((x) => !x); setMeasured(null); }}
                    rest={{
                      setup: busy ? null : parallelPick,
                      onToggle: (i) => { setPickBad(null); setParallelPick((p) => (p === null && i > 0 ? i : null)); },
                      onPick: pickRest,
                      onHeight: (i, h) => { const was = later[i]; if (was && 'step' in was && was.height !== h) askLater(i, { step: was.step, ...(h ? { height: h } : {}) }, laterX[i] ?? {}); },
                      message: pickBad ?? undefined,
                    }}
                  />
                </Suspense>
                  </div>
                )}
                {(!result || clampMode) && (
                <div className="absolute inset-0">
            <Suspense fallback={null}>
              <CamPartView
                tris={prep.tris}
                R={chosen.R}
                raw={raw}
                blank={result?.blank ?? sideBlank}
                picks={result || busy ? [] : picks}
                picking={result ? null : picking}
                onPick={pickFace}
                finish={{ on: pickWalls && !pickWhite && !result && !busy, picked: finishTris, onToggle: toggleWall }}
                marked={pickedTris ?? shapeTris ?? cornersOn}
                flagged={cornersOn ? cornerFlags : undefined}
                shapePick={shapePicking && !busy ? { onPick: pickShapeAt } : null}
                white={{ on: pickWhite && !result && !busy, side: partType === 'topPlate' ? white : undefined, onPick: (side) => choose(() => { setWhite(side); setPickWhite(false); }) }}
                place={{ on: placing && !pickWalls && !pickWhite && !result && !busy, onPlace: placeText }}
                texts={textLines}
                textEdit={{ on: texts.length > 0 && !placing && !pickWalls && !pickWhite && !result && !busy && !measuring && !shapePicking, items: textBoxes, onChange: editText }}
                measure={measuring ? { mode: measureMode, onMeasure: setMeasured, faceOf: prep.faceOf } : null}
                paths={paths.filter((p) => !p.key || !skipDraft.includes(p.key))}
                ghosts={result ? [...ghosts, ...live.paths].filter((p) => p.key && skipDraft.includes(p.key)) : []}
                ghostOn={ghostOn}
                onPathMenu={
                  result
                    ? (p) => {
                        const at = live.paths.find((x) => x === p);
                        if (!at?.tool) return;
                        setSwapAsk(at.tool);
                        setSel({ kind: 'tool', i: at.setup, code: at.tool });
                      }
                    : undefined
                }
                clamp={clampMode && cale1 !== null ? { cale: cale1, at: cale1, open: jaw.open, slide: jaw.slide, next: nextHint, flash, bad: !!refused1, stop: stop1, y: laterX[0]?.y, yp: laterX[0]?.yp } : null}
                onClamp={clampAct}
                label={clampMode ? t('camAi.clamp1.view') : picking !== null && !result ? t('camAi.view3d') : t('camAi.live.view')}
                className="h-full rounded-none bg-transparent"
                fitKey={fitKey}
              />
            </Suspense>
                </div>
                )}
              </>
            ) : run.state === 'preparing' ? (
            <div className="absolute inset-0 grid place-items-center p-6">
              <div className="w-full max-w-sm">
                <PrepareSteps at={prepStep} />
              </div>
            </div>
            ) : inBatch ? (
            <div className="absolute inset-0 grid place-items-center p-6">
              <p className="badge-danger text-xs py-1.5 px-3 max-w-md" role="alert">{runError ?? t('camAi.failed')}</p>
            </div>
            ) : (
            // You (2026-12-04): one part or many, side by side; the batch button grows into the batch screen.
            <div className="absolute inset-0 grid place-items-center p-6 overflow-y-auto">
              <div className="w-full max-w-[44rem] grid gap-5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  const go = () => { void pick(f); setDialog(true); };
                  if (result) setLeaveAsk({ go, send: false, fresh: true });
                  else go();
                }}
                disabled={busy}
                className="no-glass w-full h-64 border-2 border-dashed border-[var(--border-subtle)] hover:border-[var(--blue-500)]/60 rounded-[var(--radius-lg)] flex flex-col items-center justify-center gap-2 px-6 text-center text-xs text-[var(--text-secondary)] transition-colors"
              >
                <Upload size={26} className="text-[var(--blue-text)]" />
                <span className="text-base font-semibold text-[var(--text-primary)]">{t('camAi.dropTitle')}</span>
                <span className="text-[13px]">{t('camAi.drop')}</span>
                <span>{t('camAi.dropHint')}</span>
              </button>
              <button
                type="button"
                data-batch-tile
                onClick={(e) => growIn(e.currentTarget, () => setBatchOpen(true))}
                disabled={busy}
                className="no-glass group w-full h-64 rounded-[var(--radius-lg)] border border-[var(--blue-text)]/35 bg-[radial-gradient(120%_90%_at_50%_0%,rgba(59,111,212,0.28),rgba(59,111,212,0.06)_60%),var(--bg-card)] shadow-[0_18px_50px_rgba(20,40,90,0.4)] flex flex-col items-center justify-center gap-2 px-6 text-center transition-[translate,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_24px_60px_rgba(20,40,90,0.55)] active:scale-[0.98] motion-reduce:transition-none"
              >
                <span className="relative w-36 h-20 mb-1" aria-hidden>
                  {[Box, Cylinder, Cube].map((Shape, i) => (
                    <span
                      key={i}
                      className={`absolute inset-x-7 inset-y-1 grid place-items-center rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] shadow-[0_8px_18px_rgba(0,0,0,0.3)] text-[var(--blue-text)] transition-[translate,rotate] duration-300 motion-reduce:transition-none ${i === 0 ? '-translate-x-7 translate-y-1.5 -rotate-9 group-hover:-translate-x-10 group-hover:-rotate-13' : i === 1 ? 'translate-x-7 translate-y-1.5 rotate-9 group-hover:translate-x-10 group-hover:rotate-13' : '-translate-y-1'}`}
                    >
                      <Shape size={28} stroke={1.5} />
                    </span>
                  ))}
                </span>
                <span className="text-base font-semibold text-[var(--text-primary)]">{t('camAi.batch.title')}</span>
                <span className="text-[13px] text-[var(--text-secondary)] max-w-[17rem]">{t('camAi.batch.tileText')}</span>
                <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--blue-text)]">
                  {t('camAi.batch.tileOpen')} <ChevronRight size={15} stroke={1.8} aria-hidden />
                </span>
              </button>
              </div>
            </div>
            )}
            {prep && chosen && (
              <MeasurePanel
                on={measuring}
                onToggle={() => { setMeasuring((x) => !x); setMeasured(null); setShapePicking(false); setShapeAt(null); }}
                mode={measureMode}
                onMode={setMeasureMode}
                measured={measured}
                inSim={!!result && !clampMode}
                fit={{ label: t('camAi.sim.fit'), onFit: () => setFitKey((k) => k + 1) }}
                shape={{
                  on: shapePicking,
                  onToggle: () => { setShapePicking((x) => !x); setShapeAt(null); setMeasuring(false); setMeasured(null); },
                  label: t('camAi.pick.button'),
                  help: t('camAi.pick.help'),
                  card: <ShapeCard features={prep.features} at={shapeAt} corner={!!shapeAt && cornerFaces.has(shapeAt.face)} />,
                }}
              />
            )}
          {/* What the view is doing, top centre. */}
          {prep && !result && !busy && pickWhite && (
            <p className="absolute top-3 left-1/2 -translate-x-1/2 max-w-[90%] flex items-center gap-2 rounded-full px-3 py-1.5 text-xs bg-[var(--bg-panel)]/90 backdrop-blur border border-[var(--border-subtle)] text-[var(--text-primary)] shadow">
              <MousePointerClick size={14} className="text-[var(--blue-text)] shrink-0" aria-hidden />
              {t('camAi.white.hint')}
            </p>
          )}
          {prep && !result && !busy && placing && !pickWalls && !pickWhite && (
            <p className="absolute top-3 left-1/2 -translate-x-1/2 max-w-[90%] flex items-center gap-2 rounded-full px-3 py-1.5 text-xs bg-[var(--bg-panel)]/90 backdrop-blur border border-[var(--border-subtle)] text-[var(--text-primary)] shadow">
              <MousePointerClick size={14} className="text-[var(--blue-text)] shrink-0" aria-hidden />
              {t('camAi.text.hint')}
            </p>
          )}
          {prep && !result && !busy && pickWalls && !pickWhite && (
            <p className="absolute top-3 left-1/2 -translate-x-1/2 max-w-[90%] flex items-center gap-2 rounded-full px-3 py-1.5 text-xs bg-[var(--bg-panel)]/90 backdrop-blur border border-[var(--border-subtle)] text-[var(--text-primary)] shadow">
              <MousePointerClick size={14} className="text-[var(--blue-text)] shrink-0" aria-hidden />
              {t('camAi.finish.hint')}
            </p>
          )}
          {prep && !result && !pickWalls && !pickWhite && picking !== null && (
            <p className="absolute top-3 max-lg:top-auto max-lg:bottom-14 left-1/2 -translate-x-1/2 max-w-[90%] flex items-center gap-2 rounded-full px-3 py-1.5 text-xs bg-[var(--bg-panel)]/90 backdrop-blur border border-[var(--border-subtle)] text-[var(--text-primary)] shadow">
              <MousePointerClick size={14} className="text-[var(--blue-text)] shrink-0" aria-hidden />
              {t('camAi.pickHint', { n: picking + 1 })}
            </p>
          )}
          {/* Under the legend on narrower windows, where the hint sits at the bottom (hunt A1-10). */}
          {pickNote && <p role="alert" className="absolute top-14 max-lg:top-auto max-lg:bottom-24 left-1/2 -translate-x-1/2 rounded-full px-3 py-1.5 text-xs bg-[var(--bg-panel)]/95 border border-[#f5b942]/50 text-[var(--orange-text)]">{t(`camAi.pickNote.${pickNote}`)}</p>}
          {run.state === 'busy' && (
            <div className="absolute z-10 left-3 bottom-3 w-[19rem] max-w-[calc(100%-1.5rem)] rounded-[var(--radius-md)] bg-[var(--bg-panel)] shadow-lg">
              <LiveConsole live={live} done={!!result} excess={excess ?? AUTO_EXCESS} />
            </div>
          )}
          {prep && !result && (
            <p className="absolute right-3 top-3 flex flex-col gap-1 rounded-[var(--radius-md)] px-2.5 py-2 text-xs bg-[var(--bg-panel)]/85 backdrop-blur border border-[var(--border-subtle)] text-[var(--text-secondary)]" aria-hidden>
              <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-[#2f80ff]/60 mr-1.5 align-middle" />{t('camAi.legend.hover')}</span>
              <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-[#22c55e] mr-1.5 align-middle" />{t('camAi.legend.top')}</span>
              <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-[#f5a524] mr-1.5 align-middle" />{t('camAi.legend.stock')}</span>
              {finishTris.length > 0 && <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-[#22d3ee] mr-1.5 align-middle" />{t('camAi.legend.finish')}</span>}
            </p>
          )}
          </div>
        </main>

        {/* The inspector: what is picked, its values, its operations. */}
        {wide && (rightOpen ? (
          <aside aria-labelledby="cam-props" className="w-[300px] shrink-0 flex flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-panel)]">{inspectorBody}</aside>
        ) : (
          <div className="w-10 shrink-0 flex flex-col items-center pt-2 border-l border-[var(--border-subtle)] bg-[var(--bg-panel)]">
            <button type="button" className={collapseBtn} onClick={toggleInspector} aria-label={t('camAi.ws.showInspector')} title={`${t('camAi.ws.showInspector')}  ]`}>
              <SidebarRightExpand size={18} stroke={1.6} />
            </button>
          </div>
        ))}

        {/* Narrower windows: the same panels as drawers over the viewport, above the simulation's timeline (its Play,
            clock and speed stay reachable, hunt C1-1). */}
        {!wide && rightDrawer && (
          <aside aria-labelledby="cam-props" className={`absolute top-0 right-0 ${drawerBottom} z-30 w-[300px] max-w-[90vw] flex flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-panel)] shadow-[-16px_0_40px_rgba(0,0,0,0.45)]`}>{inspectorBody}</aside>
        )}
        {narrow && leftDrawer && (
          <nav aria-label={t('camAi.ws.tools')} className={`absolute top-0 left-0 ${drawerBottom} z-30 w-[260px] max-w-[90vw] flex flex-col overflow-y-auto border-r border-[var(--border-subtle)] bg-[var(--bg-panel)] shadow-[16px_0_40px_rgba(0,0,0,0.45)]`}>
            <div className="flex justify-end p-2 pb-0">
              <button type="button" className={collapseBtn} onClick={() => setLeftDrawer(false)} aria-label={t('camAi.ws.close')}>
                <X size={18} stroke={1.6} />
              </button>
            </div>
            {toolList}
          </nav>
        )}
      </div>

      {newProgramDialog()}
      {dropDialog()}
      {leaveDialog()}
      {reporting && model && <ReportDialog part={name} file={model.bytes.byteLength ? { name: model.name, bytes: model.bytes } : null} shot={reporting.shot} onClose={() => setReporting(null)} />}
      {reportsOpen && <ReportsDialog onClose={() => setReportsOpen(false)} onCount={setOpenReports} />}
      <CamToolDb
        open={dbOpen}
        onOpenChange={setDbOpen}
        stored={toolDb}
        onSaved={setToolDb}
        family={templatesFor ? FAMILY[templatesFor] : undefined}
        // A tool this program uses changed in the database: asked to make it again (item 14).
        onChanged={(code) => {
          // A sheet of fast cutting conditions imported ('*'): a program made fast is made again with them.
          if (code === '*') {
            if (result && fast) addChange({ label: t('camAi.fast.changed') });
            return;
          }
          const op = result?.setups.flatMap((x) => x.ops).find((o) => o.code === code);
          if (op) addChange({ label: t('camAi.db.usedChanged', { tool: op.tool }) });
        }}
      />
    </div>
  );

  /** What the part is made of (shapes.ts): each named, the shop's French word beside it in grey (you). */
  function shapesList() {
    if (prep?.features) return featuresList();
    if (!prep?.shapes) return null;
    const label = (x: Shape) => t(`camAi.shape.${x.kind}`, { d: fmt(x.d ?? 0, 2), depth: fmt(x.depth ?? 0, 1), r: fmt(x.r ?? 0, 1), thread: x.thread ?? '', side: x.side, area: fmt(x.area ?? 0, 0) });
    return (
      <section className="space-y-1.5" aria-labelledby="cam-shapes">
        <h4 id="cam-shapes" className="section-label">{t('camAi.shape.title')}</h4>
        {prep.shapes.length ? (
          <ul className="space-y-1">
            {prep.shapes.map((x, i) => (
              <li key={i} className="flex items-baseline gap-2">
                <span className="flex-1 min-w-0 text-[var(--text-primary)]">
                  {label(x)} <span className="text-[var(--text-secondary)]">({SHAPE_FR[x.kind]})</span>
                </span>
                {x.count > 1 && <span className="text-xs text-[var(--text-secondary)] tabular-nums">{t('camAi.shape.count', { n: x.count })}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[var(--text-secondary)]">{t('camAi.shape.none')}</p>
        )}
        {prep.shapes.some((x) => x.kind === 'tapped') && <p className="text-xs text-[var(--text-secondary)]">{t('camAi.shape.tappedHint')}</p>}
      </section>
    );
  }

  /**
   * A STEP model's shapes (recognize.ts): each named with its sizes and the shop's French word, the sides a straight tool
   * reaches it from; once made, whether the program cut it (the check's material left, named by shape). A row picked
   * (or under the mouse, or focused) shows its faces pink on the part.
   */
  function featuresList() {
    const left = new Map<number, number>();
    for (const n of result?.notes ?? []) if (n.i !== undefined && n.mm3) left.set(n.i, (left.get(n.i) ?? 0) + n.mm3);
    return (
      <section className="space-y-1.5" aria-labelledby="cam-shapes">
        <h4 id="cam-shapes" className="section-label">{t('camAi.shape.title')}</h4>
        {cornersAlert()}
        {shapeRows.length ? (
          <>
            <p className="text-xs text-[var(--text-secondary)]">{t('camAi.shape.showHint')}</p>
            <ul className="space-y-0.5" onMouseLeave={() => setShapeHover(null)}>
              {shapeRows.map((r) => {
                const on = shapeOn === r.key;
                const mm3 = r.ids.reduce((sum, i) => sum + (left.get(i) ?? 0), 0);
                const ops = [...new Set(r.ids.flatMap((i) => result?.made?.[i] ?? []))].sort((p, q) => p - q).map((k) => `OP${(k + 1) * 10}`).join(' · ');
                const ignored = r.ids.every((i) => shapeIgnore.includes(i));
                return (
                  <li key={r.key}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => setShapeOn(on ? null : r.key)}
                      onMouseEnter={() => setShapeHover(r.key)}
                      onFocus={() => setShapeHover(r.key)}
                      onBlur={() => setShapeHover(null)}
                      className={`no-glass w-full min-h-9 text-left px-2 py-1 rounded-[8px] border ${on ? 'border-[#ec4899]/60 bg-[#ec4899]/10' : 'border-transparent hover:bg-[rgba(var(--ov),0.06)]'}`}
                    >
                      <span className="flex items-baseline gap-2">
                        <span className="flex-1 min-w-0 text-[var(--text-primary)]">
                          {t(`camAi.kind.${r.kind}`)} <span className="tabular-nums">{r.size}</span>
                          {r.through && ` ${t('camAi.shape.through')}`} <span className="text-[var(--text-secondary)]">({FEATURE_FR[r.kind]})</span>
                        </span>
                        {(r.ids.length > 1 || r.count > 1) && <span className="text-xs text-[var(--text-secondary)] tabular-nums">{t('camAi.shape.count', { n: r.ids.length * r.count })}</span>}
                      </span>
                      <span className="flex items-center gap-1 text-xs">
                        {ignored ? (
                          <span className="text-[var(--text-secondary)]">{t('camAi.shape.ignored')}</span>
                        ) : result ? (
                          mm3 >= 1 ? (
                            <span className="text-[var(--orange-text)]"><AlertTriangle size={12} className="inline -mt-0.5 mr-1" aria-hidden />{t('camAi.shape.left', { mm3: fmt(mm3, 0) })}{ops && ` · ${ops}`}</span>
                          ) : (
                            <span className="text-[var(--text-secondary)]"><Check size={12} className="inline -mt-0.5 mr-1" aria-hidden />{ops ? t('camAi.shape.madeIn', { ops }) : t('camAi.shape.made')}</span>
                          )
                        ) : (
                          <span className="text-[var(--text-secondary)]">{r.from.length ? t('camAi.shape.from', { sides: r.from.join(' ') }) : t('camAi.shape.noReach')}</span>
                        )}
                      </span>
                    </button>
                    {on && shapeActions(r, ignored)}
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className="text-[var(--text-secondary)]">{t('camAi.shape.none')}</p>
        )}
      </section>
    );
  }

  /** The chamfer corners no tool makes as drawn: shown on the part (pink) until ignored. */
  function cornersAlert() {
    if (!cornerTris || cornerOff) return null;
    return (
      <div role="alert" className="badge-warning !flex flex-col !items-stretch !rounded-[var(--radius-md)] !p-3 space-y-2 text-xs">
        <p className="flex items-center gap-1.5 font-semibold">
          <AlertTriangle size={14} className="shrink-0" aria-hidden />
          {t('camAi.corners.title', { count: cornerFaces.size })}
        </p>
        <p className="font-normal text-[var(--text-primary)]">{t('camAi.corners.body')}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={cornerShow} onClick={() => setCornerShow((v) => !v)} className="btn-secondary text-xs min-h-9 px-3">
            {t(cornerShow ? 'camAi.corners.hide' : 'camAi.corners.show')}
          </button>
          <button type="button" onClick={() => setCornerOff(true)} className="btn-secondary text-xs min-h-9 px-3">
            {t('camAi.corners.ignore')}
          </button>
        </div>
      </div>
    );
  }

  /**
   * Step 4 (you): a picked shape left uncut, or made in another clamping that reaches all of it (once a program is made);
   * a change to a made program goes in the change list (Make again), before one it is simply used.
   */
  function shapeActions(r: (typeof shapeRows)[number], ignored: boolean) {
    if (!r.editable) return <p className="px-2 pt-1 pb-2 text-xs text-[var(--text-secondary)]">{t('camAi.shape.fixed')}</p>;
    const what = { shape: t(`camAi.kind.${r.kind}`), size: r.size };
    // A hole's line goes together (its countersink, its counterbore): to a side every one of them is reached from.
    const all = prep?.features ?? [];
    const ids = [...new Set(r.ids.flatMap((i) => all[i]?.stack ?? [i]))];
    const to = shapeMove.find((m) => ids.includes(m.i))?.to ?? '';
    const sides = result ? result.setups.map((x, j) => ({ side: x.side, op: (j + 1) * 10 })).filter((x) => ids.every((i) => all[i]?.from.includes(x.side))) : [];
    return (
      <div className="px-2 pt-1.5 pb-2 space-y-2">
        <label className="flex items-center gap-2 min-h-9 text-[13px] text-[var(--text-primary)]">
          <input
            type="checkbox"
            className="w-4 h-4 accent-[#ec4899]"
            checked={ignored}
            disabled={busy}
            onChange={(e) => {
              const was = { ignore: shapeIgnore, move: shapeMove };
              const on = e.target.checked;
              setShapeIgnore(on ? [...new Set([...shapeIgnore, ...ids])] : shapeIgnore.filter((i) => !ids.includes(i)));
              if (on) setShapeMove(shapeMove.filter((m) => !ids.includes(m.i)));
              // Ticked and unticked again: the two changes cancel, nothing waits for Make again (hunt R2B-11).
              const back = changes.find((c) => c.shape === `${on ? 'kept' : 'ignored'}:${ids.join(',')}`);
              if (back) {
                // Back as it was before the first, its Make it in choice too.
                back.undo?.();
                setChanges((l) => l.filter((c) => c.id !== back.id));
              } else if (result) addChange({ label: t(on ? 'camAi.changes.shapeIgnored' : 'camAi.changes.shapeKept', what), shape: `${on ? 'ignored' : 'kept'}:${ids.join(',')}`, undo: () => { setShapeIgnore(was.ignore); setShapeMove(was.move); } });
            }}
          />
          {t('camAi.shape.ignore')}
        </label>
        {!ignored && sides.length > 1 && (
          <label className="block space-y-1">
            <span className="block text-xs text-[var(--text-secondary)]">{t('camAi.shape.makeIn')}</span>
            <select
              className="aurora-input w-full h-9 py-0 text-[13px]"
              value={to}
              disabled={busy}
              onChange={(e) => {
                const v = e.target.value;
                const was = shapeMove;
                setShapeMove([...shapeMove.filter((m) => !ids.includes(m.i)), ...(v ? ids.map((i) => ({ i, to: v })) : [])]);
                const op = sides.find((x) => x.side === v)?.op;
                addChange({ label: v ? t('camAi.changes.shapeMoved', { ...what, op }) : t('camAi.changes.shapeMovedBack', what), undo: () => setShapeMove(was) });
              }}
            >
              <option value="">{t('camAi.shape.makeHere')}</option>
              {sides.map((x) => <option key={x.side} value={x.side}>{t('camAi.shape.makeOp', { op: x.op, side: x.side })}</option>)}
            </select>
            <span className="block text-xs text-[var(--text-secondary)]">{t('camAi.shape.moveHint')}</span>
          </label>
        )}
      </div>
    );
  }

  /** Part type, machine and material: in the New program dialog and the Part's properties. */
  function whiteFields() {
    if (partType !== 'topPlate') return null;
    return (
      <section className="space-y-1.5" aria-labelledby={`cam-white-${sel.kind}`}>
        <h4 id={`cam-white-${sel.kind}`} className="section-label">{t('camAi.white.title')}</h4>
        <p className="text-[var(--text-secondary)]">{t('camAi.white.help')}</p>
        <p className="text-[var(--text-primary)]" aria-live="polite">{white ? t('camAi.white.picked', { side: white }) : t('camAi.white.none')}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${pickWhite ? 'btn-primary' : 'btn-secondary'} text-xs min-h-9 px-3`} aria-pressed={pickWhite} onClick={() => setPickWhite((v) => !v)} disabled={busy || !!result}>
            {pickWhite ? t('camAi.white.cancel') : t('camAi.white.pick')}
          </button>
          {white && (
            <button type="button" className="btn-secondary text-xs min-h-9 px-3" onClick={() => choose(() => setWhite(undefined))} disabled={busy}>
              {t('camAi.white.clear')}
            </button>
          )}
        </div>
        {result && <p className="text-xs text-[var(--text-secondary)]">{t('camAi.white.made')}</p>}
      </section>
    );
  }

  // You (2026-12-01): where a later clamping rests on the parallels, picked on the part in the simulation (RestPick): its own
  // bottom, as CAM AI holds it; else a face CAM AI can rest it by (its ledges, the nearest within 0.5 mm: the simulated
  // part's face is the grid's), on parallels that hold it so and stand under it. A refused pick says why and changes nothing.
  function pickRest(i: number, r: RestPick) {
    const made = result?.setups[i];
    if (!made) return;
    if (r.depth >= r.bottom - 0.3) {
      setPickBad(null);
      // On its bottom: CAM AI's own hold, unless that is a step: then on its bottom on the parallels it was made with
      // (when they hold it so), else the first that do.
      if (made.step === undefined) return later[i] === undefined ? undefined : askLater(i, null, laterX[i] ?? {});
      const hold: Hold = { cale: made.cales.includes(made.cale) ? made.cale : (made.cales.find((c) => c > 0) ?? made.cale) };
      return later[i] && sameHold(hold, later[i]) ? undefined : askLater(i, hold, laterX[i] ?? {});
    }
    const d = [...(made.stepLedges ?? made.jaws.map((j) => j.depth))].sort((p, q) => Math.abs(p - r.depth) - Math.abs(q - r.depth))[0];
    if (d === undefined || Math.abs(d - r.depth) > 0.5) return setPickBad(t('camAi.hold.pickDown'));
    if (r.cale === null) return setPickBad(t('camAi.hold.pickHeight'));
    // No parallel fits under it as the part lies (a flange wider only at its ends): CAM AI turns it a quarter for them
    // when made again, or refuses it then (stepFit); the panel says so meanwhile.
    setPickBad(r.room ? null : t('camAi.hold.restLater'));
    setRestBottom((b) => ({ ...b, [i]: r.bottom }));
    const was = later[i];
    const hold: Hold = { step: d, ...(was && 'step' in was && was.height ? { height: was.height } : {}) };
    // The same face again (or the one it was made on): nothing changes, no change listed.
    if (sameHold(hold, was ?? (made.step !== undefined ? { step: made.step } : { cale: made.cale }))) return;
    askLater(i, hold, laterX[i] ?? {});
  }

  // A typed text put where a click on a flat face landed (its middle there), with the values typed now.
  function placeText(at: [number, number, number], side: string) {
    const height = Number(textDraft.height);
    const depth = Number(textDraft.depth);
    if (!textOk(textDraft.text) || !(height >= 0.5 && height <= 50) || !(depth >= 0.02 && depth <= 1.5)) return;
    choose(() => {
      setTexts((l) => [...l, { text: textDraft.text, font: textDraft.font, height, depth, turn: textDraft.turn, at, side }]);
      setPlacing(false);
    });
  }

  function textFields() {
    const height = Number(textDraft.height);
    const depth = Number(textDraft.depth);
    const sizeOk = height >= 0.5 && height <= 50 && depth >= 0.02 && depth <= 1.5;
    const sample = textDraft.text.trim() ? textDraft.text : 'Abc 123';
    return (
      <section className="space-y-1.5" aria-labelledby={`cam-text-${sel.kind}`}>
        <h4 id={`cam-text-${sel.kind}`} className="section-label">{t('camAi.text.title')}</h4>
        <p className="text-[var(--text-secondary)]">{t('camAi.text.help')}</p>
        <label className="block space-y-1">
          <span className="block text-xs text-[var(--text-secondary)]">{t('camAi.text.words')}</span>
          <input className="aurora-input w-full text-xs" type="text" maxLength={40} value={textDraft.text} onChange={(e) => { const v = e.target.value.replace(/[^\x20-\x7e]/g, ''); setTextDraft((d) => ({ ...d, text: v })); }} disabled={busy} />
        </label>
        <div role="group" aria-label={t('camAi.text.font')} className="grid grid-cols-3 gap-1.5">
          {FONTS.map((f) => (
            <button key={f} type="button" aria-pressed={textDraft.font === f} className={`${textDraft.font === f ? 'btn-primary' : 'btn-secondary'} text-xs min-h-11 px-1.5 py-1 flex flex-col items-center gap-0.5`} onClick={() => setTextDraft((d) => ({ ...d, font: f }))} disabled={busy}>
              <FontSample text={sample} font={f} />
              <span>{t(`camAi.text.fonts.${f}`)}</span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <label className="block space-y-1 min-w-0">
            <span className="block text-xs text-[var(--text-secondary)]">{t('camAi.text.height')}</span>
            <input className="aurora-input w-full min-w-0 text-xs px-2 tabular-nums" type="text" inputMode="decimal" value={textDraft.height} onChange={(e) => { const v = e.target.value.replace(',', '.'); setTextDraft((d) => ({ ...d, height: v })); }} disabled={busy} aria-invalid={!(height >= 0.5 && height <= 50)} />
          </label>
          <label className="block space-y-1 min-w-0">
            <span className="block text-xs text-[var(--text-secondary)]">{t('camAi.text.depth')}</span>
            <input className="aurora-input w-full min-w-0 text-xs px-2 tabular-nums" type="text" inputMode="decimal" value={textDraft.depth} onChange={(e) => { const v = e.target.value.replace(',', '.'); setTextDraft((d) => ({ ...d, depth: v })); }} disabled={busy} aria-invalid={!(depth >= 0.02 && depth <= 1.5)} />
          </label>
          <label className="block space-y-1 min-w-0">
            <span className="block text-xs text-[var(--text-secondary)]">{t('camAi.text.turn')}</span>
            <select className="aurora-input w-full min-w-0 text-xs px-2 cursor-pointer" value={textDraft.turn} onChange={(e) => { const v = Number(e.target.value); setTextDraft((d) => ({ ...d, turn: v })); }} disabled={busy}>
              {[0, 90, 180, 270].map((a) => <option key={a} value={a} className="bg-[var(--bg-panel)]">{a}°</option>)}
            </select>
          </label>
        </div>
        {!sizeOk && <p className="text-xs text-[var(--orange-text)]" role="alert">{t('camAi.text.limits')}</p>}
        <button type="button" className={`${placing ? 'btn-primary' : 'btn-secondary'} text-xs min-h-9 px-3`} aria-pressed={placing} onClick={() => (placing ? setPlacing(false) : choose(() => { setPickWalls(false); setPickWhite(false); setPlacing(true); }))} disabled={busy || !textOk(textDraft.text) || !sizeOk}>
          {placing ? t('camAi.text.done') : t('camAi.text.place')}
        </button>
        {texts.length > 0 && !result && <p className="text-xs text-[var(--text-secondary)]">{t('camAi.text.moveHint')}</p>}
        {texts.length > 0 && (
          <ul className="space-y-1">
            {texts.map((x, i) => (
              <li key={`${i}-${x.text}-${x.at.join(',')}`} className="flex items-center gap-2 text-xs">
                <span className="min-w-0 flex-1 break-words text-[var(--text-primary)]">{t('camAi.text.item', { n: i + 1, text: x.text, font: t(`camAi.text.fonts.${x.font}`), height: fmt(x.height, 1), depth: fmt(x.depth, 2), side: x.side })}</span>
                <input className="aurora-input w-14 min-w-0 text-xs px-1.5 tabular-nums" type="number" min={0.5} max={50} step={0.5} aria-label={t('camAi.text.itemHeight', { n: i + 1 })} value={x.height} onChange={(e) => { const v = Number(e.target.value); if (v >= 0.5 && v <= 50) choose(() => editText(i, { height: v })); }} disabled={busy} />
                <input className="aurora-input w-14 min-w-0 text-xs px-1.5 tabular-nums" type="number" step={5} aria-label={t('camAi.text.itemTurn', { n: i + 1 })} value={x.turn} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) choose(() => editText(i, { turn: ((v % 360) + 360) % 360 })); }} disabled={busy} />
                <button type="button" className="btn-secondary min-h-9 min-w-9 px-2 inline-flex items-center justify-center" aria-label={t('camAi.text.remove', { n: i + 1 })} onClick={() => choose(() => setTexts((l) => l.filter((_, j) => j !== i)))} disabled={busy}>
                  <Trash size={14} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  function finishFields() {
    return (
      <section className="space-y-1.5" aria-labelledby={`cam-finish-${sel.kind}`}>
        <h4 id={`cam-finish-${sel.kind}`} className="section-label">{t('camAi.finish.title')}</h4>
        <p className="text-[var(--text-secondary)]">{t('camAi.finish.help')}{partType === 'sealCage' ? ` ${t('camAi.finish.sealCage')}` : ''}</p>
        <p className="text-[var(--text-primary)]" aria-live="polite">{t('camAi.finish.count', { count: finishWalls.length })}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${pickWalls ? 'btn-primary' : 'btn-secondary'} text-xs min-h-9 px-3`} aria-pressed={pickWalls} onClick={() => setPickWalls((v) => !v)} disabled={busy || !!result}>
            {pickWalls ? t('camAi.finish.done') : t('camAi.finish.pick')}
          </button>
          {finishTris.length > 0 && (
            <button type="button" className="btn-secondary text-xs min-h-9 px-3" onClick={() => choose(() => setFinishWalls([]))} disabled={busy}>
              {t('camAi.finish.clear')}
            </button>
          )}
        </div>
        {result && <p className="text-xs text-[var(--text-secondary)]">{t('camAi.finish.made')}</p>}
        {/* You (2026-12-03): finishing asked for part by part, off unless switched on; each only where it applies. */}
        {finishSwitch('deburr', deburr, () => setDeburr((v) => !v))}
        {lapOffered && finishSwitch('outline', outlineLap, () => setOutlineLap((v) => !v))}
        {partType === 'sealCage' && finishSwitch('oneRing', oneRing, () => setOneRing((v) => !v))}
      </section>
    );
  }

  // One finishing choice: a switch with its name and, under it, what it adds (always shown, no hover needed). Switched
  // with a program made: asked first, then made again (choose, as Fast).
  function finishSwitch(key: 'deburr' | 'outline' | 'oneRing', on: boolean, flip: () => void) {
    return (
      <div>
        <button type="button" aria-pressed={on} aria-describedby={`cam-finish-${key}-${sel.kind}`} onClick={() => choose(flip)} disabled={busy} className="no-glass flex items-center gap-2 text-left text-xs text-[var(--text-primary)] min-h-11">
          <span className={`relative shrink-0 w-9 h-5 rounded-full transition-colors ${on ? 'bg-[var(--accent-primary)]' : 'bg-[rgba(var(--ov),0.22)]'}`} aria-hidden>
            <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-4' : ''}`} />
          </span>
          {t(`camAi.finish.${key}.label`)}
        </button>
        <p id={`cam-finish-${key}-${sel.kind}`} className="pl-11 -mt-1.5 text-[var(--text-secondary)]">{t(`camAi.finish.${key}.help`)}</p>
      </div>
    );
  }

  function partFields() {
    return (
      <div className="space-y-3">
        <label className="block space-y-1">
          <span className="section-label block">{t('camAi.part.type')}</span>
          <select className="aurora-input w-full text-xs cursor-pointer" value={partType} onChange={(e) => choosePartType(e.target.value as PartType)} disabled={busy}>
            <option value="" disabled className="bg-[var(--bg-panel)]">{t('camAi.part.choose')}</option>
            {PART_TYPES.map((p) => (
              <option key={p} value={p} className="bg-[var(--bg-panel)]">{t(`camAi.part.types.${p}`)}</option>
            ))}
          </select>
          <span className="block text-xs text-[var(--text-secondary)]">{t('camAi.part.typeHint')}</span>
        </label>
        <label className="block space-y-1">
          <span className="section-label block">{t('camAi.machine')}</span>
          <select className="aurora-input w-full text-xs cursor-pointer" value={brand} onChange={(e) => { const v = e.target.value as MachineBrand; choose(() => setBrand(v)); }} disabled={busy}>
            {(['HAAS', 'FANUC'] as const).map((b) => (
              <option key={b} value={b} className="bg-[var(--bg-panel)]">{b}</option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="section-label block">{t('camAi.material')}</span>
          <select className="aurora-input w-full text-xs cursor-pointer" value={material} onChange={(e) => { const v = e.target.value as CamMaterial | 'INOX' | 'OTHER'; choose(() => setMaterial(v)); }} disabled={busy}>
            <option value="" disabled className="bg-[var(--bg-panel)]">{t('camAi.part.choose')}</option>
            {CAM_MATERIALS.map((m) => (
              <option key={m} value={m} className="bg-[var(--bg-panel)]">{m}</option>
            ))}
            <option value="INOX" className="bg-[var(--bg-panel)]">{t('camAi.inox')}</option>
            <option value="OTHER" className="bg-[var(--bg-panel)]">{t('camAi.otherMaterial')}</option>
          </select>
        </label>
        {cooling && <p className="text-xs text-[var(--text-secondary)]">{t(cooling === 'air' ? 'camAi.coolantAir' : 'camAi.coolantLubricant')}</p>}
        {refusedBrand && (
          <p className="text-xs text-[var(--orange-text)]" role="alert">{t('camAi.fanucNoAir')}</p>
        )}
        {material === 'INOX' && (
          <div className="space-y-2 rounded-[var(--radius-md)] border border-[#f5b942]/40 bg-[#f5b942]/8 p-2.5" role="alert">
            <p className="text-xs text-[var(--text-primary)]">{t('camAi.inoxAsk')}</p>
            <button type="button" onClick={() => setMaterial('MS')} className="btn-primary text-xs min-h-9 px-3">{t('camAi.useMs')}</button>
          </div>
        )}
        {material === 'OTHER' && (
          <label className="block space-y-1">
            <span className="section-label block">{t('camAi.family')}</span>
            <select className="aurora-input w-full text-xs cursor-pointer" value={family} onChange={(e) => { const v = e.target.value as Family; choose(() => setFamily(v)); }} disabled={busy}>
              {(['ALU', 'POM', 'FH'] as const).map((f) => (
                <option key={f} value={f} className="bg-[var(--bg-panel)]">{t(`camAi.families.${f}`)}</option>
              ))}
            </select>
          </label>
        )}
      </div>
    );
  }

  /** Leaving with a program made or being made: asked first (nothing of it is kept). */
  function leaveDialog() {
    return (
      <Dialog.Root open={!!leaveAsk} onOpenChange={(o) => !o && setLeaveAsk(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[1000] bg-black/45 backdrop-blur-[2px]" />
          <Dialog.Content className="glass-modal fixed z-[1001] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[26rem] max-w-[calc(100vw-2rem)] p-5 space-y-4">
            <Dialog.Title className="text-sm font-semibold text-[var(--text-primary)]">{t(leaveAsk?.close ? 'camAi.open.closeAskTitle' : leaveAsk?.change ? 'camAi.ws.changeAskTitle' : leaveAsk?.fresh ? 'camAi.ws.newAskTitle' : 'camAi.ws.leaveTitle')}</Dialog.Title>
            <Dialog.Description className="text-xs text-[var(--text-secondary)]">{t(leaveAsk?.close ? 'camAi.open.closeAskBody' : leaveAsk?.change ? 'camAi.ws.changeAskBody' : leaveAsk?.fresh ? 'camAi.ws.newAskBody' : 'camAi.ws.leaveBody')}</Dialog.Description>
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <button type="button" className="btn-secondary text-xs min-h-11 px-4">{t('camAi.ws.leaveStay')}</button>
              </Dialog.Close>
              <button
                type="button"
                className="btn-primary text-xs min-h-11 px-4"
                onClick={() => {
                  const go = leaveAsk?.go;
                  setLeaveAsk(null);
                  go?.();
                }}
              >
                {leaveAsk?.send ? t('camAi.send') : leaveAsk?.close ? t('camAi.open.close') : leaveAsk?.change ? t('camAi.ws.changeAskGo') : leaveAsk?.fresh ? t('camAi.ws.new') : t('camAi.ws.leaveConfirm')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }

  /** Deleting a tool from a clamping: asked first (its path and tool change go, the program is made again). */
  function dropDialog() {
    return (
      <Dialog.Root open={!!dropAsk} onOpenChange={(o) => !o && setDropAsk(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[1000] bg-black/45 backdrop-blur-[2px]" />
          <Dialog.Content className="glass-modal fixed z-[1001] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[26rem] max-w-[calc(100vw-2rem)] p-5 space-y-4">
            <Dialog.Title className="text-sm font-semibold text-[var(--text-primary)]">{dropAsk && t('camAi.ws.deleteTitle', { tool: dropAsk.tool, n: dropAsk.i + 1 })}</Dialog.Title>
            <Dialog.Description className="text-xs text-[var(--text-secondary)]">{t('camAi.ws.deleteBody')}</Dialog.Description>
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <button type="button" className="btn-secondary text-xs min-h-11 px-4">{t('camAi.cancel')}</button>
              </Dialog.Close>
              <button
                type="button"
                className="btn-primary text-xs min-h-11 px-4 inline-flex items-center gap-1.5"
                onClick={() => {
                  if (dropAsk) dropTool(dropAsk.i, dropAsk.code);
                  setDropAsk(null);
                }}
              >
                <Trash size={14} stroke={1.8} aria-hidden />
                {t('camAi.ws.deleteConfirm')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }

  /** New program: the model, then what the part is and where it is made. */
  function newProgramDialog() {
    // Closed with a too big file refused over a part that reads fine: that part's inspector shows no error (hunt A1-8).
    return (
      <Dialog.Root open={dialog} onOpenChange={(o) => { setDialog(o); if (!o && run.state === 'error' && run.error === 'tooBig' && prep) setRun({ state: 'idle' }); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[1000] bg-black/45 backdrop-blur-[2px]" />
          <Dialog.Content
            className={`glass-modal fixed z-[1001] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 ${prep ? 'w-[52rem]' : 'w-[30rem]'} max-w-[calc(100vw-2rem)] max-h-[90vh] overflow-y-auto p-5 space-y-4`}
            onCloseAutoFocus={(e) => {
              if (!dialogOpener.current?.isConnected) return;
              e.preventDefault();
              dialogOpener.current.focus();
            }}
          >
            <Dialog.Title className="text-sm font-semibold text-[var(--text-primary)]">{t('camAi.ws.newTitle')}</Dialog.Title>
            <Dialog.Description className="text-xs text-[var(--text-secondary)]">{t('camAi.intro')}</Dialog.Description>
            {run.state === 'preparing' ? (
              <PrepareSteps at={prepStep} />
            ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); void pick(e.dataTransfer.files?.[0]); }}
              disabled={busy}
              className="no-glass w-full h-24 border-2 border-dashed border-[var(--border-subtle)] hover:border-[var(--blue-500)]/60 rounded-[var(--radius-md)] flex flex-col items-center justify-center gap-1 text-xs text-[var(--text-secondary)]"
            >
              <Upload size={18} className="text-[var(--blue-text)]" />
              <span className="font-medium text-[var(--text-primary)]">{model ? model.name : t('camAi.drop')}</span>
              <span className="text-[var(--text-secondary)]">{model ? `${model.bytes.length < 1048576 ? `${fmt(model.bytes.length / 1024, 0)} kB` : `${fmt(model.bytes.length / 1048576, 1)} MB`} · ${t('camAi.change')}` : t('camAi.dropHint')}</span>
            </button>
            )}
            {/* A file that is not a model: said here, where it was chosen (the inspector is behind the dialog). */}
            {run.state === 'error' && run.error !== 'failed' && run.error !== 'thinBlank' && run.error !== 'toolDb' && (
              <p className="badge-danger text-xs py-1.5 px-3" role="alert">{t(`camAi.modelErrors.${run.error}`)}</p>
            )}
            {prep && (
              // The part in 3D beside its choices (item 16): turned with the mouse, as it was read.
              <div className="grid gap-4 md:grid-cols-[1fr_18rem]">
                <div className="h-64 md:h-[22rem] rounded-[var(--radius-md)] overflow-hidden border border-[var(--border-subtle)] bg-[radial-gradient(ellipse_at_50%_40%,#16213A_0%,#0B1222_72%)]">
                  <Suspense fallback={null}>
                    <CamPartView tris={prep.tris} R={IDENTITY} raw={null} picks={[]} picking={null} marked={cornersOn} flagged={cornersOn ? cornerFlags : undefined} label={t('camAi.view3d')} className="w-full h-full" />
                  </Suspense>
                </div>
                <div className="space-y-3 min-w-0">
                  {prep.title && <p className="text-xs"><span className="text-[var(--text-secondary)]">{t('camAi.part.title')}: </span><span className="font-medium text-[var(--text-primary)]">{prep.title}</span></p>}
                  {partFields()}
                </div>
              </div>
            )}
            {prep && cornersAlert()}
            <div className="flex items-center justify-end gap-2">
              {prep && !partType && <p className="mr-auto text-xs text-[var(--text-secondary)]">{t('camAi.ws.createNeeds')}</p>}
              <Dialog.Close asChild>
                <button type="button" className="btn-secondary text-xs min-h-11 px-4">{t('camAi.cancel')}</button>
              </Dialog.Close>
              <button
                type="button"
                disabled={!prep || !partType || busy}
                onClick={() => {
                  setDialog(false);
                  setSel({ kind: 'setup', i: 0 });
                  // Narrower windows: the inspector opens with it, Confirm setup 1 in sight (hunt A1-9).
                  if (!wide) openRight();
                }}
                className="btn-primary text-xs min-h-11 px-4"
              >
                {t('camAi.ws.create')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }
}

/** Clamping 1's parallels and vise (you, Beta 2): what holds it, CAM AI's own, a button for every move the 3D view takes. */
/** The spacers a clamping's panel offers (mm): in the moving jaw (CAM AI's choice, none, the shop's sizes), and at the fixed jaw (special cases). */
const Y_SPACERS = ['auto', 0, 15, 20, 50] as const;
const YP_SPACERS = [0, 15, 20, 50] as const;
/** The spacer at the fixed jaw (Y+): not used for now (the owner, docs/COMMON-GROUND.md Q005); the planner keeps it. */
const Y_PLUS = false;

/** A row of choices, one picked (radio buttons), for the clamping panels. */
function Seg<V extends string | number>({ legend, value, options, onChange }: { legend: string; value: V; options: { v: V; label: string }[]; onChange: (v: V) => void }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-xs text-[var(--text-secondary)]">{legend}</legend>
      <div className="inline-flex flex-wrap rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-0.5" role="radiogroup" aria-label={legend}>
        {options.map((o) => (
          <button key={String(o.v)} type="button" role="radio" aria-checked={value === o.v} onClick={() => onChange(o.v)} className={`no-glass text-xs px-3 min-h-9 rounded-[calc(var(--radius-md)-2px)] ${value === o.v ? 'bg-[var(--accent-primary)]/15 text-[var(--text-primary)] font-medium' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** The parallels' heights to pick from, as a list (no wheel, no stepping). */
function ParallelsPick({ value, heights, label, onChange }: { value: string; heights: { key: string; label: string }[]; label: string; onChange: (key: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
      {label}
      <select className="aurora-input w-full min-w-0 h-9 py-0 px-2 text-[13px] cursor-pointer" value={value} title={heights.find((h) => h.key === value)?.label} onChange={(e) => onChange(e.target.value)}>
        {heights.map((h) => (
          <option key={h.key} value={h.key} className="bg-[var(--bg-panel)]">{h.label}</option>
        ))}
      </select>
    </label>
  );
}

/** "Adjust this clamping" (item 12): the clamping's own settings, folded away until asked for. */
function AdjustToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { t } = useTranslation('cam');
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} className="btn-secondary w-full justify-center text-xs min-h-9 px-3 flex items-center gap-2">
      <Settings2 size={14} aria-hidden /> {open ? t('camAi.hold.close') : t('camAi.hold.adjust')}
    </button>
  );
}

function ClampPanel({ cale, own, mine, grip, intoPart, seam, gap, jaw, pending, refused, stop, stopPending, onStop, onAct, onOwn, cales, onCale, y, onY, yp, onYp, made, onOpenChange }: { cale: number; own: number | null; mine: boolean; grip: number; intoPart: number; seam: boolean; gap: number; jaw: { open: number; slide: number }; pending?: number; refused: ReturnType<typeof whyNot>; stop: 0 | 15 | 50; stopPending: boolean; onStop: (v: 0 | 15 | 50) => void; onAct: (a: ClampAct) => void; onOwn: () => void; cales: number[]; onCale: (v: number) => void; y: 0 | 15 | 20 | 50 | undefined; onY: (v: 0 | 15 | 20 | 50 | undefined) => void; yp: 15 | 20 | 50 | undefined; onYp: (v: 15 | 20 | 50 | undefined) => void; made: boolean; onOpenChange?: (open: boolean) => void }) {
  const { t } = useTranslation('cam');
  const btn = 'btn-secondary text-xs min-h-11 px-2 flex items-center justify-center gap-1.5';
  // Open while preparing; once a program is made, folded until asked for.
  const [open, setOpen] = useState(!made);
  const heights = [...new Set([...cales, cale])].sort((p, q) => q - p).map((c) => ({ key: String(c), label: c === 0 ? t('camAi.hold.table') : t('camAi.hold.mm', { mm: fmt(c, 0) }) }));
  return (
    <section aria-labelledby="clamp1-title" className="space-y-2 border-t border-[var(--border-subtle)] pt-2">
      <h3 id="clamp1-title" className="section-label">{t('camAi.clamp1.title')}</h3>
      <p className="text-[var(--text-primary)]" aria-live="polite">
        {cale === 0 ? t('camAi.clamp1.none') : t('camAi.clamp1.on', { cale: fmt(cale, 0), grip: fmt(grip, 0) })}
      </p>
      {pending !== undefined && <p className="text-[var(--text-primary)]">{pending === 0 ? t('camAi.clamp1.laterTable') : t('camAi.clamp1.later', { cale: fmt(pending, 0) })}</p>}
      {own !== null && (
        <p className="flex flex-wrap items-center gap-2 text-[var(--text-secondary)]">
          {t('camAi.clamp1.own', { cale: fmt(own, 0) })}
          {mine && <button type="button" onClick={onOwn} className="btn-secondary text-xs min-h-9 px-2">{t('camAi.clamp1.useOwn')}</button>}
        </p>
      )}
      {refused && <p className="flex gap-2 text-[#facc15]" role="alert"><AlertTriangle size={15} className="shrink-0" aria-hidden />{t(`camAi.clamp1.refused.${refused}`, { cale: fmt(cale, 0), gap: fmt(gap, 2) })}</p>}
      <AdjustToggle open={open} onToggle={() => { setOpen(!open); onOpenChange?.(!open); }} />
      {open && (
        <div className="space-y-3">
          <ParallelsPick label={t('camAi.hold.parallels')} value={String(cale)} heights={heights} onChange={(k) => onCale(Number(k))} />
          <Seg legend={t('camAi.hold.stopX')} value={stop} options={([0, 15, 50] as const).map((v) => ({ v, label: v ? t('camAi.clamp1.stopMm', { mm: v }) : t('camAi.clamp1.stopNone') }))} onChange={onStop} />
          {stopPending && <p className="text-[var(--text-primary)]">{stop ? t('camAi.clamp1.laterStop', { mm: stop }) : t('camAi.clamp1.laterStopNone')}</p>}
          <Seg legend={t('camAi.hold.spacerY')} value={y ?? 'auto'} options={Y_SPACERS.map((v) => ({ v, label: v === 'auto' ? t('camAi.hold.auto') : v ? t('camAi.clamp1.stopMm', { mm: v }) : t('camAi.hold.none') }))} onChange={(v) => onY(v === 'auto' ? undefined : v)} />
          <p className="text-xs text-[var(--text-secondary)]">{t('camAi.hold.yHint')}</p>
          {Y_PLUS && <Seg legend={t('camAi.hold.spacerYp')} value={yp ?? 0} options={YP_SPACERS.map((v) => ({ v, label: v ? t('camAi.clamp1.stopMm', { mm: v }) : t('camAi.hold.none') }))} onChange={(v) => onYp(v || undefined)} />}
          {Y_PLUS && yp !== undefined && <p className="text-xs text-[var(--orange-text)]" role="status">{t('camAi.hold.ypHint')}</p>}
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" className={btn} onClick={() => onAct('back')}><ArrowUp size={14} aria-hidden />{t('camAi.clamp1.back')}</button>
            <button type="button" className={btn} onClick={() => onAct('forward')}><ArrowDown size={14} aria-hidden />{t('camAi.clamp1.forward')}</button>
            <button type="button" className={btn} onClick={() => onAct('open')}><JawsOpen size={14} aria-hidden />{t('camAi.clamp1.open')}</button>
            <button type="button" className={btn} onClick={() => onAct('close')}><JawsClose size={14} aria-hidden />{t('camAi.clamp1.close')}</button>
          </div>
          <p className="text-xs text-[var(--text-secondary)] tabular-nums">{t('camAi.clamp1.jaw', { open: fmt(jaw.open, 0), slide: fmt(-jaw.slide || 0, 0) })}</p>
          <p className="text-xs text-[var(--text-secondary)]">{t('camAi.clamp1.hint')}</p>
        </div>
      )}
      {cale === 0 && <p className="text-[var(--text-secondary)]" role="status">{t('camAi.clamp1.noneWarn')}</p>}
      {!refused && cale > 0 && grip < GRIP_WANT && <p className="flex gap-2 text-[#facc15]" role="status"><AlertTriangle size={15} className="shrink-0" aria-hidden />{t('camAi.clamp1.lowGrip', { grip: fmt(grip, 0) })}</p>}
      {!refused && intoPart > 0.05 && <p className="flex gap-2 text-[var(--orange-text)]" role="status"><AlertTriangle size={15} className="shrink-0" aria-hidden />{t('camAi.clamp1.intoPart', { mm: fmt(intoPart, 1) })}</p>}
      {seam && <p className="text-[var(--text-secondary)]">{t('camAi.note.clampSeam', { setup: 1, cale: fmt(cale, 0) })}</p>}
    </section>
  );
}

/** A later clamping's spacers and side up, as the designer chose them. */
type LaterX = { stop?: 15 | 50; y?: 0 | 15 | 20 | 50; yp?: 15 | 20 | 50; side?: string; flip?: 'X' | 'Y'; quarter?: 1 | 2 | 3 };
/** A later clamping's hold: parallels of that height (0: the table), or resting on the jaw tops by a face that deep. */
/** On parallels by its bottom, on the jaw tops by a face, or on parallels by a step (you: the thickness where they touch). */
/** A step hold may carry the parallels' height under it (you, A063: picked on the part, then the height chosen). */
type Hold = { cale: number } | { jaw: number } | { step: number; height?: number };
const holdKey = (h: Hold) => ('cale' in h ? `c${h.cale}` : 'jaw' in h ? `j${h.jaw}` : `s${h.step}${h.height ? `h${h.height}` : ''}`);
/** The same hold: a step within 0.05 mm is the same step (the planner takes the model's step that near the one typed). */
const sameHold = (a: Hold, b: Hold) => ('step' in a && 'step' in b ? Math.abs(a.step - b.step) < 0.05 && (a.height ?? 0) === (b.height ?? 0) : holdKey(a) === holdKey(b));

/**
 * A later clamping's hold, on the program made (what it holds is what the clampings before left): its parallels, the
 * table, or the jaw tops by one of its faces (you), and its spacers (item 3); for the next time it is made, previewed
 * in the 3D view until then.
 */
/** A clamping's turn by hand (you): +90 / -90 about the machine's X and Y, the presses adding up, shown on your model. */
function TurnPanel({ n, made, turned, tris, used, onPress, onOwn }: { n: number; made: Mat3; turned?: { R: Mat3; presses: string[] }; tris: Float32Array; /** The sides up in the clampings before it. */ used: string[]; onPress: (p: string) => void; onOwn: () => void }) {
  const { t } = useTranslation('cam');
  const R = turned?.R ?? made;
  const pending = !!turned && turned.R.some((v, k) => v !== made[k]);
  const up = upOf(R);
  const deg = (p: string) => (p[1] === '+' ? '+90°' : '−90°');
  return (
    <section aria-labelledby={`turn${n}-title`} className="space-y-2 border-t border-[var(--border-subtle)] pt-2">
      <h3 id={`turn${n}-title`} className="section-label">{t('camAi.turn.title')}</h3>
      <Suspense fallback={<div className="h-[170px] rounded-[8px] bg-[#0B1222]" aria-hidden />}>
        <CamTurnGhost tris={tris} made={made} turned={R} label={t('camAi.turn.ghost', { side: up })} />
      </Suspense>
      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={t('camAi.turn.title')}>
        {['X+', 'Y+', 'Z+', 'X-', 'Y-', 'Z-'].map((p) => (
          <button key={p} type="button" className="btn-secondary min-h-11 !px-1 !text-xs font-mono whitespace-nowrap" onClick={() => onPress(p)} aria-label={t('camAi.turn.press', { axis: p[0], deg: deg(p) })} title={t('camAi.turn.press', { axis: p[0], deg: deg(p) })}>
            {deg(p).replace('°', '')} {p[0]}
          </button>
        ))}
      </div>
      <p className="text-[var(--text-primary)]" aria-live="polite">
        <span className="font-mono">{t('camAi.turn.up', { side: up })}</span>
        {turned?.presses.length ? ` · ${t('camAi.turn.by', { turns: pressText(turned.presses) || t('camAi.turn.none') })}` : ''}
        {pending ? ` · ${t('camAi.turn.pending')}` : ''}
      </p>
      {used.includes(up) && <p className="text-xs text-[var(--orange-text)]" role="status">{t('camAi.turn.taken', { side: up })}</p>}
      <p className="text-xs text-[var(--text-secondary)]">{t('camAi.turn.hint')}</p>
      {turned && (
        <button type="button" onClick={onOwn} className="btn-secondary text-xs min-h-9 px-2">
          {t('camAi.turn.own')}
        </button>
      )}
    </section>
  );
}

function LaterClampPanel({ n, made, used, asked, spacers, madeTurn, emptySide, refusals, onAsk, openAt, picking, pickBad, onPickParallels }: { n: number; /** You (A063): picking on the part where the parallels touch, and a pick on a face that does not rest on them. */ picking: boolean; pickBad: string | null; onPickParallels: (on: boolean) => void; /** Opened from its OP's settings button. */ openAt?: boolean; /** The turn the program shown was made with. */ madeTurn: Pick<LaterX, 'flip' | 'quarter'>; made: CamSummary['setups'][number]; /** The sides of the clampings before it. */ used: string[]; asked: Hold | undefined; /** The side asked had nothing left to cut (the program made says so). */ emptySide: boolean; /** What the program made refused of this clamping's choices. */ refusals: CamSummary['notes']; spacers: LaterX; onAsk: (v: Hold | null, x: LaterX) => void }) {
  const { t } = useTranslation('cam');
  const [open, setOpen] = useState(!!openAt || asked !== undefined || Object.keys(spacers).length > 0);
  const steps: Hold[] = [...made.cales.map((c) => ({ hold: { cale: c } as Hold, level: c })), ...made.jaws.map((j) => ({ hold: { jaw: j.depth } as Hold, level: j.cale })), ...made.steps.map((s) => ({ hold: { step: s.depth } as Hold, level: s.cale }))].sort((p, q) => Number('jaw' in p.hold) - Number('jaw' in q.hold) || q.level - p.level).map((x) => x.hold);
  const mine: Hold = made.onJaw !== undefined ? { jaw: made.onJaw } : made.step !== undefined ? { step: made.step } : { cale: made.cale };
  const now = asked ?? mine;
  // A choice the program made does not have yet (made again, it shows as made; a side with nothing to cut is said apart).
  const spacerOf = (at: string) => Number(made.notes.join(' ').match(new RegExp(`(\\d+) MM ZWISCHENLAGE IN ${at.replace('+', '\\+')}`))?.[1] ?? 0);
  const pending =
    (asked !== undefined && !sameHold(asked, mine)) ||
    (spacers.side !== undefined && spacers.side !== made.side && !emptySide) ||
    (spacers.stop ?? 0) !== spacerOf('X-') ||
    (spacers.y !== undefined && spacers.y !== spacerOf('Y-')) ||
    (spacers.yp ?? 0) !== spacerOf('Y+') ||
    spacers.flip !== madeTurn.flip ||
    spacers.quarter !== madeTurn.quarter;
  const all = steps.some((h) => sameHold(h, now)) ? steps : [now, ...steps];
  const nowKey = holdKey(all.find((h) => sameHold(h, now))!);
  // A step the program made does not know (typed, not made yet): its parallels are not known either, never guessed.
  const stepParallels = (h: { step: number }) => made.steps.find((x) => x.depth === h.step)?.cale ?? (made.step !== undefined && Math.abs(made.step - h.step) < 0.05 ? made.cale : undefined);
  const said = (h: Hold) => ('jaw' in h ? t('camAi.hold.jaw', { depth: fmt(h.jaw, 1) }) : 'step' in h ? (stepParallels(h) === undefined ? t('camAi.hold.stepOnly', { depth: fmt(h.step, 1) }) : t('camAi.hold.step', { depth: fmt(h.step, 1), cale: fmt(stepParallels(h)!, 0) })) : h.cale === 0 ? t('camAi.hold.table') : t('camAi.hold.mm', { mm: fmt(h.cale, 0) }));
  const pickHold = (key: string) => {
    const h = all.find((x) => holdKey(x) === key)!;
    onAsk(sameHold(h, mine) && made.own === undefined ? null : h, spacers);
  };
  const setX = (x: LaterX) => onAsk(asked ?? null, Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)));
  return (
    <section aria-labelledby={`clamp${n}-title`} className="space-y-2 border-t border-[var(--border-subtle)] pt-2">
      <h3 id={`clamp${n}-title`} className="section-label">{t('camAi.clamp1.title')}</h3>
      <p className="text-[var(--text-primary)]">
        {made.onJaw !== undefined ? t('camAi.clamp1.onJaw', { depth: fmt(made.onJaw, 1), grip: fmt(made.grip, 0) }) : made.step !== undefined ? t('camAi.clamp1.onStep', { cale: fmt(made.cale, 0), depth: fmt(made.step, 1), grip: fmt(made.grip, 0) }) : made.cale === 0 ? t('camAi.clamp1.onTable') : t('camAi.clamp1.on', { cale: fmt(made.cale, 0), grip: fmt(made.grip, 0) })}
      </p>
      {made.own !== undefined && <p className="text-[var(--text-secondary)]">{t('camAi.clamp1.own', { cale: fmt(made.own, 0) })}</p>}
      <AdjustToggle open={open} onToggle={() => setOpen((o) => !o)} />
      {open && (
        <div className="space-y-3">
          {/* The side up and its turn: the turn buttons above (TurnPanel), the presses adding up. */}
          {emptySide && <p className="text-xs text-[var(--orange-text)]" role="status">{t('camAi.note.sideEmpty', { side: spacers.side })}</p>}
          {refusals.map(({ key, ...v }, i) => (
            <p key={i} className="text-xs text-[var(--orange-text)]" role="status">{t(`camAi.note.${key}`, v)}</p>
          ))}
          <ParallelsPick label={t('camAi.hold.parallels')} value={nowKey} heights={all.map((h) => ({ key: holdKey(h), label: said(h) }))} onChange={pickHold} />
          {/* You (A063): where the parallels touch, picked on the part (the steps CAM AI found are in the list above too). */}
          <button type="button" aria-pressed={picking} className={`${picking ? 'btn-primary' : 'btn-secondary'} text-xs min-h-9 px-3`} onClick={() => onPickParallels(!picking)}>
            {picking ? t('camAi.hold.pickCancel') : t('camAi.hold.pickStep')}
          </button>
          {picking && <p className="text-xs text-[var(--text-secondary)]" role="status">{t('camAi.hold.pickHint')}</p>}
          {pickBad && <p className="text-xs text-[var(--orange-text)]" role="alert">{pickBad}</p>}
          {'step' in now && (
            <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
              <span className="block">{t('camAi.hold.stepHeight')}</span>
              <select className="aurora-input w-full h-9 px-2 text-[13px] cursor-pointer" value={now.height ?? ''} onChange={(e) => onAsk({ step: now.step, ...(e.target.value ? { height: Number(e.target.value) } : {}) }, spacers)}>
                <option value="" className="bg-[var(--bg-panel)]">{t('camAi.hold.heightAuto')}</option>
                {[...CALE_HEIGHTS].sort((a, b) => a - b).map((h) => (
                  <option key={h} value={h} className="bg-[var(--bg-panel)]">{t('camAi.hold.mm', { mm: h })}</option>
                ))}
              </select>
            </label>
          )}
          <p id={`step${n}-hint`} className="text-xs text-[var(--text-secondary)]">{t('camAi.hold.stepHint')}</p>
          <Seg legend={t('camAi.hold.stopX')} value={spacers.stop ?? 0} options={([0, 15, 50] as const).map((v) => ({ v, label: v ? t('camAi.clamp1.stopMm', { mm: v }) : t('camAi.clamp1.stopNone') }))} onChange={(v) => setX({ ...spacers, stop: v || undefined })} />
          <Seg legend={t('camAi.hold.spacerY')} value={spacers.y ?? 'auto'} options={Y_SPACERS.map((v) => ({ v, label: v === 'auto' ? t('camAi.hold.auto') : v ? t('camAi.clamp1.stopMm', { mm: v }) : t('camAi.hold.none') }))} onChange={(v) => setX({ ...spacers, y: v === 'auto' ? undefined : v })} />
          <p className="text-xs text-[var(--text-secondary)]">{t('camAi.hold.yHint')}</p>
          {Y_PLUS && <Seg legend={t('camAi.hold.spacerYp')} value={spacers.yp ?? 0} options={YP_SPACERS.map((v) => ({ v, label: v ? t('camAi.clamp1.stopMm', { mm: v }) : t('camAi.hold.none') }))} onChange={(v) => setX({ ...spacers, yp: v || undefined })} />}
          {Y_PLUS && spacers.yp !== undefined && <p className="text-xs text-[var(--orange-text)]" role="status">{t('camAi.hold.ypHint')}</p>}
          {(asked !== undefined || Object.keys(spacers).length > 0) && (
            <p className="flex flex-wrap items-center gap-2 text-[var(--text-primary)]" aria-live="polite">
              {pending && !refusals.length && t('camAi.hold.preview')}
              <button type="button" onClick={() => onAsk(null, {})} className="btn-secondary text-xs min-h-9 px-2">{t('camAi.clamp1.useOwn')}</button>
            </p>
          )}
        </div>
      )}
      {'cale' in now && now.cale === 0 && <p className="text-[var(--text-secondary)]" role="status">{t('camAi.clamp1.noneWarn')}</p>}
      <p className="text-xs text-[var(--text-secondary)]">{t('camAi.clamp1.laterHint')}</p>
    </section>
  );
}

type Sel = { kind: 'part' } | { kind: 'stock' } | { kind: 'program' } | { kind: 'setup'; i: number } | { kind: 'tool'; i: number; code: string; op?: string };


/** The verdict, once there is a program. */
function useVerdictOrNull(result: CamSummary | null, changed: number, accepted = false) {
  const empty: CamSummary = { code: '', match: 0, minutes: 0, toolChanges: 0, collisions: 0, stops: 0, cales: 0, misplaced: 0, sized: false, gouge: 0, pieces: [], made: null, size: [], raw: [], blank: { lo: [], hi: [] }, missing: [], notes: [], setups: [] };
  const v = useVerdict(result ?? empty, changed, accepted);
  return result ? v : null;
}

/** The planner's steps as they happen: done, now (with how far along all of it is), still to come. */
function LiveConsole({ live, done, excess }: { live: Live; done: boolean; excess: number[] }) {
  const { t } = useTranslation(['cam', 'remapper', 'common']);
  const has = (s: string) => done || live.stages.includes(s);
  const setups = Math.max(live.of, live.setup + 1, 1);
  type Row = { key: string; text: string; state: 'done' | 'now' | 'next' };
  const rows: Row[] = [
    { key: 'features', text: t('camAi.live.features'), state: has('features') ? 'done' : 'now' },
    { key: 'stock', text: t('camAi.live.stock', { x: fmt(excess[0], 1), y: fmt(excess[1], 1), z: fmt(excess[2], 1) }), state: has('stock') ? 'done' : has('features') ? 'now' : 'next' },
    ...Array.from({ length: setups }, (_, k): Row => {
      const state = has('check') || k < live.setup ? 'done' : k === live.setup ? 'now' : 'next';
      const [n, op, side, count] = [k + 1, (k + 1) * 10, live.sides[k], live.paths.filter((p) => p.setup === k).length];
      // Its side and count once known: never "· … · 0 operations" while it waits or starts.
      const text = !side ? t('camAi.live.setupNext', { n, op }) : count || state === 'done' ? t('camAi.live.setup', { n, op, side, count }) : t('camAi.live.setupSide', { n, op, side });
      return { key: `setup${k}`, text, state };
    }),
    { key: 'check', text: t('camAi.live.check'), state: has('post') ? 'done' : has('check') ? 'now' : 'next' },
    { key: 'post', text: t('camAi.live.post'), state: done ? 'done' : live.stages.includes('post') ? 'now' : 'next' },
  ];
  const share = done ? 100 : live.pct;
  // How long it has been working: the console is mounted for each run.
  const [t0] = useState(Date.now);
  const [now, setNow] = useState(t0);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[rgba(var(--ov),0.03)] p-3 space-y-3" role="status" aria-live="polite" aria-label={t('camAi.live.title')}>
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-[var(--text-primary)]">{t('camAi.live.title')}</span>
        <span className="tabular-nums text-[var(--text-secondary)]">
          {share} %<span aria-hidden="true"> · {t('camAi.live.elapsed', { time: fmtTime(Math.floor((now - t0) / 1000)) })}</span>
        </span>
      </div>
      <div className="h-1 rounded-full bg-[rgba(var(--ov),0.08)] overflow-hidden" aria-hidden>
        <div className="h-full bg-[var(--accent-primary)] transition-[width] duration-500" style={{ width: `${Math.max(4, share)}%` }} />
      </div>
      {/* Planned again another way (the blank centred, ...): said, so it does not look stuck. */}
      {!done && live.tries > 1 && <p className="text-xs text-[var(--blue-text)]">{t('camAi.live.again', { n: live.tries })}</p>}
      <ol className="space-y-2">
        {rows.map((r) => (
          <li key={r.key} className={`flex items-start gap-2 text-xs ${r.state === 'next' ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)]'}`}>
            {r.state === 'done' ? (
              <CheckCircle2 size={14} className="shrink-0 mt-px text-[var(--green-text,#1fb257)]" aria-hidden />
            ) : r.state === 'now' ? (
              <Loader2 size={14} className="shrink-0 mt-px text-[var(--blue-text)] animate-spin motion-reduce:animate-none" aria-hidden />
            ) : (
              <Circle size={14} className="shrink-0 mt-px" aria-hidden />
            )}
            <span className="flex-1">{r.text}</span>
            <span className={`shrink-0 text-xs font-medium uppercase tracking-wide ${r.state === 'done' ? 'text-[var(--green-text,#1fb257)]' : r.state === 'now' ? 'text-[var(--blue-text)]' : ''}`}>{t(`camAi.live.state.${r.state}`)}</span>
          </li>
        ))}
      </ol>
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
        <span><span className="inline-block w-3 h-0.5 align-middle bg-[#facc15] mr-1" aria-hidden />{t('camAi.live.rough')}</span>
        <span><span className="inline-block w-3 h-0.5 align-middle bg-[#22d3ee] mr-1" aria-hidden />{t('camAi.live.finish')}</span>
        <span><span className="inline-block w-3 h-0.5 align-middle bg-[#ef4444] mr-1" aria-hidden />{t('camAi.live.drill')}</span>
      </p>
    </div>
  );
}

/** Measuring the model in CAM AI's view: on or off, what a click picks, what it measured (the simulator's words). */
function MeasurePanel({ on, onToggle, mode, onMode, measured, inSim = false, fit, shape }: { on: boolean; onToggle: () => void; mode: MeasureMode; onMode: (m: MeasureMode) => void; measured: Measurement; inSim?: boolean; fit?: { label: string; onFit: () => void }; shape?: { on: boolean; onToggle: () => void; label: string; help: string; card: ReactNode } }) {
  const { t } = useTranslation(['remapper']);
  const mm = (x: number) => x.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <div className={`absolute right-3 z-10 flex flex-col-reverse items-end gap-2 ${inSim ? 'bottom-[132px]' : 'bottom-3'}`}>
      {!inSim && <span className="flex gap-2">
        {fit && (
          <button type="button" onClick={fit.onFit} className="inline-flex items-center gap-1.5 rounded-full border px-3 h-8 text-xs font-semibold border-[var(--border-subtle)] bg-[var(--bg-panel)]/90 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            <Fit size={14} aria-hidden /> {fit.label}
          </button>
        )}
        {shape && (
          <button
            type="button"
            onClick={shape.onToggle}
            aria-pressed={shape.on}
            title={shape.help}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 h-8 text-xs font-semibold ${shape.on ? 'border-[#ec4899] bg-[#ec4899] text-white' : 'border-[var(--border-subtle)] bg-[var(--bg-panel)]/90 text-[var(--text-secondary)]'}`}
          >
            <ShapeIcon size={14} aria-hidden /> {shape.label}
          </button>
        )}
        <button
        type="button"
        onClick={onToggle}
        aria-pressed={on}
        title={t('toolpath.measureHelp')}
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 h-8 text-xs font-semibold ${on ? 'border-[#22d3ee] bg-[#22d3ee] text-[#062a33]' : 'border-[var(--border-subtle)] bg-[var(--bg-panel)]/90 text-[var(--text-secondary)]'}`}
      >
        <Ruler size={14} aria-hidden /> {t('toolpath.measure')}
      </button>
      </span>}
      {!inSim && shape?.on && shape.card}
      {on && (
        <div className="w-64 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-panel)]/95 p-3 space-y-2 text-xs" aria-live="polite">
          <div className="inline-flex rounded-full border border-[var(--border-subtle)] p-0.5" role="radiogroup" aria-label={t('toolpath.measure')}>
            {(['faces', 'points', 'diameter', 'axes'] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => onMode(m)} className={`px-2 h-6 rounded-full text-xs font-bold ${mode === m ? 'bg-[#22d3ee] text-[#062a33]' : 'text-[var(--text-secondary)]'}`}>
                {t(`toolpath.measureMode.${m}`)}
              </button>
            ))}
          </div>
          {measured?.kind === 'hole' ? (
            <div>
              <div className="font-mono text-base font-bold text-[var(--text-primary)]">Ø {mm(measured.mm)} mm</div>
              <div className="text-[var(--text-secondary)]">{t('toolpath.measureHoleDepth', { depth: mm(measured.depth) })}</div>
            </div>
          ) : measured?.kind === 'distance' ? (
            <div>
              <div className="font-mono text-base font-bold text-[var(--text-primary)]">{mm(measured.mm)} mm</div>
              {measured.d && <div className="font-mono text-xs text-[var(--text-secondary)]">ΔX {mm(Math.abs(measured.d[0]))} · ΔY {mm(Math.abs(measured.d[1]))} · ΔZ {mm(Math.abs(measured.d[2]))}</div>}
            </div>
          ) : measured?.kind === 'none' || measured?.kind === 'notParallel' ? (
            <div className="text-[var(--orange-text)]">{t(measured.kind === 'none' ? 'toolpath.measureNone' : 'toolpath.measureNotParallel')}</div>
          ) : null}
          <p className="text-[var(--text-secondary)]">{measured?.kind === 'picked' || measured?.kind === 'notParallel' ? t('toolpath.measureSecond') : t(`toolpath.measureHint.${mode}`)}</p>
        </div>
      )}
    </div>
  );
}

/** Codes made by CAM AI: its programs that left the app, each once (nothing while the count is unknown). */
function MadeCounter({ count, className = '' }: { count: number | null; className?: string }) {
  const { t } = useTranslation('cam');
  if (count === null) return null;
  return (
    <div className={`flex items-center gap-2 text-xs text-[var(--text-secondary)] ${className}`} title={t('camAi.made.help')}>
      <Cpu size={15} className="text-[var(--blue-text)] shrink-0" aria-hidden />
      <span className="flex-1">{t('camAi.made.label')}</span>
      <span className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]" aria-live="polite">{fmt(count, 0)}</span>
    </div>
  );
}

/**
 * Reading an uploaded model, step by step (the worker's 'step' messages): the 3D model, then (a STEP file) its shapes
 * recognised, then how it can lie in the vise. Busy for assistive tech; each step ticked once passed.
 */
function PrepareSteps({ at }: { at: { step: 'model' | 'shapes' | 'layouts'; shapes?: number; isStep: boolean } | null }) {
  const { t } = useTranslation('cam');
  const steps = (['model', 'shapes', 'layouts'] as const).filter((s) => s !== 'shapes' || at?.isStep);
  const now = steps.indexOf(at?.step ?? 'model');
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="w-full rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-panel)]/95 p-5 shadow">
      <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
        <Loader2 size={18} className="animate-spin motion-reduce:animate-none text-[var(--blue-text)]" aria-hidden />
        {t('camAi.prepareSteps.title')}
      </div>
      <ol className="mt-4 space-y-2.5 text-sm">
        {steps.map((s, i) => (
          <li key={s} className="flex items-center gap-2.5">
            {i < now ? (
              <CheckCircle2 size={18} className="text-[var(--green-text)] shrink-0" aria-hidden />
            ) : i === now ? (
              <Loader2 size={18} className="animate-spin motion-reduce:animate-none text-[var(--blue-text)] shrink-0" aria-hidden />
            ) : (
              <Circle size={18} className="text-[var(--text-secondary)] opacity-50 shrink-0" aria-hidden />
            )}
            <span className={i <= now ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}>
              {t(`camAi.prepareSteps.${s}`)}
              {s === 'shapes' && i < now && at?.shapes !== undefined && <span className="text-[var(--text-secondary)]"> · {t('camAi.prepareSteps.found', { count: at.shapes })}</span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The shape a click picked (the Shape button): its kind and sizes, the sides that reach it, the tool that makes it. */
function ShapeCard({ features, at, corner }: { features: ShapeRow[] | null; at: { face: number; i: number | null } | null; corner: boolean }) {
  const { t } = useTranslation('cam');
  const f = at?.i != null && features ? features[at.i] : null;
  return (
    <div className="w-72 rounded-[var(--radius-md)] border border-[#ec4899]/60 bg-[var(--bg-panel)]/95 p-3 space-y-2 text-xs" aria-live="polite">
      {!features ? (
        <p className="text-[var(--text-secondary)]">{t('camAi.pick.noShapes')}</p>
      ) : !at ? (
        <p className="text-[var(--text-secondary)]">{t('camAi.pick.hint')}</p>
      ) : !f ? (
        <p className="text-[var(--text-secondary)]">{t('camAi.pick.none')}</p>
      ) : (
        <>
          <div className="text-sm font-bold text-[var(--text-primary)]">
            {t(`camAi.kind.${f.kind}`)} <span className="tabular-nums">{f.size}</span>
            {f.through && ` ${t('camAi.shape.through')}`}
            {f.count > 1 && <span className="font-normal text-[var(--text-secondary)]"> · {t('camAi.shape.count', { n: f.count })}</span>}
          </div>
          <div className="text-[var(--text-secondary)]">{f.from.length ? t('camAi.pick.from', { sides: f.from.join(' ') }) : t('camAi.pick.noSide')}</div>
          <div className="rounded-[8px] bg-[#ec4899]/10 px-2 py-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">{t('camAi.pick.tool')}</div>
            {toolLines(t, f.tool).map((line) => (
              <div key={line} className="text-[var(--text-primary)]">{line}</div>
            ))}
          </div>
          {corner && (
            <p className="text-[var(--orange-text)]">
              <AlertTriangle size={12} className="inline -mt-0.5 mr-1" aria-hidden />
              {t('camAi.pick.corner')}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** A shape's tool as the page says it (shapeTool.ts's need, in words; a drafted pocket's walls a line of their own). */
function toolLines(t: ReturnType<typeof useTranslation<'cam'>>['t'], n: ToolNeed): string[] {
  switch (n.key) {
    case 'drill':
      return [n.through ? t('camAi.pickTool.drillThrough', { d: n.d, depth: n.depth }) : n.flat ? t('camAi.pickTool.drillFlat', { d: n.d, depth: n.depth }) : t('camAi.pickTool.drillBlind', { d: n.d, depth: n.depth })];
    case 'drillAngled':
      return [t('camAi.pickTool.drillAngled', { d: n.d })];
    case 'bore':
      return [t('camAi.pickTool.bore', { d: n.d, depth: n.depth })];
    case 'counterbore':
      return [t('camAi.pickTool.counterbore', { d: n.d, depth: n.depth })];
    case 'graver':
      return [n.d !== undefined ? t('camAi.pickTool.graverSink', { d: n.d }) : n.size !== undefined ? t('camAi.pickTool.graverSize', { size: n.size }) : t('camAi.pickTool.graver')];
    case 'chamferAngle':
      return [n.size !== undefined ? t('camAi.pickTool.chamferAngle', { angle: n.angle, size: n.size }) : t('camAi.pickTool.chamferAngleOnly', { angle: n.angle })];
    case 'taper':
      return [t('camAi.pickTool.taper', { angle: n.angle })];
    case 'groove':
      return [n.width !== undefined ? t('camAi.pickTool.groove', { width: n.width }) : t('camAi.pickTool.grooveAny')];
    case 'mill': {
      const main = n.max !== undefined && n.depth !== undefined ? t('camAi.pickTool.mill', { max: n.max, depth: n.depth }) : n.max !== undefined ? t('camAi.pickTool.millMax', { max: n.max }) : n.depth !== undefined ? t('camAi.pickTool.millDepth', { depth: n.depth }) : t('camAi.pickTool.millAny');
      return n.draft !== undefined ? [main, t('camAi.pickTool.draft', { draft: n.draft })] : [main];
    }
    case 'around':
      return [n.depth !== undefined ? t('camAi.pickTool.around', { depth: n.depth }) : t('camAi.pickTool.aroundAny')];
    case 'tslot':
      return [n.width !== undefined && n.wide !== undefined ? t('camAi.pickTool.tslot', { width: n.width, wide: n.wide }) : t('camAi.pickTool.tslotAny')];
    case 'dovetail':
      return [n.angle !== undefined ? t('camAi.pickTool.dovetail', { angle: n.angle }) : t('camAi.pickTool.dovetailAny')];
    case 'undercut':
      return [t('camAi.pickTool.undercut')];
    case 'cornerRound':
      return [t('camAi.pickTool.cornerRound', { r: n.r })];
    case 'fillet':
      return [t('camAi.pickTool.fillet', { r: n.r, d: Math.round(n.r * 200) / 100 })];
    case 'slope':
      return [n.angle !== undefined ? t('camAi.pickTool.slope', { angle: n.angle }) : t('camAi.pickTool.slopeAny')];
    case 'ball':
      return [n.d !== undefined ? t('camAi.pickTool.ball', { d: n.d }) : t('camAi.pickTool.ballAny')];
  }
}

/** A panel's open or closed, remembered in this browser (a private window: until the page closes). */
function useStoredFlag(key: string, initial: boolean): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      const v = localStorage.getItem(key);
      return v === null ? initial : v === '1';
    } catch {
      return initial;
    }
  });
  const set = (v: boolean) => {
    setOn(v);
    try {
      localStorage.setItem(key, v ? '1' : '0');
    } catch {
      /* private window */
    }
  };
  return [on, set];
}

/** The window's width, as it changes. */
function useWindowWidth() {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w;
}

/** A line of text in one of the engraving fonts, drawn as the graver will cut it. */
function FontSample({ text, font }: { text: string; font: FontName }) {
  const { strokes, width } = textStrokes(text, font, 10);
  return (
    <svg viewBox={`-1 -4 ${Math.max(10, width + 2)} 18`} className="h-5 w-full" aria-hidden preserveAspectRatio="xMidYMid meet">
      {strokes.map((st, i) => (
        <polyline key={i} points={st.map(([x, y]) => `${x.toFixed(2)},${(10 - y).toFixed(2)}`).join(' ')} fill="none" stroke="currentColor" strokeWidth={1.1} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </svg>
  );
}
