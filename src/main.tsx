import { useEffect, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Bell, Boxes, Building2, CalendarDays, CarFront, ChevronDown, CircleDollarSign, ClipboardList, FileCheck2,
  Files, FolderKanban, LayoutDashboard, LogOut, Menu, Plus, Settings2, ShieldCheck, TrendingUp, Users, Wrench, X,
  type LucideIcon,
} from 'lucide-react';
import { Dashboard, Forecast } from './Dashboard';
import { Insurance, RecordDetail, RecordTable, Settings, table } from './Records';
import { api, ApiError, byType, daysLeft, displayName, scheduled, type Data, type Row, type Status } from './model';
import { Auth, Brand, Editor, type Draft } from './ui';
import './style.css';

const groups: { title: string; items: [string, string, LucideIcon][] }[] = [
  { title: 'Overview', items: [['overview', 'Dashboard', LayoutDashboard], ['assets', 'Asset inventory', Boxes],
    ['tasks', 'Maintenance', Wrench], ['warranties', 'Warranties', ShieldCheck], ['recurring', 'Expenses & bills', CircleDollarSign]] },
  { title: 'Household', items: [['properties', 'Properties', Building2], ['documents', 'Documents', Files],
    ['projects', 'Projects', FolderKanban], ['contractors', 'Contractors', Users], ['vehicles', 'Vehicles', CarFront]] },
  { title: 'Planning', items: [['forecast', 'Replacement plan', TrendingUp], ['insurance', 'Insurance report', FileCheck2], ['settings', 'Settings', Settings2]] },
];
const pages = Object.fromEntries(groups.flatMap(group => group.items.map(([id, name]) => [id, name])));
const subPages: Record<string, [string, string][]> = {
  tasks: [['tasks', 'Schedule'], ['history', 'Service history']],
  recurring: [['recurring', 'Recurring bills'], ['expenses', 'Transactions'], ['budgets', 'Budgets']],
};

function App() {
  const [status, setStatus] = useState<Status>();
  const [data, setData] = useState<Data>();
  const [startupError, setStartupError] = useState('');
  const [page, setPage] = useState('overview');
  const [property, setProperty] = useState(() => localStorage.getItem('home360-property') || '');
  const [draft, setDraft] = useState<Draft>();
  const [detail, setDetail] = useState<Row>();
  const [toast, setToast] = useState('');
  const [mobile, setMobile] = useState(false);
  const [notifications, setNotifications] = useState(false);

  async function bootstrap() {
    const next = await api<Data>('/bootstrap');
    setData(next);
    setProperty(previous => {
      const properties = byType(next.records, 'properties');
      return properties.some(r => r.id === previous) ? previous : properties[0]?.id || '';
    });
  }
  async function launch() {
    setStartupError('');
    try {
      const info = await api<Status>('/status'); setStatus(info);
      if (!info.setup) await bootstrap().catch(error => { if (!(error instanceof ApiError && error.status === 401)) throw error; });
    } catch (error) { setStartupError((error as Error).message); }
  }
  useEffect(() => { void launch(); }, []);
  useEffect(() => { if (property) localStorage.setItem('home360-property', property); }, [property]);
  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(''), 6500);
    return () => clearTimeout(timeout);
  }, [toast]);
  function go(next: string) { setPage(next); setMobile(false); setNotifications(false); }
  function open(row: Row) { setDraft(undefined); setDetail(row); setNotifications(false); }
  function edit(next: Draft) { setDetail(undefined); setDraft(next); }
  async function action(path: string, method: string, body: object, success: string) {
    try {
      await api(path, method, body); await bootstrap(); setToast(success);
    } catch (error) {
      setToast((error as Error).message);
      if (error instanceof ApiError && error.status === 401) { setData(undefined); setDraft(undefined); setDetail(undefined); }
      if (method === 'DELETE') throw error;
    }
  }
  async function logout() {
    try { await api('/logout', 'POST'); } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) { setToast((error as Error).message); return; }
    }
    setData(undefined); setStatus(previous => previous && { ...previous, setup: false }); go('overview');
  }
  async function sample() {
    try {
      const created = await api<Row>('/sample', 'POST', {});
      await bootstrap(); setProperty(created.id); setToast('Sample Home is ready.');
    } catch (error) { setToast((error as Error).message); }
  }
  if (startupError || !status) return <main className="startup"><Brand/>{startupError ? <><p role="alert">{startupError}</p><button className="button primary" onClick={() => void launch()}>Retry connection</button></> : <p>Opening Home360…</p>}</main>;
  if (!data) return <Auth status={status} enter={bootstrap}/>;

  const propertyRow = data.records.find(r => r.id === property);
  const rows = data.records.filter(r => page === 'properties' ? r.type === 'properties' : r.propertyId === property);
  const reminders = rows.filter(r => (r.type === 'warranties' && daysLeft(r.expiry) <= 90)
    || (r.type === 'tasks' && scheduled(r, rows)) || (r.type === 'recurring' && r.status !== 'Paused' && daysLeft(r.due) <= 30)
    || (r.type === 'vehicles' && daysLeft(r.registration) <= 30));
  const active = page === 'history' ? 'tasks' : ['budgets', 'expenses'].includes(page) ? 'recurring' : page;
  const owner = data.user.role === 'owner';
  const title = page === 'overview' ? 'Household dashboard' : pages[active];
  const date = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date());
  const theme = data.household.accent ? { '--accent': data.household.accent } as CSSProperties : undefined;

  return <div className="shell" style={theme}>
    {mobile && <button className="overlay" aria-label="Close navigation" onClick={() => setMobile(false)}/>}
    <aside className={'sidebar' + (mobile ? ' open' : '')}><Brand/>
      <div className="property-select"><span className="property-icon"><Building2 size={17}/></span>
        <div><label htmlFor="property">ACTIVE PROPERTY</label><select id="property" value={property} onChange={e => { setProperty(e.target.value); setNotifications(false); }}>
          {byType(data.records, 'properties').map(r => <option key={r.id} value={r.id}>{displayName(r)}</option>)}</select></div><ChevronDown size={15}/></div>
      <nav aria-label="Main navigation">{groups.map(group => <div className="nav-group" key={group.title}><div className="nav-label">{group.title}</div>
        {group.items.map(([id, name, Icon]) => <button key={id} onClick={() => go(id)} aria-current={id === active ? 'page' : undefined}
          className={id === active ? 'nav-item active' : 'nav-item'}><Icon size={17}/>{name}</button>)}</div>)}</nav>
      <div className="sidebar-foot"><span className="avatar">{data.user.name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span>
        <div><strong>{data.user.name}</strong><small>{data.household.name}</small></div><button className="icon-button" title="Sign out" aria-label="Sign out" onClick={() => void logout()}><LogOut size={17}/></button></div>
    </aside>
    <div className="workspace">
      <header className="topbar"><div className="crumb"><button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobile(true)}><Menu size={22}/></button>
        <span>{propertyRow?.name || 'Household'}</span><span className="crumb-divider">/</span><strong>{pages[active]}</strong></div>
        <div className="top-actions"><button className="icon-button notification-button" aria-label="Reminders" aria-expanded={notifications} onClick={() => setNotifications(!notifications)}>
          <Bell size={20}/>{!!reminders.length && <i/>}</button>
          <button className="button primary" onClick={() => edit({ type: 'assets' })}><Plus size={17}/> Add asset</button></div>
      </header>
      {notifications && <section className="notifications card"><header><h2>Reminders</h2><button className="icon-button" aria-label="Close reminders" onClick={() => setNotifications(false)}><X size={17}/></button></header>
        {!reminders.length && <p>You’re all caught up.</p>}{reminders.map(row => <button key={row.id} className="related-row" onClick={() => open(row)}><span><strong>{displayName(row)}</strong>
          <small>{row.type === 'tasks' ? 'Maintenance' : row.type === 'warranties' ? 'Warranty' : row.type === 'vehicles' ? 'Registration' : 'Bill renewal'}</small></span></button>)}</section>}
      <main>
        <div className="page-head"><div><h1>{title}</h1><p>{page === 'overview' ? 'An overview of what you own, what’s due, and what it costs.' :
          table[page]?.subtitle || { forecast: 'Plan for the next five years of major replacements.', insurance: 'Keep a copy of your household inventory for insurance claims.', settings: 'Manage your account, household and legacy data.' }[page]}</p></div>
          {page === 'overview' && <span className="date-chip"><CalendarDays size={17}/>{date}</span>}</div>
        {subPages[active] && <div className="tabs" aria-label={title}>{subPages[active].map(([id, label]) =>
          <button key={id} className={page === id ? 'current' : ''} onClick={() => go(id)}>{label}</button>)}</div>}
        {page === 'overview' && <Dashboard rows={rows} go={go} edit={open} complete={row => edit({ type: 'history', complete: row })} empty={() => edit({ type: 'assets' })} demo={() => void sample()} isOwner={owner}/>}
        {page === 'forecast' && <Forecast rows={rows} edit={row => edit({ type: 'assets', row })}/>}
        {page === 'insurance' && <Insurance rows={rows} property={property} notice={setToast}/>}
        {page === 'settings' && <Settings data={data} property={property} bootstrap={bootstrap} notice={setToast}/>}
        {table[page] && <RecordTable key={page + property} page={page} rows={rows} draft={edit} detail={open} action={action} notice={setToast} owner={owner}/>}
        <footer className="workspace-foot"><span>Home360 by ProServExpress</span><span>v{data.version}</span></footer>
      </main>
    </div>
    {draft && <Editor key={draft.type + (draft.row?.id || draft.complete?.id || '')} draft={draft} data={data} property={property}
      close={() => setDraft(undefined)} saved={async message => { await bootstrap(); setDraft(undefined); setToast(message); }}/>}
    {detail && <RecordDetail key={detail.id} row={detail} data={data} edit={edit} detail={open} close={() => setDetail(undefined)} action={action} notice={setToast}/>}
    {toast && <div className="toast" role="status"><ClipboardList size={18}/>{toast}<button className="icon-button" aria-label="Dismiss notification" onClick={() => setToast('')}><X size={16}/></button></div>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App/>);
if ('serviceWorker' in navigator && !navigator.userAgent.includes('Electron')) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

