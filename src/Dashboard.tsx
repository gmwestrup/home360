import { ArrowDownRight, ArrowRight, Boxes, CalendarDays, Check, CircleDollarSign, ClipboardCheck, FileText, ShieldCheck, Wrench, type LucideIcon } from 'lucide-react';
import { add, byType, daysLeft, displayName, money, monthly, pretty, scheduled, type Row } from './model';
import { Empty } from './ui';

export function Badge({ children, tone = 'soft' }: { children: string; tone?: string }) {
  return <span className={'badge ' + tone}>{children}</span>;
}
function CardTitle({ title, info, link, click }: { title: string; info?: string; link?: string; click?: () => void }) {
  return <div className="card-title"><div><h2>{title}</h2>{info && <p>{info}</p>}</div>
    {link && <button className="text-button" onClick={click}>{link}<ArrowRight size={15}/></button>}</div>;
}
const taskDate = (row: Row) => row.due ? pretty(row.due) : Number(row.dueMileage).toLocaleString() + ' mi';
const hues = ['#386451', '#71a086', '#abc4a4', '#d8b27e', '#e7dac3', '#c5dce2', '#a0b0ac'];
const metrics: { label: string; icon: LucideIcon; variant: string; page: string }[] = [
  { label: 'Household assets', icon: Boxes, variant: 'green', page: 'assets' },
  { label: 'Monthly recurring', icon: CircleDollarSign, variant: 'blue', page: 'recurring' },
  { label: 'Maintenance due', icon: Wrench, variant: 'amber', page: 'tasks' },
  { label: 'Warranties expiring', icon: ShieldCheck, variant: 'purple', page: 'warranties' },
];

export function Dashboard({ rows, go, edit, complete, empty, demo, isOwner }: {
  rows: Row[]; go: (page: string) => void; edit: (row: Row) => void; complete: (row: Row) => void;
  empty: () => void; demo: () => void; isOwner: boolean;
}) {
  const assets = byType(rows, 'assets');
  const bills = byType(rows, 'recurring').filter(r => r.status !== 'Paused');
  const tasks = byType(rows, 'tasks').filter(r => !r.closed).sort((a, b) => daysLeft(a.due) - daysLeft(b.due));
  const due = tasks.filter(r => scheduled(r, rows));
  const warranties = byType(rows, 'warranties').filter(r => daysLeft(r.expiry) <= 90)
    .sort((a, b) => daysLeft(a.expiry) - daysLeft(b.expiry));
  const total = bills.reduce((sum, bill) => sum + monthly(bill), 0);
  const counted = new Map<string, number>();
  for (const bill of bills) {
    const category = String(bill.category);
    counted.set(category, (counted.get(category) || 0) + monthly(bill));
  }
  const categories = [...counted].sort((a, b) => b[1] - a[1]);
  let end = 0;
  const gradient = total > 0 ? categories.map(([, value], i) => {
    const start = end; end += value * 100 / total;
    return hues[i % hues.length] + ' ' + start + '% ' + end + '%';
  }).join(',') : '#e9eee8 0% 100%';
  const stats = [
    [String(assets.length), money(add(assets, 'price')) + ' purchase value'],
    [money(total), bills.length + ' active bills'],
    [String(due.length), due.filter(r => daysLeft(r.due) < 0).length + ' overdue'],
    [String(warranties.length), 'Overdue or within 90 days'],
  ];
  const upcoming = [...due, ...tasks.filter(r => !due.includes(r))].slice(0, 5);
  const fileRows = byType(rows, 'documents').slice(-3).reverse();
  const registrations = byType(rows, 'vehicles').filter(r => daysLeft(r.registration) <= 30);
  const renewals = bills.filter(r => daysLeft(r.due) <= 30).sort((a, b) => daysLeft(a.due) - daysLeft(b.due));

  return <>
    {rows.length === 0 && <section className="start-banner"><div><h2>Make this space yours</h2><p>Add your first appliance, piece of equipment, or vehicle.</p></div>
      <div className="actions">{isOwner && <button className="button secondary" onClick={demo}>Explore sample home</button>}
        <button className="button primary" onClick={empty}>Add your first asset<ArrowRight size={16}/></button></div></section>}
    <div className="metrics">{metrics.map(({ icon: Icon, label, variant, page }, i) =>
      <button key={page} className="metric card" onClick={() => go(page)}><span className={'metric-icon ' + variant}><Icon size={20}/></span>
        <span className="metric-label">{label}</span><strong>{stats[i][0]}</strong><span className="metric-detail">{stats[i][1]}</span></button>)}</div>
    <div className="dashboard-grid">
      <section className="card panel"><CardTitle title="Upcoming maintenance" info="Scheduled work across this property" link="View schedule" click={() => go('tasks')}/>
        {!upcoming.length ? <Empty title="No tasks scheduled">Add a task to start your maintenance calendar.</Empty> : <div className="dashboard-list">{upcoming.map(row => {
          const asset = rows.find(r => r.id === row.assetId);
          return <div className="dashboard-row" key={row.id}><span className="row-icon"><Wrench size={17}/></span>
            <button className="row-main text-start" onClick={() => edit(row)}><strong>{displayName(row)}</strong><small>{asset ? displayName(asset) : 'Property maintenance'}</small></button>
            <span className="row-date">{taskDate(row)}</span>
            <Badge tone={daysLeft(row.due) < 0 ? 'alert' : due.includes(row) ? 'warn' : 'soft'}>{daysLeft(row.due) < 0 ? 'Overdue' : due.includes(row) ? 'Due soon' : 'Upcoming'}</Badge>
            <button className="icon-button complete" aria-label={'Complete ' + displayName(row)} title="Complete task" onClick={() => complete(row)}><Check size={17}/></button>
          </div>;
        })}</div>}
      </section>
      <section className="card panel spending"><CardTitle title="Monthly expenses" info="Recurring costs by category" link="View expenses" click={() => go('recurring')}/>
        <div className="spend-body"><div className="donut" style={{ background: 'conic-gradient(' + gradient + ')' }}>
          <div><strong>{money(total)}</strong><small>per month</small></div></div>
          {categories.length > 0 ? <div className="legend">{categories.map(([category, value], i) => <div key={category}>
            <span className="legend-dot" style={{ background: hues[i % hues.length] }}/><span>{category}</span><strong>{money(value)}</strong>
          </div>)}</div> : <p className="muted">Add recurring bills to see where your monthly spending goes.</p>}</div>
      </section>
      <section className="card panel"><CardTitle title="Warranty watch" info="Expiring coverage to review" link="View warranties" click={() => go('warranties')}/>
        {!warranties.length ? <Empty title="No warranties need attention">Coverage ending within 90 days appears here.</Empty> :
          <div className="dashboard-list">{warranties.slice(0, 4).map(warranty => <div className="dashboard-row" key={warranty.id}>
            <span className="row-icon"><ShieldCheck size={17}/></span><button className="row-main text-start" onClick={() => edit(warranty)}>
              <strong>{rows.find(r => r.id === warranty.assetId)?.name || displayName(warranty)}</strong><small>{displayName(warranty)}</small></button>
            <span className="row-date">{pretty(warranty.expiry)}</span><Badge tone={daysLeft(warranty.expiry) < 0 ? 'alert' : 'warn'}>{daysLeft(warranty.expiry) < 0 ? 'Expired' : daysLeft(warranty.expiry) + ' days'}</Badge>
          </div>)}</div>}
      </section>
      <section className="card panel"><CardTitle title="Coming up" info="Bill renewals and vehicle registrations" link="View bills" click={() => go('recurring')}/>
        {!renewals.length && !registrations.length ? <Empty title="Nothing due in the next 30 days"/> :
          <div className="dashboard-list">{[...renewals, ...registrations].slice(0, 5).map(row => <div className="dashboard-row" key={row.id}>
            <span className="row-icon"><CalendarDays size={17}/></span><button className="row-main text-start" onClick={() => edit(row)}>
              <strong>{displayName(row)}</strong><small>{row.type === 'vehicles' ? 'Registration renewal' : money(row.amount)}</small></button>
            <span className="row-date">{pretty(row.due || row.registration)}</span>
          </div>)}</div>}
      </section>
      {fileRows.length > 0 && <section className="card panel"><CardTitle title="Recent documents" link="View documents" click={() => go('documents')}/>
        {fileRows.map(row => <div className="dashboard-row" key={row.id}><span className="row-icon"><FileText size={17}/></span><button className="row-main text-start" onClick={() => edit(row)}>
          <strong>{displayName(row)}</strong><small>{row.category}</small></button></div>)}</section>}
    </div>
  </>;
}

export function Forecast({ rows, edit }: { rows: Row[]; edit: (row: Row) => void }) {
  const current = new Date().getFullYear();
  const years = Array.from({ length: 5 }, (_, i) => current + i);
  const assets = byType(rows, 'assets').filter(row => row.condition !== 'Retired').map(row => ({
    row, year: Number(row.replacementYear) || (row.purchased && row.usefulLife ? Number(String(row.purchased).slice(0, 4)) + Number(row.usefulLife) : null),
  }));
  const totals = years.map(year => assets.filter(({ year: target }) => target && Math.max(current, target) === year)
    .reduce((total, { row }) => total + Number(row.replacementCost || 0), 0));
  const max = Math.max(...totals, 1);
  return <><section className="card panel"><CardTitle title="Five-year replacement forecast" info="Based on explicit replacement years or purchase year plus useful life. Past-due items roll into the current year."/>
    <div className="forecast">{years.map((year, i) => <div className="forecast-column" key={year}><strong>{money(totals[i])}</strong>
      <div className="bar-space"><div style={{ height: Math.max(2, totals[i] * 100 / max) + '%' }}/></div><span>{year}</span></div>)}</div></section>
    <section className="card panel spaced"><CardTitle title="Asset replacement estimates" info="Update an asset to set an estimated cost, service life, or target year."/>
      {assets.length ? assets.sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999)).map(({ row, year }) =>
        <div className="dashboard-row" key={row.id}><span className="row-icon"><ArrowDownRight size={17}/></span><button className="row-main text-start" onClick={() => edit(row)}>
          <strong>{displayName(row)}</strong><small>{row.condition} · {year ?? 'Year not set'}</small></button><strong>{money(row.replacementCost)}</strong></div>)
        : <Empty title="No assets to forecast"/>}</section></>;
}

export function SummaryBanner({ children }: { children: React.ReactNode }) {
  return <div className="summary-banner"><ClipboardCheck size={19}/>{children}</div>;
}

