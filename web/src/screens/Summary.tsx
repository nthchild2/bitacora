import { useState } from 'react';
import { fmtDate, href, PageHead, useApi } from 'vault-kit/ui';
import { DocLink, openDoc } from '../components/DocPanel';
import { BasisLegend, BasisMark } from '../components/Basis';
import { fmtSince, initials, period, plural, type Basis, type Clinician, type Condition, type Contact, type Fact, type ProfileData, type SummaryData } from '../lib/profile';

interface Recorded { me: { key: string; value: string }[]; zones: { home: string | null; first: string | null; last: string | null; away: { zone: string; from: string; to: string; days: number }[]; clock?: { zone: string; from: string; to: string; moved: number; evidence: string }[] } }
const STATES: [Condition['state'], string, string][] = [['active', 'Active', 'var(--brand)'], ['watch', 'Being looked into', 'var(--warn)'], ['past', 'Past', 'var(--text-3)']];
const words = (s: string) => s.replace(/(?<=[a-zA-Z])(?=[A-Z][a-z])/g, ' ').replace(/^(.)(.*)$/, (_, a, b) => a + b.toLowerCase());
const place = (zone: string) => zone.split('/').pop()!.replace(/_/g, ' ');
const span = (a: string, b: string) => (a === b ? fmtDate(a) : a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8)}–${fmtDate(b)}` : `${fmtDate(a)} – ${fmtDate(b)}`);

/** Who the record is about: the person at a glance, their conditions with the evidence for each, treatment, surgeries, care team, and what the devices themselves hold. */
export function Summary() {
  const { data: prof } = useApi<ProfileData & { recorded?: Recorded; modules?: { name: string; title: string; tables: string; about: string }[] }>('/api/profile');
  const { data: sum } = useApi<SummaryData>('/api/summary');
  const [showOthers, setShowOthers] = useState(false);
  if (!prof || !sum) return <><PageHead title="Profile" /><p className="muted">Loading…</p></>;
  const get = (k: string) => prof.facts.find(f => f.key === k);
  const name = get('name')?.value;
  const figs = ['age', 'height_cm', 'weight', 'bmi', 'blood_type', 'birth_date'].map(get).filter(Boolean) as Fact[];
  const rest = prof.facts.filter(f => !['name', 'sex', 'location', 'altitude_m', ...figs.map(x => x.key)].includes(f.key));
  const used = new Set<Basis>([...prof.facts.map(f => f.basis), ...sum.conditions.map(c => c.basis), ...sum.current.map(m => m.basis)]);
  const rec = prof.recorded;

  return (
    <div className="page">
      <PageHead title="Profile"><a className="chipbtn" href={href('/about')}>Tell us about you</a><BasisLegend used={used} /></PageHead>

      <div className="cols-hero">
        <section className="surface hero pf-hero">
          <div className="pf-id">
            <div className="pf-avatar" aria-hidden>{name ? initials(name) : ''}</div>
            <div>
              <h2>{name ?? 'Profile'}</h2>
              <p>{[get('sex')?.value, get('location')?.value, get('altitude_m')?.value].filter(Boolean).join(' · ')}</p>
            </div>
          </div>
          <div className="herofigs pf-figs">
            {figs.map(f => (
              <div key={f.key} className="herofig">
                <span>{f.key === 'age' ? 'Age' : f.label}<BasisMark b={f.basis} style={{ marginLeft: 6 }} /></span>
                <b>{f.key === 'age' ? `${f.value} years` : f.value}</b>
                <small>{f.detail ?? ' '}</small>
              </div>
            ))}
          </div>
        </section>

        <section className="surface">
          <header><h2>Taking now</h2><a href={href('/medications')}>All treatments</a></header>
          <div className="stack">
            {sum.current.map(m => (
              <div key={m.name} className="pf-med">
                <span><b title={m.name}>{m.name}</b>{m.group && <small>{m.group}</small>}</span>
                <span className="pf-since">{m.since ? `since ${m.approx ? 'about ' : ''}${fmtDate(m.since)}` : 'start not known'}<BasisMark b={m.basis} style={{ marginLeft: 8 }} /></span>
              </div>
            ))}
            {sum.current.length === 0 && <p className="muted">Nothing running now.</p>}
          </div>
        </section>
      </div>

      <div className="pf-cols">
        <section className="surface">
          <header><h2>Conditions</h2><span>{sum.conditions.length}</span></header>
          {STATES.map(([st, label, color]) => {
            const cs = sum.conditions.filter(c => c.state === st);
            if (!cs.length) return null;
            return (
              <div key={st} className="pf-group">
                <h3><i style={{ background: color }} />{label} · {cs.length}</h3>
                {cs.map(c => <ConditionRow key={c.name} c={c} />)}
              </div>
            );
          })}
        </section>

        <div className="pf-side">
          {rest.length > 0 && (
            <section className="surface">
              <header><h2>Background</h2></header>
              {rest.map(f => (
                <div key={f.key} className="kv-row">
                  <span className="muted">{f.label}</span>
                  <span className="kv-right"><b style={{ fontWeight: 650 }}>{f.value}</b>{f.detail && <span className="small muted">&nbsp;· {f.detail}</span>}<BasisMark b={f.basis} style={{ marginLeft: 8 }} /></span>
                </div>
              ))}
            </section>
          )}

          {prof.surgeries.length > 0 && (
            <section className="surface">
              <header><h2>Surgeries and procedures</h2><span>{prof.surgeries.length}</span></header>
              {prof.surgeries.map(x => (
                <div key={x.name} className="pf-surgery">
                  <time>{x.date ? (x.date.length === 10 ? fmtDate(x.date) : fmtSince(x.date)) : '—'}</time>
                  <div>
                    <b>{x.name}</b>
                    {x.detail && <p>{x.detail}</p>}
                    <small>{[x.by, x.where, x.date_note].filter(Boolean).join(' · ')}{x.source_file && <>{(x.by || x.where || x.date_note) ? ' · ' : ''}<DocLink file={x.source_file}>Report</DocLink></>}</small>
                  </div>
                </div>
              ))}
            </section>
          )}

          {rec && (rec.me.length > 0 || rec.zones.home) && (
            <section className="surface">
              <header><h2>Held by your devices</h2></header>
              {rec.me.map(m => <div key={m.key} className="kv-row"><span className="muted">{words(m.key)}</span><b style={{ fontWeight: 650 }}>{/^\d{4}-\d{2}-\d{2}$/.test(m.value) ? fmtDate(m.value) : words(m.value)}</b></div>)}
              {rec.zones.home && <div className="kv-row"><span className="muted">Time zone slept in</span><span className="kv-right"><b style={{ fontWeight: 650 }}>{place(rec.zones.home)}</b>{rec.zones.first && rec.zones.last && <span className="small muted">&nbsp;· {span(rec.zones.first, rec.zones.last)}</span>}</span></div>}
              {(rec.zones.clock ?? []).map((z, i) => <div key={`c${i}`} className="kv-row" title={z.evidence}><span className="muted">On local clock</span><span className="kv-right"><b style={{ fontWeight: 650 }}>{place(z.zone)}</b><span className="small muted">&nbsp;· {span(z.from.slice(0, 10), z.to.slice(0, 10))} · {z.moved.toLocaleString('en-US')} readings moved</span></span></div>)}
              {rec.zones.away.map((z, i) => <div key={i} className="kv-row"><span className="muted">Away</span><span className="kv-right"><b style={{ fontWeight: 650 }}>{place(z.zone)}</b><span className="small muted">&nbsp;· {span(z.from, z.to)} · {z.days} nights</span></span></div>)}
            </section>
          )}
        </div>
      </div>

      {prof.careTeam.length > 0 && (
        <section className="surface">
          <header>
            <h2>Care team</h2>
            {prof.otherClinicians.length > 0 && <button className="chipbtn" onClick={() => setShowOthers(s => !s)} aria-expanded={showOthers}>{showOthers ? 'Hide' : 'Show'} {prof.otherClinicians.length} other clinicians</button>}
          </header>
          <div className="pf-team">{prof.careTeam.map(c => <ClinicianCard key={c.name} c={c} />)}</div>
          {showOthers && <><h3 className="pf-others">Other clinicians on your documents</h3><div className="pf-team">{prof.otherClinicians.map(c => <ClinicianCard key={c.name} c={c} other />)}</div></>}
        </section>
      )}

      {(prof.modules?.length ?? 0) > 0 && (
        <section className="surface">
          <header><h2>Optional parts of this record</h2><span>{prof.modules!.length}</span></header>
          {prof.modules!.map(m => <div key={m.name} className="kv-row"><span><b style={{ fontWeight: 650 }}>{m.title}</b><span className="muted"> · {m.about}</span></span><span className="kv-right small muted">{m.tables.split(', ').length} {m.tables.includes(',') ? 'tables' : 'table'}</span></div>)}
        </section>
      )}

      {(prof.contacts?.length ?? 0) > 0 && (
        <section className="surface">
          <header><h2>Contacts</h2><span>{prof.contacts!.length}</span></header>
          <div className="pf-team">{prof.contacts!.map(c => <ContactCard key={c.name} c={c} />)}</div>
        </section>
      )}
    </div>
  );
}

function ConditionRow({ c }: { c: Condition }) {
  const [open, setOpen] = useState(false);
  const hasEvidence = c.eventCount + c.documentCount + c.metrics.length > 0;
  return (
    <div className="pf-cond">
      <button onClick={() => hasEvidence && setOpen(o => !o)} aria-expanded={hasEvidence ? open : undefined} style={{ cursor: hasEvidence ? 'pointer' : 'default' }}>
        <span><b>{c.name}</b>{c.status && <small>{c.status}</small>}</span>
        <span className="pf-since">{c.since && `since ${fmtSince(c.since)}`}<BasisMark b={c.basis} style={{ marginLeft: 8 }} />{hasEvidence && <em aria-hidden>{open ? '−' : '+'}</em>}</span>
      </button>
      {open && (
        <div className="pf-evidence">
          {c.metrics.length > 0 && <a className="chipbtn" href={href('/compare', { m: c.metrics.map(m => m.id).join(','), c: c.metrics.map((_, i) => String(i)).join(','), r: 'all' })}>Chart {c.metrics.map(m => m.label).join(', ')} →</a>}
          {c.events.length > 0 && (
            <div>
              <h4>On the timeline{c.eventCount > c.events.length ? ` · latest ${c.events.length} of ${c.eventCount}` : ` · ${c.eventCount}`}</h4>
              {c.events.map((e, i) => <div key={i} className="ev-row"><span className="small muted num">{fmtDate(e.date)}</span><span>{e.title}{e.file && /\.pdf$/i.test(e.file) && <> · <DocLink file={e.file}>Source</DocLink></>}</span></div>)}
            </div>
          )}
          {c.documents.length > 0 && (
            <div>
              <h4>Documents{c.documentCount > c.documents.length ? ` · latest ${c.documents.length} of ${c.documentCount}` : ` · ${c.documentCount}`}</h4>
              {c.documents.map(d => <div key={d.file} className="ev-row"><span className="small muted num">{d.date ? fmtDate(d.date) : 'Undated'}</span><a href="#" onClick={e => { e.preventDefault(); openDoc(d.file); }}>{d.title ?? d.kind}</a></div>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ClinicianCard({ c, other }: { c: Clinician; other?: boolean }) {
  const count = other ? plural(c.documents, 'report') : c.appointments ? `${plural(c.appointments, 'appointment')}${c.lastAppointment ? ` · last ${fmtDate(c.lastAppointment)}` : ''}` : null;
  return (
    <div className="pf-clin">
      <div className="pf-avatar sm" aria-hidden>{c.organization ? '+' : initials(c.name)}</div>
      <div>
        <b>{c.name}</b>
        <span>{[c.role, c.note].filter(Boolean).join(' · ')}</span>
        <small>{[period(c.first, c.last), count].filter(Boolean).join(' · ')}</small>
        <Reach phones={c.phones} emails={c.emails} links={c.links} />
      </div>
    </div>
  );
}

function ContactCard({ c }: { c: Contact }) {
  return (
    <div className="pf-clin">
      <div className="pf-avatar sm" aria-hidden>{initials(c.name.replace(/^(Dra?|Psic)\.\s*/, ''))}</div>
      <div>
        <b title={c.name}>{c.name}</b>
        <span>{[c.role && c.role.replace(/^./, x => x.toUpperCase()), c.organization].filter(Boolean).join(' · ')}</span>
        {(c.sharedBy || c.sharedOn) && <small>{[c.sharedBy && `From ${c.sharedBy}`, c.sharedOn && fmtDate(c.sharedOn)].filter(Boolean).join(' · ')}</small>}
        <Reach phones={c.phones} emails={c.emails} links={c.links} />
      </div>
    </div>
  );
}

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
/** The ways to reach someone, each one a link that calls, writes or opens. */
function Reach({ phones = [], emails = [], links = [] }: { phones?: string[]; emails?: string[]; links?: string[] }) {
  if (!phones.length && !emails.length && !links.length) return null;
  return (
    <p className="pf-reach">
      {phones.map(p => <a key={p} href={`tel:${p.replace(/[^\d+]/g, '')}`}>{p}</a>)}
      {emails.map(e => <a key={e} href={`mailto:${e}`}>{e}</a>)}
      {links.map(u => <a key={u} href={u} target="_blank" rel="noreferrer">{host(u)}</a>)}
    </p>
  );
}
