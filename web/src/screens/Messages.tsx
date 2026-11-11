import { useMemo, useState } from 'react';
import { useApi } from '../lib/api';
import { fmtDate, fmtMonth, t } from '../lib/format';
import { go, type Route } from '../lib/router';
import { PageHead, Segmented } from '../components/ui';

interface Chat { chat: string; n: number; first: string; last: string; attachments: number; voice: number }
interface Message {
  time: string; sender: string; mine: boolean; text: string | null; withheld?: 'address';
  voice?: { seconds: number | null; transcript: string | null; summary: string | null; agreement: number | null; complete: boolean | null };
  photo?: { kind: string | null; title: string | null; text: string | null };
  contacts?: { name: string; role: string | null }[];
  file?: string; kind?: 'voice' | 'photo' | 'contact' | 'file';
}
interface ChatData { missing?: boolean; chat: string; messages: Message[] }
type Only = 'all' | 'voice' | 'photo' | 'file';

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const clock = (s: string) => s.slice(11, 16);
const length = (sec: number | null) => (sec == null ? '' : `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** The conversations in the record, message by message, with what each attachment holds: a voice note's words, what a photo shows, a shared contact. */
export function Messages({ route }: { route: Route }) {
  const { data: chats } = useApi<Chat[]>('/api/messages');
  const name = route.q.get('c') ?? chats?.[0]?.chat ?? '', only = (route.q.get('o') as Only) || 'all';
  const { data } = useApi<ChatData>(name ? `/api/messages/chat?c=${encodeURIComponent(name)}` : null);
  const [find, setFind] = useState('');
  const set = (next: { c?: string; o?: Only }) => { const s = { c: name, o: only, ...next }; go('/messages', { c: s.c === chats?.[0]?.chat ? undefined : s.c, o: s.o === 'all' ? undefined : s.o }, true); };
  const all = data && !data.missing && data.chat === name ? data.messages : undefined;
  const f = plain(find.trim());
  const list = useMemo(() => (all ?? []).filter(m => (only === 'all' || (only === 'file' ? m.kind === 'file' || m.kind === 'contact' : m.kind === only))
    && (!f || plain([m.text, m.voice?.transcript, m.voice?.summary, m.photo?.title, m.photo?.text, m.photo?.kind, m.file, ...(m.contacts ?? []).map(c => `${c.name} ${c.role ?? ''}`)].filter(Boolean).join(' ')).includes(f))), [all, only, f]);
  if (!chats) return <><PageHead title="Messages" /><p className="muted">Loading…</p></>;
  if (!chats.length) return <div className="page"><PageHead title="Messages" /><section className="surface empty">No conversations in this record.</section></div>;
  const total = chats.reduce((s, c) => s + c.n, 0), first = chats.map(c => c.first).sort()[0], last = chats.map(c => c.last).sort().pop()!;
  const days: [string, Message[]][] = [];
  for (const m of list) { const d = m.time.slice(0, 10); if (days[days.length - 1]?.[0] === d) days[days.length - 1][1].push(m); else days.push([d, [m]]); }
  const months = [...new Set(days.map(d => d[0].slice(0, 7)))];
  const count = (k: Only) => (all ?? []).filter(m => (k === 'file' ? m.kind === 'file' || m.kind === 'contact' : m.kind === k)).length;
  return (
    <div className="page">
      <PageHead title="Messages" sub={`${total.toLocaleString('en-US')} messages · ${chats.length} conversations · ${fmtDate(first.slice(0, 10))} – ${fmtDate(last.slice(0, 10))}`} />
      <section className="surface workbar">
        <div className="ms-chats" role="group" aria-label="Conversation">
          {chats.map(c => <button key={c.chat} className="chipbtn" aria-pressed={c.chat === name} onClick={() => set({ c: c.chat })}>{c.chat}<span>{c.n.toLocaleString('en-US')}</span></button>)}
        </div>
        <div className="wk-filters">
          <input className="textfield" type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="Messages containing…" aria-label="Show messages containing" style={{ width: 220 }} />
          <Segmented label="Show" value={only} options={[['all', 'All'], ['voice', `Voice notes · ${count('voice')}`], ['photo', `Photos · ${count('photo')}`], ['file', `Files and contacts · ${count('file')}`]]} onChange={o => set({ o })} />
        </div>
      </section>
      <section className="surface ms">
        <div className="surface-head">
          <h2>{name}</h2>
          <div className="pager">
            <span>{all ? `${list.length.toLocaleString('en-US')}${list.length !== all.length ? ` of ${all.length.toLocaleString('en-US')}` : ''} messages` : ''}</span>
            {months.length > 1 && (
              <select className="chipbtn" aria-label="Go to a month" value="" onChange={e => document.getElementById('ms-' + e.target.value)?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>
                <option value="" disabled>Go to a month</option>
                {months.map(m => <option key={m} value={m}>{fmtMonth(m + '-15')}</option>)}
              </select>
            )}
          </div>
        </div>
        {!all && <p className="muted">Loading…</p>}
        {all && list.length === 0 && <p className="empty">No messages match.</p>}
        {days.map(([d, ms], k) => (
          <div key={d} id={k === 0 || days[k - 1][0].slice(0, 7) !== d.slice(0, 7) ? 'ms-' + d.slice(0, 7) : undefined} className="ms-day">
            <h3>{WEEKDAY[new Date(t(d)).getUTCDay()]} {fmtDate(d)}</h3>
            {ms.map((m, j) => <Bubble key={j} m={m} />)}
          </div>
        ))}
      </section>
    </div>
  );
}

function Bubble({ m }: { m: Message }) {
  return (
    <div className={`ms-msg${m.mine ? ' mine' : ''}`}>
      <div className="ms-bubble">
        {m.text && <p>{m.text}</p>}
        {m.withheld && <p className="ms-quiet">Not shown: holds an address</p>}
        {m.voice && (
          <div className="ms-att">
            <div className="ms-kind">Voice note{m.voice.seconds != null ? ` · ${length(m.voice.seconds)}` : ''}{m.voice.agreement != null ? ` · two transcriptions agree ${Math.round(m.voice.agreement * 100)}%` : ''}{m.voice.complete === false ? ' · transcript stops before the end' : ''}</div>
            {m.voice.transcript && <p>{m.voice.transcript}</p>}
            {m.voice.summary && <p className="ms-quiet"><b>In English, in short:</b> {m.voice.summary}</p>}
          </div>
        )}
        {m.photo && (
          <div className="ms-att">
            <div className="ms-kind">Photo{m.photo.kind ? ` · ${cap(m.photo.kind)}` : ''}</div>
            {m.photo.title && <p>{m.photo.title}</p>}
            {m.photo.text && <details><summary>Text in the photo</summary><p className="ms-quiet" style={{ whiteSpace: 'pre-wrap' }}>{m.photo.text}</p></details>}
          </div>
        )}
        {!m.photo && m.kind === 'photo' && <div className="ms-att"><div className="ms-kind">Photo</div></div>}
        {m.kind === 'contact' && <div className="ms-att"><div className="ms-kind">Contact shared</div>{(m.contacts ?? []).map((c, i) => <p key={i}>{c.name}{c.role ? <span className="ms-quiet"> · {c.role}</span> : null}</p>)}</div>}
        {m.file && <div className="ms-att"><div className="ms-kind">File</div><p>{m.file}</p></div>}
        <time>{clock(m.time)}</time>
      </div>
    </div>
  );
}
