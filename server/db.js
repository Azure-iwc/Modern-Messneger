'use strict';
// Адаптер базы данных: PostgreSQL (LAYERO_DATABASE_URL / DATABASE_URL) в продакшене,
// встроенный PostgreSQL (PGlite, WASM) для локальной разработки и тестов.

const fs = require('node:fs');
const path = require('node:path');

const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

function createDb(options = {}) {
  const connectionString = options.connectionString || process.env.LAYERO_DATABASE_URL || process.env.DATABASE_URL || '';
  const usePg = !!connectionString;
  const isProduction = process.env.NODE_ENV === 'production' && options.allowPgliteInProduction !== true;

  let pool = null;
  let pglite = null;
  let chain = Promise.resolve();

  // PGlite — одно соединение, поэтому запросы и транзакции выполняем по очереди.
  function mutex(fn) {
    const run = chain.then(fn, fn);
    chain = run.then(() => undefined, () => undefined);
    return run;
  }

  async function init() {
    if (usePg) {
      const { Pool } = require('pg');
      pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000 });
      pool.on('error', (err) => console.error('[db] ошибка простаивающего соединения:', err.message));
      await pool.query('select 1');
      return;
    }
    if (isProduction) {
      throw new Error('Не задана строка подключения к базе. Подключите базу данных к проекту Layero (переменная LAYERO_DATABASE_URL) или задайте DATABASE_URL — без неё аккаунты и сообщения негде хранить.');
    }
    const { PGlite } = require('@electric-sql/pglite');
    const dir = options.pgliteDir || process.env.PGLITE_DIR || path.join(__dirname, '..', '.data', 'pglite');
    if (dir !== 'memory://') fs.mkdirSync(dir, { recursive: true });
    pglite = new PGlite(dir);
    await pglite.waitReady;
  }

  async function query(text, params) {
    if (usePg) {
      const r = await pool.query(text, params || []);
      return { rows: r.rows, rowCount: r.rowCount };
    }
    return mutex(async () => {
      const r = await pglite.query(text, params || []);
      return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
    });
  }

  async function tx(fn) {
    if (usePg) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const exec = {
          query: async (text, params) => {
            const r = await client.query(text, params || []);
            return { rows: r.rows, rowCount: r.rowCount };
          }
        };
        const out = await fn(exec);
        await client.query('commit');
        return out;
      } catch (err) {
        try { await client.query('rollback'); } catch (_) { /* соединение уже закрыто */ }
        throw err;
      } finally {
        client.release();
      }
    }
    return mutex(async () => {
      await pglite.query('begin');
      try {
        const exec = {
          query: async (text, params) => {
            const r = await pglite.query(text, params || []);
            return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
          }
        };
        const out = await fn(exec);
        await pglite.query('commit');
        return out;
      } catch (err) {
        try { await pglite.query('rollback'); } catch (_) { /* транзакция уже отменена */ }
        throw err;
      }
    });
  }

  async function migrate() {
    const sql = fs.readFileSync(SCHEMA_PATH, 'utf8');
    if (usePg) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        await client.query('select pg_advisory_xact_lock(727271)');
        await client.query(sql);
        await client.query('commit');
      } catch (err) {
        try { await client.query('rollback'); } catch (_) { /* игнорируем */ }
        throw err;
      } finally {
        client.release();
      }
      return;
    }
    await mutex(async () => { await pglite.exec(sql); });
  }

  async function close() {
    if (pool) { const p = pool; pool = null; await p.end(); }
    if (pglite) { const p = pglite; pglite = null; await p.close(); }
  }

  return {
    init, migrate, query, tx, close,
    get kind() { return usePg ? 'postgres' : 'pglite'; },
    get isPostgres() { return usePg; }
  };
}

module.exports = { createDb };
