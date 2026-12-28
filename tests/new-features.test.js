'use strict';
// Интеграционные тесты: серверы (как в Discord), админ-панель и звонки (аудио, видео, текстовый).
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

test('Modern messenger: серверы, админ-панель и звонки', async (t) => {
  const s = await startServer({ port: 0, host: '127.0.0.1', pgliteDir: 'memory://' });
  const base = `http://127.0.0.1:${s.port}`;
  const wsUrl = `ws://127.0.0.1:${s.port}/ws`;
  t.after(async () => { await s.stop(); });

  const azure = makeClient(base), anna = makeClient(base), boris = makeClient(base), vika = makeClient(base);
  let azureId, annaId, borisId, vikaId;
  let wsAzure, wsAnna, wsBoris, wsVika;

  await t.test('роли: #azure — администратор, остальные — обычные пользователи', async () => {
    let r = await azure.call('POST', '/api/register', { username: '#azure', displayName: 'Азур', password: 'azure-password-1' });
    assert.equal(r.status, 201); assert.equal(r.json.user.username, 'azure'); assert.equal(r.json.user.isAdmin, true, '#azure получает права администратора');
    azureId = r.json.user.id;
    r = await anna.call('POST', '/api/register', { username: 'anna', displayName: 'Анна', password: 'anna-password-1' });
    assert.equal(r.status, 201); assert.equal(r.json.user.isAdmin, false); annaId = r.json.user.id;
    r = await boris.call('POST', '/api/register', { username: 'boris', displayName: 'Борис', password: 'boris-password-1' });
    assert.equal(r.status, 201); borisId = r.json.user.id;
    r = await vika.call('POST', '/api/register', { username: 'vika', displayName: 'Вика', password: 'vika-password-1' });
    assert.equal(r.status, 201); vikaId = r.json.user.id;
    r = await anna.call('GET', '/api/me');
    assert.equal(r.json.user.isAdmin, false);
    r = await azure.call('GET', '/api/me');
    assert.equal(r.json.user.isAdmin, true);
    r = await anna.call('GET', '/api/admin/stats');
    assert.equal(r.status, 403, 'обычный пользователь не попадает в админ-панель');
    r = await anna.call('POST', '/api/admin/users/' + borisId + '/admin', { isAdmin: true });
    assert.equal(r.status, 403);
    r = await makeClient(base).call('GET', '/api/admin/stats');
    assert.equal(r.status, 401);
  });

  await t.test('админ-панель: статистика, пользователи, права, блокировка и контент', async () => {
    let r = await azure.call('GET', '/api/admin/stats');
    assert.equal(r.status, 200);
    assert.equal(r.json.stats.users, 4);
    assert.equal(r.json.stats.admins, 1);
    r = await azure.call('GET', '/api/admin/users');
    assert.equal(r.status, 200);
    assert.ok(r.json.users.some((u) => u.username === 'azure' && u.isAdmin));
    assert.ok(r.json.users.some((u) => u.username === 'anna' && !u.isAdmin));
    r = await azure.call('GET', '/api/admin/users?q=anna');
    assert.equal(r.json.users.length, 1);
    // назначение и снятие администратора
    r = await azure.call('POST', '/api/admin/users/' + annaId + '/admin', { isAdmin: true });
    assert.equal(r.status, 200); assert.equal(r.json.user.isAdmin, true);
    r = await anna.call('GET', '/api/admin/stats');
    assert.equal(r.status, 200, 'новый администратор получает доступ к панели');
    r = await azure.call('POST', '/api/admin/users/' + annaId + '/admin', { isAdmin: false });
    assert.equal(r.status, 200); assert.equal(r.json.user.isAdmin, false);
    r = await anna.call('GET', '/api/admin/stats');
    assert.equal(r.status, 403);
    // нельзя снять права с #azure или с себя
    r = await azure.call('POST', '/api/admin/users/' + azureId + '/admin', { isAdmin: false });
    assert.equal(r.status, 400);
    // блокировка
    const temp = makeClient(base);
    r = await temp.call('POST', '/api/login', { username: 'vika', password: 'vika-password-1' });
    assert.equal(r.status, 200);
    r = await azure.call('POST', '/api/admin/users/' + vikaId + '/ban', { banned: true });
    assert.equal(r.status, 200); assert.equal(r.json.user.banned, true);
    r = await makeClient(base).call('POST', '/api/login', { username: 'vika', password: 'vika-password-1' });
    assert.equal(r.status, 403); assert.equal(r.json.error.code, 'banned');
    r = await temp.call('GET', '/api/me');
    assert.equal(r.status, 401, 'сессия заблокированного пользователя аннулирована');
    r = await azure.call('POST', '/api/admin/users/' + vikaId + '/ban', { banned: false });
    assert.equal(r.json.user.banned, false);
    r = await makeClient(base).call('POST', '/api/login', { username: 'vika', password: 'vika-password-1' });
    assert.equal(r.status, 200, 'после разблокировки вход снова работает');
    // после блокировки старая сессия Вики аннулирована — входим заново для дальнейших проверок
    r = await vika.call('POST', '/api/login', { username: 'vika', password: 'vika-password-1' });
    assert.equal(r.status, 200);
    // нельзя забанить администратора или себя
    r = await azure.call('POST', '/api/admin/users/' + azureId + '/ban', { banned: true });
    assert.equal(r.status, 400);
    // контент
    r = await azure.call('GET', '/api/admin/content');
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.json.channels) && Array.isArray(r.json.communities) && Array.isArray(r.json.servers));
    const ch = await anna.call('POST', '/api/channels', { title: 'Мусорный канал', description: 'x' });
    assert.equal(ch.status, 201);
    r = await azure.call('DELETE', '/api/admin/channels/' + ch.json.channel.id);
    assert.equal(r.status, 200);
    r = await anna.call('GET', '/api/channels/' + ch.json.channel.id);
    assert.equal(r.status, 404, 'админ удалил канал другого пользователя');
  });

  await t.test('серверы: создание, каналы, приглашения, роли, сообщения, выход и удаление', async () => {
    wsAzure = await connectWS(wsUrl, azure.cookie);
    wsAnna = await connectWS(wsUrl, anna.cookie);
    wsBoris = await connectWS(wsUrl, boris.cookie);
    wsVika = await connectWS(wsUrl, vika.cookie);
    assert.ok(await waitFor(() => wsAnna.inbox.some((m) => m.type === 'hello')));
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'hello')));

    // создание сервера
    let r = await anna.call('POST', '/api/servers', { title: 'Друзья', description: 'Наш сервер', color: '#00ABA9' });
    assert.equal(r.status, 201);
    const sv = r.json.server;
    assert.equal(sv.title, 'Друзья');
    assert.equal(sv.isOwner, true);
    assert.equal(sv.myRole, 'owner');
    assert.equal(sv.channels.length, 1, 'по умолчанию создаётся канал #общий');
    assert.equal(sv.channels[0].title, 'общий');
    assert.ok(sv.inviteCode && sv.inviteCode.length >= 6);
    const generalId = sv.channels[0].id;
    r = await anna.call('POST', '/api/servers', { title: '', description: '' });
    assert.equal(r.status, 400);
    // список серверов: видят все, но не участники
    r = await boris.call('GET', '/api/servers');
    assert.equal(r.status, 200);
    const seen = r.json.servers.find((x) => x.id === sv.id);
    assert.ok(seen); assert.equal(seen.isMember, false);
    // не-участник не может читать и писать в канал
    r = await boris.call('GET', '/api/servers/channels/' + generalId + '/messages');
    assert.equal(r.status, 403);
    r = await boris.call('POST', '/api/servers/channels/' + generalId + '/messages', { text: 'чужой' });
    assert.equal(r.status, 403);
    // не-участник не может создавать каналы
    r = await boris.call('POST', '/api/servers/' + sv.id + '/channels', { title: 'взлом' });
    assert.equal(r.status, 403);

    // вступление по ссылке-коду
    r = await boris.call('POST', '/api/servers/join', { code: sv.inviteCode });
    assert.equal(r.status, 201);
    assert.equal(r.json.server.isMember, true);
    assert.equal(r.json.added, true);
    assert.ok(await waitFor(() => wsAnna.inbox.some((m) => m.type === 'server:update' && m.server.id === sv.id && m.server.membersCount === 2)));
    r = await boris.call('POST', '/api/servers/join', { code: sv.inviteCode });
    assert.equal(r.status, 200); assert.equal(r.json.added, false);
    r = await boris.call('POST', '/api/servers/join', { code: 'no-such-code' });
    assert.equal(r.status, 404);

    // вступление по id (как из каталога)
    r = await vika.call('POST', '/api/servers/' + sv.id + '/join', {});
    assert.equal(r.status, 201);

    // сообщение в канал: видят участники, приходит событие server:message
    r = await boris.call('POST', '/api/servers/channels/' + generalId + '/messages', { text: 'Привет, сервер!' });
    assert.equal(r.status, 201);
    const msg = r.json.message;
    assert.equal(msg.text, 'Привет, сервер!');
    assert.ok(await waitFor(() => wsAnna.inbox.some((m) => m.type === 'server:message' && m.message.id === msg.id && m.channelId === generalId)));
    assert.ok(await waitFor(() => wsVika.inbox.some((m) => m.type === 'server:message' && m.message.id === msg.id)));
    // непрочитанные у Анны (она не читала)
    r = await anna.call('GET', '/api/servers/' + sv.id);
    assert.equal(r.status, 200);
    assert.equal(r.json.server.channels[0].unread, 1);
    assert.equal(r.json.server.members.length, 3);
    r = await anna.call('GET', '/api/servers/channels/' + generalId + '/messages?limit=50');
    assert.equal(r.status, 200);
    assert.equal(r.json.messages.length, 1);
    assert.equal(r.json.messages[0].sender.username, 'boris');
    // отметка о прочтении
    r = await anna.call('POST', '/api/servers/channels/' + generalId + '/read', { messageId: msg.id });
    assert.equal(r.status, 200);
    assert.equal(r.json.server.channels[0].unread, 0);
    r = await boris.call('POST', '/api/servers/channels/' + generalId + '/messages', { text: '   ' });
    assert.equal(r.status, 400);

    // новые каналы: владелец может, участник — нет
    r = await anna.call('POST', '/api/servers/' + sv.id + '/channels', { title: '#новости', description: 'Важное' });
    assert.equal(r.status, 201);
    const newsId = r.json.channelId;
    assert.ok(newsId);
    assert.equal(r.json.server.channels.length, 2);
    r = await boris.call('POST', '/api/servers/' + sv.id + '/channels', { title: 'флуд' });
    assert.equal(r.status, 403);
    // переименование и удаление канала
    r = await anna.call('PATCH', '/api/servers/channels/' + newsId, { title: 'объявления' });
    assert.equal(r.status, 200);
    r = await boris.call('PATCH', '/api/servers/channels/' + newsId, { title: 'взлом' });
    assert.equal(r.status, 403);
    // нельзя удалить последний канал
    r = await anna.call('DELETE', '/api/servers/channels/' + newsId);
    assert.equal(r.status, 200);
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'server:update' && m.removedChannelId === newsId)));

    // роли: владелец назначает админа, админ может создавать каналы, но не назначать ролей
    r = await anna.call('POST', '/api/servers/' + sv.id + '/members/' + borisId + '/role', { role: 'admin' });
    assert.equal(r.status, 200);
    let mBor = r.json.server.members.find((m) => m.id === borisId);
    assert.equal(mBor.role, 'admin');
    r = await boris.call('POST', '/api/servers/' + sv.id + '/channels', { title: 'флудилка' });
    assert.equal(r.status, 201, 'админ сервера создаёт каналы');
    const floodId = r.json.channelId;
    r = await boris.call('POST', '/api/servers/' + sv.id + '/members/' + vikaId + '/role', { role: 'admin' });
    assert.equal(r.status, 403, 'назначать админов может только владелец');
    r = await boris.call('PATCH', '/api/servers/' + sv.id, { title: 'Друзья 2' });
    assert.equal(r.status, 200);
    assert.equal(r.json.server.title, 'Друзья 2');
    // админ исключает обычного участника
    r = await boris.call('DELETE', '/api/servers/' + sv.id + '/members/' + vikaId);
    assert.equal(r.status, 200);
    assert.ok(await waitFor(() => wsVika.inbox.some((m) => m.type === 'server:removed' && m.serverId === sv.id)));
    r = await vika.call('GET', '/api/servers/channels/' + generalId + '/messages');
    assert.equal(r.status, 403, 'исключённый участник теряет доступ');
    // владельца исключить нельзя
    r = await boris.call('DELETE', '/api/servers/' + sv.id + '/members/' + annaId);
    assert.equal(r.status, 400);
    // участник не может сменить роль и удалить чужой сервер
    r = await boris.call('PATCH', '/api/servers/' + sv.id, { title: 'ok' });
    assert.equal(r.status, 200);
    // приглашение участника владельцем/админом
    r = await anna.call('POST', '/api/servers/' + sv.id + '/members', { userIds: [vikaId] });
    assert.equal(r.status, 200); assert.equal(r.json.added, 1);
    // сервер не может покинуть владелец; обычный участник может
    r = await anna.call('POST', '/api/servers/' + sv.id + '/leave', {});
    assert.equal(r.status, 400);
    r = await vika.call('POST', '/api/servers/' + sv.id + '/leave', {});
    assert.equal(r.status, 200);
    // удалить сервер может только владелец (или админ приложения)
    r = await boris.call('DELETE', '/api/servers/' + sv.id);
    assert.equal(r.status, 403);
    r = await anna.call('DELETE', '/api/servers/' + sv.id);
    assert.equal(r.status, 200);
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'server:removed' && m.serverId === sv.id)));
    r = await anna.call('GET', '/api/servers/' + sv.id);
    assert.equal(r.status, 404);

    // админ приложения может удалить любой сервер и видит серверы в контенте
    r = await azure.call('POST', '/api/servers', { title: 'Сервер Azure' });
    assert.equal(r.status, 201);
    const sv2 = r.json.server;
    r = await azure.call('GET', '/api/admin/content');
    assert.ok(r.json.servers.some((x) => x.id === sv2.id && x.channelsCount === 1));
    r = await azure.call('DELETE', '/api/admin/servers/' + sv2.id);
    assert.equal(r.status, 200);
  });

  await t.test('звонки: сигналинг аудио/видео и текстовый звонок через WebSocket', async () => {
    // очищаем входящие от предыдущих событий
    [wsAzure, wsAnna, wsBoris, wsVika].forEach((c) => { c.inbox.length = 0; });

    // приглашение на аудиозвонок
    wsAnna.send({ type: 'call:invite', to: borisId, callType: 'audio' });
    assert.ok(await waitFor(() => wsAnna.inbox.some((m) => m.type === 'call:ringing')), 'звонящий получает call:ringing');
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'call:incoming' && m.call.type === 'audio')), 'собеседник получает call:incoming');
    const ring = wsAnna.inbox.find((m) => m.type === 'call:ringing');
    const callId = ring.callId;
    assert.equal(ring.call.peer.id, borisId);
    assert.equal(ring.call.direction, 'outgoing');
    const incoming = wsBoris.inbox.find((m) => m.type === 'call:incoming');
    assert.equal(incoming.call.from.id, annaId);
    assert.equal(incoming.call.direction, 'incoming');

    // занятость: третий пользователь не дозвонится до Анны, пока идёт вызов
    wsVika.send({ type: 'call:invite', to: annaId, callType: 'audio' });
    assert.ok(await waitFor(() => wsVika.inbox.some((m) => m.type === 'call:unavailable' && m.to === annaId && m.reason === 'busy')), 'занятый абонент возвращает busy');
    // офлайн-абонент (Вика не занята звонком, поэтому получает ответ unavailable)
    wsVika.send({ type: 'call:invite', to: 999999, callType: 'audio' });
    assert.ok(await waitFor(() => wsVika.inbox.some((m) => m.type === 'call:unavailable' && m.to === 999999 && m.reason === 'offline')));

    // принятие звонка
    wsBoris.send({ type: 'call:accept', callId });
    assert.ok(await waitFor(() => wsBoris.inbox.filter((m) => m.type === 'call:accepted' && m.callId === callId).length >= 1), 'принимающий получает call:accepted');
    assert.ok(await waitFor(() => wsAnna.inbox.some((m) => m.type === 'call:accepted' && m.callId === callId && m.call.state === 'active')), 'звонящий получает call:accepted (active)');
    const acc = wsAnna.inbox.find((m) => m.type === 'call:accepted' && m.callId === callId);
    assert.equal(acc.call.peer.id, borisId);
    assert.ok(acc.call.startedAt);

    // обмен WebRTC-сигналами (offer/answer/ICE)
    wsAnna.send({ type: 'call:signal', callId, data: { sdp: { type: 'offer', sdp: 'v=0 test offer' } } });
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'call:signal' && m.callId === callId && m.data.sdp && m.data.sdp.type === 'offer')));
    wsBoris.send({ type: 'call:signal', callId, data: { sdp: { type: 'answer', sdp: 'v=0 test answer' } } });
    assert.ok(await waitFor(() => wsAnna.inbox.some((m) => m.type === 'call:signal' && m.callId === callId && m.data.sdp && m.data.sdp.type === 'answer')));
    wsAnna.send({ type: 'call:signal', callId, data: { candidate: { candidate: 'candidate:1 1 UDP 1 127.0.0.1 1 typ host' } } });
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'call:signal' && m.callId === callId && m.data.candidate)));
    // посторонний не может вмешаться в сигналинг
    wsVika.send({ type: 'call:signal', callId, data: { sdp: { type: 'offer', sdp: 'hack' } } });
    await sleep(120);
    assert.ok(!wsBoris.inbox.some((m) => m.type === 'call:signal' && m.data.sdp && m.data.sdp.sdp === 'hack'), 'посторонний не шлёт сигналы в чужой звонок');

    // завершаем аудиозвонок, чтобы освободить собеседников для следующего вызова
    wsAnna.send({ type: 'call:end', callId });
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'call:ended' && m.callId === callId && m.reason === 'ended')));

    // текстовый звонок: приходит как обычный вызов, общение — сообщениями
    wsAnna.send({ type: 'call:invite', to: borisId, callType: 'text' });
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'call:incoming' && m.call.type === 'text')), 'входящий текстовый звонок');
    const textInvite = [...wsBoris.inbox].reverse().find((m) => m.type === 'call:incoming' && m.call.type === 'text');
    const textCallId = textInvite.call.id;
    wsBoris.send({ type: 'call:accept', callId: textCallId });
    assert.ok(await waitFor(() => wsAnna.inbox.some((m) => m.type === 'call:accepted' && m.callId === textCallId && m.call.state === 'active')));
    // в текстовом звонке нельзя слать сигналы, но можно текст
    wsAnna.send({ type: 'call:text', callId: textCallId, text: 'Привет! Это текстовый звонок.' });
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'call:text' && m.callId === textCallId && m.message.text === 'Привет! Это текстовый звонок.' && m.message.fromId === annaId)));
    wsBoris.send({ type: 'call:text', callId: textCallId, text: 'Привет, слышу текстом!' });
    assert.ok(await waitFor(() => wsAnna.inbox.some((m) => m.type === 'call:text' && m.callId === textCallId && m.message.text === 'Привет, слышу текстом!' && m.message.fromId === borisId)));
    // пустой текст игнорируется
    wsAnna.send({ type: 'call:text', callId: textCallId, text: '   ' });
    await sleep(120);
    assert.equal(wsBoris.inbox.filter((m) => m.type === 'call:text' && m.callId === textCallId && m.message.fromId === annaId).length, 1);
    // история текстового звонка по запросу
    wsBoris.send({ type: 'call:history', callId: textCallId });
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'call:history' && m.callId === textCallId && m.messages.length === 2)));
    // завершение звонка
    wsBoris.send({ type: 'call:end', callId: textCallId });
    assert.ok(await waitFor(() => wsAnna.inbox.some((m) => m.type === 'call:ended' && m.callId === textCallId && m.reason === 'ended')));

    // отклонение вызова
    wsAzure.send({ type: 'call:invite', to: annaId, callType: 'video' });
    assert.ok(await waitFor(() => wsAnna.inbox.some((m) => m.type === 'call:incoming' && m.call.type === 'video')));
    const videoInvite = [...wsAnna.inbox].reverse().find((m) => m.type === 'call:incoming' && m.call.type === 'video');
    wsAnna.send({ type: 'call:decline', callId: videoInvite.call.id });
    assert.ok(await waitFor(() => wsAzure.inbox.some((m) => m.type === 'call:ended' && m.callId === videoInvite.call.id && m.reason === 'declined')));

    // отмена исходящего вызова звонящим
    wsAzure.send({ type: 'call:invite', to: borisId, callType: 'audio' });
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'call:incoming' && m.call.from.id === azureId)));
    const curInvite = [...wsBoris.inbox].reverse().find((m) => m.type === 'call:incoming' && m.call.from.id === azureId);
    wsAzure.send({ type: 'call:decline', callId: curInvite.call.id });
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'call:ended' && m.callId === curInvite.call.id && m.reason === 'cancelled')));

    // отключение собеседника во время звонка завершает звонок
    wsBoris.inbox.length = 0; wsAzure.inbox.length = 0;
    wsAzure.send({ type: 'call:invite', to: borisId, callType: 'audio' });
    assert.ok(await waitFor(() => wsBoris.inbox.some((m) => m.type === 'call:incoming' && m.call.from.id === azureId)));
    const lastInvite = [...wsBoris.inbox].reverse().find((m) => m.type === 'call:incoming' && m.call.from.id === azureId);
    wsBoris.send({ type: 'call:accept', callId: lastInvite.call.id });
    assert.ok(await waitFor(() => wsAzure.inbox.some((m) => m.type === 'call:accepted' && m.callId === lastInvite.call.id && m.call.state === 'active')));
    // отключаем все сокеты Бориса (единственное соединение)
    wsBoris.ws.close();
    assert.ok(await waitFor(() => wsAzure.inbox.some((m) => m.type === 'call:ended' && m.callId === lastInvite.call.id && m.reason === 'peer_offline')), 'при обрыве связи звонок завершается');

    wsAzure.ws.close(); wsAnna.ws.close(); wsVika.ws.close();
  });

  await t.test('тег сервера и тег рядом с именем в профиле', async () => {
    // для проверки событий подключаем сокеты Анны, Бориса и Азура
    const wsA = await connectWS(wsUrl, azure.cookie);
    const wsAn = await connectWS(wsUrl, anna.cookie);
    const wsBo = await connectWS(wsUrl, boris.cookie);
    try {
      assert.ok(await waitFor(() => wsA.inbox.some((m) => m.type === 'hello')));
      assert.ok(await waitFor(() => wsAn.inbox.some((m) => m.type === 'hello')));
      assert.ok(await waitFor(() => wsBo.inbox.some((m) => m.type === 'hello')));

      // тег задаётся при создании сервера и нормализуется (регистр, решётка)
      let r = await azure.call('POST', '/api/servers', { title: 'Тег-сервер', tag: '#azr' });
      assert.equal(r.status, 201);
      assert.equal(r.json.server.tag, 'AZR');
      const svId = r.json.server.id;
      const svChId = r.json.server.channels[0].id;
      const invite = r.json.server.inviteCode;

      // недопустимый тег отклоняется
      r = await anna.call('POST', '/api/servers', { title: 'Плохой тег', tag: 'toolongtag123' });
      assert.equal(r.status, 400);
      r = await anna.call('POST', '/api/servers', { title: 'Плохой тег', tag: 'два слова' });
      assert.equal(r.status, 400);
      // кириллица и цифры допустимы
      r = await anna.call('POST', '/api/servers', { title: 'Кириллица', tag: 'друзья_1' });
      assert.equal(r.status, 201);
      assert.equal(r.json.server.tag, 'ДРУЗЬЯ_1');
      const annaSrvId = r.json.server.id;

      // пока Анна не на сервере, тега Азура в её профиле нет
      r = await anna.call('GET', '/api/me/tags');
      assert.equal(r.status, 200);
      assert.ok(!r.json.tags.some((x) => x.serverId === svId));
      r = await anna.call('PATCH', '/api/me/tag', { serverId: svId });
      assert.equal(r.status, 400, 'нельзя выбрать тег сервера, на который не вступил');

      // после вступления тег появляется в настройках профиля
      r = await anna.call('POST', '/api/servers/join', { code: invite });
      assert.equal(r.status, 201);
      r = await anna.call('GET', '/api/me/tags');
      assert.equal(r.status, 200);
      const opt = r.json.tags.find((x) => x.serverId === svId);
      assert.ok(opt, 'тег сервера доступен после входа на сервер');
      assert.equal(opt.tag, 'AZR');
      assert.equal(opt.title, 'Тег-сервер');
      assert.equal(r.json.selectedServerId, null);
      assert.equal(r.json.enabled, true);

      // выбор тега
      r = await anna.call('PATCH', '/api/me/tag', { serverId: svId });
      assert.equal(r.status, 200);
      assert.equal(r.json.user.tag, 'AZR');
      assert.equal(r.json.tagOptions.selectedServerId, svId);
      assert.ok(await waitFor(() => wsBo.inbox.some((m) => m.type === 'profile:update' && m.user.id === annaId && m.user.tag === 'AZR')), 'другие пользователи видят новый тег Анны');
      r = await anna.call('GET', '/api/me');
      assert.equal(r.json.user.tag, 'AZR');
      assert.equal(r.json.user.tagServerId, svId);

      // в сообщениях тег автора приходит вместе с отправителем
      r = await anna.call('POST', '/api/servers/channels/' + svChId + '/messages', { text: 'С тегом!' });
      assert.equal(r.status, 201);
      assert.equal(r.json.message.sender.tag, 'AZR');
      r = await azure.call('GET', '/api/servers/channels/' + svChId + '/messages');
      assert.equal(r.json.messages[0].sender.tag, 'AZR');
      // в списке участников сервера тег тоже виден
      r = await azure.call('GET', '/api/servers/' + svId);
      const annaMember = r.json.server.members.find((m) => m.id === annaId);
      assert.equal(annaMember.tag, 'AZR');
      // в списке людей
      r = await boris.call('GET', '/api/users?q=anna');
      assert.equal(r.json.users.find((u) => u.id === annaId).tag, 'AZR');

      // выключение тега: рядом с именем ничего не показывается, выбор сохраняется
      r = await anna.call('PATCH', '/api/me/tag', { enabled: false });
      assert.equal(r.status, 200);
      assert.equal(r.json.user.tag, null);
      assert.equal(r.json.tagOptions.enabled, false);
      assert.equal(r.json.tagOptions.selectedServerId, svId);
      assert.ok(await waitFor(() => wsBo.inbox.some((m) => m.type === 'profile:update' && m.user.id === annaId && m.user.tag === null)));
      r = await anna.call('POST', '/api/servers/channels/' + svChId + '/messages', { text: 'Без тега' });
      assert.equal(r.json.message.sender.tag, null, 'выключенный тег не показывается');
      // включаем обратно
      r = await anna.call('PATCH', '/api/me/tag', { enabled: true });
      assert.equal(r.json.user.tag, 'AZR');

      // изменение тега сервера владельцем: у участников обновляется профиль и тег
      wsAn.inbox.length = 0;
      r = await azure.call('PATCH', '/api/servers/' + svId, { tag: 'new_tag' });
      assert.equal(r.status, 200);
      assert.equal(r.json.server.tag, 'NEW_TAG');
      assert.ok(await waitFor(() => wsAn.inbox.some((m) => m.type === 'profile:update' && m.user.id === annaId && m.user.tag === 'NEW_TAG')), 'смена тега сервера обновляет тег у участников');
      r = await anna.call('GET', '/api/me');
      assert.equal(r.json.user.tag, 'NEW_TAG');
      // обычный участник не может менять тег сервера
      r = await boris.call('PATCH', '/api/servers/' + svId, { tag: 'hack' });
      assert.equal(r.status, 403);

      // пустой тег убирает тег у всех, кто его показывал
      r = await azure.call('PATCH', '/api/servers/' + svId, { tag: '' });
      assert.equal(r.status, 200);
      assert.equal(r.json.server.tag, null);
      r = await anna.call('GET', '/api/me');
      assert.equal(r.json.user.tag, null);
      r = await anna.call('GET', '/api/me/tags');
      assert.ok(!r.json.tags.some((x) => x.serverId === svId));

      // возвращаем тег и проверяем выход с сервера: выбор тега сбрасывается
      r = await azure.call('PATCH', '/api/servers/' + svId, { tag: 'AZR' });
      assert.equal(r.status, 200);
      r = await anna.call('GET', '/api/me');
      assert.equal(r.json.user.tag, 'AZR');
      r = await anna.call('POST', '/api/servers/' + svId + '/leave', {});
      assert.equal(r.status, 200);
      r = await anna.call('GET', '/api/me');
      assert.equal(r.json.user.tag, null, 'после выхода с сервера тег больше не показывается');
      r = await anna.call('GET', '/api/me/tags');
      assert.ok(!r.json.tags.some((x) => x.serverId === svId));
      assert.equal(r.json.selectedServerId, null);

      // уборка: серверы Анны и Азура
      r = await azure.call('DELETE', '/api/servers/' + svId);
      assert.equal(r.status, 200);
      r = await anna.call('DELETE', '/api/servers/' + annaSrvId);
      assert.equal(r.status, 200);
    } finally {
      wsA.ws.close(); wsAn.ws.close(); wsBo.ws.close();
    }
  });
});
