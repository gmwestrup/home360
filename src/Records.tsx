import { useState, type FormEvent } from 'react';
import { ArrowDownToLine, ArrowUpRight, Camera, Check, ChevronRight, FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { add, api, byType, day, daysLeft, displayName, money, monthly, pretty, scheduled, type Data, type Row } from './model';
import { Badge, SummaryBanner } from './Dashboard';
import { DocumentButton, download, Empty, Modal, SearchBox, singular, type Draft } from './ui';

type PageConfig = { subtitle: string; columns: [string, string][] };
export const table: Record<string, PageConfig> = {
  assets: { subtitle: 'Inventory, purchase details, photos and receipts.', columns: [['category', 'Category'], ['location', 'Location'], ['price', 'Purchase price'], ['condition', 'Condition']] },
  tasks: { subtitle: 'Schedule work by date or vehicle mileage and record completions.', columns: [['assetId', 'Asset'], ['due', 'Due date'], ['dueMileage', 'Due mileage'], ['taskStatus', 'Status']] },
  history: { subtitle: 'Completed maintenance, contractors, used parts and costs.', columns: [['assetId', 'Asset'], ['contractorId', 'Contractor'], ['completed', 'Completed'], ['cost', 'Cost']] },
  warranties: { subtitle: 'Coverage dates, providers and contact details.', columns: [['assetId', 'Asset'], ['expiry', 'Expiration'], ['contact', 'Contact'], ['warrantyStatus', 'Status']] },
  recurring: { subtitle: 'Manage bills, subscriptions and upcoming renewal dates.', columns: [['category', 'Category'], ['amount', 'Amount'], ['frequency', 'Frequency'], ['due', 'Next renewal'], ['status', 'Status']] },
  expenses: { subtitle: 'Log actual spending and associate it with an asset, project or contractor.', columns: [['category', 'Category'], ['amount', 'Amount'], ['paid', 'Paid on'], ['projectId', 'Project']] },
  budgets: { subtitle: 'Compare monthly spending by category against planned amounts.', columns: [['amount', 'Monthly budget'], ['actual', 'Spent this month'], ['remaining', 'Remaining']] },
  documents: { subtitle: 'Keep receipts, manuals, policies and project files linked to your records.', columns: [['category', 'Category'], ['assetId', 'Asset'], ['projectId', 'Project'], ['fileName', 'File']] },
  projects: { subtitle: 'Track improvements from the first quote through completion.', columns: [['status', 'Status'], ['budget', 'Budget'], ['projectSpent', 'Actual cost'], ['due', 'Target completion']] },
  contractors: { subtitle: 'Contact information, service agreements and related work.', columns: [['category', 'Trade'], ['person', 'Contact'], ['phone', 'Phone'], ['email', 'Email']] },
  vehicles: { subtitle: 'Vehicle details, registration dates, odometer readings and service.', columns: [['vin', 'VIN'], ['odometer', 'Odometer'], ['registration', 'Registration'], ['insurance', 'Insurance']] },
  properties: { subtitle: 'Manage the homes and properties in your household.', columns: [['address', 'Address'], ['notes', 'Notes']] },
};
const dates = ['due', 'expiry', 'completed', 'registration', 'paid', 'purchased', 'start', 'tires'];
const moneyFields = ['amount', 'budget', 'cost', 'price', 'replacementCost', 'loan'];
const numbers = ['odometer', 'dueMileage'];

export function RecordTable({ page, rows, draft, detail, action, notice, owner }: {
  page: string; rows: Row[]; draft: (draft: Draft) => void; detail: (row: Row) => void;
  action: (path: string, method: string, body: object, success: string) => Promise<void>;
  notice: (text: string) => void; owner: boolean;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const config = table[page];
  const entries = byType(rows, page);
  const matching = entries.filter(row => (!filter || row.category === filter) &&
    Object.values(row).filter(v => typeof v === 'string').join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => page === 'tasks' ? daysLeft(a.due) - daysLeft(b.due) : displayName(a).localeCompare(displayName(b)));
  const categories = [...new Set(entries.map(r => r.category).filter(Boolean))].sort();
  const spent = (category: unknown) => add(byType(rows, 'expenses').filter(r => r.category === category && String(r.paid).startsWith(day().slice(0, 7))), 'amount');
  function cell(row: Row, key: string) {
    const value = row[key];
    if (dates.includes(key)) return pretty(value);
    if (moneyFields.includes(key)) return money(value);
    if (numbers.includes(key) && value != null) return Number(value).toLocaleString() + ' mi';
    if (key.endsWith('Id')) return rows.find(r => r.id === value)?.name || '—';
    if (key === 'taskStatus') return <Badge tone={row.closed ? 'soft' : daysLeft(row.due) < 0 ? 'alert' : scheduled(row, rows) ? 'warn' : 'soft'}>
      {row.closed ? 'Complete' : daysLeft(row.due) < 0 ? 'Overdue' : scheduled(row, rows) ? 'Due soon' : 'Upcoming'}</Badge>;
    if (key === 'warrantyStatus') return <Badge tone={daysLeft(row.expiry) < 0 ? 'alert' : daysLeft(row.expiry) <= 90 ? 'warn' : 'soft'}>
      {daysLeft(row.expiry) < 0 ? 'Expired' : daysLeft(row.expiry) <= 90 ? 'Expiring' : 'Active'}</Badge>;
    if (key === 'condition' || key === 'status') return <Badge tone={value === 'Needs attention' || value === 'Review' ? 'warn' : 'soft'}>{String(value || '—')}</Badge>;
    if (key === 'projectSpent') return money(add(byType(rows, 'expenses').filter(e => e.projectId === row.id), 'amount'));
    if (key === 'actual') return money(spent(row.category));
    if (key === 'remaining') return money(Number(row.amount) - spent(row.category));
    return String(value ?? '—');
  }
  const mayAdd = page !== 'properties' || owner;
  return <>
    {page === 'recurring' && <SummaryBanner>Estimated monthly recurring <strong>{money(entries.filter(r => r.status !== 'Paused').reduce((sum, r) => sum + monthly(r), 0))}</strong></SummaryBanner>}
    <section className="card table-card"><div className="table-toolbar"><div className="actions">
      <SearchBox value={query} change={setQuery} placeholder={'Search ' + ({ history: 'service history', recurring: 'bills' }[page] || page)}/>
      {!!categories.length && page !== 'budgets' && <select aria-label="Filter by category" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">All categories</option>{categories.map(category => <option key={category}>{category}</option>)}</select>}</div>
      {mayAdd && <button className="button primary" onClick={() => draft({ type: page })}><Plus size={17}/> Add {singular[page]}</button>}</div>
    {matching.length ? <div className="table-scroll"><table><thead><tr><th>{page === 'budgets' ? 'Category' : 'Name'}</th>
      {config.columns.map(([key, label]) => <th key={key}>{label}</th>)}<th scope="col"><span className="sr-only">Actions</span></th></tr></thead><tbody>
      {matching.map(row => <tr key={row.id}><th scope="row"><button className="text-start row-link" onClick={() => detail(row)}>{displayName(row)}</button></th>
        {config.columns.map(([key]) => <td key={key}>{cell(row, key)}</td>)}
        <td><div className="table-actions">
          {page === 'tasks' && !row.closed && <button className="icon-button" aria-label={'Complete ' + displayName(row)} title="Complete task" onClick={() => draft({ type: 'history', complete: row })}><Check size={18}/></button>}
          {page === 'recurring' && row.status !== 'Paused' && <button className="icon-button" aria-label={'Record renewal for ' + displayName(row)} title="Record renewal" onClick={() => void action('/renewals/' + row.id, 'POST', { due: row.due }, 'Renewal recorded.')}><Check size={18}/></button>}
          {page === 'documents' && <DocumentButton row={row} error={notice}/>}
          <button className="icon-button" title="View record" aria-label={'View ' + displayName(row)} onClick={() => detail(row)}><ChevronRight size={17}/></button>
        </div></td></tr>)}</tbody></table></div> : <Empty title={entries.length ? 'No matching records' : 'No records yet'} add={!entries.length && mayAdd ? () => draft({ type: page }) : undefined}>
          {entries.length ? 'Try a different search or category.' : config.subtitle}</Empty>}
    <div className="table-foot">{matching.length} {matching.length === 1 ? 'record' : 'records'}</div></section>
  </>;
}

export function RecordDetail({ row, data, edit, detail, close, action, notice }: {
  row: Row; data: Data; edit: (draft: Draft) => void; detail: (row: Row) => void; close: () => void;
  action: (path: string, method: string, body: object, success: string) => Promise<void>; notice: (text: string) => void;
}) {
  const fields = data.schemas[row.type];
  const rows = data.records;
  const [confirm, setConfirm] = useState(false);
  const related = rows.filter(r => r.id !== row.id && (r.taskId === row.id || r.serviceId === row.id ||
    data.schemas[r.type].some(field => field.type === 'link' && r[field.key] === row.id)
    || (row.type === 'vehicles' && r.assetId === row.assetId && r.type !== 'vehicles' && !!row.assetId)));
  const editable = row.type !== 'properties' || data.user.role === 'owner';
  const defaults = row.type === 'assets' || row.type === 'vehicles' ? { assetId: row.type === 'assets' ? row.id : row.assetId } :
    row.type === 'projects' ? { projectId: row.id } : row.type === 'contractors' ? { contractorId: row.id } :
    row.type === 'warranties' ? { warrantyId: row.id } : row.type === 'history' ? { serviceId: row.id } : {};
  const links = row.type === 'assets' ? ['tasks', 'warranties', 'documents', 'expenses', 'history'] :
    row.type === 'projects' || row.type === 'contractors' ? ['documents', 'expenses'] :
    row.type === 'vehicles' ? ['tasks', 'expenses', 'history'] : ['warranties', 'history'].includes(row.type) ? ['documents'] : [];

  return <Modal title={displayName(row)} close={close}><div className="detail">
    {row.type === 'documents' && String(row.mime).startsWith('image/') && <img className="document-preview" src={'/api/documents/' + row.id + '?preview=1'} alt={displayName(row)}/>}
    <dl className="detail-fields">{fields.filter(f => row[f.key] !== undefined && f.key !== 'name').map(field => {
      const raw = row[field.key];
      const value = field.type === 'link' ? rows.find(r => r.id === raw)?.name :
        field.type === 'date' ? pretty(raw) : moneyFields.includes(field.key) ? money(raw) : raw;
      return <div key={field.key}><dt>{field.label}</dt><dd>{value ?? '—'}</dd></div>;
    })}</dl>
    {!!links.length && <div className="related-actions">{links.map(type => <button className="button secondary" key={type} onClick={() => edit({ type, defaults })}>
      <Plus size={15}/> {singular[type]}</button>)}</div>}
    {row.type === 'assets' && maintenanceIdeas[String(row.category)] && <details className="maintenance-ideas">
      <summary>Maintenance templates</summary>
      <p className="muted">Set the date and interval from your equipment’s service instructions.</p>
      <div className="related-actions">{maintenanceIdeas[String(row.category)].map(name =>
        <button className="button secondary" key={name} onClick={() => edit({ type: 'tasks', defaults: { ...defaults, name, due: day() } })}>
          <Plus size={15}/> {name}</button>)}</div>
    </details>}
    {!!related.length && <section className="related"><h3>Related records</h3>{related.map(record =>
      <button className="related-row" key={record.id} onClick={() => detail(record)}><span><strong>{displayName(record)}</strong><small>{singular[record.type]}</small></span><ArrowUpRight size={16}/></button>)}</section>}
    {confirm && <div className="form-error" role="alert">Delete this record permanently? Linked records can block removal.<div className="actions">
      <button className="button secondary" onClick={() => setConfirm(false)}>Keep record</button>
      <button className="button danger" onClick={() => void action('/records/' + row.type + '/' + row.id, 'DELETE', {}, 'Record deleted.').then(close).catch(() => {})}>Delete record</button>
    </div></div>}
    <div className="modal-footer detail-footer">
      {editable && <button className="icon-button delete" aria-label="Delete record" title="Delete record" onClick={() => setConfirm(true)}><Trash2 size={18}/></button>}
      {row.type === 'documents' && <button className="button secondary" onClick={() => void download('/documents/' + row.id, String(row.fileName)).catch(e => notice(e.message))}><ArrowDownToLine size={16}/> Download</button>}
      {editable && <button className="button primary" onClick={() => edit({ type: row.type, row })}><Pencil size={16}/> Edit record</button>}
    </div>
  </div></Modal>;
}

const maintenanceIdeas: Record<string, string[]> = {
  Appliances: ['Replace filter', 'Inspect hoses and seals'],
  'Home systems': ['Replace filter', 'Schedule professional service', 'Inspect equipment'],
  Vehicles: ['Rotate tires', 'Change oil and filter', 'Schedule inspection'],
  'Tools & equipment': ['Seasonal service', 'Inspect and clean'],
  Electronics: ['Inspect cables and connections', 'Clean ventilation openings'],
};

export function Insurance({ rows, property, notice }: { rows: Row[]; property: string; notice: (text: string) => void }) {
  const assets = byType(rows, 'assets');
  return <><section className="card panel report-card"><span className="metric-icon green"><FileText size={24}/></span>
    <h2>Insurance inventory</h2><p>Export purchase and replacement values, serial numbers, locations and supporting filenames for the selected property. The PDF also includes attached JPEG and PNG photos.</p>
    <div className="actions">
      <button className="button primary" onClick={() => void download('/insurance.pdf?property=' + property, 'Home360-insurance.pdf').catch(e => notice(e.message))}><ArrowDownToLine size={17}/> Download PDF</button>
      <button className="button secondary" onClick={() => void download('/insurance.xlsx?property=' + property, 'Home360-insurance.xlsx').catch(e => notice(e.message))}><ArrowDownToLine size={17}/> Download Excel</button>
      <a className="button secondary" href={'/api/insurance-evidence.zip?property=' + property} download><ArrowDownToLine size={17}/> Download supporting files</a></div>
    </section><div className="metrics report-metrics">
      {[['Assets in report', assets.length], ['Purchase value recorded', money(add(assets, 'price'))], ['Replacement value recorded', money(add(assets, 'replacementCost'))], ['Linked photos', byType(rows, 'documents').filter(r => r.assetId && r.category === 'Photo').length]].map(([label, value]) =>
        <div className="card metric" key={label}><span className="metric-icon green"><Camera size={18}/></span><span className="metric-label">{label}</span><strong>{value}</strong></div>)}</div></>;
}

export function Settings({ data, property, bootstrap, notice }: {
  data: Data; property: string; bootstrap: () => Promise<void>; notice: (text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [remove, setRemove] = useState<string>();
  async function submit(event: FormEvent<HTMLFormElement>, path: string, method: string, message: string) {
    event.preventDefault();
    setBusy(true); setError('');
    const form = event.currentTarget;
    try {
      await api(path, method, Object.fromEntries(new FormData(form)));
      if (path !== '/household') form.reset();
      await bootstrap();
      notice(message);
    } catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  }
  async function legacy(file: File) {
    const form = new FormData(); form.set('file', file); form.set('propertyId', property);
    setBusy(true); setError('');
    try {
      const result = await api<{ assets: number; records: number }>('/import-legacy', 'POST', form);
      await bootstrap();
      notice('Imported ' + result.assets + ' assets and ' + result.records + ' related records.');
    } catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  }
  return <div className="settings-grid">{error && <div className="form-error span-two" role="alert">{error}</div>}
    {data.user.role === 'owner' && <><section className="card panel"><h2>Household</h2><form className="settings-form" onSubmit={e => void submit(e, '/household', 'PUT', 'Household settings saved.')}>
      <label>Household name<input name="name" defaultValue={data.household.name} maxLength={100} required/></label>
      <label>Accent color<input name="accent" type="color" defaultValue={data.household.accent || '#34634f'}/></label>
      <button className="button primary" disabled={busy}>Save settings</button></form></section>
      <section className="card panel"><h2>Household members</h2><p className="muted">Members share property records and have their own login.</p>
      {data.members.map(member => <div className="member-row" key={member.id}><span><strong>{member.name}</strong><small>{member.login} · {member.role}</small></span>
        {member.role === 'member' && (remove === member.id ? <div className="actions"><button className="button secondary" onClick={() => setRemove(undefined)}>Cancel</button><button className="button danger" disabled={busy} onClick={() => {
          setBusy(true); void api('/members/' + member.id, 'DELETE').then(bootstrap).then(() => { setRemove(undefined); notice('Member removed.'); }).catch(e => setError(e.message)).finally(() => setBusy(false));
        }}>Remove</button></div> : <button className="icon-button" title="Remove member" aria-label={'Remove ' + member.name} onClick={() => setRemove(member.id)}><Trash2 size={17}/></button>)}</div>)}
      <form className="settings-form" onSubmit={e => void submit(e, '/members', 'POST', 'Member added.')}>
        <label>Display name<input name="name" required maxLength={100}/></label><label>Username<input name="login" minLength={3} maxLength={40} required/></label>
        <label>Initial password<input type="password" name="password" autoComplete="new-password" minLength={12} maxLength={128} required/></label>
        <button className="button primary" disabled={busy}><Plus size={16}/> Add member</button></form></section></>}
    <section className="card panel"><h2>Change password</h2><form className="settings-form" onSubmit={e => void submit(e, '/password', 'POST', 'Password updated.')}>
      <label>Current password<input name="current" type="password" autoComplete="current-password" required minLength={12} maxLength={128}/></label>
      <label>New password<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128}/></label>
      <button className="button primary" disabled={busy}>Update password</button></form></section>
    {data.user.role === 'owner' && <section className="card panel"><h2>Import Home360 v1</h2><p className="muted">Choose a v1 SQLite backup to import items, warranties, maintenance, and bills into the selected property.</p>
      <label className="button secondary file-button">Choose v1 database<input aria-label="Choose v1 database" type="file" accept=".db,.sqlite,.sqlite3" disabled={busy} onChange={event => {
        const file = event.target.files?.[0]; if (file) void legacy(file); event.target.value = '';
      }}/></label></section>}</div>;
}

