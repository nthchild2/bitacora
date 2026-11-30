import type { JSX } from 'react';
import { fmtDate } from 'vault-kit/ui';

// The list a person reviews before anything is added to their record: what was read, in groups, each line ticked by default, with the
// words it comes from, an edit of its fields, and for a line the record disagrees with a choice of how to settle it (To settle, last).
// A document's review (AddDocument) and an answer's (About you) are the same list.

/** One proposal as the person leaves it: unticked, its edit open, the values typed into it (by field), how it is settled. */
export interface ProposalRow { off?: boolean; open?: boolean; vals?: Record<string, string>; settle?: string }
export interface ProposalLike { n: number; kind: string; fields: Record<string, string | number | null>; quote: string; compare: string; says?: string }
type Value = string | number | null;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const str = (v: Value | undefined) => (v == null ? '' : String(v));
export const DATES = new Set(['start', 'stop', 'date', 'since', 'time', 'changed']);
export const NUMBERS = new Set(['systolic', 'diastolic', 'pulse', 'temp_c', 'weight_kg', 'height_cm']);
/** A date as the app shows it; a year or a month (a surgery's, a condition's) or a date with a time stays as written. */
export const day = (v: Value | undefined) => { const s = str(v); return DAY.test(s) ? fmtDate(s) : s; };

/** A field's value with the person's edit, if any, as text. */
export const value = (p: ProposalLike, row: ProposalRow, k: string) => (row.vals?.[k] !== undefined ? row.vals[k].trim() : str(p.fields[k]));
/** The fields the person changed, in the record's form (a measurement a number, an emptied field null), or null when none was. */
export function changed(p: ProposalLike, row: ProposalRow): Record<string, Value> | null {
  const out: Record<string, Value> = {};
  for (const [k, raw] of Object.entries(row.vals ?? {})) {
    const v = raw.trim();
    if (v === str(p.fields[k])) continue;
    out[k] = v === '' ? null : NUMBERS.has(k) && Number.isFinite(Number(v)) ? Number(v) : v;
  }
  return Object.keys(out).length ? out : null;
}

export function Proposals<P extends ProposalLike>(props: {
  proposals: P[];
  groups: [string, (p: P) => boolean][];                 // the group titles in order, To settle last
  fields: Record<string, [string, string][]>;            // each kind's editable fields: [key, label]
  choices?: Record<string, string[]>;                    // fields edited with a select (status, still, basis, effect)
  rows: Record<number, ProposalRow>;
  put: (n: number, change: Partial<ProposalRow>) => void;
  sides: (p: P, row: ProposalRow) => [string, string];   // the two settle buttons: Use …, Keep …
  settleValues: [string, string];                        // ['document', 'on_file'] for documents, ['said', 'on_file'] for answers
  warn?: (p: P, row: ProposalRow) => string | null;      // e.g. "The stop date is before the start."
  disabled?: boolean;
  empty: string;                                         // shown when there are no proposals
  words?: boolean;                                       // dates are typed in words ("March 2025"), not picked
}): JSX.Element {
  const { proposals, groups, fields, choices = {}, rows, put, sides, settleValues: [mineValue, theirsValue], warn, disabled, empty, words } = props;
  return (
    <fieldset className="adddoc-list" disabled={disabled}>
      {groups.map(([title, is]) => {
        const ps = proposals.filter(is);
        if (!ps.length) return null;
        const settling = title === 'To settle';
        return <div key={title} className="adddoc-group">
          <h3>{title}</h3>
          {ps.map(p => {
            const x = rows[p.n] ?? {}, edited = changed(p, x), [mine, theirs] = settling ? sides(p, x) : ['', ''];
            const says = (p.says || str(p.fields.name ?? p.fields.test) || cap(p.kind)).replace(/\b\d{4}-\d{2}-\d{2}\b/g, s => fmtDate(s));
            const wrong = warn?.(p, x) ?? null;
            return <div key={p.n} className={`adddoc-row${x.off ? ' off' : ''}`}>
              <input type="checkbox" checked={!x.off} onChange={e => put(p.n, { off: !e.target.checked })} aria-label={`Add: ${says}`} />
              <span className="adddoc-says">{says}</span>
              <button className="adddoc-edit" aria-pressed={!!x.open} aria-label={`Edit: ${says}`} onClick={() => put(p.n, { open: !x.open })}>Edit</button>
              <small>“{p.quote}”</small>
              {settling && <div className="adddoc-settle" role="radiogroup" aria-label="How to settle it">
                <label><input type="radio" name={`settle-${p.n}`} checked={x.settle === mineValue} onChange={() => put(p.n, { settle: mineValue })} />Use {mine}</label>
                <label><input type="radio" name={`settle-${p.n}`} checked={x.settle === theirsValue} onChange={() => put(p.n, { settle: theirsValue })} />Keep {theirs}</label>
              </div>}
              {x.open && <div className="adddoc-fields">
                {(fields[p.kind] ?? []).map(([k, label]) => {
                  const v = value(p, x, k), was = str(p.fields[k]), among = choices[k];
                  const set = (s: string) => put(p.n, { vals: { ...x.vals, [k]: s } });
                  return <label key={k}>{label}{among
                    ? <select value={v} onChange={e => set(e.target.value)}>{!among.includes(v) && <option value="">—</option>}{among.map(s => <option key={s} value={s}>{cap(s)}</option>)}</select>
                    : <input type={DATES.has(k) ? (!words && (was === '' || DAY.test(was)) ? 'date' : 'text') : NUMBERS.has(k) ? 'number' : 'text'} step={NUMBERS.has(k) ? 'any' : undefined}
                        placeholder={words && DATES.has(k) ? 'e.g. 2022, March 2025' : undefined} value={v} onChange={e => set(e.target.value)} />}</label>;
                })}
              </div>}
              {!x.off && wrong && <em>{wrong}</em>}
              {edited && !wrong && <em className="calm">Changed: it is compared with the record again when added.</em>}
            </div>;
          })}
        </div>;
      })}
      {!proposals.length && <p className="muted small">{empty}</p>}
    </fieldset>
  );
}
