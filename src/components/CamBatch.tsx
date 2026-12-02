import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconArrowLeft as ArrowLeft, IconCheck as Check, IconDownload as Download, IconEye as Eye, IconPlayerPlay as Play, IconSquare as Square, IconUpload as Upload, IconX as X } from '@tabler/icons-react';
import { useAuth } from '../contexts/AuthContext';
import { useSync } from '../contexts/SyncContext';
import { api } from '../lib/api';
import { downloadBlob } from '../lib/download';
import { speedsFor } from '../lib/toolpath';
import { DEFAULT_LIMITS } from '../lib/cam/limits';
import { brandMachine, coolantFor, forMachine, safeFileName } from '../lib/cam/export';
import { CAM_MATERIALS, type CamMaterial } from '../lib/cam/tools';
import { PART_TYPES, type PartType } from '../lib/cam/partType';
import { liveStep, NO_LIVE, type Live } from '../lib/cam/live';
import { renderViews } from '../lib/cam/thumbs';
import { MODEL_MAX_BYTES } from '../lib/modelLimits';
import { isLockedMachine, type MachineBrand } from '../regions';
import { currentRegion } from '../lib/instance';
import { fmtDate } from '../i18n/format';
import type { CamMessage, CamRequest, CamSummary } from '../lib/cam/cam.worker';
import type { Mat3 } from '../lib/orient';
import type { Tool } from '../types';
import { passed, badToolNumber } from './CamAiResult';
import { loadToolDb } from './CamToolDb';
import CamOpened from './CamOpened';

const CamPartView = lazy(() => import('./CamPartView'));

/*
 * Batch programming (the owner, 2026-12-02, A088): many parts at once, as many planned side by side as the computer takes,
 * each in its own tile as it is built. A finished one opens while the others go on; approved, its G-code downloads and the
 * part is listed as made (worker/routes/lab.ts). Each part the page's own way: the best layout that fits, the raw block
 * +4/+4/+7, HAAS or FANUC and the material (A089), the shop's standard tools.
 */

type Model = { name: string; bytes: Uint8Array };
type Job = {
  id: number;
  model: Model;
  /** The name typed for its file (empty: the part's name). */
  typed: string;
  state: 'waiting' | 'reading' | 'building' | 'done' | 'failed' | 'approved';
  error?: string;
  view?: { tris: Float32Array; R: Mat3; raw: number[]; thumb?: string };
  live: Live;
  pct: number;
  result?: CamSummary;
};

const AUTO_EXCESS = [4, 4, 7];
const NO_TOOLS: Tool[] = [];
/** Excess along the vise's X, Y, Z back on the model's own axes (as the page). */
const toModelAxes = (R: Mat3, v: number[]) => [0, 1, 2].map((k) => v[[0, 1, 2].find((j) => R[j * 3 + k] !== 0)!]);
const partName = (m: Model) => m.name.replace(/\.(pdf|stl|step|stp)$/i, '');
const fileOf = (j: Job) => safeFileName(j.typed) ?? `${partName(j.model)}.nc`;

/** How many at once: the cores less one, one under 8 GB of memory, else 3 at most (each plan takes 1-2 GB). */
export function batchSlots(cores: number | undefined, memoryGb: number | undefined): number {
  return Math.max(1, Math.min((memoryGb ?? 8) < 8 ? 1 : 3, (cores || 2) - 1));
}

export default function CamBatch({ settings, onSend, onClose }: { settings: { jawGap: number; sideStock: number; fast: boolean }; onSend: (code: string, fileName: string, machine: string) => void; onClose: () => void }) {
  const { t } = useTranslation(['cam', 'common']);
  const { user } = useAuth();
  const { toolMachines: all } = useSync();
  const fleet = useMemo(() => all.filter((m) => !isLockedMachine(m)), [all]);
  const [brand, setBrand] = useState<MachineBrand>('HAAS');
  const [material, setMaterial] = useState<CamMaterial | ''>('');
  const [partType, setPartType] = useState<PartType | ''>('');
  const cooling = material ? coolantFor(material) : null;
  const machine = useMemo(() => (cooling ? brandMachine(brand, cooling, fleet, currentRegion().id) : null), [brand, cooling, fleet]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [running, setRunning] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [approved, setApproved] = useState<{ part: string; by: string; at: number }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const workers = useRef(new Map<number, Worker>());
  const nextId = useRef(1);
  const slots = batchSlots(navigator.hardwareConcurrency, (navigator as { deviceMemory?: number }).deviceMemory);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadApproved = () => api<{ parts: { part: string; by: string; at: number }[] }>('/lab/made/approved').then((r) => setApproved(r.parts), () => {});
  useEffect(() => {
    void loadApproved();
    const ws = workers.current;
    return () => ws.forEach((w) => w.terminate());
  }, []);

  const patch = (id: number, p: Partial<Job> | ((j: Job) => Partial<Job>)) => setJobs((l) => l.map((j) => (j.id === id ? { ...j, ...(typeof p === 'function' ? p(j) : p) } : j)));
  const finish = (id: number, p: Partial<Job>) => {
    workers.current.get(id)?.terminate();
    workers.current.delete(id);
    patch(id, p);
  };

  /** One part: read, laid the best way that fits, planned; its tile follows every step. */
  const start = (job: Job, db: Awaited<ReturnType<typeof loadToolDb>>) => {
    if (!machine || !material) return;
    const w = new Worker(new URL('../lib/cam/cam.worker.ts', import.meta.url), { type: 'module' });
    workers.current.set(job.id, w);
    patch(job.id, { state: 'reading' });
    w.onerror = () => finish(job.id, { state: 'failed', error: t('camAi.failed') });
    w.onmessage = (e: MessageEvent<CamMessage>) => {
      const m = e.data;
      if (m.type === 'prepared') {
        const layout = m.layouts.find((l) => l.fits) ?? m.layouts[0];
        const type = m.partType ?? partType;
        if (!layout || !layout.fits || !type) return finish(job.id, { state: 'failed', error: t(!type ? 'camAi.batch.needType' : 'camAi.batch.noFit') });
        const raw = toModelAxes(layout.R, AUTO_EXCESS).map((v, k) => m.size[k] + v) as [number, number, number];
        const thumb = renderViews(m.tris, [layout.R], 168, document.documentElement.classList.contains('dark'))[0];
        patch(job.id, { state: 'building', view: { tris: m.tris, R: layout.R, raw, thumb } });
        const speeds = speedsFor(machine.brand);
        const request: CamRequest = {
          model: { name: job.model.name, bytes: job.model.bytes.slice() },
          material,
          tools: NO_TOOLS,
          brand: machine.brand,
          coolant: cooling === 'air' ? 'air' : 'flood',
          name: partName(job.model).slice(0, 40),
          author: user?.username,
          raw,
          partType: type,
          orient: { side: layout.side, spin: layout.spin },
          sideStock: settings.sideStock || undefined,
          jawGap: settings.jawGap,
          toolDb: db.db,
          fast: settings.fast || undefined,
          limits: { maxRpm: machine.maxRpm ?? DEFAULT_LIMITS.maxRpm, maxFeed: machine.maxFeed ?? DEFAULT_LIMITS.maxFeed },
          speeds: { rapid: machine.rapid ?? speeds.rapid, toolChange: machine.toolChange ?? speeds.toolChange },
        };
        w.postMessage(request);
        return;
      }
      if (m.type === 'live')
        return patch(job.id, (j) => {
          const live = liveStep(j.live, m.e);
          return { live, pct: live.pct };
        });
      // The hold suggestion's sides: no helpers here, the worker plans them itself, in turn.
      if (m.type === 'tries') return w.postMessage({ type: 'tried', good: m.tries.map(() => null) });
      if (m.type === 'done') return finish(job.id, { state: 'done', result: m.result, pct: 100 });
      if (m.type === 'error') return finish(job.id, { state: 'failed', error: m.error === 'thinBlank' ? t('camAi.stock.thinRefused') : m.error === 'failed' ? t('camAi.failed') : t(`camAi.modelErrors.${m.error}`) });
    };
    w.postMessage({ type: 'prepare', model: { name: job.model.name, bytes: job.model.bytes.slice() } });
  };

  // The next waiting parts, as slots free up.
  const db = useRef<Awaited<ReturnType<typeof loadToolDb>> | null>(null);
  useEffect(() => {
    if (!running || !db.current) return;
    const busy = jobs.filter((j) => j.state === 'reading' || j.state === 'building').length;
    const waiting = jobs.filter((j) => j.state === 'waiting' && !workers.current.has(j.id));
    for (const j of waiting.slice(0, Math.max(0, slots - busy))) start(j, db.current);
    if (!busy && !waiting.length) setRunning(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs, running]);

  const run = async () => {
    setError(null);
    try {
      db.current = await loadToolDb();
      setRunning(true);
    } catch {
      setError(t('camAi.db.loadFailed'));
    }
  };
  const stop = () => {
    setRunning(false);
    workers.current.forEach((w, id) => {
      w.terminate();
      patch(id, { state: 'waiting', live: NO_LIVE, pct: 0 });
    });
    workers.current.clear();
  };
  const add = async (files: FileList | null) => {
    const list = [...(files ?? [])].filter((f) => /\.(step|stp|pdf|stl)$/i.test(f.name));
    const big = list.filter((f) => f.size > MODEL_MAX_BYTES);
    if (big.length) setError(t('camAi.batch.tooBig', { names: big.map((f) => f.name).join(', ') }));
    const read = await Promise.all(list.filter((f) => f.size <= MODEL_MAX_BYTES).map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
    setJobs((l) => [...l, ...read.map((model): Job => ({ id: nextId.current++, model, typed: '', state: 'waiting', live: NO_LIVE, pct: 0 }))]);
  };
  const approve = async (j: Job) => {
    if (!j.result || !machine || !material) return;
    const name = fileOf(j);
    downloadBlob(name, new Blob([forMachine(j.result.code, machine.engine, name, material)], { type: 'text/plain' }));
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(j.result.code));
    const hash = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    try {
      await api('/lab/made', { body: { hash, via: 'approved', part: partName(j.model) } });
      patch(j.id, { state: 'approved' });
      void loadApproved();
    } catch {
      setError(t('camAi.batch.notMarked', { part: partName(j.model) }));
    }
  };
  const remove = (id: number) => {
    workers.current.get(id)?.terminate();
    workers.current.delete(id);
    setJobs((l) => l.filter((j) => j.id !== id));
  };

  const opened = jobs.find((j) => j.id === open);
  const settingsLocked = running || jobs.some((j) => j.state !== 'waiting');
  const canRun = !!machine && !!material && !!partType && jobs.some((j) => j.state === 'waiting');

  return (
    <div className="fixed inset-0 z-[900] flex flex-col bg-[var(--bg-page)] text-[var(--text-primary)]">
      <header className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-[var(--border-subtle)]">
        <button type="button" className="no-glass w-8 h-8 grid place-items-center rounded-[8px] hover:bg-[rgba(var(--ov),0.08)]" onClick={() => { stop(); onClose(); }} aria-label={t('camAi.batch.back')} title={t('camAi.batch.back')}>
          <ArrowLeft size={18} stroke={1.8} aria-hidden />
        </button>
        <h2 className="text-sm font-semibold mr-2">{t('camAi.batch.title')}</h2>
        <label className="flex items-center gap-1.5 text-xs">
          <span className="text-[var(--text-secondary)]">{t('camAi.machine')}</span>
          <select className="aurora-input h-8 py-0 text-xs" value={brand} onChange={(e) => setBrand(e.target.value as MachineBrand)} disabled={settingsLocked}>
            {(['HAAS', 'FANUC'] as const).map((b) => <option key={b} value={b} className="bg-[var(--bg-panel)]">{b}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs">
          <span className="text-[var(--text-secondary)]">{t('camAi.material')}</span>
          <select className="aurora-input h-8 py-0 text-xs" value={material} onChange={(e) => setMaterial(e.target.value as CamMaterial)} disabled={settingsLocked}>
            <option value="" disabled className="bg-[var(--bg-panel)]">{t('camAi.part.choose')}</option>
            {CAM_MATERIALS.map((m) => <option key={m} value={m} className="bg-[var(--bg-panel)]">{m}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs">
          <span className="text-[var(--text-secondary)]">{t('camAi.part.type')}</span>
          <select className="aurora-input h-8 py-0 text-xs" value={partType} onChange={(e) => setPartType(e.target.value as PartType)} disabled={settingsLocked}>
            <option value="" disabled className="bg-[var(--bg-panel)]">{t('camAi.part.choose')}</option>
            {PART_TYPES.map((p) => <option key={p} value={p} className="bg-[var(--bg-panel)]">{t(`camAi.part.types.${p}`)}</option>)}
          </select>
        </label>
        {cooling && <span className="text-xs text-[var(--text-secondary)]">{t(cooling === 'air' ? 'camAi.coolantAir' : 'camAi.coolantLubricant')}</span>}
        <span className="flex-1" />
        <span className="text-xs text-[var(--text-secondary)]">{t('camAi.batch.slots', { count: slots })}</span>
        <input ref={fileRef} type="file" multiple accept=".step,.stp,.pdf,.stl" className="hidden" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
        <button type="button" className="btn-secondary h-8 px-3 text-[13px] inline-flex items-center gap-2" onClick={() => fileRef.current?.click()}>
          <Upload size={16} stroke={1.6} aria-hidden /> {t('camAi.batch.add')}
        </button>
        {running ? (
          <button type="button" className="btn-secondary h-8 px-3 text-[13px] inline-flex items-center gap-2" onClick={stop}>
            <Square size={15} aria-hidden /> {t('camAi.stop')}
          </button>
        ) : (
          <button type="button" className="btn-primary h-8 px-3.5 text-[13px] inline-flex items-center gap-2" onClick={() => void run()} disabled={!canRun}>
            <Play size={16} stroke={1.8} aria-hidden /> {t('camAi.batch.start')}
          </button>
        )}
      </header>
      {(error || (cooling && !machine)) && (
        <p className="badge-danger text-xs py-1.5 px-3 m-3 mb-0" role="alert">{error ?? t('camAi.fanucNoAir')}</p>
      )}
      <main className="flex-1 min-h-0 overflow-y-auto p-3">
        {!jobs.length ? (
          <button type="button" onClick={() => fileRef.current?.click()} className="w-full h-48 grid place-items-center rounded-[12px] border border-dashed border-[var(--border-subtle)] text-sm text-[var(--text-secondary)] hover:bg-[rgba(var(--ov),0.04)]">
            {t('camAi.batch.empty')}
          </button>
        ) : (
          <ul className="grid gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
            {jobs.map((j) => {
              const ok = !!j.result && passed(j.result) && badToolNumber(j.result, machine?.brand) === undefined;
              return (
                <li key={j.id} className="rounded-[12px] border border-[var(--border-subtle)] overflow-hidden flex flex-col">
                  <div className="relative h-56 bg-[rgba(var(--ov),0.03)]">
                    {j.state === 'building' && j.view ? (
                      <Suspense fallback={null}>
                        <CamPartView tris={j.view.tris} R={j.view.R} raw={j.view.raw} picks={[]} picking={null} paths={j.live.paths} label={t('camAi.live.view')} className="h-full rounded-none bg-transparent" />
                      </Suspense>
                    ) : j.view?.thumb ? (
                      <img src={j.view.thumb} alt="" className="w-full h-full object-contain" />
                    ) : (
                      <span className="absolute inset-0 grid place-items-center text-xs text-[var(--text-secondary)]">{t(`camAi.batch.state.${j.state}`)}</span>
                    )}
                    {(j.state === 'building' || j.state === 'reading') && (
                      <div className="absolute left-0 right-0 bottom-0 h-1 bg-[rgba(var(--ov),0.1)]" role="progressbar" aria-valuenow={j.pct} aria-valuemin={0} aria-valuemax={100} aria-label={t('camAi.batch.progress', { part: partName(j.model) })}>
                        <div className="h-full bg-[var(--accent-primary)] transition-[width]" style={{ width: `${j.pct}%` }} />
                      </div>
                    )}
                  </div>
                  <div className="p-2.5 space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="flex-1 min-w-0 truncate font-mono text-[13px] font-semibold" title={j.model.name}>{partName(j.model)}</span>
                      <span className={`text-xs ${j.state === 'failed' || (j.state === 'done' && !ok) ? 'text-[var(--orange-text)]' : 'text-[var(--text-secondary)]'}`}>
                        {j.state === 'building' ? `${j.pct} %` : j.state === 'done' && !ok ? t('camAi.batch.checkFailed') : j.state === 'done' && j.result ? `${t('camAi.batch.state.done')} · ${Math.round(j.result.minutes * 10) / 10} min` : t(`camAi.batch.state.${j.state}`)}
                      </span>
                      {!running && j.state !== 'approved' && (
                        <button type="button" className="no-glass w-7 h-7 grid place-items-center rounded-[6px] hover:bg-[rgba(var(--ov),0.08)]" onClick={() => remove(j.id)} aria-label={t('camAi.batch.remove', { part: partName(j.model) })} title={t('camAi.batch.remove', { part: partName(j.model) })}>
                          <X size={15} aria-hidden />
                        </button>
                      )}
                    </div>
                    {j.error && <p className="text-xs text-[var(--orange-text)]" role="alert">{j.error}</p>}
                    {(j.state === 'done' || j.state === 'approved') && j.result && (
                      <>
                        <label className="block">
                          <span className="sr-only">{t('camAi.fileName')}</span>
                          <input type="text" value={j.typed} placeholder={`${partName(j.model)}.nc`} onChange={(e) => patch(j.id, { typed: e.target.value })} spellCheck={false} autoComplete="off" maxLength={120} className="w-full h-8 px-2 rounded-[6px] border border-[var(--border-subtle)] bg-transparent font-mono text-[13px]" aria-label={t('camAi.fileName')} />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" className="btn-secondary h-8 px-3 text-[13px] inline-flex items-center gap-2" onClick={() => setOpen(j.id)}>
                            <Eye size={16} stroke={1.6} aria-hidden /> {t('camAi.batch.open')}
                          </button>
                          <button type="button" className="btn-primary h-8 px-3 text-[13px] inline-flex items-center gap-2" onClick={() => void approve(j)} disabled={!ok} title={ok ? undefined : t('camAi.batch.checkFailedHint')}>
                            {j.state === 'approved' ? <Check size={16} stroke={1.8} aria-hidden /> : <Download size={16} stroke={1.6} aria-hidden />} {t(j.state === 'approved' ? 'camAi.batch.approvedAgain' : 'camAi.batch.approve')}
                          </button>
                        </div>
                        {j.state === 'approved' && <p className="text-xs text-[var(--text-secondary)]">{t('camAi.batch.madeBy', { by: user?.username })}</p>}
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {approved.length > 0 && (
          <section className="mt-6 space-y-2" aria-labelledby="cam-batch-made">
            <h3 id="cam-batch-made" className="section-label">{t('camAi.batch.made')}</h3>
            <ul className="text-xs space-y-1">
              {approved.slice(0, 50).map((p, i) => (
                <li key={`${p.part}-${p.at}-${i}`} className="flex gap-2">
                  <span className="font-mono font-semibold">{p.part}</span>
                  <span className="text-[var(--text-secondary)]">{t('camAi.batch.madeRow', { by: p.by, at: fmtDate(p.at) })}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
      {opened?.result && (
        <div className="fixed inset-0 z-[950] bg-[var(--bg-page)]">
          <CamOpened name={fileOf(opened)} code={opened.result.code} model={opened.model} machine={machine ?? undefined} onSend={onSend} onExit={() => setOpen(null)} onClose={() => setOpen(null)} />
        </div>
      )}
    </div>
  );
}
