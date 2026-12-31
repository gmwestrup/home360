import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { unzipSync } from 'fflate';
import { addDays, nextRenewal, today } from '../server/domain.mjs';
import { start } from '../server/index.mjs';

test('recurring dates use calendar periods', () => {
  assert.equal(nextRenewal('2024-01-31', 'Monthly', '2024-02-01'), '2024-02-29');
  assert.equal(nextRenewal('2024-01-31', 'Monthly', '2024-03-01'), '2024-03-31');
  assert.equal(nextRenewal('2024-02-29', 'Yearly', '2024-02-29'), '2025-02-28');
  assert.equal(nextRenewal('2024-01-01', 'Weekly', '2024-01-15'), '2024-01-22');
});

test('real household flows, permissions, portability and exports', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'home360-test-'));
  let app;
  let cookie = '';
  let member = '';
  const launch = () => start({ dataDir: dir, host: '127.0.0.1', port: 0, setupCode: 'test-only-setup' });
  try {
    app = await launch();
    async function request(path, method = 'GET', input, expected = 200, identity = cookie, verified = true) {
      const form = input instanceof FormData;
      const headers = { Cookie: identity };
      if (verified) headers['X-Home360'] = '1';
      if (input && !form) headers['Content-Type'] = 'application/json';
      const result = await fetch(app.address + path, { method, headers, body: form ? input : input ? JSON.stringify(input) : undefined });
      assert.equal(result.status, expected, result.ok ? path : path + ' ' + await result.clone().text());
      return result;
    }
    const json = async (...args) => (await request(...args)).json();
    const post = async (path, payload, expected = 201) => json('/api/' + path, 'POST', payload, expected);
    assert.equal((await json('/healthz')).status, 'ok');
    assert.equal((await json('/api/status')).setup, true);
    await request('/api/bootstrap', 'GET', undefined, 401);
    const owner = { login: 'test-owner', name: 'Test Owner', password: 'temporary-fixture-password', household: 'Fixture household', code: 'test-only-setup' };
    await request('/api/setup', 'POST', owner, 403, '', false);
    await request('/api/setup', 'POST', { ...owner, code: 'incorrect' }, 403, '');
    const entry = await request('/api/setup', 'POST', owner, 201);
    cookie = entry.headers.get('set-cookie').split(';')[0];
    await request('/api/setup', 'POST', owner, 409);
    let data = await json('/api/bootstrap');
    const home = data.records.find(r => r.type === 'properties');
    const other = await post('records/properties', { name: 'Other property' });
    const fridge = await post('records/assets', {
      propertyId: home.id, name: 'Fridge', category: 'Appliances', condition: 'Good', price: 749, replacementCost: 999,
    });
    await post('records/assets', { propertyId: other.id, name: 'Other fridge', category: 'Appliances', condition: 'Fair' });
    const task = await post('records/tasks', { propertyId: home.id, name: 'Change filter', due: today(), interval: 90, assetId: fridge.id });
    await post('records/tasks', { propertyId: other.id, name: 'Invalid link', due: today(), assetId: fridge.id }, 400);
    await post('records/tasks/' + 'unused', {}, 404);
    await request('/api/records/assets/' + fridge.id, 'DELETE', undefined, 409);
    const payload = { completed: today(), operation: '0'.repeat(36), parts: 'Filter', cost: 20 };
    const completed = await post('tasks/' + task.id + '/complete', payload);
    const retry = await post('tasks/' + task.id + '/complete', payload);
    assert.equal(completed.id, retry.id);
    const warranty = await post('records/warranties', { propertyId: home.id, name: 'Warranty', assetId: fridge.id, expiry: addDays(today(), 12) });
    const bill = await post('records/recurring', { propertyId: home.id, name: 'Internet', category: 'Internet & phone', amount: 60, frequency: 'Monthly', due: today(), status: 'Active' });
    const newDue = await post('renewals/' + bill.id, { due: today() }, 200);
    assert.ok(newDue.due > today());
    await post('renewals/' + bill.id, { due: today() }, 409);
    const linked = new FormData();
    linked.set('file', new Blob(['%PDF-1.4\nfixture document']), 'receipt.pdf');
    linked.set('fields', JSON.stringify({ propertyId: home.id, name: 'Receipt', category: 'Receipt', assetId: fridge.id }));
    const doc = await post('documents', linked);
    const downloaded = await request('/api/documents/' + doc.id);
    assert.match(await downloaded.text(), /fixture document/);
    await request('/api/documents/' + doc.id, 'GET', undefined, 401, '');
    const xlsx = await request('/api/insurance.xlsx?property=' + home.id);
    const files = unzipSync(new Uint8Array(await xlsx.arrayBuffer()));
    const sheet = Buffer.from(files['xl/worksheets/sheet1.xml']).toString();
    assert.match(sheet, /receipt\.pdf/);
    assert.doesNotMatch(sheet, /Other fridge/);
    const evidence = await request('/api/insurance-evidence.zip?property=' + home.id);
    const bundle = unzipSync(new Uint8Array(await evidence.arrayBuffer()));
    assert.ok(bundle['Home360-insurance.xlsx']);
    assert.match(Buffer.from(bundle['attachments/' + fridge.id + '/' + doc.id + '-receipt.pdf']).toString(), /fixture document/);
    const pdf = await request('/api/insurance.pdf?property=' + home.id);
    assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
    const alerts = await json('/api/due?property=' + home.id);
    assert.equal(alerts.warranties[0].id, warranty.id);
    assert.equal(alerts.warranties[0].provider, 'Warranty');

    const user = { login: 'test-member', name: 'Test Member', password: 'another-fixture-password' };
    const userRecord = await post('members', user);
    const memberResponse = await request('/api/login', 'POST', user, 200, '');
    member = memberResponse.headers.get('set-cookie').split(';')[0];
    await request('/api/members', 'POST', user, 403, member);
    await request('/api/bootstrap', 'GET', undefined, 200, member);
    await request('/api/members/' + userRecord.id, 'DELETE', undefined, 204);
    await request('/api/bootstrap', 'GET', undefined, 401, member);

    const legacy = join(dir, 'legacy.db');
    const db = new DatabaseSync(legacy);
    const oldApp = await readFile(new URL('../app.py', import.meta.url), 'utf8');
    db.exec(oldApp.split('SCHEMA = """')[1].split('"""')[0]);
    db.exec("INSERT INTO items (id,name,category) VALUES (1,'Vintage TV','Electronics')");
    db.prepare('INSERT INTO maintenance_tasks (id,item_id,title,interval_days,last_done) VALUES (1,1,?,?,?)').run('Wipe display', 30, today());
    db.prepare('INSERT INTO maintenance_log (task_id,done_on,notes) VALUES (1,?,?)').run(today(), 'Fixture history');
    db.close();
    const importForm = new FormData();
    importForm.set('file', new Blob([await readFile(legacy)]), 'legacy.db');
    importForm.set('propertyId', other.id);
    assert.deepEqual(await post('import-legacy', importForm, 200), { assets: 1, records: 2 });
    await post('import-legacy', importForm, 409);

    const fixture = await readFile(new URL('../tests/ocr-sample.png', import.meta.url));
    const photo = new FormData();
    photo.set('file', new Blob([fixture]), 'sample.png');
    const scanned = await post('scan', photo, 200);
    assert.equal(scanned.fields.model, 'ABC123');
    assert.equal(scanned.fields.serial, 'SN9988');

    await app.close();
    app = await launch();
    data = await json('/api/bootstrap');
    assert.equal(data.records.find(r => r.id === task.id).due, addDays(today(), 90));
    assert.equal(data.records.filter(r => r.type === 'expenses').length, 1);
    assert.equal(data.records.find(r => r.name === 'Vintage TV').propertyId, other.id);
    assert.equal(data.members.length, 1);
    await request('/api/logout', 'POST', undefined, 200);
    await request('/api/bootstrap', 'GET', undefined, 401);
  } finally {
    if (app) await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('version agrees across package, changelog history and README', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
  const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url)));
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  const changelog = await readFile(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.ok(readme.includes('badge/version-' + pkg.version + '-'));
  assert.ok(changelog.includes('## [' + pkg.version + '] - '));
});

