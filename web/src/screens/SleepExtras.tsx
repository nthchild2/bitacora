import { fmtDate, fmtNum } from 'vault-kit/ui';
import { DocLink } from '../components/DocPanel';

export interface SleepTest { file: string; title: string | null; date: string | null; device: string | null; hours: number | null; ahi: number | null; odi: number | null; mean: number | null; lowest: number | null; under88: number | null; obstructive: number | null; central: number | null; hypopneas: number | null }
export interface Machine { nights: number; hours: number; first: string; last: string; ahi: number; central: number; obstructive: number; hypopnea: number }
export interface OxygenGroup { group: 'before' | 'mask' | 'off'; n: number; median: number; lowest: number; under90: number; under88: number }

const GROUP: Record<OxygenGroup['group'], string> = { before: 'Before the machine', mask: 'With the mask on', off: 'With the mask off' };
const dash = '–';

/** A sleep test beside what the machine and the watch have recorded since: the same measures, each from the device that took it. */
export function TestCompare({ tests, machine, oxygen }: { tests: SleepTest[]; machine: Machine | null; oxygen: OxygenGroup[] }) {
  const mask = oxygen.find(g => g.group === 'mask');
  return (
    <>
      {tests.map(x => {
        const rate = (count: number | null) => (count == null ? dash : x.hours ? `${fmtNum(count / x.hours, 1)} · ${count.toLocaleString('en-US')} in all` : count.toLocaleString('en-US'));
        const rows: [string, string, string, string][] = [
          ['Breathing events an hour', x.ahi != null ? fmtNum(x.ahi, 1) : dash, machine ? fmtNum(machine.ahi, 1) : dash, dash],
          ['Obstructive apneas an hour', rate(x.obstructive), machine ? fmtNum(machine.obstructive, 1) : dash, dash],
          ['Central apneas an hour', rate(x.central), machine ? fmtNum(machine.central, 1) : dash, dash],
          ['Hypopneas an hour', rate(x.hypopneas), machine ? fmtNum(machine.hypopnea, 1) : dash, dash],
          ['Oxygen drops an hour', x.odi != null ? fmtNum(x.odi, 1) : dash, dash, dash],
          ['Average blood oxygen', x.mean != null ? `${fmtNum(x.mean, 0)}%` : dash, dash, mask ? `${fmtNum(mask.median, 0)}% median` : dash],
          ['Lowest blood oxygen', x.lowest != null ? `${fmtNum(x.lowest, 0)}%` : dash, dash, mask ? `${fmtNum(mask.lowest, 0)}%` : dash],
          ['Time or readings under 88%', x.under88 != null ? `${fmtNum(x.under88, 0)}% of the night` : dash, dash, mask ? `${fmtNum(mask.under88, 1)}% of readings` : dash],
        ];
        const shown = rows.filter(r => r.slice(1).some(c => c !== dash));
        return (
          <section key={x.file} className="surface">
            <div className="surface-head"><h2>{machine ? 'Sleep test and the machine' : 'Sleep test'}</h2><span>{[x.device, x.hours ? `${Math.floor(x.hours)} h ${Math.round((x.hours % 1) * 60)} min recorded` : null].filter(Boolean).join(' · ')}{' · '}<DocLink file={x.file}>Report</DocLink></span></div>
            <div className="table-wrap"><table>
              <thead><tr><th>Measure</th><th className="num">Sleep test{x.date ? ` · ${fmtDate(x.date)}` : ''}</th>{machine && <th className="num">Machine · {machine.nights.toLocaleString('en-US')} nights on the mask</th>}{mask && <th className="num">Watch · asleep with the mask on</th>}</tr></thead>
              <tbody>{shown.map(r => <tr key={r[0]}><td>{r[0]}</td><td className="num"><b style={{ fontWeight: 650 }}>{r[1]}</b></td>{machine && <td className="num">{r[2]}</td>}{mask && <td className="num">{r[3]}</td>}</tr>)}</tbody>
            </table></div>
          </section>
        );
      })}
    </>
  );
}

/** Blood oxygen while asleep, from the watch: before the machine's first night, and since then with the mask on and off. */
export function OxygenGroups({ rows }: { rows: OxygenGroup[] }) {
  return (
    <section className="surface">
      <div className="surface-head"><h2>Blood oxygen asleep, with and without the mask</h2><span>Watch readings</span></div>
      <div className="table-wrap"><table>
        <thead><tr><th>When</th><th className="num">Readings</th><th className="num">Median</th><th className="num">Lowest</th><th className="num">Under 90%</th><th className="num">Under 88%</th></tr></thead>
        <tbody>{rows.map(g => <tr key={g.group}><td>{GROUP[g.group]}</td><td className="num">{g.n.toLocaleString('en-US')}</td><td className="num"><b style={{ fontWeight: 650 }}>{fmtNum(g.median, 0)}%</b></td><td className="num">{fmtNum(g.lowest, 0)}%</td><td className="num">{fmtNum(g.under90, 1)}%</td><td className="num">{fmtNum(g.under88, 1)}%</td></tr>)}</tbody>
      </table></div>
    </section>
  );
}
