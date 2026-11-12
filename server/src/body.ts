// Body: what a glucose meter and the watch's microphone recorded, reading by reading.
// Weight, body fat and the other daily measures come from the cache like every other measure.
import type { Vault } from './vault.ts';
import { cached } from './memo.ts';

type Row = Record<string, any>;
const all = (db: Vault['db'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const MEAL: Record<string, string> = { '1': 'Before a meal', '2': 'After a meal' };

export function body(v: Vault) {
  return cached(v, 'body', () => {
    if (!v.has('records')) return { glucose: [], loud: [] };
    const meta = (key: string) => (v.has('record_meta') ? `(SELECT m.value FROM record_meta m WHERE m.record_id = r.id AND m.key='${key}')` : 'NULL');
    // each reading from a glucose meter, as it was entered
    const glucose = all(v.db, `SELECT r.start, r.value, r.unit, r.source, ${meta('HKBloodGlucoseMealTime')} AS meal FROM records r WHERE r.type='BloodGlucose' AND r.value IS NOT NULL ORDER BY r.start`)
      .map(r => ({ time: (r.start as string).slice(0, 16), value: r.value as number, unit: (r.unit as string | null) ?? 'mg/dL', source: r.source as string | null, meal: MEAL[r.meal as string] ?? null }));
    // each time the watch flagged loud surroundings: how long it lasted, and the level the watch gave
    const loud = all(v.db, `SELECT r.start, (r.end_utc - r.start_utc) / 60.0 AS minutes, ${meta('HKMetadataKeyAudioExposureLevel')} AS level FROM records r WHERE r.type='AudioExposureEvent' ORDER BY r.start`)
      .map(r => { const db = parseFloat(r.level ?? ''); return { time: (r.start as string).slice(0, 16), minutes: r.minutes != null ? Math.round(r.minutes * 10) / 10 : null, db: Number.isFinite(db) ? Math.round(db * 10) / 10 : null }; });
    return { glucose, loud };
  });
}
