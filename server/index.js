'use strict';
// Точка входа: npm start / node server/index.js.
// Layero передаёт порт в PORT; приложение обязано слушать 0.0.0.0.

const { startServer } = require('./server');

let instance = null;
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[modern-messenger] получен ${signal}, останавливаемся…`);
  try { if (instance) await instance.stop(); } catch (_) { /* игнорируем при выходе */ }
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => { console.error('[modern-messenger] unhandledRejection:', err); });

startServer().then((s) => {
  instance = s;
  const dbLabel = s.dbKind === 'postgres' ? 'PostgreSQL' : 'PGlite (локальный режим)';
  console.log(`[modern-messenger] сервер запущен на http://${s.host}:${s.port}, база: ${dbLabel}`);
}).catch((err) => {
  console.error('[modern-messenger] не удалось запустить сервер:', (err && err.message) || err);
  process.exit(1);
});
