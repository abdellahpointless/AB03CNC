import i18n from './index';
import { INSTANCE } from '../lib/instance';

/*
 * Dates and numbers in the page's language: 20/10/2026 and 1 234,5 in Türkiye,
 * 20/10/2026 and 1,234.5 in Morocco (English, British format, as before).
 * Never use these for G-code: programs always use a dot and no thousands separator.
 */

export function locale(): string {
  return i18n.language === 'tr' ? 'tr-TR' : 'en-GB';
}

/** A country's page shows its times in the country's own zone, as its shifts are (hunt E1-15); the master page in the PC's. */
const zone = () => (INSTANCE.kind === 'country' ? { timeZone: INSTANCE.region.timeZone } : {});

/** Text for a case-blind search, the same in both languages: KILAVUZ = kılavuz, FİNİŞ = finiş = FINIŞ. */
export function searchFold(s: string): string {
  return s.replace(/[İI]/g, 'i').toLowerCase().replace(/ı/g, 'i');
}

export function fmtDate(ts: number | string | Date | null | undefined): string {
  if (ts === null || ts === undefined || ts === '') return '-';
  // A calendar day ("2026-11-27", or that at T00:00): that day, in no time zone (read as the PC's midnight, a country
  // east of the PC showed the day before).
  const day = typeof ts === 'string' && ts.match(/^(\d{4})-(\d{2})-(\d{2})(?:T00:00(?::00)?)?$/);
  if (day) return new Date(Date.UTC(+day[1], +day[2] - 1, +day[3])).toLocaleDateString(locale(), { timeZone: 'UTC' });
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleDateString(locale(), zone());
}

export function fmtDateTime(ts: number | string | Date | null | undefined): string {
  if (ts === null || ts === undefined || ts === '') return '-';
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString(locale(), zone());
}

export function fmtTime(ts: number | string | Date | null | undefined): string {
  if (ts === null || ts === undefined || ts === '') return '-';
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', ...zone() });
}

export function fmtNumber(n: number | null | undefined, maxFractionDigits = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '-';
  return n.toLocaleString(locale(), { maximumFractionDigits: maxFractionDigits });
}

/** 0.23 -> "23%" / "%23" (Turkish puts the sign first). */
export function fmtPercent(fraction: number, maxFractionDigits = 0): string {
  return Number.isFinite(fraction) ? fraction.toLocaleString(locale(), { style: 'percent', maximumFractionDigits: maxFractionDigits }) : '-';
}

/** "2026-10" -> "October 2026" / "Ekim 2026" (or the short form "Oct 2026" / "Eki 2026"). */
export function fmtMonth(monthKey: string, short = false): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return monthKey;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  return d.toLocaleDateString(locale(), { month: short ? 'short' : 'long', year: 'numeric', timeZone: 'UTC' });
}

/** "3 min ago", "dün", ... */
export function timeAgo(ts: number | null | undefined, now = Date.now()): string {
  const t = i18n.t.bind(i18n);
  if (!ts) return t('common:time.never');
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return t('common:time.justNow');
  const m = Math.round(s / 60);
  if (m < 60) return t('common:time.minutesAgo', { count: m });
  const h = Math.round(m / 60);
  if (h < 24) return t('common:time.hoursAgo', { count: h });
  const d = Math.round(h / 24);
  return d === 1 ? t('common:time.yesterday') : t('common:time.daysAgo', { count: d });
}

/** A clock in seconds as "4:05" (minutes:seconds); rounded first, so 59.6 s is "1:00", never "0:60". */
export function fmtClock(seconds: number): string {
  const r = Math.round(seconds);
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
}

/** A duration in seconds as "2 h 15 min" / "2 sa 15 dk". */
export function fmtDuration(seconds: number): string {
  const t = i18n.t.bind(i18n);
  const totalMin = Math.round(seconds / 60);
  const h = Math.floor(totalMin / 60);
  const min = totalMin % 60;
  if (h === 0) return t('common:units.minutesShort', { count: min });
  if (min === 0) return t('common:units.hoursShort', { count: h });
  return `${t('common:units.hoursShort', { count: h })} ${t('common:units.minutesShort', { count: min })}`;
}
