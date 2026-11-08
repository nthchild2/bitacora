import { useEffect, useRef, useState } from 'react';
import { useApi } from '../lib/api';
import { fmtDate, fmtMonth } from '../lib/format';
import { go } from '../lib/router';
import { DocLink } from '../components/DocPanel';

type Basis = 'documented' | 'device' | 'reported' | 'calculated' | 'generated';
interface Fact { key: string; label: string; section: string; value: string; detail?: string | null; basis: Basis; source?: string | null; source_file?: string | null; as_of?: string | null }
interface Clinician { name: string; role: string | null; organization?: boolean; note?: string | null; basis?: Basis; source?: string | null; first: string | null; last: string | null; visits?: number; documents: number; sessions?: number; messages?: number }
interface Device { name: string; detail: string | null; first: string | null; last: string | null; basis: Basis; source: string }
interface ProfileData { facts: Fact[]; careTeam: Clinician[]; otherClinicians: Clinician[]; devices: Device[]; conditions: number }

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

/** A fact or row that can explain itself: the basis icon opens "How we know". */
function HowWeKnow({ basis, source, file, asOf, children, className, style }: { basis: Basis; source?: string | null; file?: string | null; asOf?: string | null; children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  const [open, setOpen] = useState(false);
  const [right, setRight] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const toggle = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setRight(r.left + Math.min(320, innerWidth * 0.86) > innerWidth - 16); // open leftward when the panel wouldn't fit
    setOpen(o => !o);
  };
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    addEventListener('pointerdown', away); addEventListener('keydown', esc);
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={ref} className={className} style={{ position: 'relative', ...style }}>
      {children}
      <button className="how" aria-expanded={open} aria-label={`How we know: ${BASIS_LABEL[basis]}`} title={BASIS_LABEL[basis]} onClick={toggle}>
        <BasisIcon b={basis} />
      </button>
      {open && (
        <div className="how-pop" role="dialog" aria-label="How we know" style={right ? { left: 'auto', right: 0 } : undefined}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 650 }}><BasisIcon b={basis} />{BASIS_LABEL[basis]}</div>
          <div className="small muted" style={{ marginTop: 2 }}>{BASIS_HINT[basis]}</div>
          {source && <div style={{ marginTop: 6 }}>{source}</div>}
          {asOf && <div className="small muted" style={{ marginTop: 4 }}>As of {fmtDate(asOf)}</div>}
          {file && <div style={{ marginTop: 6 }}><DocLink file={file}>Open the document</DocLink></div>}
        </div>
      )}
    </div>
  );
}

function FactTile({ f, wide }: { f: Fact; wide?: boolean }) {
  return (
    <HowWeKnow basis={f.basis} source={f.source} file={f.source_file} asOf={f.as_of} className="fact" style={wide ? { gridColumn: 'span 2' } : undefined}>
      <div className="fact-label">{f.label}</div>
      <div className="fact-value">{f.value}</div>
      {f.detail && <div className="fact-detail">{f.detail}</div>}
    </HowWeKnow>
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
  const used = new Set(data.facts.map(f => f.basis).concat(data.careTeam.map(c => c.basis ?? 'documented'), data.devices.map(d => d.basis)));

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

      {data.careTeam.length > 0 && (
        <Section title="Care team" aside="counts and dates come from your visits, documents and chats">
          <div className="card" style={{ padding: '4px 16px' }}>
            {data.careTeam.map(c => <ClinicianRow key={c.name} c={c} />)}
          </div>
          {data.otherClinicians.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <button className="btn ghost" onClick={() => setShowOthers(s => !s)} aria-expanded={showOthers}>{showOthers ? '▾' : '▸'} {data.otherClinicians.length} more clinicians named in your documents</button>
              {showOthers && <div className="card" style={{ padding: '4px 16px', marginTop: 6 }}>{data.otherClinicians.map(c => <ClinicianRow key={c.name} c={c} />)}</div>}
            </div>
          )}
        </Section>
      )}

      {data.devices.length > 0 && (
        <Section title="Devices and apps" aside="from the data each one recorded">
          <div className="facts-grid">
            {data.devices.map(d => (
              <HowWeKnow key={d.name} basis={d.basis} source={d.source} className="fact">
                <div className="fact-value" style={{ fontSize: 15.5 }}>{d.name}</div>
                <div className="fact-detail">{[d.detail, period(d.first, d.last)].filter(Boolean).join(' · ')}</div>
              </HowWeKnow>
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

function ClinicianRow({ c }: { c: Clinician }) {
  const counts = [plural(c.visits, 'visit'), plural(c.sessions, 'session'), plural(c.documents, 'document'), plural(c.messages, 'message')].filter(Boolean).join(' · ');
  return (
    <HowWeKnow basis={c.basis ?? 'documented'} source={c.source ?? 'Named as the author of documents in your records.'} className="clin-row">
      <div className="avatar" aria-hidden>{c.organization ? '+' : initials(c.name)}</div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>{c.name}</div>
        <div className="small" style={{ color: 'var(--ink-2)' }}>{[c.role, c.note].filter(Boolean).join(' · ')}{c.first ? ` · ${period(c.first, c.last)}` : ''}</div>
      </div>
      <div className="small muted clin-counts">{counts}</div>
    </HowWeKnow>
  );
}
