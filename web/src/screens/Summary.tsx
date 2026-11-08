import { useState } from 'react';
import { useApi } from '../lib/api';
import { fmtDate } from '../lib/format';
import { href } from '../lib/router';
import { DocLink, openDoc } from '../components/DocPanel';
import { BasisLegend, BasisMark } from '../components/Basis';
import { fmtSince, initials, period, plural, type Basis, type Clinician, type Condition, type ProfileData, type SummaryData } from '../lib/profile';

const STATES: [Condition['state'], string][] = [['active', 'Active'], ['watch', 'Being looked into'], ['past', 'Past']];

export function Summary() {
  const { data: prof } = useApi<ProfileData>('/api/profile');
  const { data: sum } = useApi<SummaryData>('/api/summary');
  const [showOthers, setShowOthers] = useState(false);
  if (!prof || !sum) return <div className="page"><h1>Summary</h1><p className="muted">Loading…</p></div>;
  const get = (k: string) => prof.facts.find(f => f.key === k);
  const name = get('name')?.value;
  const line = [get('age') && `${get('age')!.value} years old`, get('sex')?.value, get('location')?.value, get('altitude_m')?.value].filter(Boolean).join(' · ');
  const basics = ['birth_date', 'height_cm', 'weight', 'bmi', 'blood_type'].map(get).filter(Boolean) as NonNullable<ReturnType<typeof get>>[];
  const background = prof.facts.filter(f => f.section === 'background');
  const other = prof.facts.filter(f => !['identity', 'basics', 'background'].includes(f.section));
  const used = new Set<Basis>([...prof.facts.map(f => f.basis), ...sum.conditions.map(c => c.basis), ...sum.current.map(m => m.basis)]);

  return (
    <div className="page">
      <section className="card summary-head">
        <div className="avatar lg" aria-hidden>{name ? initials(name) : '?'}</div>
        <div style={{ minWidth: 0 }}>
          <h1 style={{ fontSize: 24 }}>{name ?? 'Summary'}</h1>
          <div style={{ color: 'var(--ink-2)', marginTop: 2 }}>{line}</div>
        </div>
        <BasisLegend used={used} />
      </section>

      <div className="grid summary-grid">
        <section className="card">
          <div className="card-head"><h2>Conditions</h2><span className="small muted">{sum.conditions.filter(c => c.state === 'active').length} active</span></div>
          {STATES.map(([st, label]) => {
            const cs = sum.conditions.filter(c => c.state === st);
            if (!cs.length) return null;
            return (
              <div key={st} style={{ marginTop: 6 }}>
                <h3 style={{ padding: '8px 0 4px' }}>{label}</h3>
                {cs.map(c => <ConditionRow key={c.name} c={c} />)}
              </div>
            );
          })}
        </section>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          {sum.current.length > 0 && (
            <section className="card">
              <div className="card-head"><h2>Current treatment</h2></div>
              {sum.current.map(m => (
                <div key={m.name} className="kv-row">
                  <span style={{ minWidth: 0 }}><b style={{ fontWeight: 600 }}>{m.name}</b>{m.group && <span className="small muted"> · {m.group}</span>}</span>
                  <span className="small muted kv-right">since {m.approx ? 'about ' : ''}{fmtDate(m.since)}<BasisMark b={m.basis} style={{ marginLeft: 8 }} /></span>
                </div>
              ))}
            </section>
          )}

          <section className="card">
            <div className="card-head"><h2>Basics</h2></div>
            {basics.map(f => (
              <div key={f.key} className="kv-row">
                <span className="muted">{f.label}</span>
                <span className="kv-right"><b style={{ fontWeight: 600 }}>{f.value}</b>{f.detail && <span className="small muted"> · {f.detail}</span>}<BasisMark b={f.basis} style={{ marginLeft: 8 }} /></span>
              </div>
            ))}
            {[...background, ...other].map(f => (
              <div key={f.key} className="kv-row">
                <span className="muted">{f.label}</span>
                <span className="kv-right"><b style={{ fontWeight: 600 }}>{f.value}</b><BasisMark b={f.basis} style={{ marginLeft: 8 }} /></span>
              </div>
            ))}
          </section>

          {prof.surgeries.length > 0 && (
            <section className="card">
              <div className="card-head"><h2>Surgeries and procedures</h2></div>
              {prof.surgeries.map(x => (
                <div key={x.name} className="kv-row" style={{ alignItems: 'baseline' }}>
                  <span style={{ minWidth: 0 }}>
                    <b style={{ fontWeight: 600 }}>{x.name}</b>
                    {(x.by || x.date_note) && <span className="small muted" style={{ display: 'block' }}>{[x.by, x.date_note].filter(Boolean).join(' · ')}</span>}
                  </span>
                  <span className="small kv-right" style={{ color: 'var(--ink-2)' }}>{x.date ? (x.date.length === 10 ? fmtDate(x.date) : fmtSince(x.date)) : '—'}{x.source_file && <> · <DocLink file={x.source_file}>Report</DocLink></>}</span>
                </div>
              ))}
            </section>
          )}

          {prof.careTeam.length > 0 && (
            <section className="card">
              <div className="card-head"><h2>Care team</h2></div>
              {prof.careTeam.map(c => <ClinicianRow key={c.name} c={c} />)}
              {prof.otherClinicians.length > 0 && (
                <>
                  <button className="btn ghost" style={{ marginTop: 6, padding: '4px 0' }} onClick={() => setShowOthers(s => !s)} aria-expanded={showOthers}>{showOthers ? '▾' : '▸'} Other clinicians ({prof.otherClinicians.length})</button>
                  {showOthers && prof.otherClinicians.map(c => <ClinicianRow key={c.name} c={c} other />)}
                </>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function ConditionRow({ c }: { c: Condition }) {
  const [open, setOpen] = useState(false);
  const hasEvidence = c.eventCount + c.documentCount + c.metrics.length > 0;
  return (
    <div className="cond-row">
      <button className="cond-head" onClick={() => hasEvidence && setOpen(o => !o)} aria-expanded={hasEvidence ? open : undefined} style={{ cursor: hasEvidence ? 'pointer' : 'default' }}>
        <span className="cond-caret" aria-hidden>{hasEvidence ? (open ? '▾' : '▸') : ''}</span>
        <span style={{ minWidth: 0 }}>
          <b style={{ fontWeight: 600 }}>{c.name}</b>
          {c.status && <span className="small" style={{ display: 'block', color: 'var(--ink-2)' }}>{c.status}</span>}
        </span>
        <span className="small muted" style={{ whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 8 }}>{c.since && `since ${fmtSince(c.since)}`}<BasisMark b={c.basis} /></span>
      </button>
      {open && (
        <div className="cond-body">
          {c.metrics.length > 0 && (
            <a className="btn" href={href('/compare', { m: c.metrics.map(m => m.id).join(','), c: c.metrics.map((_, i) => String(i)).join(','), r: 'all' })}>Chart {c.metrics.map(m => m.label).join(', ')} →</a>
          )}
          {c.events.length > 0 && (
            <div>
              <h3 style={{ margin: '10px 0 2px' }}>On the timeline{c.eventCount > c.events.length ? ` (latest ${c.events.length} of ${c.eventCount})` : ''}</h3>
              {c.events.map((e, i) => (
                <div key={i} className="ev-row"><span className="small muted num">{fmtDate(e.date)}</span><span>{e.title}{e.file && /\.pdf$/i.test(e.file) && <> · <DocLink file={e.file}>Source</DocLink></>}</span></div>
              ))}
            </div>
          )}
          {c.documents.length > 0 && (
            <div>
              <h3 style={{ margin: '10px 0 2px' }}>Documents{c.documentCount > c.documents.length ? ` (latest ${c.documents.length} of ${c.documentCount})` : ''}</h3>
              {c.documents.map(d => (
                <div key={d.file} className="ev-row"><span className="small muted num">{d.date ? fmtDate(d.date) : 'Undated'}</span><a href="#" onClick={e => { e.preventDefault(); openDoc(d.file); }}>{d.title ?? d.kind}</a></div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ClinicianRow({ c, other }: { c: Clinician; other?: boolean }) {
  const right = other ? plural(c.documents, 'report') : c.appointments ? `${plural(c.appointments, 'appointment')}${c.lastAppointment ? ` · last ${fmtDate(c.lastAppointment)}` : ''}` : null;
  return (
    <div className="clin-row">
      <div className="avatar" aria-hidden>{c.organization ? '+' : initials(c.name)}</div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>{c.name}</div>
        <div className="small" style={{ color: 'var(--ink-2)' }}>{[c.role, c.note, period(c.first, c.last)].filter(Boolean).join(' · ')}</div>
        {right && <div className="small muted">{right}</div>}
      </div>
    </div>
  );
}
