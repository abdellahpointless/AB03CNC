import { memo, useEffect, useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, Popover } from 'radix-ui';
import { IconArrowLeft as ArrowLeft, IconCheck as Check, IconDots as Dots, IconDownload as Download, IconPlayerPlay as Play, IconTrash as Trash, IconUpload as Upload, IconX as X } from '@tabler/icons-react';
import { useSync } from '../contexts/SyncContext';
import { api } from '../lib/api';
import { downloadBlob, todayStamp } from '../lib/download';
import { zipStore } from '../lib/zip';
import { brandMachine, coolantFor } from '../lib/cam/export';
import { CAM_MATERIALS, type CamMaterial } from '../lib/cam/tools';
import { PART_TYPES, type PartType } from '../lib/cam/partType';
import { batchNext, batchSlots, type BatchPhase } from '../lib/cam/batch';
import { MODEL_MAX_BYTES } from '../lib/modelLimits';
import { isLockedMachine, type MachineBrand } from '../regions';
import { currentRegion } from '../lib/instance';
import { fmtDate, fmtNumber as fmt } from '../i18n/format';
import { ReportDialog } from './CamReports';

/*
 * Batch programming (the owner, 2026-12-02, A088): as many parts as the operator uploads. Each is prepared in the page's
 * own workspace (its ⋯ for the machine, material and part type; opened, its setups, shapes and stock as for one part)
 * and marked Done; Start programs the parts done (those selected, or all) as many at a time as the computer takes, the
 * others queued. Each made is checked in the same workspace and confirmed; the confirmed ones download (the parts then
 * listed as made by CAM AI), a rejected one says why and goes as a problem report with its file.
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
const TONE: Record<Shown, string> = {
  waiting: 'text-[var(--text-secondary)]',
  reading: 'text-[var(--text-secondary)]',
  failed: 'text-[#f87171]',
  pending: 'text-[var(--orange-text)]',
  ready: 'text-[var(--green-text,#1fb257)]',
  queued: 'text-[var(--blue-text)]',
  building: 'text-[var(--blue-text)]',
  made: 'text-[var(--blue-text)]',
  issues: 'text-[#f87171]',
  confirmed: 'text-[var(--green-text,#1fb257)]',
  downloaded: 'text-[var(--green-text,#1fb257)]',
  rejected: 'text-[#f87171]',
};
/** A picture given as a data URL (the part's thumbnail), as a file. */
const dataBlob = (url: string) => {
  const [head, b64] = url.split(',');
  return new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: head.slice(5, head.indexOf(';')) });
};
const btn = 'no-glass h-8 shrink-0 whitespace-nowrap inline-flex items-center gap-2 px-3 rounded-[8px] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] hover:bg-[rgba(var(--ov),0.08)] disabled:opacity-40 disabled:hover:bg-transparent';

export default function CamBatch({ Workspace, onClose }: { Workspace: ComponentType<WorkspaceProps>; onClose: () => void }) {
  const { t } = useTranslation(['cam', 'common']);
  const [items, setItems] = useState<Item[]>([]);
  const [view, setView] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<number>>(() => new Set());
  const [rejecting, setRejecting] = useState<{ id: number; shot: Blob | null } | null>(null);
  const [leaveAsk, setLeaveAsk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [approved, setApproved] = useState<{ part: string; by: string; at: number }[]>([]);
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
  const remove = (id: number) => {
    setItems((l) => l.filter((it) => it.id !== id));
    setPicked((s) => new Set([...s].filter((x) => x !== id)));
    setView((v) => (v === id ? null : v));
  };
  // Opened before its turn to be read: read now.
  const open = (id: number) => {
    patch(id, { mounted: true });
    setView(id);
  };
  // A part's settings changed from the list: a program made with the old ones is put away (Start makes it again).
  const change = (it: Item, p: Partial<BatchPart>) => {
    if (it.status?.phase === 'done') handles.current.get(it.id)?.dropMade();
    onPart(it.id, p);
  };

  // Start and Download act on the parts selected, or on every part they can (Download: those not downloaded yet).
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
  const download = () => {
    setError(null);
    const outs = toDownload.map((it) => ({ it, out: it.status!.out! }));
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
  const counts = items.reduce<Partial<Record<Shown, number>>>((c, it) => ({ ...c, [shownOf(it)]: (c[shownOf(it)] ?? 0) + 1 }), {});

  return (
    <div className="fixed inset-0 z-[900] flex flex-col bg-[var(--bg-page)] text-[var(--text-primary)]">
      {view === null && (
        <>
          <header className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)]">
            <button type="button" className="no-glass w-8 h-8 grid place-items-center rounded-[8px] hover:bg-[rgba(var(--ov),0.08)]" onClick={() => (any ? setLeaveAsk(true) : onClose())} aria-label={t('camAi.batch.back')} title={t('camAi.batch.back')}>
              <ArrowLeft size={18} stroke={1.8} aria-hidden />
            </button>
            <h2 className="text-sm font-semibold mr-1">{t('camAi.batch.title')}</h2>
            <span className="text-xs text-[var(--text-secondary)] mr-auto">{t('camAi.batch.slots', { count: slots })}</span>
            <input ref={fileRef} type="file" multiple accept=".step,.stp,.pdf,.stl" className="hidden" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
            <button type="button" className={btn} onClick={() => fileRef.current?.click()}>
              <Upload size={16} stroke={1.6} aria-hidden /> {t('camAi.batch.add')}
            </button>
            <label className={`${btn} cursor-pointer`}>
              <input type="checkbox" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(items.map((it) => it.id)))} disabled={!items.length} />
              {t('camAi.batch.selectAll')}
            </label>
            <button type="button" className="btn-primary h-8 px-3.5 text-[13px] inline-flex items-center gap-2" onClick={start} disabled={!toStart.length} title={t('camAi.batch.startHint', { slots })}>
              <Play size={16} stroke={1.8} aria-hidden /> {t('camAi.batch.start', { n: toStart.length })}
            </button>
            <button type="button" className={btn} onClick={download} disabled={!toDownload.length} title={t('camAi.batch.downloadHint')}>
              <Download size={16} stroke={1.6} aria-hidden /> {t('camAi.batch.download', { n: toDownload.length })}
            </button>
          </header>
          {error && <p className="badge-danger text-xs py-1.5 px-3 m-3 mb-0" role="alert">{error}</p>}
          <main className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
            {items.length > 0 && (
              <p className="text-xs text-[var(--text-secondary)]" role="status">
                {(Object.entries(counts) as [Shown, number][]).map(([k, n]) => `${t(`camAi.batch.state.${k}`)}: ${n}`).join(' · ')}
              </p>
            )}
            {!items.length ? (
              <button type="button" onClick={() => fileRef.current?.click()} className="no-glass w-full h-48 grid place-items-center rounded-[12px] border border-dashed border-[var(--border-subtle)] px-6 text-sm text-[var(--text-secondary)] hover:bg-[rgba(var(--ov),0.04)]">
                {t('camAi.batch.empty')}
              </button>
            ) : (
              <ul className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                {items.map((it) => {
                  const s = it.status;
                  const st = shownOf(it);
                  const name = partName(it.model);
                  const made = st === 'made' || st === 'issues' || st === 'confirmed' || st === 'downloaded' || st === 'rejected';
                  return (
                    <li key={it.id} className={`rounded-[12px] border overflow-hidden flex flex-col ${picked.has(it.id) ? 'border-[var(--blue-500)]/70' : 'border-[var(--border-subtle)]'}`}>
                      <div className="relative h-40 overflow-hidden bg-[rgba(var(--ov),0.03)]">
                        {/* In the flow, full size: the app’s global CSS makes every button and its children position: relative (children z-index 2): the overlays below sit at z-10. */}
                        <button type="button" className="no-glass block w-full h-full" onClick={() => open(it.id)} aria-label={t(made ? 'camAi.batch.checkPart' : 'camAi.batch.preparePart', { part: name })}>
                          {s?.thumb ? <img src={s.thumb} alt="" className="block w-full h-full object-contain" /> : <span className="h-full grid place-items-center text-xs text-[var(--text-secondary)]">{t(`camAi.batch.state.${st}`)}</span>}
                        </button>
                        <label className="absolute z-10 left-2 top-2 w-8 h-8 grid place-items-center rounded-[6px] bg-[var(--bg-panel)]/85 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={picked.has(it.id)}
                            onChange={() =>
                              setPicked((p) => {
                                const n = new Set(p);
                                if (n.has(it.id)) n.delete(it.id);
                                else n.add(it.id);
                                return n;
                              })
                            }
                            aria-label={t('camAi.batch.select', { part: name })}
                          />
                        </label>
                        <div className="absolute z-10 right-2 top-2">
                          <PartMenu it={it} busy={s?.phase === 'busy' || it.queued || it.kick} onChange={(p) => change(it, p)} onRemove={() => remove(it.id)} onUnreject={() => patch(it.id, { rejected: null })} />
                        </div>
                        {st === 'building' && (
                          <div className="absolute z-10 left-0 right-0 bottom-0 h-1 bg-[rgba(var(--ov),0.1)]" role="progressbar" aria-valuenow={s?.pct ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label={t('camAi.batch.progress', { part: name })}>
                            <div className="h-full bg-[var(--accent-primary)] transition-[width]" style={{ width: `${s?.pct ?? 0}%` }} />
                          </div>
                        )}
                      </div>
                      <div className="p-2.5 space-y-1.5 flex-1 flex flex-col">
                        <span className="truncate font-mono text-[13px] font-semibold" title={it.model.name}>{name}</span>
                        <span className="text-xs text-[var(--text-secondary)] truncate">
                          {[it.part.brand, it.part.material === 'OTHER' ? it.part.family : it.part.material || t('camAi.batch.noMaterial'), it.part.partType ? t(`camAi.part.types.${it.part.partType}`) : t('camAi.batch.noType')].join(' · ')}
                        </span>
                        <p className={`text-xs font-medium ${TONE[st]}`}>
                          {st === 'building' ? t('camAi.batch.buildingPct', { pct: s?.pct ?? 0 }) : t(`camAi.batch.state.${st}`)}
                          {s?.minutes !== undefined && made && ` · ${t('camAi.batch.minutes', { min: fmt(s.minutes, 1) })}`}
                        </p>
                        {st === 'pending' && <p className="text-xs text-[var(--text-secondary)]">{s?.next ? t(`camAi.ws.next.${s.next}`) : t('camAi.batch.pressDone')}</p>}
                        {(st === 'failed' || ((st === 'pending' || st === 'ready') && s?.error)) && <p className="text-xs text-[#f87171]" role="alert">{s?.error}</p>}
                        {it.rejected !== null && <p className="text-xs text-[var(--text-primary)] whitespace-pre-wrap break-words">{t('camAi.batch.rejectedWhy', { why: it.rejected })}</p>}
                        <div className="flex flex-wrap gap-2 pt-1 mt-auto">
                          <button type="button" className={made ? 'btn-primary h-8 px-3 text-[13px] inline-flex items-center gap-2' : btn} onClick={() => open(it.id)}>
                            {t(made ? 'camAi.batch.check' : st === 'building' || st === 'reading' || st === 'waiting' ? 'camAi.batch.watch' : 'camAi.batch.prepare')}
                          </button>
                          {made && it.rejected === null && (
                            <button type="button" className={btn} onClick={() => setRejecting({ id: it.id, shot: s?.thumb ? dataBlob(s.thumb) : null })}>
                              <X size={15} stroke={1.8} aria-hidden /> {t('camAi.batch.reject')}
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {approved.length > 0 && (
              <section className="pt-3 space-y-2" aria-labelledby="cam-batch-made">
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
        </>
      )}
      {items.filter((it) => it.mounted).map((it) => (
        <Shell key={it.id} onSend={nothing} onExit={nothing} inBatch={propsOf(it)} />
      ))}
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

/** A part's ⋯: its machine, material (its coolant with it) and part type; taken out of the batch; a rejection undone. */
function PartMenu({ it, busy, onChange, onRemove, onUnreject }: { it: Item; busy: boolean; onChange: (p: Partial<BatchPart>) => void; onRemove: () => void; onUnreject: () => void }) {
  const { t } = useTranslation('cam');
  const { toolMachines: all } = useSync();
  const fleet = useMemo(() => all.filter((m) => !isLockedMachine(m)), [all]);
  const { brand, material, family, partType } = it.part;
  const templatesFor: CamMaterial | null = material === 'INOX' || material === '' ? null : material === 'OTHER' ? family : material;
  const cooling = templatesFor ? coolantFor(templatesFor) : null;
  const refused = !!cooling && !brandMachine(brand, cooling, fleet, currentRegion().id);
  const name = partName(it.model);
  const select = 'aurora-input w-full h-8 py-0 text-xs cursor-pointer';
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" className="no-glass w-8 h-8 grid place-items-center rounded-[6px] bg-[var(--bg-panel)]/85 border border-[var(--border-subtle)] hover:bg-[var(--bg-panel)]" aria-label={t('camAi.batch.settings', { part: name })} title={t('camAi.batch.settings', { part: name })}>
          <Dots size={18} stroke={1.8} aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} className="cam-pop z-[1000] w-72 p-3 space-y-2.5">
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
