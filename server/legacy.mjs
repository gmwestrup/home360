import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { addDays, fail, insert, today } from './domain.mjs';

const categories = {
  Appliance: 'Appliances', Vehicle: 'Vehicles', Electronics: 'Electronics',
  HVAC: 'Home systems', Plumbing: 'Home systems', Tool: 'Tools & equipment',
  Furniture: 'Furniture', Outdoor: 'Tools & equipment',
};
const recurringCategories = new Set(['Subscription', 'Utilities', 'Internet & phone', 'Insurance', 'Mortgage', 'Property tax', 'Maintenance']);
const compact = (...values) => values.filter(Boolean).join('\n').slice(0, 6000);

export async function readLegacy(bytes) {
  if (bytes.subarray(0, 16).toString() !== 'SQLite format 3\u0000') throw fail('Choose a Home360 v1 SQLite database.');
  const folder = await mkdtemp(join(tmpdir(), 'home360-import-'));
  const file = join(folder, 'source.sqlite');
  try {
    await writeFile(file, bytes, { mode: 0o600 });
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      db.exec('PRAGMA trusted_schema=OFF');
      const expected = ['items', 'warranties', 'maintenance_tasks', 'maintenance_log', 'recurring', 'settings'];
      const tables = db.prepare('SELECT name FROM sqlite_schema WHERE type = ?').all('table').map(r => r.name);
      if (!expected.every(name => tables.includes(name))) throw fail('This is not a Home360 v1 database.');
      return {
        hash: createHash('sha256').update(bytes).digest('hex'),
        ...Object.fromEntries(expected.map(name => [name, db.prepare('SELECT * FROM ' + name).all()])),
      };
    } finally {
      db.close();
    }
  } catch (error) {
    if (error.status) throw error;
    throw fail('The selected database could not be read. Use a complete v1 backup.');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export function importLegacy(state, propertyId, source) {
  state.imports ??= {};
  if (state.imports[source.hash]) throw fail('This backup has already been imported.', 409);
  const assets = new Map();
  const tasks = new Map();
  for (const item of source.items) {
    assets.set(item.id, insert(state, 'assets', {
      name: item.name, category: categories[item.category] || 'Other', condition: 'Good',
      brand: item.brand, model: item.model, serial: item.serial, location: item.location,
      purchased: item.purchase_date, price: item.purchase_price, notes: item.notes,
    }, propertyId));
  }
  for (const warranty of source.warranties) {
    insert(state, 'warranties', {
      name: warranty.provider || 'Warranty', assetId: assets.get(warranty.item_id)?.id,
      start: warranty.start_date, expiry: warranty.expires_on, contact: warranty.contact, notes: warranty.notes,
    }, propertyId);
  }
  for (const task of source.maintenance_tasks) {
    tasks.set(task.id, insert(state, 'tasks', {
      name: task.title, assetId: assets.get(task.item_id)?.id, interval: task.interval_days,
      due: task.last_done ? addDays(task.last_done, task.interval_days) : today(), notes: task.notes,
    }, propertyId, { lastDone: task.last_done }));
  }
  for (const history of source.maintenance_log) {
    const task = tasks.get(history.task_id);
    if (!task) throw fail('The backup has a service record without its maintenance task.');
    insert(state, 'history', {
      name: task.name, assetId: task.assetId, completed: history.done_on, notes: history.notes,
    }, propertyId, { taskId: task.id });
  }
  for (const bill of source.recurring) {
    insert(state, 'recurring', {
      name: bill.name, category: recurringCategories.has(bill.category) ? bill.category : 'Other', amount: bill.amount,
      frequency: bill.frequency[0].toUpperCase() + bill.frequency.slice(1), due: bill.next_due,
      status: bill.active ? 'Active' : 'Paused', assetId: assets.get(bill.item_id)?.id,
      notes: compact(bill.notes, !recurringCategories.has(bill.category) && 'Previous category: ' + bill.category),
    }, propertyId);
  }
  const accent = source.settings.find(r => r.key === 'accent')?.value;
  if (/^#[0-9a-f]{6}$/i.test(accent)) {
    state.household.accent = accent;
  }
  state.imports[source.hash] = true;
  return { assets: source.items.length, records: source.warranties.length + tasks.size + source.maintenance_log.length + source.recurring.length };
}

