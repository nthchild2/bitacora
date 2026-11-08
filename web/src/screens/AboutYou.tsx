import { useState } from 'react';
import { useApi } from '../lib/api';
import { fmtDate, fmtMonth } from '../lib/format';
import { go } from '../lib/router';
import { DocLink } from '../components/DocPanel';

export type Basis = 'documented' | 'device' | 'reported' | 'calculated' | 'generated';
export interface Fact { key: string; label: string; section: string; value: string; detail?: string | null; basis: Basis; source?: string | null; source_file?: string | null; as_of?: string | null }
interface Clinician { name: string; role: string | null; organization?: boolean; note?: string | null; first: string | null; last: string | null; appointments?: number; lastAppointment?: string | null; documents?: number }
export interface Device { name: string; detail: string | null; first: string | null; last: string | null; basis: Basis; source: string; records?: number; unit?: string }
export interface Surgery { name: string; date: string | null; date_note: string | null; detail: string | null; by: string | null; where: string | null; basis: Basis; source: string | null; source_file: string | null }
export interface ProfileData { facts: Fact[]; surgeries: Surgery[]; careTeam: Clinician[]; otherClinicians: Clinician[]; devices: Device[]; conditions: number }

export const BASIS_LABEL: Record<Basis, string> = { documented: 'Documented', device: 'Device', reported: 'You said', calculated: 'Calculated', generated: 'Generated' };
const BASIS_HINT: Record<Basis, string> = {
  documented: 'A report, note or other document says so.',
  device: 'Measured by a device.',
  reported: 'You said so. No document on file confirms it yet.',
  calculated: 'Worked out from other facts or data.',
  generated: 'Written by an assistant from your data. Check it before relying on it.',
};

export function BasisIcon({ b, size = 15 }: { b: Basis; size?: number }) {
  const p: Record<Basis, React.ReactNode> = {
    documented: <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4M10 12h5M10 16h5" /></>,
    device: <><rect x="7" y="6" width="10" height="12" rx="3" /><path d="M9 6l1-3h4l1 3M9 18l1 3h4l1-3M12 10v2l1.5 1" /></>,
    reported: <path d="M5 5h14v10H10l-4 4v-4H5z" />,
    calculated: <><rect x="6" y="3" width="12" height="18" rx="2" /><path d="M9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01" /></>,
    generated: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />,
  };
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none' }}>{p[b]}</svg>;
}

/** How a fact is known, as a quiet icon. The legend in the header names the icons; Records → Sources has the details. */
function BasisMark({ b }: { b: Basis }) {
  return <span className="basis-mark" role="img" aria-label={BASIS_LABEL[b]} title={`${BASIS_LABEL[b]}: ${BASIS_HINT[b]}`}><BasisIcon b={b} /></span>;
}

function FactTile({ f }: { f: Fact }) {
  return (
    <div className="fact">
      <div className="fact-label">{f.label}</div>
      <div className="fact-value">{f.value}</div>
      {f.detail && <div className="fact-detail">{f.detail}</div>}
      <BasisMark b={f.basis} />
    </div>
  );
}

// first name and first surname: with two surnames (common in Spanish) that's the second-to-last word
const initials = (n: string) => { const w = n.replace(/^(Dr|Dra)\.?\s+/i, '').split(/\s+/).filter(x => /^[A-ZÁÉÍÓÚÑ]/.test(x)); return w.length >= 3 ? w[0][0] + w[w.length - 2][0] : w.map(x => x[0]).join('').slice(0, 2); };
const period = (a: string | null, b: string | null) => (a ? (fmtMonth(a) === fmtMonth(b ?? a) ? fmtMonth(a) : `${fmtMonth(a)} – ${fmtMonth(b ?? a)}`) : '');
const plural = (n: number | undefined, w: string) => (n ? `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}` : null);

export function AboutYou() {
  const { data } = useApi<ProfileData>('/api/profile');
  const [showOthers, setShowOthers] = useState(false);
  if (!data) return <p className="muted">Loading…</p>;
  const get = (k: string) => data.facts.find(f => f.key === k);
  const name = get('name')?.value;
  const headline = [get('age') && `${get('age')!.value} years old`, get('location')?.value].filter(Boolean).join(' · ');
  const order = ['age', 'birth_date', 'height_cm', 'weight', 'bmi', 'blood_type'];
  const basics = data.facts.filter(f => f.section === 'basics' || f.key === 'birth_date').sort((a, b) => (order.indexOf(a.key) + 1 || 99) - (order.indexOf(b.key) + 1 || 99)).filter(f => f.key !== 'birth_date');
  const identity = data.facts.filter(f => f.section === 'identity');
  const background = data.facts.filter(f => f.section === 'background');
  const other = data.facts.filter(f => !['identity', 'basics', 'background'].includes(f.section));
  const used = new Set(data.facts.map(f => f.basis));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="card about-head">
        <div className="avatar lg" aria-hidden>{name ? initials(name) : '?'}</div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2 style={{ fontSize: 22 }}>{name ?? 'Your profile'}</h2>
          <div style={{ color: 'var(--ink-2)', marginTop: 2 }}>{headline}</div>
          <div className="about-identity">
            {identity.filter(f => f.key !== 'name').map(f => <FactTile key={f.key} f={f} />)}
          </div>
        </div>
        <div className="basis-legend" aria-label="How each fact is known">
          {(['documented', 'device', 'reported', 'calculated', 'generated'] as Basis[]).filter(b => used.has(b)).map(b => <span key={b}><BasisIcon b={b} size={14} />{BASIS_LABEL[b]}</span>)}
        </div>
      </section>

      {basics.length > 0 && <Section title="Basics"><div className="facts-grid">{basics.map(f => <FactTile key={f.key} f={f} />)}</div></Section>}

      <Section title="Health background">
        <div className="facts-grid">
          {background.map(f => <FactTile key={f.key} f={f} />)}
          {data.conditions > 0 && (
            <button className="fact fact-link" onClick={() => go('/records', { tab: 'conditions' }, true)}>
              <div className="fact-label">Conditions</div>
              <div className="fact-value">{data.conditions} on record</div>
              <div className="fact-detail" style={{ color: 'var(--accent-ink)' }}>See conditions →</div>
            </button>
          )}
        </div>
      </Section>

      {data.surgeries.length > 0 && (
        <Section title="Surgeries and procedures">
          <div className="card" style={{ padding: '4px 16px' }}>
            {data.surgeries.map(x => (
              <div key={x.name} className="surg-row">
                <div className="surg-date">{x.date ? (x.date.length === 10 ? fmtDate(x.date) : x.date.length === 7 ? fmtMonth(x.date) : x.date) : '—'}</div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{x.name}</div>
                  {x.detail && <div className="small" style={{ color: 'var(--ink-2)' }}>{x.detail}</div>}
                  {(x.by || x.where || x.date_note) && <div className="small muted">{[x.by, x.where, x.date_note].filter(Boolean).join(' · ')}</div>}
                </div>
                {x.source_file ? <DocLink file={x.source_file}>Report</DocLink> : <span />}
              </div>
            ))}
          </div>
        </Section>
      )}

      {data.careTeam.length > 0 && (
        <Section title="Care team">
          <div className="card" style={{ padding: '4px 16px' }}>
            {data.careTeam.map(c => <ClinicianRow key={c.name} c={c} />)}
          </div>
          {data.otherClinicians.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <button className="btn ghost" onClick={() => setShowOthers(s => !s)} aria-expanded={showOthers}>{showOthers ? '▾' : '▸'} Other clinicians ({data.otherClinicians.length})</button>
              {showOthers && <div className="card" style={{ padding: '4px 16px', marginTop: 6 }}>{data.otherClinicians.map(c => <ClinicianRow key={c.name} c={c} other />)}</div>}
            </div>
          )}
        </Section>
      )}

      {data.devices.length > 0 && (
        <Section title="Devices and apps">
          <div className="facts-grid">
            {data.devices.map(d => (
              <div key={d.name} className="fact" style={{ paddingRight: 14 }}>
                <div className="fact-value" style={{ fontSize: 15.5 }}>{d.name}</div>
                <div className="fact-detail">{[d.detail, period(d.first, d.last)].filter(Boolean).join(' · ')}</div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {other.length > 0 && <Section title="Other"><div className="facts-grid">{other.map(f => <FactTile key={f.key} f={f} />)}</div></Section>}
    </div>
  );
}

function Section({ title, aside, children }: { title: string; aside?: string; children: React.ReactNode }) {
  return (
    <section>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 8 }}>
        <h3>{title}</h3>{aside && <span className="small muted">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

function ClinicianRow({ c, other }: { c: Clinician; other?: boolean }) {
  const right = other
    ? plural(c.documents, 'report')
    : c.appointments ? `${plural(c.appointments, 'appointment')}${c.lastAppointment ? ` · last ${fmtDate(c.lastAppointment)}` : ''}` : null;
  return (
    <div className="clin-row">
      <div className="avatar" aria-hidden>{c.organization ? '+' : initials(c.name)}</div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>{c.name}</div>
        <div className="small" style={{ color: 'var(--ink-2)' }}>{[c.role, c.note, period(c.first, c.last)].filter(Boolean).join(' · ')}</div>
      </div>
      <div className="small clin-counts" style={{ color: 'var(--ink-2)' }}>{right}</div>
    </div>
  );
}
