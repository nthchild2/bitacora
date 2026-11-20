// Lab panels, built from results: every result the catalogue matched carries a standard test and panel (std_test, std_panel), and a word
// result one standard wording (std_value). A panel of numbers is shown as a table of markers by date, and a panel of words as each test
// with its dates and what it said. Nothing here knows a particular panel; the catalogue in the pipeline decides which results belong together.
import type { Vault } from 'vault-kit/server';

type Row = Record<string, any>;
const all = (db: Vault['db'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d: string) => `${+d.slice(8, 10)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;

/** Dates as a report writes them, a year at a time: "28 Apr, 5 May & 14 May 2022 · 15 Dec 2022". */
export function dateList(dates: string[]) {
  const years = new Map<string, string[]>();
  for (const d of [...new Set(dates)].sort()) (years.get(d.slice(0, 4)) ?? years.set(d.slice(0, 4), []).get(d.slice(0, 4))!).push(`${+d.slice(8, 10)} ${MON[+d.slice(5, 7) - 1]}`);
  return [...years].map(([y, ds]) => `${ds.length > 1 ? `${ds.slice(0, -1).join(', ')} & ${ds[ds.length - 1]}` : ds[0]} ${y}`).join(' · ');
}

export type MarkerPanel = { name: string; kind: 'markers'; columns: string[]; rows: Row[] };
export type WordPanel = { name: string; kind: 'words'; rows: { test: string; dates: string; result: string; state: string | null }[] };

/** Whether this vault's results carry the catalogue's standard names. */
export const stdCols = (v: Vault) => v.has('results') && all(v.db, 'PRAGMA table_info(results)').some(c => c.name === 'std_panel');

export function labPanels(v: Vault): (MarkerPanel | WordPanel)[] {
  if (!stdCols(v)) return [];
  // the panels the catalogue marks to be drawn as a table of their own, and how; a vault from before lab_panels shows every catalogued panel
  const show = v.has('lab_panels') ? new Map(all(v.db, 'SELECT name, show FROM lab_panels WHERE show IS NOT NULL').map(r => [r.name as string, r.show as string])) : null;
  const rows = all(v.db, `SELECT std_panel AS panel, std_test AS test, std_rank AS rank, std_value AS word, date, value_num, value_text, unit, ref, flag
    FROM results WHERE std_panel IS NOT NULL AND date IS NOT NULL ORDER BY std_rank, date`);
  const panels = new Map<string, Row[]>();
  for (const r of rows) (panels.get(r.panel) ?? panels.set(r.panel, []).get(r.panel)!).push(r);
  return [...panels].filter(([name]) => !show || show.has(name)).map(([name, rs]) => {
    const tests = new Map<string, Row[]>();
    for (const r of rs) (tests.get(r.test) ?? tests.set(r.test, []).get(r.test)!).push(r);
    // a panel is numbers when every result in it is a number; any result in words makes it a panel of words
    if (show ? show.get(name) === 'markers' : rs.every(r => r.value_num != null && r.value_text == null)) {
      const dates = [...new Set(rs.map(r => r.date as string))].sort();
      const columns = ['marker', ...dates.map(day), ...dates.map(d => `${day(d)}_range`), 'high'];
      return {
        name, kind: 'markers' as const, columns,
        rows: [...tests].map(([test, ts]) => {
          const row: Row = { marker: test };
          for (const d of dates) {
            const r = ts.find(x => x.date === d);
            row[day(d)] = r ? `${r.value_num}${r.unit ? ` ${r.unit}` : ''}` : null;
            row[`${day(d)}_range`] = r?.ref ?? null;
          }
          row.high = ts[ts.length - 1].flag === 'high' ? 1 : 0;
          return row;
        }),
      };
    }
    return {
      name, kind: 'words' as const,
      rows: [...tests].map(([test, ts]) => {
        const said = new Map<string, string[]>();   // each wording with the dates it was given
        for (const r of ts) { const w = (r.word ?? r.value_text ?? `${r.value_num}${r.unit ? ` ${r.unit}` : ''}`) as string; (said.get(w) ?? said.set(w, []).get(w)!).push(r.date); }
        const n = new Set(ts.map(r => r.date)).size;
        const result = said.size === 1 ? `${[...said.keys()][0]}${n > 1 ? ' every time' : ''}` : [...said].map(([w, ds]) => `${w} (${dateList(ds)})`).join('; ');
        const last = ts[ts.length - 1].date;
        const state = ts.some(r => r.date === last && /^(reactive|positive)$/i.test(r.word ?? '')) ? 'high' : null;
        return { test, dates: dateList(ts.map(r => r.date)), result, state };
      }),
    };
  });
}
