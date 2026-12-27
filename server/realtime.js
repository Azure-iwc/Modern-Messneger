'use strict';
// WebSocket-хаб: присутствие «в сети», индикатор набора текста и рассылка событий.

const { WebSocketServer } = require('ws');
const auth = require('./auth');

function createHub({ server, db, repo }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });
  const conns = new Map(); // userId -> Set<ws>
  const typingSeen = new WeakMap();

  function onlineIds() {
    const out = [];
    conns.forEach((set, id) => { if (set.size > 0) out.push(id); });
    return out;
  }
  function isOnline(userId) { const s = conns.get(userId); return !!(s && s.size > 0); }

  function send(ws, payload) {
    if (ws.readyState === 1) { try { ws.send(JSON.stringify(payload)); } catch (_) { /* сокет закрывается */ } }
  }
  function broadcastToUsers(userIds, payload) {
    const seen = new Set();
    userIds.forEach((id) => {
      if (seen.has(id)) return;
      seen.add(id);
      const set = conns.get(id);
      if (set) set.forEach((ws) => send(ws, payload));
    });
  }
  function broadcastAll(payload) { conns.forEach((set) => set.forEach((ws) => send(ws, payload))); }

  async function touchLastSeen(userId) {
    try { await db.query('update users set last_seen_at = now() where id = $1', [userId]); }
    catch (err) { console.error('[ws] не удалось обновить last_seen_at:', err.message); }
  }

  wss.on('connection', (ws) => {
    const userId = ws.user.id;
    let set = conns.get(userId);
    const first = !set;
    if (!set) { set = new Set(); conns.set(userId, set); }
    set.add(ws);
    ws.isAlive = true;

    send(ws, { type: 'hello', online: onlineIds() });
    if (first) {
      broadcastAll({ type: 'presence', userId, online: true });
      touchLastSeen(userId);
    }

    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('message', async (raw) => {
      let msg = null;
      try { msg = JSON.parse(String(raw)); } catch (_) { return; }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'ping') { send(ws, { type: 'pong', t: Date.now() }); return; }

      if (msg.type === 'typing') {
        const chatId = Number(msg.chatId);
        const typing = !!msg.typing;
        if (!Number.isInteger(chatId) || chatId <= 0) return;
        const now = Date.now();
        const last = typingSeen.get(ws) || 0;
        if (now - last < 1200) return;
        typingSeen.set(ws, now);
        try {
          if (!(await repo.isMember(db, chatId, userId))) return;
          const ids = await repo.memberIds(chatId);
          broadcastToUsers(ids.filter((id) => id !== userId), { type: 'typing', chatId, userId, name: ws.user.display_name, typing });
        } catch (_) { /* не мешаем соединению */ }
      }
    });

    ws.on('close', () => {
      const s = conns.get(userId);
      if (!s) return;
      s.delete(ws);
      if (s.size === 0) {
        conns.delete(userId);
        broadcastAll({ type: 'presence', userId, online: false, lastSeenAt: new Date().toISOString() });
        touchLastSeen(userId);
      }
    });
    ws.on('error', () => { try { ws.terminate(); } catch (_) { /* уже закрыт */ } });
  });

  function onUpgrade(req, socket, head) {
    let pathname = '';
    try { pathname = new URL(req.url, 'http://internal').pathname; } catch (_) { socket.destroy(); return; }
    if (pathname !== '/ws') { socket.destroy(); return; }
    (async () => {
      const token = auth.getCookie(req, auth.COOKIE_NAME);
      const user = token ? await auth.userByToken(db, token) : null;
      if (!user) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => { ws.user = user; wss.emit('connection', ws, req); });
    })().catch((err) => {
      console.error('[ws] ошибка подключения:', err.message);
      try { socket.destroy(); } catch (_) { /* уже закрыт */ }
    });
  }
  server.on('upgrade', onUpgrade);

  const heartbeat = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (ws.isAlive === false) { try { ws.terminate(); } catch (_) { /* уже закрыт */ } return; }
      ws.isAlive = false;
      try { ws.ping(); } catch (_) { /* уже закрыт */ }
    });
  }, 25000);
  if (heartbeat.unref) heartbeat.unref();

  async function close() {
    clearInterval(heartbeat);
    server.removeListener('upgrade', onUpgrade);
    wss.clients.forEach((ws) => { try { ws.terminate(); } catch (_) { /* уже закрыт */ } });
    await new Promise((resolve) => wss.close(() => resolve()));
    conns.clear();
  }

  return { isOnline, onlineIds, broadcastToUsers, broadcastAll, close };
}

module.exports = { createHub };
