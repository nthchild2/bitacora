import { DataBrowser, SearchField, Shell, ThemeButton, go, href, useApi, useRoute, type NavGroup } from 'vault-kit/ui';
import type { Overview } from './lib/api';
import { Home } from './screens/Home';
import { Compare } from './screens/Compare';
import { Labs } from './screens/Labs';
import { Imaging } from './screens/Imaging';
import { Volume } from './screens/Volume';
import { Body } from './screens/Body';
import { Replay } from './screens/Replay';
import { Mind } from './screens/Mind';
import { Records } from './screens/Records';
import { Summary } from './screens/Summary';
import { Timeline } from './screens/Timeline';
import { Medications } from './screens/Medications';
import { Sleep } from './screens/Sleep';
import { Heart } from './screens/Heart';
import { Insights } from './screens/Insights';
import { Visit } from './screens/Visit';
import { Workouts } from './screens/Workouts';
import { Activity } from './screens/Activity';
import { DocPanel } from './components/DocPanel';
import { ScreenBoundary } from './components/ScreenBoundary';

const NAV: NavGroup[] = [
  { label: null, items: [{ path: '/today', label: 'Home', icon: 'home' }, { path: '/compare', label: 'Trends', icon: 'trends' }, { path: '/timeline', label: 'Timeline', icon: 'clock' }, { path: '/replay', label: 'Replay', icon: 'play' }, { path: '/insights', label: 'Insights', icon: 'bulb' }] },
  { label: 'Your body', items: [{ path: '/sleep', label: 'Sleep', icon: 'moon' }, { path: '/heart', label: 'Heart', icon: 'heart' }, { path: '/body', label: 'Body', icon: 'scale' }, { path: '/mind', label: 'Mind', icon: 'mind' }, { path: '/workouts', label: 'Workouts', icon: 'steps' }, { path: '/activity', label: 'Activity', icon: 'rings' }, { path: '/labs', label: 'Labs', icon: 'flask' }, { path: '/medications', label: 'Medications', icon: 'pill' }, { path: '/imaging', label: 'Imaging', icon: 'scan' }] },
  { label: 'Records', items: [{ path: '/records', label: 'Documents', icon: 'doc' }, { path: '/summary', label: 'Profile', icon: 'user' }, { path: '/data', label: 'All data', icon: 'table' }] },
];
const PATHS = [...NAV.flatMap(g => g.items.map(n => n.path)), '/visit', '/imaging/3d'];

export function App() {
  const route = useRoute('/today');
  const { data: overview, error } = useApi<Overview>('/api/overview');
  const name = overview?.profile.find(p => p.detail === 'Name')?.value;
  const initials = name ? name.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() : '';
  const tools = (
    <>
      <SearchField label="Search your record" onSearch={q => go('/records', { q })} />
      <ThemeButton />
      <a className="avatarbtn" href={href('/summary')} aria-label="Profile">{initials}</a>
    </>
  );
  return (
    <Shell brand={{ name: 'Bitácora', mark: 'b', path: '/today' }} nav={NAV} path={route.path} tools={tools} after={<DocPanel />}
      railCard={<><b>Seeing a doctor soon?</b>One page with what matters, ready to print.<a className="button" href={href('/visit')}>Prepare a visit</a></>}>
      {error && <div className="surface">The API isn't answering. Start it with <code>npm run dev</code> and check that <code>VAULT_DB</code> points to a vault database.</div>}
      <ScreenBoundary key={route.path}>
      {overview && route.path === '/today' && <Home route={route} overview={overview} />}
      {overview && route.path === '/compare' && <Compare route={route} overview={overview} />}
      {overview && route.path === '/labs' && <Labs overview={overview} />}
      {overview && route.path === '/imaging' && <Imaging />}
      {overview && route.path === '/imaging/3d' && <Volume route={route} />}
      {overview && route.path === '/timeline' && <Timeline route={route} />}
      {overview && route.path === '/summary' && <Summary />}
      {overview && route.path === '/medications' && <Medications route={route} />}
      {overview && route.path === '/sleep' && <Sleep route={route} overview={overview} />}
      {overview && route.path === '/heart' && <Heart route={route} overview={overview} />}
      {overview && route.path === '/body' && <Body route={route} overview={overview} />}
      {overview && route.path === '/replay' && <Replay />}
      {overview && route.path === '/mind' && <Mind />}
      {overview && route.path === '/insights' && <Insights route={route} />}
      {overview && route.path === '/visit' && <Visit route={route} />}
      {overview && route.path === '/workouts' && <Workouts route={route} />}
      {overview && route.path === '/activity' && <Activity route={route} />}
      {overview && route.path === '/data' && <DataBrowser route={route} />}
      {overview && route.path === '/records' && <Records route={route} overview={overview} />}
      {overview && !PATHS.includes(route.path) && <div className="page"><h1>Not found</h1><p className="muted">There is no screen at this address.</p></div>}
      </ScreenBoundary>
    </Shell>
  );
}
