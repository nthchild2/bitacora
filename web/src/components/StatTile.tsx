import { useApi, type Series } from '../lib/api';
import { DAY, fmtDate, fmtNum, fmtShort, t } from '../lib/format';
import { href } from '../lib/router';
import { toPoints } from '../lib/series';
import { Badge, Delta, MiniChart, readings, type IconName, type MiniPoint } from './ui';

export type Period = 'week' | 'month' | 'quarter' | 'half' | 'year';
export const PERIODS: Record<Period, { days: number; span: string; before: string }> = {
  week: { days: 7, span: '7 days', before: 'the week before' }, month: { days: 30, span: '30 days', before: 'the month before' }, quarter: { days: 91, span: '3 months', before: 'the 3 months before' },
  half: { days: 183, span: '6 months', before: 'the 6 months before' }, year: { days: 365, span: '12 months', before: 'the year before' },
};
const LOOK: Record<string, { color: string; icon: IconName }> = {
  Heart: { color: 'var(--c-heart)', icon: 'heart' }, Sleep: { color: 'var(--c-sleep)', icon: 'moon' }, 'Sleep apnea': { color: 'var(--c-air)', icon: 'wind' }, Respiratory: { color: 'var(--c-air)', icon: 'wind' },
  Activity: { color: 'var(--c-move)', icon: 'steps' }, Mobility: { color: 'var(--c-move)', icon: 'steps' }, Body: { color: 'var(--c-body)', icon: 'scale' }, Metabolic: { color: 'var(--c-lab)', icon: 'flask' },
};
/** The colour and icon a measure wears everywhere, decided by its group. */
export const lookOf = (group: string, id: string) => (id.includes('Variability') ? { color: 'var(--c-sleep)', icon: 'pulse' as IconName } : LOOK[group] ?? { color: 'var(--brand)', icon: 'trends' as IconName });
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

/** One measure for a period: its average, how that moved against the period before, and every reading in the period. With enough readings a running average is drawn over them as the trend, and the tile says which. */
export function StatTile({ s, today, period }: { s: Series; today: string; period: Period }) {
  const P = PERIODS[period], T = t(today), pts = toPoints(s);
  const cur = pts.filter(p => p.t > T - P.days * DAY), prev = pts.filter(p => p.t <= T - P.days * DAY && p.t > T - 2 * P.days * DAY);
  const lk = lookOf(s.group, s.id), style = { ['--c' as string]: lk.color };
  if (!cur.length) return <a className="surface stat" href={href('/compare', { m: s.id, r: 'all' })} style={style}><div className="caption"><Badge icon={lk.icon} color={lk.color} />{s.label}</div><p className="muted small" style={{ marginTop: 14 }}>Nothing recorded in the last {P.span}.</p></a>;
  const value = mean(cur.map(p => p.v)), diff = prev.length >= Math.max(3, P.days / 6) ? value - mean(prev.map(p => p.v)) : null;
  const points: MiniPoint[] = cur.map(p => ({ date: p.date, v: p.v }));
  const bars = s.agg === 'sum' && points.length <= 45, win = bars ? 0 : readings(points).win;
  const unit = s.unit && s.unit !== 'steps' ? s.unit : '', fmt = (v: number) => `${fmtNum(v, s.decimals)}${unit ? ' ' + unit : ''}`;
  const what = `${s.label}: ${s.agg === 'sum' ? 'daily average' : 'average'} over ${P.span}`;
  return (
    <a className="surface stat" href={href('/compare', { m: s.id, r: P.days > 183 ? '1y' : P.days > 91 ? '6m' : '3m' })} style={style} title={what}>
      <div className="caption"><Badge icon={lk.icon} color={lk.color} />{s.label}</div>
      <div className="figure">{fmtNum(value, s.decimals)}{unit && <small>{unit}</small>}</div>
      {diff != null ? <Delta diff={Number(diff.toFixed(s.decimals))} text={`${fmtNum(Math.abs(diff), s.decimals)} vs ${P.before}`} tone="var(--c)" /> : <span className="delta">{s.agg === 'sum' ? 'Daily average' : 'Average'} · {P.span}</span>}
      <MiniChart points={points} kind={bars ? 'bars' : 'line'} label={what} fmt={fmt} dateFmt={d => (P.days > 300 ? fmtDate(d).slice(0, -5) : fmtShort(d))} />
      <div className="stat-foot">{points.length} {s.agg === 'sum' ? 'daily totals' : 'readings'}{win ? ` · bold line: ${win}-day average` : ''}</div>
    </a>
  );
}

/** A row of measures as tiles. Measures the vault doesn't have are left out. */
export function StatTiles({ ids, today, period }: { ids: string[]; today: string; period: Period }) {
  const { data } = useApi<Series[]>(`/api/series?ids=${encodeURIComponent(ids.join(','))}`);
  const shown = (data ?? []).filter(s => !s.missing && s.rows?.length);
  if (!shown.length) return null;
  return <div className="cols-4">{shown.map(s => <StatTile key={s.id} s={s} today={today} period={period} />)}</div>;
}
