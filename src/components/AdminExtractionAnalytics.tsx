import React, { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useSync } from '../contexts/SyncContext';
import { formatTimeWon, DEFAULT_SAVED_SECONDS_PER_EXTRACTION } from '../lib/extractionAnalytics';
import { api } from '../lib/api';
import { TimeWonClock } from './TimeWonClock';
import { Trans } from 'react-i18next';
import { useT } from '../i18n';
import { fmtNumber } from '../i18n/format';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell
} from 'recharts';
import { IconUser as User, IconChartBar as BarChart3, IconAdjustments as Sliders, IconUsers as Users, IconAward as Award, IconChartPie as PieIcon, IconSparkles as Sparkles, IconTool as Wrench, IconCircleCheck as CheckCircle2, IconInfoCircle as Info } from '@tabler/icons-react';


const BAR_COLORS = [
  '#3b6fd4', // blue-500
  '#16a34a', // green-500
  '#e08a4d', // orange-500
  '#ff6679', // rose-500
  '#6366f1', // indigo
  '#06b6d4', // cyan
  '#8b5cf6', // violet
  '#10b981'  // emerald
];

/** Baseline presets for the time saved per extraction (seconds). */
const SAVED_SECONDS_PRESETS = [
  { key: 'p270', secs: 270 },
  { key: 'p285', secs: 285 },
  { key: 'p300', secs: 300 },
  { key: 'p330', secs: 330 },
] as const;

const KNOWN_ROLES = ['ADMIN', 'MACHINIST', 'MASTER'] as const;
type KnownRole = (typeof KNOWN_ROLES)[number];

export default function AdminExtractionAnalytics() {
  // On a phone the names under the bars lean, so each one is readable (they printed over each other: hunt R2D-6).
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 639px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const on = () => setNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const { t } = useT('history');
  const { user } = useAuth();
  const { analytics: liveAnalytics, versions, refreshNow } = useSync();
  const [showSettings, setShowSettings] = useState(false);
  const [showPeople, setShowPeople] = useState(false);
  const [users, setUsers] = useState<{ username: string; role: string }[]>([]);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.role !== 'ADMIN') return;
    api<{ users: { username: string; role: string }[] }>('/users')
      .then(res => setUsers(res.users))
      .catch(() => {});
  }, [user?.role, versions.users]);

  // Security guard: STRICTLY visible only to ADMIN
  if (user?.role !== 'ADMIN') {
    return null;
  }

  const savedSeconds = liveAnalytics?.savedSecondsPerExtraction ?? DEFAULT_SAVED_SECONDS_PER_EXTRACTION;
  const analytics = {
    totalExtractions: liveAnalytics?.totalExtractions ?? 0,
    userList: liveAnalytics?.users ?? [],
  };

  const setSavedSeconds = async (secs: number) => {
    setSettingsError(null);
    try {
      await api('/settings/saved-seconds', { method: 'PUT', body: { seconds: secs } });
      await refreshNow();
    } catch (err: any) {
      setSettingsError(err?.message || t('analytics.errors.saveFailed'));
    }
  };

  // Tools matched automatically by the app vs changed manually (all-time, from every extraction)
  const liveAppSelected = liveAnalytics?.appSelected ?? 0;
  const liveManualChanged = liveAnalytics?.manualChanged ?? 0;

  const hasLiveData = (liveAppSelected + liveManualChanged) > 0;
  // If no live runs yet, show baseline preview so the pie chart is ALWAYS visible
  const appSelectedToolsCount = hasLiveData ? liveAppSelected : 18;
  const manualChangedToolsCount = hasLiveData ? liveManualChanged : 4;
  const totalEvaluatedTools = appSelectedToolsCount + manualChangedToolsCount;

  const appSelectedPercentage = Math.round((appSelectedToolsCount / totalEvaluatedTools) * 100);
  const manualChangedPercentage = 100 - appSelectedPercentage;

  // Donut SVG circumference calculation (radius = 70, circumference = 2 * PI * 70 ≈ 439.82)
  const donutRadius = 70;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const appSelectedStrokeDash = (appSelectedPercentage / 100) * donutCircumference;
  const manualStrokeDash = (manualChangedPercentage / 100) * donutCircumference;

  // Prepare data for the Bar Chart
  const chartDataMap: Record<string, { username: string; extractions: number; timeSavedSeconds: number; userRole?: string }> = {};

  if (Array.isArray(users)) {
    users.forEach((u: any) => {
      const uname = (u.username || '').trim();
      if (uname) {
        chartDataMap[uname] = {
          username: uname,
          extractions: 0,
          timeSavedSeconds: 0,
          // Not "role": chart libraries copy row fields onto the bars, and role is an ARIA attribute.
          userRole: u.role
        };
      }
    });
  }

  analytics.userList.forEach(u => {
    if (chartDataMap[u.username]) {
      chartDataMap[u.username].extractions = u.extractions;
      chartDataMap[u.username].timeSavedSeconds = u.timeSavedSeconds;
    } else {
      chartDataMap[u.username] = {
        username: u.username,
        extractions: u.extractions,
        timeSavedSeconds: u.timeSavedSeconds
      };
    }
  });

  // Test accounts the admin hid are left out of the chart and the list (and of every total).
  const hidden = new Set(liveAnalytics?.hiddenUsers ?? []);
  const everyone = Object.values(chartDataMap).sort((a, b) => a.username.localeCompare(b.username));
  const chartData = everyone.filter((d) => !hidden.has(d.username.toLowerCase())).sort((a, b) => b.extractions - a.extractions);
  const setShown = async (username: string, show: boolean) => {
    setSettingsError(null);
    const next = new Set(hidden);
    if (show) next.delete(username.toLowerCase());
    else next.add(username.toLowerCase());
    try {
      await api('/settings/hidden-users', { method: 'PUT', body: { usernames: [...next] } });
      await refreshNow();
    } catch (err: any) {
      setSettingsError(err?.message || t('analytics.errors.saveFailed'));
    }
  };

  // Role names are shown as stored (ADMIN, MACHINIST) in English; translated for display only.
  const roleLabel = (role?: string): string => {
    if (!role) return t('analytics.roleFallback');
    return (KNOWN_ROLES as readonly string[]).includes(role) ? t(`analytics.role.${role as KnownRole}`) : role;
  };
  const pct = (value: number) => t('analytics.percent', { value });

  // Custom tooltip for Recharts Bar Chart in Aurora Glass
  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      const userTimeWon = formatTimeWon(data.timeSavedSeconds);
      const percent = analytics.totalExtractions > 0
        ? Math.round((data.extractions / analytics.totalExtractions) * 100)
        : 0;

      return (
        <div className="glass-modal p-3.5 text-xs z-50 min-w-[200px] shadow-2xl">
          <div className="flex items-center gap-2 font-bold text-[var(--text-primary)] mb-2 border-b border-[var(--border-subtle)] pb-1.5">
            <User size={13} className="text-[var(--accent-primary)]" />
            <span>{data.username}</span>
            {data.userRole && (
              <span className="badge-neutral text-xs py-0 px-1.5 font-mono ml-auto">
                {roleLabel(data.userRole)}
              </span>
            )}
          </div>
          <div className="space-y-1.5 font-mono text-xs">
            <div className="flex justify-between gap-4">
              <span className="text-[var(--text-secondary)]">{t('analytics.tooltip.codesExtracted')}</span>
              <span className="font-bold text-[var(--accent-primary)]">{data.extractions}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-[var(--text-secondary)]">{t('analytics.tooltip.timeSaved')}</span>
              <span className="font-bold text-[var(--green-500)]">{userTimeWon.formatted}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-[var(--text-secondary)]">{t('analytics.tooltip.teamShare')}</span>
              <span className="font-bold text-[var(--text-primary)]">{pct(percent)}</span>
            </div>
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="space-y-6 w-full max-w-5xl mx-auto pb-12">
      {/* 1. Time Won Clock Card */}
      <TimeWonClock />

      {/* 2. Tool Selection Method PIE CHART Card (App Selected vs Manual Changes) */}
      <div className="aurora-card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5 border-b border-[var(--border-subtle)] pb-4">
          <div className="flex items-center gap-3">
            <span className="p-2.5 bg-[var(--green-500)]/15 border border-[var(--green-500)]/30 text-[var(--green-500)] rounded-[var(--radius-md)]">
              <PieIcon size={20} />
            </span>
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                {t('analytics.distribution.title')}
                <span className={hasLiveData ? "badge-positive text-xs py-0.5 px-2" : "badge-neutral text-xs py-0.5 px-2"}>
                  {hasLiveData ? t('analytics.distribution.live') : t('analytics.distribution.preview')}
                </span>
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {t('analytics.distribution.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 font-mono text-xs">
            <span className="badge-neutral text-xs py-1 px-2.5">
              {hasLiveData ? t('analytics.distribution.totalEvaluated') : t('analytics.distribution.sampleTotal')}{' '}
              <strong className="text-[var(--text-primary)] ml-1">{t('analytics.toolCount', { count: totalEvaluatedTools })}</strong>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          {/* Always-visible SVG Donut / Pie Chart */}
          <div className="md:col-span-6 flex flex-col items-center justify-center p-3 relative">
            <div className="relative w-56 h-56 flex items-center justify-center">
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 180 180">
                {/* Background Ring */}
                <circle
                  cx="90"
                  cy="90"
                  r={donutRadius}
                  stroke="rgba(var(--ov),0.08)"
                  strokeWidth="20"
                  fill="transparent"
                />
                
                {/* Manual Changed Arc (Orange) */}
                <circle
                  cx="90"
                  cy="90"
                  r={donutRadius}
                  stroke="#ea580c"
                  strokeWidth="22"
                  strokeDasharray={`${donutCircumference} ${donutCircumference}`}
                  strokeDashoffset="0"
                  fill="transparent"
                  className="transition-all duration-700 ease-out"
                />

                {/* App Selected Arc (Emerald Green) */}
                <circle
                  cx="90"
                  cy="90"
                  r={donutRadius}
                  stroke="#16a34a"
                  strokeWidth="22"
                  strokeDasharray={`${appSelectedStrokeDash} ${donutCircumference}`}
                  strokeDashoffset="0"
                  fill="transparent"
                  className="transition-all duration-700 ease-out"
                />
              </svg>

              {/* Center Donut Hole & Percentage Display */}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
                <span className="text-3xl font-extrabold font-mono text-[var(--green-500)] tracking-tight">
                  {pct(appSelectedPercentage)}
                </span>
                <span className="text-xs uppercase tracking-wider font-semibold text-[var(--text-tertiary)] mt-0.5">
                  {t('analytics.distribution.appSelected')}
                </span>
                <span className="text-xs font-mono text-[var(--orange-text)] font-medium">
                  {t('analytics.distribution.manualPercent', { percent: manualChangedPercentage })}
                </span>
              </div>
            </div>

            {/* Quick Legend under Pie */}
            <div className="flex items-center gap-5 mt-4 text-xs font-mono">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-[#16a34a] shadow-xs" />
                <span className="text-[var(--text-secondary)]">{t('analytics.distribution.legendApp', { percent: appSelectedPercentage })}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-[#ea580c] shadow-xs" />
                <span className="text-[var(--text-secondary)]">{t('analytics.distribution.legendManual', { percent: manualChangedPercentage })}</span>
              </div>
            </div>
          </div>

          {/* Metrics Breakdown Cards */}
          <div className="md:col-span-6 space-y-3.5">
            {/* App Selected Card */}
            <div className="p-4 rounded-[var(--radius-md)] border border-[var(--green-500)]/30 bg-[rgba(22,163,74,0.08)] flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-[var(--radius-sm)] bg-[var(--green-500)]/20 border border-[var(--green-500)]/40 flex items-center justify-center text-[var(--green-500)] shrink-0">
                  <Sparkles size={20} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-[var(--text-primary)]">
                      {t('analytics.distribution.byAppTitle')}
                    </span>
                  </div>
                  <span className="text-xs text-[var(--text-secondary)] block mt-0.5">
                    {t('analytics.distribution.byAppText')}
                  </span>
                </div>
              </div>

              <div className="text-right">
                <div className="font-mono text-2xl font-bold text-[var(--green-500)] leading-none">
                  {pct(appSelectedPercentage)}
                </div>
                <span className="text-xs font-mono text-[var(--text-tertiary)] mt-1 block">
                  {t('analytics.toolCount', { count: appSelectedToolsCount })}
                </span>
              </div>
            </div>

            {/* Manually Changed Card */}
            <div className="p-4 rounded-[var(--radius-md)] border border-[var(--orange-500)]/30 bg-[rgba(224,138,77,0.08)] flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-[var(--radius-sm)] bg-[var(--orange-500)]/20 border border-[var(--orange-500)]/40 flex items-center justify-center text-[var(--orange-text)] shrink-0">
                  <Wrench size={20} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-[var(--text-primary)]">
                      {t('analytics.distribution.manualTitle')}
                    </span>
                  </div>
                  <span className="text-xs text-[var(--text-secondary)] block mt-0.5">
                    {t('analytics.distribution.manualText')}
                  </span>
                </div>
              </div>

              <div className="text-right">
                <div className="font-mono text-2xl font-bold text-[var(--orange-text)] leading-none">
                  {pct(manualChangedPercentage)}
                </div>
                <span className="text-xs font-mono text-[var(--text-tertiary)] mt-1 block">
                  {t('analytics.toolCount', { count: manualChangedToolsCount })}
                </span>
              </div>
            </div>

            {/* Status notification */}
            {!hasLiveData ? (
              <div className="p-2.5 rounded-[var(--radius-sm)] bg-[rgba(59,111,212,0.08)] border border-[var(--blue-500)]/30 text-xs text-[var(--text-secondary)] flex items-center gap-2">
                <Info size={14} className="text-[var(--accent-primary)] shrink-0" />
                <span>
                  {t('analytics.distribution.previewNote')}
                </span>
              </div>
            ) : (
              <div className="p-2.5 rounded-[var(--radius-sm)] bg-[rgba(var(--ov),0.02)] border border-[var(--border-subtle)] text-xs text-[var(--text-tertiary)] flex items-center gap-2">
                <CheckCircle2 size={13} className="text-[var(--accent-primary)] shrink-0" />
                <span>
                  {t('analytics.distribution.liveNote')}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Admin Extractions Bar Graph Card */}
      <div className="aurora-card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <div className="flex items-center gap-3">
              <span className="p-2.5 bg-[var(--blue-500)]/15 border border-[var(--blue-500)]/30 text-[var(--blue-text)] rounded-[var(--radius-md)]">
                <BarChart3 size={20} />
              </span>
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                  {t('analytics.byUser.title')}
                  <span className="badge-warning text-xs py-0.5 px-2">
                    {t('analytics.byUser.adminOnly')}
                  </span>
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {t('analytics.byUser.subtitle')}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowPeople(!showPeople)}
              aria-expanded={showPeople}
              className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1.5"
            >
              <Users size={13} />
              <span>{t('analytics.byUser.people')}</span>
            </button>
            <button
              onClick={() => setShowSettings(!showSettings)}
              className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1.5"
              title={t('analytics.byUser.settingsTitle')}
            >
              <Sliders size={13} />
              <span>{t('analytics.byUser.settings')}</span>
            </button>
          </div>
        </div>

        {showPeople && (
          <div className="mb-6 p-4 glass-panel space-y-3">
            <div>
              <span className="section-label">{t('analytics.byUser.peopleTitle')}</span>
              <p className="text-xs text-[var(--text-secondary)] mt-1">{t('analytics.byUser.peopleHelp')}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {everyone.map((d) => {
                const shown = !hidden.has(d.username.toLowerCase());
                return (
                  <label key={d.username} className={`inline-flex items-center gap-2 min-h-8 pointer-coarse:min-h-11 px-3 rounded-full border text-xs cursor-pointer select-none ${shown ? 'border-[var(--blue-500)]/40 text-[var(--text-primary)]' : 'border-[var(--border-subtle)] text-[var(--text-tertiary)] line-through'}`}>
                    <input type="checkbox" className="w-4 h-4 accent-[var(--blue-500)]" checked={shown} onChange={(e) => setShown(d.username, e.target.checked)} />
                    {d.username}
                  </label>
                );
              })}
            </div>
            {settingsError && <div className="badge-danger text-xs py-1.5 px-3">{settingsError}</div>}
          </div>
        )}

        {/* Optional Baseline Calculation Settings Drawer */}
        {showSettings && (
          <div className="mb-6 p-4 glass-panel space-y-3 animate-in fade-in duration-200">
            <div className="flex items-center justify-between">
              <span className="section-label">
                {t('analytics.byUser.formulaTitle')}
              </span>
              <span className="text-xs font-mono text-[var(--green-500)] font-bold">
                {t('analytics.byUser.current', { minutes: fmtNumber(Math.round(savedSeconds / 60 * 10) / 10, 1) })}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              <Trans t={t} i18nKey="analytics.byUser.formulaText" components={{ b: <strong /> }} />
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs font-medium text-[var(--text-tertiary)]">{t('analytics.byUser.presets')}</span>
              {SAVED_SECONDS_PRESETS.map(preset => (
                <button
                  key={preset.secs}
                  onClick={() => setSavedSeconds(preset.secs)}
                  className={`px-3 py-1 text-xs font-medium rounded-[var(--radius-sm)] border transition cursor-pointer ${
                    savedSeconds === preset.secs
                      ? 'btn-primary py-1'
                      : 'badge-neutral hover:border-[var(--border-strong)]'
                  }`}
                >
                  {t(`analytics.presets.${preset.key}`)}
                </button>
              ))}
            </div>
            {settingsError && <div className="badge-danger text-xs py-1.5 px-3">{settingsError}</div>}
          </div>
        )}

        {/* The Recharts Bar Chart */}
        <div className="h-72 w-full mt-2">
          {chartData.length === 0 || chartData.every(d => d.extractions === 0) ? (
            <div className="h-full flex flex-col items-center justify-center text-[var(--text-tertiary)] border border-dashed border-[var(--border-subtle)] rounded-[var(--radius-md)] p-6 text-center">
              <BarChart3 size={36} className="mb-2 opacity-30" />
              <p className="text-sm font-semibold text-[var(--text-secondary)]">
                {t('analytics.byUser.emptyTitle')}
              </p>
              <p className="text-xs text-[var(--text-tertiary)] max-w-sm mt-1">
                {t('analytics.byUser.emptyText')}
              </p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 15, right: 20, left: -10, bottom: 25 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="rgba(var(--ov),0.06)"
                />
                <XAxis
                  dataKey="username"
                  stroke="var(--text-tertiary)"
                  fontSize={12}
                  tickLine={false}
                  axisLine={{ stroke: 'rgba(var(--ov),0.1)' }}
                  interval={0}
                  tick={{ fill: 'var(--text-secondary)', fontWeight: 500 }}
                  angle={narrow ? -45 : 0}
                  textAnchor={narrow ? 'end' : 'middle'}
                  height={narrow ? 64 : 30}
                />
                <YAxis
                  allowDecimals={false}
                  stroke="var(--text-tertiary)"
                  fontSize={12}
                  tickLine={false}
                  axisLine={{ stroke: 'rgba(var(--ov),0.1)' }}
                  tick={{ fill: 'var(--text-secondary)' }}
                />
                <Tooltip content={<CustomTooltip />} />
                <Bar
                  dataKey="extractions"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={54}
                >
                  {chartData.map((_, index) => (
                    <Cell
                      key={`cell-${index}`}
                      fill={BAR_COLORS[index % BAR_COLORS.length]}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* User Breakdown Table / Leaderboard */}
        {chartData.length > 0 && (
          <div className="mt-8 border-t border-[var(--border-subtle)] pt-6">
            <h3 className="section-label mb-4 flex items-center gap-1.5 text-[var(--orange-text)]">
              <Award size={14} />
              {t('analytics.leaderboard.title')}
            </h3>

            <div className="divide-y divide-[var(--border-subtle)] overflow-hidden">
              {chartData.map((item, idx) => {
                const userWon = formatTimeWon(item.timeSavedSeconds);
                const percent = analytics.totalExtractions > 0
                  ? Math.round((item.extractions / analytics.totalExtractions) * 100)
                  : 0;

                return (
                  <div key={item.username} className="py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <div className="flex items-center gap-3 min-w-[140px]">
                      <div className="w-7 h-7 rounded-[var(--radius-sm)] bg-[var(--bg-input)] border border-[var(--border-subtle)] flex items-center justify-center font-bold text-xs text-[var(--text-secondary)]">
                        #{idx + 1}
                      </div>
                      <div>
                        <span className="font-semibold text-xs text-[var(--text-primary)] block">
                          {item.username}
                        </span>
                        <span className="text-xs text-[var(--text-tertiary)]">
                          {roleLabel(item.userRole)}
                        </span>
                      </div>
                    </div>

                    {/* Progress Bar Representation */}
                    <div className="flex-1 max-w-xs hidden md:block">
                      <div className="flex items-center justify-between text-xs text-[var(--text-tertiary)] mb-1">
                        <span>{t('analytics.leaderboard.share')}</span>
                        <span className="font-mono font-semibold text-[var(--text-secondary)]">{pct(percent)}</span>
                      </div>
                      <div className="w-full h-1.5 bg-[var(--bg-input)] rounded-full overflow-hidden border border-[var(--border-subtle)]">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${percent > 0 ? Math.max(percent, 4) : 0}%`, // a sliver for a small share, nothing for none
                            backgroundColor: BAR_COLORS[idx % BAR_COLORS.length]
                          }}
                        />
                      </div>
                    </div>

                    {/* Stats (under the name on a phone, rather than cut at the card's edge) */}
                    <div className="flex items-center gap-6 text-right ml-auto">
                      <div>
                        <span className="text-xs text-[var(--text-tertiary)] block">{t('analytics.leaderboard.extractions')}</span>
                        <span className="font-bold text-xs text-[var(--text-primary)] font-mono">
                          {item.extractions}
                        </span>
                      </div>

                      <div className="min-w-[90px]">
                        <span className="text-xs text-[var(--text-tertiary)] block">{t('analytics.leaderboard.timeWon')}</span>
                        <span className="font-bold text-xs text-[var(--green-500)] font-mono">
                          {userWon.formatted}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
