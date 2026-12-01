import { fmtMonth } from 'vault-kit/ui';

export type Basis = 'documented' | 'device' | 'reported' | 'calculated' | 'generated';
export interface Fact { key: string; label: string; section: string; value: string; detail?: string | null; basis: Basis; source?: string | null; source_file?: string | null; as_of?: string | null }
export interface Surgery { name: string; date: string | null; date_note: string | null; detail: string | null; by: string | null; where: string | null; basis: Basis; source: string | null; source_file: string | null }
export interface Clinician { name: string; role: string | null; organization?: boolean; note?: string | null; first: string | null; last: string | null; appointments?: number; lastAppointment?: string | null; documents?: number; phones?: string[]; emails?: string[]; links?: string[] }
export interface Contact { name: string; role: string | null; organization: string | null; phones: string[]; emails: string[]; links: string[]; careTeam: string | null; sharedBy: string | null; sharedOn: string | null }
export interface Device { name: string; detail: string | null; first: string | null; last: string | null; basis: Basis; source: string; records?: number; unit?: string }
export interface ProfileData { facts: Fact[]; surgeries: Surgery[]; careTeam: Clinician[]; otherClinicians: Clinician[]; contacts?: Contact[]; devices: Device[]; conditions: number }

export interface Condition {
  name: string; since: string | null; status: string | null; state: 'active' | 'watch' | 'past'; basis: Basis;
  events: { date: string; category: string; title: string; file: string | null }[]; eventCount: number;
  documents: { file: string; date: string | null; title: string | null; kind: string }[]; documentCount: number;
  metrics: { id: string; label: string }[];
}
/** A treatment running now; `since` is null for one the person takes without knowing since when. */
export interface CurrentMed { name: string; group: string | null; since: string | null; approx: boolean; basis: Basis }
export interface SummaryData { conditions: Condition[]; current: CurrentMed[] }

export const BASIS_LABEL: Record<Basis, string> = { documented: 'Documented', device: 'Device', reported: 'You said', calculated: 'Calculated', generated: 'Generated' };
export const BASIS_HINT: Record<Basis, string> = {
  documented: 'A report, note or other document says so.',
  device: 'Measured by a device.',
  reported: 'You said so. No document on file confirms it yet.',
  calculated: 'Worked out from other facts or data.',
  generated: 'Written by an assistant from your data. Check it before relying on it.',
};

/** First name and first surname: with two surnames (common in Spanish) that's the second-to-last word. */
export const initials = (n: string) => {
  const w = n.replace(/^(Dr|Dra)\.?\s+/i, '').split(/\s+/).filter(x => /^[A-ZÁÉÍÓÚÑ]/.test(x));
  return w.length >= 3 ? w[0][0] + w[w.length - 2][0] : w.map(x => x[0]).join('').slice(0, 2);
};
export const period = (a: string | null, b: string | null) => (a ? (fmtMonth(a) === fmtMonth(b ?? a) ? fmtMonth(a) : `${fmtMonth(a)} – ${fmtMonth(b ?? a)}`) : '');
export const plural = (n: number | undefined, w: string) => (n ? `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}` : null);
/** "2024-03" -> "Mar 2024", "2017" -> "2017", "2025-10-01" -> "Oct 2025"; free text passes through. */
export const fmtSince = (s: string | null) => (!s ? '' : /^\d{4}-\d{2}/.test(s) ? fmtMonth(s.length === 7 ? s + '-15' : s) : s);
