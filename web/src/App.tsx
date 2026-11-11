import { useEffect, useState } from 'react';
import { useApi, type Overview } from './lib/api';
import { useRoute, href } from './lib/router';
import { fmtDate } from './lib/format';
import { Today } from './screens/Today';
import { Compare } from './screens/Compare';
import { Labs } from './screens/Labs';
import { Imaging } from './screens/Imaging';
import { Records } from './screens/Records';
import { Summary } from './screens/Summary';
import { Timeline } from './screens/Timeline';
import { Medications } from './screens/Medications';
import { Sleep } from './screens/Sleep';
import { Heart } from './screens/Heart';
import { Insights } from './screens/Insights';
import { Visit } from './screens/Visit';
import { DocPanel } from './components/DocPanel';

const I = {
  today: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  compare: <><path d="M3 17l5-6 4 3 5-7 4 4" /><path d="M3 21h18" /></>,
  labs: <><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3" /><path d="M7.5 14h9" /></>,
  timeline: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  meds: <><rect x="3" y="9" width="18" height="6" rx="3" transform="rotate(-35 12 12)" /><path d="M9.5 8.5l5 7" /></>,
  sleep: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  heart: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
  insights: <><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z" /></>,
  records: <><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 13h7M9 17h5" /></>,
  visit: <><rect x="4" y="4" width="16" height="17" rx="2" /><path d="M8 2v4M16 2v4M4 10h16" /></>,
  imaging: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="12" cy="12" r="4" /></>,
  person: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
};
const Icon = ({ k }: { k: keyof typeof I }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden>{I[k]}</svg>;

const NAV: { path: string; label: string; icon: keyof typeof I; ready: boolean }[] = [
  { path: '/today', label: 'Today', icon: 'today', ready: true },
  { path: '/summary', label: 'Summary', icon: 'person', ready: true },
  { path: '/compare', label: 'Compare', icon: 'compare', ready: true },
  { path: '/labs', label: 'Labs', icon: 'labs', ready: true },
  { path: '/timeline', label: 'Timeline', icon: 'timeline', ready: true },
  { path: '/medications', label: 'Medications', icon: 'meds', ready: true },
  { path: '/sleep', label: 'Sleep', icon: 'sleep', ready: true },
  { path: '/heart', label: 'Heart', icon: 'heart', ready: true },
  { path: '/insights', label: 'Insights', icon: 'insights', ready: true },
  { path: '/imaging', label: 'Imaging', icon: 'imaging', ready: true },
  { path: '/records', label: 'Documents', icon: 'records', ready: true },
  { path: '/visit', label: 'Visit prep', icon: 'visit', ready: true },
];

function useTheme(): [string, () => void] {
  const [theme, setTheme] = useState<string>(() => { try { return localStorage.getItem('theme') ?? 'system'; } catch { return 'system'; } });
  useEffect(() => {
    if (theme === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('theme', theme); } catch { /* private mode */ }
  }, [theme]);
  return [theme, () => setTheme(t => (t === 'system' ? 'light' : t === 'light' ? 'dark' : 'system'))];
}

export function App() {
  const route = useRoute();
  const { data: overview, error } = useApi<Overview>('/api/overview');
  const [theme, cycleTheme] = useTheme();
  const name = overview?.profile.find(p => p.detail === 'Name')?.value;
  return (
    <div className="app">
      <aside className="side">
        <div className="brand"><span className="brand-mark">B</span>Bitácora</div>
        <nav className="nav" aria-label="Sections">
          {NAV.filter(n => n.ready).map(n => <a key={n.path} href={href(n.path)} aria-current={route.path === n.path ? 'page' : undefined}><Icon k={n.icon} />{n.label}</a>)}
          {NAV.some(n => !n.ready) && <div className="nav-label">Coming next</div>}
          {NAV.filter(n => !n.ready).map(n => <span key={n.path} className="nav-a soon" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 10px', color: 'var(--muted)', fontSize: 14 }}><Icon k={n.icon} />{n.label}</span>)}
        </nav>
        <div className="side-foot">
          {name && <div><b style={{ color: 'var(--ink-2)', fontWeight: 600 }}>{name}</b><br />Data to {overview && fmtDate(overview.today)}</div>}
          <button className="btn" onClick={cycleTheme} style={{ alignSelf: 'flex-start' }}><Icon k="sun" />Theme: {theme}</button>
        </div>
      </aside>
      <main className="main">
        {error && <div className="card empty">The API isn't answering. Start it with <code>npm run dev</code> and check that <code>VAULT_DB</code> points to a vault database.</div>}
        {overview && route.path === '/today' && <Today overview={overview} />}
        {overview && route.path === '/compare' && <Compare route={route} overview={overview} />}
        {overview && route.path === '/labs' && <Labs overview={overview} />}
        {overview && route.path === '/imaging' && <Imaging />}
        {overview && route.path === '/timeline' && <Timeline />}
        {overview && route.path === '/summary' && <Summary />}
        {overview && route.path === '/medications' && <Medications route={route} />}
        {overview && route.path === '/sleep' && <Sleep route={route} overview={overview} />}
        {overview && route.path === '/heart' && <Heart overview={overview} />}
        {overview && route.path === '/insights' && <Insights route={route} />}
        {overview && route.path === '/visit' && <Visit route={route} />}
        {overview && route.path === '/records' && <Records route={route} overview={overview} />}
        {overview && !['/today', '/summary', '/compare', '/labs', '/imaging', '/timeline', '/medications', '/sleep', '/heart', '/insights', '/visit', '/records'].includes(route.path) && <div className="page"><h1>Not built yet</h1><p className="muted">This screen is next on the list.</p></div>}
      </main>
      <DocPanel />
    </div>
  );
}
