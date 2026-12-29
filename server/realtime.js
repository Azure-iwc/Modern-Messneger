'use strict';
// WebSocket-хаб: присутствие «в сети», индикатор набора текста, рассылка событий
// и сигналинг звонков (аудио, видео и текстовый звонок).

const crypto = require('node:crypto');
const { WebSocketServer } = require('ws');
const auth = require('./auth');

function createHub({ server, db, repo }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  const conns = new Map(); // userId -> Set<ws>
  const typingSeen = new WeakMap();
  const calls = new Map(); // callId -> объект звонка
  const userCall = new Map(); // userId -> callId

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

  function disconnectUser(userId) {
    userCall.delete(userId);
    const set = conns.get(userId);
    if (!set) return;
    conns.delete(userId);
    set.forEach((ws) => { try { ws.terminate(); } catch (_) { /* уже закрыт */ } });
  }

  /* ---------- Звонки: аудио, видео и текстовый звонок ---------- */
  const CALL_TYPES = ['audio', 'video', 'text'];
  const RING_TIMEOUT_MS = 45000;

  function publicPeer(u) {
    return {
      id: u.id, username: u.username, displayName: u.display_name, color: u.color,
      avatarUrl: u.avatar_id ? '/api/avatars/' + u.avatar_id : null
    };
  }

  function callForUser(call, userId) {
    const outgoing = call.fromId === userId;
    return {
      id: call.id, type: call.type, state: call.state, direction: outgoing ? 'outgoing' : 'incoming',
      peer: outgoing ? call.to : call.from,
      startedAt: call.startedAt ? new Date(call.startedAt).toISOString() : null,
      createdAt: new Date(call.createdAt).toISOString()
    };
  }

  function endCall(callId, reason) {
    const call = calls.get(callId);
    if (!call) return;
    if (call.timer) { clearTimeout(call.timer); call.timer = null; }
    call.state = 'ended';
    calls.delete(callId);
    if (userCall.get(call.fromId) === callId) userCall.delete(call.fromId);
    if (userCall.get(call.toId) === callId) userCall.delete(call.toId);
    broadcastToUsers([call.fromId, call.toId], { type: 'call:ended', callId, reason: reason || 'ended' });
  }

  async function handleCallMessage(ws, msg) {
    const userId = ws.user.id;
    const type = msg.type;

    if (type === 'call:invite') {
      const to = Number(msg.to);
      const callType = CALL_TYPES.includes(msg.callType) ? msg.callType : 'audio';
      if (!Number.isInteger(to) || to <= 0 || to === userId) { send(ws, { type: 'call:error', code: 'bad_call', message: 'Не удалось начать звонок.' }); return; }
      if (userCall.has(userId)) { send(ws, { type: 'call:error', code: 'busy', message: 'Вы уже участвуете в звонке.' }); return; }
      if (!isOnline(to)) { send(ws, { type: 'call:unavailable', to, reason: 'offline' }); return; }
      if (userCall.has(to)) { send(ws, { type: 'call:unavailable', to, reason: 'busy' }); return; }
      const r = await db.query('select id::int as id, username, display_name, color, avatar_id::int as avatar_id from users where id = $1 and banned_at is null', [to]);
      const row = r.rows[0];
      if (!row) { send(ws, { type: 'call:unavailable', to, reason: 'offline' }); return; }
      const callId = crypto.randomBytes(9).toString('base64url');
      const call = {
        id: callId, type: callType, fromId: userId, toId: to,
        from: publicPeer(ws.user), to: publicPeer(row),
        state: 'ringing', createdAt: Date.now(), startedAt: null, messages: [], seq: 0, timer: null
      };
      call.timer = setTimeout(() => endCall(callId, 'no_answer'), RING_TIMEOUT_MS);
      calls.set(callId, call);
      userCall.set(userId, callId);
      userCall.set(to, callId);
      send(ws, { type: 'call:ringing', callId, call: callForUser(call, userId) });
      broadcastToUsers([to], { type: 'call:incoming', call: Object.assign(callForUser(call, to), { from: call.from }) });
      return;
    }

    const call = msg.callId ? calls.get(String(msg.callId)) : null;
    if (!call) return;

    if (type === 'call:accept') {
      if (call.toId !== userId || call.state !== 'ringing') return;
      if (call.timer) { clearTimeout(call.timer); call.timer = null; }
      call.state = 'active';
      call.startedAt = Date.now();
      broadcastToUsers([call.toId], { type: 'call:accepted', callId: call.id, call: callForUser(call, call.toId) });
      broadcastToUsers([call.fromId], { type: 'call:accepted', callId: call.id, call: callForUser(call, call.fromId) });
      return;
    }

    if (type === 'call:decline') {
      if (call.toId === userId) endCall(call.id, 'declined');
      else if (call.fromId === userId) endCall(call.id, 'cancelled');
      return;
    }

    if (type === 'call:end') {
      if (call.fromId === userId || call.toId === userId) endCall(call.id, 'ended');
      return;
    }

    if (type === 'call:signal') {
      if (call.state !== 'active') return;
      if (call.fromId !== userId && call.toId !== userId) return;
      const other = call.fromId === userId ? call.toId : call.fromId;
      broadcastToUsers([other], { type: 'call:signal', callId: call.id, data: msg.data });
      return;
    }

    if (type === 'call:text') {
      if (call.type !== 'text' || call.state !== 'active') return;
      if (call.fromId !== userId && call.toId !== userId) return;
      const text = typeof msg.text === 'string' ? msg.text.replace(/\r\n/g, '\n').trim().slice(0, 4000) : '';
      if (!text) return;
      call.seq += 1;
      const message = { id: call.seq, fromId: userId, text, createdAt: new Date().toISOString() };
      call.messages.push(message);
      if (call.messages.length > 500) call.messages.shift();
      broadcastToUsers([call.fromId, call.toId], { type: 'call:text', callId: call.id, message });
      return;
    }

    if (type === 'call:history') {
      if (call.fromId !== userId && call.toId !== userId) return;
      send(ws, { type: 'call:history', callId: call.id, messages: call.messages });
    }
  }

  async function touchLastSeen(userId) {
    try { await db.query('update users set last_seen_at = now() where id = $1', [userId]); }
    catch (err) { console.error('[ws] не удалось обновить last_seen_at:', err.message); }
  }

  /* ---------- P2P-передача файлов: сервер только пересылает сигналы (SDP/ICE/запросы) ---------- */
  // Сами файлы через сервер не проходят: они идут напрямую между устройствами по WebRTC DataChannel.
  const p2pSeen = new WeakMap();
  function handleP2PMessage(ws, msg) {
    const userId = ws.user.id;
    const to = Number(msg.to);
    if (!Number.isInteger(to) || to <= 0 || to === userId) return;
    const data = msg.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return;
    let str;
    try { str = JSON.stringify(data); } catch (_) { return; }
    if (str.length > 60 * 1024) return; // только сигнальные данные, не файлы
    const now = Date.now();
    let seen = p2pSeen.get(ws);
    if (!seen || seen.resetAt <= now) { seen = { count: 0, resetAt: now + 10000 }; p2pSeen.set(ws, seen); }
    if (++seen.count > 400) return; // защита от флуда
    if (!isOnline(to)) return;
    broadcastToUsers([to], { type: 'p2p', from: userId, data });
  }

  /* ---------- Запасная передача небольших файлов транзитом через WebSocket ---------- */
  // Используется, только если прямое P2P-соединение между устройствами не установилось.
  // Сервер ничего не хранит: куски сразу пересылаются получателю (лимит — 4 МБ на файл у клиента).
  const relaySeen = new WeakMap();
  function handleRelayMessage(ws, msg) {
    const userId = ws.user.id;
    const to = Number(msg.to);
    if (!Number.isInteger(to) || to <= 0 || to === userId) return;
    if (!isOnline(to)) return;
    const data = msg.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return;
    const blobId = typeof data.blobId === 'string' && /^[a-f0-9]{16,64}$/i.test(data.blobId) ? data.blobId : '';
    const tid = typeof data.tid === 'string' ? data.tid : '';
    if (!blobId || !tid || tid.length > 32) return;
    if (typeof data.chunk !== 'string' && data.done !== true) return;
    if (typeof data.chunk === 'string' && data.chunk.length > 60000) return;
    let str;
    try { str = JSON.stringify(data); } catch (_) { return; }
    if (str.length > 60 * 1024) return;
    const now = Date.now();
    let seen = relaySeen.get(ws);
    if (!seen || seen.resetAt <= now) { seen = { bytes: 0, count: 0, resetAt: now + 10000 }; relaySeen.set(ws, seen); }
    // Не больше 8 МБ и 3000 сообщений за 10 секунд с одного соединения.
    if (++seen.count > 3000 || seen.bytes + str.length > 8 * 1024 * 1024) return;
    seen.bytes += str.length;
    broadcastToUsers([to], { type: 'relay', from: userId, data });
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

      if (typeof msg.type === 'string' && msg.type.indexOf('call:') === 0) {
        try { await handleCallMessage(ws, msg); } catch (err) { console.error('[ws] звонок:', err.message); }
        return;
      }

      if (msg.type === 'p2p') { handleP2PMessage(ws, msg); return; }

      if (msg.type === 'relay') { handleRelayMessage(ws, msg); return; }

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
        const activeCallId = userCall.get(userId);
        if (activeCallId) endCall(activeCallId, 'peer_offline');
        broadcastAll({ type: 'presence', userId, online: false, lastSeenAt: new Date().toISOString() });
        touchLastSeen(userId);
      }
    });
    ws.on('error', () => { try { ws.terminate(); } catch (_) { /* уже закрыт */ } });
  });

  function onUpgrade(req, socket, head) {
    let pathname = '', queryToken = '';
    try {
      const u = new URL(req.url, 'http://internal');
      pathname = u.pathname;
      queryToken = u.searchParams.get('token') || '';
    } catch (_) { socket.destroy(); return; }
    if (pathname !== '/ws') { socket.destroy(); return; }
    (async () => {
      // Нативные приложения (локальные страницы) не могут использовать cookie — токен передают в query.
      const token = auth.getCookie(req, auth.COOKIE_NAME) || auth.bearerToken(req) || queryToken;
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
    calls.forEach((call) => { if (call.timer) clearTimeout(call.timer); });
    calls.clear();
    userCall.clear();
    wss.clients.forEach((ws) => { try { ws.terminate(); } catch (_) { /* уже закрыт */ } });
    await new Promise((resolve) => wss.close(() => resolve()));
    conns.clear();
  }

  return { isOnline, onlineIds, broadcastToUsers, broadcastAll, disconnectUser, close };
}

module.exports = { createHub };
