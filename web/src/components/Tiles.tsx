import { useApi, type Series } from '../lib/api';
import { Tile } from '../screens/Today';

/** A row of headline measures, each linking to its chart. Measures the vault doesn't have are left out. */
export function Tiles({ ids, today }: { ids: string[]; today: string }) {
  const { data } = useApi<Series[]>(`/api/series?ids=${encodeURIComponent(ids.join(','))}`);
  const shown = (data ?? []).filter(s => !s.missing && s.rows?.length);
  if (data && !shown.length) return null;
  return <section className="grid g4" aria-label="Headline measures">{(data ? shown : ids.map(id => ({ id } as Series))).map(s => <Tile key={s.id} s={s} today={today} />)}</section>;
}
