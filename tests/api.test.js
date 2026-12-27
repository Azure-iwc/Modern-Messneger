'use strict';
// Интеграционные тесты Modern messenger: HTTP API, права доступа и WebSocket.
// База — PGlite в памяти, сервер — на случайном порту. Запуск: npm test

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('../server/server');
const { WebSocket } = require('ws');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(25);
  }
  return false;
}

function makeClient(base) {
  const c = {
    cookie: '',
    async call(method, p, body, opts) {
      opts = opts || {};
      const headers = {};
      const cookie = opts.cookie !== undefined ? opts.cookie : c.cookie;
      if (cookie) headers.Cookie = cookie;
      let payload;
      if (opts.raw !== undefined) { payload = opts.raw; headers['Content-Type'] = 'application/json'; }
      else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
      const res = await fetch(base + p, { method, headers, body: payload });
      const set = res.headers.get('set-cookie');
      if (set && !opts.keepCookie) c.cookie = set.split(';')[0];
      let json = null;
      try { json = await res.json(); } catch (_) { /* не JSON */ }
      return { status: res.status, json, setCookie: set, text: json ? null : await res.text().catch(() => '') };
    }
  };
  return c;
}

function connectWS(url, cookie) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, cookie ? { headers: { Cookie: cookie } } : {});
    const inbox = [];
    let opened = false;
    ws.on('message', (d) => { try { inbox.push(JSON.parse(String(d))); } catch (_) {} });
    ws.on('open', () => { opened = true; resolve({ ws, inbox }); });
    ws.on('error', (err) => { if (!opened) reject(err); });
    ws.on('unexpected-response', (_req, res) => reject(new Error('HTTP ' + res.statusCode)));
  });
}

test('Modern messenger: полный сценарий API, прав и WebSocket', async (t) => {
  const s = await startServer({ port: 0, host: '127.0.0.1', pgliteDir: 'memory://' });
  const base = `http://127.0.0.1:${s.port}`;
  const wsUrl = `ws://127.0.0.1:${s.port}/ws`;
  t.after(async () => { await s.stop(); });

  const alice = makeClient(base), bob = makeClient(base), carol = makeClient(base);

  await t.test('здоровье, статика и 404 API', async () => {
    let r = await alice.call('GET', '/healthz');
    assert.equal(r.status, 200); assert.equal(r.json.ok, true);
    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    const html = await home.text();
    assert.match(html, /Modern messenger/);
    assert.match(html, /id="loginForm"/);
    assert.match(await (await fetch(base + '/app.js')).text(), /WebSocket/);
    r = await alice.call('GET', '/api/nope');
    assert.equal(r.status, 404); assert.equal(r.json.error.code, 'not_found');
    const spa = await fetch(base + '/@alice');
    assert.equal(spa.status, 200);
  });

  await t.test('регистрация: ошибки валидации и занятый логин', async () => {
    let r = await alice.call('POST', '/api/register', {});
    assert.equal(r.status, 400); assert.equal(r.json.error.code, 'validation'); assert.equal(r.json.error.field, 'username');
    assert.match(r.json.error.message, /Логин/);
    r = await alice.call('POST', '/api/register', { username: 'ab', displayName: 'А', password: 'password123' });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'username');
    r = await alice.call('POST', '/api/register', { username: 'Иван', displayName: 'А', password: 'password123' });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'username');
    r = await alice.call('POST', '/api/register', { username: 'alice', displayName: '   ', password: 'password123' });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'displayName');
    r = await alice.call('POST', '/api/register', { username: 'alice', displayName: 'Алиса', password: '1234567' });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'password'); assert.match(r.json.error.message, /8 символов/);
  });

  let aliceId, bobId, carolId, directId, groupId;

  await t.test('регистрация Алисы и Боба, cookie сессии', async () => {
    let r = await alice.call('POST', '/api/register', { username: 'Alice', displayName: 'Алиса', password: 'password123' });
    assert.equal(r.status, 201);
    assert.equal(r.json.user.username, 'alice');
    assert.equal(r.json.user.displayName, 'Алиса');
    assert.ok(r.json.user.id > 0);
    assert.ok(!('password_hash' in r.json.user) && !('passwordHash' in r.json.user));
    assert.match(r.setCookie, /^mm_sid=[\w-]+;/);
    assert.match(r.setCookie, /HttpOnly/); assert.match(r.setCookie, /SameSite=Lax/); assert.match(r.setCookie, /Max-Age=2592000/);
    aliceId = r.json.user.id;
    r = await bob.call('POST', '/api/register', { username: 'bob', displayName: 'Боб', password: 'password456' });
    assert.equal(r.status, 201); bobId = r.json.user.id;
    r = await bob.call('POST', '/api/register', { username: 'ALICE', displayName: 'Двойник', password: 'password789' });
    assert.equal(r.status, 409); assert.equal(r.json.error.code, 'username_taken'); assert.equal(r.json.error.field, 'username');
    assert.equal(bob.cookie.startsWith('mm_sid='), true, 'неудачная регистрация не должна ломать cookie Боба');
  });

  await t.test('сессия: /api/me, вход, неверный пароль, выход', async () => {
    let r = await alice.call('GET', '/api/me');
    assert.equal(r.status, 200); assert.equal(r.json.user.username, 'alice');
    r = await alice.call('GET', '/api/me', undefined, { cookie: '' });
    assert.equal(r.status, 401); assert.equal(r.json.error.code, 'unauthorized');
    r = await alice.call('GET', '/api/me', undefined, { cookie: 'mm_sid=forged-token' });
    assert.equal(r.status, 401);
    const temp = makeClient(base);
    r = await temp.call('POST', '/api/login', { username: 'alice', password: 'wrong-password' });
    assert.equal(r.status, 401); assert.equal(r.json.error.code, 'bad_credentials');
    assert.match(r.json.error.message, /Неверный логин или пароль/);
    assert.equal(temp.cookie, '', 'при ошибке входа cookie не выдаётся');
    r = await temp.call('POST', '/api/login', { username: '  ALICE ', password: 'password123' });
    assert.equal(r.status, 200); assert.equal(r.json.user.username, 'alice');
    const firstCookie = temp.cookie;
    assert.match(firstCookie, /^mm_sid=/);
    r = await temp.call('GET', '/api/me');
    assert.equal(r.status, 200);
    r = await temp.call('POST', '/api/logout', {});
    assert.equal(r.status, 200);
    assert.match(r.setCookie, /Max-Age=0/);
    r = await temp.call('GET', '/api/me', undefined, { cookie: firstCookie });
    assert.equal(r.status, 401, 'после выхода старая сессия недействительна');
    r = await temp.call('POST', '/api/login', { username: '', password: 'x' });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'username');
  });

  await t.test('люди: список, поиск и отсутствие самого себя', async () => {
    let r = await alice.call('GET', '/api/users');
    assert.equal(r.status, 200);
    assert.equal(r.json.total, 2);
    assert.deepEqual(r.json.users.map((u) => u.username), ['bob']);
    assert.equal(r.json.users[0].online, false);
    r = await alice.call('GET', '/api/users?q=БОБ');
    assert.equal(r.json.users.length, 1);
    r = await alice.call('GET', '/api/users?q=zzz');
    assert.equal(r.json.users.length, 0);
    r = await bob.call('GET', '/api/users');
    assert.deepEqual(r.json.users.map((u) => u.username), ['alice']);
    r = await alice.call('GET', '/api/users', undefined, { cookie: '' });
    assert.equal(r.status, 401);
  });

  let wsAlice, wsBob;
  await t.test('WebSocket: авторизация, присутствие и hello', async () => {
    await assert.rejects(() => connectWS(wsUrl, ''), /401/);
    await assert.rejects(() => connectWS(wsUrl, 'mm_sid=nope'), /401/);
    wsAlice = await connectWS(wsUrl, alice.cookie);
    await waitFor(() => wsAlice.inbox.some((m) => m.type === 'hello'));
    assert.ok(wsAlice.inbox.find((m) => m.type === 'hello').online.includes(aliceId));
    wsBob = await connectWS(wsUrl, bob.cookie);
    await waitFor(() => wsBob.inbox.some((m) => m.type === 'hello'));
    const bobHello = wsBob.inbox.find((m) => m.type === 'hello');
    assert.ok(bobHello.online.includes(aliceId) && bobHello.online.includes(bobId));
    assert.ok(await waitFor(() => wsAlice.inbox.some((m) => m.type === 'presence' && m.userId === bobId && m.online === true)), 'Алиса узнала, что Боб в сети');
    const r = await alice.call('GET', '/api/users?q=bob');
    assert.equal(r.json.users[0].online, true);
  });

  await t.test('личный чат: создание, дедупликация, запрет на себя', async () => {
    let r = await alice.call('POST', '/api/chats/direct', { userId: bobId });
    assert.equal(r.status, 201);
    assert.equal(r.json.created, true);
    assert.equal(r.json.chat.kind, 'direct');
    assert.equal(r.json.chat.title, 'Боб');
    assert.equal(r.json.chat.peer.id, bobId);
    directId = r.json.chat.id;
    r = await alice.call('POST', '/api/chats/direct', { userId: bobId });
    assert.equal(r.status, 200); assert.equal(r.json.created, false); assert.equal(r.json.chat.id, directId);
    assert.ok(await waitFor(() => wsBob.inbox.some((m) => m.type === 'chat:new' && m.chat.id === directId)), 'Боб получил chat:new');
    r = await bob.call('GET', '/api/chats');
    assert.equal(r.json.chats.length, 1); assert.equal(r.json.chats[0].peer.username, 'alice');
    r = await alice.call('POST', '/api/chats/direct', { userId: aliceId });
    assert.equal(r.status, 400);
    r = await alice.call('POST', '/api/chats/direct', { userId: 999999 });
    assert.equal(r.status, 404);
    r = await alice.call('POST', '/api/chats/direct', { userId: 'abc' });
    assert.equal(r.status, 400);
  });

  let firstMsgId;
  await t.test('сообщения: валидация, доставка по WS и счётчики непрочитанных', async () => {
    let r = await alice.call('POST', `/api/chats/${directId}/messages`, { text: '   ' });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'text');
    r = await alice.call('POST', `/api/chats/${directId}/messages`, { text: 'x'.repeat(4001) });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'text'); assert.match(r.json.error.message, /4000/);
    r = await alice.call('POST', `/api/chats/${directId}/messages`, { text: 'Привет, Боб!' });
    assert.equal(r.status, 201);
    firstMsgId = r.json.message.id;
    assert.equal(r.json.message.senderId, aliceId);
    assert.equal(r.json.message.sender.displayName, 'Алиса');
    assert.ok(await waitFor(() => wsBob.inbox.some((m) => m.type === 'message:new' && m.message.id === firstMsgId)), 'Боб получил сообщение по WS');
    const evt = wsBob.inbox.find((m) => m.type === 'message:new' && m.message.id === firstMsgId);
    assert.equal(evt.chat.unread, 1);
    r = await bob.call('GET', '/api/chats');
    assert.equal(r.json.chats[0].unread, 1);
    assert.equal(r.json.chats[0].lastMessage.text, 'Привет, Боб!');
    assert.equal(r.json.chats[0].lastMessage.senderName, 'Алиса');
    r = await bob.call('POST', `/api/chats/${directId}/messages`, { text: 'Привет, Алиса!' });
    assert.equal(r.status, 201);
    assert.ok(await waitFor(() => wsAlice.inbox.some((m) => m.type === 'message:new' && m.message.text === 'Привет, Алиса!')), 'Алиса получила ответ');
    assert.ok(await waitFor(() => { const c = wsAlice.inbox.filter((m) => m.type === 'message:new').pop(); return c && c.chat.unread === 1; }), 'у Алисы один непрочитанный');
    r = await alice.call('GET', `/api/chats/${directId}/messages`);
    assert.equal(r.json.messages.length, 2);
    assert.equal(r.json.messages[0].text, 'Привет, Боб!');
    assert.equal(r.json.messages[1].sender.username, 'bob');
    assert.equal(r.json.hasMore, false);
  });

  await t.test('пагинация истории: before, after, limit', async () => {
    for (let i = 1; i <= 5; i++) {
      const r = await alice.call('POST', `/api/chats/${directId}/messages`, { text: 'Сообщение №' + i });
      assert.equal(r.status, 201);
    }
    let r = await alice.call('GET', `/api/chats/${directId}/messages?limit=3`);
    assert.equal(r.json.messages.length, 3); assert.equal(r.json.hasMore, true);
    assert.deepEqual(r.json.messages.map((m) => m.text), ['Сообщение №3', 'Сообщение №4', 'Сообщение №5']);
    const oldest = r.json.messages[0].id;
    r = await alice.call('GET', `/api/chats/${directId}/messages?before=${oldest}&limit=50`);
    assert.equal(r.json.messages.length, 4); assert.equal(r.json.hasMore, false);
    assert.deepEqual(r.json.messages.map((m) => m.text), ['Привет, Боб!', 'Привет, Алиса!', 'Сообщение №1', 'Сообщение №2']);
    r = await alice.call('GET', `/api/chats/${directId}/messages?after=${firstMsgId}&limit=100`);
    assert.equal(r.json.messages.length, 6);
    assert.ok(r.json.messages.every((m) => m.id > firstMsgId));
    r = await alice.call('GET', `/api/chats/${directId}/messages?around=${oldest}&limit=50`);
    assert.ok(r.json.messages.some((m) => m.id === oldest));
    assert.equal(r.json.hasMore, false);
  });

  await t.test('прочитанность и галочки доставки', async () => {
    let r = await bob.call('POST', `/api/chats/${directId}/read`, {});
    assert.equal(r.status, 200); assert.ok(r.json.lastReadMessageId >= 7);
    assert.ok(await waitFor(() => wsAlice.inbox.some((m) => m.type === 'message:read' && m.userId === bobId && m.chatId === directId)), 'Алиса получила message:read');
    r = await alice.call('GET', '/api/chats');
    const c = r.json.chats.find((x) => x.id === directId);
    assert.equal(c.peerLastReadMessageId, r.json.chats.find((x) => x.id === directId).peerLastReadMessageId);
    assert.equal(c.peerLastReadMessageId >= 7, true);
    r = await bob.call('GET', '/api/chats');
    assert.equal(r.json.chats.find((x) => x.id === directId).unread, 0, 'после отметки о прочтении непрочитанных нет');
    r = await bob.call('POST', `/api/chats/${directId}/read`, { messageId: 999999 });
    assert.equal(r.status, 200, 'нельзя отметить будущее сообщение, но запрос безопасен');
    r = await carol.call('POST', `/api/chats/${directId}/read`, {});
    assert.equal(r.status, 401);
  });

  await t.test('групповой чат: валидация, создание и события', async () => {
    let r = await alice.call('POST', '/api/chats/group', { title: '', memberIds: [bobId] });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'title');
    r = await alice.call('POST', '/api/chats/group', { title: 'Команда', memberIds: [] });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'memberIds');
    r = await alice.call('POST', '/api/chats/group', { title: 'Команда', memberIds: [bobId, 989898] });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'memberIds');
    r = await alice.call('POST', '/api/chats/group', { title: 'Команда', memberIds: [bobId, aliceId] });
    assert.equal(r.status, 201);
    const chat = r.json.chat;
    groupId = chat.id;
    assert.equal(chat.kind, 'group'); assert.equal(chat.title, 'Команда');
    assert.equal(chat.members.length, 2);
    assert.ok(chat.members.some((m) => m.id === bobId) && chat.members.some((m) => m.id === aliceId));
    assert.ok(await waitFor(() => wsBob.inbox.some((m) => m.type === 'chat:new' && m.chat.id === groupId)), 'Боб получил приглашение в группу по WS');
    r = await bob.call('POST', `/api/chats/${groupId}/messages`, { text: 'Всем привет в группе!' });
    assert.equal(r.status, 201);
    assert.ok(await waitFor(() => wsAlice.inbox.some((m) => m.type === 'message:new' && m.chatId === groupId && m.message.text === 'Всем привет в группе!')), 'Алиса получила сообщение группы');
    r = await alice.call('GET', `/api/chats/${groupId}/messages`);
    assert.equal(r.json.messages[0].sender.displayName, 'Боб');
    r = await alice.call('GET', '/api/chats');
    const g = r.json.chats.find((x) => x.id === groupId);
    assert.equal(g.kind, 'group'); assert.equal(g.unread, 1);
  });

  await t.test('третий пользователь: доступ к чужим чатам закрыт', async () => {
    let r = await carol.call('POST', '/api/register', { username: 'carol', displayName: 'Кэрол', password: 'password789' });
    assert.equal(r.status, 201); carolId = r.json.user.id;
    r = await carol.call('POST', `/api/chats/${directId}/messages`, { text: 'Я тут лишняя' });
    assert.equal(r.status, 404);
    r = await carol.call('GET', `/api/chats/${directId}/messages`);
    assert.equal(r.status, 404);
    r = await carol.call('POST', `/api/chats/${directId}/read`, {});
    assert.equal(r.status, 404);
    r = await carol.call('GET', '/api/chats');
    assert.equal(r.json.chats.length, 0);
    r = await carol.call('POST', `/api/chats/${directId}/leave`, {});
    assert.equal(r.status, 404);
    r = await carol.call('POST', `/api/chats/${directId}/leave`, {});
    assert.equal(r.status, 404, 'не-участнику выход из личного чата не раскрывает его существование');
    r = await alice.call('POST', `/api/chats/${directId}/leave`, {});
    assert.equal(r.status, 400); assert.equal(r.json.error.code, 'not_group');
    r = await carol.call('GET', `/api/search?q=${encodeURIComponent('Привет, Боб')}`);
    assert.equal(r.json.messages.length, 0, 'поиск не показывает чужие сообщения');
    const wsCarol = await connectWS(wsUrl, carol.cookie);
    await waitFor(() => wsCarol.inbox.some((m) => m.type === 'hello'));
    wsCarol.ws.send(JSON.stringify({ type: 'typing', chatId: directId, typing: true }));
    await sleep(250);
    assert.ok(!wsBob.inbox.some((m) => m.type === 'typing' && m.chatId === directId && m.userId === carolId), 'чужой не может слать «печатает» в закрытый чат');
    wsCarol.ws.close();
  });

  await t.test('«печатает…» доставляется только участникам', async () => {
    wsAlice.ws.send(JSON.stringify({ type: 'typing', chatId: directId, typing: true }));
    assert.ok(await waitFor(() => wsBob.inbox.some((m) => m.type === 'typing' && m.chatId === directId && m.userId === aliceId && m.typing === true && m.name === 'Алиса')), 'Боб видит, что Алиса печатает');
    await sleep(1250);
    wsAlice.ws.send(JSON.stringify({ type: 'typing', chatId: directId, typing: false }));
    assert.ok(await waitFor(() => wsBob.inbox.some((m) => m.type === 'typing' && m.chatId === directId && m.userId === aliceId && m.typing === false)), 'Боб видит, что Алиса перестала печатать');
  });

  await t.test('профиль: валидация, обновление и уведомление по WS', async () => {
    let r = await alice.call('PATCH', '/api/me', { displayName: '  ' });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'displayName');
    r = await alice.call('PATCH', '/api/me', { color: '#zzz' });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'color');
    r = await alice.call('PATCH', '/api/me', {});
    assert.equal(r.status, 400);
    r = await alice.call('PATCH', '/api/me', { displayName: 'Алиса Новак', color: '#D80073' });
    assert.equal(r.status, 200);
    assert.equal(r.json.user.displayName, 'Алиса Новак'); assert.equal(r.json.user.color, '#D80073'); assert.equal(r.json.user.username, 'alice');
    assert.ok(await waitFor(() => wsBob.inbox.some((m) => m.type === 'profile:update' && m.user.id === aliceId && m.user.displayName === 'Алиса Новак')), 'Боб получил profile:update');
    r = await bob.call('GET', '/api/chats');
    assert.equal(r.json.chats.find((x) => x.id === directId).title, 'Алиса Новак');
    r = await bob.call('PATCH', '/api/me', { displayName: 'Боб' }, { cookie: '' });
    assert.equal(r.status, 401);
  });

  await t.test('выход из группы: участник удаляется, остальные получают обновление', async () => {
    let r = await bob.call('POST', `/api/chats/${groupId}/leave`, {});
    assert.equal(r.status, 200); assert.equal(r.json.ok, true);
    r = await bob.call('GET', '/api/chats');
    assert.ok(!r.json.chats.some((x) => x.id === groupId));
    assert.ok(await waitFor(() => wsAlice.inbox.some((m) => m.type === 'chat:update' && m.chat.id === groupId && m.chat.members.length === 1)), 'Алиса получила обновление группы без Боба');
    assert.ok(await waitFor(() => wsBob.inbox.some((m) => m.type === 'chat:removed' && m.chatId === groupId)), 'Боб получил chat:removed');
    r = await bob.call('GET', `/api/chats/${groupId}/messages`);
    assert.equal(r.status, 404);
    r = await alice.call('POST', `/api/chats/${groupId}/leave`, {});
    assert.equal(r.status, 200);
    r = await alice.call('GET', '/api/chats');
    assert.ok(!r.json.chats.some((x) => x.id === groupId), 'пустая группа удалена');
  });

  await t.test('поиск по чатам, людям и сообщениям', async () => {
    let r = await alice.call('GET', '/api/search?q=' + encodeURIComponent('Привет, Боб'));
    assert.equal(r.status, 200);
    assert.ok(r.json.messages.some((m) => m.text === 'Привет, Боб!' && m.chatTitle === 'Боб'));
    assert.equal(r.json.messages[0].chatTitle.length > 0, true);
    r = await alice.call('GET', '/api/search?q=car');
    assert.ok(r.json.users.some((u) => u.username === 'carol'));
    r = await alice.call('GET', '/api/search?q=' + encodeURIComponent('боб'));
    assert.ok(r.json.chats.some((c) => c.id === directId), 'чат находится по имени собеседника');
    r = await alice.call('GET', '/api/search?q=');
    assert.deepEqual(r.json, { messages: [], users: [], chats: [], channels: [], communities: [], channelMessages: [] });
    r = await alice.call('GET', '/api/search?q=%25');
    assert.equal(r.status, 200, 'знак % не ломает поиск');
  });

  await t.test('битый JSON, лишний объём и чужие методы', async () => {
    let r = await alice.call('POST', '/api/login', undefined, { raw: '{oops' });
    assert.equal(r.status, 400); assert.equal(r.json.error.code, 'bad_json');
    r = await alice.call('POST', `/api/chats/${directId}/messages`, { text: 'a'.repeat(40000) });
    assert.equal(r.status, 413); assert.equal(r.json.error.code, 'too_large');
    r = await alice.call('DELETE', '/api/chats');
    assert.equal(r.status, 404);
  });
});
