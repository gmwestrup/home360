import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';

const empty = () => ({ users: {}, sessions: {}, records: {} });

export async function openStore({ dataDir, databaseUrl, usePostgres }) {
  let query, exclusive, close;
  if (databaseUrl || usePostgres) {
    const pool = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 });
    query = (sql, args) => pool.query(sql, args);
    exclusive = async (work) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await work((sql, args) => client.query(sql, args), ' FOR UPDATE');
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    };
    close = () => pool.end();
  } else {
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(join(dataDir, 'home360.sqlite'));
    db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
    query = async (sql, args = []) => {
      const statement = db.prepare(sql.replace(/\$\d+/g, '?'));
      if (sql.startsWith('SELECT')) return { rows: statement.all(...args) };
      return statement.run(...args);
    };
    let tail = Promise.resolve();
    exclusive = (work) => {
      const run = tail.then(async () => {
        db.exec('BEGIN IMMEDIATE');
        try {
          const result = await work(query, '');
          db.exec('COMMIT');
          return result;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      });
      tail = run.catch(() => {});
      return run;
    };
    const unlocked = query;
    query = async (...args) => {
      await tail;
      return unlocked(...args);
    };
    // Transaction callbacks use the unqueued connection while holding the write lock.
    const transact = exclusive;
    exclusive = (work) => transact(() => work(unlocked, ''));
    close = async () => { await tail; db.close(); };
  }

  await query('CREATE TABLE IF NOT EXISTS home360_state (id INTEGER PRIMARY KEY, body TEXT NOT NULL)');
  await query('CREATE TABLE IF NOT EXISTS home360_files (id TEXT PRIMARY KEY, body BYTEA NOT NULL)');
  await query('INSERT INTO home360_state (id, body) VALUES (1, $1) ON CONFLICT (id) DO NOTHING', [JSON.stringify(empty())]);
  const read = async (run = query, lock = '') =>
    JSON.parse((await run('SELECT body FROM home360_state WHERE id = 1' + lock)).rows[0].body);

  return {
    read: () => read(),
    change: (work) => exclusive(async (run, lock) => {
      const state = await read(run, lock);
      const result = await work(state, {
        put: (id, bytes) => run('INSERT INTO home360_files (id, body) VALUES ($1, $2)', [id, bytes]),
        remove: (id) => run('DELETE FROM home360_files WHERE id = $1', [id]),
      });
      await run('UPDATE home360_state SET body = $1 WHERE id = 1', [JSON.stringify(state)]);
      return result;
    }),
    file: async (id) => {
      const { rows } = await query('SELECT body FROM home360_files WHERE id = $1', [id]);
      return rows.length ? Buffer.from(rows[0].body) : null;
    },
    close,
  };
}

