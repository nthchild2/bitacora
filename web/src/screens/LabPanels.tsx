interface Panel { columns: string[]; rows: Record<string, string | number | null>[] }
export interface Serology { test: string; dates: string | null; result: string | null; state: string | null }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "apr_2024" -> "Apr 2024" */
const title = (col: string) => col.split('_').map(w => (MONTHS.includes(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');

/** A panel kept as one row per marker, with a value and a range for each date it was run. */
export function MarkerPanel({ name, panel }: { name: string; panel: Panel | null }) {
  if (!panel || !panel.rows.length) return null;
  const [first, ...rest] = panel.columns;
  // a value column is followed by the column holding its range, named with the same first word
  const runs = rest.filter(c => !/_range$/.test(c) && c !== 'high').map(c => ({ value: c, range: rest.find(r => /_range$/.test(r) && r.split('_')[0] === c.split('_')[0]) }));
  const flagged = (r: Panel['rows'][number]) => panel.columns.includes('high') && Number(r.high) === 1;
  return (
    <section className="surface">
      <div className="surface-head"><h2>{name}</h2><span>{panel.rows.length} markers · {runs.length} runs</span></div>
      <div className="table-wrap"><table>
        <thead><tr><th>Marker</th>{runs.map(r => <th key={r.value} className="num">{title(r.value)}</th>)}{runs.some(r => r.range) && runs.map(r => r.range && <th key={r.range} className="num">Range · {title(r.value)}</th>)}<th /></tr></thead>
        <tbody>{panel.rows.map((r, i) => (
          <tr key={i}>
            <td><b style={{ fontWeight: 650 }}>{r[first]}</b></td>
            {runs.map(c => <td key={c.value} className="num">{r[c.value] ?? '–'}</td>)}
            {runs.some(c => c.range) && runs.map(c => c.range && <td key={c.range} className="num muted">{r[c.range] || '–'}</td>)}
            <td>{flagged(r) && <span className="pill high">▲ High</span>}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}

const STATE: Record<string, [string, string]> = { high: ['pill high', 'Reactive'], low: ['pill low', 'Low'], warn: ['pill', 'Check'] };
/** Tests whose result is a word, not a number: what was tested, what it said, and when. */
export function WordPanel({ name, rows }: { name: string; rows: Serology[] }) {
  if (!rows.length) return null;
  return (
    <section className="surface">
      <div className="surface-head"><h2>{name}</h2><span>{rows.length} tests</span></div>
      <div className="table-wrap"><table>
        <thead><tr><th>Test</th><th>Result</th><th>Dates</th><th /></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i}>
            <td style={{ whiteSpace: 'nowrap' }}><b style={{ fontWeight: 650 }}>{r.test}</b></td><td>{r.result}</td><td className="muted small">{r.dates}</td>
            <td>{r.state && STATE[r.state] ? <span className={STATE[r.state][0]}>{STATE[r.state][1]}</span> : null}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}
