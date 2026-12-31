import { randomUUID } from 'node:crypto';

const field = (key, label, type = 'text', required = false, options) => ({ key, label, type, required, options });
const name = field('name', 'Name', 'text', true);
const notes = field('notes', 'Notes', 'textarea');
const date = (key, label, required) => field(key, label, 'date', required);
const number = (key, label, required) => field(key, label, 'number', required);
const choice = (key, label, list) => field(key, label, 'select', true, list.split('|'));
const link = (key, label, table, required) => field(key, label, 'link', required, table);
const asset = link('assetId', 'Asset', 'assets');
const contractor = link('contractorId', 'Contractor', 'contractors');
const project = link('projectId', 'Project', 'projects');

export const schemas = {
  properties: [name, field('address', 'Address'), notes],
  assets: [name, choice('category', 'Category', 'Appliances|Vehicles|Electronics|Home systems|Tools & equipment|Furniture|Collectibles|Other'),
    field('brand', 'Manufacturer'), field('model', 'Model'), field('serial', 'Serial number'), field('location', 'Room or location'),
    date('purchased', 'Purchase date'), number('price', 'Purchase price'), field('retailer', 'Retailer'),
    number('replacementCost', 'Replacement cost'), number('usefulLife', 'Useful life (years)'), number('replacementYear', 'Target replacement year'),
    choice('condition', 'Condition', 'Good|Fair|Needs attention|Retired'), notes],
  tasks: [name, asset, contractor, date('due', 'Next due date'), number('interval', 'Repeat every (days)'),
    number('dueMileage', 'Next due odometer'), number('mileageInterval', 'Repeat every (miles)'), notes],
  history: [name, asset, contractor, date('completed', 'Completed', true), number('cost', 'Total cost'),
    number('odometer', 'Odometer'), field('parts', 'Parts used'), notes],
  warranties: [name, link('assetId', 'Asset', 'assets', true), date('start', 'Coverage begins'),
    date('expiry', 'Expiration', true), field('contact', 'Provider contact'), notes],
  recurring: [name, choice('category', 'Category', 'Subscription|Utilities|Internet & phone|Insurance|Mortgage|Property tax|Maintenance|Other'),
    number('amount', 'Amount', true), choice('frequency', 'Frequency', 'Monthly|Weekly|Quarterly|Yearly'),
    date('due', 'Next renewal', true), choice('status', 'Status', 'Active|Paused|Review'), asset, notes],
  expenses: [name, choice('category', 'Category', 'Maintenance|Fuel|Utilities|Internet & phone|Insurance|Mortgage|Property tax|Subscription|Project|Other'),
    number('amount', 'Amount', true), date('paid', 'Paid on', true), asset, project, contractor, notes],
  budgets: [choice('category', 'Category', 'Maintenance|Fuel|Utilities|Internet & phone|Insurance|Mortgage|Property tax|Subscription|Project|Other'),
    number('amount', 'Monthly budget', true), notes],
  documents: [name, choice('category', 'Category', 'Receipt|Photo|Manual|Warranty|Insurance|Deed|Invoice|Quote|Permit|Emergency|Other'),
    asset, project, contractor, link('warrantyId', 'Warranty', 'warranties'), link('serviceId', 'Service record', 'history'), notes],
  projects: [name, choice('status', 'Status', 'Planning|In progress|Complete|On hold'), number('budget', 'Budget'), contractor,
    date('start', 'Start date'), date('due', 'Target completion'), notes],
  contractors: [name, field('category', 'Trade or service'), field('person', 'Contact name'), field('email', 'Email', 'email'),
    field('phone', 'Phone'), field('agreement', 'Service agreement'), notes],
  vehicles: [name, link('assetId', 'Inventory asset', 'assets', true), field('vin', 'VIN'), number('odometer', 'Odometer'),
    number('loan', 'Loan balance'), field('insurance', 'Insurer or policy'), date('registration', 'Registration renewal'),
    date('tires', 'Tires last replaced'), field('recalls', 'Recall reference'), notes],
};

export const today = () => {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
};
const day = 86400000;
export const addDays = (value, days) => new Date(Date.parse(value) + day * days).toISOString().slice(0, 10);
export const offset = (value, base = today()) => Math.round((Date.parse(value) - Date.parse(base)) / day);
export const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && addDays(value, 0) === value;
const integers = new Set(['interval', 'dueMileage', 'mileageInterval', 'odometer', 'usefulLife', 'replacementYear']);

export function normalize(state, type, input, propertyId) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('Enter valid record data.');
  const fields = schemas[type];
  if (!Object.hasOwn(schemas, type)) throw fail('Record type not found.', 404);
  if (type !== 'properties' && state.records[propertyId]?.type !== 'properties') throw fail('Select a valid property.');
  const output = {};
  for (const spec of fields) {
    const value = input[spec.key];
    if (value === '' || value == null || (typeof value === 'string' && !value.trim())) {
      if (spec.required) throw fail(spec.label + ' is required.');
      continue;
    }
    if (spec.type === 'number') {
      const numeric = typeof value === 'number' || (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value));
      const amount = Number(value);
      if (!numeric || !Number.isFinite(amount) || amount < 0 || amount > 1000000000) throw fail('Check ' + spec.label.toLowerCase() + '.');
      if (integers.has(spec.key) && !Number.isInteger(amount)) throw fail(spec.label + ' must be a whole number.');
      if (['interval', 'mileageInterval', 'usefulLife'].includes(spec.key) && amount < 1) throw fail(spec.label + ' must be at least 1.');
      if ((spec.key === 'interval' && amount > 36500) || (spec.key === 'usefulLife' && amount > 100)) throw fail(spec.label + ' is too large.');
      if (spec.key === 'replacementYear' && (amount < 1900 || amount > 9999)) throw fail('Enter a four-digit replacement year.');
      output[spec.key] = Math.round(amount * 100) / 100;
      continue;
    }
    if (typeof value !== 'string') throw fail('Check ' + spec.label.toLowerCase() + '.');
    const clean = value.trim();
    if (clean.length > (spec.type === 'textarea' ? 6000 : 250)) throw fail(spec.label + ' is too long.');
    if (spec.type === 'date' && !validDate(clean)) throw fail(spec.label + ' is invalid.');
    if (spec.type === 'select' && !spec.options.includes(clean)) throw fail('Choose a valid ' + spec.label.toLowerCase() + '.');
    if (spec.type === 'link') {
      const target = state.records[clean];
      if (target?.type !== spec.options || target.propertyId !== propertyId) throw fail('Choose a ' + spec.label.toLowerCase() + ' from this property.');
      if (type === 'vehicles' && target.category !== 'Vehicles') throw fail('Choose an inventory asset in the Vehicles category.');
    }
    output[spec.key] = clean;
  }
  if (type === 'tasks') {
    if (!output.due && output.dueMileage == null) throw fail('Set a due date or odometer threshold.');
    if (output.interval && !output.due) throw fail('Repeating by days requires a due date.');
    if (output.dueMileage != null && state.records[output.assetId]?.category !== 'Vehicles') throw fail('Mileage tasks require a vehicle asset.');
    if (output.mileageInterval && output.dueMileage == null) throw fail('Repeating by miles requires an odometer threshold.');
  }
  if (type === 'history' && output.completed > today()) throw fail('A completion cannot be in the future.');
  if (type === 'warranties' && output.start > output.expiry) throw fail('Coverage begins after the expiration date.');
  return output;
}

export function insert(state, type, fields, propertyId, metadata = {}) {
  const record = { ...normalize(state, type, fields, propertyId), id: randomUUID(), type, propertyId, ...metadata };
  state.records[record.id] = record;
  return record;
}

export function nextRenewal(original, frequency, base = today()) {
  let due = original;
  if (frequency === 'Weekly') return addDays(due, Math.max(1, Math.floor(offset(base, due) / 7) + 1) * 7);
  const step = { Monthly: 1, Quarterly: 3, Yearly: 12 }[frequency];
  const [year, month, dayOfMonth] = original.split('-').map(Number);
  const [baseYear, baseMonth] = base.split('-').map(Number);
  const jumps = Math.max(1, Math.floor(((baseYear - year) * 12 + baseMonth - month) / step));
  const jump = (count) => {
    const end = new Date(Date.UTC(year, month - 1 + count * step + 1, 0));
    end.setUTCDate(Math.min(dayOfMonth, end.getUTCDate()));
    return end.toISOString().slice(0, 10);
  };
  due = jump(jumps);
  return due > base ? due : jump(jumps + 1);
}

export function alerts(records) {
  const odometers = new Map(records.filter(r => r.type === 'vehicles').map(r => [r.assetId, r.odometer]));
  return {
    date: today(),
    maintenance: records.filter(r => r.type === 'tasks' && !r.closed &&
      ((r.due && offset(r.due) <= 7) || (r.dueMileage != null && odometers.get(r.assetId) >= r.dueMileage)))
      .sort((a, b) => (a.due || '').localeCompare(b.due || '')),
    warranties: records.filter(r => r.type === 'warranties' && offset(r.expiry) <= 90)
      .sort((a, b) => a.expiry.localeCompare(b.expiry)),
    renewals: records.filter(r => r.type === 'recurring' && r.status !== 'Paused' && offset(r.due) <= 30)
      .sort((a, b) => a.due.localeCompare(b.due)),
    registrations: records.filter(r => r.type === 'vehicles' && r.registration && offset(r.registration) <= 30),
  };
}

