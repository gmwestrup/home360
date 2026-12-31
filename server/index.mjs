import express from 'express';
import multer from 'multer';
import { createHash, randomBytes, randomUUID, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { addDays, alerts, fail, insert, nextRenewal, normalize, offset, schemas, today } from './domain.mjs';
import { loadSample } from './sample.mjs';
import { importLegacy, readLegacy } from './legacy.mjs';
import { exportEvidence, inventory, printInventory, spreadsheet } from './reports.mjs';
import { scan } from './scan.mjs';

const scrypt = promisify(derive);
const root = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
const hash = (value) => createHash('sha256').update(value).digest('hex');
const sessionTime = 7 * 86400000;
const upload = multer({ limits: { fileSize: 15 * 1024 * 1024, files: 1, fields: 2 } }).single('file');

function credentials(input, requireName = false) {
  const login = typeof input?.login === 'string' ? input.login.trim().toLowerCase() : '';
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const password = input?.password;
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(login)) throw fail('Use 3–40 letters, digits, dots, underscores or hyphens for the username.');
  if (requireName && (!name || name.length > 100)) throw fail('Enter a display name of up to 100 characters.');
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) throw fail('Use a password of 12–128 characters.');
  return { login, name, password };
}

async function account(input, role) {
  const salt = randomBytes(16).toString('hex');
  return { id: randomUUID(), login: input.login, name: input.name, role, salt, passwordHash: (await scrypt(input.password, salt, 64)).toString('hex') };
}
const publicUser = ({ id, login, name, role }) => ({ id, login, name, role });

export async function start(options = {}) {
  const host = options.host ?? process.env.HOME360_HOST ?? '127.0.0.1';
  const port = options.port ?? Number(process.env.HOME360_PORT ?? 8080);
  const desktop = Boolean(options.desktop);
  const secure = (process.env.HOME360_SECURE_COOKIE ?? '') === 'true' && !desktop;
  const network = !['127.0.0.1', '::1', 'localhost'].includes(host);
  const setupCode = options.setupCode ?? process.env.HOME360_SETUP_CODE ?? (network ? randomBytes(18).toString('base64url') : '');
  const store = await openStore({
    dataDir: options.dataDir ?? process.env.HOME360_DATA_DIR ?? resolve(root, 'data'),
    databaseUrl: options.databaseUrl ?? (desktop ? undefined : process.env.DATABASE_URL),
    usePostgres: !desktop && process.env.HOME360_DATABASE === 'postgres',
  });
  const initial = await store.read();
  if (network && !initial.household && !options.setupCode && !process.env.HOME360_SETUP_CODE) {
    console.log('Home360 first-run setup code (enter it on the setup screen): ' + setupCode);
  }
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    });
    next();
  });
  app.get('/healthz', async (_req, res) => {
    await store.read();
    res.json({ status: 'ok', version });
  });
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.get('x-home360') !== '1') return next(fail('Request verification failed.', 403));
    next();
  }, express.json({ limit: '96kb' }));

  const attempts = new Map();
  const throttle = (req, _res, next) => {
    const now = Date.now();
    for (const [ip, entry] of attempts) if (now > entry.until) attempts.delete(ip);
    const ip = req.ip;
    const item = attempts.get(ip) ?? { count: 0, until: now + 900000 };
    if (item.count >= 20 || (attempts.size >= 2000 && !attempts.has(ip))) return next(fail('Too many sign-in attempts. Try again in 15 minutes.', 429));
    item.count++;
    attempts.set(ip, item);
    next();
  };
  function createSession(state, res, user) {
    const token = randomBytes(32).toString('base64url');
    for (const [key, session] of Object.entries(state.sessions)) if (session.expires < Date.now()) delete state.sessions[key];
    state.sessions[hash(token)] = { userId: user.id, expires: Date.now() + sessionTime };
    res.cookie('home360_session', token, { httpOnly: true, sameSite: 'strict', secure, path: '/', maxAge: sessionTime });
  }

  app.get('/api/status', async (_req, res) => {
    const state = await store.read();
    res.json({ setup: !state.household, requiresSetupCode: Boolean(setupCode), version });
  });
  app.post('/api/setup', throttle, async (req, res) => {
    if (setupCode && !timingSafeEqual(Buffer.from(hash(String(req.body?.code ?? ''))), Buffer.from(hash(setupCode)))) throw fail('The setup code is incorrect.', 403);
    const input = credentials(req.body, true);
    const household = typeof req.body.household === 'string' ? req.body.household.trim() : '';
    if (!household || household.length > 100) throw fail('Enter a household name of up to 100 characters.');
    const user = await account(input, 'owner');
    await store.change(state => {
      if (state.household) throw fail('Setup has already been completed.', 409);
      state.household = { name: household };
      state.users[user.id] = user;
      insert(state, 'properties', { name: 'My Home' });
      createSession(state, res, user);
    });
    attempts.delete(req.ip);
    res.status(201).json(publicUser(user));
  });
  app.post('/api/login', throttle, async (req, res) => {
    const input = credentials(req.body);
    const state = await store.read();
    const user = Object.values(state.users).find(entry => entry.login === input.login);
    const computed = await scrypt(input.password, user?.salt ?? 'home360-login-empty', 64);
    if (!timingSafeEqual(computed, user ? Buffer.from(user.passwordHash, 'hex') : Buffer.alloc(64)) || !user) throw fail('The username or password is incorrect.', 401);
    await store.change(current => {
      if (current.users[user.id]?.passwordHash !== user.passwordHash) throw fail('Sign in again with your current password.', 401);
      createSession(current, res, user);
    });
    attempts.delete(req.ip);
    res.json(publicUser(user));
  });
  app.use('/api', async (req, _res, next) => {
    const token = /(?:^|;\s*)home360_session=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.get('cookie') ?? '')?.[1];
    const state = await store.read();
    req.sessionKey = token && hash(token);
    const session = state.sessions[req.sessionKey];
    req.user = session?.expires > Date.now() && state.users[session.userId];
    if (!req.user) throw fail('Sign in to continue.', 401);
    req.state = state;
    next();
  });
  const owner = (req, _res, next) => {
    if (req.user.role !== 'owner') return next(fail('This action requires the household owner.', 403));
    next();
  };
  const change = (req, work) => store.change((state, files) => {
    if (!state.users[req.user.id] || state.sessions[req.sessionKey]?.expires <= Date.now() || !state.sessions[req.sessionKey]) {
      throw fail('Sign in to continue.', 401);
    }
    return work(state, files);
  });
  app.get('/api/bootstrap', (req, res) => {
    res.json({
      user: publicUser(req.user), household: req.state.household, records: Object.values(req.state.records), schemas, version,
      members: req.user.role === 'owner' ? Object.values(req.state.users).map(publicUser) : [],
    });
  });
  app.post('/api/logout', async (req, res) => {
    await change(req, state => { delete state.sessions[req.sessionKey]; });
    res.clearCookie('home360_session', { httpOnly: true, sameSite: 'strict', secure, path: '/' }).end();
  });
  app.post('/api/members', owner, async (req, res) => {
    const member = await account(credentials(req.body, true), 'member');
    await change(req, state => {
      if (Object.values(state.users).some(user => user.login === member.login)) throw fail('That username is already in use.', 409);
      state.users[member.id] = member;
    });
    res.status(201).json(publicUser(member));
  });
  app.delete('/api/members/:id', owner, async (req, res) => {
    await change(req, state => {
      if (state.users[req.params.id]?.role !== 'member') throw fail('Member not found.', 404);
      delete state.users[req.params.id];
      for (const [key, session] of Object.entries(state.sessions)) if (session.userId === req.params.id) delete state.sessions[key];
    });
    res.sendStatus(204);
  });
  app.post('/api/password', throttle, async (req, res) => {
    const { password } = credentials({ login: req.user.login, password: req.body?.password });
    const current = req.body.current;
    if (typeof current !== 'string' || current.length > 128) throw fail('Enter the current password.');
    if (!timingSafeEqual(await scrypt(current, req.user.salt, 64), Buffer.from(req.user.passwordHash, 'hex'))) throw fail('Current password is incorrect.', 403);
    const changed = await account({ ...req.user, password }, req.user.role);
    await change(req, state => {
      const user = state.users[req.user.id];
      if (user.passwordHash !== req.user.passwordHash) throw fail('Sign in again with your current password.', 401);
      Object.assign(user, { salt: changed.salt, passwordHash: changed.passwordHash });
      for (const [key, session] of Object.entries(state.sessions)) if (session.userId === user.id && key !== req.sessionKey) delete state.sessions[key];
    });
    attempts.delete(req.ip);
    res.sendStatus(204);
  });
  app.put('/api/household', owner, async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const accent = req.body?.accent;
    if (!name || name.length > 100) throw fail('Enter a household name of up to 100 characters.');
    if (accent && !/^#[0-9a-f]{6}$/i.test(accent)) throw fail('Choose a valid color.');
    await change(req, state => { state.household = { name, accent }; });
    res.sendStatus(204);
  });

  const record = (state, id, type) => {
    const entry = Object.hasOwn(state.records, id) ? state.records[id] : null;
    if (!entry || (type && entry.type !== type)) throw fail('Record not found.', 404);
    return entry;
  };
  app.post('/api/records/:type', async (req, res) => {
    const { type } = req.params;
    if (type === 'documents') throw fail('Upload a file to create a document.');
    if (type === 'properties' && req.user.role !== 'owner') throw fail('Only the owner can add properties.', 403);
    const entry = await change(req, state => insert(state, type, req.body, type === 'properties' ? undefined : req.body.propertyId));
    res.status(201).json(entry);
  });
  app.put('/api/records/:type/:id', async (req, res) => {
    const { type, id } = req.params;
    if (type === 'properties' && req.user.role !== 'owner') throw fail('Only the owner can edit properties.', 403);
    const saved = await change(req, state => {
      const old = record(state, id, type);
      const metadata = Object.fromEntries(Object.entries(old).filter(([key]) => !schemas[type].some(field => field.key === key)));
      const fields = normalize(state, type, req.body, old.propertyId);
      const updated = { ...metadata, ...fields };
      state.records[id] = updated;
      return updated;
    });
    res.json(saved);
  });
  app.delete('/api/records/:type/:id', async (req, res) => {
    const { type, id } = req.params;
    if (type === 'properties' && req.user.role !== 'owner') throw fail('Only the owner can remove properties.', 403);
    await change(req, async (state, files) => {
      record(state, id, type);
      const linked = Object.values(state.records).some(entry => entry.propertyId === id || schemas[entry.type].some(spec => spec.type === 'link' && entry[spec.key] === id));
      if (linked) throw fail('Remove or unlink related records before deleting this record.', 409);
      if (type === 'properties' && Object.values(state.records).filter(r => r.type === 'properties').length <= 1) throw fail('Keep at least one property.', 409);
      if (type === 'documents') await files.remove(id);
      delete state.records[id];
    });
    res.sendStatus(204);
  });
  app.post('/api/tasks/:id/complete', async (req, res) => {
    const history = await change(req, state => {
      const task = record(state, req.params.id, 'tasks');
      if (!req.body?.operation || !/^[a-f0-9-]{36}$/.test(req.body.operation)) throw fail('This task cannot be completed. Refresh and retry.', 409);
      const past = Object.values(state.records).find(r => r.taskId === task.id && r.operation === req.body.operation);
      if (past) return past;
      if (task.closed) throw fail('This task is already complete.', 409);
      const entry = insert(state, 'history', {
        ...req.body, name: task.name, assetId: task.assetId, contractorId: req.body.contractorId || task.contractorId,
      }, task.propertyId, { taskId: task.id, operation: req.body.operation });
      if (task.mileageInterval && entry.odometer == null) throw fail('Enter the odometer reading to schedule the next service.');
      if (!task.lastDone || task.lastDone <= entry.completed) {
        task.lastDone = entry.completed;
        if (task.interval) task.due = addDays(entry.completed, task.interval);
        else delete task.due;
        if (task.mileageInterval) task.dueMileage = entry.odometer + task.mileageInterval;
        else delete task.dueMileage;
        if (!task.interval && !task.mileageInterval) task.closed = true;
      }
      const vehicle = Object.values(state.records).find(r => r.type === 'vehicles' && r.assetId === task.assetId && task.assetId);
      if (vehicle && entry.odometer != null && entry.odometer > (vehicle.odometer ?? -1)) vehicle.odometer = entry.odometer;
      if (entry.cost != null && entry.cost > 0) insert(state, 'expenses', {
        name: entry.name, paid: entry.completed, amount: entry.cost, category: 'Maintenance',
        assetId: entry.assetId, contractorId: entry.contractorId,
      }, entry.propertyId, { serviceId: entry.id });
      return entry;
    });
    res.status(201).json(history);
  });
  app.post('/api/renewals/:id', async (req, res) => {
    const updated = await change(req, state => {
      const bill = record(state, req.params.id, 'recurring');
      if (bill.due !== req.body?.due) throw fail('This renewal has already changed. Refresh and retry.', 409);
      if (bill.status === 'Paused') throw fail('Resume this bill before recording a renewal.', 409);
      bill.due = nextRenewal(bill.due, bill.frequency);
      return bill;
    });
    res.json(updated);
  });

  app.post('/api/documents', upload, async (req, res) => {
    if (!req.file) throw fail('Select an attachment.');
    let fields;
    try { fields = JSON.parse(req.body.fields); } catch { throw fail('Check the document details.'); }
    const bytes = req.file.buffer;
    const mime = bytes.subarray(0, 5).toString() === '%PDF-' ? 'application/pdf'
      : bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ? 'image/jpeg'
      : bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'image/png'
      : bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : null;
    if (!mime) throw fail('Upload a PDF, JPEG, PNG or WebP file.');
    const suffix = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[mime];
    const fileName = (req.file.originalname.replace(/\.[^.]*$/, '').replace(/[\\/:*"<>?|\u0000-\u001f]/g, '_').slice(0, 150) || 'attachment') + '.' + suffix;
    const saved = await change(req, async (state, files) => {
      const doc = insert(state, 'documents', fields, fields.propertyId, { fileName, mime, bytes: bytes.length });
      await files.put(doc.id, bytes);
      return doc;
    });
    res.status(201).json(saved);
  });
  app.get('/api/documents/:id', async (req, res) => {
    const doc = record(req.state, req.params.id, 'documents');
    const bytes = await store.file(doc.id);
    if (!bytes) throw fail('File not found.', 404);
    res.type(doc.mime);
    if (req.query.preview !== '1' || !doc.mime.startsWith('image/')) res.attachment(doc.fileName);
    res.send(bytes);
  });
  app.post('/api/scan', upload, async (req, res) => res.json(await scan(req.file)));
  app.post('/api/import-legacy', owner, upload, async (req, res) => {
    if (!req.file) throw fail('Select a Home360 v1 database.');
    const source = await readLegacy(req.file.buffer);
    const result = await change(req, state => {
      record(state, req.body.propertyId, 'properties');
      return importLegacy(state, req.body.propertyId, source);
    });
    res.json(result);
  });
  app.post('/api/sample', owner, async (req, res) => {
    const property = await change(req, state => {
      if (state.sampleId && state.records[state.sampleId]) throw fail('Sample Home already exists.', 409);
      const created = loadSample(state);
      state.sampleId = created.id;
      return created;
    });
    res.json(property);
  });

  const selected = req => Object.values(req.state.records).filter(r =>
    !req.query.property || r.id === req.query.property || r.propertyId === req.query.property);
  app.get('/api/due', (req, res) => {
    const rows = selected(req);
    const result = alerts(rows);
    const index = req.state.records;
    res.json({
      date: result.date,
      maintenance: result.maintenance.map(r => ({ ...r, task: r.name, item: index[r.assetId]?.name, days_left: r.due ? offset(r.due) : null,
        due: r.due ?? null, state: r.due && offset(r.due) < 0 ? 'overdue' : 'soon' })),
      warranties: result.warranties.map(r => ({ ...r, item: index[r.assetId]?.name, provider: r.name, expires_on: r.expiry, days_left: offset(r.expiry) })),
      renewals: result.renewals.map(r => ({ ...r, next_due: r.due, days_left: offset(r.due) })),
      registrations: result.registrations,
    });
  });
  app.get('/api/insurance.xlsx', (req, res) => {
    res.attachment('Home360-insurance.xlsx').send(Buffer.from(spreadsheet(inventory(selected(req)))));
  });
  app.get('/api/insurance.pdf', async (req, res) => {
    res.attachment('Home360-insurance.pdf');
    await printInventory(inventory(selected(req)), store, res, req.state.household.name);
  });
  app.get('/api/insurance-evidence.zip', async (req, res) => {
    res.attachment('Home360-insurance-evidence.zip');
    await exportEvidence(inventory(selected(req)), store, res);
  });

  app.use('/api', (_req, _res, next) => next(fail('Endpoint not found.', 404)));
  app.use(express.static(resolve(root, 'dist'), { index: 'index.html' }));
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const oversized = error.code === 'LIMIT_FILE_SIZE';
    const status = oversized ? 413 : error.status || (error instanceof multer.MulterError ? 400 : 500);
    if (status >= 500) console.error('Home360 request failed:', error.code || error.name);
    res.status(status).json({ error: oversized ? 'Files must be 15 MB or smaller.' : status < 500 ? error.message : 'Home360 could not complete this request.' });
  });
  let server;
  try {
    await new Promise((ready, reject) => {
      server = app.listen(port, host, ready);
      server.once('error', reject);
    });
  } catch (error) {
    await store.close();
    throw error;
  }
  const address = 'http://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + server.address().port;
  return { address, close: () => new Promise((done, reject) => server.close(error => error ? reject(error) : store.close().then(done, reject))) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const running = await start();
  console.log('Home360 listening at ' + running.address);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => running.close().catch(() => { process.exitCode = 1; }));
}

