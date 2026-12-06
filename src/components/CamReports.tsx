import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from 'radix-ui';
import { api, errorMessage } from '../lib/api';
import { apiBase } from '../lib/instance';
import { fmtDate } from '../i18n/format';
import { focusPastHint, Hint } from './Hint';

/*
 * Problems found on a part (the owner, 2026-12-02, A087): a picture of the 3D view where it happened, the part's file and
 * a text, sent to every lab user (worker/routes/labReports.ts); marked done, its files are deleted to keep the storage free.
 */

export type Report = { id: number; part: string; text: string; by: string; at: number; doneBy: string | null; doneAt: number | null; stepName: string | null; stepSize: number | null; hasShot: boolean };

/** The part file a report may carry (the server's own limit). */
export const MAX_REPORT_FILE = 20 * 1024 * 1024;

/** A picture of the largest 3D part view on the page as it is now (JPEG, 1600 px wide at most); null: none drawn. */
export async function viewShot(): Promise<Blob | null> {
  // The part view or the simulation, whichever is on screen (the largest).
  const views = [...document.querySelectorAll<HTMLCanvasElement>('canvas[data-part-view]')].filter((c) => c.width > 0 && c.height > 0 && c.getClientRects().length > 0);
  const c = views.sort((a, b) => b.width * b.height - a.width * a.height)[0];
  if (!c) return null;
  // The simulation keeps no drawing between frames: it draws now, and the copy below is made in this same task.
  c.dispatchEvent(new Event('draw-now'));
  const k = Math.min(1, 1600 / c.width);
  const out = document.createElement('canvas');
  out.width = Math.round(c.width * k);
  out.height = Math.round(c.height * k);
  const g = out.getContext('2d');
  if (!g) return null;
  // The view is drawn on the page's own background (its canvas is see-through).
  const bg = getComputedStyle(document.body).backgroundColor;
  g.fillStyle = bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' ? bg : document.documentElement.classList.contains('dark') ? '#0b0d12' : '#ffffff';
  g.fillRect(0, 0, out.width, out.height);
  g.drawImage(c, 0, 0, out.width, out.height);
  return new Promise((done) => out.toBlob((b) => done(b), 'image/jpeg', 0.85));
}

async function putFile(path: string, body: Blob | Uint8Array): Promise<void> {
  const res = await fetch(`${apiBase()}${path}`, { method: 'PUT', credentials: 'same-origin', headers: { 'X-CNC-Client': '1', 'Content-Type': 'application/octet-stream' }, body: body instanceof Blob ? body : new Blob([body as BlobPart]) });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `HTTP ${res.status}`);
}

const mb = (n: number) => (n / 1024 / 1024).toFixed(1);

/**
 * The report form: its picture taken when it opened, the part's file, a text. reject: a batch part rejected (A088), its
 * reason sent as the report, said back once sent (onSent).
 */
export function ReportDialog({ part, file, shot, onClose, reject }: { part: string; file: { name: string; bytes: Uint8Array } | null; shot: Blob | null; onClose: () => void; reject?: { onSent: (text: string) => void } }) {
  const { t } = useTranslation('cam');
  const [text, setText] = useState('');
  const fits = !!file && file.bytes.byteLength <= MAX_REPORT_FILE;
  const [withFile, setWithFile] = useState(fits);
  const [state, setState] = useState<{ s: 'idle' | 'sending' | 'sent' } | { s: 'error'; error: string }>({ s: 'idle' });
  const [url] = useState(() => (shot ? URL.createObjectURL(shot) : null));
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  const send = async () => {
    setState({ s: 'sending' });
    try {
      const { id } = await api<{ id: number }>('/lab/reports', { body: { part, text } });
      if (shot) await putFile(`/lab/reports/${id}/shot`, shot);
      if (file && withFile && fits) await putFile(`/lab/reports/${id}/step?name=${encodeURIComponent(file.name)}`, file.bytes);
      setState({ s: 'sent' });
      reject?.onSent(text.trim());
    } catch (e) {
      setState({ s: 'error', error: errorMessage(e) });
    }
  };
  return (
    <Dialog.Root open onOpenChange={(o) => !o && state.s !== 'sending' && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[1000] bg-black/45 backdrop-blur-[2px]" />
        <Dialog.Content className="glass-modal fixed z-[1001] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[32rem] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-2rem)] overflow-y-auto p-5 space-y-3">
          <Dialog.Title className="text-sm font-semibold text-[var(--text-primary)]">{t(reject ? 'camAi.batch.rejectTitle' : 'camAi.reports.title', { part })}</Dialog.Title>
          <Dialog.Description className="text-xs text-[var(--text-secondary)]">{t(reject ? 'camAi.batch.rejectHelp' : 'camAi.reports.help')}</Dialog.Description>
          {url ? <img src={url} alt={t('camAi.reports.shotAlt')} className="w-full rounded-[8px] border border-[var(--border-subtle)]" /> : <p className="text-xs text-[var(--orange-text)]">{t('camAi.reports.noShot')}</p>}
          <label className="block space-y-1">
            <span className="section-label block">{t(reject ? 'camAi.batch.rejectWhy' : 'camAi.reports.text')}</span>
            <textarea className="aurora-input w-full min-h-24 text-[13px]" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} disabled={state.s === 'sending' || state.s === 'sent'} />
          </label>
          {file && (fits ? (
            <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
              <input type="checkbox" checked={withFile} onChange={(e) => setWithFile(e.target.checked)} disabled={state.s === 'sending' || state.s === 'sent'} />
              {t('camAi.reports.withFile', { name: file.name, size: mb(file.bytes.byteLength) })}
            </label>
          ) : (
            <p className="text-xs text-[var(--orange-text)]">{t('camAi.reports.tooBig', { size: mb(file.bytes.byteLength) })}</p>
          ))}
          {state.s === 'error' && <p className="badge-danger text-xs py-1.5 px-3" role="alert">{t('camAi.reports.failed', { error: state.error })}</p>}
          {state.s === 'sent' && <p className="text-xs text-[var(--text-primary)]" role="status">{t(reject ? 'camAi.batch.rejectSent' : 'camAi.reports.sent')}</p>}
          <div className="flex justify-end gap-2">
            <Dialog.Close asChild>
              <button type="button" className="btn-secondary text-xs min-h-11 px-4" disabled={state.s === 'sending'}>{t(state.s === 'sent' ? 'camAi.reports.close' : 'camAi.cancel')}</button>
            </Dialog.Close>
            {state.s !== 'sent' && (
              <button type="button" className="btn-primary text-xs min-h-11 px-4" onClick={send} disabled={!text.trim() || state.s === 'sending'}>
                {t(state.s === 'sending' ? 'camAi.reports.sending' : reject ? 'camAi.batch.rejectSend' : 'camAi.reports.send')}
              </button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Every report: open ones first; each picture, file and text; done (by whom, when), its files deleted. */
export function ReportsDialog({ onClose, onCount }: { onClose: () => void; onCount: (open: number) => void }) {
  const { t } = useTranslation('cam');
  const [list, setList] = useState<Report[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<number | null>(null);
  const load = () =>
    api<{ reports: Report[] }>('/lab/reports').then(
      (r) => {
        setList(r.reports);
        onCount(r.reports.filter((x) => x.doneAt === null).length);
      },
      (e) => setError(errorMessage(e)),
    );
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const done = async (id: number) => {
    setAsking(null);
    try {
      await api(`/lab/reports/${id}/done`, { method: 'POST' });
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[1000] bg-black/45 backdrop-blur-[2px]" />
        <Dialog.Content aria-describedby={undefined} onOpenAutoFocus={focusPastHint} className="glass-modal fixed z-[1001] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[44rem] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-2rem)] overflow-y-auto p-5 space-y-3">
          <Dialog.Title className="text-sm font-semibold text-[var(--text-primary)]"><Hint text={t('camAi.reports.listHelp')}>{t('camAi.reports.list')}</Hint></Dialog.Title>
          {error && <p className="badge-danger text-xs py-1.5 px-3" role="alert">{error}</p>}
          {!list ? (
            <p className="text-xs text-[var(--text-secondary)]">{t('camAi.reports.loading')}</p>
          ) : !list.length ? (
            <p className="text-xs text-[var(--text-secondary)]">{t('camAi.reports.empty')}</p>
          ) : (
            <ul className="space-y-3">
              {list.map((r) => (
                <li key={r.id} className={`rounded-[10px] border border-[var(--border-subtle)] p-3 space-y-2 ${r.doneAt !== null ? 'opacity-70' : ''}`}>
                  <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
                    <span className="font-mono text-[13px] font-semibold text-[var(--text-primary)]">{r.part}</span>
                    <span className="text-[var(--text-secondary)]">{t('camAi.reports.by', { by: r.by, at: fmtDate(r.at) })}</span>
                    {r.doneAt !== null && <span className="text-[var(--text-secondary)]">· {t('camAi.reports.doneBy', { by: r.doneBy, at: fmtDate(r.doneAt) })}</span>}
                  </div>
                  <p className="text-[13px] text-[var(--text-primary)] whitespace-pre-wrap break-words">{r.text}</p>
                  {r.hasShot && (
                    <a href={`${apiBase()}/lab/reports/${r.id}/shot`} target="_blank" rel="noopener noreferrer" className="block">
                      <img src={`${apiBase()}/lab/reports/${r.id}/shot`} alt={t('camAi.reports.shotAlt')} loading="lazy" className="max-h-64 rounded-[8px] border border-[var(--border-subtle)]" />
                    </a>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    {r.stepSize !== null && (
                      <a href={`${apiBase()}/lab/reports/${r.id}/step`} download={r.stepName ?? undefined} className="btn-secondary text-xs min-h-9 px-3 inline-flex items-center">
                        {t('camAi.reports.file', { name: r.stepName, size: mb(r.stepSize) })}
                      </a>
                    )}
                    {r.doneAt === null &&
                      (asking === r.id ? (
                        <>
                          <span className="text-xs text-[var(--orange-text)]">{t('camAi.reports.doneAsk')}</span>
                          <button type="button" className="btn-primary text-xs min-h-9 px-3" onClick={() => done(r.id)}>{t('camAi.reports.doneYes')}</button>
                          <button type="button" className="btn-secondary text-xs min-h-9 px-3" onClick={() => setAsking(null)}>{t('camAi.cancel')}</button>
                        </>
                      ) : (
                        <button type="button" className="btn-secondary text-xs min-h-9 px-3" onClick={() => setAsking(r.id)}>{t('camAi.reports.markDone')}</button>
                      ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="flex justify-end">
            <Dialog.Close asChild>
              <button type="button" className="btn-secondary text-xs min-h-11 px-4">{t('camAi.reports.close')}</button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
