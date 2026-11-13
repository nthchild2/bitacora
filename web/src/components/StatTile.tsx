import { StatTile as Tile, href, useApi, type IconName, type Look, type Period } from 'vault-kit/ui';
import type { Series } from '../lib/api';

const LOOK: Record<string, Look> = {
  Heart: { color: 'var(--c-heart)', icon: 'heart' }, Sleep: { color: 'var(--c-sleep)', icon: 'moon' }, 'Sleep apnea': { color: 'var(--c-air)', icon: 'wind' }, Respiratory: { color: 'var(--c-air)', icon: 'wind' },
  Activity: { color: 'var(--c-move)', icon: 'steps' }, Mobility: { color: 'var(--c-move)', icon: 'steps' }, Body: { color: 'var(--c-body)', icon: 'scale' }, Metabolic: { color: 'var(--c-lab)', icon: 'flask' },
};
/** The colour and icon a measure wears everywhere, decided by its group. */
export const lookOf = (group: string, id: string) => (id.includes('Variability') ? { color: 'var(--c-sleep)', icon: 'pulse' as IconName } : LOOK[group] ?? { color: 'var(--brand)', icon: 'trends' as IconName });

/** A row of measures as tiles, each in its own colour and opening on Trends. Measures the vault doesn't have are left out. */
export function StatTiles({ ids, today, period }: { ids: string[]; today: string; period: Period }) {
  const { data } = useApi<Series[]>(`/api/series?ids=${encodeURIComponent(ids.join(','))}`);
  const shown = (data ?? []).filter(s => !s.missing && s.rows?.length);
  if (!shown.length) return null;
  return <div className="cols-4">{shown.map(s => <Tile key={s.id} s={s} today={today} period={period} look={lookOf(s.group, s.id)} link={r => href('/compare', { m: s.id, r })} />)}</div>;
}
