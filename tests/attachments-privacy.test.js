'use strict';
// Интеграционные тесты: скрытие из «Люди», метаданные вложений и P2P-сигналинг (без файлов на сервере).

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('../server/server');
const { WebSocket } = require('ws');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return true; await sleep(25); }
  return false;
}
function makeClient(base) {
  const c = {
    cookie: '',
    async call(method, p, body) {
      const headers = {};
      if (c.cookie) headers.Cookie = c.cookie;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(base + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      const set = res.headers.get('set-cookie');
      if (set) c.cookie = set.split(';')[0];
      let json = null; try { json = await res.json(); } catch (_) { /* не JSON */ }
      return { status: res.status, json };
    }
  };
  return c;
}
function connectWS(url, cookie) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers: { Cookie: cookie } });
    const inbox = [];
    let opened = false;
    ws.on('message', (d) => { try { inbox.push(JSON.parse(String(d))); } catch (_) { /* не JSON */ } });
    ws.on('open', () => { opened = true; resolve({ ws, inbox, send: (o) => ws.send(JSON.stringify(o)) }); });
    ws.on('error', (err) => { if (!opened) reject(err); });
  });
}

test('Modern messenger: скрытие из «Люди», вложения-метаданные и P2P-сигналы', async (t) => {
  const s = await startServer({ port: 0, host: '127.0.0.1', pgliteDir: 'memory://' });
  const base = `http://127.0.0.1:${s.port}`;
  const wsUrl = `ws://127.0.0.1:${s.port}/ws`;
  t.after(async () => { await s.stop(); });

  const alice = makeClient(base), bob = makeClient(base), carol = makeClient(base);
  let aliceId, bobId, carolId;
  let wsAlice = null, wsBob = null;

  await t.test('регистрация и стартовый список людей', async () => {
    let r = await alice.call('POST', '/api/register', { username: 'alice', displayName: 'Алиса', password: 'alice-password-1' });
    assert.equal(r.status, 201); aliceId = r.json.user.id; assert.equal(r.json.user.hiddenFromPeople, false);
    r = await bob.call('POST', '/api/register', { username: 'bob', displayName: 'Боб', password: 'bob-password-1' });
    assert.equal(r.status, 201); bobId = r.json.user.id;
    r = await carol.call('POST', '/api/register', { username: 'carol', displayName: 'Карина', password: 'carol-password-1' });
    assert.equal(r.status, 201); carolId = r.json.user.id;
    r = await alice.call('GET', '/api/users');
    assert.equal(r.status, 200);
    const names = r.json.users.map((u) => u.username).sort();
    assert.deepEqual(names, ['bob', 'carol']);
    assert.equal(r.json.total, 3);
  });

  await t.test('«Скрыть меня из Люди»: пропадает из списка, но доступен по логину', async () => {
    let r = await bob.call('PATCH', '/api/me', { hiddenFromPeople: true });
    assert.equal(r.status, 200);
    assert.equal(r.json.user.hiddenFromPeople, true);
    r = await alice.call('GET', '/api/users');
    assert.deepEqual(r.json.users.map((u) => u.username), ['carol']);
    assert.equal(r.json.total, 2, 'скрытый пользователь не учитывается в счётчике');
    r = await alice.call('GET', '/api/users?q=bob');
    assert.equal(r.json.users.length, 0);
    r = await alice.call('GET', '/api/users/resolve?username=bob');
    assert.equal(r.status, 200);
    assert.equal(r.json.user.username, 'bob');
    assert.equal(r.json.user.hiddenFromPeople, true);
    r = await alice.call('GET', '/api/users/resolve?username=nobody');
    assert.equal(r.status, 404);
    // по ссылке-приглашению чат с ним открыть можно
    r = await alice.call('POST', '/api/chats/direct', { userId: bobId });
    assert.equal(r.status, 201);
    // выключаем скрытие — Боб снова в списке
    r = await bob.call('PATCH', '/api/me', { hiddenFromPeople: false });
    assert.equal(r.json.user.hiddenFromPeople, false);
    r = await alice.call('GET', '/api/users');
    assert.deepEqual(r.json.users.map((u) => u.username).sort(), ['bob', 'carol']);
    assert.equal(r.json.total, 3);
    // обычное изменение профиля (имя) не сбрасывает флаг
    r = await bob.call('PATCH', '/api/me', { displayName: 'Бобби' });
    assert.equal(r.json.user.hiddenFromPeople, false);
  });

  await t.test('вложения: на сервере только метаданные, пустой текст допустим', async () => {
    let r = await alice.call('POST', '/api/chats/direct', { userId: bobId });
    const chatId = r.json.chat.id;
    const att = { id: 'a1b2c3d4e5f60718', kind: 'image', name: 'photo.jpg', size: 123456, mime: 'image/jpeg' };
    r = await alice.call('POST', '/api/chats/' + chatId + '/messages', { text: '', attachment: att });
    assert.equal(r.status, 201);
    assert.deepEqual(r.json.message.attachment, att);
    assert.equal(r.json.message.text, '');
    assert.equal(r.json.chat.lastMessage.attachment.id, att.id, 'вложение есть и в последнем сообщении чата');
    const msgId = r.json.message.id;

    r = await bob.call('GET', '/api/chats/' + chatId + '/messages');
    const found = r.json.messages.find((m) => m.id === msgId);
    assert.deepEqual(found.attachment, att);
    assert.equal(found.senderId, aliceId);

    // сообщение без текста и без вложения по-прежнему запрещено
    r = await alice.call('POST', '/api/chats/' + chatId + '/messages', { text: '   ' });
    assert.equal(r.status, 400);

    // недопустимые метаданные отклоняются
    r = await alice.call('POST', '/api/chats/' + chatId + '/messages', { text: '', attachment: { id: '../etc', kind: 'image', name: 'x', size: 5, mime: 'image/png' } });
    assert.equal(r.status, 400);
    r = await alice.call('POST', '/api/chats/' + chatId + '/messages', { text: '', attachment: { id: 'a1b2c3d4e5f60718', kind: 'exe', name: 'x', size: 5, mime: 'image/png' } });
    assert.equal(r.status, 400);
    r = await alice.call('POST', '/api/chats/' + chatId + '/messages', { text: '', attachment: { id: 'a1b2c3d4e5f60718', kind: 'file', name: 'x.bin', size: 0, mime: 'application/octet-stream' } });
    assert.equal(r.status, 400);
    r = await alice.call('POST', '/api/chats/' + chatId + '/messages', { text: '', attachment: { id: 'a1b2c3d4e5f60718', kind: 'sticker', name: 'x.txt', size: 5, mime: 'text/plain' } });
    assert.equal(r.status, 400, 'стикер должен быть картинкой');

    // стикер-картинка и текстовое сообщение с подписью
    r = await alice.call('POST', '/api/chats/' + chatId + '/messages', { text: 'Смотри', attachment: { id: 'ffeeddccbbaa9988', kind: 'sticker', name: 'cat.png', size: 900, mime: 'image/png' } });
    assert.equal(r.status, 201);
    assert.equal(r.json.message.attachment.kind, 'sticker');
    assert.equal(r.json.message.text, 'Смотри');
  });

  await t.test('вложения в канале и на сервере', async () => {
    let r = await alice.call('POST', '/api/channels', { title: 'Новости', description: 'Лента', color: '#1BA1E2' });
    assert.equal(r.status, 201);
    const chId = r.json.channel.id;
    const att = { id: '0011223344556677', kind: 'video', name: 'clip.mp4', size: 5555555, mime: 'video/mp4' };
    r = await alice.call('POST', '/api/channels/' + chId + '/messages', { text: '', attachment: att });
    assert.equal(r.status, 201);
    assert.deepEqual(r.json.message.attachment, att);
    assert.equal(r.json.channel.lastMessage.attachment.id, att.id);
    r = await alice.call('GET', '/api/channels/' + chId + '/messages');
    assert.equal(r.json.messages[0].attachment.name, 'clip.mp4');

    r = await alice.call('POST', '/api/servers', { title: 'Команда', description: '', color: '#7E3878', tag: 'CMD' });
    assert.equal(r.status, 201);
    const sv = r.json.server;
    r = await alice.call('GET', '/api/servers/' + sv.id);
    const sch = r.json.server.channels[0];
    r = await alice.call('POST', '/api/servers/channels/' + sch.id + '/messages', { text: 'файл', attachment: { id: '1234567890abcdef', kind: 'file', name: 'doc.pdf', size: 4200, mime: 'application/pdf' } });
    assert.equal(r.status, 201);
    assert.equal(r.json.message.attachment.name, 'doc.pdf');
    r = await alice.call('GET', '/api/servers/channels/' + sch.id + '/messages');
    assert.equal(r.json.messages[0].attachment.kind, 'file');
  });

  await t.test('P2P-сигналинг: сервер пересылает только небольшие сигналы между пользователями', async () => {
    wsAlice = await connectWS(wsUrl, alice.cookie);
    wsBob = await connectWS(wsUrl, bob.cookie);
    assert.ok(await waitFor(() => wsAlice.inbox.some((m) => m.type === 'hello') && wsBob.inbox.some((m) => m.type === 'hello')));
    wsAlice.inbox.length = 0; wsBob.inbox.length = 0;

    // Алиса просит у Боба файл — Боб получает сигнал с from = id Алисы
    const want = { kind: 'want', blobId: 'a1b2c3d4e5f60718' };
    wsAlice.send({ type: 'p2p', to: bobId, data: want });
    assert.ok(await waitFor(() => wsBob.inbox.some((m) => m.type === 'p2p' && m.from === aliceId && m.data && m.data.kind === 'want')));
    const got = wsBob.inbox.find((m) => m.type === 'p2p');
    assert.deepEqual(got.data, want);
    assert.equal(wsAlice.inbox.some((m) => m.type === 'p2p'), false, 'отправитель не получает свой же сигнал');

    // Боб отвечает offer-ом — Алиса получает
    const offer = { kind: 'offer', tid: '1122334455667788', blobId: 'a1b2c3d4e5f60718', sdp: 'v=0\r\n' };
    wsBob.send({ type: 'p2p', to: aliceId, data: offer });
    assert.ok(await waitFor(() => wsAlice.inbox.some((m) => m.type === 'p2p' && m.from === bobId && m.data && m.data.kind === 'offer')));

    // канал недоступен офлайн-получателю (Карина не подключена) — сигнал просто отбрасывается, сервер жив
    wsAlice.inbox.length = 0;
    wsAlice.send({ type: 'p2p', to: carolId, data: { kind: 'want', blobId: 'a1b2c3d4e5f60718' } });
    // слишком большой «сигнал» (похожий на файл) не пересылается
    wsBob.inbox.length = 0;
    wsAlice.send({ type: 'p2p', to: bobId, data: { kind: 'want', blobId: 'a1b2c3d4e5f60718', junk: 'x'.repeat(70000) } });
    await sleep(300);
    assert.equal(wsBob.inbox.some((m) => m.type === 'p2p'), false, 'большие данные через сигнальный канал не проходят');

    // после этого обычный сигнал снова доходит — соединение не сломано
    wsAlice.send({ type: 'p2p', to: bobId, data: { kind: 'want', blobId: 'ffeeddccbbaa9988' } });
    assert.ok(await waitFor(() => wsBob.inbox.some((m) => m.type === 'p2p' && m.data && m.data.blobId === 'ffeeddccbbaa9988')));
  });

  await t.test('убираем ws-соединения', async () => {
    if (wsAlice) wsAlice.ws.close();
    if (wsBob) wsBob.ws.close();
  });
});
