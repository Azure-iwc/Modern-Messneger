'use strict';
// Сборка сервера целиком: база, миграции, WebSocket-хаб, HTTP API и статика.
// Используется и точкой входа (index.js), и интеграционными тестами.

const http = require('node:http');
const { createDb } = require('./db');
const { createRepo } = require('./repo');
const { createHub } = require('./realtime');
const { createApp } = require('./app');

async function startServer(options = {}) {
  const db = createDb({
    pgliteDir: options.pgliteDir,
    connectionString: options.connectionString,
    requireExternal: options.requireExternal,
    allowPgliteInProduction: options.allowPgliteInProduction
  });
  await db.init();
  await db.migrate();

  const repo = createRepo(db);
  const presence = { isOnline: () => false };
  repo.setPresence((id) => presence.isOnline(id));

  const httpServer = http.createServer();
  const hub = createHub({ server: httpServer, db, repo });
  presence.isOnline = (id) => hub.isOnline(id);

  const app = createApp({ db, repo, hub });
  httpServer.on('request', app);

  const port = options.port !== undefined ? options.port : (Number(process.env.PORT) || 3000);
  const host = options.host || '0.0.0.0';
  await new Promise((resolve, reject) => {
    const onError = (err) => reject(err);
    httpServer.once('error', onError);
    httpServer.listen(port, host, () => { httpServer.removeListener('error', onError); resolve(); });
  });
  const address = httpServer.address();
  const actualPort = address && typeof address === 'object' ? address.port : port;

  let stopped = false;
  async function stop() {
    if (stopped) return;
    stopped = true;
    try { await hub.close(); } catch (_) { /* уже закрыт */ }
    await new Promise((resolve) => {
      httpServer.close(() => resolve());
      if (typeof httpServer.closeAllConnections === 'function') httpServer.closeAllConnections();
    });
    try { await db.close(); } catch (_) { /* уже закрыта */ }
  }

  return { httpServer, app, db, repo, hub, port: actualPort, host, stop, dbKind: db.kind };
}

module.exports = { startServer };
