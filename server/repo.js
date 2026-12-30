'use strict';
// Доступ к данным: пользователи, чаты, сообщения, каналы, сообщества, серверы, аватарки, поиск.

const crypto = require('node:crypto');

const COLORS = ['#1BA1E2', '#00ABA9', '#008A00', '#60A917', '#A4C400', '#0050EF', '#6A00FF', '#AA00FF', '#F472D0', '#D80073', '#A20025', '#E51400', '#FA6800', '#F0A30A', '#E3C800', '#825A2C', '#6D8764', '#647687', '#76608A', '#87794E'];
const USERNAME_SRC = '[a-z0-9_]{3,20}';
// Логины, которые всегда получают права администратора приложения.
const ADMIN_LOGINS = ['azure'];

function iso(v) { return v instanceof Date ? v.toISOString() : new Date(v).toISOString(); }
function escapeLike(s) { return String(s).toLowerCase().replace(/[\\%_]/g, '\\$&'); }
function normUsername(u) { return String(u || '').trim().toLowerCase().replace(/^[#@]+/, ''); }
function avatarUrl(id) { return id ? '/api/avatars/' + id : null; }
function colorForId(id) { return COLORS[id % COLORS.length]; }

function createRepo(db) {
  let isOnline = () => false;

  // SQL-фрагмент: отображаемый тег пользователя (из выбранного сервера, если показ включён и он всё ещё участник).
  function tagSql(alias) {
    return '(case when ' + alias + '.tag_enabled then (select s.tag from servers s join server_members sm on sm.server_id = s.id and sm.user_id = ' + alias + '.id where s.id = ' + alias + '.tag_server_id and s.tag is not null) else null end)';
  }

  function toUser(row) {
    return {
      id: row.id, username: row.username, displayName: row.display_name, color: row.color,
      avatarUrl: avatarUrl(row.avatar_id), isAdmin: !!row.is_admin,
      tag: row.user_tag || null,
      tagServerId: row.tag_server_id ?? null,
      tagEnabled: row.tag_enabled !== undefined ? !!row.tag_enabled : true,
      hiddenFromPeople: !!row.hidden_from_people,
      isBot: !!row.is_bot,
      createdAt: iso(row.created_at), lastSeenAt: iso(row.last_seen_at)
    };
  }

  // Метаданные вложения хранятся на сервере строкой JSON; сам файл — локально у отправителя.
  function parseAttachment(v) {
    if (!v) return null;
    if (typeof v === 'object') return v;
    try {
      const a = JSON.parse(String(v));
      return a && typeof a === 'object' && !Array.isArray(a) ? a : null;
    } catch (_) { return null; }
  }

  function parseButtons(v) {
    if (!v) return [];
    if (Array.isArray(v)) return v.filter((b) => b && typeof b === 'object' && b.text);
    try {
      const list = JSON.parse(String(v));
      return Array.isArray(list) ? list.filter((b) => b && typeof b === 'object' && b.text) : [];
    } catch (_) { return []; }
  }

  function parseStoredScenario(v) {
    if (!v) return null;
    if (typeof v === 'object') return v;
    try {
      const s = JSON.parse(String(v));
      return s && typeof s === 'object' && !Array.isArray(s) ? s : null;
    } catch (_) { return null; }
  }

  function toMessage(row) {
    return {
      id: row.id, chatId: row.chat_id ?? null, senderId: row.sender_id, text: row.text, createdAt: iso(row.created_at),
      attachment: parseAttachment(row.attachment),
      buttons: parseButtons(row.buttons),
      sender: { id: row.sender_id, displayName: row.sender_name, username: row.sender_username, color: row.sender_color, avatarUrl: avatarUrl(row.sender_avatar_id), tag: row.sender_tag || null, isBot: !!row.sender_is_bot }
    };
  }

  /* ---------- Пользователи ---------- */
  async function createUser({ username, usernameLc, displayName, passwordHash }) {
    const isAdmin = ADMIN_LOGINS.includes(String(usernameLc || '').toLowerCase());
    return db.tx(async (q) => {
      const ins = await q.query(
        'insert into users (username, username_lc, display_name, password_hash, is_admin) values ($1, $2, $3, $4, $5) returning id::int as id',
        [username, usernameLc, displayName, passwordHash, isAdmin]);
      const id = ins.rows[0].id;
      const upd = await q.query(
        'update users set color = $2 where id = $1 returning id::int as id, username, display_name, color, avatar_id::int as avatar_id, is_admin, created_at, last_seen_at',
        [id, COLORS[id % COLORS.length]]);
      return upd.rows[0];
    });
  }

  async function findByUsername(usernameLc) {
    const r = await db.query(
      'select u.id::int as id, u.username, u.display_name, u.color, u.avatar_id::int as avatar_id, u.is_admin, u.banned_at, u.tag_server_id::int as tag_server_id, u.tag_enabled, u.hidden_from_people, u.is_bot, ' + tagSql('u') + ' as user_tag, u.password_hash, u.created_at, u.last_seen_at from users u where u.username_lc = $1',
      [usernameLc]);
    return r.rows[0] || null;
  }

  async function getUserById(id) {
    const r = await db.query('select u.id::int as id, u.username, u.display_name, u.color, u.avatar_id::int as avatar_id, u.is_admin, u.banned_at, u.tag_server_id::int as tag_server_id, u.tag_enabled, u.hidden_from_people, u.is_bot, ' + tagSql('u') + ' as user_tag, u.created_at, u.last_seen_at from users u where u.id = $1', [id]);
    return r.rows[0] || null;
  }

  async function existingUserIds(ids) {
    if (!ids.length) return [];
    const r = await db.query('select id::int as id from users where id = any($1::int[]) and banned_at is null', [ids]);
    return r.rows.map((x) => x.id);
  }

  async function countUsers() {
    const r = await db.query('select count(*)::int as n from users where banned_at is null and not hidden_from_people and not is_bot');
    return r.rows[0].n;
  }

  async function updateProfile(userId, patch) {
    const sets = [];
    const params = [userId];
    if (patch.displayName !== undefined) { params.push(patch.displayName); sets.push('display_name = $' + params.length); }
    if (patch.color !== undefined) { params.push(patch.color); sets.push('color = $' + params.length); }
    if (patch.avatarId !== undefined) { params.push(patch.avatarId); sets.push('avatar_id = $' + params.length); }
    if (patch.hiddenFromPeople !== undefined) { params.push(!!patch.hiddenFromPeople); sets.push('hidden_from_people = $' + params.length); }
    if (!sets.length) return getUserById(userId);
    await db.query('update users set ' + sets.join(', ') + ' where id = $1', params);
    return getUserById(userId);
  }

  async function listUsers(meId, search) {
    const needle = normUsername(search).replace(/\s+/g, ' ');
    const pattern = '%' + escapeLike(needle) + '%';
    const r = await db.query(
      `select u.id::int as id, u.username, u.display_name, u.color, u.avatar_id::int as avatar_id, u.is_admin, u.hidden_from_people, ` + tagSql('u') + ` as user_tag, u.created_at, u.last_seen_at,
              (select cm.chat_id::int from chat_members cm
                 join chats c on c.id = cm.chat_id and c.kind = 'direct'
                 join chat_members mine on mine.chat_id = cm.chat_id and mine.user_id = $1
                where cm.user_id = u.id limit 1) as direct_chat_id
         from users u
        where u.id <> $1 and u.banned_at is null and not u.hidden_from_people and not u.is_bot and (u.username_lc like $2 or lower(u.display_name) like $2)
        order by (u.username_lc = $3) desc, u.username_lc
        limit 60`,
      [meId, pattern, needle]);
    return r.rows.map((row) => Object.assign(toUser(row), { online: !!isOnline(row.id), directChatId: row.direct_chat_id ?? null }));
  }

  /* ---------- Аватарки ---------- */
  async function createAvatar(mime, data) {
    const ins = await db.query('insert into avatars (mime, data, size) values ($1, $2, $3) returning id::int as id', [mime, data, data.length]);
    return ins.rows[0].id;
  }

  async function getAvatar(id) {
    const r = await db.query('select id::int as id, mime, data, size, created_at from avatars where id = $1', [id]);
    const row = r.rows[0];
    if (!row) return null;
    let data = row.data;
    if (typeof data === 'string') data = Buffer.from(data.replace(/^\\x/, ''), 'hex'); // на случай hex-формата
    return { id: row.id, mime: row.mime, data: Buffer.isBuffer(data) ? data : Buffer.from(data), size: row.size, createdAt: iso(row.created_at) };
  }

  async function deleteAvatarIfUnused(id) {
    if (!id) return;
    const used = await db.query(
      `select (select count(*) from users where avatar_id = $1)
            + (select count(*) from channels where avatar_id = $1)
            + (select count(*) from communities where avatar_id = $1)
            + (select count(*) from chats where avatar_id = $1) as n`, [id]);
    if (Number(used.rows[0].n) === 0) await db.query('delete from avatars where id = $1', [id]);
  }

  async function cleanupOrphanAvatars() {
    try { await db.query('delete from avatars a where not exists (select 1 from users u where u.avatar_id = a.id) and not exists (select 1 from channels c where c.avatar_id = a.id) and not exists (select 1 from communities m where m.avatar_id = a.id) and not exists (select 1 from chats ch where ch.avatar_id = a.id) and a.created_at < now() - interval \'1 day\''); }
    catch (err) { console.error('[repo] очистка аватарок:', err.message); }
  }

  /* ---------- Чаты ---------- */
  async function isMember(exec, chatId, userId) {
    const r = await exec.query('select 1 from chat_members where chat_id = $1 and user_id = $2', [chatId, userId]);
    return r.rows.length > 0;
  }

  async function memberIds(chatId, exec) {
    const r = await (exec || db).query('select user_id::int as user_id from chat_members where chat_id = $1 order by joined_at, user_id', [chatId]);
    return r.rows.map((x) => x.user_id);
  }

  async function chatMembers(exec, chatIds) {
    if (!chatIds.length) return [];
    const r = await exec.query(
      `select cm.chat_id::int as chat_id, cm.user_id::int as user_id, cm.last_read_message_id::int as last_read,
              u.username, u.display_name, u.color, u.avatar_id::int as avatar_id, u.last_seen_at, u.is_bot, ` + tagSql('u') + ` as user_tag
         from chat_members cm join users u on u.id = cm.user_id
        where cm.chat_id = any($1::int[])
        order by cm.joined_at, u.id`, [chatIds]);
    return r.rows;
  }

  function serializeChat(row, memberRows, myId) {
    const members = memberRows.map((m) => ({
      id: m.user_id, username: m.username, displayName: m.display_name, color: m.color, avatarUrl: avatarUrl(m.avatar_id), lastSeenAt: iso(m.last_seen_at),
      tag: m.user_tag || null, isBot: !!m.is_bot,
      lastReadMessageId: m.last_read, online: !!isOnline(m.user_id)
    }));
    const mine = members.find((m) => m.id === myId);
    const others = members.filter((m) => m.id !== myId);
    let title, avatarColor, peer = null;
    if (row.kind === 'direct') {
      peer = others[0] || null;
      title = peer ? peer.displayName : 'Удалённый пользователь';
      avatarColor = peer ? peer.color : '#647687';
    } else {
      title = row.title || 'Группа';
      avatarColor = colorForId(row.id);
    }
    const chat = {
      id: row.id, kind: row.kind, title, avatarColor, avatarUrl: avatarUrl(row.avatar_id),
      communityId: row.community_id ?? null, communityTitle: row.community_title ?? null,
      peer: peer ? { id: peer.id, username: peer.username, displayName: peer.displayName, color: peer.color, avatarUrl: peer.avatarUrl, online: peer.online, lastSeenAt: peer.lastSeenAt, tag: peer.tag, isBot: peer.isBot } : null,
      unread: row.unread || 0,
      lastReadMessageId: mine ? mine.lastReadMessageId : 0,
      peerLastReadMessageId: row.kind === 'direct' && peer ? peer.lastReadMessageId : null,
      lastMessage: row.lm_id ? { id: row.lm_id, text: row.lm_text, attachment: parseAttachment(row.lm_attachment), senderId: row.lm_sender_id, senderName: row.lm_sender_name || '', createdAt: iso(row.lm_created_at) } : null,
      createdBy: row.created_by ?? null,
      createdAt: iso(row.created_at)
    };
    if (row.kind === 'group') {
      chat.members = members.map((m) => ({ id: m.id, username: m.username, displayName: m.displayName, color: m.color, avatarUrl: m.avatarUrl, online: m.online, tag: m.tag, isBot: !!m.isBot }));
      chat.isOwner = row.created_by === myId || (row.community_owner_id != null && row.community_owner_id === myId);
    }
    return chat;
  }

  async function loadChats(userId, onlyChatId) {
    const params = [userId];
    let extra = '';
    if (onlyChatId) { params.push(onlyChatId); extra = ' and c.id = $2'; }
    const rows = (await db.query(
      `select c.id::int as id, c.kind, c.title, c.created_by::int as created_by, c.created_at, c.community_id::int as community_id,
              c.avatar_id::int as avatar_id, cm.last_read_message_id::int as my_last_read,
              comm.title as community_title, comm.owner_id::int as community_owner_id,
              lm.id::int as lm_id, lm.text as lm_text, lm.sender_id::int as lm_sender_id, lm.attachment as lm_attachment,
              lm.created_at as lm_created_at, lu.display_name as lm_sender_name,
              (select count(*)::int as unread from messages m
                where m.chat_id = c.id and m.sender_id <> $1 and m.id > cm.last_read_message_id) as unread
         from chat_members cm
         join chats c on c.id = cm.chat_id
         left join communities comm on comm.id = c.community_id
         left join lateral (
           select m.id, m.text, m.sender_id, m.created_at, m.attachment from messages m where m.chat_id = c.id order by m.id desc limit 1
         ) lm on true
         left join users lu on lu.id = lm.sender_id
        where cm.user_id = $1${extra}
        order by coalesce(lm.id, 0) desc, c.id desc`, params)).rows;
    if (!rows.length) return [];
    const memberRows = await chatMembers(db, rows.map((r) => r.id));
    const byChat = new Map();
    memberRows.forEach((m) => { if (!byChat.has(m.chat_id)) byChat.set(m.chat_id, []); byChat.get(m.chat_id).push(m); });
    return rows.map((row) => serializeChat(row, byChat.get(row.id) || [], userId));
  }

  async function chatsForUser(userId) { return loadChats(userId, null); }
  async function chatPayloadFor(chatId, userId) { const list = await loadChats(userId, chatId); return list[0] || null; }

  async function createDirectChat(userA, userB) {
    const key = Math.min(userA, userB) + ':' + Math.max(userA, userB);
    return db.tx(async (q) => {
      const existing = await q.query('select id::int as id from chats where dm_key = $1', [key]);
      let chatId, created = false;
      if (existing.rows.length) {
        chatId = existing.rows[0].id;
      } else {
        const ins = await q.query(
          "insert into chats (kind, dm_key, created_by) values ('direct', $1, $2) on conflict (dm_key) do nothing returning id::int as id",
          [key, userA]);
        if (ins.rows.length) { chatId = ins.rows[0].id; created = true; }
        else { chatId = (await q.query('select id::int as id from chats where dm_key = $1', [key])).rows[0].id; }
      }
      await q.query('insert into chat_members (chat_id, user_id) values ($1, $2), ($1, $3) on conflict do nothing', [chatId, userA, userB]);
      return { chatId, created };
    });
  }

  async function createGroupChat(creatorId, title, memberIdsList, communityId) {
    return db.tx(async (q) => {
      const ins = await q.query("insert into chats (kind, title, created_by, community_id) values ('group', $1, $2, $3) returning id::int as id", [title, creatorId, communityId || null]);
      const chatId = ins.rows[0].id;
      const ids = Array.from(new Set([creatorId].concat(memberIdsList)));
      for (const uid of ids) {
        await q.query('insert into chat_members (chat_id, user_id) values ($1, $2) on conflict do nothing', [chatId, uid]);
      }
      return chatId;
    });
  }

  async function leaveGroup(chatId, userId) {
    return db.tx(async (q) => {
      const c = await q.query('select id::int as id, kind, community_id::int as community_id, created_by::int as created_by from chats where id = $1', [chatId]);
      if (!c.rows.length) return { ok: false, reason: 'not_found' };
      // Сначала проверяем членство, и только потом вид чата: личный чат не покидают, и чужим не раскрываем его существование.
      const mem = await q.query('select 1 from chat_members where chat_id = $1 and user_id = $2', [chatId, userId]);
      if (!mem.rows.length) return { ok: false, reason: 'not_found' };
      if (c.rows[0].kind !== 'group') return { ok: false, reason: 'not_group' };
      await q.query('delete from chat_members where chat_id = $1 and user_id = $2', [chatId, userId]);
      const left = await q.query('select count(*)::int as n from chat_members where chat_id = $1', [chatId]);
      if (left.rows[0].n === 0) await q.query('delete from chats where id = $1', [chatId]);
      return { ok: true };
    });
  }

  /* ---------- Сообщения чатов ---------- */
  const MESSAGE_SELECT =
    `select m.id::int as id, m.chat_id::int as chat_id, m.sender_id::int as sender_id, m.text, m.attachment, m.buttons, m.created_at,
            u.display_name as sender_name, u.username as sender_username, u.color as sender_color, u.avatar_id::int as sender_avatar_id, u.is_bot as sender_is_bot, ` + tagSql('u') + ` as sender_tag
       from messages m join users u on u.id = m.sender_id `;

  async function listMessages(chatId, opts) {
    opts = opts || {};
    const lim = Math.max(1, Math.min(100, Number(opts.limit) || 50));
    if (opts.around) {
      const target = await db.query('select 1 from messages where id = $1 and chat_id = $2', [opts.around, chatId]);
      if (!target.rows.length) return { messages: [], hasMore: false };
      const beforeRes = await db.query(MESSAGE_SELECT + 'where m.chat_id = $1 and m.id < $2 order by m.id desc limit 25', [chatId, opts.around]);
      const afterRes = await db.query(MESSAGE_SELECT + 'where m.chat_id = $1 and m.id >= $2 order by m.id asc limit 26', [chatId, opts.around]);
      const rows = beforeRes.rows.reverse().concat(afterRes.rows);
      return { messages: rows.map(toMessage), hasMore: false };
    }
    if (opts.after) {
      const r = await db.query(MESSAGE_SELECT + 'where m.chat_id = $1 and m.id > $2 order by m.id asc limit $3', [chatId, opts.after, lim]);
      return { messages: r.rows.map(toMessage), hasMore: false };
    }
    const params = [chatId];
    let extra = '';
    if (opts.before) { params.push(opts.before); extra = ' and m.id < $' + params.length; }
    params.push(lim + 1);
    const r = await db.query(MESSAGE_SELECT + 'where m.chat_id = $1' + extra + ' order by m.id desc limit $' + params.length, params);
    const hasMore = r.rows.length > lim;
    const rows = r.rows.slice(0, lim).reverse();
    return { messages: rows.map(toMessage), hasMore };
  }

  async function insertMessage(chatId, senderId, text, attachment, buttons) {
    const attachmentJson = attachment ? JSON.stringify(attachment) : null;
    const buttonsJson = Array.isArray(buttons) && buttons.length ? JSON.stringify(buttons) : null;
    return db.tx(async (q) => {
      const ins = await q.query(
        'insert into messages (chat_id, sender_id, text, attachment, buttons) values ($1, $2, $3, $4, $5) returning id::int as id, chat_id::int as chat_id, sender_id::int as sender_id, text, attachment, buttons, created_at',
        [chatId, senderId, text, attachmentJson, buttonsJson]);
      const row = ins.rows[0];
      await q.query(
        'update chat_members set last_read_message_id = greatest(last_read_message_id, $3) where chat_id = $1 and user_id = $2',
        [chatId, senderId, row.id]);
      const u = await q.query('select u.display_name as sender_name, u.username as sender_username, u.color as sender_color, u.avatar_id::int as sender_avatar_id, u.is_bot as sender_is_bot, ' + tagSql('u') + ' as sender_tag from users u where u.id = $1', [senderId]);
      return toMessage(Object.assign({}, row, u.rows[0]));
    });
  }

  async function markRead(chatId, userId, messageId) {
    return db.tx(async (q) => {
      const maxRes = await q.query('select coalesce(max(id), 0)::int as max_id from messages where chat_id = $1', [chatId]);
      const maxId = maxRes.rows[0].max_id;
      let target = maxId;
      if (messageId != null) target = Math.min(Math.max(0, Number(messageId) || 0), maxId);
      const upd = await q.query(
        'update chat_members set last_read_message_id = greatest(last_read_message_id, $3) where chat_id = $1 and user_id = $2 returning last_read_message_id::int as last',
        [chatId, userId, target]);
      return upd.rows[0] ? upd.rows[0].last : 0;
    });
  }

  /* ---------- Каналы ---------- */
  function channelRowToPayload(row, myId) {
    const isOwner = row.owner_id === myId;
    return {
      id: row.id, title: row.title, description: row.description || '', color: row.color, avatarUrl: avatarUrl(row.avatar_id),
      owner: { id: row.owner_id, username: row.owner_username, displayName: row.owner_name, color: row.owner_color, avatarUrl: avatarUrl(row.owner_avatar_id) },
      isOwner, subscribed: !!row.subscribed, canPost: isOwner,
      subscribersCount: row.subscribers_count || 0, unread: row.unread || 0,
      lastReadMessageId: row.my_last_read || 0,
      lastMessage: row.lm_id ? { id: row.lm_id, text: row.lm_text, attachment: parseAttachment(row.lm_attachment), senderId: row.lm_sender_id, senderName: row.lm_sender_name || '', createdAt: iso(row.lm_created_at) } : null,
      createdAt: iso(row.created_at)
    };
  }

  const CHANNEL_SELECT = `
    select c.id::int as id, c.title, c.description, c.color, c.avatar_id::int as avatar_id, c.created_at,
           u.id::int as owner_id, u.username as owner_username, u.display_name as owner_name, u.color as owner_color, u.avatar_id::int as owner_avatar_id,
           (select count(*)::int from channel_subscribers cs where cs.channel_id = c.id) as subscribers_count,
           sub.channel_id is not null as subscribed,
           coalesce(sub.last_read_message_id, 0)::int as my_last_read,
           (case when sub.channel_id is not null then
              (select count(*)::int from channel_messages m where m.channel_id = c.id and m.id > sub.last_read_message_id and m.sender_id <> $1)
            else 0 end) as unread,
           lm.id::int as lm_id, lm.text as lm_text, lm.attachment as lm_attachment, lm.sender_id::int as lm_sender_id, lm.created_at as lm_created_at, lu.display_name as lm_sender_name
      from channels c
      join users u on u.id = c.owner_id
      left join channel_subscribers sub on sub.channel_id = c.id and sub.user_id = $1
      left join lateral (select m.id, m.text, m.attachment, m.sender_id, m.created_at from channel_messages m where m.channel_id = c.id order by m.id desc limit 1) lm on true
      left join users lu on lu.id = lm.sender_id`;

  async function listChannels(viewerId, opts) {
    opts = opts || {};
    const params = [viewerId];
    let where = '';
    if (opts.mine) where = ' where sub.channel_id is not null';
    else if (opts.owned) where = ' where c.owner_id = $1';
    if (opts.q) { params.push('%' + escapeLike(opts.q) + '%'); where += (where ? ' and' : ' where') + ' (lower(c.title) like $' + params.length + ' or lower(c.description) like $' + params.length + ')'; }
    const r = await db.query(CHANNEL_SELECT + where + ' order by coalesce(lm.id, 0) desc, c.id desc limit 100', params);
    return r.rows.map((row) => channelRowToPayload(row, viewerId));
  }

  async function getChannelPayload(channelId, viewerId) {
    const r = await db.query(CHANNEL_SELECT + ' where c.id = $2', [viewerId, channelId]);
    return r.rows[0] ? channelRowToPayload(r.rows[0], viewerId) : null;
  }

  async function getChannelRow(channelId) {
    const r = await db.query('select id::int as id, title, description, color, avatar_id::int as avatar_id, owner_id::int as owner_id, created_at from channels where id = $1', [channelId]);
    return r.rows[0] || null;
  }

  async function channelSubscriberIds(channelId) {
    const r = await db.query('select user_id::int as user_id from channel_subscribers where channel_id = $1', [channelId]);
    return r.rows.map((x) => x.user_id);
  }

  async function createChannel(ownerId, { title, description, color }) {
    const ins = await db.query(
      'insert into channels (title, description, color, owner_id) values ($1, $2, $3, $4) returning id::int as id',
      [title, description || '', color, ownerId]);
    const id = ins.rows[0].id;
    await db.query('insert into channel_subscribers (channel_id, user_id) values ($1, $2) on conflict do nothing', [id, ownerId]);
    return id;
  }

  async function updateChannel(channelId, patch) {
    const sets = [];
    const params = [channelId];
    if (patch.title !== undefined) { params.push(patch.title); sets.push('title = $' + params.length); }
    if (patch.description !== undefined) { params.push(patch.description); sets.push('description = $' + params.length); }
    if (patch.color !== undefined) { params.push(patch.color); sets.push('color = $' + params.length); }
    if (patch.avatarId !== undefined) { params.push(patch.avatarId); sets.push('avatar_id = $' + params.length); }
    if (!sets.length) return;
    await db.query('update channels set ' + sets.join(', ') + ' where id = $1', params);
  }

  async function subscribeChannel(channelId, userId) {
    await db.query('insert into channel_subscribers (channel_id, user_id) values ($1, $2) on conflict do nothing', [channelId, userId]);
  }

  async function unsubscribeChannel(channelId, userId) {
    const del = await db.query('delete from channel_subscribers where channel_id = $1 and user_id = $2 returning user_id', [channelId, userId]);
    return del.rows.length > 0;
  }

  const CHANNEL_MESSAGE_SELECT =
    `select m.id::int as id, m.channel_id::int as channel_id, m.sender_id::int as sender_id, m.text, m.attachment, m.created_at,
            u.display_name as sender_name, u.username as sender_username, u.color as sender_color, u.avatar_id::int as sender_avatar_id, ` + tagSql('u') + ` as sender_tag
       from channel_messages m join users u on u.id = m.sender_id `;

  function toChannelMessage(row) {
    return toMessage(row);
  }

  async function listChannelMessages(channelId, opts) {
    opts = opts || {};
    const lim = Math.max(1, Math.min(100, Number(opts.limit) || 50));
    if (opts.after) {
      const r = await db.query(CHANNEL_MESSAGE_SELECT + 'where m.channel_id = $1 and m.id > $2 order by m.id asc limit $3', [channelId, opts.after, lim]);
      return { messages: r.rows.map(toChannelMessage), hasMore: false };
    }
    const params = [channelId];
    let extra = '';
    if (opts.before) { params.push(opts.before); extra = ' and m.id < $' + params.length; }
    params.push(lim + 1);
    const r = await db.query(CHANNEL_MESSAGE_SELECT + 'where m.channel_id = $1' + extra + ' order by m.id desc limit $' + params.length, params);
    const hasMore = r.rows.length > lim;
    return { messages: r.rows.slice(0, lim).reverse().map(toChannelMessage), hasMore };
  }

  async function insertChannelMessage(channelId, senderId, text, attachment) {
    const attachmentJson = attachment ? JSON.stringify(attachment) : null;
    return db.tx(async (q) => {
      const ins = await q.query(
        'insert into channel_messages (channel_id, sender_id, text, attachment) values ($1, $2, $3, $4) returning id::int as id, channel_id::int as channel_id, sender_id::int as sender_id, text, attachment, created_at',
        [channelId, senderId, text, attachmentJson]);
      const row = ins.rows[0];
      // Автор автоматически прочитал всё до своего поста включительно; у остальных новый пост станет непрочитанным.
      await q.query('update channel_subscribers set last_read_message_id = greatest(last_read_message_id, $3) where channel_id = $1 and user_id = $2', [channelId, senderId, row.id]);
      const u = await q.query('select u.display_name as sender_name, u.username as sender_username, u.color as sender_color, u.avatar_id::int as sender_avatar_id, ' + tagSql('u') + ' as sender_tag from users u where u.id = $1', [senderId]);
      return toChannelMessage(Object.assign({}, row, u.rows[0]));
    });
  }

  async function markChannelRead(channelId, userId, messageId) {
    return db.tx(async (q) => {
      const maxRes = await q.query('select coalesce(max(id), 0)::int as max_id from channel_messages where channel_id = $1', [channelId]);
      const maxId = maxRes.rows[0].max_id;
      let target = maxId;
      if (messageId != null) target = Math.min(Math.max(0, Number(messageId) || 0), maxId);
      const upd = await q.query(
        'update channel_subscribers set last_read_message_id = greatest(last_read_message_id, $3) where channel_id = $1 and user_id = $2 returning last_read_message_id::int as last',
        [channelId, userId, target]);
      return upd.rows[0] ? upd.rows[0].last : 0;
    });
  }

  /* ---------- Сообщества ---------- */
  function communityMemberRow(row) {
    return {
      id: row.user_id, username: row.username, displayName: row.display_name, color: row.color, avatarUrl: avatarUrl(row.avatar_id),
      tag: row.user_tag || null,
      role: row.role, online: !!isOnline(row.user_id), lastSeenAt: iso(row.last_seen_at)
    };
  }

  async function communityRole(communityId, userId) {
    const r = await db.query('select role from community_members where community_id = $1 and user_id = $2', [communityId, userId]);
    return r.rows[0] ? r.rows[0].role : null;
  }

  async function communityMemberIds(communityId, exec) {
    const r = await (exec || db).query('select user_id::int as user_id from community_members where community_id = $1', [communityId]);
    return r.rows.map((x) => x.user_id);
  }

  const COMMUNITY_SELECT = `
    select m.id::int as id, m.title, m.description, m.color, m.avatar_id::int as avatar_id, m.created_at,
           u.id::int as owner_id, u.username as owner_username, u.display_name as owner_name, u.color as owner_color, u.avatar_id::int as owner_avatar_id,
           mine.role as my_role,
           (select count(*)::int from community_members cm where cm.community_id = m.id) as members_count,
           (select count(*)::int from chats ch where ch.community_id = m.id) as chats_count
      from communities m
      join users u on u.id = m.owner_id
      left join community_members mine on mine.community_id = m.id and mine.user_id = $1`;

  async function communityRowToPayload(row, viewerId) {
    const chats = (await db.query(
      `select c.id::int as id, c.title, c.community_id::int as community_id, c.avatar_id::int as avatar_id, cm.last_read_message_id::int as my_last_read,
              (select count(*)::int from chat_members x where x.chat_id = c.id) as members_count,
              (select count(*)::int from messages msg where msg.chat_id = c.id and msg.sender_id <> $2 and msg.id > cm.last_read_message_id) as unread
         from chats c join chat_members cm on cm.chat_id = c.id and cm.user_id = $2
        where c.community_id = $1 order by c.id asc`, [row.id, viewerId])).rows.map((c) => ({
      id: c.id, title: c.title, avatarColor: colorForId(c.id), avatarUrl: avatarUrl(c.avatar_id), membersCount: c.members_count, unread: c.unread,
      isMember: true
    }));
    return {
      id: row.id, title: row.title, description: row.description || '', color: row.color, avatarUrl: avatarUrl(row.avatar_id),
      owner: { id: row.owner_id, username: row.owner_username, displayName: row.owner_name, color: row.owner_color, avatarUrl: avatarUrl(row.owner_avatar_id) },
      myRole: row.my_role || null, isOwner: row.owner_id === viewerId, isMember: !!row.my_role,
      canManage: row.owner_id === viewerId,
      membersCount: row.members_count, chatsCount: row.chats_count, chats,
      unread: chats.reduce((s, c) => s + (c.unread || 0), 0),
      createdAt: iso(row.created_at)
    };
  }

  async function listCommunities(viewerId, opts) {
    opts = opts || {};
    const params = [viewerId];
    let where = '';
    if (opts.mine) where = ' where mine.community_id is not null';
    if (opts.q) { params.push('%' + escapeLike(opts.q) + '%'); where += (where ? ' and' : ' where') + ' (lower(m.title) like $' + params.length + ' or lower(m.description) like $' + params.length + ')'; }
    const r = await db.query(COMMUNITY_SELECT + where + ' order by (mine.community_id is not null) desc, m.id desc limit 60', params);
    const out = [];
    for (const row of r.rows) out.push(await communityRowToPayload(row, viewerId));
    return out;
  }

  async function getCommunityPayload(communityId, viewerId) {
    const r = await db.query(COMMUNITY_SELECT + ' where m.id = $2', [viewerId, communityId]);
    return r.rows[0] ? communityRowToPayload(r.rows[0], viewerId) : null;
  }

  async function getCommunityRow(communityId) {
    const r = await db.query('select id::int as id, title, description, color, avatar_id::int as avatar_id, owner_id::int as owner_id, created_at from communities where id = $1', [communityId]);
    return r.rows[0] || null;
  }

  async function listCommunityMembers(communityId) {
    const r = await db.query(
      `select cm.user_id::int as user_id, cm.role, u.username, u.display_name, u.color, u.avatar_id::int as avatar_id, u.last_seen_at, ` + tagSql('u') + ` as user_tag
         from community_members cm join users u on u.id = cm.user_id
        where cm.community_id = $1 order by (cm.role = 'owner') desc, (cm.role = 'admin') desc, cm.joined_at, u.id`, [communityId]);
    return r.rows.map(communityMemberRow);
  }

  async function createCommunity(ownerId, { title, description, color }) {
    return db.tx(async (q) => {
      const ins = await q.query(
        "insert into communities (title, description, color, owner_id) values ($1, $2, $3, $4) returning id::int as id",
        [title, description || '', color, ownerId]);
      const id = ins.rows[0].id;
      await q.query("insert into community_members (community_id, user_id, role) values ($1, $2, 'owner')", [id, ownerId]);
      return id;
    });
  }

  async function updateCommunity(communityId, patch) {
    const sets = [];
    const params = [communityId];
    if (patch.title !== undefined) { params.push(patch.title); sets.push('title = $' + params.length); }
    if (patch.description !== undefined) { params.push(patch.description); sets.push('description = $' + params.length); }
    if (patch.color !== undefined) { params.push(patch.color); sets.push('color = $' + params.length); }
    if (patch.avatarId !== undefined) { params.push(patch.avatarId); sets.push('avatar_id = $' + params.length); }
    if (!sets.length) return;
    await db.query('update communities set ' + sets.join(', ') + ' where id = $1', params);
  }

  async function joinCommunity(communityId, userId) {
    await db.query("insert into community_members (community_id, user_id, role) values ($1, $2, 'member') on conflict do nothing", [communityId, userId]);
  }

  async function removeCommunityMember(communityId, userId) {
    return db.tx(async (q) => {
      const del = await q.query("delete from community_members where community_id = $1 and user_id = $2 and role <> 'owner' returning user_id", [communityId, userId]);
      if (!del.rows.length) return false;
      // Вышедший участник выходит и из всех чатов сообщества; сами чаты остаются.
      await q.query('delete from chat_members cm using chats ch where cm.chat_id = ch.id and ch.community_id = $1 and cm.user_id = $2', [communityId, userId]);
      return true;
    });
  }

  async function createCommunityChat(communityId, creatorId, title, memberIdsList) {
    return db.tx(async (q) => {
      const ins = await q.query("insert into chats (kind, title, created_by, community_id) values ('group', $1, $2, $3) returning id::int as id", [title, creatorId, communityId]);
      const chatId = ins.rows[0].id;
      const ids = Array.from(new Set([creatorId].concat(memberIdsList || [])));
      for (const uid of ids) await q.query('insert into chat_members (chat_id, user_id) values ($1, $2) on conflict do nothing', [chatId, uid]);
      return chatId;
    });
  }

  async function addCommunityChatMember(chatId, communityId, userId, adderId) {
    return db.tx(async (q) => {
      const c = await q.query('select id::int as id, community_id::int as community_id, created_by::int as created_by, kind from chats where id = $1', [chatId]);
      if (!c.rows.length || c.rows[0].kind !== 'group' || c.rows[0].community_id !== communityId) return { ok: false, reason: 'not_found' };
      const mem = await q.query('insert into chat_members (chat_id, user_id) values ($1, $2) on conflict do nothing returning user_id', [chatId, userId]);
      return { ok: true, added: mem.rows.length > 0, created_by: c.rows[0].created_by };
    });
  }

  async function removeCommunityChat(chatId, communityId) {
    const del = await db.query('delete from chats where id = $1 and community_id = $2 returning id', [chatId, communityId]);
    return del.rows.length > 0;
  }

  /* ---------- Серверы (как в Discord) ---------- */
  function serverMemberRow(row) {
    return {
      id: row.user_id, username: row.username, displayName: row.display_name, color: row.color, avatarUrl: avatarUrl(row.avatar_id),
      tag: row.user_tag || null,
      role: row.role, online: !!isOnline(row.user_id), lastSeenAt: iso(row.last_seen_at)
    };
  }

  async function serverRole(serverId, userId) {
    const r = await db.query('select role from server_members where server_id = $1 and user_id = $2', [serverId, userId]);
    return r.rows[0] ? r.rows[0].role : null;
  }

  async function serverMemberIds(serverId, exec) {
    const r = await (exec || db).query('select user_id::int as user_id from server_members where server_id = $1', [serverId]);
    return r.rows.map((x) => x.user_id);
  }

  async function listServerMembers(serverId) {
    const r = await db.query(
      `select sm.user_id::int as user_id, sm.role, u.username, u.display_name, u.color, u.avatar_id::int as avatar_id, u.last_seen_at, ` + tagSql('u') + ` as user_tag
         from server_members sm join users u on u.id = sm.user_id
        where sm.server_id = $1
        order by (sm.role = 'owner') desc, (sm.role = 'admin') desc, sm.joined_at, u.id`, [serverId]);
    return r.rows.map(serverMemberRow);
  }

  const SERVER_SELECT = `
    select s.id::int as id, s.title, s.description, s.color, s.tag, s.invite_code, s.created_at,
           u.id::int as owner_id, u.username as owner_username, u.display_name as owner_name, u.color as owner_color, u.avatar_id::int as owner_avatar_id,
           mine.role as my_role,
           (select count(*)::int from server_members sm where sm.server_id = s.id) as members_count
      from servers s
      join users u on u.id = s.owner_id
      left join server_members mine on mine.server_id = s.id and mine.user_id = $1`;

  async function serverRowToPayload(row, viewerId) {
    const chRows = (await db.query(
      `select ch.id::int as id, ch.title, ch.description, ch.position,
              (select count(*)::int from server_messages m where m.channel_id = ch.id) as messages_count,
              lm.id::int as lm_id, lm.text as lm_text, lm.sender_id::int as lm_sender_id, lm.created_at as lm_created_at, lu.display_name as lm_sender_name,
              coalesce(sr.last_read_message_id, 0)::int as last_read_message_id,
              (case when mine.user_id is not null then
                 (select count(*)::int from server_messages m where m.channel_id = ch.id and m.sender_id <> $2 and m.id > coalesce(sr.last_read_message_id, 0))
               else 0 end) as unread
         from server_channels ch
         left join server_reads sr on sr.channel_id = ch.id and sr.user_id = $2
         left join server_members mine on mine.server_id = ch.server_id and mine.user_id = $2
         left join lateral (select m.id, m.text, m.sender_id, m.created_at from server_messages m where m.channel_id = ch.id order by m.id desc limit 1) lm on true
         left join users lu on lu.id = lm.sender_id
        where ch.server_id = $1
        order by ch.position asc, ch.id asc`, [row.id, viewerId])).rows;
    const channels = chRows.map((c) => ({
      id: c.id, title: c.title, description: c.description || '', position: c.position, messagesCount: c.messages_count,
      lastReadMessageId: c.last_read_message_id, unread: c.unread || 0,
      lastMessage: c.lm_id ? { id: c.lm_id, text: c.lm_text, senderId: c.lm_sender_id, senderName: c.lm_sender_name || '', createdAt: iso(c.lm_created_at) } : null
    }));
    const myRole = row.my_role || null;
    return {
      id: row.id, title: row.title, description: row.description || '', color: row.color, tag: row.tag || null, inviteCode: row.invite_code,
      owner: { id: row.owner_id, username: row.owner_username, displayName: row.owner_name, color: row.owner_color, avatarUrl: avatarUrl(row.owner_avatar_id) },
      myRole, isMember: !!myRole, isOwner: row.owner_id === viewerId,
      canManage: row.owner_id === viewerId || myRole === 'admin',
      membersCount: row.members_count, channelsCount: channels.length, channels,
      unread: channels.reduce((sum, c) => sum + (c.unread || 0), 0),
      createdAt: iso(row.created_at)
    };
  }

  async function listServers(viewerId, opts) {
    opts = opts || {};
    const params = [viewerId];
    let where = '';
    if (opts.q) { params.push('%' + escapeLike(opts.q) + '%'); where = ' where (lower(s.title) like $' + params.length + ' or lower(s.description) like $' + params.length + ')'; }
    const r = await db.query(SERVER_SELECT + where + ' order by (mine.server_id is not null) desc, s.id desc limit 60', params);
    const out = [];
    for (const row of r.rows) out.push(await serverRowToPayload(row, viewerId));
    return out;
  }

  async function getServerPayload(serverId, viewerId) {
    const r = await db.query(SERVER_SELECT + ' where s.id = $2', [viewerId, serverId]);
    return r.rows[0] ? serverRowToPayload(r.rows[0], viewerId) : null;
  }

  async function getServerRow(serverId) {
    const r = await db.query('select id::int as id, title, description, color, tag, owner_id::int as owner_id, invite_code, created_at from servers where id = $1', [serverId]);
    return r.rows[0] || null;
  }

  async function findServerByInvite(code) {
    const r = await db.query('select id::int as id, title, description, color, tag, owner_id::int as owner_id, invite_code, created_at from servers where invite_code = $1', [code]);
    return r.rows[0] || null;
  }

  async function getServerChannelRow(channelId) {
    const r = await db.query(
      `select ch.id::int as id, ch.server_id::int as server_id, ch.title, ch.description, ch.position, ch.created_at
         from server_channels ch where ch.id = $1`, [channelId]);
    return r.rows[0] || null;
  }

  async function createServer(ownerId, { title, description, color, tag }) {
    return db.tx(async (q) => {
      let code = null;
      for (let i = 0; i < 6 && !code; i++) {
        const candidate = crypto.randomBytes(6).toString('base64url');
        const ex = await q.query('select 1 from servers where invite_code = $1', [candidate]);
        if (!ex.rows.length) code = candidate;
      }
      if (!code) code = crypto.randomBytes(10).toString('hex');
      const ins = await q.query(
        'insert into servers (title, description, color, owner_id, invite_code, tag) values ($1, $2, $3, $4, $5, $6) returning id::int as id',
        [title, description || '', color, ownerId, code, tag || null]);
      const id = ins.rows[0].id;
      await q.query("insert into server_members (server_id, user_id, role) values ($1, $2, 'owner')", [id, ownerId]);
      await q.query("insert into server_channels (server_id, title, description, position) values ($1, $2, $3, 0)", [id, 'общий', 'Основной канал сервера']);
      return id;
    });
  }

  async function updateServer(serverId, patch) {
    const sets = [];
    const params = [serverId];
    if (patch.title !== undefined) { params.push(patch.title); sets.push('title = $' + params.length); }
    if (patch.description !== undefined) { params.push(patch.description); sets.push('description = $' + params.length); }
    if (patch.color !== undefined) { params.push(patch.color); sets.push('color = $' + params.length); }
    if (patch.tag !== undefined) { params.push(patch.tag || null); sets.push('tag = $' + params.length); }
    if (!sets.length) return;
    await db.query('update servers set ' + sets.join(', ') + ' where id = $1', params);
  }

  async function joinServer(serverId, userId) {
    const ins = await db.query("insert into server_members (server_id, user_id, role) values ($1, $2, 'member') on conflict do nothing returning user_id", [serverId, userId]);
    return ins.rows.length > 0;
  }

  async function removeServerMember(serverId, userId) {
    const del = await db.query("delete from server_members where server_id = $1 and user_id = $2 and role <> 'owner' returning user_id", [serverId, userId]);
    if (del.rows.length) {
      // Участник больше не на сервере — его тег этого сервера снимается.
      await db.query('update users set tag_server_id = null where id = $1 and tag_server_id = $2', [userId, serverId]);
    }
    return del.rows.length > 0;
  }

  async function setServerMemberRole(serverId, userId, role) {
    const upd = await db.query("update server_members set role = $3 where server_id = $1 and user_id = $2 and role <> 'owner' returning user_id", [serverId, userId, role]);
    return upd.rows.length > 0;
  }

  async function createServerChannel(serverId, { title, description }) {
    return db.tx(async (q) => {
      const pos = await q.query('select coalesce(max(position), -1) + 1 as p from server_channels where server_id = $1', [serverId]);
      const ins = await q.query(
        'insert into server_channels (server_id, title, description, position) values ($1, $2, $3, $4) returning id::int as id',
        [serverId, title, description || '', pos.rows[0].p]);
      return ins.rows[0].id;
    });
  }

  async function updateServerChannel(channelId, patch) {
    const sets = [];
    const params = [channelId];
    if (patch.title !== undefined) { params.push(patch.title); sets.push('title = $' + params.length); }
    if (patch.description !== undefined) { params.push(patch.description); sets.push('description = $' + params.length); }
    if (!sets.length) return;
    await db.query('update server_channels set ' + sets.join(', ') + ' where id = $1', params);
  }

  async function countServerChannels(serverId) {
    const r = await db.query('select count(*)::int as n from server_channels where server_id = $1', [serverId]);
    return r.rows[0].n;
  }

  async function deleteServerChannel(channelId) {
    const del = await db.query('delete from server_channels where id = $1 returning id', [channelId]);
    return del.rows.length > 0;
  }

  const SERVER_MESSAGE_SELECT =
    `select m.id::int as id, m.channel_id::int as channel_id, m.sender_id::int as sender_id, m.text, m.attachment, m.created_at,
            u.display_name as sender_name, u.username as sender_username, u.color as sender_color, u.avatar_id::int as sender_avatar_id, ` + tagSql('u') + ` as sender_tag
       from server_messages m join users u on u.id = m.sender_id `;

  function toServerMessage(row) {
    return Object.assign(toMessage(row), { channelId: row.channel_id });
  }

  async function listServerMessages(channelId, opts) {
    opts = opts || {};
    const lim = Math.max(1, Math.min(100, Number(opts.limit) || 50));
    if (opts.after) {
      const r = await db.query(SERVER_MESSAGE_SELECT + 'where m.channel_id = $1 and m.id > $2 order by m.id asc limit $3', [channelId, opts.after, lim]);
      return { messages: r.rows.map(toServerMessage), hasMore: false };
    }
    const params = [channelId];
    let extra = '';
    if (opts.before) { params.push(opts.before); extra = ' and m.id < $' + params.length; }
    params.push(lim + 1);
    const r = await db.query(SERVER_MESSAGE_SELECT + 'where m.channel_id = $1' + extra + ' order by m.id desc limit $' + params.length, params);
    const hasMore = r.rows.length > lim;
    return { messages: r.rows.slice(0, lim).reverse().map(toServerMessage), hasMore };
  }

  async function insertServerMessage(channelId, senderId, text, attachment) {
    const attachmentJson = attachment ? JSON.stringify(attachment) : null;
    return db.tx(async (q) => {
      const ins = await q.query(
        'insert into server_messages (channel_id, sender_id, text, attachment) values ($1, $2, $3, $4) returning id::int as id, channel_id::int as channel_id, sender_id::int as sender_id, text, attachment, created_at',
        [channelId, senderId, text, attachmentJson]);
      const row = ins.rows[0];
      await q.query(
        `insert into server_reads (channel_id, user_id, last_read_message_id) values ($1, $2, $3)
         on conflict (channel_id, user_id) do update set last_read_message_id = greatest(server_reads.last_read_message_id, excluded.last_read_message_id)`,
        [channelId, senderId, row.id]);
      const u = await q.query('select u.display_name as sender_name, u.username as sender_username, u.color as sender_color, u.avatar_id::int as sender_avatar_id, ' + tagSql('u') + ' as sender_tag from users u where u.id = $1', [senderId]);
      return toServerMessage(Object.assign({}, row, u.rows[0]));
    });
  }

  async function markServerChannelRead(channelId, userId, messageId) {
    return db.tx(async (q) => {
      const maxRes = await q.query('select coalesce(max(id), 0)::int as max_id from server_messages where channel_id = $1', [channelId]);
      const maxId = maxRes.rows[0].max_id;
      let target = maxId;
      if (messageId != null) target = Math.min(Math.max(0, Number(messageId) || 0), maxId);
      const cur = await q.query('select last_read_message_id::int as last from server_reads where channel_id = $1 and user_id = $2', [channelId, userId]);
      const next = Math.max(cur.rows[0] ? cur.rows[0].last : 0, target);
      await q.query(
        `insert into server_reads (channel_id, user_id, last_read_message_id) values ($1, $2, $3)
         on conflict (channel_id, user_id) do update set last_read_message_id = greatest(server_reads.last_read_message_id, excluded.last_read_message_id)`,
        [channelId, userId, next]);
      return next;
    });
  }

  /* ---------- Тег сервера в профиле ---------- */
  async function listUserTagOptions(userId) {
    const r = await db.query(
      `select s.id::int as id, s.title, s.tag, s.color
         from server_members sm join servers s on s.id = sm.server_id
        where sm.user_id = $1 and s.tag is not null
        order by sm.joined_at, s.id`, [userId]);
    const u = await db.query('select tag_server_id::int as tag_server_id, tag_enabled from users where id = $1', [userId]);
    const row = u.rows[0] || {};
    const tags = r.rows.map((x) => ({ serverId: x.id, title: x.title, tag: x.tag, color: x.color }));
    const selectedServerId = tags.some((t) => t.serverId === row.tag_server_id) ? row.tag_server_id : null;
    return { tags, selectedServerId, enabled: row.tag_enabled !== undefined ? !!row.tag_enabled : true };
  }

  async function setUserTag(userId, patch) {
    const sets = [];
    const params = [userId];
    if (patch.serverId !== undefined) { params.push(patch.serverId); sets.push('tag_server_id = $' + params.length); }
    if (patch.enabled !== undefined) { params.push(!!patch.enabled); sets.push('tag_enabled = $' + params.length); }
    if (!sets.length) return getUserById(userId);
    await db.query('update users set ' + sets.join(', ') + ' where id = $1', params);
    return getUserById(userId);
  }

  async function tagHolderIds(serverId) {
    const r = await db.query('select id::int as id from users where tag_server_id = $1', [serverId]);
    return r.rows.map((x) => x.id);
  }

  /* ---------- Админ-панель ---------- */
  async function adminStats() {
    const r = await db.query(
      `select (select count(*)::int from users where not is_bot) as users,
              (select count(*)::int from users where is_admin) as admins,
              (select count(*)::int from users where banned_at is not null) as banned,
              (select count(*)::int from chats) as chats,
              (select count(*)::int from messages) as messages,
              (select count(*)::int from channels) as channels,
              (select count(*)::int from channel_messages) as channel_messages,
              (select count(*)::int from communities) as communities,
              (select count(*)::int from servers) as servers,
              (select count(*)::int from server_channels) as server_channels,
              (select count(*)::int from server_messages) as server_messages`);
    return r.rows[0];
  }

  async function adminListUsers(search) {
    const q = normUsername(search).slice(0, 50);
    const params = [];
    let where = '';
    if (q) {
      params.push('%' + escapeLike(q) + '%');
      where = ' where not u.is_bot and (u.username_lc like $1 or lower(u.display_name) like $1)';
    } else {
      where = ' where not u.is_bot';
    }
    const r = await db.query(
      `select u.id::int as id, u.username, u.display_name, u.color, u.avatar_id::int as avatar_id, u.is_admin, u.banned_at, u.tag_server_id::int as tag_server_id, u.tag_enabled, ` + tagSql('u') + ` as user_tag, u.created_at, u.last_seen_at,
              (select count(*)::int from messages m where m.sender_id = u.id) as messages_count
         from users u${where}
        order by (u.username_lc = 'azure') desc, u.is_admin desc, u.id asc
        limit 200`, params);
    return r.rows.map((row) => Object.assign(toUser(row), {
      banned: !!row.banned_at, bannedAt: row.banned_at ? iso(row.banned_at) : null,
      online: !!isOnline(row.id), messagesCount: row.messages_count
    }));
  }

  async function adminSetUserFlags(userId, patch) {
    const sets = [];
    const params = [userId];
    if (patch.isAdmin !== undefined) { params.push(!!patch.isAdmin); sets.push('is_admin = $' + params.length); }
    if (patch.banned !== undefined) { sets.push('banned_at = ' + (patch.banned ? 'now()' : 'null')); }
    if (!sets.length) return null;
    await db.query('update users set ' + sets.join(', ') + ' where id = $1', params);
    const row = await getUserById(userId);
    if (!row) return null;
    return Object.assign(toUser(row), { banned: !!row.banned_at, bannedAt: row.banned_at ? iso(row.banned_at) : null });
  }

  async function adminListContent() {
    const channels = (await db.query(
      `select c.id::int as id, c.title, c.color, c.created_at, u.username as owner_username, u.display_name as owner_name,
              (select count(*)::int from channel_subscribers cs where cs.channel_id = c.id) as items_count,
              (select count(*)::int from channel_messages m where m.channel_id = c.id) as messages_count
         from channels c join users u on u.id = c.owner_id order by c.id desc limit 200`)).rows;
    const communities = (await db.query(
      `select m.id::int as id, m.title, m.color, m.created_at, u.username as owner_username, u.display_name as owner_name,
              (select count(*)::int from community_members cm where cm.community_id = m.id) as items_count,
              (select count(*)::int from chats ch where ch.community_id = m.id) as messages_count
         from communities m join users u on u.id = m.owner_id order by m.id desc limit 200`)).rows;
    const servers = (await db.query(
      `select s.id::int as id, s.title, s.color, s.created_at, s.invite_code, u.username as owner_username, u.display_name as owner_name,
              (select count(*)::int from server_members sm where sm.server_id = s.id) as items_count,
              (select count(*)::int from server_messages msg join server_channels ch on ch.id = msg.channel_id where ch.server_id = s.id) as messages_count,
              (select count(*)::int from server_channels ch where ch.server_id = s.id) as channels_count
         from servers s join users u on u.id = s.owner_id order by s.id desc limit 200`)).rows;
    const fmt = (r) => ({
      id: r.id, title: r.title, color: r.color, createdAt: iso(r.created_at),
      owner: { username: r.owner_username, displayName: r.owner_name },
      itemsCount: r.items_count, messagesCount: r.messages_count, channelsCount: r.channels_count, inviteCode: r.invite_code || null
    });
    return { channels: channels.map(fmt), communities: communities.map(fmt), servers: servers.map(fmt) };
  }

  /* ---------- Поиск ---------- */
  async function searchAll(userId, queryText) {
    const q = normUsername(queryText).slice(0, 60);
    if (!q) return { messages: [], users: [], chats: [], channels: [], communities: [], channelMessages: [] };
    const pattern = '%' + escapeLike(q) + '%';
    const myChats = await loadChats(userId, null);
    const chatMap = new Map(myChats.map((c) => [c.id, c]));
    const msgRows = (await db.query(
      MESSAGE_SELECT + `join chat_members cm on cm.chat_id = m.chat_id and cm.user_id = $1
       where m.text ilike $2 order by m.id desc limit 30`, [userId, pattern])).rows;
    const messages = msgRows
      .filter((r) => chatMap.has(r.chat_id))
      .map((r) => Object.assign(toMessage(r), { chatTitle: chatMap.get(r.chat_id).title }));
    const chats = myChats.filter((c) => {
      const hay = (c.title + ' ' + (c.peer ? c.peer.username : '')).toLowerCase();
      return hay.includes(q);
    }).slice(0, 10);
    const users = await listUsers(userId, q);
    const channels = (await listChannels(userId, { q })).slice(0, 10);
    const communities = (await listCommunities(userId, { q })).slice(0, 10);
    // Сообщения из каналов, в которых пользователь подписан или владелец (подписчик всегда).
    const channelMsgRows = (await db.query(
      CHANNEL_MESSAGE_SELECT + ` join channel_subscribers cs on cs.channel_id = m.channel_id and cs.user_id = $1
       where m.text ilike $2 order by m.id desc limit 20`, [userId, pattern])).rows;
    const channelTitles = new Map(channels.map((c) => [c.id, c.title]));
    const channelMessages = channelMsgRows.map((r) => Object.assign(toMessage(r), { channelId: r.channel_id, channelTitle: channelTitles.get(r.channel_id) || 'Канал' }));
    return { messages, users: users.slice(0, 10), chats, channels, communities, channelMessages };
  }

  /* ---------- FCM-токены устройств ---------- */
  async function savePushToken(userId, token, platform) {
    await db.query(
      `insert into push_tokens (token, user_id, platform, updated_at) values ($1, $2, $3, now())
       on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now()`,
      [token, userId, platform || 'android']);
  }
  async function deletePushToken(userId, token) {
    if (!token) return;
    await db.query('delete from push_tokens where token = $1 and user_id = $2', [token, userId]);
  }
  async function deletePushTokens(tokens) {
    const list = (tokens || []).filter((t) => typeof t === 'string' && t);
    for (const t of list) await db.query('delete from push_tokens where token = $1', [t]);
  }
  async function pushTokensForUsers(userIds) {
    const ids = (userIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (!ids.length) return [];
    const r = await db.query('select token from push_tokens where user_id = any($1::int[])', [ids]);
    return r.rows.map((row) => row.token);
  }

  /* ---------- Боты ---------- */
  function botToPublic(row) {
    return {
      id: row.id, userId: row.user_id, ownerId: row.owner_id ?? null,
      username: row.username, name: row.name, description: row.description || '',
      builtin: !!row.builtin, tokenPrefix: row.token_prefix || null,
      scenario: parseStoredScenario(row.scenario),
      createdAt: iso(row.created_at)
    };
  }
  const BOT_SELECT = `select b.id::int as id, b.user_id::int as user_id, b.owner_id::int as owner_id, b.username, b.name, b.description, b.builtin, b.token_prefix, b.token_hash, b.scenario, b.created_at from bots b `;

  async function createBot({ ownerId, username, displayName, description, tokenHash, tokenPrefix, builtin }) {
    const lc = normUsername(username);
    return db.tx(async (q) => {
      const ins = await q.query(
        'insert into users (username, username_lc, display_name, password_hash, is_bot, hidden_from_people) values ($1, $2, $3, $4, true, true) returning id::int as id',
        [username, lc, displayName, 'bot:' + crypto.randomBytes(24).toString('hex')]);
      const userId = ins.rows[0].id;
      await q.query('update users set color = $2 where id = $1', [userId, COLORS[userId % COLORS.length]]);
      const b = await q.query(
        'insert into bots (user_id, owner_id, username, name, description, token_hash, token_prefix, builtin) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id::int as id, user_id::int as user_id, owner_id::int as owner_id, username, name, description, builtin, token_prefix, created_at',
        [userId, ownerId || null, username, displayName, description || '', tokenHash, tokenPrefix, !!builtin]);
      return botToPublic(b.rows[0]);
    });
  }

  async function findBotByTokenHash(hash) {
    const r = await db.query(BOT_SELECT + 'where b.token_hash = $1', [hash]);
    return r.rows[0] ? botToPublic(r.rows[0]) : null;
  }
  async function findBotByUserId(userId) {
    const r = await db.query(BOT_SELECT + 'where b.user_id = $1', [userId]);
    return r.rows[0] ? botToPublic(r.rows[0]) : null;
  }
  async function findBotByUsername(usernameLc) {
    const r = await db.query(BOT_SELECT + 'where b.username = $1', [usernameLc]);
    return r.rows[0] ? botToPublic(r.rows[0]) : null;
  }
  async function getBotById(id) {
    const r = await db.query(BOT_SELECT + 'where b.id = $1', [id]);
    return r.rows[0] ? botToPublic(r.rows[0]) : null;
  }
  async function listBotsFor(ownerId) {
    const r = await db.query(BOT_SELECT + 'where b.builtin or b.owner_id = $1 order by b.builtin desc, b.id asc', [ownerId]);
    return r.rows.map(botToPublic);
  }
  async function countOwnedBots(ownerId) {
    const r = await db.query('select count(*)::int as n from bots where owner_id = $1 and not builtin', [ownerId]);
    return r.rows[0].n;
  }
  async function deleteBot(id) {
    const r = await db.query('delete from users u using bots b where b.user_id = u.id and b.id = $1 returning b.id as id', [id]);
    return r.rowCount > 0;
  }
  async function updateBotScenario(botId, scenario) {
    const r = await db.query(
      'update bots set scenario = $2 where id = $1 returning id::int as id, user_id::int as user_id, owner_id::int as owner_id, username, name, description, builtin, token_prefix, scenario, created_at',
      [botId, scenario && typeof scenario === 'object' ? JSON.stringify(scenario) : String(scenario || '')]);
    return r.rows[0] ? botToPublic(r.rows[0]) : null;
  }
  async function getBotSession(botId, userId, chatId) {
    const r = await db.query('select step_id, vars from bot_sessions where bot_id = $1 and user_id = $2 and chat_id = $3', [botId, userId, chatId]);
    if (!r.rows[0]) return null;
    let vars = {};
    try { vars = JSON.parse(r.rows[0].vars || '{}') || {}; } catch (_) { vars = {}; }
    return { stepId: r.rows[0].step_id || '', vars };
  }
  async function saveBotSession(botId, userId, chatId, stepId, vars) {
    await db.query(
      `insert into bot_sessions (bot_id, user_id, chat_id, step_id, vars) values ($1, $2, $3, $4, $5)
       on conflict (bot_id, user_id, chat_id) do update set step_id = excluded.step_id, vars = excluded.vars, updated_at = now()`,
      [botId, userId, chatId, stepId || '', JSON.stringify(vars || {})]);
  }
  async function deleteBotSession(botId, userId, chatId) {
    await db.query('delete from bot_sessions where bot_id = $1 and user_id = $2 and chat_id = $3', [botId, userId, chatId]);
  }
  async function enqueueBotUpdate(botId, payload) {
    const r = await db.query('insert into bot_updates (bot_id, payload) values ($1, $2) returning id::int as id', [botId, JSON.stringify(payload)]);
    return r.rows[0].id;
  }
  async function getBotUpdates(botId, offset, limit) {
    const lim = Math.max(1, Math.min(100, Number(limit) || 50));
    const off = Math.max(0, Number(offset) || 0);
    const r = await db.query('select id::int as id, payload from bot_updates where bot_id = $1 and id > $2 order by id asc limit $3', [botId, off, lim]);
    return r.rows.map((row) => {
      let payload = {};
      try { payload = JSON.parse(row.payload); } catch (_) { payload = {}; }
      return Object.assign({ update_id: row.id }, payload);
    });
  }
  async function pruneBotUpdates(botId, upToId) {
    await db.query('delete from bot_updates where bot_id = $1 and id <= $2', [botId, upToId]);
  }
  // Автоочистка очереди бота: держим не больше keep последних обновлений и не старше days дней.
  async function cleanupBotUpdates(botId, opts) {
    opts = opts || {};
    const keep = Math.max(1, Math.min(5000, Number(opts.keep) || 200));
    const days = Math.max(1, Math.min(365, Number(opts.days) || 7));
    const r = await db.query(
      `delete from bot_updates
        where bot_id = $1
          and (created_at < now() - ($2::int * interval '1 day')
               or id < (select id from bot_updates where bot_id = $1 order by id desc offset $3 limit 1))`,
      [botId, days, keep - 1]);
    return r.rowCount || 0;
  }
  async function chatBotMembers(chatId) {
    const r = await db.query(BOT_SELECT + 'join chat_members cm on cm.user_id = b.user_id where cm.chat_id = $1 order by b.id', [chatId]);
    return r.rows.map(botToPublic);
  }
  async function getChatInfo(chatId) {
    const r = await db.query('select id::int as id, kind, title from chats where id = $1', [chatId]);
    return r.rows[0] || null;
  }

  return {
    setPresence(fn) { isOnline = fn; },
    createBot, findBotByTokenHash, findBotByUserId, findBotByUsername, getBotById, listBotsFor, countOwnedBots, deleteBot,
    updateBotScenario, getBotSession, saveBotSession, deleteBotSession,
    enqueueBotUpdate, getBotUpdates, pruneBotUpdates, cleanupBotUpdates, chatBotMembers, getChatInfo,
    savePushToken, deletePushToken, deletePushTokens, pushTokensForUsers,
    toUser, toMessage,
    createUser, findByUsername, getUserById, existingUserIds, countUsers, updateProfile, listUsers,
    createAvatar, getAvatar, deleteAvatarIfUnused, cleanupOrphanAvatars,
    isMember, memberIds, chatsForUser, chatPayloadFor, createDirectChat, createGroupChat, leaveGroup,
    listMessages, insertMessage, markRead,
    listChannels, getChannelPayload, getChannelRow, channelSubscriberIds, createChannel, updateChannel, subscribeChannel, unsubscribeChannel,
    listChannelMessages, insertChannelMessage, markChannelRead,
    communityRole, communityMemberIds, listCommunities, getCommunityPayload, getCommunityRow, listCommunityMembers, createCommunity, updateCommunity, joinCommunity, removeCommunityMember, createCommunityChat, addCommunityChatMember, removeCommunityChat,
    serverRole, serverMemberIds, listServerMembers, listServers, getServerPayload, getServerRow, findServerByInvite, getServerChannelRow,
    createServer, updateServer, joinServer, removeServerMember, setServerMemberRole, createServerChannel, updateServerChannel, countServerChannels, deleteServerChannel,
    listServerMessages, insertServerMessage, markServerChannelRead,
    listUserTagOptions, setUserTag, tagHolderIds,
    adminStats, adminListUsers, adminSetUserFlags, adminListContent,
    searchAll
  };
}

module.exports = { createRepo, COLORS, normUsername, avatarUrl, colorForId, USERNAME_SRC, ADMIN_LOGINS };
