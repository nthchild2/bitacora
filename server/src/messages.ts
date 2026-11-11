// Messages: the conversations a vault holds, each message with what was attached to it — a voice note's transcript, what a photo shows, a shared contact.
import type { Vault } from './vault.ts';

type Row = Record<string, any>;
const all = (db: Vault['db'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];

// Not shown on screen, whatever a message holds: account, card and phone numbers, and messages that give a street address.
// Photos of payments are named for what they are and nothing more.
const NUMBER = /(?<!\d)(?:\d[ -]?){9,}\d(?!\d)/g;
const ADDRESS = /\b(?:calle|avenida|av\.|colonia|col\.|c\.p\.|interior|int\.|street|avenue|apt\.?|zip)\b/i;
const PAYMENT = /payment|bank|receipt/i;
function shown(text: string | null): { text: string | null; withheld?: 'address' } {
  if (!text) return { text: null };
  if (ADDRESS.test(text)) return { text: null, withheld: 'address' };
  return { text: text.replace(NUMBER, '•••') };
}

export function chats(v: Vault) {
  if (!v.has('messages')) return [];
  return all(v.db, 'SELECT chat, count(*) AS n, min(time) AS first, max(time) AS last, sum(attachment IS NOT NULL) AS attachments FROM messages GROUP BY chat ORDER BY n DESC')
    .map(c => ({ ...c, voice: v.has('voice_notes') ? (all(v.db, 'SELECT count(*) AS n FROM voice_notes WHERE chat=?', c.chat)[0].n as number) : 0 }));
}

/** Every message of one conversation, oldest first. `mine` is false for the person the conversation is with. */
export function chat(v: Vault, name: string) {
  if (!v.has('messages')) return { missing: true };
  const rows = all(v.db, 'SELECT time, sender, text, attachment FROM messages WHERE chat=? ORDER BY time, rowid', name);
  if (!rows.length) return { missing: true };
  const voice = new Map<string, Row>(), photo = new Map<string, Row>(), contact = new Map<string, Row[]>();
  if (v.has('voice_notes')) for (const r of all(v.db, 'SELECT file, transcript, summary_en, seconds, agreement, reaches_end FROM voice_notes WHERE chat=?', name)) voice.set(r.file, r);
  // photos are filed by their path in the folder; a message names only the file
  if (v.has('images')) for (const r of all(v.db, "SELECT file, kind, title, text FROM images WHERE origin LIKE '%' || ?", name)) photo.set(String(r.file).split('/').pop()!, r);
  if (v.has('shared_contacts')) for (const r of all(v.db, 'SELECT time, name, role FROM shared_contacts WHERE chat=?', name)) (contact.get(r.time) ?? contact.set(r.time, []).get(r.time)!).push(r);
  return {
    chat: name,
    messages: rows.map(m => {
      const a = m.attachment as string | null, vn = a ? voice.get(a) : undefined, ph = a ? photo.get(a) : undefined, cs = a && /\.vcf$/i.test(a) ? contact.get(m.time) : undefined;
      const private_ = ph && PAYMENT.test(ph.kind ?? '');
      return {
        time: m.time, sender: m.sender, mine: m.sender !== name, ...shown(m.text),
        voice: vn ? { seconds: vn.seconds, transcript: shown(vn.transcript).text, summary: vn.summary_en, agreement: vn.agreement, complete: vn.reaches_end == null ? null : !!vn.reaches_end } : undefined,
        photo: ph ? { kind: ph.kind, title: private_ ? null : ph.title, text: private_ ? null : shown(ph.text).text } : undefined,
        contacts: cs?.map(c => ({ name: c.name, role: c.role })),
        file: a && !vn && !ph && !cs ? a.replace(/^\d+-/, '').replace(NUMBER, '•••') : undefined,
        kind: a ? (vn ? 'voice' : ph || /\.(jpe?g|png|webp|heic)$/i.test(a) ? 'photo' : cs || /\.vcf$/i.test(a) ? 'contact' : 'file') : undefined,
      };
    }),
  };
}
