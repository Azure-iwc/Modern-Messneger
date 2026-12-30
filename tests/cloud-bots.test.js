'use strict';
// Интеграционные тесты облачных вложений (TeraBox, тестовый режим) и ботов.

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('../server/server');

// Минимальный валидный PNG 1x1
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function makeClient(base) {
  const c = {
    cookie: '',
    async call(method, p, body, opts) {
      opts = opts || {};
      const headers = Object.assign({}, opts.headers || {});
      const cookie = opts.cookie !== undefined ? opts.cookie : c.cookie;
      if (cookie) headers.Cookie = cookie;
      let payload;
      if (opts.rawBody !== undefined) { payload = opts.rawBody; if (!headers['Content-Type']) headers['Content-Type'] = 'application/octet-stream'; }
      else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
      const res = await fetch(base + p, { method, headers, body: payload });
      const set = res.headers.get('set-cookie');
      if (set && !opts.keepCookie) c.cookie = set.split(';')[0];
      let json = null;
      try { json = await res.json(); } catch (_) { /* не JSON */ }
      return { status: res.status, json, setCookie: set, headers: res.headers };
    },
    async upload(p, buf, mime) {
      const headers = { 'Content-Type': mime };
      if (c.cookie) headers.Cookie = c.cookie;
      const res = await fetch(base + p, { method: 'POST', headers, body: buf });
      let json = null;
      try { json = await res.json(); } catch (_) { /* не JSON */ }
      return { status: res.status, json };
    },
    async download(p, opts) {
      opts = opts || {};
      const headers = {};
      const cookie = opts.cookie !== undefined ? opts.cookie : c.cookie;
      if (cookie) headers.Cookie = cookie;
      const res = await fetch(base + p, { headers });
      const ab = Buffer.from(await res.arrayBuffer());
      return { status: res.status, buf: ab, headers: res.headers };
    }
  };
  return c;
}

test('Modern messenger: облачные вложения TeraBox (тестовый режим) и боты', async (t) => {
  const s = await startServer({ port: 0, host: '127.0.0.1', pgliteDir: 'memory://' });
  const base = `http://127.0.0.1:${s.port}`;
  t.after(async () => { await s.stop(); });

  const alice = makeClient(base), bob = makeClient(base), carol = makeClient(base);
  const reg = async (client, username, displayName) => {
    const r = await client.call('POST', '/api/register', { username, displayName, password: 'password-123' });
    assert.equal(r.status, 201, 'регистрация ' + username + ': ' + JSON.stringify(r.json));
    return r.json.user;
  };
  const aUser = await reg(alice, 'alice', 'Алиса');
  const bUser = await reg(bob, 'bob', 'Боб');
  await reg(carol, 'carol', 'Каролина');

  await t.test('облако: /api/me сообщает тестовый режим, загрузка и скачивание фото', async () => {
    const me = await alice.call('GET', '/api/me');
    assert.equal(me.status, 200);
    assert.equal(me.json.cloud.enabled, true);
    assert.equal(me.json.cloud.mode, 'test');
    assert.match(me.json.cloud.label, /TeraBox/);

    const up = await alice.upload('/api/cloud/files?name=' + encodeURIComponent('фото.png') + '&kind=image', PNG, 'image/png');
    assert.equal(up.status, 201, JSON.stringify(up.json));
    assert.ok(Number.isInteger(up.json.file.cloudId));
    assert.equal(up.json.file.mime, 'image/png');
    assert.equal(up.json.file.size, PNG.length);

    const chatRes = await alice.call('POST', '/api/chats/direct', { userId: bUser.id });
    assert.ok(chatRes.json.chat.id);
    const att = { id: 'a'.repeat(24), kind: 'image', name: 'фото.png', size: PNG.length, mime: 'image/png', cloudId: up.json.file.cloudId };
    const msg = await alice.call('POST', '/api/chats/' + chatRes.json.chat.id + '/messages', { text: '', attachment: att });
    assert.equal(msg.status, 201, JSON.stringify(msg.json));
    assert.equal(msg.json.message.attachment.cloudId, up.json.file.cloudId);

    const dl = await bob.download('/api/cloud/files/' + up.json.file.cloudId);
    assert.equal(dl.status, 200);
    assert.equal(dl.headers.get('content-type'), 'image/png');
    assert.ok(dl.buf.equals(PNG));

    const denied = await carol.download('/api/cloud/files/' + up.json.file.cloudId);
    assert.equal(denied.status, 403);

    const noAuth = await fetch(base + '/api/cloud/files/' + up.json.file.cloudId);
    assert.equal(noAuth.status, 401);
  });

  await t.test('облако: видео и произвольный файл, проверка типа, удаление', async () => {
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(32, 1)]);
    const upV = await alice.upload('/api/cloud/files?name=clip.mp4&kind=video', mp4, 'video/mp4');
    assert.equal(upV.status, 201, JSON.stringify(upV.json));
    assert.equal(upV.json.file.kind, 'video');
    assert.equal(upV.json.file.mime, 'video/mp4');

    const upF = await alice.upload('/api/cloud/files?name=notes.txt&kind=file', Buffer.from('hello cloud'), 'text/plain');
    assert.equal(upF.status, 201, JSON.stringify(upF.json));
    assert.equal(upF.json.file.kind, 'file');
    assert.equal(upF.json.file.mime, 'text/plain');
    const dlF = await alice.download('/api/cloud/files/' + upF.json.file.cloudId);
    assert.equal(dlF.status, 200);
    assert.equal(dlF.buf.toString(), 'hello cloud');
    assert.match(dlF.headers.get('content-disposition') || '', /attachment/);

    const badSticker = await alice.upload('/api/cloud/files?name=evil.png&kind=sticker', Buffer.from('not an image'), 'image/png');
    assert.equal(badSticker.status, 415);

    const empty = await alice.upload('/api/cloud/files?name=empty.bin&kind=file', Buffer.alloc(0), 'application/octet-stream');
    assert.equal(empty.status, 400);

    const list = await alice.call('GET', '/api/cloud/files');
    assert.equal(list.status, 200);
    assert.ok(list.json.files.length >= 3);
    assert.ok(list.json.used >= PNG.length + mp4.length + 11);
    assert.ok(list.json.quota > 0);

    const del = await alice.call('DELETE', '/api/cloud/files/' + upF.json.file.cloudId);
    assert.equal(del.status, 200);
    const gone = await alice.download('/api/cloud/files/' + upF.json.file.cloudId);
    assert.equal(gone.status, 404);
    const delOther = await bob.call('DELETE', '/api/cloud/files/' + upV.json.file.cloudId);
    assert.equal(delOther.status, 404);
  });

  let echobot = null;
  await t.test('боты: встроенный эхо-бот в каталоге и не попадает в «Люди»', async () => {
    const bots = await alice.call('GET', '/api/bots');
    assert.equal(bots.status, 200);
    echobot = bots.json.directory.find((b) => b.username === 'echobot');
    assert.ok(echobot, 'встроенный бот должен быть в каталоге');
    assert.equal(echobot.builtin, true);
    assert.equal(echobot.name, 'Эхо-бот');

    const users = await alice.call('GET', '/api/users');
    assert.equal(users.status, 200);
    assert.equal(users.json.total, 3, 'считаются только реальные пользователи: alice, bob, carol');
    assert.deepEqual(users.json.users.map((u) => u.username).sort(), ['bob', 'carol']);
  });

  await t.test('боты: переписка с эхо-ботом — /start, эхо и вложение', async () => {
    const chatRes = await alice.call('POST', '/api/chats/direct', { userId: echobot.userId });
    assert.ok(chatRes.status === 200 || chatRes.status === 201);
    assert.equal(chatRes.json.chat.peer.isBot, true);
    const chatId = chatRes.json.chat.id;

    const startMsg = await alice.call('POST', '/api/chats/' + chatId + '/messages', { text: '/start' });
    assert.equal(startMsg.status, 201, JSON.stringify(startMsg.json));
    let list = await alice.call('GET', '/api/chats/' + chatId + '/messages');
    let botReply = list.json.messages.filter((m) => m.senderId === echobot.userId && m.text.includes('Эхо-бот'));
    assert.equal(botReply.length, 1, 'бот должен ответить на /start');
    assert.equal(botReply[0].sender.isBot, true);

    await alice.call('POST', '/api/chats/' + chatId + '/messages', { text: 'Привет, бот!' });
    list = await alice.call('GET', '/api/chats/' + chatId + '/messages');
    assert.ok(list.json.messages.some((m) => m.senderId === echobot.userId && m.text.includes('Привет, бот!')), 'бот должен повторить текст');

    const up = await alice.upload('/api/cloud/files?name=pic.png&kind=image', PNG, 'image/png');
    const att = { id: 'b'.repeat(24), kind: 'image', name: 'pic.png', size: PNG.length, mime: 'image/png', cloudId: up.json.file.cloudId };
    await alice.call('POST', '/api/chats/' + chatId + '/messages', { text: '', attachment: att });
    list = await alice.call('GET', '/api/chats/' + chatId + '/messages');
    assert.ok(list.json.messages.some((m) => m.senderId === echobot.userId && m.text.includes('облачное вложение')), 'бот должен вернуть описание вложения');
  });

  let customBot = null, token = null;
  await t.test('боты: создание своего бота и токен', async () => {
    const created = await alice.call('POST', '/api/bots', { username: 'myhelper', name: 'Мой помощник', description: 'Тестовый бот Алисы' });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    customBot = created.json.bot;
    token = created.json.token;
    assert.match(token, /^mmbot_[a-f0-9]{48}$/);
    assert.equal(customBot.username, 'myhelper');
    assert.equal(customBot.tokenPrefix, token.slice(0, 9));
    assert.equal(created.json.user.isBot, true);

    const dup = await bob.call('POST', '/api/bots', { username: 'myhelper', name: 'Другой' });
    assert.equal(dup.status, 409);

    const bots = await alice.call('GET', '/api/bots');
    assert.ok(bots.json.mine.some((b) => b.id === customBot.id));
    assert.ok(!JSON.stringify(bots.json).includes(token), 'токен не должен возвращаться повторно');

    const me = await fetch(base + '/api/bot/getMe', { headers: { Authorization: 'Bearer ' + token } });
    assert.equal(me.status, 200);
    const meJson = await me.json();
    assert.equal(meJson.bot.username, 'myhelper');
    const bad = await fetch(base + '/api/bot/getMe', { headers: { Authorization: 'Bearer mmbot_nope' } });
    assert.equal(bad.status, 401);
  });

  await t.test('боты: Bot API getUpdates и sendMessage в групповом чате', async () => {
    // Групповой чат с Алисой, Бобом и ботом
    const grp = await alice.call('POST', '/api/chats/group', { title: 'Группа с ботом', memberIds: [bUser.id, customBot.userId] });
    assert.equal(grp.status, 201, JSON.stringify(grp.json));
    const chatId = grp.json.chat.id;
    assert.ok(grp.json.chat.members.some((m) => m.id === customBot.userId && m.isBot === true));

    const sent = await alice.call('POST', '/api/chats/' + chatId + '/messages', { text: 'бот, привет' });
    assert.equal(sent.status, 201);

    const updatesRes = await fetch(base + '/api/bot/getUpdates?offset=0&limit=10', { headers: { Authorization: 'Bearer ' + token } });
    assert.equal(updatesRes.status, 200);
    const updates = (await updatesRes.json()).updates;
    assert.equal(updates.length, 1);
    assert.equal(updates[0].message.text, 'бот, привет');
    assert.equal(updates[0].message.from.username, 'alice');
    assert.equal(updates[0].message.chat.id, chatId);
    const updateId = updates[0].update_id;

    const replyRes = await fetch(base + '/api/bot/sendMessage', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ chat_id: chatId, text: 'Привет от бота!' })
    });
    assert.equal(replyRes.status, 201);
    const reply = await replyRes.json();
    assert.equal(reply.message.senderId, customBot.userId);
    assert.equal(reply.message.text, 'Привет от бота!');

    const list = await bob.call('GET', '/api/chats/' + chatId + '/messages');
    assert.ok(list.json.messages.some((m) => m.text === 'Привет от бота!' && m.sender.isBot === true));

    const next = await fetch(base + '/api/bot/getUpdates?offset=' + updateId, { headers: { Authorization: 'Bearer ' + token } });
    const nextJson = await next.json();
    assert.equal(nextJson.updates.length, 0, 'подтверждённые обновления не возвращаются');

    const foreign = await bob.call('POST', '/api/chats/direct', { userId: bUser.id });
    void foreign;
    const wrongChat = await fetch(base + '/api/bot/sendMessage', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ chat_id: 999999, text: 'куда-то' })
    });
    assert.equal(wrongChat.status, 404);
  });

  await t.test('боты: удаление чужого и встроенного бота запрещено, своего — можно', async () => {
    const delBuiltin = await bob.call('DELETE', '/api/bots/' + echobot.id);
    assert.equal(delBuiltin.status, 404);
    const delMine = await bob.call('DELETE', '/api/bots/' + customBot.id);
    assert.equal(delMine.status, 403);
    const delOk = await alice.call('DELETE', '/api/bots/' + customBot.id);
    assert.equal(delOk.status, 200);
    const bots = await alice.call('GET', '/api/bots');
    assert.ok(!bots.json.mine.some((b) => b.id === customBot.id));
    const users = await bob.call('GET', '/api/users');
    assert.equal(users.json.total, 3);
    assert.ok(!users.json.users.some((u) => u.isBot || u.username === 'echobot' || u.username === 'myhelper'));
  });
});
