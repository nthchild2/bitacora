import { useApi } from '../lib/api';
import { ago, fmtDate, fmtMonth, fmtNum } from '../lib/format';
import { go, type Route } from '../lib/router';
import { BasisMark } from '../components/Basis';
import { DocLink } from '../components/DocPanel';
import { fmtSince, type Basis, type Clinician, type CurrentMed, type Fact, type Surgery } from '../lib/profile';
import { PageHead } from '../components/ui';

interface VisitData {
  today: string; facts: Fact[]; surgeries: Surgery[]; careTeam: Clinician[];
  conditions: { name: string; since: string | null; status: string | null; state: 'active' | 'watch' | 'past'; basis: Basis }[]; current: CurrentMed[];
  changes: { date: string; what: string; name: string; approx: boolean; reported: boolean }[];
  labs: { id: string; label: string; unit: string; decimals: number; date: string; value: number; ref_low: number | null; ref_high: number | null; flag: string; file: string | null }[];
  followups: { level: string; title: string; found: string | null; gap: string | null; ask: string | null; date: string | null; file: string | null; reported: number }[];
  symptoms: { area: string; context: string | null; note: string | null; items: string[] }[];
  lists: Record<string, string[]>;
  studies: { date: string; type: string; name: string; result: string | null; file: string | null }[];
}
const SECTIONS: [string, string][] = [['conditions', 'Conditions'], ['current', 'Current treatment'], ['changes', 'Recent changes'], ['basics', 'Basics'], ['surgeries', 'Surgeries'], ['labs', 'Results out of range'],
  ['studies', 'Recent studies'], ['followups', 'To raise'], ['symptoms', 'Symptoms'], ['goals', 'Goals'], ['wanted', 'Tests wanted'], ['unknowns', 'Still unknown'], ['discussed', 'Discussed, not taken'], ['ideas', 'Ideas being explored']];
const range = (lo: number | null, hi: number | null, d: number) => (lo != null && hi != null ? `${fmtNum(lo, d)}–${fmtNum(hi, d)}` : hi != null ? `up to ${fmtNum(hi, d)}` : lo != null ? `${fmtNum(lo, d)} or more` : '');

export function Visit({ route }: { route: Route }) {
  const { data } = useApi<VisitData>('/api/visit');
  const hidden = new Set((route.q.get('hide') ?? '').split(',').filter(Boolean));
  const toggle = (k: string) => { const next = new Set(hidden); if (next.has(k)) next.delete(k); else next.add(k); go('/visit', { hide: [...next].join(',') }, true); };
  if (!data) return <><PageHead title="Visit prep" /><p className="muted">Loading…</p></>;
  const get = (k: string) => data.facts.find(f => f.key === k);
  const who = [get('age') && `${get('age')!.value} years old`, get('sex')?.value, get('birth_date') && `born ${get('birth_date')!.value}`].filter(Boolean).join(' · ');
  const basics = data.facts.filter(f => !['name', 'age', 'sex', 'birth_date'].includes(f.key));
  const has: Record<string, boolean> = {
    conditions: data.conditions.some(c => c.state !== 'past'), current: data.current.length > 0, changes: data.changes.length > 0, basics: basics.length > 0, surgeries: data.surgeries.length > 0, labs: data.labs.length > 0,
    studies: data.studies.length > 0, followups: data.followups.length > 0, symptoms: data.symptoms.length > 0, goals: !!data.lists.goal?.length, wanted: !!data.lists.test_wanted?.length, unknowns: !!data.lists.unknown?.length,
    discussed: !!data.lists.discussed?.length, ideas: !!data.lists.idea?.length,
  };
  const on = (k: string) => has[k] && !hidden.has(k);
  const List = ({ k, items }: { k: string; items: string[] }) => <Section k={k}><ul className="vp-list">{items.map(x => <li key={x}>{x}</li>)}</ul></Section>;
  const Section = ({ k, children, wide }: { k: string; children: React.ReactNode; wide?: boolean }) => (!on(k) ? null : <section className={`vp-sec${wide ? ' wide' : ''}`}><h2>{SECTIONS.find(s => s[0] === k)![1]}</h2>{children}</section>);
  const size: Record<string, number> = {
    conditions: data.conditions.filter(c => c.state !== 'past').length, current: data.current.length, changes: data.changes.length, basics: basics.length, surgeries: data.surgeries.length, labs: data.labs.length,
    studies: data.studies.length, followups: data.followups.length, symptoms: data.symptoms.reduce((n, x) => n + x.items.length, 0), goals: data.lists.goal?.length ?? 0, wanted: data.lists.test_wanted?.length ?? 0,
    unknowns: data.lists.unknown?.length ?? 0, discussed: data.lists.discussed?.length ?? 0, ideas: data.lists.idea?.length ?? 0,
  };
  const shown = SECTIONS.filter(([k]) => on(k)).length, offered = SECTIONS.filter(([k]) => has[k]).length;

  return (
    <div className="page vp">
      <PageHead title="Prepare a visit" sub={`${shown} of ${offered} sections on the page · data to ${fmtDate(data.today)}`} className="no-print">
        <button className="button" onClick={() => print()}>Print or save as PDF</button>
      </PageHead>
      <div className="vp-work">
        <aside className="surface vp-panel no-print">
          <header><h2>On the page</h2><button className="chipbtn" onClick={() => go('/visit', { hide: shown === offered ? SECTIONS.filter(([k]) => has[k]).map(([k]) => k).join(',') : undefined }, true)}>{shown === offered ? 'None' : 'All'}</button></header>
          {SECTIONS.filter(([k]) => has[k]).map(([k, l]) => (
            <button key={k} className="vp-toggle" role="switch" aria-checked={!hidden.has(k)} onClick={() => toggle(k)}>
              <i aria-hidden /><span>{l}</span><small>{size[k]}</small>
            </button>
          ))}
        </aside>
        <div className="surface vp-sheet">
          <div className="vp-head">
            <div><h2>{get('name')?.value ?? 'Health summary'}</h2><p>{who}</p></div>
            <span>Data to {fmtDate(data.today)}</span>
          </div>
      <div className="vp-grid">
        <Section k="conditions">
          {(['active', 'watch'] as const).map(st => { const cs = data.conditions.filter(c => c.state === st); return cs.length > 0 && (
            <div key={st}><h3 style={{ padding: '8px 0 2px' }}>{st === 'active' ? 'Active' : 'Being looked into'}</h3>
              {cs.map(c => <div key={c.name} className="kv-row"><span><b style={{ fontWeight: 600 }}>{c.name}</b>{c.status && <span className="small" style={{ display: 'block', color: 'var(--ink-2)' }}>{c.status}</span>}</span>
                <span className="small muted kv-right" style={{ whiteSpace: 'nowrap' }}>{c.since && `since ${fmtSince(c.since)}`}<BasisMark b={c.basis} style={{ marginLeft: 8 }} /></span></div>)}</div>); })}
        </Section>
        <Section k="current">
          {data.current.map(m => <div key={m.name} className="kv-row"><span><b style={{ fontWeight: 600 }}>{m.name}</b>{m.group && <span className="small muted"> · {m.group}</span>}</span>
            <span className="small muted kv-right" style={{ whiteSpace: 'nowrap' }}>since {m.approx ? `about ${fmtMonth(m.since)}` : fmtDate(m.since)}<BasisMark b={m.basis} style={{ marginLeft: 8 }} /></span></div>)}
        </Section>
        <Section k="changes">
          {data.changes.map((c, i) => <div key={i} className="kv-row"><span><span className="muted">{c.what}</span> <b style={{ fontWeight: 600 }}>{c.name}</b></span>
            <span className="small muted kv-right" style={{ whiteSpace: 'nowrap' }}>{c.approx ? `about ${fmtMonth(c.date)}` : fmtDate(c.date)}<BasisMark b={c.reported ? 'reported' : 'documented'} style={{ marginLeft: 8 }} /></span></div>)}
        </Section>
        <Section k="basics">
          {basics.map(f => <div key={f.key} className="kv-row"><span className="muted">{f.label}</span><span className="kv-right"><b style={{ fontWeight: 600 }}>{f.value}</b>{f.detail && <span className="small muted"> · {f.detail}</span>}<BasisMark b={f.basis} style={{ marginLeft: 8 }} /></span></div>)}
        </Section>
        <Section k="surgeries">
          {data.surgeries.map(x => <div key={x.name} className="kv-row"><span><b style={{ fontWeight: 600 }}>{x.name}</b>{x.by && <span className="small muted" style={{ display: 'block' }}>{x.by}</span>}</span>
            <span className="small kv-right" style={{ color: 'var(--ink-2)', whiteSpace: 'nowrap' }}>{x.date ? (x.date.length === 10 ? fmtDate(x.date) : fmtSince(x.date)) : '—'}</span></div>)}
        </Section>
        <Section k="studies">
          {data.studies.map((x, i) => <div key={i} className="kv-row" style={{ alignItems: 'baseline' }}><span><b style={{ fontWeight: 600 }}>{x.name}</b><span className="small muted"> · {x.type}</span>{x.result && <span className="small" style={{ display: 'block', color: 'var(--ink-2)' }}>{x.result}</span>}</span>
            <span className="small muted kv-right" style={{ whiteSpace: 'nowrap' }}>{fmtDate(x.date)}{x.file && <span className="no-print">&nbsp;· <DocLink file={x.file}>Report</DocLink></span>}</span></div>)}
        </Section>
        <Section k="labs" wide>
          <div className="table-wrap"><table>
            <thead><tr><th>Test</th><th className="num">Result</th><th>Range on the report</th><th /><th>Date</th></tr></thead>
            <tbody>{data.labs.map(o => <tr key={o.id}><td style={{ fontWeight: 600 }}>{o.label}</td><td className="num"><b style={{ fontWeight: 650 }}>{fmtNum(o.value, o.decimals)}</b> <span className="muted small">{o.unit}</span></td>
              <td>{range(o.ref_low, o.ref_high, o.decimals)}</td><td><span className={`pill ${o.flag}`}>{o.flag === 'high' ? '▲ High' : '▼ Low'}</span></td><td style={{ whiteSpace: 'nowrap' }}>{fmtDate(o.date)}<span className="small muted"> · {ago(o.date, data.today)}</span></td></tr>)}</tbody>
          </table></div>
        </Section>
        <Section k="followups" wide>
          {data.followups.map((f, i) => (
            <div key={i} className="vp-follow">
              <div><b style={{ fontWeight: 650 }}>{f.title}</b> {f.level === 'priority' && <span className="pill priority">First</span>}{f.date && <span className="small muted"> · {f.date}</span>}</div>
              {f.found && <div>{f.found}</div>}
              {f.gap && <div style={{ color: 'var(--ink-2)' }}>{f.gap}</div>}
              {f.ask && <div className="vp-ask">{f.ask}</div>}
            </div>
          ))}
        </Section>
        <Section k="symptoms" wide>
          <div className="vp-sym">{data.symptoms.map(s => (
            <div key={s.area}><h3>{s.area}</h3>{s.context && <div className="small muted">{s.context}</div>}<ul className="vp-list">{s.items.map(x => <li key={x}>{x}</li>)}</ul>{s.note && <div className="small" style={{ color: 'var(--ink-2)' }}>{s.note}</div>}</div>
          ))}</div>
        </Section>
        <List k="goals" items={data.lists.goal ?? []} />
        <List k="wanted" items={data.lists.test_wanted ?? []} />
        <List k="unknowns" items={data.lists.unknown ?? []} />
        <List k="discussed" items={data.lists.discussed ?? []} />
        <List k="ideas" items={data.lists.idea ?? []} />
      </div>
        </div>
      </div>
    </div>
  );
}
