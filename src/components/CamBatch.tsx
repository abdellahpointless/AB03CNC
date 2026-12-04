import { memo, useEffect, useMemo, useRef, useState, type ComponentType, type DragEvent, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, Popover } from 'radix-ui';
import { IconAdjustmentsHorizontal as Adjust, IconArrowLeft as ArrowLeft, IconCheck as Check, IconDownload as Download, IconHistory as History, IconPlayerPlay as Play, IconPlus as Plus, IconStack2 as Stack, IconTrash as Trash, IconX as X } from '@tabler/icons-react';
import { useSync } from '../contexts/SyncContext';
import { api } from '../lib/api';
import { downloadBlob, todayStamp } from '../lib/download';
import { zipStore } from '../lib/zip';
import { brandMachine, coolantFor } from '../lib/cam/export';
import { CAM_MATERIALS, type CamMaterial } from '../lib/cam/tools';
import { PART_TYPES, type PartType } from '../lib/cam/partType';
import { alphaBox, batchNext, batchSlots, type BatchPhase } from '../lib/cam/batch';
import { MODEL_MAX_BYTES } from '../lib/modelLimits';
import { isLockedMachine, type MachineBrand } from '../regions';
import { currentRegion } from '../lib/instance';
import { fmtDate, fmtNumber as fmt } from '../i18n/format';
import { ReportDialog } from './CamReports';

/*
 * Batch programming (the owner, 2026-12-02, A088): as many parts as the operator uploads. Each is prepared in the page's
 * own workspace (its machine, material and part type; opened, its setups, shapes and stock as for one part) and marked
 * Done; Make programs the parts done (those selected, or all) as many at a time as the computer takes, the others queued.
 * Each made is checked in the same workspace and confirmed; the confirmed ones download (the parts then listed as made
 * by CAM AI), a rejected one says why and goes as a problem report with its file.
 * The list (you, 2026-12-04, design A): one row per part with its picture big enough to see, its settings as labels
 * (the missing ones in orange), the four steps as a bar and one button for its next step; Make and Download at the foot.
 */

type Model = { name: string; bytes: Uint8Array };
export type BatchPart = { brand: MachineBrand; material: CamMaterial | 'INOX' | 'OTHER' | ''; family: 'ALU' | 'POM' | 'FH'; partType: PartType | '' };
/** What a part's workspace still waits for (its status bar's next step). */
export type BatchNextStep = 'model' | 'partType' | 'setup1' | 'setup2' | 'stock' | 'material' | 'cooling' | 'clamp';
/** A part's workspace as it is now; out: its program confirmed (as the machine takes it, as made, its file's name). */
export type BatchStatus = { phase: BatchPhase; ready: boolean; next: BatchNextStep | null; pct: number; thumb?: string; minutes?: number; passed: boolean; error?: string; out: { code: string; made: string; fileName: string } | null };
/** What the batch asks of a part's workspace: made (false: it cannot be now), its program put away (its settings changed). */
export type BatchHandle = { make: () => boolean; dropMade: () => void };
export type BatchProps = {
  model: Model;
  part: BatchPart;
  /** soft: only what is not chosen yet (the part type read from the model). */
  onPart: (p: Partial<BatchPart>, soft?: boolean) => void;
  shown: boolean;
  onStatus: (s: BatchStatus) => void;
  onBack: () => void;
  onDone: () => void;
  onReject: (shot: Blob | null) => void;
  handle: Ref<BatchHandle>;
};
type WorkspaceProps = { onSend: (code: string, fileName: string, machine: string) => void; onExit: () => void; inBatch?: BatchProps };

/** marked: Done pressed; downloaded: the program last downloaded (as the machine takes it); rejected: why. */
type Item = { id: number; model: Model; part: BatchPart; mounted: boolean; marked: boolean; queued: boolean; kick: boolean; status: BatchStatus | null; rejected: string | null; downloaded: string | null };
type Shown = 'waiting' | 'reading' | 'failed' | 'pending' | 'ready' | 'queued' | 'building' | 'made' | 'issues' | 'confirmed' | 'downloaded' | 'rejected';
/** need: waits on the operator; ok: ready; work: being made; wait: waits its turn; done: checked; bad: failed or refused. */
type Tone = 'need' | 'ok' | 'work' | 'wait' | 'done' | 'bad';

const NEW_PART: BatchPart = { brand: 'HAAS', material: '', family: 'ALU', partType: '' };
const partName = (m: Model) => m.name.replace(/\.(pdf|stl|step|stp)$/i, '');
const nothing = () => {};
const shownOf = (it: Item): Shown => {
  const s = it.status;
  if (it.rejected !== null) return 'rejected';
  if (!it.mounted) return 'waiting';
  if (!s || s.phase === 'reading') return 'reading';
  if (s.phase === 'error') return 'failed';
  if (s.phase === 'busy') return 'building';
  if (it.queued || it.kick) return 'queued';
  if (s.phase === 'done') return s.out ? (s.out.code === it.downloaded ? 'downloaded' : 'confirmed') : s.passed ? 'made' : 'issues';
  return it.marked && s.ready ? 'ready' : 'pending';
};
/** The step a part is at (Prepare, Make, Check, Download; 4: all done) and how it stands there. */
const STEP: Record<Shown, number> = { waiting: 0, reading: 0, failed: 0, pending: 0, ready: 1, queued: 1, building: 1, made: 2, issues: 2, rejected: 2, confirmed: 3, downloaded: 4 };
const TONE: Record<Shown, Tone> = { waiting: 'wait', reading: 'wait', failed: 'bad', pending: 'need', ready: 'ok', queued: 'wait', building: 'work', made: 'need', issues: 'bad', rejected: 'bad', confirmed: 'done', downloaded: 'done' };
const SAY: Record<Tone, string> = {
  need: 'text-[var(--orange-text)]',
  ok: 'text-[var(--blue-text)]',
  work: 'text-[var(--blue-text)]',
  wait: 'text-[var(--text-secondary)]',
  done: 'text-[var(--green-text,#1fb257)]',
  bad: 'text-[#f87171]',
};
const BAR: Record<Tone, string> = {
  need: 'bg-[var(--orange-text)]',
  ok: 'bg-[var(--blue-text)]',
  work: 'bg-[var(--blue-text)]/30',
  wait: 'bg-[repeating-linear-gradient(90deg,rgba(111,156,240,0.45)_0_6px,rgba(111,156,240,0.15)_6px_12px)]',
  done: 'bg-[var(--green-text,#1fb257)]',
  bad: 'bg-[#f87171]',
};
const STEPS = ['prepare', 'make', 'check', 'download'] as const;
/** A picture given as a data URL (the part's thumbnail), as a file. */
const dataBlob = (url: string) => {
  const [head, b64] = url.split(',');
  return new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: head.slice(5, head.indexOf(';')) });
};
const btn = 'no-glass h-9 shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-2 px-3.5 rounded-[8px] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] hover:bg-[rgba(var(--ov),0.08)] disabled:opacity-40 disabled:hover:bg-transparent';
const primary = 'btn-primary h-9 px-4 text-[13px] font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap';
const chip = 'inline-flex items-center rounded-full border px-2.5 py-px text-xs';

/**
 * The panel the batch button grows into (and folds back into), drawn over everything for the moment of the move. Whole
 * window in size, moved and scaled only (you, 2026-12-04: it lagged): the graphics card draws it, so neither the page
 * nor the batch screen being built under it can stall the move.
 */
const EASE = 'cubic-bezier(.2,.8,.2,1)';
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const at = (r: { left: number; top: number; width: number; height: number }) => `translate(${r.left}px, ${r.top}px) scale(${r.width / innerWidth}, ${r.height / innerHeight})`;
function panel() {
  const m = document.createElement('div');
  m.setAttribute('aria-hidden', 'true');
  m.style.cssText = 'position:fixed;inset:0;z-index:950;pointer-events:none;transform-origin:0 0;will-change:transform,opacity;border:1px solid rgba(111,156,240,.35);background:radial-gradient(120% 90% at 50% 0%,rgba(59,111,212,.28),rgba(59,111,212,.06) 60%),var(--bg-page);opacity:0';
  document.body.appendChild(m);
  return m;
}
const gone = (m: HTMLElement) => () => m.remove();

/** Calls then() once `selector` is on the page (React draws it a frame or two after the state changes), or after 1 s. */
const whenShown = (selector: string, then: (el: Element | null) => void, frames = 60) => {
  const el = document.querySelector(selector);
  if (el || frames <= 0) then(el);
  else requestAnimationFrame(() => whenShown(selector, then, frames - 1));
};

/**
 * The batch button grows into the batch screen (you, 2026-12-04). The panel covers the window first, the batch screen
 * is built under it, and the panel fades only once that screen is there (it faded too early: the old page showed
 * through it, then the batch screen popped in, the lag you saw).
 */
export function growIn(from: Element | null, open: () => void) {
  if (!from || still()) return open();
  const r = from.getBoundingClientRect();
  const m = panel();
  m.animate(
    [
      { transform: at(r), opacity: 0 },
      { transform: at(r), opacity: 1, offset: 0.15 },
      { transform: 'none', opacity: 1 },
    ],
    { duration: 380, easing: EASE, fill: 'forwards' },
  ).finished.then(
    () => {
      open();
      whenShown('[data-batch-screen]', () => m.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, easing: 'ease-out', fill: 'forwards' }).finished.then(gone(m), gone(m)));
    },
    () => {
      m.remove();
      open();
    },
  );
}

/** Back: the batch screen folds into the batch button again (only fades where that button is not on the page). */
export function shrinkOut(close: () => void) {
  if (still()) return close();
  const m = panel();
  m.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out', fill: 'forwards' }).finished.then(
    () => {
      close();
      whenShown('[data-batch-tile]', (tile) => {
        const to = tile?.getBoundingClientRect();
        const end = to
          ? [{ transform: 'none', opacity: 1 }, { transform: at(to), opacity: 1, offset: 0.8 }, { transform: at(to), opacity: 0 }]
          : [{ opacity: 1 }, { opacity: 0 }];
        m.animate(end, { duration: to ? 460 : 220, easing: EASE, fill: 'forwards' }).finished.then(gone(m), gone(m));
      }, 20);
    },
    () => {
      m.remove();
      close();
    },
  );
}

/** Pictures cut to the part (their empty margin off, a little room kept), by the picture they were cut from. */
const trimmed = new Map<string, string>();
function useTrimmed(src: string | undefined) {
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!src || trimmed.has(src)) return;
    let live = true;
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext('2d', { willReadFrequently: true });
      let out = src;
      if (g) {
        g.drawImage(img, 0, 0);
        const b = alphaBox(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
        if (b) {
          const pad = Math.round(Math.max(b.x1 - b.x0, b.y1 - b.y0) * 0.06);
          const x = Math.max(0, b.x0 - pad);
          const y = Math.max(0, b.y0 - pad);
          const o = document.createElement('canvas');
          o.width = Math.min(c.width, b.x1 + 1 + pad) - x;
          o.height = Math.min(c.height, b.y1 + 1 + pad) - y;
          o.getContext('2d')?.drawImage(c, x, y, o.width, o.height, 0, 0, o.width, o.height);
          out = o.toDataURL('image/png');
        }
      }
      // A part's picture changes with its layout: the oldest go.
      if (trimmed.size >= 64) trimmed.delete(trimmed.keys().next().value!);
      trimmed.set(src, out);
      if (live) redraw((n) => n + 1);
    };
    img.src = src;
    return () => {
      live = false;
    };
  }, [src]);
  return src ? (trimmed.get(src) ?? src) : undefined;
}

/** The part's picture on a soft light, as big as its box allows; the state's words until it has one. */
function PartPicture({ src, alt, fallback }: { src?: string; alt: string; fallback: string }) {
  const pic = useTrimmed(src);
  return (
    <span className="block w-full h-full rounded-[10px] bg-[radial-gradient(circle_at_50%_45%,rgba(var(--ov),0.11),rgba(var(--ov),0.03)_70%)] p-2">
      {pic ? <img src={pic} alt={alt} className="block w-full h-full object-contain" /> : <span className="h-full grid place-items-center text-xs text-[var(--text-secondary)] text-center">{fallback}</span>}
    </span>
  );
}

export default function CamBatch({ Workspace, onClose }: { Workspace: ComponentType<WorkspaceProps>; onClose: () => void }) {
  const { t } = useTranslation(['cam', 'common']);
  const [items, setItems] = useState<Item[]>([]);
  const [view, setView] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<number>>(() => new Set());
  const [rejecting, setRejecting] = useState<{ id: number; shot: Blob | null } | null>(null);
  const [leaveAsk, setLeaveAsk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [approved, setApproved] = useState<{ part: string; by: string; at: number }[]>([]);
  const [peek, setPeek] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  const nextId = useRef(1);
  const fileRef = useRef<HTMLInputElement>(null);
  const handles = useRef(new Map<number, BatchHandle>());
  const slots = useMemo(() => batchSlots(navigator.hardwareConcurrency, (navigator as { deviceMemory?: number }).deviceMemory), []);

  const loadApproved = () => api<{ parts: { part: string; by: string; at: number }[] }>('/lab/made/approved').then((r) => setApproved(r.parts), () => {});
  useEffect(() => {
    void loadApproved();
  }, []);
  // Reload or closing the tab loses the batch: the browser asks first.
  const any = items.length > 0;
  useEffect(() => {
    if (!any) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [any]);

  const patch = (id: number, p: Partial<Item> | ((it: Item) => Partial<Item>)) => setItems((l) => l.map((it) => (it.id === id ? { ...it, ...(typeof p === 'function' ? p(it) : p) } : it)));
  const onPart = (id: number, p: Partial<BatchPart>, soft = false) =>
    patch(id, (it) => ({ part: { ...it.part, ...(soft ? Object.fromEntries(Object.entries(p).filter(([k]) => !it.part[k as keyof BatchPart])) : p) } }));

  // The next parts to read and to make, as slots free up (lib/cam/batch.ts).
  useEffect(() => {
    const { read, make } = batchNext(items.map((it) => ({ id: it.id, mounted: it.mounted, phase: it.status?.phase ?? null, queued: it.queued && it.rejected === null, kick: it.kick })), slots);
    if (!read.length && !make.length) return;
    const started = new Set(make.filter((id) => handles.current.get(id)?.make()));
    setItems((l) => l.map((it) => (read.includes(it.id) ? { ...it, mounted: true } : make.includes(it.id) ? { ...it, queued: false, kick: started.has(it.id) } : it)));
  }, [items, slots]);

  const add = async (files: FileList | null) => {
    setError(null);
    const list = [...(files ?? [])].filter((f) => /\.(step|stp|pdf|stl)$/i.test(f.name));
    const big = list.filter((f) => f.size > MODEL_MAX_BYTES);
    if (big.length) setError(t('camAi.batch.tooBig', { names: big.map((f) => f.name).join(', ') }));
    const read = await Promise.all(list.filter((f) => f.size <= MODEL_MAX_BYTES).map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
    setItems((l) => [...l, ...read.map((model): Item => ({ id: nextId.current++, model, part: NEW_PART, mounted: false, marked: false, queued: false, kick: false, status: null, rejected: null, downloaded: null }))]);
  };
  // Files dropped anywhere on the list, or on the empty screen's box.
  const dropProps = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setOver(true);
    },
    // Leaving for a child is not leaving.
    onDragLeave: (e: DragEvent) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(false);
      void add(e.dataTransfer.files);
    },
  };
  const remove = (id: number) => {
    setItems((l) => l.filter((it) => it.id !== id));
    setPicked((s) => new Set([...s].filter((x) => x !== id)));
    setView((v) => (v === id ? null : v));
  };
  // Opened before its turn to be read: read now.
  const open = (id: number) => {
    setPeek(null);
    patch(id, { mounted: true });
    setView(id);
  };
  // A part's settings changed from the list: a program made with the old ones is put away (Make makes it again).
  const change = (it: Item, p: Partial<BatchPart>) => {
    if (it.status?.phase === 'done') handles.current.get(it.id)?.dropMade();
    onPart(it.id, p);
  };

  // Make and Download act on the parts selected, or on every part they can (Download: those not downloaded yet).
  const startable = (it: Item) => it.rejected === null && it.marked && !it.queued && !it.kick && it.status?.phase === 'idle' && it.status.ready;
  const toStart = picked.size ? items.filter((it) => picked.has(it.id) && startable(it)) : items.filter(startable);
  const toDownload = items.filter((it) => it.rejected === null && !!it.status?.out && (picked.size ? picked.has(it.id) : it.status.out.code !== it.downloaded));
  const start = () => {
    const ids = new Set(toStart.map((it) => it.id));
    setItems((l) => l.map((it) => (ids.has(it.id) ? { ...it, queued: true } : it)));
  };
  const markMade = async (it: Item, made: string) => {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(made));
    const hash = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    try {
      await api('/lab/made', { body: { hash, via: 'approved', part: partName(it.model) } });
      void loadApproved();
    } catch {
      // Not listed as made: the part counts as not downloaded, so Download takes it again.
      patch(it.id, { downloaded: null });
      setError(t('camAi.batch.notMarked', { part: partName(it.model) }));
    }
  };
  const download = (list: Item[]) => {
    setError(null);
    const outs = list.filter((it) => it.rejected === null && it.status?.out).map((it) => ({ it, out: it.status!.out! }));
    if (!outs.length) return;
    // Several: together in one ZIP (you, 2026-12-03: one by one, the browser kept only the first; it may refuse every
    // download after the first from one click).
    if (outs.length === 1) downloadBlob(outs[0].out.fileName, new Blob([outs[0].out.code], { type: 'text/plain' }));
    else downloadBlob(t('camAi.batch.zipName', { date: todayStamp() }), zipStore(outs.map(({ out }) => ({ name: out.fileName, text: out.code }))));
    for (const { it, out } of outs) {
      patch(it.id, { downloaded: out.code });
      void markMade(it, out.made);
    }
  };
  const allPicked = items.length > 0 && items.every((it) => picked.has(it.id));
  const togglePick = (id: number) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  // Each part's workspace gets the same props while its part and whether it is shown stay: the hidden ones skip a render.
  const Shell = useMemo(() => memo(Workspace), [Workspace]);
  const propsCache = useRef(new Map<number, { it: Item; shown: boolean; props: BatchProps }>());
  const refs = useRef(new Map<number, (h: BatchHandle | null) => void>());
  const propsOf = (it: Item): BatchProps => {
    const shown = view === it.id;
    const was = propsCache.current.get(it.id);
    if (was && was.it === it && was.shown === shown) return was.props;
    let ref = refs.current.get(it.id);
    if (!ref) {
      ref = (h) => {
        if (h) handles.current.set(it.id, h);
        else handles.current.delete(it.id);
      };
      refs.current.set(it.id, ref);
    }
    const props: BatchProps = {
      model: it.model,
      part: it.part,
      onPart: (p, soft) => onPart(it.id, p, soft),
      shown,
      // Any word from it: a part just started is counted by what it says from then on.
      onStatus: (s) => patch(it.id, { status: s, kick: false }),
      onBack: () => setView(null),
      onDone: () => {
        patch(it.id, { marked: true });
        setView(null);
      },
      onReject: (shot) => setRejecting({ id: it.id, shot }),
      handle: ref,
    };
    propsCache.current.set(it.id, { it, shown, props });
    return props;
  };
  const rejected = rejecting && items.find((it) => it.id === rejecting.id);

  // How each part stands: its step, its words, and the one button for what comes next.
  const lookOf = (it: Item) => {
    const s = it.status;
    const st = shownOf(it);
    const broke = (st === 'pending' || st === 'ready') && !!s?.error;
    const tone: Tone = broke ? 'bad' : TONE[st];
    const timed = s?.minutes !== undefined && STEP[st] >= 2 && st !== 'rejected' ? ` · ${t('camAi.batch.minutes', { min: fmt(s.minutes, 1) })}` : '';
    const say =
      broke || st === 'failed'
        ? (s?.error ?? t('camAi.batch.state.failed'))
        : st === 'pending'
          ? s?.next
            ? t(`camAi.ws.next.${s.next}`)
            : t('camAi.batch.pressDone')
          : st === 'building'
            ? t('camAi.batch.makingPct', { pct: s?.pct ?? 0 })
            : st === 'queued'
              ? t('camAi.batch.queuedSlot', { count: slots })
              : st === 'rejected'
                ? t('camAi.batch.rejectedWhy', { why: it.rejected })
                : `${t(`camAi.batch.state.${st}`)}${timed}`;
    const act =
      st === 'pending'
        ? { label: t('camAi.batch.prepare'), cls: primary, run: () => open(it.id) }
        : st === 'made' || st === 'issues'
          ? { label: t('camAi.batch.check'), cls: primary, run: () => open(it.id) }
          : st === 'confirmed' || st === 'downloaded'
            ? { label: t('camAi.batch.downloadOne'), cls: `${btn} border-[var(--green-text,#1fb257)]/50`, run: () => download([it]), icon: true }
            : { label: t(st === 'rejected' ? 'camAi.batch.check' : 'camAi.batch.watch'), cls: btn, run: () => open(it.id) };
    return { st, tone, say, act, step: STEP[st] };
  };
  const looks = new Map(items.map((it) => [it.id, lookOf(it)]));
  // Waiting on the operator: to prepare, to check, or failed (a rejected part is done with).
  const needYou = items.filter((it) => { const l = looks.get(it.id)!; return l.tone === 'need' || (l.tone === 'bad' && l.st !== 'rejected'); }).length;
  const peeked = peek !== null ? items.find((it) => it.id === peek) : undefined;
  const steps = (
    <span className="grid grid-cols-4 gap-1">
      {STEPS.map((k) => (
        <span key={k}>{t(`camAi.batch.steps.${k}`)}</span>
      ))}
    </span>
  );
  const rowGrid = 'grid-cols-[auto_auto_minmax(0,1fr)] md:grid-cols-[20px_184px_minmax(0,1fr)_minmax(220px,300px)_136px]';

  return (
    <div data-batch-screen className="fixed inset-0 z-[900] flex flex-col bg-[var(--bg-page)] text-[var(--text-primary)]">
      {view === null && (
        <>
          <header className="h-14 shrink-0 flex items-center gap-2.5 px-3 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)]">
            <button type="button" className="no-glass w-9 h-9 grid place-items-center rounded-[8px] hover:bg-[rgba(var(--ov),0.08)]" onClick={() => (any ? setLeaveAsk(true) : onClose())} aria-label={t('camAi.batch.back')} title={t('camAi.batch.back')}>
              <ArrowLeft size={18} stroke={1.8} aria-hidden />
            </button>
            <span className="w-8 h-8 grid place-items-center rounded-[8px] bg-[var(--blue-500)]/15 text-[var(--blue-text)]" aria-hidden>
              <Stack size={18} stroke={1.7} />
            </span>
            <h2 className="text-base font-semibold mr-auto truncate">{t('camAi.batch.title')}</h2>
            <input ref={fileRef} type="file" multiple accept=".step,.stp,.pdf,.stl" className="hidden" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
            {approved.length > 0 && (
              <Popover.Root>
                <Popover.Trigger asChild>
                  <button type="button" className={`${btn} border-transparent text-[var(--text-secondary)]`}>
                    <History size={16} stroke={1.6} aria-hidden />
                    <span className="max-sm:sr-only">{t('camAi.batch.madeBefore')}</span>
                    <span className="rounded-full bg-[rgba(var(--ov),0.08)] px-2 text-xs text-[var(--text-primary)]">{approved.length}</span>
                  </button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content align="end" sideOffset={6} className="cam-pop z-[1000] w-[22rem] max-w-[calc(100vw-1rem)] max-h-[60vh] overflow-y-auto p-3 space-y-2">
                    <p className="text-[13px] font-semibold">{t('camAi.batch.made')}</p>
                    <ul className="text-xs space-y-1.5">
                      {approved.slice(0, 50).map((p, i) => (
                        <li key={`${p.part}-${p.at}-${i}`} className="flex flex-wrap gap-x-2">
                          <span className="font-semibold">{p.part}</span>
                          <span className="text-[var(--text-secondary)]">{t('camAi.batch.madeRow', { by: p.by, at: fmtDate(p.at) })}</span>
                        </li>
                      ))}
                    </ul>
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
            )}
            {any && (
              <button type="button" className={btn} onClick={() => fileRef.current?.click()}>
                <Plus size={16} stroke={1.7} aria-hidden /> <span className="max-sm:sr-only">{t('camAi.batch.add')}</span>
              </button>
            )}
          </header>
          {error && <p className="badge-danger text-xs py-1.5 px-3 m-3 mb-0" role="alert">{error}</p>}
          {!any ? (
            <main className="view-enter flex-1 min-h-0 overflow-y-auto grid place-items-center p-4">
              <div
                {...dropProps}
                className={`w-full max-w-3xl rounded-[20px] border-2 border-dashed px-6 pt-10 pb-8 flex flex-col items-center gap-2.5 text-center bg-[radial-gradient(80%_70%_at_50%_0%,rgba(59,111,212,0.12),transparent_70%)] transition-colors ${over ? 'border-[var(--blue-text)]' : 'border-[var(--blue-500)]/35'}`}
              >
                <Stack size={40} stroke={1.5} className="text-[var(--blue-text)]" aria-hidden />
                <h3 className="text-xl font-semibold">{t('camAi.batch.dropTitle')}</h3>
                <p className="text-sm text-[var(--text-secondary)]">{t('camAi.batch.dropText')}</p>
                <button type="button" className={`${primary} h-11 px-5 text-sm mt-2`} onClick={() => fileRef.current?.click()}>
                  <Plus size={16} stroke={1.8} aria-hidden /> {t('camAi.batch.choose')}
                </button>
                <ol className="mt-6 w-full grid grid-cols-2 sm:grid-cols-4 gap-4 text-[13px] text-[var(--text-secondary)]">
                  {(['how1', 'how2', 'how3', 'how4'] as const).map((k, i) => (
                    <li key={k} className="flex flex-col items-center gap-1.5">
                      <span className="w-7 h-7 grid place-items-center rounded-full bg-[rgba(var(--ov),0.07)] text-xs font-bold text-[var(--text-primary)]">{i + 1}</span>
                      {t(`camAi.batch.${k}`)}
                    </li>
                  ))}
                </ol>
              </div>
            </main>
          ) : (
            <>
              <main {...dropProps} className={`view-enter flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 ${over ? 'outline-2 outline-dashed outline-[var(--blue-text)] -outline-offset-8' : ''}`}>
                <div className={`hidden md:grid ${rowGrid} gap-x-4 items-center px-3 pb-2 text-xs text-[var(--text-secondary)]`}>
                  <input type="checkbox" className="w-4 h-4 accent-[var(--blue-500)]" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(items.map((it) => it.id)))} aria-label={t('camAi.batch.selectAll')} title={t('camAi.batch.selectAll')} />
                  <span />
                  <span>{t('camAi.batch.part')}</span>
                  {steps}
                  <span />
                </div>
                <ul className="space-y-2">
                  {items.map((it) => {
                    const s = it.status;
                    const { st, tone, say, act, step } = looks.get(it.id)!;
                    const name = partName(it.model);
                    const mark = picked.has(it.id) ? 'border-[var(--blue-500)]/70' : tone === 'need' ? 'border-[var(--orange-text)]/40 shadow-[inset_3px_0_0_var(--orange-text)]' : 'border-[var(--border-subtle)]';
                    return (
                      <li key={it.id} className={`grid ${rowGrid} gap-x-4 gap-y-2.5 items-center p-3 rounded-[12px] border bg-[var(--bg-card)] ${mark}`}>
                        <input type="checkbox" className="w-4 h-4 accent-[var(--blue-500)]" checked={picked.has(it.id)} onChange={() => togglePick(it.id)} aria-label={t('camAi.batch.select', { part: name })} />
                        <button type="button" className="no-glass block w-28 h-24 md:w-[184px] md:h-[132px] rounded-[10px] hover:ring-2 hover:ring-[var(--blue-500)]/50 focus-visible:ring-2" onClick={() => setPeek(it.id)} aria-label={t('camAi.batch.peek', { part: name })} title={t('camAi.batch.peek', { part: name })}>
                          <PartPicture src={s?.thumb} alt="" fallback={t(`camAi.batch.state.${st}`)} />
                        </button>
                        <div className="min-w-0 space-y-2">
                          <p className="truncate text-[15px] font-semibold" title={it.model.name}>{name}</p>
                          <PartMenu it={it} busy={s?.phase === 'busy' || it.queued || it.kick} onChange={(p) => change(it, p)} onRemove={() => remove(it.id)} onUnreject={() => patch(it.id, { rejected: null })} onReject={STEP[st] >= 2 && it.rejected === null ? () => setRejecting({ id: it.id, shot: s?.thumb ? dataBlob(s.thumb) : null }) : undefined} />
                        </div>
                        <div className="col-span-3 md:col-span-1 space-y-2 min-w-0">
                          <div className="grid grid-cols-4 gap-1" role="img" aria-label={t('camAi.batch.stepOf', { n: Math.min(step + 1, 4), step: t(`camAi.batch.steps.${STEPS[Math.min(step, 3)]}`) })}>
                            {STEPS.map((k, i) => (
                              <span key={k} className={`relative h-1.5 rounded-full overflow-hidden ${i < step ? BAR.done : i === step ? BAR[tone] : 'bg-[rgba(var(--ov),0.08)]'}`}>
                                {i === step && st === 'building' && <span className="absolute inset-y-0 left-0 bg-[var(--blue-text)] transition-[width]" style={{ width: `${s?.pct ?? 0}%` }} />}
                              </span>
                            ))}
                          </div>
                          <p className={`text-[13px] leading-snug line-clamp-2 break-words ${SAY[tone]}`} title={say} role={tone === 'bad' ? 'alert' : undefined}>{say}</p>
                        </div>
                        <button type="button" className={`${act.cls} col-span-3 md:col-span-1 w-full`} onClick={act.run}>
                          {act.icon && <Download size={16} stroke={1.7} aria-hidden />} {act.label}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </main>
              <footer className="shrink-0 flex flex-wrap items-center gap-2 px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-panel)]">
                <p className="mr-auto text-[13px] text-[var(--text-secondary)]" role="status">
                  {t('camAi.batch.parts', { count: items.length })}
                  {needYou > 0 && (
                    <>
                      {' · '}
                      <span className="font-semibold text-[var(--orange-text)]">{t('camAi.batch.needYou', { count: needYou })}</span>
                    </>
                  )}
                </p>
                <button type="button" className={btn} onClick={() => download(toDownload)} disabled={!toDownload.length} title={t('camAi.batch.downloadHint')}>
                  <Download size={16} stroke={1.6} aria-hidden /> {t('camAi.batch.download', { count: toDownload.length })}
                </button>
                <button type="button" className={`${primary} h-10 px-5 text-sm`} onClick={start} disabled={!toStart.length} title={t('camAi.batch.startHint', { slots })}>
                  <Play size={16} stroke={1.8} aria-hidden /> {t('camAi.batch.make', { count: toStart.length })}
                </button>
              </footer>
            </>
          )}
        </>
      )}
      {items.filter((it) => it.mounted).map((it) => (
        <Shell key={it.id} onSend={nothing} onExit={nothing} inBatch={propsOf(it)} />
      ))}
      {/* The part big (you, 2026-12-04: "make sure the user can see the part well"), with its next step at hand. */}
      <Dialog.Root open={!!peeked} onOpenChange={(o) => !o && setPeek(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[1000] bg-black/55 backdrop-blur-[2px]" />
          {peeked && (
            <Dialog.Content className="glass-modal fixed z-[1001] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[40rem] max-w-[calc(100vw-2rem)] max-h-[92vh] overflow-y-auto p-5 space-y-4">
              <div className="flex items-start gap-3">
                <div className="min-w-0 mr-auto">
                  <Dialog.Title className="text-base font-semibold truncate">{partName(peeked.model)}</Dialog.Title>
                  <Dialog.Description className={`text-[13px] ${SAY[looks.get(peeked.id)!.tone]}`}>{looks.get(peeked.id)!.say}</Dialog.Description>
                </div>
                <Dialog.Close asChild>
                  <button type="button" className="no-glass w-9 h-9 grid place-items-center rounded-[8px] hover:bg-[rgba(var(--ov),0.08)]" aria-label={t('camAi.batch.close')}>
                    <X size={18} stroke={1.8} aria-hidden />
                  </button>
                </Dialog.Close>
              </div>
              <div className="w-full aspect-[4/3]">
                <PartPicture src={peeked.status?.thumb} alt={partName(peeked.model)} fallback={t(`camAi.batch.state.${looks.get(peeked.id)!.st}`)} />
              </div>
              <div className="flex justify-end">
                <button type="button" className={looks.get(peeked.id)!.act.cls} onClick={looks.get(peeked.id)!.act.run}>
                  {looks.get(peeked.id)!.act.label}
                </button>
              </div>
            </Dialog.Content>
          )}
        </Dialog.Portal>
      </Dialog.Root>
      {rejecting && rejected && (
        <ReportDialog
          part={partName(rejected.model)}
          file={{ name: rejected.model.name, bytes: rejected.model.bytes }}
          shot={rejecting.shot}
          onClose={() => setRejecting(null)}
          reject={{
            onSent: (why) => {
              patch(rejected.id, { rejected: why, queued: false });
              setView((v) => (v === rejected.id ? null : v));
            },
          }}
        />
      )}
      <Dialog.Root open={leaveAsk} onOpenChange={setLeaveAsk}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[1000] bg-black/45 backdrop-blur-[2px]" />
          <Dialog.Content className="glass-modal fixed z-[1001] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[26rem] max-w-[calc(100vw-2rem)] p-5 space-y-4">
            <Dialog.Title className="text-sm font-semibold text-[var(--text-primary)]">{t('camAi.batch.leaveTitle')}</Dialog.Title>
            <Dialog.Description className="text-xs text-[var(--text-secondary)]">{t('camAi.batch.leaveText')}</Dialog.Description>
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <button type="button" className="btn-secondary text-xs min-h-11 px-4">{t('camAi.batch.stay')}</button>
              </Dialog.Close>
              <button type="button" className="btn-primary text-xs min-h-11 px-4" onClick={onClose}>{t('camAi.batch.leave')}</button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

/**
 * A part's settings, shown as labels that open them: its machine, material (its coolant with it) and part type (the ones
 * not chosen yet in orange); taken out of the batch; rejected once made, or its rejection undone.
 */
function PartMenu({ it, busy, onChange, onRemove, onUnreject, onReject }: { it: Item; busy: boolean; onChange: (p: Partial<BatchPart>) => void; onRemove: () => void; onUnreject: () => void; onReject?: () => void }) {
  const { t } = useTranslation('cam');
  const { toolMachines: all } = useSync();
  const fleet = useMemo(() => all.filter((m) => !isLockedMachine(m)), [all]);
  const { brand, material, family, partType } = it.part;
  const templatesFor: CamMaterial | null = material === 'INOX' || material === '' ? null : material === 'OTHER' ? family : material;
  const cooling = templatesFor ? coolantFor(templatesFor) : null;
  const refused = !!cooling && !brandMachine(brand, cooling, fleet, currentRegion().id);
  const name = partName(it.model);
  const select = 'aurora-input w-full h-8 py-0 text-xs cursor-pointer';
  const has = `${chip} border-[var(--border-subtle)] text-[var(--text-primary)] bg-[rgba(var(--ov),0.03)]`;
  const missing = `${chip} border-dashed border-[var(--orange-text)]/70 text-[var(--orange-text)]`;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" className="no-glass -m-1 p-1 rounded-[8px] flex flex-wrap items-center gap-1.5 text-left hover:bg-[rgba(var(--ov),0.06)]" title={t('camAi.batch.settings', { part: name })}>
          <span className="sr-only">{t('camAi.batch.settings', { part: name })}:</span>
          <span className={has}>{brand}</span>
          <span className={material ? has : missing}>{material === 'OTHER' ? family : material === 'INOX' ? t('camAi.inox') : material || t('camAi.batch.missMaterial')}</span>
          <span className={partType ? has : missing}>{partType ? t(`camAi.part.types.${partType}`) : t('camAi.batch.missType')}</span>
          <Adjust size={15} stroke={1.6} className="text-[var(--text-secondary)]" aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} className="cam-pop z-[1000] w-72 p-3 space-y-2.5">
          <p className="text-[13px] font-semibold truncate">{name}</p>
          <label className="block space-y-1">
            <span className="section-label block">{t('camAi.machine')}</span>
            <select className={select} value={brand} onChange={(e) => onChange({ brand: e.target.value as MachineBrand })} disabled={busy}>
              {(['HAAS', 'FANUC'] as const).map((b) => (
                <option key={b} value={b} className="bg-[var(--bg-panel)]">{b}</option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="section-label block">{t('camAi.material')}</span>
            <select className={select} value={material} onChange={(e) => onChange({ material: e.target.value as BatchPart['material'] })} disabled={busy}>
              <option value="" disabled className="bg-[var(--bg-panel)]">{t('camAi.part.choose')}</option>
              {CAM_MATERIALS.map((m) => (
                <option key={m} value={m} className="bg-[var(--bg-panel)]">{m}</option>
              ))}
              <option value="INOX" className="bg-[var(--bg-panel)]">{t('camAi.inox')}</option>
              <option value="OTHER" className="bg-[var(--bg-panel)]">{t('camAi.otherMaterial')}</option>
            </select>
          </label>
          {material === 'INOX' && (
            <div className="space-y-2 rounded-[var(--radius-md)] border border-[#f5b942]/40 bg-[#f5b942]/8 p-2" role="alert">
              <p className="text-xs">{t('camAi.inoxAsk')}</p>
              <button type="button" onClick={() => onChange({ material: 'MS' })} className="btn-primary text-xs min-h-8 px-3" disabled={busy}>{t('camAi.useMs')}</button>
            </div>
          )}
          {material === 'OTHER' && (
            <label className="block space-y-1">
              <span className="section-label block">{t('camAi.family')}</span>
              <select className={select} value={family} onChange={(e) => onChange({ family: e.target.value as BatchPart['family'] })} disabled={busy}>
                {(['ALU', 'POM', 'FH'] as const).map((f) => (
                  <option key={f} value={f} className="bg-[var(--bg-panel)]">{t(`camAi.families.${f}`)}</option>
                ))}
              </select>
            </label>
          )}
          {cooling && <p className="text-xs text-[var(--text-secondary)]">{t(cooling === 'air' ? 'camAi.coolantAir' : 'camAi.coolantLubricant')}</p>}
          {refused && <p className="text-xs text-[var(--orange-text)]" role="alert">{t('camAi.fanucNoAir')}</p>}
          <label className="block space-y-1">
            <span className="section-label block">{t('camAi.part.type')}</span>
            <select className={select} value={partType} onChange={(e) => onChange({ partType: e.target.value as PartType })} disabled={busy}>
              <option value="" disabled className="bg-[var(--bg-panel)]">{t('camAi.part.choose')}</option>
              {PART_TYPES.map((p) => (
                <option key={p} value={p} className="bg-[var(--bg-panel)]">{t(`camAi.part.types.${p}`)}</option>
              ))}
            </select>
          </label>
          {busy ? <p className="text-xs text-[var(--text-secondary)]">{t('camAi.batch.busyNote')}</p> : it.status?.phase === 'done' && <p className="text-xs text-[var(--text-secondary)]">{t('camAi.batch.madeNote')}</p>}
          <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border-subtle)]">
            {onReject && (
              <Popover.Close asChild>
                <button type="button" className={btn} onClick={onReject}>
                  <X size={15} stroke={1.8} aria-hidden /> {t('camAi.batch.reject')}
                </button>
              </Popover.Close>
            )}
            {it.rejected !== null && (
              <Popover.Close asChild>
                <button type="button" className={btn} onClick={onUnreject}>
                  <Check size={15} stroke={1.8} aria-hidden /> {t('camAi.batch.unreject')}
                </button>
              </Popover.Close>
            )}
            <Popover.Close asChild>
              <button type="button" className={btn} onClick={onRemove}>
                <Trash size={15} stroke={1.6} aria-hidden /> {t('camAi.batch.remove')}
              </button>
            </Popover.Close>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
