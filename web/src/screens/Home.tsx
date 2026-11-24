import { useState } from 'react';
import { Badge, fmtDate, fmtNum, fmtShort, go, href, PageHead, RangeBar, Segmented, t, useApi, type Route } from 'vault-kit/ui';
import type { Followup, Overview } from '../lib/api';
import { openDoc } from '../components/DocPanel';
import { groupColor } from '../lib/groups';
import { StatTiles } from '../components/StatTile';

type Iv = [number, number];
interface Night { d: string; a: Iv[]; m: Iv[]; asleep: number; mask: number; covered: number; deep: number | null; core: number | null; rem: number | null; awake: number | null; ev: [number, number, number, number] | null }
interface NightDetail { d: string; stages: [number, number, string][]; mask: Iv[]; events: [number, string, number][] }
const BREATHING = ['Central Apnea', 'Obstructive Apnea', 'Hypopnea', 'Apnea'];
interface OutLab { id: string; label: string; unit: string; decimals: number; date: string; value: number; ref_low: number | null; ref_high: number | null; flag: string }
interface Med { name: string; group: string | null; since: string; approx: boolean }
type HomePeriod = 'week' | 'month' | 'year';
const TILES = ['apple:RestingHeartRate', 'apple:HeartRateVariabilitySDNN', 'apple:StepCount', 'apple:BodyMass'];
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const span = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, '0')}m` : `${Math.round(min)}m`);
/** Minutes after noon -> clock label. */
const clock = (m: number) => { const h = (12 + Math.round(m / 60)) % 24; return `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`; };

export function Home({ route, overview }: { route: Route; overview: Overview }) {
  const period = (['week', 'month', 'year'] as HomePeriod[]).find(p => p === route.q.get('p')) ?? 'month';
  const { data: sleep } = useApi<{ nights: Night[] }>('/api/sleep');
  const { data: insights } = useApi<{ out: OutLab[]; tests: number }>('/api/insights');
  const { data: summary } = useApi<{ current: Med[] }>('/api/summary');
  const now = new Date(), hour = now.getHours();
  const name = overview.name?.split(' ')[0];
  // the latest night on record, from the watch or from the machine
  const lastNight = sleep ? [...sleep.nights].reverse().find(n => n.asleep > 60 || n.mask > 0) : undefined;

  return (
    <>
      <PageHead title={`Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}${name ? `, ${name}` : ''}`} sub={`${WEEKDAY[now.getDay()]} ${now.getDate()} ${MONTH[now.getMonth()]} · data to ${fmtDate(overview.today)}`}>
        <Segmented label="Period" value={period} options={[['week', 'Week'], ['month', 'Month'], ['year', 'Year']]} onChange={p => go('/today', { p }, true)} />
      </PageHead>

      <div className="cols-hero">
        {lastNight ? <SleepHero night={lastNight} machine={!!sleep?.nights.some(n => n.mask > 0)} /> : <section className="surface"><header><h2>Sleep</h2></header><p className="muted small">No sleep recorded.</p></section>}
        <Attention items={overview.followups} />
      </div>

      <StatTiles ids={TILES} today={overview.today} period={period} />

      <div className="cols-hero">
        {insights && insights.out.length > 0 && (
          <section className="surface">
            <header><h2>Latest labs outside their range</h2><a href={href('/labs')}>{fmtDate(insights.out[0].date)} · {insights.out.length} of {insights.tests}</a></header>
            {insights.out.slice(0, 5).map(o => {
              const tone = o.flag === 'high' ? 'var(--bad)' : 'var(--warn)';
              return (
                <a key={o.id} className="labrow" href={href('/compare', { m: o.id, r: 'all' })} style={{ ['--d' as string]: o.flag === 'high' ? 'var(--bad-text)' : 'var(--warn-text)' }}>
                  <b>{o.label}</b>
                  <span className="v num">{fmtNum(o.value, o.decimals)}<small>{o.unit}</small></span>
                  <RangeBar value={o.value} lo={o.ref_low} hi={o.ref_high} tone={tone} />
                  <span className="flagword">{o.flag === 'high' ? '▲ High' : '▼ Low'}</span>
                </a>
              );
            })}
          </section>
        )}
        {summary && summary.current.length > 0 && (
          <section className="surface">
            <header><h2>Taking now</h2><a href={href('/medications')}>{summary.current.length}</a></header>
            <div className="stack">
              {summary.current.map(m => (
                <div key={m.name} className="pillrow">
                  <i style={{ background: groupColor(m.group) }} title={m.group ?? undefined} />
                  <b title={m.name}>{m.name}</b>
                  <span>since {m.approx ? 'about ' : ''}{fmtShort(m.since)}{m.since.slice(0, 4) !== overview.today.slice(0, 4) ? ` ${m.since.slice(0, 4)}` : ''}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}

/** The latest recorded night, from the watch and the machine together: time asleep, the stages along the clock, the mask's time
 *  and breathing events. A part with nothing recorded that night stays in place, empty, rather than being left out. */
function SleepHero({ night, machine }: { night: Night; machine: boolean }) {
  const { data } = useApi<NightDetail>(`/api/sleep/night?d=${night.d}`);
  const watch = night.asleep > 60, used = night.mask > 0;   // the headline is the watch's sleep, or the mask's time when the watch has none
  const lanes = ['Awake', 'AsleepREM', 'AsleepCore', 'AsleepDeep'], color: Record<string, string> = { Awake: 'var(--st-awake)', AsleepREM: 'var(--st-rem)', AsleepCore: 'var(--st-core)', AsleepDeep: 'var(--st-deep)' };
  const ends = [...night.a, ...night.m].flat(), a = Math.min(...ends), b = Math.max(...ends), pct = (m: number) => ((m - a) / (b - a || 1)) * 100;
  const ticks: number[] = []; for (let m = Math.ceil(a / 120) * 120; m <= b; m += 120) ticks.push(m);
  const shown = watch || !used ? night.asleep : night.mask, h = Math.floor(shown / 60), min = Math.round(shown % 60);
  const date = new Date(t(night.d));
  const key: [string, string, number | null][] = [['Deep', 'var(--st-deep)', night.deep], ['Core', 'var(--st-core)', night.core], ['REM', 'var(--st-rem)', night.rem], ['Awake', 'var(--st-awake)', night.awake]];
  const ok = data?.d === night.d;
  const [central, obstructive, hypopnea, unknown] = night.ev ?? [0, 0, 0, 0], events = central + obstructive + hypopnea + unknown;
  const count = (n: number) => <b>{night.ev ? n : '—'}</b>;
  return (
    <a className="surface hero" href={href('/sleep', { n: night.d })}>
      <div className="top">
        <div>
          <div className="caption"><Badge icon="moon" color="var(--hero-ico)" />Night of {WEEKDAY[date.getUTCDay()]} {fmtShort(night.d)}</div>
          <div className="big">{h}<small>h</small>{String(min).padStart(2, '0')}<small>m</small></div>
          <div className="sub">{watch || !used ? 'Asleep, by the watch' : 'On the mask · the watch recorded no sleep'}</div>
        </div>
        <div className="stagekey">{key.map(([l, c, v]) => <span key={l}><i style={{ background: c }} />{l} <b>{v == null ? '—' : span(v)}</b></span>)}</div>
      </div>
      <div>
        <div className="hyp" role="img" aria-label="Sleep stages through the night">
          {lanes.map((l, i) => <div key={l} className="lane" style={{ top: i * 26 }} />)}
          {(ok ? data.stages : []).map((s, i) => { const lane = lanes.indexOf(s[2] === 'AsleepUnspecified' ? 'AsleepCore' : s[2]); return lane < 0 ? null : <i key={i} style={{ left: `${pct(s[0])}%`, width: `${pct(s[1]) - pct(s[0])}%`, top: lane * 26, background: color[lanes[lane]] }} />; })}
        </div>
        <div className="axisrow" style={{ position: 'relative', height: 16 }}>{ticks.map(m => <span key={m} style={{ position: 'absolute', left: `${pct(m)}%`, transform: 'translateX(-50%)' }}>{clock(m)}</span>)}</div>
      </div>
      {machine && <div>
        <div className="cover">
          <span>Mask on <b>{used ? span(night.mask) : '—'}</b></span>
          <span><b>{used && night.asleep > 0 ? `${Math.round((night.covered / night.asleep) * 100)}%` : '—'}</b> of the sleep covered</span>
        </div>
        <div className="evticks" role="img" aria-label="Breathing events through the night">{(ok ? data.events : []).filter(e => BREATHING.includes(e[1])).map((e, i) => <i key={i} style={{ left: `${pct(e[0])}%` }} />)}</div>
        <div className="maskbar" role="img" aria-label="When the mask was on">{night.m.map((s, i) => <i key={i} style={{ left: `${pct(s[0])}%`, width: `${pct(s[1]) - pct(s[0])}%` }} />)}</div>
        <div className="stagekey evkey">
          <span><i style={{ background: 'var(--st-awake)' }} />Breathing events {count(events)}</span>
          <span>Obstructive {count(obstructive)}</span><span>Central {count(central)}</span><span>Hypopnea {count(hypopnea)}</span>
          {unknown > 0 && <span>Kind not recorded <b>{unknown}</b></span>}
          <span>An hour <b>{night.ev && night.mask >= 30 ? fmtNum(events / (night.mask / 60), 1) : '—'}</b></span>
        </div>
      </div>}
    </a>
  );
}

function Attention({ items }: { items: Followup[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const sorted = [...items].sort((a, b) => Number(b.level === 'priority') - Number(a.level === 'priority'));
  const first = items.filter(f => f.level === 'priority').length;
  return (
    <section className="surface">
      <header><h2>Needs attention</h2><a href={href('/visit')}>{first ? `${first} first · ` : ''}{items.length} in all</a></header>
      <div className="stack">
        {sorted.slice(0, 3).map((f, i) => {
          const pr = f.level === 'priority', on = open === i;
          return (
            <div key={f.title}>
              <button className="rowlink" aria-expanded={on} onClick={() => setOpen(on ? null : i)}>
                <Badge large icon={pr ? 'alert' : 'bulb'} color={pr ? 'var(--bad)' : 'var(--brand)'} />
                <div>{pr && <span className="tagline" style={{ ['--c' as string]: 'var(--bad-text)', marginBottom: 5 }}>First</span>}<b>{f.title}</b><p>{f.found}</p></div>
                <em aria-hidden>{on ? '⌄' : '›'}</em>
              </button>
              {on && (
                <div className="rowmore">
                  {f.gap && <div>{f.gap}</div>}
                  {f.ask && <div className="ask">{f.ask}</div>}
                  <div className="small muted">{f.date}{f.file && /\.pdf$/i.test(f.file) && <> · <a href="#" onClick={e => { e.preventDefault(); openDoc(f.file!); }}>Source</a></>}</div>
                </div>
              )}
            </div>
          );
        })}
        {!items.length && <p className="muted small">Nothing flagged.</p>}
      </div>
    </section>
  );
}
