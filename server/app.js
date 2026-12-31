'use strict';
// HTTP API Modern messenger: регистрация, вход, профиль, люди, чаты, сообщения, поиск.
// Статика (public/) раздаётся этим же сервером.

const path = require('node:path');
const express = require('express');
const auth = require('./auth');
const { COLORS, ADMIN_LOGINS } = require('./repo');
const { createFcm } = require('./fcm');
const { createCloud } = require('./cloud');
const { createBots, hashToken, newToken } = require('./bots');
const { normalizeScenario } = require('./bot-scenario');

const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
const MAX_MESSAGE = 4000;
const MAX_TITLE = 60;
const MAX_DESCRIPTION = 300;
const MAX_AVATAR = 512 * 1024; // 512 КБ
const ATTACH_KINDS = ['image', 'video', 'file', 'sticker'];
const MAX_ATTACH_SIZE = 2 * 1024 * 1024 * 1024; // 2 ГБ — сам файл на сервер не попадает

// Вложение сообщения: на сервере хранятся только метаданные. Файл остаётся у отправителя
// и передаётся получателю напрямую (P2P), поэтому размер ограничен только здравым смыслом.
function validateAttachment(raw) {
  if (raw === undefined || raw === null) return { ok: true, attachment: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, message: 'Некорректное вложение.' };
  const id = typeof raw.id === 'string' && /^[a-f0-9]{16,64}$/i.test(raw.id) ? raw.id.toLowerCase() : null;
  const kind = ATTACH_KINDS.includes(raw.kind) ? raw.kind : null;
  const name = typeof raw.name === 'string' ? raw.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 140) : '';
  const mime = typeof raw.mime === 'string' ? raw.mime.trim().toLowerCase().slice(0, 100) : '';
  const size = Number(raw.size);
  if (!id || !kind || !name || !mime) return { ok: false, message: 'Вложение: укажите файл заново.' };
  if (!Number.isInteger(size) || size < 1 || size > MAX_ATTACH_SIZE) return { ok: false, message: 'Вложение: недопустимый размер файла.' };
  if (kind === 'sticker' && !mime.startsWith('image/')) return { ok: false, message: 'Стикер должен быть картинкой.' };
  const cloudId = toId(raw.cloudId);
  const attachment = { id, kind, name, size, mime };
  if (cloudId) attachment.cloudId = cloudId;
  return { ok: true, attachment };
}

function toId(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function normUsername(v) {
  return typeof v === 'string' ? v.trim().toLowerCase().replace(/^[#@]+/, '') : '';
}

function pickColor(value) {
  const c = typeof value === 'string' ? value.toUpperCase() : '';
  return COLORS.includes(c) ? c : COLORS[Math.floor(Math.random() * COLORS.length)];
}

// Тег сервера: 1–8 символов — буквы (латиница/кириллица), цифры или «_». Пустое значение — тега нет.
const SERVER_TAG_RE = /^[A-ZА-ЯЁ0-9_]{1,8}$/;
function normServerTag(value) {
  if (value === undefined || value === null) return { ok: true, tag: undefined };
  if (typeof value !== 'string') return { ok: false, tag: null };
  const t = value.trim().replace(/^#+/, '').trim().toUpperCase();
  if (!t) return { ok: true, tag: null };
  if (!SERVER_TAG_RE.test(t)) return { ok: false, tag: null };
  return { ok: true, tag: t };
}

// Определяем тип изображения по сигнатуре файла, а не по заголовку Content-Type.
function detectImageMime(buf) {
  if (!buf || !buf.length) return null;
  if (buf.length >= 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47 && buf[4] === 0x0D && buf[5] === 0x0A && buf[6] === 0x1A && buf[7] === 0x0A) return 'image/png';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function readImage(req) {
  const buf = Buffer.isBuffer(req.body) ? req.body : null;
  if (!buf || !buf.length) return { status: 400, code: 'validation', message: 'Прикрепите изображение (JPG, PNG или WebP).', field: 'file' };
  if (buf.length > MAX_AVATAR) return { status: 413, code: 'too_large', message: 'Аватар больше 512 КБ — уменьшите изображение.', field: 'file' };
  const mime = detectImageMime(buf);
  if (!mime) return { status: 415, code: 'bad_image', message: 'Поддерживаются только JPG, PNG и WebP.', field: 'file' };
  return { buf, mime };
}

function validateRegistration(body) {
  const errors = {};
  const username = normUsername(body.username);
  if (!USERNAME_RE.test(username)) errors.username = 'Логин: от 3 до 20 символов — латинские буквы, цифры и подчёркивание. Другие увидят его как #логин.';
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim().replace(/\s+/g, ' ') : '';
  if (displayName.length < 1 || displayName.length > 40) errors.displayName = 'Имя: от 1 до 40 символов.';
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 8) errors.password = 'Пароль: не короче 8 символов.';
  else if (password.length > 200) errors.password = 'Пароль: не длиннее 200 символов.';
  return { username, displayName, password, errors };
}

function makeLimiter({ windowMs, max }) {
  const hits = new Map();
  return (req, res, next) => {
    const ip = String(req.headers['x-real-ip'] || req.ip || (req.socket && req.socket.remoteAddress) || 'unknown');
    const now = Date.now();
    let e = hits.get(ip);
    if (!e || e.resetAt <= now) {
      e = { count: 0, resetAt: now + windowMs };
      hits.set(ip, e);
      if (hits.size > 5000) hits.forEach((v, k) => { if (v.resetAt <= now) hits.delete(k); });
    }
    e.count++;
    if (e.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((e.resetAt - now) / 1000)));
      return res.status(429).json({ error: { code: 'rate_limited', message: 'Слишком много попыток. Подождите несколько минут и попробуйте снова.' } });
    }
    next();
  };
}

function createApp({ db, repo, hub, fcm }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Push-уведомления через FCM: выключены, пока не заданы FIREBASE_ANDROID_CONFIG и FIREBASE_SERVICE_ACCOUNT.
  const push = fcm || createFcm();
  const cloud = createCloud({ db });
  // Периодическая автоочистка облака (старые тестовые вложения, бюджет байтов в базе).
  try {
    const cleanupTimer = setInterval(() => {
      cloud.cleanup().catch((err) => console.error('[cloud] cleanup:', (err && err.message) || err));
    }, 60 * 60 * 1000);
    if (cleanupTimer.unref) cleanupTimer.unref();
  } catch (_) { /* таймеры недоступны */ }
  const publicDir = path.join(__dirname, '..', 'public');
  let bots = null; // создаётся после определения deliverPush
  const api = express.Router();
  const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const fail = (res, status, code, message, field) => res.status(status).json({ error: field ? { code, message, field } : { code, message } });
  const publicUser = (row) => repo.toUser(row);
  const authLimiter = makeLimiter({ windowMs: 5 * 60 * 1000, max: 40 });
  const rawUpload = express.raw({ type: () => true, limit: MAX_AVATAR + 1024 });
  const rawCloud = express.raw({ type: () => true, limit: cloud.maxFileSize + 64 * 1024 });

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  // CORS для нативных приложений: страницы у них локальные, а запросы к API идут с другого origin.
  // Нативные клиенты не используют cookie — сессия передаётся заголовком Authorization: Bearer.
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '600');
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });

  app.get('/healthz', ah(async (req, res) => {
    await db.query('select 1');
    res.json({ ok: true });
  }));

  api.use(express.json({ limit: '32kb' }));
  api.use(auth.attachUser(db));

  /* ---------- Push-уведомления (FCM) ---------- */
  function pushPreview(message) {
    const a = message && message.attachment;
    const t = String((message && message.text) || '').replace(/\s+/g, ' ').trim();
    let att = '';
    if (a) att = a.kind === 'image' ? 'Фото' : a.kind === 'video' ? 'Видео' : a.kind === 'sticker' ? 'Стикер' : 'Файл: ' + (a.name || '');
    const body = t && att ? t + ' · ' + att : (t || att || 'Новое сообщение');
    return body.length > 180 ? body.slice(0, 179) + '…' : body;
  }
  // Рассылает push получателям, у которых есть FCM-токен. Ничего не хранит на сервере.
  async function deliverPush(userIds, payload) {
    if (!push.enabled) return;
    try {
      const senderId = Number(payload.senderId) || 0;
      const recipients = Array.from(new Set((userIds || []).map(Number).filter((u) => Number.isInteger(u) && u > 0 && u !== senderId)));
      if (!recipients.length) return;
      const tokens = await repo.pushTokensForUsers(recipients);
      if (!tokens.length) return;
      const invalid = await push.sendToTokens(tokens, {
        kind: payload.kind,
        chatId: String(payload.chatId || 0),
        tag: payload.tag || '',
        title: String(payload.title || 'Modern messenger').slice(0, 120),
        body: String(payload.body || '').slice(0, 400)
      });
      if (invalid.length) await repo.deletePushTokens(invalid);
    } catch (err) {
      console.error('[push] ошибка отправки:', (err && err.message) || err);
    }
  }

  bots = createBots({ db, repo, hub, deliverPush });
  bots.ensureBuiltin().catch(() => {});

  // Конфигурация FCM для Android-приложения (не секрет: те же данные лежат в google-services.json APK).
  api.get('/push/config', (req, res) => {
    const on = !!(push.enabled && push.androidConfig);
    res.json({ enabled: on, config: on ? push.androidConfig : null });
  });
  api.post('/push/token', auth.requireAuth, ah(async (req, res) => {
    const body = req.body || {};
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    if (token.length < 20 || token.length > 4096) return fail(res, 400, 'validation', 'Некорректный токен устройства.', 'token');
    await repo.savePushToken(req.user.id, token, 'android');
    res.json({ ok: true });
  }));
  api.delete('/push/token', auth.requireAuth, ah(async (req, res) => {
    const body = req.body || {};
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    if (token) await repo.deletePushToken(req.user.id, token);
    res.json({ ok: true });
  }));

  /* ---------- Аккаунт ---------- */
  api.post('/register', authLimiter, ah(async (req, res) => {
    const v = validateRegistration(req.body || {});
    const keys = Object.keys(v.errors);
    if (keys.length) {
      return res.status(400).json({ error: { code: 'validation', message: v.errors[keys[0]], field: keys[0], fields: v.errors } });
    }
    const passwordHash = await auth.hashPassword(v.password);
    let row;
    try {
      row = await repo.createUser({ username: v.username, usernameLc: v.username, displayName: v.displayName, passwordHash });
    } catch (err) {
      if (err && err.code === '23505') return fail(res, 409, 'username_taken', 'Этот логин уже занят. Придумайте другой.', 'username');
      throw err;
    }
    const token = await auth.createSession(db, row.id);
    auth.setSessionCookie(req, res, token);
    res.status(201).json({ user: publicUser(row), token });
  }));

  api.post('/login', authLimiter, ah(async (req, res) => {
    const body = req.body || {};
    const username = normUsername(body.username);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username) return fail(res, 400, 'validation', 'Введите логин.', 'username');
    if (!password) return fail(res, 400, 'validation', 'Введите пароль.', 'password');
    const row = await repo.findByUsername(username);
    const ok = row ? await auth.verifyPassword(password, row.password_hash) : false;
    if (!ok) return fail(res, 401, 'bad_credentials', 'Неверный логин или пароль.');
    if (row.banned_at) return fail(res, 403, 'banned', 'Аккаунт заблокирован администратором Modern messenger.');
    const token = await auth.createSession(db, row.id);
    auth.setSessionCookie(req, res, token);
    res.json({ user: publicUser(row), token });
  }));

  api.post('/logout', ah(async (req, res) => {
    if (req.sessionToken) await auth.destroySession(db, req.sessionToken);
    auth.clearSessionCookie(req, res);
    res.json({ ok: true });
  }));

  api.get('/me', auth.requireAuth, (req, res) => {
    res.json({ user: publicUser(req.user), cloud: cloud.info() });
  });

  /* ---------- Облачные вложения (TeraBox-совместимый адаптер, тестовый режим) ---------- */
  api.get('/cloud/config', auth.requireAuth, (req, res) => {
    res.json(cloud.info());
  });
  api.post('/cloud/files', auth.requireAuth, rawCloud, ah(async (req, res) => {
    const q = req.query || {};
    const name = typeof q.name === 'string' ? q.name : '';
    const kind = typeof q.kind === 'string' ? q.kind : 'file';
    const ct = typeof req.headers['content-type'] === 'string' ? req.headers['content-type'].split(';')[0].trim() : '';
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    try {
      const file = await cloud.put({ ownerId: req.user.id, buf, name, kind, mime: ct });
      res.status(201).json({ file, cloud: cloud.info() });
    } catch (err) {
      if (err && err.status) return fail(res, err.status, err.code || 'validation', err.message, 'file');
      throw err;
    }
  }));
  api.get('/cloud/files', auth.requireAuth, ah(async (req, res) => {
    res.json(await cloud.list(req.user.id));
  }));
  // Скачивание: в нативном приложении тег <img>/<video>/<a> не умеет заголовок Authorization,
  // поэтому допускается токен в query (?token=…), как и у аватарок.
  api.get('/cloud/files/:id', ah(async (req, res, next) => {
    if (!req.user && typeof req.query.token === 'string' && req.query.token) {
      req.user = await auth.userByToken(db, req.query.token);
    }
    next();
  }), auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const meta = id ? await cloud.row(id) : null;
    if (!meta) return fail(res, 404, 'not_found', 'Файл не найден.');
    if (!(await cloud.canAccess(req.user.id, id))) return fail(res, 403, 'forbidden', 'Нет доступа к файлу.');
    let d;
    try { d = await cloud.data(id); }
    catch (err) {
      if (err && err.status) return fail(res, err.status, err.code || 'storage_error', err.message);
      throw err;
    }
    if (!d) return fail(res, 404, 'not_found', 'Файл не найден.');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    const inline = /^(image|video|audio)\//.test(meta.mime);
    res.setHeader('Content-Disposition', (inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(meta.name || 'file'));
    res.type(meta.mime);
    res.send(d.data);
  }));
  api.delete('/cloud/files/:id', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const ok = id ? await cloud.remove(id, req.user.id) : false;
    if (!ok) return fail(res, 404, 'not_found', 'Файл не найден.');
    res.json({ ok: true });
  }));

  /* ---------- Боты ---------- */
  const MAX_BOTS_PER_USER = 10;
  api.get('/bots', auth.requireAuth, ah(async (req, res) => {
    await bots.ensureBuiltin();
    const list = await repo.listBotsFor(req.user.id);
    res.json({
      bots: list,
      mine: list.filter((b) => !b.builtin),
      directory: list.filter((b) => b.builtin),
      maxBots: MAX_BOTS_PER_USER
    });
  }));
  api.post('/bots', auth.requireAuth, ah(async (req, res) => {
    const body = req.body || {};
    const username = normUsername(body.username);
    if (!USERNAME_RE.test(username)) return fail(res, 400, 'validation', 'Логин бота: от 3 до 20 символов — латинские буквы, цифры и подчёркивание.', 'username');
    if (['azure', 'admin', 'root', 'support', 'system'].includes(username)) return fail(res, 400, 'validation', 'Этот логин зарезервирован. Придумайте другой.', 'username');
    const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
    if (name.length < 1 || name.length > 40) return fail(res, 400, 'validation', 'Имя бота: от 1 до 40 символов.', 'name');
    const description = typeof body.description === 'string' ? body.description.trim().replace(/\s+/g, ' ').slice(0, 200) : '';
    const owned = await repo.countOwnedBots(req.user.id);
    if (owned >= MAX_BOTS_PER_USER) return fail(res, 400, 'validation', 'Можно создать не более ' + MAX_BOTS_PER_USER + ' ботов.');
    if (await repo.findByUsername(username)) return fail(res, 409, 'username_taken', 'Этот логин уже занят. Придумайте другой.', 'username');
    const token = newToken();
    let bot;
    try {
      bot = await repo.createBot({ ownerId: req.user.id, username, displayName: name, description, tokenHash: hashToken(token), tokenPrefix: token.slice(0, 9), builtin: false });
    } catch (err) {
      if (err && err.code === '23505') return fail(res, 409, 'username_taken', 'Этот логин уже занят. Придумайте другой.', 'username');
      throw err;
    }
    const user = await repo.getUserById(bot.userId);
    res.status(201).json({ bot, token, user: user ? publicUser(user) : null });
  }));
  api.put('/bots/:id/scenario', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const bot = id ? await repo.getBotById(id) : null;
    if (!bot) return fail(res, 404, 'not_found', 'Бот не найден.');
    if (bot.builtin) return fail(res, 403, 'forbidden', 'Сценарий встроенного бота изменить нельзя.');
    if (bot.ownerId !== req.user.id && !req.user.is_admin) return fail(res, 403, 'forbidden', 'Изменить сценарий может только владелец бота.');
    const body = req.body || {};
    const input = body && Object.prototype.hasOwnProperty.call(body, 'scenario') ? body.scenario : body;
    const checked = normalizeScenario(input);
    if (!checked.ok) return fail(res, 400, 'validation', checked.error || 'Некорректный сценарий бота.', 'scenario');
    const updated = await repo.updateBotScenario(id, checked.scenario);
    res.json({ ok: true, bot: updated });
  }));
  api.delete('/bots/:id', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const bot = id ? await repo.getBotById(id) : null;
    if (!bot || bot.builtin) return fail(res, 404, 'not_found', 'Бот не найден.');
    if (bot.ownerId !== req.user.id && !req.user.is_admin) return fail(res, 403, 'forbidden', 'Удалить бота может только его владелец.');
    await repo.deleteBot(id);
    res.json({ ok: true });
  }));

  // Bot API: запросы от имени бота с заголовком Authorization: Bearer <токен бота>.
  const botAuth = ah(async (req, res, next) => {
    const h = String(req.headers.authorization || '');
    const token = (h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : '') || String(req.headers['x-bot-token'] || '').trim();
    if (!token) return fail(res, 401, 'unauthorized', 'Нужен токен бота: Authorization: Bearer <токен>.');
    const bot = await repo.findBotByTokenHash(hashToken(token));
    if (!bot) return fail(res, 401, 'unauthorized', 'Неверный токен бота.');
    req.bot = bot;
    next();
  });
  api.get('/bot/getMe', botAuth, (req, res) => {
    res.json({ ok: true, bot: req.bot });
  });
  api.get('/bot/getUpdates', botAuth, ah(async (req, res) => {
    const q = req.query || {};
    const offset = toId(q.offset) || 0;
    const limit = toId(q.limit) || 50;
    if (offset > 0) await repo.pruneBotUpdates(req.bot.id, offset);
    await repo.cleanupBotUpdates(req.bot.id).catch(() => {});
    const updates = await repo.getBotUpdates(req.bot.id, offset, limit);
    res.json({ ok: true, updates });
  }));
  api.post('/bot/sendMessage', botAuth, ah(async (req, res) => {
    const b = req.body || {};
    const chatId = toId(b.chat_id);
    if (!chatId || !(await repo.isMember(db, chatId, req.bot.userId))) return fail(res, 404, 'not_found', 'Чат не найден или бот не состоит в нём.');
    const text = typeof b.text === 'string' ? b.text.replace(/\r\n/g, '\n').trim() : '';
    const att = validateAttachment(b.attachment);
    if (!att.ok) return fail(res, 400, 'validation', att.message, 'attachment');
    if (!text && !att.attachment) return fail(res, 400, 'validation', 'Сообщение не может быть пустым.', 'text');
    if (text.length > MAX_MESSAGE) return fail(res, 400, 'validation', 'Слишком длинное сообщение — до ' + MAX_MESSAGE + ' символов.', 'text');
    const message = await repo.insertMessage(chatId, req.bot.userId, text, att.attachment);
    await bots.broadcastMessage(chatId, message, req.bot.name, req.bot.userId);
    res.status(201).json({ ok: true, message });
  }));
  api.get('/bot/getChat', botAuth, ah(async (req, res) => {
    const chatId = toId((req.query || {}).chat_id);
    if (!chatId || !(await repo.isMember(db, chatId, req.bot.userId))) return fail(res, 404, 'not_found', 'Чат не найден.');
    const info = await repo.getChatInfo(chatId);
    const members = await repo.memberIds(chatId);
    res.json({ ok: true, chat: { id: chatId, kind: info ? info.kind : 'direct', title: info ? info.title : null, members_count: members.length } });
  }));

  api.patch('/me', auth.requireAuth, ah(async (req, res) => {
    const body = req.body || {};
    const patch = {};
    if (body.displayName !== undefined) {
      const dn = typeof body.displayName === 'string' ? body.displayName.trim().replace(/\s+/g, ' ') : '';
      if (dn.length < 1 || dn.length > 40) return fail(res, 400, 'validation', 'Имя: от 1 до 40 символов.', 'displayName');
      patch.displayName = dn;
    }
    if (body.color !== undefined) {
      const color = typeof body.color === 'string' ? body.color.toUpperCase() : '';
      if (!COLORS.includes(color)) return fail(res, 400, 'validation', 'Неизвестный цвет.', 'color');
      patch.color = color;
    }
    if (body.hiddenFromPeople !== undefined) patch.hiddenFromPeople = !!body.hiddenFromPeople;
    if (!Object.keys(patch).length) return fail(res, 400, 'validation', 'Нечего сохранять.');
    const row = await repo.updateProfile(req.user.id, patch);
    const user = publicUser(row);
    hub.broadcastAll({ type: 'profile:update', user });
    res.json({ user });
  }));

  // Тег сервера в профиле: список доступных тегов (серверы, где пользователь состоит и у которых есть тег)
  api.get('/me/tags', auth.requireAuth, ah(async (req, res) => {
    res.json(await repo.listUserTagOptions(req.user.id));
  }));

  // Выбор тега сервера для показа рядом с именем и переключатель «показывать тег»
  api.patch('/me/tag', auth.requireAuth, ah(async (req, res) => {
    const body = req.body || {};
    const patch = {};
    if (body.enabled !== undefined) patch.enabled = !!body.enabled;
    if (body.serverId !== undefined) {
      if (body.serverId === null || body.serverId === 0 || body.serverId === '') {
        patch.serverId = null;
      } else {
        const sid = toId(body.serverId);
        const row = sid ? await repo.getServerRow(sid) : null;
        if (!sid || !row || !row.tag) return fail(res, 400, 'validation', 'Этот тег недоступен: сервер не найден или у него нет тега.', 'serverId');
        const role = await repo.serverRole(sid, req.user.id);
        if (!role) return fail(res, 400, 'validation', 'Сначала вступите на этот сервер — тег появится в профиле после входа на сервер.', 'serverId');
        patch.serverId = sid;
      }
    }
    if (!Object.keys(patch).length) return fail(res, 400, 'validation', 'Нечего сохранять.');
    const row = await repo.setUserTag(req.user.id, patch);
    const user = publicUser(row);
    hub.broadcastAll({ type: 'profile:update', user });
    const tagOptions = await repo.listUserTagOptions(req.user.id);
    res.json({ user, tagOptions });
  }));

  /* ---------- Люди ---------- */
  api.get('/users', auth.requireAuth, ah(async (req, res) => {
    const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 50) : '';
    const users = await repo.listUsers(req.user.id, search);
    const total = await repo.countUsers();
    res.json({ users, total });
  }));

  // Поиск пользователя по точному логину для ссылки-приглашения: работает и для тех,
  // кто скрылся из вкладки «Люди» (в списке /users их нет, но написать по ссылке можно).
  api.get('/users/resolve', auth.requireAuth, ah(async (req, res) => {
    const username = normUsername(typeof req.query.username === 'string' ? req.query.username : '');
    if (!USERNAME_RE.test(username)) return fail(res, 400, 'validation', 'Неверный логин.');
    const row = await repo.findByUsername(username);
    if (!row || row.banned_at) return fail(res, 404, 'user_not_found', 'Пользователь не найден.');
    const user = Object.assign(publicUser(row), { online: hub.isOnline ? hub.isOnline(row.id) : false });
    res.json({ user });
  }));

  /* ---------- Чаты ---------- */
  async function pushChatToMembers(chatId, type) {
    const ids = await repo.memberIds(chatId);
    for (const uid of ids) {
      const chat = await repo.chatPayloadFor(chatId, uid);
      if (chat) hub.broadcastToUsers([uid], { type, chat });
    }
  }

  api.get('/chats', auth.requireAuth, ah(async (req, res) => {
    res.json({ chats: await repo.chatsForUser(req.user.id) });
  }));

  api.post('/chats/direct', auth.requireAuth, ah(async (req, res) => {
    const userId = toId((req.body || {}).userId);
    if (!userId) return fail(res, 400, 'validation', 'Не указан пользователь.');
    if (userId === req.user.id) return fail(res, 400, 'validation', 'Нельзя начать чат с самим собой.');
    const target = await repo.getUserById(userId);
    if (!target) return fail(res, 404, 'user_not_found', 'Пользователь не найден.');
    const { chatId, created } = await repo.createDirectChat(req.user.id, userId);
    if (created) await pushChatToMembers(chatId, 'chat:new');
    const chat = await repo.chatPayloadFor(chatId, req.user.id);
    res.status(created ? 201 : 200).json({ chat, created });
  }));

  api.post('/chats/group', auth.requireAuth, ah(async (req, res) => {
    const body = req.body || {};
    const title = typeof body.title === 'string' ? body.title.trim().replace(/\s+/g, ' ') : '';
    if (title.length < 1 || title.length > MAX_TITLE) return fail(res, 400, 'validation', 'Название группы: от 1 до ' + MAX_TITLE + ' символов.', 'title');
    const rawIds = Array.isArray(body.memberIds) ? body.memberIds : [];
    const ids = Array.from(new Set(rawIds.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n !== req.user.id)));
    if (ids.length < 1) return fail(res, 400, 'validation', 'Выберите хотя бы одного участника.', 'memberIds');
    if (ids.length > 50) return fail(res, 400, 'validation', 'В группе может быть не больше 50 участников.', 'memberIds');
    const existing = await repo.existingUserIds(ids);
    if (existing.length !== ids.length) return fail(res, 400, 'validation', 'Один из выбранных пользователей не найден.', 'memberIds');
    const chatId = await repo.createGroupChat(req.user.id, title, ids);
    await pushChatToMembers(chatId, 'chat:new');
    const chat = await repo.chatPayloadFor(chatId, req.user.id);
    res.status(201).json({ chat });
  }));

  api.post('/chats/:id/leave', auth.requireAuth, ah(async (req, res) => {
    const chatId = toId(req.params.id);
    if (!chatId) return fail(res, 404, 'not_found', 'Чат не найден.');
    const r = await repo.leaveGroup(chatId, req.user.id);
    if (!r.ok) {
      if (r.reason === 'not_group') return fail(res, 400, 'not_group', 'Выйти можно только из группового чата.');
      return fail(res, 404, 'not_found', 'Чат не найден.');
    }
    hub.broadcastToUsers([req.user.id], { type: 'chat:removed', chatId });
    const ids = await repo.memberIds(chatId);
    for (const uid of ids) {
      const chat = await repo.chatPayloadFor(chatId, uid);
      if (chat) hub.broadcastToUsers([uid], { type: 'chat:update', chat });
    }
    res.json({ ok: true });
  }));

  /* ---------- Сообщения ---------- */
  api.get('/chats/:id/messages', auth.requireAuth, ah(async (req, res) => {
    const chatId = toId(req.params.id);
    if (!chatId || !(await repo.isMember(db, chatId, req.user.id))) return fail(res, 404, 'not_found', 'Чат не найден.');
    const q = req.query || {};
    const result = await repo.listMessages(chatId, {
      before: toId(q.before), after: toId(q.after), around: toId(q.around), limit: toId(q.limit) || 50
    });
    res.json(result);
  }));

  api.post('/chats/:id/messages', auth.requireAuth, ah(async (req, res) => {
    const chatId = toId(req.params.id);
    if (!chatId || !(await repo.isMember(db, chatId, req.user.id))) return fail(res, 404, 'not_found', 'Чат не найден.');
    const body = req.body || {};
    const raw = body.text;
    const text = typeof raw === 'string' ? raw.replace(/\r\n/g, '\n').trim() : '';
    const att = validateAttachment(body.attachment);
    if (!att.ok) return fail(res, 400, 'validation', att.message, 'attachment');
    if (!text && !att.attachment) return fail(res, 400, 'validation', 'Сообщение не может быть пустым.', 'text');
    if (text.length > MAX_MESSAGE) return fail(res, 400, 'validation', 'Слишком длинное сообщение — до ' + MAX_MESSAGE + ' символов.', 'text');
    const message = await repo.insertMessage(chatId, req.user.id, text, att.attachment);
    const ids = await repo.memberIds(chatId);
    for (const uid of ids) {
      const chat = await repo.chatPayloadFor(chatId, uid);
      hub.broadcastToUsers([uid], { type: 'message:new', chatId, message, chat });
    }
    void deliverPush(ids, {
      kind: 'chat', chatId, tag: 'chat-' + chatId,
      title: req.user.display_name || ('#' + req.user.username), body: pushPreview(message), senderId: req.user.id
    });
    if (bots) { try { await bots.onChatMessage(chatId, message); } catch (err) { console.error('[bots] ошибка обработки сообщения:', (err && err.message) || err); } }
    const chat = await repo.chatPayloadFor(chatId, req.user.id);
    res.status(201).json({ message, chat });
  }));

  api.post('/chats/:id/read', auth.requireAuth, ah(async (req, res) => {
    const chatId = toId(req.params.id);
    if (!chatId || !(await repo.isMember(db, chatId, req.user.id))) return fail(res, 404, 'not_found', 'Чат не найден.');
    const rawId = (req.body || {}).messageId;
    const mid = toId(rawId);
    const lastReadMessageId = await repo.markRead(chatId, req.user.id, mid);
    const ids = await repo.memberIds(chatId);
    hub.broadcastToUsers(ids, { type: 'message:read', chatId, userId: req.user.id, lastReadMessageId });
    res.json({ lastReadMessageId });
  }));

  /* ---------- Аватарки ---------- */
  // В нативном приложении картинки грузятся тегом <img>, который не умеет заголовок Authorization,
  // поэтому для этого маршрута допускается токен в query (?token=…).
  api.get('/avatars/:id', ah(async (req, res, next) => {
    if (!req.user && typeof req.query.token === 'string' && req.query.token) {
      req.user = await auth.userByToken(db, req.query.token);
    }
    next();
  }), auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const av = id ? await repo.getAvatar(id) : null;
    if (!av) return fail(res, 404, 'not_found', 'Изображение не найдено.');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.type(av.mime);
    res.send(av.data);
  }));

  api.post('/me/avatar', auth.requireAuth, rawUpload, ah(async (req, res) => {
    const img = readImage(req); if (img.status) return fail(res, img.status, img.code, img.message, img.field);
    const newId = await repo.createAvatar(img.mime, img.buf);
    const oldId = req.user.avatar_id || null;
    const row = await repo.updateProfile(req.user.id, { avatarId: newId });
    await repo.deleteAvatarIfUnused(oldId);
    const user = publicUser(row);
    hub.broadcastAll({ type: 'profile:update', user });
    res.status(201).json({ user });
  }));

  api.delete('/me/avatar', auth.requireAuth, ah(async (req, res) => {
    const oldId = req.user.avatar_id || null;
    const row = await repo.updateProfile(req.user.id, { avatarId: null });
    await repo.deleteAvatarIfUnused(oldId);
    const user = publicUser(row);
    hub.broadcastAll({ type: 'profile:update', user });
    res.json({ user });
  }));

  /* ---------- Аватарки чатов, каналов и сообществ ---------- */
  async function chatAvatarRoute(req, res, remove) {
    const chatId = toId(req.params.id);
    if (!chatId || !(await repo.isMember(db, chatId, req.user.id))) return fail(res, 404, 'not_found', 'Чат не найден.');
    const row = (await db.query('select kind, avatar_id::int as avatar_id from chats where id = $1', [chatId])).rows[0];
    if (!row) return fail(res, 404, 'not_found', 'Чат не найден.');
    if (row.kind !== 'group') return fail(res, 400, 'not_group_avatar', 'Фото можно менять только у групповых чатов: у личного чата фото берётся из профиля собеседника.');
    let newId = null;
    if (!remove) {
      const img = readImage(req); if (img.status) return fail(res, img.status, img.code, img.message, img.field);
      newId = await repo.createAvatar(img.mime, img.buf);
    }
    await db.query('update chats set avatar_id = $2 where id = $1', [chatId, newId]);
    await repo.deleteAvatarIfUnused(row.avatar_id);
    await pushChatToMembers(chatId, 'chat:update');
    const chat = await repo.chatPayloadFor(chatId, req.user.id);
    res.status(remove ? 200 : 201).json({ chat });
  }
  api.post('/chats/:id/avatar', auth.requireAuth, rawUpload, ah(async (req, res) => { await chatAvatarRoute(req, res, false); }));
  api.delete('/chats/:id/avatar', auth.requireAuth, ah(async (req, res) => { await chatAvatarRoute(req, res, true); }));

  async function broadcastChannelToSubscribers(channelId, type) {
    const subs = await repo.channelSubscriberIds(channelId);
    for (const uid of subs) {
      const channel = await repo.getChannelPayload(channelId, uid);
      if (channel) hub.broadcastToUsers([uid], { type, channel });
    }
    return subs;
  }

  /* ---------- Каналы ---------- */
  api.get('/channels', auth.requireAuth, ah(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    const all = await repo.listChannels(req.user.id, {});
    const channels = q ? await repo.listChannels(req.user.id, { q }) : all;
    res.json({ channels, total: all.length });
  }));

  api.post('/channels', auth.requireAuth, ah(async (req, res) => {
    const b = req.body || {};
    const title = typeof b.title === 'string' ? b.title.trim().replace(/\s+/g, ' ') : '';
    if (title.length < 1 || title.length > MAX_TITLE) return fail(res, 400, 'validation', 'Название канала: от 1 до ' + MAX_TITLE + ' символов.', 'title');
    const description = typeof b.description === 'string' ? b.description.trim() : '';
    if (description.length > MAX_DESCRIPTION) return fail(res, 400, 'validation', 'Описание канала: не длиннее ' + MAX_DESCRIPTION + ' символов.', 'description');
    const id = await repo.createChannel(req.user.id, { title, description, color: pickColor(b.color) });
    const channel = await repo.getChannelPayload(id, req.user.id);
    hub.broadcastAll({ type: 'catalog:update' });
    res.status(201).json({ channel });
  }));

  api.get('/channels/:id', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const channel = id ? await repo.getChannelPayload(id, req.user.id) : null;
    if (!channel) return fail(res, 404, 'not_found', 'Канал не найден.');
    res.json({ channel });
  }));

  api.post('/channels/:id/subscribe', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    if (!id || !(await repo.getChannelRow(id))) return fail(res, 404, 'not_found', 'Канал не найден.');
    await repo.subscribeChannel(id, req.user.id);
    const channel = await repo.getChannelPayload(id, req.user.id);
    hub.broadcastToUsers([req.user.id], { type: 'channel:update', channel });
    hub.broadcastAll({ type: 'catalog:update' });
    res.json({ channel });
  }));

  api.post('/channels/:id/unsubscribe', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getChannelRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Канал не найден.');
    if (row.owner_id === req.user.id) return fail(res, 400, 'owner_cannot_leave', 'Вы владелец канала — отписаться нельзя. Канал можно удалить.');
    await repo.unsubscribeChannel(id, req.user.id);
    const channel = await repo.getChannelPayload(id, req.user.id);
    hub.broadcastToUsers([req.user.id], { type: 'channel:update', channel });
    res.json({ channel });
  }));

  api.delete('/channels/:id', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getChannelRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Канал не найден.');
    if (row.owner_id !== req.user.id) return fail(res, 403, 'forbidden', 'Удалить канал может только его владелец.');
    const subs = await repo.channelSubscriberIds(id);
    await db.query('delete from channels where id = $1', [id]);
    await repo.deleteAvatarIfUnused(row.avatar_id);
    hub.broadcastToUsers(subs, { type: 'channel:removed', channelId: id });
    hub.broadcastAll({ type: 'catalog:update' });
    res.json({ ok: true });
  }));

  api.get('/channels/:id/messages', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    if (!id || !(await repo.getChannelRow(id))) return fail(res, 404, 'not_found', 'Канал не найден.');
    const q = req.query || {};
    res.json(await repo.listChannelMessages(id, { before: toId(q.before), after: toId(q.after), limit: toId(q.limit) || 50 }));
  }));

  api.post('/channels/:id/messages', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getChannelRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Канал не найден.');
    if (row.owner_id !== req.user.id) return fail(res, 403, 'forbidden', 'Публиковать в канале может только владелец.');
    const body = req.body || {};
    const raw = body.text;
    const text = typeof raw === 'string' ? raw.replace(/\r\n/g, '\n').trim() : '';
    const att = validateAttachment(body.attachment);
    if (!att.ok) return fail(res, 400, 'validation', att.message, 'attachment');
    if (!text && !att.attachment) return fail(res, 400, 'validation', 'Пост не может быть пустым.', 'text');
    if (text.length > MAX_MESSAGE) return fail(res, 400, 'validation', 'Слишком длинный пост — до ' + MAX_MESSAGE + ' символов.', 'text');
    const message = await repo.insertChannelMessage(id, req.user.id, text, att.attachment);
    const subs = await repo.channelSubscriberIds(id);
    for (const uid of new Set(subs)) {
      const channel = await repo.getChannelPayload(id, uid);
      if (channel) hub.broadcastToUsers([uid], { type: 'channel:message', channelId: id, message, channel });
    }
    void deliverPush(subs, {
      kind: 'channel', chatId: 0, tag: 'channel-' + id,
      title: row.title || 'Канал', body: pushPreview(message), senderId: req.user.id
    });
    const channel = await repo.getChannelPayload(id, req.user.id);
    res.status(201).json({ message, channel });
  }));

  api.post('/channels/:id/read', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const cur = id ? await repo.getChannelPayload(id, req.user.id) : null;
    if (!cur) return fail(res, 404, 'not_found', 'Канал не найден.');
    if (!cur.subscribed) return fail(res, 409, 'not_subscribed', 'Сначала подпишитесь на канал.');
    const lastReadMessageId = await repo.markChannelRead(id, req.user.id, toId((req.body || {}).messageId));
    const channel = await repo.getChannelPayload(id, req.user.id);
    hub.broadcastToUsers([req.user.id], { type: 'channel:update', channel });
    res.json({ lastReadMessageId, channel });
  }));

  async function channelAvatarRoute(req, res, remove) {
    const id = toId(req.params.id);
    const row = id ? await repo.getChannelRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Канал не найден.');
    if (row.owner_id !== req.user.id) return fail(res, 403, 'forbidden', 'Менять аватар канала может только владелец.');
    let newId = null;
    if (!remove) {
      const img = readImage(req); if (img.status) return fail(res, img.status, img.code, img.message, img.field);
      newId = await repo.createAvatar(img.mime, img.buf);
    }
    await repo.updateChannel(id, { avatarId: newId });
    await repo.deleteAvatarIfUnused(row.avatar_id);
    await broadcastChannelToSubscribers(id, 'channel:update');
    res.status(remove ? 200 : 201).json({ channel: await repo.getChannelPayload(id, req.user.id) });
  }
  api.post('/channels/:id/avatar', auth.requireAuth, rawUpload, ah(async (req, res) => { await channelAvatarRoute(req, res, false); }));
  api.delete('/channels/:id/avatar', auth.requireAuth, ah(async (req, res) => { await channelAvatarRoute(req, res, true); }));

  /* ---------- Сообщества ---------- */
  async function pushCommunityToMembers(communityId) {
    const ids = await repo.communityMemberIds(communityId);
    for (const uid of ids) {
      const community = await repo.getCommunityPayload(communityId, uid);
      if (community) hub.broadcastToUsers([uid], { type: 'community:update', community });
    }
    return ids;
  }
  async function broadcastChatToAllMembers(chatId, type) {
    const ids = await repo.memberIds(chatId);
    for (const uid of ids) {
      const chat = await repo.chatPayloadFor(chatId, uid);
      if (chat) hub.broadcastToUsers([uid], { type, chat });
    }
  }
  async function communityChatIds(communityId) {
    return (await db.query('select id::int as id from chats where community_id = $1 order by id', [communityId])).rows.map((r) => r.id);
  }

  api.get('/communities', auth.requireAuth, ah(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    const all = await repo.listCommunities(req.user.id, {});
    const communities = q ? await repo.listCommunities(req.user.id, { q }) : all;
    res.json({ communities, total: all.length });
  }));

  api.post('/communities', auth.requireAuth, ah(async (req, res) => {
    const b = req.body || {};
    const title = typeof b.title === 'string' ? b.title.trim().replace(/\s+/g, ' ') : '';
    if (title.length < 1 || title.length > MAX_TITLE) return fail(res, 400, 'validation', 'Название сообщества: от 1 до ' + MAX_TITLE + ' символов.', 'title');
    const description = typeof b.description === 'string' ? b.description.trim() : '';
    if (description.length > MAX_DESCRIPTION) return fail(res, 400, 'validation', 'Описание сообщества: не длиннее ' + MAX_DESCRIPTION + ' символов.', 'description');
    const rawIds = Array.isArray(b.memberIds) ? b.memberIds : [];
    const ids = Array.from(new Set(rawIds.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n !== req.user.id)));
    if (ids.length > 50) return fail(res, 400, 'validation', 'На старте в сообществе может быть не больше 50 участников.', 'memberIds');
    if (ids.length) {
      const existing = await repo.existingUserIds(ids);
      if (existing.length !== ids.length) return fail(res, 400, 'validation', 'Один из выбранных пользователей не найден.', 'memberIds');
    }
    const communityId = await repo.createCommunity(req.user.id, { title, description, color: pickColor(b.color) });
    for (const uid of ids) await repo.joinCommunity(communityId, uid);
    const chatId = await repo.createCommunityChat(communityId, req.user.id, 'Общий чат', [req.user.id].concat(ids));
    await pushChatToMembers(chatId, 'chat:new');
    await pushCommunityToMembers(communityId);
    hub.broadcastAll({ type: 'catalog:update' });
    const community = await repo.getCommunityPayload(communityId, req.user.id);
    if (community && community.isMember) community.members = await repo.listCommunityMembers(communityId);
    res.status(201).json({ community, chatId });
  }));

  api.get('/communities/:id', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    if (!id) return fail(res, 404, 'not_found', 'Сообщество не найдено.');
    const community = await repo.getCommunityPayload(id, req.user.id);
    if (!community) return fail(res, 404, 'not_found', 'Сообщество не найдено.');
    if (community.isMember) {
      community.members = await repo.listCommunityMembers(id);
      community.chats = await communityChatIds(id).then(async (chatIds) => {
        const my = await repo.chatsForUser(req.user.id);
        return my.filter((c) => c.communityId === id);
      });
    }
    res.json({ community });
  }));

  api.post('/communities/:id/join', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const cur = id ? await repo.getCommunityPayload(id, req.user.id) : null;
    if (!cur) return fail(res, 404, 'not_found', 'Сообщество не найдено.');
    if (!cur.isMember) {
      await repo.joinCommunity(id, req.user.id);
      const chatIds = await communityChatIds(id);
      for (const chatId of chatIds) {
        await db.query('insert into chat_members (chat_id, user_id) values ($1, $2) on conflict do nothing', [chatId, req.user.id]);
        const chat = await repo.chatPayloadFor(chatId, req.user.id);
        if (chat) hub.broadcastToUsers([req.user.id], { type: 'chat:new', chat });
        await broadcastChatToAllMembers(chatId, 'chat:update');
      }
      await pushCommunityToMembers(id);
      hub.broadcastAll({ type: 'catalog:update' });
    }
    const community = await repo.getCommunityPayload(id, req.user.id);
    if (community && community.isMember) community.members = await repo.listCommunityMembers(id);
    res.json({ community });
  }));

  api.post('/communities/:id/leave', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getCommunityRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Сообщество не найдено.');
    const role = await repo.communityRole(id, req.user.id);
    if (!role) return fail(res, 404, 'not_found', 'Сообщество не найдено.');
    if (role === 'owner') return fail(res, 400, 'owner_cannot_leave', 'Вы владелец сообщества — покинуть его нельзя. Сообщество можно удалить.');
    const chatIds = await communityChatIds(id);
    await repo.removeCommunityMember(id, req.user.id);
    for (const chatId of chatIds) {
      hub.broadcastToUsers([req.user.id], { type: 'chat:removed', chatId });
      await broadcastChatToAllMembers(chatId, 'chat:update');
    }
    await pushCommunityToMembers(id);
    hub.broadcastToUsers([req.user.id], { type: 'community:removed', communityId: id });
    hub.broadcastAll({ type: 'catalog:update' });
    res.json({ ok: true });
  }));

  api.post('/communities/:id/members', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getCommunityRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Сообщество не найдено.');
    if (row.owner_id !== req.user.id) return fail(res, 403, 'forbidden', 'Добавлять участников может только владелец сообщества.');
    const rawIds = Array.isArray((req.body || {}).userIds) ? req.body.userIds : [];
    const ids = Array.from(new Set(rawIds.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n !== req.user.id)));
    if (!ids.length) return fail(res, 400, 'validation', 'Выберите хотя бы одного пользователя.', 'userIds');
    if (ids.length > 50) return fail(res, 400, 'validation', 'За раз можно добавить не больше 50 участников.', 'userIds');
    const existing = await repo.existingUserIds(ids);
    if (existing.length !== ids.length) return fail(res, 400, 'validation', 'Один из выбранных пользователей не найден.', 'userIds');
    const curIds = new Set(await repo.communityMemberIds(id));
    const chatIds = await communityChatIds(id);
    const added = [];
    for (const uid of ids) {
      if (curIds.has(uid)) continue;
      await repo.joinCommunity(id, uid);
      added.push(uid);
      for (const chatId of chatIds) {
        await db.query('insert into chat_members (chat_id, user_id) values ($1, $2) on conflict do nothing', [chatId, uid]);
        const chat = await repo.chatPayloadFor(chatId, uid);
        if (chat) hub.broadcastToUsers([uid], { type: 'chat:new', chat });
      }
    }
    if (added.length) {
      for (const chatId of chatIds) await broadcastChatToAllMembers(chatId, 'chat:update');
      await pushCommunityToMembers(id);
      hub.broadcastAll({ type: 'catalog:update' });
    }
    const community = await repo.getCommunityPayload(id, req.user.id);
    if (community && community.isMember) community.members = await repo.listCommunityMembers(id);
    res.json({ community, added: added.length });
  }));

  api.post('/communities/:id/chats', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getCommunityRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Сообщество не найдено.');
    if (row.owner_id !== req.user.id) return fail(res, 403, 'forbidden', 'Создавать чаты в сообществе может только владелец.');
    const title = typeof (req.body || {}).title === 'string' ? req.body.title.trim().replace(/\s+/g, ' ') : '';
    if (title.length < 1 || title.length > MAX_TITLE) return fail(res, 400, 'validation', 'Название чата: от 1 до ' + MAX_TITLE + ' символов.', 'title');
    const memberIdsList = await repo.communityMemberIds(id);
    const chatId = await repo.createCommunityChat(id, req.user.id, title, memberIdsList);
    await pushChatToMembers(chatId, 'chat:new');
    await pushCommunityToMembers(id);
    hub.broadcastAll({ type: 'catalog:update' });
    res.status(201).json({ chat: await repo.chatPayloadFor(chatId, req.user.id), chatId });
  }));

  api.delete('/communities/:id', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getCommunityRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Сообщество не найдено.');
    if (row.owner_id !== req.user.id) return fail(res, 403, 'forbidden', 'Удалить сообщество может только владелец.');
    const memberIdsList = await repo.communityMemberIds(id);
    const chatIds = await communityChatIds(id);
    await db.query('update chats set community_id = null where community_id = $1', [id]);
    await db.query('delete from communities where id = $1', [id]);
    await repo.deleteAvatarIfUnused(row.avatar_id);
    for (const chatId of chatIds) await broadcastChatToAllMembers(chatId, 'chat:update');
    hub.broadcastToUsers(memberIdsList, { type: 'community:removed', communityId: id });
    hub.broadcastAll({ type: 'catalog:update' });
    res.json({ ok: true });
  }));

  async function communityAvatarRoute(req, res, remove) {
    const id = toId(req.params.id);
    const row = id ? await repo.getCommunityRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Сообщество не найдено.');
    if (row.owner_id !== req.user.id) return fail(res, 403, 'forbidden', 'Менять аватар сообщества может только владелец.');
    let newId = null;
    if (!remove) {
      const img = readImage(req); if (img.status) return fail(res, img.status, img.code, img.message, img.field);
      newId = await repo.createAvatar(img.mime, img.buf);
    }
    await repo.updateCommunity(id, { avatarId: newId });
    await repo.deleteAvatarIfUnused(row.avatar_id);
    await pushCommunityToMembers(id);
    res.status(remove ? 200 : 201).json({ community: await repo.getCommunityPayload(id, req.user.id) });
  }
  api.post('/communities/:id/avatar', auth.requireAuth, rawUpload, ah(async (req, res) => { await communityAvatarRoute(req, res, false); }));
  api.delete('/communities/:id/avatar', auth.requireAuth, ah(async (req, res) => { await communityAvatarRoute(req, res, true); }));

  /* ---------- Серверы (как в Discord) ---------- */
  async function broadcastServerToMembers(serverId, type) {
    const ids = await repo.serverMemberIds(serverId);
    for (const uid of ids) {
      const server = await repo.getServerPayload(serverId, uid);
      if (server) hub.broadcastToUsers([uid], { type, server });
    }
    return ids;
  }

  async function notifyServerRemoved(serverId, userIds) {
    hub.broadcastToUsers(userIds, { type: 'server:removed', serverId });
  }

  async function serverCanManage(serverId, user) {
    if (user.is_admin) return true;
    const row = await repo.getServerRow(serverId);
    if (!row) return false;
    if (row.owner_id === user.id) return true;
    return (await repo.serverRole(serverId, user.id)) === 'admin';
  }

  api.get('/servers', auth.requireAuth, ah(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    const servers = await repo.listServers(req.user.id, q ? { q } : {});
    res.json({ servers, total: servers.length });
  }));

  api.post('/servers', auth.requireAuth, ah(async (req, res) => {
    const b = req.body || {};
    const title = typeof b.title === 'string' ? b.title.trim().replace(/\s+/g, ' ') : '';
    if (title.length < 1 || title.length > MAX_TITLE) return fail(res, 400, 'validation', 'Название сервера: от 1 до ' + MAX_TITLE + ' символов.', 'title');
    const description = typeof b.description === 'string' ? b.description.trim() : '';
    if (description.length > MAX_DESCRIPTION) return fail(res, 400, 'validation', 'Описание сервера: не длиннее ' + MAX_DESCRIPTION + ' символов.', 'description');
    const tagNorm = normServerTag(b.tag);
    if (!tagNorm.ok) return fail(res, 400, 'validation', 'Тег сервера: 1–8 символов — буквы, цифры или «_», без пробелов.', 'tag');
    const serverId = await repo.createServer(req.user.id, { title, description, color: pickColor(b.color), tag: tagNorm.tag || null });
    const server = await repo.getServerPayload(serverId, req.user.id);
    hub.broadcastAll({ type: 'catalog:update' });
    res.status(201).json({ server });
  }));

  api.post('/servers/join', auth.requireAuth, ah(async (req, res) => {
    const code = typeof (req.body || {}).code === 'string' ? req.body.code.trim() : '';
    if (!code || code.length > 64) return fail(res, 400, 'validation', 'Введите код или ссылку-приглашение.', 'code');
    const row = await repo.findServerByInvite(code);
    if (!row) return fail(res, 404, 'server_not_found', 'Сервер с таким кодом не найден.');
    const already = await repo.serverRole(row.id, req.user.id);
    const added = already ? false : await repo.joinServer(row.id, req.user.id);
    if (added) {
      hub.broadcastToUsers([req.user.id], { type: 'server:new', server: await repo.getServerPayload(row.id, req.user.id) });
      await broadcastServerToMembers(row.id, 'server:update');
    }
    const server = await repo.getServerPayload(row.id, req.user.id);
    res.status(added ? 201 : 200).json({ server, added });
  }));

  api.get('/servers/:id', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const server = id ? await repo.getServerPayload(id, req.user.id) : null;
    if (!server) return fail(res, 404, 'not_found', 'Сервер не найден.');
    if (server.isMember) server.members = await repo.listServerMembers(id);
    res.json({ server });
  }));

  api.post('/servers/:id/join', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getServerRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Сервер не найден.');
    const already = await repo.serverRole(id, req.user.id);
    const added = already ? false : await repo.joinServer(id, req.user.id);
    if (added) {
      hub.broadcastToUsers([req.user.id], { type: 'server:new', server: await repo.getServerPayload(id, req.user.id) });
      await broadcastServerToMembers(id, 'server:update');
    }
    const server = await repo.getServerPayload(id, req.user.id);
    if (server && server.isMember) server.members = await repo.listServerMembers(id);
    res.status(added ? 201 : 200).json({ server, added });
  }));

  api.post('/servers/:id/leave', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getServerRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Сервер не найден.');
    const role = await repo.serverRole(id, req.user.id);
    if (!role) return fail(res, 404, 'not_found', 'Сервер не найден.');
    if (role === 'owner') return fail(res, 400, 'owner_cannot_leave', 'Вы владелец сервера — покинуть его нельзя. Сервер можно удалить.');
    await repo.removeServerMember(id, req.user.id);
    hub.broadcastToUsers([req.user.id], { type: 'server:removed', serverId: id });
    await broadcastServerToMembers(id, 'server:update');
    hub.broadcastAll({ type: 'catalog:update' });
    const fresh = await repo.getUserById(req.user.id);
    if (fresh) hub.broadcastAll({ type: 'profile:update', user: publicUser(fresh) });
    res.json({ ok: true });
  }));

  api.patch('/servers/:id', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getServerRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Сервер не найден.');
    if (!(await serverCanManage(id, req.user))) return fail(res, 403, 'forbidden', 'Менять сервер могут владелец и администраторы сервера.');
    const b = req.body || {};
    const patch = {};
    if (b.title !== undefined) {
      const title = typeof b.title === 'string' ? b.title.trim().replace(/\s+/g, ' ') : '';
      if (title.length < 1 || title.length > MAX_TITLE) return fail(res, 400, 'validation', 'Название сервера: от 1 до ' + MAX_TITLE + ' символов.', 'title');
      patch.title = title;
    }
    if (b.description !== undefined) {
      const description = typeof b.description === 'string' ? b.description.trim() : '';
      if (description.length > MAX_DESCRIPTION) return fail(res, 400, 'validation', 'Описание сервера: не длиннее ' + MAX_DESCRIPTION + ' символов.', 'description');
      patch.description = description;
    }
    if (b.color !== undefined) patch.color = pickColor(b.color);
    if (b.tag !== undefined) {
      const tagNorm = normServerTag(b.tag);
      if (!tagNorm.ok) return fail(res, 400, 'validation', 'Тег сервера: 1–8 символов — буквы, цифры или «_», без пробелов.', 'tag');
      patch.tag = tagNorm.tag || null;
    }
    if (!Object.keys(patch).length) return fail(res, 400, 'validation', 'Нечего сохранять.');
    await repo.updateServer(id, patch);
    await broadcastServerToMembers(id, 'server:update');
    hub.broadcastAll({ type: 'catalog:update' });
    if (patch.tag !== undefined) {
      // Участники, показывающие тег этого сервера, получают обновлённый профиль.
      const holders = await repo.tagHolderIds(id);
      for (const uid of holders) {
        const fresh = await repo.getUserById(uid);
        if (fresh) hub.broadcastAll({ type: 'profile:update', user: publicUser(fresh) });
      }
    }
    const server = await repo.getServerPayload(id, req.user.id);
    if (server && server.isMember) server.members = await repo.listServerMembers(id);
    res.json({ server });
  }));

  api.delete('/servers/:id', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getServerRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Сервер не найден.');
    if (row.owner_id !== req.user.id && !req.user.is_admin) return fail(res, 403, 'forbidden', 'Удалить сервер может только его владелец.');
    const ids = await repo.serverMemberIds(id);
    await db.query('delete from servers where id = $1', [id]);
    await notifyServerRemoved(id, ids);
    hub.broadcastAll({ type: 'catalog:update' });
    res.json({ ok: true });
  }));

  api.post('/servers/:id/channels', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getServerRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Сервер не найден.');
    if (!(await serverCanManage(id, req.user))) return fail(res, 403, 'forbidden', 'Создавать каналы могут владелец и администраторы сервера.');
    const b = req.body || {};
    const title = typeof b.title === 'string' ? b.title.trim().replace(/\s+/g, ' ').replace(/^#+/, '').trim() : '';
    if (title.length < 1 || title.length > MAX_TITLE) return fail(res, 400, 'validation', 'Название канала: от 1 до ' + MAX_TITLE + ' символов.', 'title');
    const description = typeof b.description === 'string' ? b.description.trim() : '';
    if (description.length > MAX_DESCRIPTION) return fail(res, 400, 'validation', 'Описание канала: не длиннее ' + MAX_DESCRIPTION + ' символов.', 'description');
    const channelId = await repo.createServerChannel(id, { title, description });
    await broadcastServerToMembers(id, 'server:update');
    hub.broadcastAll({ type: 'catalog:update' });
    const server = await repo.getServerPayload(id, req.user.id);
    res.status(201).json({ server, channelId });
  }));

  api.patch('/servers/channels/:cid', auth.requireAuth, ah(async (req, res) => {
    const ch = await repo.getServerChannelRow(toId(req.params.cid));
    if (!ch) return fail(res, 404, 'not_found', 'Канал не найден.');
    if (!(await serverCanManage(ch.server_id, req.user))) return fail(res, 403, 'forbidden', 'Менять каналы могут владелец и администраторы сервера.');
    const b = req.body || {};
    const patch = {};
    if (b.title !== undefined) {
      const title = typeof b.title === 'string' ? b.title.trim().replace(/\s+/g, ' ').replace(/^#+/, '').trim() : '';
      if (title.length < 1 || title.length > MAX_TITLE) return fail(res, 400, 'validation', 'Название канала: от 1 до ' + MAX_TITLE + ' символов.', 'title');
      patch.title = title;
    }
    if (b.description !== undefined) {
      const description = typeof b.description === 'string' ? b.description.trim() : '';
      if (description.length > MAX_DESCRIPTION) return fail(res, 400, 'validation', 'Описание канала: не длиннее ' + MAX_DESCRIPTION + ' символов.', 'description');
      patch.description = description;
    }
    if (!Object.keys(patch).length) return fail(res, 400, 'validation', 'Нечего сохранять.');
    await repo.updateServerChannel(ch.id, patch);
    await broadcastServerToMembers(ch.server_id, 'server:update');
    res.json({ ok: true });
  }));

  api.delete('/servers/channels/:cid', auth.requireAuth, ah(async (req, res) => {
    const ch = await repo.getServerChannelRow(toId(req.params.cid));
    if (!ch) return fail(res, 404, 'not_found', 'Канал не найден.');
    if (!(await serverCanManage(ch.server_id, req.user))) return fail(res, 403, 'forbidden', 'Удалять каналы могут владелец и администраторы сервера.');
    if ((await repo.countServerChannels(ch.server_id)) <= 1) return fail(res, 400, 'last_channel', 'В сервере должен остаться хотя бы один канал.');
    await repo.deleteServerChannel(ch.id);
    const ids = await repo.serverMemberIds(ch.server_id);
    for (const uid of ids) {
      const server = await repo.getServerPayload(ch.server_id, uid);
      hub.broadcastToUsers([uid], { type: 'server:update', server, removedChannelId: ch.id });
    }
    res.json({ ok: true, removedChannelId: ch.id });
  }));

  api.get('/servers/channels/:cid/messages', auth.requireAuth, ah(async (req, res) => {
    const ch = await repo.getServerChannelRow(toId(req.params.cid));
    if (!ch) return fail(res, 404, 'not_found', 'Канал не найден.');
    if (!(await repo.serverRole(ch.server_id, req.user.id))) return fail(res, 403, 'forbidden', 'Вы не участник этого сервера.');
    const q = req.query || {};
    res.json(await repo.listServerMessages(ch.id, { before: toId(q.before), after: toId(q.after), limit: toId(q.limit) || 50 }));
  }));

  api.post('/servers/channels/:cid/messages', auth.requireAuth, ah(async (req, res) => {
    const ch = await repo.getServerChannelRow(toId(req.params.cid));
    if (!ch) return fail(res, 404, 'not_found', 'Канал не найден.');
    if (!(await repo.serverRole(ch.server_id, req.user.id))) return fail(res, 403, 'forbidden', 'Писать в канале могут только участники сервера.');
    const body = req.body || {};
    const raw = body.text;
    const text = typeof raw === 'string' ? raw.replace(/\r\n/g, '\n').trim() : '';
    const att = validateAttachment(body.attachment);
    if (!att.ok) return fail(res, 400, 'validation', att.message, 'attachment');
    if (!text && !att.attachment) return fail(res, 400, 'validation', 'Сообщение не может быть пустым.', 'text');
    if (text.length > MAX_MESSAGE) return fail(res, 400, 'validation', 'Слишком длинное сообщение — до ' + MAX_MESSAGE + ' символов.', 'text');
    const message = await repo.insertServerMessage(ch.id, req.user.id, text, att.attachment);
    const ids = await repo.serverMemberIds(ch.server_id);
    for (const uid of ids) {
      const server = await repo.getServerPayload(ch.server_id, uid);
      if (server) hub.broadcastToUsers([uid], { type: 'server:message', serverId: ch.server_id, channelId: ch.id, message, server });
    }
    void deliverPush(ids, {
      kind: 'server', chatId: 0, tag: 'server-' + ch.id,
      title: (ch.title ? '#' + ch.title : 'Сервер'), body: pushPreview(message), senderId: req.user.id
    });
    res.status(201).json({ message });
  }));

  api.post('/servers/channels/:cid/read', auth.requireAuth, ah(async (req, res) => {
    const ch = await repo.getServerChannelRow(toId(req.params.cid));
    if (!ch) return fail(res, 404, 'not_found', 'Канал не найден.');
    if (!(await repo.serverRole(ch.server_id, req.user.id))) return fail(res, 403, 'forbidden', 'Вы не участник этого сервера.');
    const lastReadMessageId = await repo.markServerChannelRead(ch.id, req.user.id, toId((req.body || {}).messageId));
    const server = await repo.getServerPayload(ch.server_id, req.user.id);
    hub.broadcastToUsers([req.user.id], { type: 'server:update', server });
    res.json({ lastReadMessageId, server });
  }));

  api.post('/servers/:id/members', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getServerRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Сервер не найден.');
    if (!(await serverCanManage(id, req.user))) return fail(res, 403, 'forbidden', 'Добавлять участников могут владелец и администраторы сервера.');
    const rawIds = Array.isArray((req.body || {}).userIds) ? req.body.userIds : [];
    const ids = Array.from(new Set(rawIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)));
    if (!ids.length) return fail(res, 400, 'validation', 'Выберите хотя бы одного пользователя.', 'userIds');
    if (ids.length > 50) return fail(res, 400, 'validation', 'За раз можно добавить не больше 50 участников.', 'userIds');
    const existing = await repo.existingUserIds(ids);
    if (existing.length !== ids.length) return fail(res, 400, 'validation', 'Один из выбранных пользователей не найден.', 'userIds');
    let added = 0;
    for (const uid of ids) {
      const ok = await repo.joinServer(id, uid);
      if (ok) {
        added++;
        hub.broadcastToUsers([uid], { type: 'server:new', server: await repo.getServerPayload(id, uid) });
        hub.broadcastToUsers([uid], { type: 'catalog:update' });
      }
    }
    if (added) await broadcastServerToMembers(id, 'server:update');
    const server = await repo.getServerPayload(id, req.user.id);
    if (server && server.isMember) server.members = await repo.listServerMembers(id);
    res.json({ server, added });
  }));

  api.post('/servers/:id/members/:uid/role', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const uid = toId(req.params.uid);
    const row = id ? await repo.getServerRow(id) : null;
    if (!row || !uid) return fail(res, 404, 'not_found', 'Сервер не найден.');
    if (row.owner_id !== req.user.id && !req.user.is_admin) return fail(res, 403, 'forbidden', 'Назначать администраторов может только владелец сервера.');
    if (uid === row.owner_id) return fail(res, 400, 'owner_protected', 'Роль владельца сервера изменить нельзя.');
    const role = (req.body || {}).role === 'admin' ? 'admin' : 'member';
    if (!(await repo.setServerMemberRole(id, uid, role))) return fail(res, 404, 'not_found', 'Участник не найден.');
    await broadcastServerToMembers(id, 'server:update');
    const server = await repo.getServerPayload(id, req.user.id);
    if (server && server.isMember) server.members = await repo.listServerMembers(id);
    res.json({ server });
  }));

  api.delete('/servers/:id/members/:uid', auth.requireAuth, ah(async (req, res) => {
    const id = toId(req.params.id);
    const uid = toId(req.params.uid);
    const row = id ? await repo.getServerRow(id) : null;
    if (!row || !uid) return fail(res, 404, 'not_found', 'Сервер не найден.');
    if (row.owner_id === uid) return fail(res, 400, 'owner_protected', 'Владельца сервера нельзя исключить.');
    const myRole = req.user.is_admin ? 'owner' : (row.owner_id === req.user.id ? 'owner' : await repo.serverRole(id, req.user.id));
    if (!myRole) return fail(res, 403, 'forbidden', 'Недостаточно прав.');
    const targetRole = await repo.serverRole(id, uid);
    if (!targetRole) return fail(res, 404, 'not_found', 'Участник не найден.');
    if (targetRole === 'admin' && myRole !== 'owner' && req.user.id !== uid) return fail(res, 403, 'forbidden', 'Исключить администратора сервера может только его владелец.');
    if (myRole !== 'owner' && myRole !== 'admin') return fail(res, 403, 'forbidden', 'Недостаточно прав.');
    await repo.removeServerMember(id, uid);
    hub.broadcastToUsers([uid], { type: 'server:removed', serverId: id });
    await broadcastServerToMembers(id, 'server:update');
    const kickedFresh = await repo.getUserById(uid);
    if (kickedFresh) hub.broadcastAll({ type: 'profile:update', user: publicUser(kickedFresh) });
    const server = await repo.getServerPayload(id, req.user.id);
    if (server && server.isMember) server.members = await repo.listServerMembers(id);
    res.json({ server });
  }));

  /* ---------- Админ-панель ---------- */
  function requireAdmin(req, res, next) {
    if (!req.user) return res.status(401).json({ error: { code: 'unauthorized', message: 'Нужно войти в аккаунт' } });
    if (!req.user.is_admin) return res.status(403).json({ error: { code: 'forbidden', message: 'Раздел доступен только администраторам.' } });
    next();
  }

  api.get('/admin/stats', auth.requireAuth, requireAdmin, ah(async (req, res) => {
    const stats = await repo.adminStats();
    stats.online = hub.onlineIds().length;
    res.json({ stats });
  }));

  api.get('/admin/users', auth.requireAuth, requireAdmin, ah(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 50) : '';
    res.json({ users: await repo.adminListUsers(q) });
  }));

  api.post('/admin/users/:id/admin', auth.requireAuth, requireAdmin, ah(async (req, res) => {
    const id = toId(req.params.id);
    const target = id ? await repo.getUserById(id) : null;
    if (!target) return fail(res, 404, 'user_not_found', 'Пользователь не найден.');
    const isAdmin = !!(req.body || {}).isAdmin;
    if (id === req.user.id && !isAdmin) return fail(res, 400, 'self_demote', 'Нельзя снять права администратора с самого себя.');
    if (!isAdmin && ADMIN_LOGINS.includes(target.username)) return fail(res, 400, 'protected_admin', 'С этого аккаунта нельзя снять права администратора.');
    const user = await repo.adminSetUserFlags(id, { isAdmin });
    hub.broadcastAll({ type: 'profile:update', user });
    res.json({ user });
  }));

  api.post('/admin/users/:id/ban', auth.requireAuth, requireAdmin, ah(async (req, res) => {
    const id = toId(req.params.id);
    const target = id ? await repo.getUserById(id) : null;
    if (!target) return fail(res, 404, 'user_not_found', 'Пользователь не найден.');
    if (id === req.user.id) return fail(res, 400, 'self_ban', 'Нельзя заблокировать самого себя.');
    if (target.is_admin) return fail(res, 400, 'admin_protected', 'Сначала снимите права администратора с этого пользователя.');
    const banned = !!(req.body || {}).banned;
    const user = await repo.adminSetUserFlags(id, { banned });
    if (banned) {
      await db.query('delete from sessions where user_id = $1', [id]);
      hub.disconnectUser(id);
      hub.broadcastAll({ type: 'presence', userId: id, online: false, lastSeenAt: new Date().toISOString() });
    }
    res.json({ user });
  }));

  api.get('/admin/content', auth.requireAuth, requireAdmin, ah(async (req, res) => {
    res.json(await repo.adminListContent());
  }));

  api.delete('/admin/channels/:id', auth.requireAuth, requireAdmin, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getChannelRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Канал не найден.');
    const subs = await repo.channelSubscriberIds(id);
    await db.query('delete from channels where id = $1', [id]);
    await repo.deleteAvatarIfUnused(row.avatar_id);
    hub.broadcastToUsers(subs, { type: 'channel:removed', channelId: id });
    hub.broadcastAll({ type: 'catalog:update' });
    res.json({ ok: true });
  }));

  api.delete('/admin/communities/:id', auth.requireAuth, requireAdmin, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getCommunityRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Сообщество не найдено.');
    const memberIdsList = await repo.communityMemberIds(id);
    const chatIds = await communityChatIds(id);
    await db.query('update chats set community_id = null where community_id = $1', [id]);
    await db.query('delete from communities where id = $1', [id]);
    await repo.deleteAvatarIfUnused(row.avatar_id);
    for (const chatId of chatIds) await broadcastChatToAllMembers(chatId, 'chat:update');
    hub.broadcastToUsers(memberIdsList, { type: 'community:removed', communityId: id });
    hub.broadcastAll({ type: 'catalog:update' });
    res.json({ ok: true });
  }));

  api.delete('/admin/servers/:id', auth.requireAuth, requireAdmin, ah(async (req, res) => {
    const id = toId(req.params.id);
    const row = id ? await repo.getServerRow(id) : null;
    if (!row) return fail(res, 404, 'not_found', 'Сервер не найден.');
    const ids = await repo.serverMemberIds(id);
    await db.query('delete from servers where id = $1', [id]);
    hub.broadcastToUsers(ids, { type: 'server:removed', serverId: id });
    hub.broadcastAll({ type: 'catalog:update' });
    res.json({ ok: true });
  }));

  /* ---------- Поиск ---------- */
  api.get('/search', auth.requireAuth, ah(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    res.json(await repo.searchAll(req.user.id, q));
  }));

  api.use((req, res) => fail(res, 404, 'not_found', 'Не найдено'));
  app.use('/api', api);

  /* ---------- Статика ---------- */
  app.use(express.static(publicDir, {
    index: false,
    etag: true,
    setHeaders(res, filePath) {
      // Без долгого кеша: после деплоя браузер сразу получает новые app.js и styles.css (ETag → 304, если не менялись).
      res.setHeader('Cache-Control', 'no-cache');
    }
  }));
  app.get('/', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(publicDir, 'index.html'));
  });
  app.get(/^(?!\/api(?:\/|$)|\/ws$).*/, (req, res, next) => {
    if (path.extname(req.path)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use((req, res) => {
    res.status(404).type('text/plain; charset=utf-8').send('404 — страница не найдена');
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err && err.type === 'entity.too.large') return fail(res, 413, 'too_large', 'Слишком большой запрос. Аватар — до 512 КБ, остальные запросы — до 32 КБ.');
    if (err && (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400))) return fail(res, 400, 'bad_json', 'Некорректный JSON в запросе.');
    if (err && err.status && err.status < 500) return fail(res, err.status, err.code || 'bad_request', err.message);
    console.error('[http]', (err && err.stack) || err);
    fail(res, 500, 'internal', 'Внутренняя ошибка сервера. Попробуйте ещё раз.');
  });

  return app;
}

module.exports = { createApp };
