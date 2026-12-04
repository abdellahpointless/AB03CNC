/*
 * CAM AI's own simulation (you: "a special tool with its own simulation"): the made program played in CAM AI's
 * viewport, with its own chrome — one floating toolbar, two corner chips, a timeline with one segment per tool.
 * The engine is the app's (parseToolpath, analyseProgram, usePlayback, Toolpath3D), so what is checked is what is shown.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconCameraRotate as CameraRotate,
  IconChevronDown as ChevronDown,
  IconEye as Eye,
  IconFocusCentered as Fit,
  IconPlayerPauseFilled as Pause,
  IconPlayerPlayFilled as Play,
  IconPlayerTrackNextFilled as NextTool,
  IconPlayerTrackPrevFilled as PrevTool,
  IconRulerMeasure as Measure,
  IconShieldCheck as ShieldCheck,
  IconShieldX as ShieldX,
  IconSlice as Slice,
  IconStack2 as Parallels,
  IconWall as Wall,
  IconBox as Hull,
  IconFocus2 as PartOnly,
  IconArrowBarToDown as Rest,
  IconTrash as Trash,
  IconX as X,
  IconArrowsMove as MoveIcon,
  IconCheck as Check,
} from '@tabler/icons-react';
import { Popover } from 'radix-ui';
import { parseToolpath, speedsFor, type Vec } from '../lib/toolpath';
import { analyseProgram, calesAt, DEFAULT_JAW_HEIGHT, jawsFrom, reachAt, type SetupInfo } from '../lib/setups';
import { stepHeight } from '../lib/cam/clamp';
import { CALE_HEIGHTS } from '../lib/cales';
import { partLook } from '../lib/partLook';
import { SPEEDS, usePlayback, type PlayGate } from '../lib/usePlayback';
import type { MeasureMode } from '../lib/measure';
import type { Jump, Measurement, ModelState, ModelView, SolidState } from './Toolpath3D';
// Where the finished part differs from the model (you): yellow, material left the model has not; red, cut out of it.
const DIFF_COLORS = { left: '#facc15', cut: '#ef4444' } as const;
import { useTranslation } from 'react-i18next';

const Toolpath3D = lazy(() => import('./Toolpath3D'));

/** One colour per tool, as the app's other views give them. */
export const COLORS = ['#5B8CF5', '#F0954F', '#3FB97A', '#C77DFF', '#F2C94C', '#4FD1C5', '#F472B6', '#A3E635'];
const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** A face picked to rest on (you, 2026-12-01): mm under Z0, the part's lowest point there, the parallels that would hold it so (null: none) and whether any stand under it. */
export type RestPick = { depth: number; bottom: number; cale: number | null; room: boolean };

/** play with a tool: that tool's runs in that clamping played alone, one after the other (it stops at the last one's end). */
export type SimFocus = { setup: number; tool?: number; key: number; play?: boolean };

/** A tool's runs in one clamping, in program order: [its first move, the move after its last] of each. */
export function toolRuns(moves: { setup: number; tool: number | null }[], setup: number, tool: number | null): [number, number][] {
  const out: [number, number][] = [];
  moves.forEach((m, i) => {
    if (m.setup !== setup || m.tool !== tool) return;
    const last = out[out.length - 1];
    if (last && last[1] === i) last[1] = i + 1;
    else out.push([i, i + 1]);
  });
  return out;
}

/**
 * Last used to press a button: the pointer (true) or Tab. A button the mouse pressed keeps the focus, and so does a
 * menu's trigger once an item is clicked: Space then plays, not that button again (hunt C1-11). Kept for the page's
 * life, so a click before the simulator opened counts too.
 */
let pointerLast = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => (pointerLast = true), true);
  window.addEventListener('keydown', (e) => e.key === 'Tab' && (pointerLast = false), true);
}

export default function CamSim({
  code,
  brand,
  model,
  focus,
  hidden = false,
  selected,
  runLabel,
  stepLabel,
  parallels,
  nx,
  measure,
  onMeasureToggle,
  onModel,
  onPickTool,
  onPickNone,
  lit = null,
  partBar = null,
  onSetup,
  previews = {},
  pieces,
  marked,
  rest,
}: {
  code: string;
  /** Where the finished part differs from the model, from the program's own check (you: yellow more, red missing). */
  pieces?: { kind: 'left' | 'cut'; mm3: number; min: number[]; max: number[] }[];
  /** The model's triangles to show pink (a shape picked in the shapes list). */
  marked?: number[];
  brand?: string;
  /** The part's own model (laid over the simulated part: Show). */
  model: { name: string; bytes: Uint8Array } | null;
  /** The page asks for a tool at work (its first move in that clamping, paused) or a clamping as it starts. */
  focus: SimFocus | null;
  /** Kept alive under another view (its cut part and the part built ahead stay): no keys, nothing to click. */
  hidden?: boolean;
  /** The tool picked in the page (its segments stay bright), and its clamping. */
  selected: { setup: number; tool: number } | null;
  /** What a run of a tool does (the timeline's tooltip): "T28 · End mill — Outline roughing". */
  runLabel: (setup: number, tool: number | null) => string;
  /** A clamping's tick under the timeline: "OP10 · Vise · 41". */
  stepLabel: (setup: number) => string;
  /** A clamping's corner chip: "41 mm parallels". */
  parallels: (setup: number) => string;
  /** The NX view: every path over the finished part, nothing cut away. */
  nx: boolean;
  measure: { on: boolean; mode: MeasureMode; onMeasure: (m: Measurement) => void };
  onMeasureToggle: () => void;
  /** How the simulated part compares with the model, when one is laid over it. */
  onModel?: (s: ModelState) => void;
  /** A tool's path clicked in the 3D view: that tool, in the clamping shown, and the program line of the move clicked. */
  onPickTool?: (setup: number, tool: number, line: number) => void;
  /** A click on no path. */
  onPickNone?: () => void;
  /** You (2026-12-03): one toolpath of an operation picked, or pointed at in the page's list: its program lines, drawn bright. */
  lit?: readonly (readonly [number, number])[] | null;
  /** The toolpath picked: what it is ("T12 · toolpath 2 of 3"), deleting it (none: it may not go, and why), putting the pick away. */
  /** onMove: the toolpath moved alone by X, Y, Z (mm, from where it is now): dragged by its arrows or typed (you, 2026-12-04). */
  partBar?: { label: string; onDelete?: () => void; why?: string; busy: boolean; onClose: () => void; onMove?: (d: [number, number, number]) => void } | null;
  /** Played or moved by hand into another clamping: that one (the page's tabs follow it). */
  onSetup?: (setup: number) => void;
  /** A clamping's parallels and spacers as asked (item 3), drawn there until the program is made again. */
  /** The holds asked for but not made yet, by clamping: drawn whenever that clamping is shown, whatever is picked (you). */
  previews?: Record<number, { cale?: number; stop?: number; y?: number; yp?: number; step?: number; height?: number; bottom?: number }>;
  /**
   * You (2026-12-01): "press any surface ... while inside the simulation": a later clamping's rest picked on the part shown
   * (on: the mode, for the clamping shown), its parallels' height changed with the part placed live; a message for a pick
   * refused.
   */
  rest?: { setup: number | null; onToggle: (setup: number) => void; onPick: (setup: number, pick: RestPick) => void; onHeight: (setup: number, h: number | undefined) => void; message?: string };
}) {
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const onSetupRef = useRef(onSetup);
  onSetupRef.current = onSetup;
  const measureRef = useRef(onMeasureToggle);
  measureRef.current = onMeasureToggle;
  const { t } = useTranslation('cam');
  const path = useMemo(() => parseToolpath(code, speedsFor(brand)), [code, brand]);
  const program = useMemo(() => analyseProgram(path, { jawHeight: DEFAULT_JAW_HEIGHT }), [path]);
  const setups = program.setups;
  const gate = useRef<PlayGate>({ wait: () => false, mode3d: () => true });
  // One tool's run played alone: the move playback stops before; and that tool's later runs in the clamping, still to play.
  const soloEnd = useRef<number | null>(null);
  const soloNext = useRef<[number, number][]>([]);
  const { total, clock, step, setStep, seek, turning, playing, setPlaying, speed, setSpeed, timeline, elapsed, clockSeconds } = usePlayback(path, setups, gate);
  gate.current = { wait: () => false, mode3d: () => true, end: () => soloEnd.current };
  const [heat, setHeat] = useState(false);
  // The part's outer walls only (item 2): its shape after the operation shown, every hollow closed.
  const [hull, setHull] = useState(false);
  // Part only (you, 2026-12-04): the part as cut at the instant the playback stopped, nothing round it (Toolpath3D's
  // isolate); turning it on pauses, playing again brings the vise, parallels, tool and paths back.
  const [partOnly, setPartOnly] = useState(false);
  // You (2026-12-04): the picked toolpath being moved (Modify): how far, as dragged or typed, until Apply or Cancel.
  const [moving, setMoving] = useState<[number, number, number] | null>(null);
  const [typed, setTyped] = useState<string[] | null>(null);
  const partLabel = partBar?.label;
  useEffect(() => {
    setMoving(null);
    setTyped(null);
  }, [partLabel]);
  useEffect(() => {
    if (playing) setPartOnly(false);
  }, [playing]);
  const [section, setSection] = useState<{ axis: 0 | 1 | 2; at: number; follow?: boolean } | null>(null);
  const [view3d, setView3d] = useState<{ kind: 'top' | 'front' | 'iso'; key: number } | null>(null);
  const [free, setFree] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const [modelView, setModelView] = useState<ModelView>('part');
  const [, setSolid] = useState<SolidState>({ state: 'off', share: 0 });
  const [jump, setJump] = useState<Jump | null>(null);
  const [modelState, setModelState] = useState<ModelState | null>(null);
  // Where the finished part differs from the model (you: yellow more material, red missing), drawn in every view.
  const shownPieces = pieces ?? (modelState?.state === 'ready' ? modelState.pieces : []);
  const diffKinds = (['left', 'cut'] as const).filter((k) => shownPieces.some((pc) => pc.kind === k));
  const behind = useRef(false);
  const shell = useRef<HTMLDivElement>(null);
  const look = useMemo(() => partLook(code), [code]);
  const colorOf = useMemo(() => {
    const map = new Map<number | null, string>();
    path.tools.forEach((tl, i) => map.set(tl.tool, COLORS[i % COLORS.length]));
    return (tool: number | null) => map.get(tool) ?? '#9AA6BA';
  }, [path]);

  const currentMove = step > 0 ? path.moves[Math.min(step, total) - 1] : null;
  const made: SetupInfo | null = setups[turning ?? currentMove?.setup ?? 0] ?? null;
  // The deepest the clamping's program cuts under Z0 (mm; the face's own depth when nothing deeper): the vise's floor 5 mm
  // under it (stepHeight), the toolpaths clear of the vise.
  const deepestCut = (s: SetupInfo, depth: number) => {
    let deep = depth;
    if (s.moves)
      for (let i = s.moves[0]; i <= s.moves[1]; i++) {
        const m = path.moves[i];
        if (!m || m.kind === 'rapid') continue;
        for (const q of m.points) deep = Math.max(deep, -q[2]);
        if (m.depth !== undefined) deep = Math.max(deep, -m.depth);
      }
    return deep;
  };
  // The clamping as if it rested by a face `step` deep on parallels `cale` high: its floor, jaw tops and parallels there.
  const restAt = (s0: SetupInfo, step: number, cale: number): SetupInfo => {
    const s: SetupInfo = { ...s0 };
    const jawH = s0.jawTopZ! - s0.floorZ!;
    s.restZ = -step;
    s.floorZ = s.restZ - cale;
    s.jawTopZ = s.floorZ + jawH;
    s.support = cale;
    s.onJaw = null;
    const c = calesAt(program, s);
    s.cales = c === undefined ? s0.cales : c;
    const r = reachAt(program, s, s.floorZ);
    if (r && s0.grip) s.grip = { stop: r.stop ?? s0.grip.stop, front: r.front ?? s0.grip.front, back: r.back ?? s0.grip.back };
    return s;
  };
  // The asked hold drawn in place of the made one: the part where it is, the vise and its parallels round it.
  const sel = useMemo((): SetupInfo | null => {
    const p = made ? previews[made.index] : undefined;
    if (!made || !p || made.floorZ === null || made.jawTopZ === null || made.restZ === null) return made;
    // A face picked to rest on (you, 2026-12-01): the parallels asked, else the lowest that holds it so (the part's lowest
    // point from the pick, else from the part as the program has it).
    const bottom = p.bottom ?? (made.stock ? -made.stock.min[2] : undefined);
    if (p.step !== undefined && bottom !== undefined) {
      const cale = p.height ?? stepHeight(p.step, bottom, deepestCut(made, p.step))?.cale;
      if (cale !== undefined) return restAt(made, p.step, cale);
    }
    const s: SetupInfo = { ...made };
    if (p.cale !== undefined && made.onJaw === null) {
      s.floorZ = made.restZ! - p.cale;
      s.jawTopZ = s.floorZ + (made.jawTopZ! - made.floorZ!);
      s.support = p.cale;
      s.cales = p.cale > 0 && made.cales ? made.cales.map((c) => ({ ...c, top: made.restZ! })) : null;
      // The jaws and the stop on what the part really has between the floor and the new jaw tops (the owner saw it
      // sunk into the jaws held lower: a wider part of it comes between them).
      const r = reachAt(program, s, s.floorZ);
      if (r && made.grip) s.grip = { stop: r.stop ?? made.grip.stop, front: r.front ?? made.grip.front, back: r.back ?? made.grip.back };
    }
    if (p.stop !== undefined || p.y !== undefined || p.yp !== undefined) {
      const kept = made.spacers.filter((x) => (p.stop === undefined || x.side !== 'X-') && (p.y === undefined || x.side !== 'Y-') && (p.yp === undefined || x.side !== 'Y+'));
      s.spacers = [...kept, ...(p.stop ? [{ side: 'X-' as const, mm: p.stop }] : []), ...(p.y ? [{ side: 'Y-' as const, mm: p.y }] : []), ...(p.yp ? [{ side: 'Y+' as const, mm: p.yp }] : [])];
    }
    if (s.grip && (s.grip !== made.grip || p.stop !== undefined)) s.jawX = jawsFrom(s.grip.stop - (p.stop ?? s.spacers.find((x) => x.side === 'X-')?.mm ?? 0));
    return s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [made, program, made ? JSON.stringify(previews[made.index] ?? null) : '']);
  const range: [number, number] = sel?.moves ?? [0, Math.max(0, total - 1)];
  const hits = hitTools(setups).vise;

  // A tool or clamping asked for by the page: there, paused (Play goes on from there).
  useEffect(() => {
    if (!focus) return;
    soloEnd.current = null;
    // From the start, playing (the page's Simulate).
    if (focus.play && focus.tool === undefined) {
      setHeat(false);
      seek(0);
      setPlaying(true);
      return;
    }
    const k = path.moves.findIndex((m) => m.setup === focus.setup && (focus.tool === undefined || m.tool === focus.tool));
    if (k < 0) return;
    // That tool alone: each of its runs in the clamping (a mill used twice: both), the other tools' moves between
    // them skipped, then paused at the end of the last.
    if (focus.play) {
      const [first, ...more] = toolRuns(path.moves, focus.setup, focus.tool ?? null);
      soloEnd.current = first[1];
      soloNext.current = more;
      setHeat(false);
      seek(first[0]);
      setPlaying(true);
      return;
    }
    setPlaying(false);
    setHeat(false);
    seek(k + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.key, path]);

  // One tool played alone, stopped at the end of one of its runs (not paused by hand, which ends it): on to its next run.
  useEffect(() => {
    if (playing || soloEnd.current === null || step !== soloEnd.current) return;
    const next = soloNext.current.shift();
    if (!next) return;
    soloEnd.current = next[1];
    seek(next[0]);
    setPlaying(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  // Runs of one tool in one clamping: the timeline's segments, as long as each runs.
  const runs = useMemo(() => {
    const out: { setup: number; tool: number | null; from: number; to: number; seconds: number }[] = [];
    path.moves.forEach((m, i) => {
      const last = out[out.length - 1];
      if (last && last.setup === m.setup && last.tool === m.tool) {
        last.to = i;
        last.seconds += m.seconds;
      } else out.push({ setup: m.setup, tool: m.tool, from: i, to: i, seconds: m.seconds });
    });
    return out;
  }, [path]);
  // The track is the moves' own time (tool changes are not segments of it).
  const totalSeconds = Math.max(1e-6, runs.reduce((a, r) => a + r.seconds, 0));
  // Where a clamping starts on the track (%): past the middle its name reads leftward from there (one near the end ran
  // into the clock).
  const tickAt = (s: SetupInfo) => ((s.moves && s.moves[0] > 0 ? timeline[s.moves[0] - 1] : 0) / totalSeconds) * 100;
  const playOn = () => {
    soloEnd.current = null;
    setHeat(false);
    setPlaying((p) => !p);
  };
  // Moved there by hand: the page told which clamping that is (a focus the page asked for is not told back).
  const tell = (n: number) => onSetupRef.current?.(path.moves[Math.min(total, Math.max(1, n)) - 1]?.setup ?? 0);
  const moveTo = (n: number) => {
    seek(n);
    tell(n);
  };
  const goRun = (dir: 1 | -1) => {
    soloEnd.current = null;
    setPlaying(false);
    const at = Math.max(0, step - 1);
    const k = runs.findIndex((r) => at >= r.from && at <= r.to);
    // Next on the last tool goes to the end, not back to that tool's start (hunt C1-7).
    if (dir > 0 && k >= runs.length - 1) return moveTo(total);
    const r = runs[Math.min(runs.length - 1, Math.max(0, k + dir))];
    if (r) moveTo(r.from + 1);
  };
  // A click on the track: that instant.
  // The track: a press jumps there, a drag scrubs along it (once per frame; it did nothing until release: hunt C1-15).
  const seekAt = (el: HTMLElement, x: number) => {
    const box = el.getBoundingClientRect();
    const s = Math.min(1, Math.max(0, (x - box.left) / box.width)) * totalSeconds;
    let k = timeline.findIndex((x) => x >= s);
    if (k < 0) k = total - 1;
    soloEnd.current = null;
    setPlaying(false);
    setHeat(false);
    moveTo(k + 1);
  };
  const scrubTo = useRef<{ el: HTMLElement; x: number } | null>(null);
  const onTrackDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    seekAt(e.currentTarget, e.clientX);
  };
  const onTrackMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const queued = scrubTo.current;
    scrubTo.current = { el: e.currentTarget, x: e.clientX };
    if (!queued)
      requestAnimationFrame(() => {
        const q = scrubTo.current;
        scrubTo.current = null;
        if (q) seekAt(q.el, q.x);
      });
  };
  const weak = () => {
    const on = !heat;
    setHeat(on);
    if (on) {
      setPlaying(false);
      setJump({ kind: 'end', from: null, key: Date.now() });
      moveTo(total); // the page's tabs and inspector follow to the last clamping (hunt C1-2)
    }
  };

  // Framed again (another clamping or program, Fit): the 3D view is back at 3/4, and so is the camera menu's name.
  useEffect(() => {
    setView3d(null);
    setFree(false);
  }, [path, range[0], range[1], fitKey]);
  // Hidden under the clamping 1 editor: paused (a review: it played on unseen).
  useEffect(() => {
    if (hidden && playing) setPlaying(false); // also when asked to play while hidden (hunt C1-3)
  }, [hidden, playing]);
  // Keys in the viewport: Space plays, ← → step, F fits (never while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (hiddenRef.current) return;
      // Not under an open menu or dialog (hunt C1-8): the keys are theirs.
      if (document.querySelector('[role=dialog],[role=menu],[data-radix-popper-content-wrapper]')) return;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))) return;
      // A button reached with Tab keeps its own Space.
      if (e.key === ' ' && (el?.tagName !== 'BUTTON' || pointerLast)) {
        e.preventDefault();
        if (el?.tagName === 'BUTTON') el.blur(); // its click comes on keyup, which a prevented keydown does not stop
        playOn();
      } else if (e.key === 'ArrowRight') moveTo(Math.min(total, Math.floor(clock.current) + 1));
      else if (e.key === 'ArrowLeft') moveTo(Math.max(0, Math.ceil(clock.current) - 1));
      else if (e.key === 'f' || e.key === 'F') setFitKey((k) => k + 1);
      else if (e.key === 'm' || e.key === 'M') measureRef.current(); // as its tooltip says (hunt C1-9)
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total]);

  const tool = 'no-glass w-8 h-8 grid place-items-center rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[rgba(var(--ov),0.08)] aria-pressed:bg-[var(--accent-primary)]/20 aria-pressed:text-[var(--text-primary)]';
  const menuItem = 'no-glass w-full flex items-center gap-2 h-8 px-2.5 rounded-[6px] text-[13px] text-left text-[var(--text-primary)] hover:bg-[rgba(var(--ov),0.08)]';
  const seg = (on: boolean) => `no-glass h-7 px-2.5 rounded-[6px] text-[13px] ${on ? 'bg-[rgba(var(--ov),0.12)] text-[var(--text-primary)] font-semibold' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`;
  // Turned by hand since the last named view: 'Free', not a name it no longer has (hunt C1-10).
  const cameraName = free ? t('camAi.sim.camera.free') : view3d ? t(`camAi.sim.camera.${view3d.kind}`) : t('camAi.sim.camera.iso');
  const setupNow = sel?.index ?? 0;
  // Measuring when another clamping is shown: put away, its value with it (its vise planes were the last clamping's,
  // and its picks stayed drawn there, a review); Measure measures the new one.
  const measuredIn = useRef(setupNow);
  useEffect(() => {
    if (measure.on && measuredIn.current !== setupNow) onMeasureToggle();
    measuredIn.current = setupNow;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setupNow]);
  // Resting by a face (you, 2026-12-01): the part as it sits on the parallels, at the clamping's start, still; Measure
  // off (one pick at a time). Another clamping shown: put away (its pick was this one's).
  const restSetup = rest?.setup ?? null;
  const restOn = restSetup !== null;
  const restIn = useRef(setupNow);
  useEffect(() => {
    if (restSetup === null) return;
    setPlaying(false);
    setSection(null);
    if (measure.on) onMeasureToggle();
    // Its first move (the tool coming in) done: that clamping shown, nothing of it cut yet.
    const first = setups[restSetup]?.moves?.[0];
    if (first !== undefined) moveTo(first + 1);
    restIn.current = restSetup;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restSetup]);
  useEffect(() => {
    if (restOn && restIn.current !== setupNow) rest?.onToggle(restIn.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setupNow]);
  const onRest = (r: { z: number; bottom: number }) => {
    if (!rest || !made || made.floorZ === null || made.jawTopZ === null) return;
    const depth = Math.round(-r.z * 100) / 100;
    const bottom = Math.round(-r.bottom * 100) / 100;
    const asked = previews[made.index]?.height;
    const cale = asked ?? stepHeight(depth, bottom, deepestCut(made, depth))?.cale ?? null;
    const room = cale === null || depth >= bottom - 0.3 || !!restAt(made, depth, cale).cales?.length;
    rest.onPick(made.index, { depth, bottom, cale, room });
  };
  const restNow = sel ? previews[sel.index] : undefined;
  const restBottomNow = restNow?.bottom ?? (made?.stock ? -made.stock.min[2] : undefined);
  const restAuto = sel && made && restNow?.step !== undefined && restBottomNow !== undefined ? stepHeight(restNow.step, restBottomNow, deepestCut(made, restNow.step))?.cale : undefined;
  const atSeconds = Math.min(elapsed, totalSeconds);
  // Played on into another clamping (or turned for it): the page told.
  useEffect(() => {
    if (playing && !hiddenRef.current) onSetupRef.current?.(setupNow);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setupNow]);

  return (
    <div ref={shell} className="absolute inset-0 flex flex-col">
      <div className="ink-dark relative flex-1 min-h-0 bg-[radial-gradient(ellipse_at_50%_40%,#16213A_0%,#0B1222_72%)]">
        <Suspense fallback={null}>
            <Toolpath3D path={path} program={program} setup={sel} range={range} clock={clock} colorOf={colorOf} fitKey={fitKey} onSolid={setSolid} isolate={partOnly} heat={heat} pathsOnly={nx} playing={playing} measure={measure.on} mode={measure.mode} onMeasure={measure.onMeasure} jump={jump} look={look} section={section} view={view3d} seeThrough={restOn} details={false} behind={behind} model={model} modelView={model ? modelView : 'part'} diffs diffColors={DIFF_COLORS} diffPieces={pieces} marked={marked} onModel={(st) => { setModelState(st); onModel?.(st); }} hull={hull} turnAlways offAxisLight showAll={!selected} onPickTool={onPickTool && ((tl, line) => onPickTool(sel?.index ?? 0, tl, line))} onPickNone={onPickNone} litLines={lit} drag={moving && partBar?.onMove ? { offset: moving, onChange: (o) => { setMoving(o); setTyped(null); } } : null} onTurn={() => setFree(true)} restPick={restOn ? onRest : null} />
        </Suspense>

        {/* One floating toolbar. */}
        <div role="toolbar" aria-label={t('camAi.sim.toolbar')} className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1 p-1 rounded-[10px] border border-[rgba(255,255,255,0.12)] bg-[#0E1526]/90 backdrop-blur shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
          <button type="button" className={tool} aria-pressed={measure.on} aria-label={t('camAi.sim.measure')} title={`${t('camAi.sim.measure')}  M`} onClick={onMeasureToggle}>
            <Measure size={18} stroke={1.6} />
          </button>
          <button type="button" className={tool} aria-pressed={!!section} aria-label={t('camAi.sim.section')} title={t('camAi.sim.section')} onClick={() => setSection((x) => (x ? null : { axis: 1, at: 0.5 }))}>
            <Slice size={18} stroke={1.6} />
          </button>
          <button type="button" className={tool} aria-pressed={heat} aria-label={t('camAi.sim.weak')} title={t('camAi.sim.weakHelp')} onClick={weak}>
            <Wall size={18} stroke={1.6} />
          </button>
          <button type="button" className={tool} aria-pressed={hull} aria-label={t('camAi.sim.hull')} title={t('camAi.sim.hullHelp')} onClick={() => setHull((h) => !h)}>
            <Hull size={18} stroke={1.6} />
          </button>
          <button
            type="button"
            className={tool}
            aria-pressed={partOnly}
            aria-label={t('camAi.sim.partOnly')}
            title={t('camAi.sim.partOnlyHelp')}
            onClick={() => {
              if (!partOnly) setPlaying(false);
              setPartOnly((x) => !x);
            }}
          >
            <PartOnly size={18} stroke={1.6} />
          </button>
          {rest && (
            <button type="button" className={`${tool} disabled:opacity-40`} aria-pressed={restOn} aria-label={t('camAi.sim.rest')} title={setupNow === 0 ? t('camAi.sim.restFirst') : t('camAi.sim.restHelp')} disabled={setupNow === 0 && !restOn} onClick={() => rest.onToggle(setupNow)}>
              <Rest size={18} stroke={1.6} />
            </button>
          )}
          <span className="w-px h-5 bg-[rgba(255,255,255,0.12)] mx-1" aria-hidden />
          <Popover.Root>
            <Popover.Trigger asChild>
              <button type="button" className="no-glass h-8 px-2.5 inline-flex items-center gap-1.5 rounded-[8px] text-[13px] text-[var(--text-primary)] hover:bg-[rgba(var(--ov),0.08)] disabled:opacity-40">
                <CameraRotate size={16} stroke={1.6} className="text-[var(--text-secondary)]" aria-hidden />
                {cameraName}
                <ChevronDown size={14} className="text-[var(--text-secondary)]" aria-hidden />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content sideOffset={6} className="cam-pop z-[1000] w-44 p-1">
                {(['top', 'front', 'iso'] as const).map((k) => (
                  <Popover.Close key={k} asChild>
                    <button type="button" className={menuItem} onClick={() => { setView3d({ kind: k, key: Date.now() }); setFree(false); }}>{t(`camAi.sim.camera.${k}`)}</button>
                  </Popover.Close>
                ))}
                <Popover.Close asChild>
                  <button type="button" className={menuItem} onClick={() => setFitKey((k) => k + 1)}>
                    <Fit size={15} stroke={1.6} aria-hidden /> <span className="flex-1">{t('camAi.sim.fit')}</span> <kbd className="font-mono text-xs text-[var(--text-secondary)]">F</kbd>
                  </button>
                </Popover.Close>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
          {model && (
            <Popover.Root>
              <Popover.Trigger asChild>
                <button type="button" className="no-glass h-8 px-2.5 inline-flex items-center gap-1.5 rounded-[8px] text-[13px] text-[var(--text-primary)] hover:bg-[rgba(var(--ov),0.08)] disabled:opacity-40">
                  <Eye size={16} stroke={1.6} className="text-[var(--text-secondary)]" aria-hidden />
                  {t(`camAi.sim.show.${modelView}`)}
                  <ChevronDown size={14} className="text-[var(--text-secondary)]" aria-hidden />
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content sideOffset={6} className="cam-pop z-[1000] w-44 p-1">
                  {(['part', 'model', 'both'] as const).map((k) => (
                    <Popover.Close key={k} asChild>
                      <button type="button" className={menuItem} aria-current={modelView === k || undefined} onClick={() => setModelView(k)}>{t(`camAi.sim.show.${k}`)}</button>
                    </Popover.Close>
                  ))}
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          )}
        </div>

        {/* The toolpath picked (you, 2026-12-03): what it is, and deleting it alone; under the toolbar, over the view. */}
        {partBar && (
          <div role="group" aria-label={partBar.label} className="absolute top-[60px] left-1/2 -translate-x-1/2 z-10 max-w-[calc(100%-24px)] flex flex-wrap items-center justify-center gap-1 pl-3 pr-1 py-1 rounded-[10px] border border-[rgba(255,255,255,0.12)] bg-[#0E1526]/92 backdrop-blur shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
            <span className="min-w-0 truncate text-xs font-mono text-[var(--text-primary)] tabular-nums" aria-live="polite">{partBar.label}</span>
            {moving ? (
              <>
                {/* Dragged by the arrows in the view, or typed here: how far this toolpath alone moves (mm). */}
                {(['X', 'Y', 'Z'] as const).map((ax, k) => (
                  <label key={ax} className="inline-flex items-center gap-1 pl-1.5 text-xs font-mono text-[var(--text-secondary)]">
                    <span style={{ color: ['#f87171', '#4ade80', '#60a5fa'][k] }}>{ax}</span>
                    <input
                      type="number"
                      step={0.1}
                      inputMode="decimal"
                      className="aurora-input w-[5.5rem] h-8 px-1.5 py-0 text-xs tabular-nums"
                      aria-label={t('camAi.paths.axis', { axis: ax })}
                      value={typed?.[k] ?? String(moving[k])}
                      onChange={(e) => {
                        const next = typed ?? moving.map(String);
                        const v = e.target.value.replace(',', '.');
                        setTyped(next.map((x, i) => (i === k ? v : x)));
                        const n = Number(v);
                        if (v.trim() !== '' && Number.isFinite(n) && Math.abs(n) <= 200) setMoving(moving.map((x, i) => (i === k ? Math.round(n * 1000) / 1000 : x)) as [number, number, number]);
                      }}
                    />
                  </label>
                ))}
                <button type="button" className="no-glass shrink-0 min-h-9 max-sm:min-h-11 px-2.5 inline-flex items-center gap-1.5 rounded-[8px] text-[13px] font-semibold text-[#7dd3fc] hover:bg-[#38bdf8]/15 disabled:opacity-40" disabled={partBar.busy || moving.every((v) => !v)} onClick={() => { partBar.onMove?.(moving); setMoving(null); setTyped(null); }}>
                  <Check size={16} stroke={1.8} aria-hidden /> {t('camAi.paths.apply')}
                </button>
                <button type="button" className="no-glass shrink-0 min-h-9 max-sm:min-h-11 px-2.5 rounded-[8px] text-[13px] text-[var(--text-secondary)] hover:bg-[rgba(var(--ov),0.08)]" onClick={() => { setMoving(null); setTyped(null); }}>
                  {t('camAi.paths.cancel')}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="no-glass shrink-0 min-h-9 max-sm:min-h-11 px-2.5 inline-flex items-center gap-1.5 rounded-[8px] text-[13px] text-[#7dd3fc] hover:bg-[#38bdf8]/15 disabled:opacity-40 disabled:hover:bg-transparent" disabled={partBar.busy || !partBar.onMove} title={partBar.onMove ? t('camAi.paths.modifyHelp') : t('camAi.paths.noMove')} onClick={() => { setPlaying(false); setMoving([0, 0, 0]); }}>
                  <MoveIcon size={16} stroke={1.6} aria-hidden /> {t('camAi.paths.modify')}
                </button>
                <button type="button" className="no-glass shrink-0 min-h-9 max-sm:min-h-11 px-2.5 inline-flex items-center gap-1.5 rounded-[8px] text-[13px] text-[#fca5a5] hover:bg-[#f87171]/15 disabled:opacity-40 disabled:hover:bg-transparent" disabled={partBar.busy || !partBar.onDelete} title={partBar.onDelete ? undefined : partBar.why} onClick={partBar.onDelete}>
                  <Trash size={16} stroke={1.6} aria-hidden /> {t('camAi.paths.delete')}
                </button>
              </>
            )}
            <button type="button" className={`${tool} shrink-0 max-sm:w-11 max-sm:h-11`} aria-label={t('camAi.paths.unpick')} title={`${t('camAi.paths.unpick')}  Esc`} onClick={partBar.onClose}>
              <X size={16} stroke={1.6} />
            </button>
          </div>
        )}

        {section && (
          <div className="absolute left-3 top-16 z-10 w-56 rounded-[8px] border border-[rgba(255,255,255,0.12)] bg-[#0E1526]/92 px-3 py-2 space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)] flex-1">{t('camAi.sim.section')}</span>
              <div className="inline-flex rounded-[6px] border border-[rgba(255,255,255,0.12)] p-0.5" role="radiogroup" aria-label={t('camAi.sim.sectionAxis')}>
                {([0, 1, 2] as const).map((ax) => (
                  <button key={ax} type="button" role="radio" aria-checked={section.axis === ax} onClick={() => setSection({ ...section, axis: ax })} className={`no-glass w-7 h-6 rounded-[4px] text-xs font-mono ${section.axis === ax ? 'bg-[rgba(var(--ov),0.14)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>
                    {'XYZ'[ax]}
                  </button>
                ))}
              </div>
            </div>
            <input type="range" min={0} max={100} value={Math.round(section.at * 100)} onChange={(e) => setSection({ ...section, at: Number(e.target.value) / 100 })} aria-label={t('camAi.sim.sectionAt')} className="w-full h-5" />
          </div>
        )}

        {restOn && rest && sel && (
          <div className="absolute left-3 top-16 z-10 w-72 max-w-[calc(100%-24px)] rounded-[8px] border border-[rgba(255,255,255,0.12)] bg-[#0E1526]/92 px-3 py-2.5 space-y-2" role="group" aria-label={t('camAi.sim.rest')}>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)] flex-1">{t('camAi.sim.rest')} · OP{(sel.index + 1) * 10}</span>
              <button type="button" className="no-glass h-7 px-2.5 rounded-[6px] text-xs text-[var(--text-primary)] bg-[rgba(var(--ov),0.1)] hover:bg-[rgba(var(--ov),0.16)]" onClick={() => rest.onToggle(sel.index)}>{t('camAi.hold.close')}</button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">{t('camAi.hold.pickHint')}</p>
            {/* What it rests on now: the face asked, else as the program made it ("UNTERLAGE IN EP"). */}
            <p className="text-xs text-[var(--text-primary)]" aria-live="polite">{(restNow?.step ?? (restNow?.cale === undefined ? sel.restDepth : null) ?? undefined) !== undefined ? t('camAi.hold.restOn', { mm: restNow?.step ?? sel.restDepth }) : t('camAi.hold.restBottom')}</p>
            {restNow?.step !== undefined && (
              <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
                <span className="block">{t('camAi.hold.stepHeight')}</span>
                <select className="aurora-input w-full h-9 px-2 text-[13px] cursor-pointer" value={restNow.height ?? ''} onChange={(e) => rest.onHeight(sel.index, e.target.value ? Number(e.target.value) : undefined)}>
                  <option value="" className="bg-[var(--bg-panel)]">{restAuto !== undefined ? t('camAi.hold.restAuto', { mm: restAuto }) : t('camAi.hold.heightAuto')}</option>
                  {[...CALE_HEIGHTS].sort((a, b) => a - b).map((h) => (
                    <option key={h} value={h} className="bg-[var(--bg-panel)]">{t('camAi.hold.mm', { mm: h })}</option>
                  ))}
                </select>
              </label>
            )}
            {rest.message && <p className="text-xs text-[var(--orange-text)]" role="alert">{rest.message}</p>}
          </div>
        )}

        {diffKinds.length > 0 && (
          <span className="absolute left-3 bottom-12 inline-flex items-center gap-3 h-7 px-2.5 rounded-[8px] border border-[rgba(255,255,255,0.12)] bg-[#0E1526]/85 text-xs text-[var(--text-primary)]">
            {diffKinds.map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: DIFF_COLORS[k] }} aria-hidden />
                {t(k === 'left' ? 'camAi.sim.diffLeft' : 'camAi.sim.diffCut')}
              </span>
            ))}
          </span>
        )}
        {/* Only two small corner chips. */}
        <span className="absolute left-3 bottom-3 inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[8px] border border-[#facc15]/30 bg-[#0E1526]/85 text-xs text-[#fde68a]">
          <Parallels size={14} stroke={1.6} aria-hidden /> {parallels(setupNow)}
        </span>
        <span role="status" className={`absolute right-3 bottom-3 inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[8px] border bg-[#0E1526]/85 text-xs ${hits ? 'border-[#f87171]/45 text-[#fca5a5]' : 'border-[#4ade80]/35 text-[#86efac]'}`}>
          {hits ? <ShieldX size={14} stroke={1.6} aria-hidden /> : <ShieldCheck size={14} stroke={1.6} aria-hidden />}
          {hits ? t('camAi.sim.hits', { count: hits }) : t('camAi.sim.noHits')}
        </span>
      </div>

      {/* The timeline: one segment per tool, as long as it runs; the clampings as ticks under it. */}
      <div className="h-[76px] shrink-0 flex items-center gap-3 max-sm:gap-2 px-3 border-t border-[var(--border-subtle)] bg-[var(--bg-panel)]">
        <div className="flex items-center gap-1">
          {/* A phone keeps Play and the track (it was 15 px wide); the tool steps stay in the inspector's list (hunt C1-5). */}
          <button type="button" className={`${tool} max-sm:hidden`} aria-label={t('camAi.sim.prevTool')} title={t('camAi.sim.prevTool')} onClick={() => goRun(-1)}>
            <PrevTool size={16} />
          </button>
          <button type="button" onClick={playOn} aria-label={t(playing ? 'camAi.sim.pause' : 'camAi.sim.play')} title={`${t(playing ? 'camAi.sim.pause' : 'camAi.sim.play')}  Space`} className="no-glass w-9 h-9 grid place-items-center rounded-full bg-[var(--accent-primary)] text-white hover:brightness-110">
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <button type="button" className={`${tool} max-sm:hidden`} aria-label={t('camAi.sim.nextTool')} title={t('camAi.sim.nextTool')} onClick={() => goRun(1)}>
            <NextTool size={16} />
          </button>
        </div>
        <div className="relative flex-1 min-w-0 h-11">
          <div className="absolute inset-x-0 top-1.5 h-3.5 flex gap-px rounded-[4px] overflow-hidden cursor-pointer touch-none" onPointerDown={onTrackDown} onPointerMove={onTrackMove} role="presentation">
            {runs.map((r, i) => {
              const on = !selected || (r.setup === selected.setup && r.tool === selected.tool);
              return <span key={i} title={`${runLabel(r.setup, r.tool)} · ${clockText(r.seconds)}`} className="h-full hover:brightness-125" style={{ width: `${(r.seconds / totalSeconds) * 100}%`, background: colorOf(r.tool), opacity: on ? 1 : 0.45 }} />;
            })}
          </div>
          <span className="absolute top-0 w-0.5 h-[26px] rounded bg-white shadow-[0_0_0_2px_rgba(10,15,28,0.7)] pointer-events-none" style={{ left: `${(atSeconds / totalSeconds) * 100}%` }} aria-hidden />
          {(() => {
            // Each label only as wide as the room to its neighbour's (halfway where two face each other), cut with an
            // ellipsis and whole on hover: close clampings printed over each other (hunt A1-13, B1-15, C1-6).
            const ticks = setups.filter((s) => s.moves).map((s) => ({ s, at: tickAt(s), right: tickAt(s) > 50 }));
            return ticks.map(({ s, at, right }, i) => {
              const prev = ticks[i - 1];
              const next = ticks[i + 1];
              const room = right ? at - (prev ? (prev.right ? prev.at : (prev.at + at) / 2) : 0) : (next ? (next.right ? (at + next.at) / 2 : next.at) : 100) - at;
              return (
                <span key={s.index} title={stepLabel(s.index)} className={`absolute top-6 flex items-center gap-1 text-xs text-[var(--text-secondary)] whitespace-nowrap overflow-hidden ${right ? 'flex-row-reverse' : ''}`} style={{ ...(right ? { right: `${100 - at}%` } : { left: `${at}%` }), maxWidth: `${Math.max(0, room)}%` }}>
                  <span className="w-px h-2.5 shrink-0 bg-[var(--text-secondary)]" aria-hidden />
                  <span className="truncate min-w-0">{stepLabel(s.index)}</span>
                </span>
              );
            });
          })()}
          <input
            type="range"
            className="sr-only"
            min={0}
            max={total}
            value={step}
            onChange={(e) => {
              setPlaying(false);
              const n = Number(e.target.value);
              clock.current = n;
              setStep(n);
              tell(n);
            }}
            aria-label={t('camAi.sim.position')}
          />
        </div>
        <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums" title={t('camAi.sim.clockHelp')}>{clockText(clockSeconds)} / {clockText(path.totalSeconds)}</span>
        <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <span className="max-sm:sr-only">{t('camAi.sim.speed')}</span>
          <select className="aurora-input h-8 py-0 px-2 text-[13px]" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            {SPEEDS.map((v, i) => (
              <option key={v} value={i}>{v}×</option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

/** The tools whose paths hit the vise (jaws, stop, a holder) and those into a parallel, each counted once: not its points. */
export function hitTools(setups: SetupInfo[]): { vise: number; cales: number } {
  const vise = new Set<number | null>();
  const cales = new Set<number | null>();
  for (const s of setups)
    for (const c of s.collisions) {
      if (c.what === 'cale') cales.add(c.tool);
      else if (c.what !== 'spacer') vise.add(c.tool);
    }
  return { vise: vise.size, cales: cales.size };
}
