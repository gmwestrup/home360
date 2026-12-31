import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowDownToLine, Camera, ChevronRight, CircleCheck, Home, Plus, Search, X } from 'lucide-react';
import { api, day, displayName, type Data, type Field, type Row, type Status, type Values } from './model';

export function Brand() {
  return <div className="brand"><span className="brand-icon"><Home size={21} strokeWidth={2.1}/></span><div>Home<span>360</span><small>HOUSEHOLD MANAGER</small></div></div>;
}

export function Auth({ status, enter }: { status: Status; enter: () => Promise<void> }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await api(status.setup ? '/setup' : '/login', 'POST', Object.fromEntries(new FormData(event.currentTarget)));
      await enter();
    } catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  }
  return <div className="auth-shell"><div className="auth-main"><Brand/><div className="auth-card">
    <h1>{status.setup ? 'Set up your household' : 'Welcome back'}</h1>
    <p>{status.setup ? 'Create the owner account to start managing your home.' : 'Sign in to your Home360 household.'}</p>
    <form onSubmit={submit}>
      {status.setup && <><label>Household name<input name="household" autoComplete="off" required maxLength={100} placeholder="The Rivera household"/></label>
        <label>Your name<input name="name" autoComplete="name" required maxLength={100}/></label></>}
      <label>Username<input name="login" autoComplete="username" required minLength={3} maxLength={40}/></label>
      <label>Password<input name="password" type="password" autoComplete={status.setup ? 'new-password' : 'current-password'} required minLength={12} maxLength={128}/></label>
      {status.setup && status.requiresSetupCode && <label>Server setup code<input name="code" required autoComplete="off"/><small>Find the code in your Docker container logs or deployment settings.</small></label>}
      {error && <div className="form-error" role="alert">{error}</div>}
      <button className="button primary wide" disabled={busy}>{busy ? 'Please wait…' : status.setup ? 'Create household' : 'Sign in'}<ChevronRight size={17}/></button>
    </form>
  </div><small>Home360 by ProServExpress</small></div><div className="auth-art"><span className="auth-house"><Home size={122} strokeWidth={.8}/></span>
    <div><h2>Everything about your home, in one place.</h2><p>Keep inventory, upcoming service, household bills, and important files together.</p></div></div></div>;
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="modal" onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2>{title}</h2><button className="icon-button" type="button" onClick={close} aria-label="Close dialog"><X size={20}/></button></header>
    {children}
  </dialog>;
}
export function FieldInput({ field, value, change, choices }: {
  field: Field; value?: string | number; change: (value: string) => void; choices: Row[];
}) {
  const base = { value: value ?? '', onChange: (event: { target: { value: string } }) => change(event.target.value), required: field.required };
  return <label className={field.type === 'textarea' ? 'span-two' : ''}>{field.label}{field.required ? ' *' : ''}
    {field.type === 'link' || field.type === 'select' ? <select {...base} aria-label={field.label + (field.required ? ' *' : '')}>
      <option value="">{field.required ? 'Choose…' : 'None'}</option>
      {field.type === 'link' ? choices.map(choice => <option key={choice.id} value={choice.id}>{displayName(choice)}</option>) :
        (field.options as string[]).map(option => <option key={option}>{option}</option>)}</select>
      : field.type === 'textarea' ? <textarea {...base} rows={3} maxLength={6000}/> :
        <input {...base} type={field.type} maxLength={250} min={field.type === 'number' ? 0 : undefined}
          step={field.type === 'number' ? ['interval', 'odometer', 'mileageInterval', 'dueMileage', 'replacementYear', 'usefulLife'].includes(field.key) ? 1 : .01 : undefined}/>}
  </label>;
}

export type Draft = { type: string; row?: Row; defaults?: Values; complete?: Row };
export const singular: Record<string, string> = {
  assets: 'asset', tasks: 'maintenance task', history: 'service record', warranties: 'warranty', projects: 'project',
  contractors: 'contractor', expenses: 'expense', properties: 'property', documents: 'document', vehicles: 'vehicle',
  recurring: 'recurring bill', budgets: 'budget',
};

export function Editor({ draft, data, property, close, saved }: {
  draft: Draft; data: Data; property: string; close: () => void; saved: (message: string) => Promise<void>;
}) {
  const base = data.schemas[draft.type];
  const fields = draft.complete ? base.filter(f => !['name', 'assetId'].includes(f.key)) : base;
  const [values, setValues] = useState<Values>(() => ({
    ...(draft.type === 'assets' ? { condition: 'Good' } : {}),
    ...(draft.type === 'recurring' ? { status: 'Active', frequency: 'Monthly' } : {}),
    ...(draft.type === 'projects' ? { status: 'Planning' } : {}),
    ...(draft.complete ? { completed: day(), contractorId: draft.complete.contractorId } : {}),
    ...draft.defaults, ...draft.row,
  }));
  const [file, setFile] = useState<File>();
  const [scanFile, setScanFile] = useState<File>();
  const [attachScan, setAttachScan] = useState(true);
  const [scanText, setScanText] = useState('');
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(false);
  const [error, setError] = useState('');
  const [operation] = useState(() => {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  });
  const title = draft.complete ? 'Complete ' + displayName(draft.complete)
    : (draft.row ? 'Edit ' : 'Add ') + singular[draft.type];
  const activeProperty = draft.row?.propertyId || property;

  async function runScan(photo: File) {
    setBusy(true); setError(''); setScanText('');
    try {
      const form = new FormData(); form.set('file', photo);
      const result = await api<{ text: string; fields: Values }>('/scan', 'POST', form);
      setValues(previous => ({ ...Object.fromEntries(Object.entries(result.fields).filter(([key]) => !previous[key])), ...previous,
        ...Object.fromEntries(Object.entries(result.fields).filter(([key]) => previous[key] === '')) }));
      setScanFile(photo);
      setAttachScan(true);
      setScanText(result.text || 'No text recognized. Try a sharper photo with better lighting.');
      setReview(true);
    } catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      if (draft.complete) await api('/tasks/' + draft.complete.id + '/complete', 'POST', { ...values, operation });
      else if (!draft.row && draft.type === 'documents') {
        if (!file) throw new Error('Select a document to upload.');
        await uploadFile(file, { ...values, propertyId: activeProperty });
      } else {
        const entry = await api<Row>('/records/' + draft.type + (draft.row ? '/' + draft.row.id : ''), draft.row ? 'PUT' : 'POST', { ...values, propertyId: activeProperty });
        if (scanFile && attachScan) {
          try {
            await uploadFile(scanFile, { propertyId: activeProperty, assetId: entry.id, name: 'Source image for ' + displayName(entry).slice(0, 225), category: 'Photo' });
          } catch (error) {
            await saved('Asset saved. Source image upload failed. ' + (error as Error).message);
            return;
          }
        }
      }
      await saved(draft.complete ? 'Service recorded.' : title.replace(/^Add /, '').replace(/^Edit /, '') + ' saved.');
    } catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  }
  return <Modal title={title} close={close}><form onSubmit={submit} className="modal-form">
    {draft.type === 'assets' && <div className="scan-box"><Camera size={20}/><div><strong>Scan a label or receipt</strong><small>Read text from a JPEG or PNG on this device’s Home360 server.</small></div>
      <label className="button secondary file-button">Choose photo<input aria-label="Choose photo to scan" type="file" accept="image/jpeg,image/png" disabled={busy}
        onChange={event => { const photo = event.target.files?.[0]; if (photo) void runScan(photo); event.target.value = ''; }}/></label></div>}
    {review && <details className="ocr-text" open><summary>Review scanned text and suggested fields</summary><pre>{scanText}</pre>
      <label className="check"><input type="checkbox" checked={attachScan} onChange={event => setAttachScan(event.target.checked)} disabled={!scanFile}/>Attach source image to asset</label></details>}
    <div className="form-grid">{fields.map(field => <FieldInput key={field.key} field={field} value={values[field.key]}
      change={value => setValues(previous => ({ ...previous, [field.key]: value }))}
      choices={data.records.filter(r => r.type === field.options && r.propertyId === activeProperty && (draft.type !== 'vehicles' || r.category === 'Vehicles'))}/>)}
    {draft.type === 'documents' && !draft.row && <label className="span-two">Attachment *<input required type="file" accept=".pdf,.jpg,.jpeg,.png,.webp"
      onChange={event => { const picked = event.target.files?.[0]; setFile(picked); if (picked) setValues(previous => ({ ...previous, name: previous.name || picked.name })); }}/>
      <small>PDF, JPEG, PNG or WebP, up to 15 MB.</small></label>}</div>
    {error && <div className="form-error" role="alert">{error}</div>}
    <div className="modal-footer"><button className="button secondary" type="button" onClick={close}>Cancel</button>
      <button className="button primary" disabled={busy}>{busy ? 'Working…' : draft.complete ? 'Record completion' : 'Save record'}</button></div>
  </form></Modal>;
}

function uploadFile(file: File, fields: Values) {
  const upload = new FormData(); upload.set('file', file); upload.set('fields', JSON.stringify(fields));
  return api<Row>('/documents', 'POST', upload);
}

export function Empty({ title, children, add }: { title: string; children?: ReactNode; add?: () => void }) {
  return <div className="empty"><CircleCheck size={25}/><strong>{title}</strong>{children && <p>{children}</p>}
    {add && <button className="button secondary" onClick={add}><Plus size={16}/> Add record</button>}</div>;
}
export function SearchBox({ value, change, placeholder }: { value: string; change: (text: string) => void; placeholder: string }) {
  return <label className="search"><Search size={17}/><input aria-label={placeholder} placeholder={placeholder} value={value} onChange={e => change(e.target.value)}/></label>;
}

export async function download(path: string, filename: string) {
  const res = await fetch('/api' + path);
  if (!res.ok) throw new Error('Download failed. Check your connection and sign-in.');
  const url = URL.createObjectURL(await res.blob());
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function DocumentButton({ row, error }: { row: Row; error: (value: string) => void }) {
  return <button className="icon-button" title="Download file" aria-label={'Download ' + displayName(row)} onClick={() => void download('/documents/' + row.id, String(row.fileName)).catch(e => error(e.message))}>
    <ArrowDownToLine size={17}/></button>;
}

