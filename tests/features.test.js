'use strict';
// Интеграционные тесты новых возможностей: логины с #, аватарки, каналы, сообщества.
// База — PGlite в памяти, сервер — на случайном порту.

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
    async call(method, p, body, opts) {
      opts = opts || {};
      const headers = {};
      if (c.cookie) headers.Cookie = c.cookie;
      if (body !== undefined) { headers['Content-Type'] = 'application/json'; }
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
    ws.on('message', (d) => { try { inbox.push(JSON.parse(String(d))); } catch (_) {} });
    ws.on('open', () => { opened = true; resolve({ ws, inbox }); });
    ws.on('error', (err) => { if (!opened) reject(err); });
  });
}
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.from('modern-messenger-test-png')]);
const PNG2 = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.from('second-avatar-image')]);
const JPG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.from('jpeg-body-for-test')]);
async function upload(client, base, path, buf, type) {
  const res = await fetch(base + path, { method: 'POST', headers: { Cookie: client.cookie, 'Content-Type': type || 'image/png' }, body: buf });
  let json = null; try { json = await res.json(); } catch (_) {}
  return { status: res.status, json };
}
async function getBinary(base, path, cookie) {
  const res = await fetch(base + path, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: res.status, type: res.headers.get('content-type') || '', buf: res.status === 200 ? Buffer.from(await res.arrayBuffer()) : null };
}

test('Modern messenger: # логины, аватарки, каналы и сообщества', async (t) => {
  const s = await startServer({ port: 0, host: '127.0.0.1', pgliteDir: 'memory://' });
  const base = `http://127.0.0.1:${s.port}`;
  const wsUrl = `ws://127.0.0.1:${s.port}/ws`;
  t.after(async () => { await s.stop(); });

  const anna = makeClient(base), boris = makeClient(base), vika = makeClient(base), gosha = makeClient(base);
  let annaId, borisId, vikaId, goshaId;
  let wsAnna, wsBoris, wsVika;

  await t.test('логины с #: регистрация, вход и подсказки', async () => {
    let r = await anna.call('POST', '/api/register', { username: '#anna', displayName: 'Анна', password: 'anna-password-1' });
    assert.equal(r.status, 201);
    assert.equal(r.json.user.username, 'anna', 'решётка в начале логина отбрасывается');
    annaId = r.json.user.id;
    r = await boris.call('POST', '/api/register', { username: 'boris', displayName: 'Борис', password: 'boris-password-1' });
    assert.equal(r.status, 201); borisId = r.json.user.id;
    r = await vika.call('POST', '/api/register', { username: 'vika', displayName: 'Вика', password: 'vika-password-1' });
    assert.equal(r.status, 201); vikaId = r.json.user.id;
    r = await gosha.call('POST', '/api/register', { username: 'gosha', displayName: 'Гоша', password: 'gosha-password-1' });
    assert.equal(r.status, 201); goshaId = r.json.user.id;
    r = await anna.call('POST', '/api/register', { username: 'ab', displayName: 'А', password: 'password123' });
    assert.equal(r.status, 400);
    assert.match(r.json.error.message, /#логин/);
    const tmp = makeClient(base);
    r = await tmp.call('POST', '/api/login', { username: '#anna', password: 'anna-password-1' });
    assert.equal(r.status, 200); assert.equal(r.json.user.username, 'anna');
    r = await tmp.call('POST', '/api/login', { username: 'anna', password: 'anna-password-1' });
    assert.equal(r.status, 200);
    r = await boris.call('GET', '/api/search?q=' + encodeURIComponent('#anna'));
    assert.equal(r.status, 200);
    assert.ok(r.json.users.some((u) => u.username === 'anna'), 'поиск по #anna находит пользователя');
    wsAnna = await connectWS(wsUrl, anna.cookie);
    wsBoris = await connectWS(wsUrl, boris.cookie);
    wsVika = await connectWS(wsUrl, vika.cookie);
    await waitFor(() => wsBoris.inbox.some((m) => m.type === 'hello'));
  });

  await t.test('аватарки профиля: загрузка, раздача, проверки, замена и удаление', async () => {
    let r = await upload(anna, base, '/api/me/avatar', Buffer.from('not an image at all'), 'image/png');
    assert.equal(r.status, 415); assert.equal(r.json.error.code, 'bad_image');
    r = await upload(anna, base, '/api/me/avatar', Buffer.alloc(0), 'image/png');
    assert.equal(r.status, 400);
    const big = Buffer.alloc(520 * 1024); PNG.copy(big);
    r = await upload(anna, base, '/api/me/avatar', big, 'image/png');
    assert.equal(r.status, 413); assert.equal(r.json.error.code, 'too_large');
    r = await anna.call('POST', '/api/me/avatar', { json: 'object' });
    assert.equal(r.status, 400, 'JSON вместо картинки отклоняется');
    // успешная загрузка
    r = await upload(anna, base, '/api/me/avatar', PNG, 'image/png');
    assert.equal(r.status, 201);
    const url1 = r.json.user.avatarUrl;
    assert.match(url1, /^\/api\/avatars\/\d+$/);
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'profile:update' && m.user.id === annaId && m.user.avatarUrl === url1)), 'Борис получил новый аватар Анны по WS');
    // раздача только авторизованным
    let bin = await getBinary(base, url1, '');
    assert.equal(bin.status, 401);
    bin = await getBinary(base, url1, boris.cookie);
    assert.equal(bin.status, 200); assert.match(bin.type, /image\/png/); assert.deepEqual(bin.buf, PNG);
    r = await boris.call('GET', '/api/users');
    assert.equal(r.json.users.find((u) => u.id === annaId).avatarUrl, url1, 'аватар виден в списке людей');
    r = await anna.call('GET', '/api/me');
    assert.equal(r.json.user.avatarUrl, url1);
    // замена: старый файл удаляется
    r = await upload(anna, base, '/api/me/avatar', JPG, 'image/jpeg');
    assert.equal(r.status, 201);
    const url2 = r.json.user.avatarUrl;
    assert.notEqual(url2, url1); assert.match(url2, /^\/api\/avatars\/\d+$/);
    bin = await getBinary(base, url1, boris.cookie);
    assert.equal(bin.status, 404, 'старая аватарка удалена после замены');
    bin = await getBinary(base, url2, boris.cookie);
    assert.equal(bin.status, 200); assert.match(bin.type, /image\/jpeg/); assert.deepEqual(bin.buf, JPG);
    // удаление
    r = await anna.call('DELETE', '/api/me/avatar');
    assert.equal(r.status, 200); assert.equal(r.json.user.avatarUrl, null);
    bin = await getBinary(base, url2, boris.cookie);
    assert.equal(bin.status, 404);
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'profile:update' && m.user.id === annaId && m.user.avatarUrl === null)), 'Борис узнал об удалении аватара');
    // вернём Анне аватар для проверок ниже
    r = await upload(anna, base, '/api/me/avatar', PNG, 'image/png');
    assert.equal(r.status, 201);
  });

  let directId, groupId;
  await t.test('аватарки чатов: только группы, только участники', async () => {
    let r = await anna.call('POST', '/api/chats/direct', { userId: borisId });
    assert.equal(r.status, 201); directId = r.json.chat.id;
    r = await upload(anna, base, `/api/chats/${directId}/avatar`, PNG, 'image/png');
    assert.equal(r.status, 400); assert.equal(r.json.error.code, 'not_group_avatar');
    r = await anna.call('POST', '/api/chats/group', { title: 'Дизайн', memberIds: [borisId] });
    assert.equal(r.status, 201); groupId = r.json.chat.id;
    await waitFor(() => wsBoris.inbox.some((m) => m.type === 'chat:new' && m.chat.id === groupId));
    r = await upload(vika, base, `/api/chats/${groupId}/avatar`, PNG, 'image/png');
    assert.equal(r.status, 404, 'посторонний не может менять фото группы');
    r = await upload(anna, base, `/api/chats/${groupId}/avatar`, PNG, 'image/png');
    assert.equal(r.status, 201);
    const chatUrl1 = r.json.chat.avatarUrl;
    assert.match(chatUrl1, /^\/api\/avatars\/\d+$/);
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'chat:update' && m.chat.id === groupId && m.chat.avatarUrl === chatUrl1)), 'участник получил chat:update с новым фото');
    r = await boris.call('GET', '/api/chats');
    assert.equal(r.json.chats.find((c) => c.id === groupId).avatarUrl, chatUrl1);
    r = await anna.call('GET', `/api/chats/${groupId}/messages`); assert.equal(r.status, 200);
    // смена фото Борисом (тоже участник) и удаление
    r = await upload(boris, base, `/api/chats/${groupId}/avatar`, JPG, 'image/jpeg');
    assert.equal(r.status, 201);
    const chatUrl2 = r.json.chat.avatarUrl;
    assert.notEqual(chatUrl2, chatUrl1);
    let bin = await getBinary(base, chatUrl1, anna.cookie);
    assert.equal(bin.status, 404, 'старое фото группы удалено');
    r = await anna.call('DELETE', `/api/chats/${groupId}/avatar`);
    assert.equal(r.status, 200); assert.equal(r.json.chat.avatarUrl, null);
  });

  let channelId;
  await t.test('каналы: создание, подписка, публикации только владельцем, непрочитанные', async () => {
    let r = await anna.call('POST', '/api/channels', { title: '   ', description: 'x' });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'title');
    r = await anna.call('POST', '/api/channels', { title: 'Новости', description: 'я'.repeat(301) });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'description');
    r = await anna.call('POST', '/api/channels', { title: 'Новости проекта', description: 'Главные обновления', color: '#0050ef' });
    assert.equal(r.status, 201);
    const ch = r.json.channel;
    channelId = ch.id;
    assert.equal(ch.title, 'Новости проекта'); assert.equal(ch.color, '#0050EF');
    assert.equal(ch.isOwner, true); assert.equal(ch.subscribed, true); assert.equal(ch.subscribersCount, 1);
    assert.equal(ch.owner.username, 'anna');
    r = await boris.call('GET', '/api/channels');
    assert.equal(r.status, 200);
    const seen = r.json.channels.find((c) => c.id === channelId);
    assert.equal(seen.subscribed, false); assert.equal(seen.unread, 0); assert.equal(seen.canPost, false);
    r = await boris.call('GET', '/api/channels?q=' + encodeURIComponent('новости'));
    assert.ok(r.json.channels.some((c) => c.id === channelId));
    r = await boris.call('GET', '/api/channels?q=несуществующее');
    assert.equal(r.json.channels.length, 0);
    // публиковать может только владелец
    r = await boris.call('POST', `/api/channels/${channelId}/messages`, { text: 'Я не владелец' });
    assert.equal(r.status, 403); assert.equal(r.json.error.code, 'forbidden');
    // подписка
    r = await boris.call('POST', `/api/channels/${channelId}/subscribe`);
    assert.equal(r.status, 200); assert.equal(r.json.channel.subscribed, true); assert.equal(r.json.channel.subscribersCount, 2);
    // валидация поста
    r = await anna.call('POST', `/api/channels/${channelId}/messages`, { text: '   ' });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'text');
    r = await anna.call('POST', `/api/channels/${channelId}/messages`, { text: 'x'.repeat(4001) });
    assert.equal(r.status, 400);
    // первый пост
    r = await anna.call('POST', `/api/channels/${channelId}/messages`, { text: 'Первый пост в канале' });
    assert.equal(r.status, 201);
    const firstId = r.json.message.id;
    assert.equal(r.json.message.sender.displayName, 'Анна');
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'channel:message' && m.channelId === channelId && m.message.id === firstId)), 'подписчик получил пост по WS');
    const evt = wsBoris.inbox.find((m) => m.type === 'channel:message' && m.message.id === firstId);
    assert.equal(evt.channel.unread, 1);
    r = await boris.call('GET', '/api/channels');
    assert.equal(r.json.channels.find((c) => c.id === channelId).unread, 1);
    r = await anna.call('GET', '/api/channels');
    assert.equal(r.json.channels.find((c) => c.id === channelId).unread, 0, 'свой пост не считается непрочитанным');
    // чтение и пагинация
    for (const text of ['Второй пост', 'Третий пост', 'Четвёртый пост']) {
      r = await anna.call('POST', `/api/channels/${channelId}/messages`, { text });
      assert.equal(r.status, 201);
    }
    r = await boris.call('GET', `/api/channels/${channelId}/messages?limit=2`);
    assert.equal(r.status, 200); assert.equal(r.json.messages.length, 2); assert.equal(r.json.hasMore, true);
    assert.deepEqual(r.json.messages.map((m) => m.text), ['Третий пост', 'Четвёртый пост']);
    const thirdId = r.json.messages[0].id, fourthId = r.json.messages[1].id;
    r = await boris.call('GET', `/api/channels/${channelId}/messages?before=${thirdId}&limit=50`);
    assert.deepEqual(r.json.messages.map((m) => m.text), ['Первый пост в канале', 'Второй пост']);
    // отметить прочитанным до четвёртого поста
    r = await boris.call('POST', `/api/channels/${channelId}/read`, { messageId: thirdId });
    assert.equal(r.status, 200); assert.equal(r.json.lastReadMessageId, thirdId);
    assert.equal(r.json.channel.unread, 1, 'один пост остался непрочитанным');
    r = await anna.call('POST', `/api/channels/${channelId}/messages`, { text: 'Пятый пост' });
    r = await boris.call('GET', '/api/channels');
    assert.equal(r.json.channels.find((c) => c.id === channelId).unread, 2);
    // посторонний может читать, но не может отмечать прочитанным без подписки
    r = await vika.call('GET', `/api/channels/${channelId}/messages`);
    assert.equal(r.status, 200); assert.equal(r.json.messages.length, 5);
    r = await vika.call('POST', `/api/channels/${channelId}/read`, {});
    assert.equal(r.status, 409); assert.equal(r.json.error.code, 'not_subscribed');
    // поиск по каналам и постам
    r = await anna.call('GET', '/api/search?q=' + encodeURIComponent('Новости'));
    assert.ok(r.json.channels.some((c) => c.id === channelId));
    r = await anna.call('GET', '/api/search?q=' + encodeURIComponent('Первый пост'));
    assert.ok(r.json.channelMessages.some((m) => m.text === 'Первый пост в канале' && m.channelId === channelId));
  });

  await t.test('каналы: аватар, отписка, удаление и события', async () => {
    let r = await upload(boris, base, `/api/channels/${channelId}/avatar`, PNG, 'image/png');
    assert.equal(r.status, 403, 'аватар канала меняет только владелец');
    r = await upload(anna, base, `/api/channels/${channelId}/avatar`, PNG, 'image/png');
    assert.equal(r.status, 201);
    const chUrl = r.json.channel.avatarUrl;
    assert.match(chUrl, /^\/api\/avatars\/\d+$/);
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'channel:update' && m.channel.id === channelId && m.channel.avatarUrl === chUrl)), 'подписчик получил channel:update с аватаром');
    let bin = await getBinary(base, chUrl, boris.cookie);
    assert.equal(bin.status, 200); assert.deepEqual(bin.buf, PNG);
    r = await anna.call('POST', `/api/channels/${channelId}/unsubscribe`);
    assert.equal(r.status, 400); assert.equal(r.json.error.code, 'owner_cannot_leave');
    r = await boris.call('POST', `/api/channels/${channelId}/unsubscribe`);
    assert.equal(r.status, 200); assert.equal(r.json.channel.subscribed, false); assert.equal(r.json.channel.unread, 0);
    r = await boris.call('POST', `/api/channels/${channelId}/read`, {});
    assert.equal(r.status, 409);
    r = await boris.call('DELETE', `/api/channels/${channelId}`);
    assert.equal(r.status, 403);
    // Борис снова подписывается, чтобы проверить событие удаления
    r = await boris.call('POST', `/api/channels/${channelId}/subscribe`);
    assert.equal(r.status, 200);
    const before = wsBoris.inbox.length;
    r = await anna.call('DELETE', `/api/channels/${channelId}`);
    assert.equal(r.status, 200); assert.equal(r.json.ok, true);
    assert.ok(await waitFor(() => wsBoris.inbox.slice(before).some((m) => m.type === 'channel:removed' && m.channelId === channelId)), 'подписчик получил channel:removed');
    r = await boris.call('GET', `/api/channels/${channelId}`);
    assert.equal(r.status, 404);
    r = await boris.call('GET', `/api/channels/${channelId}/messages`);
    assert.equal(r.status, 404);
    bin = await getBinary(base, chUrl, anna.cookie);
    assert.equal(bin.status, 404, 'аватар удалённого канала удалён');
  });

  let communityId;
  await t.test('сообщества: создание, общий чат, видимость для не-участника', async () => {
    let r = await anna.call('POST', '/api/communities', { title: '', memberIds: [borisId] });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'title');
    r = await anna.call('POST', '/api/communities', { title: 'Сообщество', description: 'я'.repeat(301) });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'description');
    r = await anna.call('POST', '/api/communities', { title: 'Сообщество', memberIds: [borisId, 999999] });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'memberIds');
    r = await anna.call('POST', '/api/communities', { title: 'Команда мечты', description: 'Наши проекты', color: '#6a00ff', memberIds: [borisId] });
    assert.equal(r.status, 201);
    const com = r.json.community;
    communityId = com.id;
    assert.equal(com.title, 'Команда мечты'); assert.equal(com.color, '#6A00FF');
    assert.equal(com.isOwner, true); assert.equal(com.isMember, true); assert.equal(com.myRole, 'owner');
    assert.equal(com.membersCount, 2); assert.equal(com.chatsCount, 1);
    assert.equal(com.chats.length, 1); assert.equal(com.chats[0].title, 'Общий чат');
    assert.ok(Array.isArray(com.members) && com.members.length === 2);
    const commonChatId = r.json.chatId;
    assert.equal(com.chats[0].id, commonChatId);
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'chat:new' && m.chat.id === commonChatId)), 'Борис получил общий чат сообщества');
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'community:update' && m.community.id === communityId)), 'Борис получил community:update');
    r = await boris.call('GET', '/api/chats');
    const bc = r.json.chats.find((c) => c.id === commonChatId);
    assert.ok(bc, 'общий чат в списке Бориса');
    assert.equal(bc.communityId, communityId); assert.equal(bc.communityTitle, 'Команда мечты');
    assert.equal(bc.communityId && bc.isOwner, false, 'Борис не владелец чата сообщества');
    r = await boris.call('POST', `/api/chats/${commonChatId}/messages`, { text: 'Всем привет в сообществе!' });
    assert.equal(r.status, 201);
    // Вика не участник: видит карточку, но не участников и не чаты
    r = await vika.call('GET', '/api/communities');
    assert.equal(r.status, 200);
    const vikaSees = r.json.communities.find((c) => c.id === communityId);
    assert.ok(vikaSees); assert.equal(vikaSees.isMember, false); assert.equal(vikaSees.chats.length, 0);
    r = await vika.call('GET', `/api/communities/${communityId}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.community.isMember, false);
    assert.equal(r.json.community.members, undefined, 'список участников скрыт от не-участников');
    assert.equal(r.json.community.chats.length, 0);
    r = await vika.call('POST', `/api/communities/${communityId}/chats`, { title: 'Чужой чат' });
    assert.equal(r.status, 403);
    r = await vika.call('POST', `/api/communities/${communityId}/members`, { userIds: [goshaId] });
    assert.equal(r.status, 403);
    r = await vika.call('DELETE', `/api/communities/${communityId}`);
    assert.equal(r.status, 403);
    r = await upload(vika, base, `/api/communities/${communityId}/avatar`, PNG, 'image/png');
    assert.equal(r.status, 403);
    r = await anna.call('GET', '/api/search?q=' + encodeURIComponent('мечты'));
    assert.ok(r.json.communities.some((c) => c.id === communityId));
  });

  await t.test('сообщества: вступление, новые чаты, добавление участников, выход и удаление', async () => {
    // Вика вступает сама
    const beforeVika = wsVika.inbox.length;
    let r = await vika.call('POST', `/api/communities/${communityId}/join`);
    assert.equal(r.status, 200);
    assert.equal(r.json.community.isMember, true); assert.equal(r.json.community.membersCount, 3);
    assert.ok(await waitFor(() => wsVika.inbox.slice(beforeVika).some((m) => m.type === 'chat:new' && m.chat.communityId === communityId)), 'Вика получила общий чат сообщества');
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'community:update' && m.community.id === communityId && m.community.membersCount === 3)), 'Борис видит, что участников стало трое');
    r = await vika.call('GET', '/api/chats');
    assert.ok(r.json.chats.some((c) => c.id === communityId * 0 + r.json.chats.find((x) => x.communityId === communityId)?.id), 'у Вики появился чат сообщества');
    r = await vika.call('POST', `/api/chats/${(await anna.call('GET', '/api/communities/' + communityId)).json.community.chats[0].id}/messages`, { text: 'Привет от Вики' });
    assert.equal(r.status, 201);
    // владелец добавляет Гошу
    r = await anna.call('POST', `/api/communities/${communityId}/members`, { userIds: [] });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'userIds');
    r = await anna.call('POST', `/api/communities/${communityId}/members`, { userIds: [999999] });
    assert.equal(r.status, 400);
    r = await anna.call('POST', `/api/communities/${communityId}/members`, { userIds: [goshaId, borisId] });
    assert.equal(r.status, 200); assert.equal(r.json.added, 1, 'Борис уже участник — добавлен только Гоша');
    assert.equal(r.json.community.membersCount, 4);
    r = await gosha.call('GET', '/api/chats');
    assert.ok(r.json.chats.some((c) => c.communityId === communityId), 'у Гоши появился общий чат сообщества');
    // владелец создаёт ещё один чат сообщества
    r = await anna.call('POST', `/api/communities/${communityId}/chats`, { title: '' });
    assert.equal(r.status, 400); assert.equal(r.json.error.field, 'title');
    r = await anna.call('POST', `/api/communities/${communityId}/chats`, { title: 'Новости' });
    assert.equal(r.status, 201);
    const newsChatId = r.json.chat.id;
    assert.equal(r.json.chat.communityId, communityId); assert.equal(r.json.chat.title, 'Новости');
    assert.equal(r.json.chat.members.length, 4, 'в новом чате все участники сообщества');
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'chat:new' && m.chat.id === newsChatId && m.chat.communityId === communityId)), 'участники получили новый чат сообщества по WS');
    r = await gosha.call('POST', `/api/chats/${newsChatId}/messages`, { text: 'Новости от Гоши' });
    assert.equal(r.status, 201);
    // аватар сообщества
    r = await upload(anna, base, `/api/communities/${communityId}/avatar`, PNG, 'image/png');
    assert.equal(r.status, 201);
    const comUrl = r.json.community.avatarUrl;
    assert.match(comUrl, /^\/api\/avatars\/\d+$/);
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'community:update' && m.community.id === communityId && m.community.avatarUrl === comUrl)), 'участник получил community:update с аватаром');
    // владелец не может выйти; Вика выходит сама
    r = await anna.call('POST', `/api/communities/${communityId}/leave`);
    assert.equal(r.status, 400); assert.equal(r.json.error.code, 'owner_cannot_leave');
    const beforeLeave = wsVika.inbox.length;
    r = await vika.call('POST', `/api/communities/${communityId}/leave`);
    assert.equal(r.status, 200);
    assert.ok(await waitFor(() => wsVika.inbox.slice(beforeLeave).some((m) => m.type === 'community:removed' && m.communityId === communityId)), 'Вика получила community:removed');
    assert.ok(wsVika.inbox.slice(beforeLeave).some((m) => m.type === 'chat:removed'), 'чаты сообщества исчезли у Вики');
    r = await vika.call('GET', '/api/chats');
    assert.ok(!r.json.chats.some((c) => c.communityId === communityId), 'у Вики не осталось чатов сообщества');
    r = await vika.call('GET', `/api/chats/${newsChatId}/messages`);
    assert.equal(r.status, 404, 'вышедшая участница больше не видит чат сообщества');
    r = await anna.call('GET', `/api/communities/${communityId}`);
    assert.equal(r.json.community.membersCount, 3);
    // удаление сообщества владельцем: чаты остаются как обычные группы
    r = await boris.call('DELETE', `/api/communities/${communityId}`);
    assert.equal(r.status, 403);
    const beforeDelete = wsBoris.inbox.length;
    r = await anna.call('DELETE', `/api/communities/${communityId}`);
    assert.equal(r.status, 200); assert.equal(r.json.ok, true);
    assert.ok(await waitFor(() => wsBoris.inbox.slice(beforeDelete).some((m) => m.type === 'community:removed' && m.communityId === communityId)), 'участник получил community:removed');
    r = await anna.call('GET', `/api/communities/${communityId}`);
    assert.equal(r.status, 404);
    r = await boris.call('GET', '/api/chats');
    const remain = r.json.chats.find((c) => c.id === newsChatId);
    assert.ok(remain, 'чат «Новости» остался после удаления сообщества');
    assert.equal(remain.communityId, null); assert.equal(remain.communityTitle, null);
    const common = r.json.chats.find((c) => c.title === 'Общий чат');
    assert.ok(common, 'общий чат сообщества тоже остался обычной группой');
    assert.equal(common.communityId, null);
    assert.equal(common.members.length, 3, 'в общем чате остались трое: Анна, Борис и Гоша');
    let bin = await getBinary(base, comUrl, anna.cookie);
    assert.equal(bin.status, 404, 'аватар удалённого сообщества удалён');
  });
});
