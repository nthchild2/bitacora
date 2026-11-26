import { Badge, fmtDate, fmtNum, href } from 'vault-kit/ui';
import type { AttentionNote as Note, NoteLine } from '../lib/api';
import { openDoc } from './DocPanel';

/** One line of a calculated note, in words. */
function lineText(l: NoteLine): string {
  const head = `${l.label} ${fmtNum(l.value, l.decimals)} ${l.unit}`;
  if (l.kind === 'back') return `${head} · ${fmtDate(l.date)}, back in range, after ${l.outs} out of range`;
  const limit = l.limit == null ? '' : ` (limit ${fmtNum(l.limit, l.decimals)})`;
  const streak = l.streak >= 2 ? `, ${l.dir} on the last ${l.streak} results` : '';
  const stale = l.months != null ? `, not rechecked in ${l.months} months` : '';
  const recheck = l.unranged_since ? `, rechecked ${fmtDate(l.unranged_since)} with no printed range` : '';
  return `${head}${limit} · ${fmtDate(l.date)}${streak}${stale}${recheck}`;
}

const RULE = 'Calculated from your lab results. First when a test is out of range on its last two results and at least 25% past the limit; back in range shows for 90 days.';

/** A "Needs attention" note, calculated from lab results or written by hand: a collapsed row that opens to its lines or its gap and question. */
export function AttentionNote({ note, open, onToggle }: { note: Note; open: boolean; onToggle: () => void }) {
  const pr = note.level === 'priority', calc = note.kind === 'calculated';
  const detail = calc ? (note.lines[0] ? lineText(note.lines[0]) : '') : note.found;
  return (
    <div className="attn-note">
      <button className="rowlink" aria-expanded={open} onClick={onToggle}>
        <Badge large icon={pr ? 'alert' : 'bulb'} color={pr ? 'var(--bad)' : 'var(--brand)'} />
        <div>
          {pr && <span className="tagline" style={{ ['--c' as string]: 'var(--bad-text)', marginBottom: 5 }}>First</span>}
          <b>{note.title}</b>
          {detail && <p>{detail}</p>}
          <p className="small muted">{calc ? 'Calculated' : 'Written by hand'}{note.kind === 'hand' && note.newer_since && ` · Newer results since ${fmtDate(note.newer_since)}`}</p>
        </div>
        <em aria-hidden>{open ? '⌄' : '›'}</em>
      </button>
      {open && (
        <div className="rowmore">
          {note.kind === 'calculated' ? <>
            {note.lines.map(l => <div key={l.id}><a href={href('/compare', { m: l.id, r: 'all' })}>{l.label}</a>{lineText(l).slice(l.label.length)}</div>)}
            <div className="small muted">{RULE}</div>
          </> : <>
            {note.gap && <div>{note.gap}</div>}
            {note.ask && <div className="ask">{note.ask}</div>}
            <div className="small muted">{note.date}{note.file && /\.pdf$/i.test(note.file) && <> · <a href="#" onClick={e => { e.preventDefault(); openDoc(note.file!); }}>Source</a></>}</div>
          </>}
        </div>
      )}
    </div>
  );
}
