/* Modern messenger v2 — клиент. Работает с API /api/* и WebSocket /ws на том же сервере. */
(function () {
  'use strict';

  /* ================= Константы и помощники ================= */
  const ACCENTS = ['#1BA1E2', '#00ABA9', '#008A00', '#60A917', '#A4C400', '#0050EF', '#6A00FF', '#AA00FF', '#F472D0', '#D80073', '#A20025', '#E51400', '#FA6800', '#F0A30A', '#E3C800', '#825A2C', '#6D8764', '#647687', '#76608A', '#87794E'];
  const EMOJIS = ['😀', '😄', '😊', '😉', '😎', '🤔', '😅', '😂', '🥳', '😍', '😘', '😌', '🙂', '😐', '😮', '😢', '😡', '🤯', '😴', '😇', '🤝', '👏', '🙏', '👍', '👌', '💪', '✌️', '🤞', '👋', '🖐️', '🔥', '✨', '🎉', '❤️', '💙', '💚', '💛', '🧡', '💜', '🤍', '🌤️', '🌈', '🚀', '💻', '📱', '📎', '📌', '✅', '❌', '⚡', '☕', '🍕', '🎧', '📷', '💡', '🛠️', '📝', '⏰', '🎯', '📊', '📁', '🔔', '🔍', '🗓️', '✉️'];
  const PREF_KEY = 'mm_prefs_v2';
  const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (id, cls) => '<svg class="ic ' + (cls || '') + '" aria-hidden="true"><use href="#i-' + id + '"/></svg>';
  const pad = (n) => String(n).padStart(2, '0');
  const plural = (n, one, few, many) => {
    const n10 = n % 10, n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return one;
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
    return many;
  };
  const firstInitial = (name) => { const s = String(name || '').trim(); return s ? Array.from(s)[0].toUpperCase() : '?'; };

  function inkFor(hex) {
    let c = String(hex || '#1BA1E2').replace('#', '');
    if (c.length === 3) c = c.split('').map((x) => x + x).join('');
    const rgb = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
    const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    const L = 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
    return L > 0.24 ? '#141414' : '#ffffff';
  }
  function shade(hex, amt) {
    let c = String(hex).replace('#', '');
    if (c.length === 3) c = c.split('').map((x) => x + x).join('');
    const nums = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));
    const to = amt < 0 ? 0 : 255, p = Math.abs(amt);
    return '#' + nums.map((v) => Math.round(v + (to - v) * p).toString(16).padStart(2, '0')).join('');
  }
  function tileVars(color) {
    const ink = inkFor(color);
    const back = ink === '#141414' ? shade(color, 0.16) : shade(color, -0.24);
    return 'style="--tile-bg:' + color + ';--tile-bg-2:' + back + ';--tile-ink:' + ink + '" data-ink="' + (ink === '#141414' ? 'dark' : 'light') + '"';
  }
  function focusSelectorFor(el, root) {
    if (!el || !root.contains(el) || !el.dataset) return null;
    const act = el.dataset.action;
    if (act && el.dataset.id) return '[data-action="' + act + '"][data-id="' + CSS.escape(el.dataset.id) + '"]';
    if (act) return '[data-action="' + act + '"]';
    if (el.id) return '#' + CSS.escape(el.id);
    return null;
  }
  const tsOf = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : Date.now(); };
  const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const dayKey = (t) => { const d = new Date(t); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
  function fmtTime(t) { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fmtDay(t) {
    const diff = Math.round((startOfDay(Date.now()) - startOfDay(t)) / 86400000), d = new Date(t);
    if (diff === 0) return 'Сегодня';
    if (diff === 1) return 'Вчера';
    const y = d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '';
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + y;
  }
  function fmtListTime(t) {
    const diff = Math.round((startOfDay(Date.now()) - startOfDay(t)) / 86400000), d = new Date(t);
    if (diff === 0) return fmtTime(t);
    if (diff === 1) return 'вчера';
    return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + (d.getFullYear() !== new Date().getFullYear() ? '.' + d.getFullYear() : '');
  }
  function fmtLastSeen(iso) {
    if (!iso) return 'не в сети';
    const t = tsOf(iso), diff = Date.now() - t;
    if (diff < 60000) return 'был(а) только что';
    if (diff < 3600000) return 'был(а) ' + Math.floor(diff / 60000) + ' мин назад';
    const d = new Date(t), now = new Date();
    const hm = fmtTime(t);
    if (startOfDay(t) === startOfDay(Date.now())) return 'был(а) сегодня в ' + hm;
    const yesterday = startOfDay(Date.now()) - 86400000;
    if (startOfDay(t) === yesterday) return 'был(а) вчера в ' + hm;
    return 'был(а) ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + (d.getFullYear() !== now.getFullYear() ? ' ' + d.getFullYear() : '');
  }
  function fmtLockDate(d) { return WEEKDAYS[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS[d.getMonth()]; }
  function normalizeText(t) { return String(t).toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim(); }

  /* ================= Состояние ================= */
  const ui = {
    screen: 'auth', pane: null, charms: false, appbar: false, emoji: false,
    confirmLeave: false, authMode: 'login', authBusy: false, authBoot: true,
    peopleQ: '', peopleSeq: 0, search: '', searchSeq: 0, highlight: null, toastChat: null, serverOnline: true,
    loadedChat: null, groupSel: new Set(), groupErr: '', wsReady: false, wsBackoff: 1000, wsTimer: null, pingTimer: null,
    typingSentAt: 0, typingClearAt: 0, persistTyping: new Set(),
    toastChannel: null, toastCommunity: null, channelsQ: '', channelsSeq: 0, channelId: null, channelAppbar: false, confirmDeleteChannel: false,
    communitiesQ: '', communitiesSeq: 0, communityId: null, communityAppbar: false, confirmLeaveCommunity: false, confirmDeleteCommunity: false,
    cSel: new Set(), cUsers: [], cSeq: 0, cQuery: '', addSel: new Set(), addUsers: [], addSeq: 0, addQuery: '',
    channelsTotal: 0, communitiesTotal: 0, chTitle: '', chDesc: '', chColor: null, comTitle: '', comDesc: '', comColor: null,
    comChatTitle: '', paneBusy: false
  };
  const data = {
    user: null, users: new Map(), online: new Set(), chats: new Map(),
    messages: new Map(), hasMore: new Map(), typing: new Map(), drafts: new Map(), pending: [],
    channels: new Map(), communities: new Map(), channelMessages: new Map(), channelHasMore: new Map()
  };
  let prefs;
  try { prefs = Object.assign({ theme: 'dark', accent: '#1BA1E2', sound: true, notifications: true }, JSON.parse(localStorage.getItem(PREF_KEY) || '{}')); }
  catch (e) { prefs = { theme: 'dark', accent: '#1BA1E2', sound: true, notifications: true }; }
  if (!ACCENTS.includes(prefs.accent)) prefs.accent = '#1BA1E2';
  prefs.theme = prefs.theme === 'light' ? 'light' : 'dark';
  function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* хранилище недоступно */ } }

  /* ================= Сеть: API ================= */
  let tempSeq = 0;
  async function api(method, url, body) {
    const opts = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    let res;
    try { res = await fetch(url, opts); }
    catch (e) { const err = new Error('Не удалось связаться с сервером. Проверьте подключение к интернету.'); err.network = true; throw err; }
    let json = null;
    try { json = await res.json(); } catch (e) { /* тело не JSON */ }
    if (!res.ok) {
      const e = (json && json.error) || {};
      const err = new Error(e.message || 'Ошибка сервера (' + res.status + '). Попробуйте ещё раз.');
      err.code = e.code || 'http_' + res.status; err.field = e.field || null; err.fields = e.fields || null; err.status = res.status;
      if (res.status === 401 && url !== '/api/login' && url !== '/api/me' && url !== '/api/logout') handleSessionLost();
      throw err;
    }
    return json || {};
  }

  /* ================= Оформление ================= */
  function applyPrefs() {
    document.body.dataset.theme = prefs.theme;
    document.documentElement.style.setProperty('--accent', prefs.accent);
    document.documentElement.style.setProperty('--accent-ink', inkFor(prefs.accent));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', prefs.theme === 'light' ? '#f2f2f2' : '#111111');
    if (data.user) renderChip();
  }

  /* ================= Звук, копирование, уведомления ================= */
  let audioCtx = null;
  function playDing(force) {
    if (!prefs.sound && !force) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      audioCtx = audioCtx || new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const t = audioCtx.currentTime;
      [[880, 0], [1318.5, 0.13]].forEach(([f, off]) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t + off);
        g.gain.exponentialRampToValueAtTime(0.09, t + off + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.45);
        o.connect(g); g.connect(audioCtx.destination); o.start(t + off); o.stop(t + off + 0.5);
      });
    } catch (e) { /* звук недоступен */ }
  }
  async function copyText(text) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* пробуем запасной путь */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch (e) { return false; }
  }
  let toastTimer = null;
  function showToast(opts) {
    ui.toastChat = opts.chatId || null;
    ui.toastChannel = opts.channelId || null;
    ui.toastCommunity = opts.communityId || null;
    $('#toastTitle').textContent = opts.title || '';
    $('#toastText').textContent = opts.text || '';
    const actionable = !!(opts.chatId || opts.channelId || opts.communityId);
    $('#toastMain').setAttribute('aria-label', actionable ? 'Открыть: ' + (opts.title || '') + '. ' + (opts.text || '') : (opts.title || 'Уведомление'));
    $('#toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 5600);
  }
  function hideToast() { $('#toast').classList.remove('show'); ui.toastChat = null; ui.toastChannel = null; ui.toastCommunity = null; }

  /* ================= WebSocket ================= */
  let ws = null;
  function setServerOnline(v) {
    if (ui.serverOnline === v) return;
    ui.serverOnline = v;
    $('#connBanner').hidden = v;
  }
  function connectWS() {
    clearTimeout(ui.wsTimer);
    if (!data.user) return;
    try { if (ws) { ws.onclose = null; ws.close(); } } catch (e) { /* уже закрыт */ }
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    let sock;
    try { sock = new WebSocket(proto + location.host + '/ws'); } catch (e) { scheduleReconnect(); return; }
    ws = sock;
    sock.onopen = () => {
      if (ws !== sock) return;
      ui.wsReady = true; ui.wsBackoff = 1000; setServerOnline(true);
      clearInterval(ui.pingTimer);
      ui.pingTimer = setInterval(() => sendWS({ type: 'ping', t: Date.now() }), 25000);
      // После переподключения подтягиваем пропущенное.
      refreshChats().catch(() => {});
      resyncOpenChat();
      resyncOpenChannel();
      loadChannels('').catch(() => {});
      loadCommunities('').catch(() => {});
    };
    sock.onmessage = (ev) => {
      if (ws !== sock) return;
      let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
      handleWS(msg);
    };
    sock.onclose = () => {
      if (ws !== sock) return;
      ui.wsReady = false; clearInterval(ui.pingTimer);
      scheduleReconnect();
    };
    sock.onerror = () => { try { sock.close(); } catch (e) { /* уже закрыт */ } };
  }
  function scheduleReconnect() {
    if (!data.user) return;
    clearTimeout(ui.wsTimer);
    ui.wsTimer = setTimeout(async () => {
      if (!navigator.onLine) { setServerOnline(false); scheduleReconnect(); return; }
      try { await api('GET', '/api/me'); }
      catch (e) { if (e.status === 401) return; setServerOnline(false); ui.wsBackoff = Math.min(15000, ui.wsBackoff * 1.6); scheduleReconnect(); return; }
      connectWS();
    }, ui.wsBackoff);
  }
  function sendWS(obj) { if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(obj)); return true; } catch (e) { /* не отправлено */ } } return false; }

  /* ================= Данные: пользователи, чаты, сообщения ================= */
  function upsertUser(u) { if (u && u.id) data.users.set(u.id, Object.assign(data.users.get(u.id) || {}, u)); }
  function rememberChatUsers(chat) {
    if (!chat) return;
    if (chat.peer) upsertUser(Object.assign({}, chat.peer, { online: chat.peer.online }));
    if (Array.isArray(chat.members)) chat.members.forEach((m) => upsertUser(Object.assign({}, m, { online: m.online })));
    if (chat.lastMessage && chat.lastMessage.senderId) upsertUser({ id: chat.lastMessage.senderId, displayName: chat.lastMessage.senderName });
  }
  function chatList() {
    return Array.from(data.chats.values()).sort((a, b) => {
      const ta = a.lastMessage ? tsOf(a.lastMessage.createdAt) : 0, tb = b.lastMessage ? tsOf(b.lastMessage.createdAt) : 0;
      return (tb - ta) || ((b.id || 0) - (a.id || 0));
    });
  }
  function activeChat() { return (ui.screen === 'hub' && ui.loadedChat) ? (data.chats.get(ui.loadedChat) || null) : null; }
  function totalUnread() { let n = 0; data.chats.forEach((c) => { n += c.unread || 0; }); return n; }
  function chatTitle(chat) { return chat ? (chat.title || (chat.peer ? chat.peer.displayName : 'Чат')) : ''; }
  function previewText(chat) {
    const t = chat.typingUser ? (chat.typingUser.name + ' печатает…') : null;
    if (t) return t;
    const m = chat.lastMessage; if (!m) return 'Сообщений пока нет';
    const me = data.user && m.senderId === data.user.id;
    let who = '';
    if (!me && chat.kind === 'group') who = (m.senderName || 'Участник').split(' ')[0] + ': ';
    return (me ? 'Вы: ' : who) + String(m.text || '').replace(/\s+/g, ' ').trim();
  }
  function chatSubtitle(chat) {
    if (chat.typingUser) return chat.typingUser.name + ' печатает…';
    if (chat.kind === 'group') {
      const n = (chat.members || []).length;
      const online = (chat.members || []).filter((m) => uiOnline(m.id, m.online)).length;
      return n + ' ' + plural(n, 'участник', 'участника', 'участников') + ' · ' + (online ? 'в сети ' + online : 'никого нет в сети');
    }
    const p = chat.peer;
    if (!p) return 'собеседник недоступен';
    return uiOnline(p.id, p.online) ? 'в сети' : fmtLastSeen(p && (p.lastSeenAt || (data.users.get(p.id) || {}).lastSeenAt));
  }
  function uiOnline(id, fallback) {
    if (data.user && id === data.user.id) return true;
    if (data.online.size) return data.online.has(id);
    return !!fallback;
  }
  function seenByPeer(chat, messageId) {
    if (!chat || chat.kind !== 'direct' || !chat.peerLastReadMessageId) return false;
    return messageId <= chat.peerLastReadMessageId;
  }
  function chatInviteLink(username) { return location.origin + '/#' + encodeURIComponent(username); }
  function cleanUsername(v) { return String(v == null ? '' : v).trim().toLowerCase().replace(/^[#@\s]+/, ''); }
  // Аватар сущности: загруженная картинка или первая буква имени на цветном фоне.
  function entityAvatar(entity) {
    if (entity && entity.avatarUrl) return '<img src="' + esc(entity.avatarUrl) + '" alt="" loading="lazy">';
    const name = entity ? (entity.displayName || entity.title || entity.name || '?') : '?';
    return esc(firstInitial(name));
  }
  function chatAvatarInner(chat) {
    if (!chat) return '?';
    if (chat.kind === 'group') return entityAvatar({ avatarUrl: chat.avatarUrl, title: chatTitle(chat) });
    return chat.peer ? entityAvatar(chat.peer) : esc(firstInitial(chatTitle(chat)));
  }
  function entityColor(entity, fallback) { return (entity && (entity.color || entity.avatarColor)) || fallback || '#647687'; }
  function avatarSpan(cls, entity, extra) {
    const color = entityColor(entity);
    return '<span class="' + cls + '" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar(entity) + (extra || '') + '</span>';
  }
  /* Каналы и сообщества: общие помощники */
  function subscribedChannels() {
    return Array.from(data.channels.values()).filter((ch) => ch.subscribed).sort((a, b) => {
      const ta = a.lastMessage ? tsOf(a.lastMessage.createdAt) : 0, tb = b.lastMessage ? tsOf(b.lastMessage.createdAt) : 0;
      return (tb - ta) || (b.id - a.id);
    });
  }
  function channelsUnread() { let n = 0; data.channels.forEach((ch) => { n += ch.unread || 0; }); return n; }
  function channelTitle(ch) { return ch ? (ch.title || 'Канал') : ''; }
  function channelPreview(ch) {
    const m = ch.lastMessage; if (!m) return 'Пока нет публикаций';
    return String(m.text || '').replace(/\s+/g, ' ').trim() || 'Пока нет публикаций';
  }
  function channelEntity(ch) { return { title: channelTitle(ch), avatarUrl: ch && ch.avatarUrl, color: ch && ch.color }; }
  function storeChannel(ch) { if (ch && ch.id) data.channels.set(ch.id, Object.assign({}, data.channels.get(ch.id) || {}, ch)); return ch; }
  function storeCommunity(com) {
    if (!com || !com.id) return com;
    const prev = data.communities.get(com.id) || {};
    const next = Object.assign({}, prev, com);
    if (!com.members && prev.members) next.members = prev.members;
    data.communities.set(com.id, next);
    if (com.owner) upsertUser(Object.assign({}, com.owner));
    return next;
  }
  function channelTileHTML(ch, size) {
    const unread = ch.unread > 0 ? '<span class="tile-badge" aria-hidden="true">' + (ch.unread > 99 ? '99+' : ch.unread) + '</span>' : '';
    const title = channelTitle(ch), color = ch.color || '#647687';
    const label = 'Канал ' + title + (ch.unread ? ', непрочитанных: ' + ch.unread : '') + '. ' + channelPreview(ch) + '. Открыть канал';
    return '<button type="button" class="tile tile-chat tile-' + size + ' flip channel" data-action="open-channel" data-id="' + ch.id + '" ' + tileVars(color) + ' aria-label="' + esc(label) + '">' +
      '<span class="tile-inner">' +
        '<span class="tile-face tile-front"><span class="tile-avatar channel" aria-hidden="true">' + entityAvatar(channelEntity(ch)) + '</span><span class="tile-title">' + esc(title) + '</span>' + unread + '</span>' +
        '<span class="tile-face tile-back" aria-hidden="true"><span class="tile-back-head"><span>' + esc(title) + '</span><span class="tile-time">' + (ch.lastMessage ? fmtListTime(tsOf(ch.lastMessage.createdAt)) : '') + '</span></span><span class="tile-back-msg">' + esc(channelPreview(ch)) + '</span>' + unread + '</span>' +
      '</span></button>';
  }

  /* ================= Экран входа ================= */
  function setAuthMode(mode) {
    ui.authMode = mode === 'register' ? 'register' : 'login';
    $('#loginForm').hidden = ui.authMode !== 'login';
    $('#registerForm').hidden = ui.authMode !== 'register';
    $('#authTitle').textContent = ui.authMode === 'login' ? 'Вход' : 'Регистрация';
    $('#authSub').textContent = ui.authMode === 'login' ? 'Войдите, чтобы продолжить переписку' : 'Новый аккаунт в Modern messenger';
    $('#authAvatar').textContent = ui.authMode === 'login' ? 'M' : '+';
    clearAuthErrors();
  }
  function clearAuthErrors() {
    $$('.af-err').forEach((el) => { el.textContent = ''; });
    $$('#loginForm input, #registerForm input').forEach((el) => el.removeAttribute('aria-invalid'));
    $$('.auth-msg').forEach((el) => { el.hidden = true; el.textContent = ''; });
  }
  function setAuthMessage(form, text) { const el = $('.auth-msg', form); el.textContent = text; el.hidden = !text; }
  function setFieldError(input, errEl, text) {
    if (!input) return;
    if (text) { input.setAttribute('aria-invalid', 'true'); $(errEl).textContent = text; }
    else { input.removeAttribute('aria-invalid'); $(errEl).textContent = ''; }
  }
  function showAuthBoot(boot) {
    ui.authBoot = boot;
    $('#authBoot').hidden = !boot;
    if (boot) { $('#loginForm').hidden = true; $('#registerForm').hidden = true; $('#authRetry').hidden = true; }
  }
  function showAuthRetry(text) {
    $('#authRetry').hidden = false; $('#authRetryText').textContent = text;
    $('#loginForm').hidden = true; $('#registerForm').hidden = true; $('#authBoot').hidden = true;
  }
  function validateLogin(values) {
    const errors = {};
    if (!cleanUsername(values.username)) errors.username = 'Введите логин.';
    if (!values.password) errors.password = 'Введите пароль.';
    return errors;
  }
  function validateRegister(values) {
    const errors = {};
    const u = cleanUsername(values.username);
    if (!u) errors.username = 'Придумайте логин.';
    else if (!/^[a-z0-9_]{3,20}$/.test(u)) errors.username = 'Логин: от 3 до 20 символов — латинские буквы, цифры и подчёркивание. Другие увидят его как #логин.';
    const n = values.displayName.trim().replace(/\s+/g, ' ');
    if (!n) errors.displayName = 'Введите имя, которое увидят другие.';
    else if (n.length > 40) errors.displayName = 'Имя: не длиннее 40 символов.';
    if (!values.password) errors.password = 'Придумайте пароль.';
    else if (values.password.length < 8) errors.password = 'Пароль: не короче 8 символов.';
    return errors;
  }
  async function submitLogin(ev) {
    ev.preventDefault();
    if (ui.authBusy) return;
    const form = $('#loginForm');
    const values = { username: $('#loginUsername').value, password: $('#loginPassword').value };
    clearAuthErrors();
    const errors = validateLogin(values);
    setFieldError($('#loginUsername'), '#loginUsernameErr', errors.username);
    setFieldError($('#loginPassword'), '#loginPasswordErr', errors.password);
    if (Object.keys(errors).length) { (errors.username ? $('#loginUsername') : $('#loginPassword')).focus(); return; }
    ui.authBusy = true; $('#loginSubmit').disabled = true; $('#loginSubmit').textContent = 'Входим…';
    try {
      const res = await api('POST', '/api/login', { username: cleanUsername(values.username), password: values.password });
      enterApp(res.user);
    } catch (err) {
      setAuthMessage(form, err.message);
      if (err.field === 'username') setFieldError($('#loginUsername'), '#loginUsernameErr', err.message);
      if (err.field === 'password') setFieldError($('#loginPassword'), '#loginPasswordErr', err.message);
    } finally {
      ui.authBusy = false; $('#loginSubmit').disabled = false; $('#loginSubmit').textContent = 'Войти';
    }
  }
  async function submitRegister(ev) {
    ev.preventDefault();
    if (ui.authBusy) return;
    const form = $('#registerForm');
    const values = { username: $('#regUsername').value, displayName: $('#regName').value, password: $('#regPassword').value };
    clearAuthErrors();
    const errors = validateRegister(values);
    setFieldError($('#regUsername'), '#regUsernameErr', errors.username);
    setFieldError($('#regName'), '#regNameErr', errors.displayName);
    setFieldError($('#regPassword'), '#regPasswordErr', errors.password);
    if (Object.keys(errors).length) { $(errors.username ? '#regUsername' : errors.displayName ? '#regName' : '#regPassword').focus(); return; }
    ui.authBusy = true; $('#regSubmit').disabled = true; $('#regSubmit').textContent = 'Создаём аккаунт…';
    try {
      const res = await api('POST', '/api/register', { username: cleanUsername(values.username), displayName: values.displayName.trim(), password: values.password });
      enterApp(res.user);
    } catch (err) {
      setAuthMessage(form, err.message);
      if (err.field === 'username') setFieldError($('#regUsername'), '#regUsernameErr', err.message);
      if (err.field === 'displayName') setFieldError($('#regName'), '#regNameErr', err.message);
      if (err.field === 'password') setFieldError($('#regPassword'), '#regPasswordErr', err.message);
    } finally {
      ui.authBusy = false; $('#regSubmit').disabled = false; $('#regSubmit').textContent = 'Создать аккаунт';
    }
  }
  function showAuth() {
    data.user = null; ui.screen = 'auth';
    try { ws && ws.close(); } catch (e) { /* уже закрыт */ }
    ws = null; clearInterval(ui.pingTimer); clearTimeout(ui.wsTimer);
    $('#app').hidden = true; $('#auth').hidden = false;
    closePane(); closeCharms();
    $('#auth').scrollTop = 0;
    showAuthBoot(false);
    setAuthMode(ui.authMode === 'register' ? 'register' : 'login');
    $('.auth-msg', $('#loginForm')) || null;
    const anyMsg = $('.auth-msg', ui.authMode === 'register' ? $('#registerForm') : $('#loginForm')); if (anyMsg) anyMsg.hidden = true;
    setTimeout(() => { const i = ui.authMode === 'register' ? $('#regUsername') : $('#loginUsername'); if (i) i.focus({ preventScroll: true }); }, 30);
  }

  /* ================= Вход в приложение ================= */
  async function enterApp(user) {
    data.user = user; upsertUser(user);
    data.chats.clear(); data.messages.clear(); data.hasMore.clear(); data.typing.clear(); data.drafts.clear();
    data.channels.clear(); data.communities.clear(); data.channelMessages.clear(); data.channelHasMore.clear();
    ui.loadedChat = null; ui.channelId = null; ui.communityId = null;
    try { await loadAll(); }
    catch (err) { if (err.status === 401) { showAuth(); return; } showToast({ title: 'Не удалось загрузить данные', text: err.message }); }
    $('#auth').hidden = true; $('#app').hidden = false;
    applyPrefs();
    ui.peopleQ = ''; ui.search = ''; ui.channelsQ = ''; ui.communitiesQ = '';
    connectWS();
    // Приглашение по ссылке: /#логин (и старый вариант /@логин)
    const hashMatch = location.hash.match(/^#([a-zA-Z0-9_]{3,20})$/);
    const pathMatch = location.pathname.match(/^\/@([a-zA-Z0-9_]{3,20})\/?$/);
    const inv = (hashMatch && hashMatch[1]) || (pathMatch && pathMatch[1]) || null;
    if (inv && inv.toLowerCase() !== user.username) {
      const target = Array.from(data.users.values()).find((u) => u.username === inv.toLowerCase());
      if (target) {
        if (history.replaceState) history.replaceState(null, '', '/');
        openChatWithUser(target.id).catch((e) => showToast({ title: 'Не удалось открыть чат', text: e.message }));
        return;
      }
    }
    showScreen('start');
    if (history.replaceState && (location.pathname !== '/' || location.hash)) history.replaceState(null, '', '/');
  }
  async function loadAll() {
    const [meRes, chatsRes, usersRes, channelsRes, communitiesRes] = await Promise.all([
      api('GET', '/api/me'), api('GET', '/api/chats'), api('GET', '/api/users'), api('GET', '/api/channels'), api('GET', '/api/communities')
    ]);
    data.user = meRes.user; upsertUser(meRes.user);
    data.online = new Set(); usersRes.users.forEach((u) => { upsertUser(u); if (u.online) data.online.add(u.id); }); data.online.add(data.user.id);
    data.chats = new Map(); chatsRes.chats.forEach((c) => { rememberChatUsers(c); data.chats.set(c.id, c); });
    data.channels = new Map(); ui.channelsTotal = channelsRes.total || 0;
    (channelsRes.channels || []).forEach((ch) => { data.channels.set(ch.id, ch); if (ch.owner) upsertUser(Object.assign({}, ch.owner)); });
    data.communities = new Map(); ui.communitiesTotal = communitiesRes.total || 0;
    (communitiesRes.communities || []).forEach((com) => { data.communities.set(com.id, com); if (com.owner) upsertUser(Object.assign({}, com.owner)); });
  }
  function handleSessionLost() {
    if (ui.screen === 'auth') return;
    showAuth(); setAuthMessage($('#loginForm'), 'Сессия истекла — войдите снова.');
  }
  async function logout() {
    try { await api('POST', '/api/logout'); } catch (e) { /* выходим в любом случае */ }
    showAuth();
  }
  async function refreshChats() {
    const res = await api('GET', '/api/chats');
    data.chats = new Map(); res.chats.forEach((c) => { rememberChatUsers(c); data.chats.set(c.id, c); });
    if (ui.screen === 'start') renderStart(); else if (ui.screen === 'hub') { renderSidebar(); if (ui.loadedChat) renderChat(); }
  }
  async function resyncOpenChat() {
    if (ui.screen !== 'hub' || !ui.loadedChat) return;
    const chat = data.chats.get(ui.loadedChat); if (!chat) return;
    const lastKnown = (data.messages.get(chat.id) || []).filter((m) => m.id > 0).reduce((mx, m) => Math.max(mx, m.id), 0);
    if (lastKnown > 0 && chat.lastMessage && chat.lastMessage.id <= lastKnown) return;
    try {
      const res = await api('GET', '/api/chats/' + chat.id + '/messages?after=' + lastKnown + '&limit=100');
      if (ui.loadedChat !== chat.id) return;
      if (res.messages.length) { mergeMessages(chat.id, res.messages); renderChat(); maybeMarkRead(); }
    } catch (e) { /* попробуем при следующем событии */ }
  }
  function mergeMessages(chatId, list) {
    const cur = data.messages.get(chatId) || [];
    const byId = new Map(cur.map((m) => [m.id, m]));
    list.forEach((m) => { if (m.id > 0) byId.set(m.id, m); });
    data.messages.set(chatId, Array.from(byId.values()).sort((a, b) => a.id - b.id));
  }
  async function ensureChatLoaded(chatId, highlightMsgId) {
    if (data.messages.has(chatId)) return;
    const query = highlightMsgId ? ('?around=' + highlightMsgId) : '?limit=50';
    const res = await api('GET', '/api/chats/' + chatId + '/messages' + query);
    data.messages.set(chatId, res.messages.slice());
    data.hasMore.set(chatId, !!res.hasMore && !highlightMsgId);
  }
  async function openChat(chatId, opts) {
    opts = opts || {};
    const chat = data.chats.get(chatId); if (!chat) return;
    const reopening = ui.screen === 'hub' && ui.loadedChat === chatId;
    hideEmojiPanel(); closePane(); closeCharms();
    ui.loadedChat = chatId; ui.screen = 'hub'; ui.appbar = false; ui.confirmLeave = false; ui.highlight = opts.messageId || null; ui.search = '';
    ['start', 'people', 'channels', 'channelView', 'communities', 'communityView'].forEach((n) => { const el = document.getElementById(n); if (el) el.hidden = true; });
    $('#hub').hidden = false;
    $('#hub').classList.add('chat-open');
    renderSidebar();
    if (!data.messages.has(chatId)) {
      $('#chatHead').innerHTML = '';
      $('#msgInput').value = '';
      $('#msgs').innerHTML = '<div class="msgs-inner"><div class="msgs-loading">Загружаем сообщения…</div></div>';
      $('#hubMain').classList.remove('no-chat');
      try { await ensureChatLoaded(chatId, opts.messageId); }
      catch (err) { showToast({ title: 'Не удалось загрузить сообщения', text: err.message }); }
      if (ui.loadedChat !== chatId) return;
    }
    if (!reopening) $('#msgInput').value = data.drafts.get(chatId) || '';
    renderChat(); updateComposer();
    maybeMarkRead();
    if (window.matchMedia('(min-width: 820px)').matches) setTimeout(() => { if (ui.loadedChat === chatId) { const i = $('#msgInput'); if (i) i.focus({ preventScroll: true }); } }, 30);
  }
  async function openChatWithUser(userId) {
    const res = await api('POST', '/api/chats/direct', { userId });
    rememberChatUsers(res.chat); data.chats.set(res.chat.id, res.chat);
    await openChat(res.chat.id);
  }
  function maybeMarkRead() {
    const chat = activeChat(); if (!chat) return;
    const list = data.messages.get(chat.id) || [];
    const maxId = list.reduce((mx, m) => Math.max(mx, m.id > 0 ? m.id : 0), 0);
    if (chat.unread > 0 || (maxId && maxId > (chat.lastReadMessageId || 0))) {
      const hadUnread = chat.unread > 0;
      if (hadUnread) chat.unread = 0;
      if (maxId > (chat.lastReadMessageId || 0)) chat.lastReadMessageId = maxId;
      if (hadUnread && ui.screen === 'hub') renderSidebar();
      if (ui.screen === 'start') renderStart();
      // Отмечаем прочитанным только то, что реально загружено и показано пользователю.
      api('POST', '/api/chats/' + chat.id + '/read', maxId ? { messageId: maxId } : {}).catch(() => {});
    }
  }

  /* ================= WebSocket-события ================= */
  function refreshUserViews(chat) {
    if (ui.screen === 'start') renderStart();
    if (ui.screen === 'people') renderPeople();
    if (ui.screen === 'hub') { renderSidebar(); if (activeChat() && activeChat().id === chat.id) renderChat({ keepScroll: true }); }
  }
  function handleWS(msg) {
    switch (msg.type) {
      case 'hello': {
        data.online = new Set(msg.online || []);
        if (data.user) data.online.add(data.user.id);
        if (ui.screen === 'start') renderStart(); else if (ui.screen === 'people') renderPeople(); else if (ui.screen === 'hub') { renderSidebar(); if (ui.loadedChat) renderChat({ keepScroll: true }); }
        break;
      }
      case 'presence': {
        upsertUser({ id: msg.userId, lastSeenAt: msg.lastSeenAt || new Date().toISOString(), online: !!msg.online });
        if (msg.online) { data.online.add(msg.userId); stopTypingBy(msg.userId); } else data.online.delete(msg.userId);
        if (ui.screen === 'start') renderStart();
        else if (ui.screen === 'people') renderPeople();
        else if (ui.screen === 'hub') { renderSidebar(); if (ui.loadedChat) renderChat({ keepScroll: true }); }
        if (ui.pane === 'search') updateSearchResults();
        break;
      }
      case 'chat:new': {
        rememberChatUsers(msg.chat); data.chats.set(msg.chat.id, msg.chat);
        if (ui.screen === 'start') renderStart();
        else if (ui.screen === 'hub') { renderSidebar(); if (ui.loadedChat) renderChat({ keepScroll: true }); }
        if (msg.chat.kind === 'group' && msg.chat.createdBy && data.user && msg.chat.createdBy !== data.user.id) {
          showToast({ title: 'Новая группа', text: msg.chat.title, chatId: msg.chat.id });
        }
        break;
      }
      case 'chat:update': {
        const cur = data.chats.get(msg.chat.id);
        if (cur) {
          // Локальные счётчики актуальнее, если чат открыт и прочитан прямо сейчас.
          const unread = (activeChat() && activeChat().id === cur.id && !document.hidden) ? 0 : Math.min(cur.unread || 0, msg.chat.unread || 0);
          msg.chat.unread = unread;
        }
        rememberChatUsers(msg.chat); data.chats.set(msg.chat.id, msg.chat);
        if (ui.screen === 'start') renderStart();
        else if (ui.screen === 'hub') { renderSidebar(); if (ui.loadedChat === msg.chat.id) renderChat({ keepScroll: true }); }
        break;
      }
      case 'chat:removed': {
        data.chats.delete(msg.chatId); data.messages.delete(msg.chatId); data.typing.delete(msg.chatId);
        if (ui.loadedChat === msg.chatId) {
          ui.loadedChat = null; ui.appbar = false;
          if (ui.screen === 'hub') { $('#hub').classList.remove('chat-open'); renderSidebar(); $('#hubMain').classList.add('no-chat'); $('#chatHead').innerHTML = ''; $('#msgs').innerHTML = ''; $('#msgInput').value = ''; updateComposer(); }
        }
        if (ui.screen === 'start') renderStart();
        break;
      }
      case 'message:new': {
        const chat = data.chats.get(msg.chatId);
        const isActive = activeChat() && activeChat().id === msg.chatId && !document.hidden;
        const inbound = data.user && msg.message.senderId !== data.user.id;
        if (chat) {
          const known = (data.messages.get(msg.chatId) || []).some((m) => m.id === msg.message.id);
          if (data.messages.has(msg.chatId) && !known) data.messages.get(msg.chatId).push(msg.message);
          if (msg.chat) {
            rememberChatUsers(msg.chat);
            data.chats.set(msg.chatId, msg.chat);
          }
          const merged = data.chats.get(msg.chatId);
          if (isActive) { merged.unread = 0; maybeMarkRead(); }
          // В payload msg.chat сервер уже посчитал непрочитанные точно; прибавляем только если payload чата не пришёл.
          else if (inbound && !msg.chat && known === false) merged.unread = (merged.unread || 0) + 1;
          setTyping(msg.chatId, null);
          if (isActive) {
            renderSidebar(); renderChat();
            if (inbound) playDing();
          } else {
            if (ui.screen === 'hub') renderSidebar();
            else if (ui.screen === 'start') renderStart();
            if (inbound) {
              if (prefs.notifications && document.hidden) showToast({ chatId: msg.chatId, title: chatTitle(merged), text: msg.message.text });
              playDing();
            }
          }
        } else if (msg.chat) {
          rememberChatUsers(msg.chat); data.chats.set(msg.chatId, msg.chat);
          if (ui.screen === 'hub') renderSidebar(); else if (ui.screen === 'start') renderStart();
        }
        break;
      }
      case 'message:read': {
        const chat = data.chats.get(msg.chatId); if (!chat) break;
        if (data.user && msg.userId === data.user.id) {
          chat.lastReadMessageId = Math.max(chat.lastReadMessageId || 0, msg.lastReadMessageId || 0);
          chat.unread = 0;
        } else if (chat.kind === 'direct' && chat.peer && msg.userId === chat.peer.id) {
          chat.peerLastReadMessageId = Math.max(chat.peerLastReadMessageId || 0, msg.lastReadMessageId || 0);
          if (activeChat() && activeChat().id === chat.id) renderChat({ keepScroll: true });
        }
        break;
      }
      case 'typing': {
        if (data.user && msg.userId === data.user.id) break;
        if (!data.chats.has(msg.chatId)) break;
        if (msg.typing) setTyping(msg.chatId, { id: msg.userId, name: msg.name || 'Собеседник' }); else stopTypingBy(msg.userId);
        break;
      }
      case 'profile:update': {
        const prev = data.users.get(msg.user.id) || {};
        upsertUser(Object.assign({}, prev, msg.user));
        data.chats.forEach((c) => {
          if (c.peer && c.peer.id === msg.user.id) { c.peer.displayName = msg.user.displayName; c.peer.color = msg.user.color; c.peer.avatarUrl = msg.user.avatarUrl || null; c.title = msg.user.displayName; c.avatarColor = msg.user.color; }
          if (c.members) c.members.forEach((m) => { if (m.id === msg.user.id) { m.displayName = msg.user.displayName; m.color = msg.user.color; m.avatarUrl = msg.user.avatarUrl || null; } });
          (data.messages.get(c.id) || []).forEach((m) => { if (m.senderId === msg.user.id && m.sender) { m.sender.displayName = msg.user.displayName; m.sender.color = msg.user.color; m.sender.avatarUrl = msg.user.avatarUrl || null; } });
        });
        data.channels.forEach((ch) => { if (ch.owner && ch.owner.id === msg.user.id) Object.assign(ch.owner, { displayName: msg.user.displayName, color: msg.user.color, avatarUrl: msg.user.avatarUrl || null }); });
        data.communities.forEach((com) => {
          if (com.owner && com.owner.id === msg.user.id) Object.assign(com.owner, { displayName: msg.user.displayName, color: msg.user.color, avatarUrl: msg.user.avatarUrl || null });
          if (com.members) com.members.forEach((m) => { if (m.id === msg.user.id) { m.displayName = msg.user.displayName; m.color = msg.user.color; m.avatarUrl = msg.user.avatarUrl || null; } });
        });
        refreshCatalogViews();
        if (ui.screen === 'people') renderPeople();
        if (ui.screen === 'hub' && ui.loadedChat) renderChat({ keepScroll: true });
        if (ui.pane) renderPane();
        break;
      }
      case 'catalog:update': {
        if (data.user) { loadChannels('').catch(() => {}); loadCommunities('').catch(() => {}); }
        break;
      }
      case 'channel:update': {
        storeChannel(msg.channel);
        refreshCatalogViews();
        break;
      }
      case 'channel:message': {
        const ch = storeChannel(msg.channel);
        const list = data.channelMessages.get(msg.channelId);
        if (Array.isArray(list) && !list.some((m) => m.id === msg.message.id)) list.push(msg.message);
        const isActive = ui.screen === 'channelView' && ui.channelId === msg.channelId && !document.hidden;
        const inbound = data.user && msg.message.senderId !== data.user.id;
        if (isActive) { renderChannel(); maybeMarkChannelRead(); if (inbound) playDing(); }
        else {
          refreshCatalogViews();
          if (inbound) {
            if (prefs.notifications && document.hidden) showToast({ channelId: msg.channelId, title: 'Канал «' + channelTitle(ch) + '»', text: msg.message.text });
            playDing();
          }
        }
        break;
      }
      case 'channel:removed': {
        data.channels.delete(msg.channelId); data.channelMessages.delete(msg.channelId); data.channelHasMore.delete(msg.channelId);
        if (ui.screen === 'channelView' && ui.channelId === msg.channelId) { ui.channelId = null; ui.channelAppbar = false; showScreen('channels'); }
        else refreshCatalogViews();
        break;
      }
      case 'community:update': {
        storeCommunity(msg.community);
        refreshCatalogViews();
        break;
      }
      case 'community:removed': {
        data.communities.delete(msg.communityId);
        if (ui.screen === 'communityView' && ui.communityId === msg.communityId) { ui.communityId = null; ui.communityAppbar = false; showScreen('communities'); }
        else refreshCatalogViews();
        break;
      }
    }
  }
  function setTyping(chatId, who) {
    const map = data.typing; let cur = map.get(chatId);
    if (!cur) cur = { users: new Map(), timer: null };
    clearTimeout(cur.timer);
    if (who) {
      cur.users.set(who.id, who);
      cur.timer = setTimeout(() => setTyping(chatId, null), 6000);
      map.set(chatId, cur);
    } else { cur.users.clear(); map.delete(chatId); }
    const chat = data.chats.get(chatId); if (!chat) return;
    const list = who ? Array.from((map.get(chatId) || { users: new Map() }).users.values()) : [];
    chat.typingUser = list.length ? list[0] : null;
    if (chat.typingUser && list.length > 1) chat.typingUser = { id: 0, name: 'Несколько человек' };
    refreshUserViews(chat);
  }
  function stopTypingBy(userId) {
    let changed = false;
    data.typing.forEach((cur, chatId) => {
      if (cur.users.delete(userId)) {
        changed = true;
        const chat = data.chats.get(chatId);
        if (chat) { const list = Array.from(cur.users.values()); chat.typingUser = list.length ? (list.length > 1 ? { id: 0, name: 'Несколько человек' } : list[0]) : null; if (!list.length) { clearTimeout(cur.timer); data.typing.delete(chatId); } }
      }
    });
    if (changed && ui.screen === 'hub') { renderSidebar(); if (ui.loadedChat) renderChat({ keepScroll: true }); }
  }
  function notifyTyping() {
    const chat = activeChat(); if (!chat) return;
    const now = Date.now();
    if (now - ui.typingSentAt < 1500) return;
    ui.typingSentAt = now;
    sendWS({ type: 'typing', chatId: chat.id, typing: true });
  }
  function stopPersistedTyping() {
    ui.persistTyping.forEach((chatId) => sendWS({ type: 'typing', chatId, typing: false }));
    ui.persistTyping.clear();
  }
  /* ================= Отрисовка: пользователь, стартовый экран ================= */
  ui.peopleList = []; ui.peopleTotal = 0; ui.peopleLoading = false; ui.loadingOlder = false; ui.groupUsers = []; ui.groupUserQuery = ''; ui.groupSeq = 0;

  function renderChip() {
    const chip = $('#userChip'); if (!chip || !data.user) return;
    const sig = data.user.id + '|' + data.user.displayName + '|' + data.user.color + '|' + (data.user.avatarUrl || '');
    if (chip.dataset.sig === sig) return;
    chip.dataset.sig = sig;
    chip.innerHTML = '<span class="ava" style="background:' + data.user.color + ';color:' + inkFor(data.user.color) + '" aria-hidden="true">' + entityAvatar(data.user) + '</span>' +
      '<span class="who"><b>' + esc(data.user.displayName) + '</b><span>#' + esc(data.user.username) + '</span></span>';
    chip.setAttribute('aria-label', 'Профиль ' + data.user.displayName + ': открыть настройки');
  }
  function chatTileHTML(chat, size) {
    const unread = chat.unread > 0 ? '<span class="tile-badge" aria-hidden="true">' + (chat.unread > 99 ? '99+' : chat.unread) + '</span>' : '';
    const last = chat.lastMessage;
    const title = chatTitle(chat);
    const color = chat.avatarColor || '#647687';
    const label = title + (chat.unread ? ', непрочитанных: ' + chat.unread : '') + '. ' + previewText(chat) + '. Открыть чат';
    return '<button type="button" class="tile tile-chat tile-' + size + ' flip" data-action="open-chat" data-id="' + esc(String(chat.id)) + '" ' + tileVars(color) + ' aria-label="' + esc(label) + '">' +
      '<span class="tile-inner">' +
        '<span class="tile-face tile-front"><span class="tile-avatar' + (chat.kind === 'group' ? ' group' : '') + '" aria-hidden="true">' + chatAvatarInner(chat) + '</span><span class="tile-title">' + esc(title) + '</span>' + unread + '</span>' +
        '<span class="tile-face tile-back" aria-hidden="true"><span class="tile-back-head"><span>' + esc(title) + '</span><span class="tile-time">' + (last ? fmtListTime(tsOf(last.createdAt)) : '') + '</span></span><span class="tile-back-msg">' + esc(previewText(chat)) + '</span>' + unread + '</span>' +
      '</span></button>';
  }
  function renderStart() {
    if (!data.user) return;
    renderChip();
    const root = $('#startTiles');
    const keep = focusSelectorFor(document.activeElement, root);
    const chats = chatList(), channels = subscribedChannels();
    const total = totalUnread() + channelsUnread();
    const large = '<button type="button" class="tile tile-large tile-app tile-messages" data-action="open-messages" ' + tileVars(prefs.accent) + ' aria-label="Сообщения' + (total ? ', непрочитанных: ' + total : '') + '. Открыть чаты">' +
      '<span class="tile-face tile-front"><span class="tile-icon" aria-hidden="true">' + icon('chat') + '</span>' + (total ? '<span class="tile-badge" aria-hidden="true">' + (total > 99 ? '99+' : total) + '</span>' : '') + '<span class="tile-title tile-title-lg">Сообщения</span></span></button>';
    const chatTiles = chats.map((c, i) => chatTileHTML(c, i < 2 ? 'wide' : 'small')).join('') + channels.map((ch) => channelTileHTML(ch, 'small')).join('');
    const apps = [
      ['to-people', 'people', 'Люди', 'Найти собеседника', '#6D8764'],
      ['to-channels', 'broadcast', 'Каналы', 'Лента и подписки', '#00ABA9'],
      ['to-communities', 'community', 'Сообщества', 'Чаты и участники', '#0050EF'],
      ['open-group-pane', 'group', 'Новая группа', 'Собрать участников', '#008A00'],
      ['open-search', 'search', 'Поиск', 'Чаты, люди, каналы', '#76608A'],
      ['open-settings', 'gear', 'Настройки', 'Профиль и оформление', '#647687']
    ].map(([action, ic, label, sub, color]) => '<button type="button" class="tile tile-app tile-small" data-action="' + action + '" ' + tileVars(color) + ' aria-label="' + label + ': ' + sub + '">' +
      '<span class="tile-face tile-front"><span class="tile-icon" aria-hidden="true">' + icon(ic) + '</span><span class="tile-label">' + label + '</span><span class="tile-sub">' + sub + '</span></span></button>').join('');
    const emptyHint = (chats.length || channels.length) ? '' :
      '<div class="start-empty"><h2>Пока нет ни одного чата</h2><p>Найдите зарегистрированного пользователя в разделе «Люди» и напишите первым — сообщение придёт ему мгновенно. Или соберите группу, создайте канал либо сообщество.</p>' +
      '<div class="start-empty-actions"><button type="button" class="btn" data-action="to-people">' + icon('people') + 'Открыть «Люди»</button>' +
      '<button type="button" class="btn ghost" data-action="copy-invite">' + icon('link') + 'Скопировать ссылку для друзей</button></div></div>';
    root.innerHTML =
      '<section class="tile-group" aria-label="Общение"><h2 class="group-label">Общение</h2><div class="tile-grid">' + large + chatTiles + '</div>' + emptyHint + '</section>' +
      '<section class="tile-group" aria-label="Приложение"><h2 class="group-label">Приложение</h2><div class="tile-grid">' + apps + '</div></section>';
    if (keep) { const el = root.querySelector(keep); if (el) el.focus({ preventScroll: true }); }
  }

  /* ================= Отрисовка: «Люди» ================= */
  async function loadPeople(query) {
    if (!data.user) return;
    const seq = ++ui.peopleSeq;
    ui.peopleLoading = true;
    try {
      const res = await api('GET', '/api/users' + (query ? '?q=' + encodeURIComponent(query) : ''));
      if (seq !== ui.peopleSeq) return;
      ui.peopleList = res.users || [];
      ui.peopleTotal = res.total || 0;
      ui.peopleList.forEach((u) => upsertUser(u));
    } catch (err) {
      if (seq !== ui.peopleSeq) return;
      showToast({ title: 'Не удалось загрузить список людей', text: err.message });
    } finally {
      if (seq === ui.peopleSeq) { ui.peopleLoading = false; if (ui.screen === 'people') renderPeople(); }
    }
  }
  function renderPeople() {
    const count = $('#peopleCount');
    if (count) count.textContent = ui.peopleTotal ? ('Всего пользователей: ' + ui.peopleTotal) : '';
    const grid = $('#peopleGrid'), empty = $('#peopleEmpty');
    if (!grid || !empty) return;
    const keep = focusSelectorFor(document.activeElement, grid);
    const list = ui.peopleList || [];
    grid.innerHTML = list.map((u) => {
      const color = u.color || '#647687';
      const online = uiOnline(u.id, u.online);
      const status = online ? 'в сети' : fmtLastSeen(u.lastSeenAt);
      const label = u.displayName + ', #' + u.username + ', ' + status + '. Открыть личный чат';
      return '<button type="button" class="person-tile" data-action="open-user" data-id="' + u.id + '" style="--tile-bg:' + color + ';--tile-ink:' + inkFor(color) + '" data-ink="' + (inkFor(color) === '#141414' ? 'dark' : 'light') + '" aria-label="' + esc(label) + '">' +
        '<span class="p-ava" aria-hidden="true">' + entityAvatar(u) + (online ? '<span class="p-on"></span>' : '') + '</span>' +
        '<span class="p-name">' + esc(u.displayName) + '</span><span class="p-role">#' + esc(u.username) + '</span><span class="p-role">' + esc(status) + '</span></button>';
    }).join('');
    if (!list.length) {
      empty.hidden = false;
      if (ui.peopleQ) {
        empty.innerHTML = '<h2>Никого не нашли</h2><p>По запросу «' + esc(ui.peopleQ) + '» пользователей нет. Проверьте написание логина или имени.</p>';
      } else if (ui.peopleTotal <= 1) {
        empty.innerHTML = '<h2>Кроме вас пока никто не зарегистрировался</h2><p>Скопируйте ссылку на сайт и отправьте друзьям. После регистрации они появятся здесь — и вы сможете написать им первым.</p>' +
          '<button type="button" class="btn" data-action="copy-invite">' + icon('link') + 'Скопировать ссылку для друзей</button>';
      } else {
        empty.innerHTML = '<h2>Пользователи не найдены</h2><p>Попробуйте изменить запрос.</p>';
      }
    } else { empty.hidden = true; empty.innerHTML = ''; }
    if (keep) { const el = grid.querySelector(keep); if (el) el.focus({ preventScroll: true }); }
  }

  /* ================= Отрисовка: список чатов и переписка ================= */
  function chatItemHTML(c) {
    const color = c.avatarColor || '#647687';
    const title = chatTitle(c), last = c.lastMessage, active = ui.screen === 'hub' && ui.loadedChat === c.id;
    const typing = !!c.typingUser;
    const time = last ? fmtListTime(tsOf(last.createdAt)) : (c.createdAt ? fmtListTime(tsOf(c.createdAt)) : '');
    const dot = (c.kind === 'direct' && c.peer && uiOnline(c.peer.id, c.peer.online)) ? '<span class="ci-dot" aria-hidden="true"></span>' : '';
    return '<button type="button" class="chat-item" data-action="open-chat" data-id="' + c.id + '"' + (active ? ' aria-current="true"' : '') + ' aria-label="' + esc(title + (c.unread ? ', непрочитанных: ' + c.unread : '') + '. ' + previewText(c)) + '">' +
      '<span class="ci-ava' + (c.kind === 'group' ? ' group' : '') + '" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + chatAvatarInner(c) + dot + '</span>' +
      '<span class="ci-body"><span class="ci-top"><span class="ci-name">' + esc(title) + '</span><span class="ci-time">' + time + '</span></span>' +
      '<span class="ci-bottom"><span class="ci-preview' + (typing ? ' typing' : '') + '">' + esc(previewText(c)) + '</span>' + (c.unread ? '<span class="ci-badge">' + (c.unread > 99 ? '99+' : c.unread) + '</span>' : '') + '</span></span></button>';
  }
  function channelItemHTML(ch) {
    const color = ch.color || '#647687', title = channelTitle(ch), last = ch.lastMessage;
    const active = ui.screen === 'channelView' && ui.channelId === ch.id;
    const time = last ? fmtListTime(tsOf(last.createdAt)) : '';
    return '<button type="button" class="chat-item" data-action="open-channel" data-id="' + ch.id + '"' + (active ? ' aria-current="true"' : '') + ' aria-label="' + esc('Канал ' + title + (ch.unread ? ', непрочитанных: ' + ch.unread : '') + '. ' + channelPreview(ch)) + '">' +
      '<span class="ci-ava channel" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar(channelEntity(ch)) + '</span>' +
      '<span class="ci-body"><span class="ci-top"><span class="ci-name">' + esc(title) + '</span><span class="ci-time">' + time + '</span></span>' +
      '<span class="ci-bottom"><span class="ci-preview">' + esc(channelPreview(ch)) + '</span>' + (ch.unread ? '<span class="ci-badge">' + (ch.unread > 99 ? '99+' : ch.unread) + '</span>' : '') + '</span></span></button>';
  }
  function renderSidebar() {
    const root = $('#chatList'); if (!root) return;
    const ae = document.activeElement, hadFocus = ae && root.contains(ae), keepId = hadFocus && ae.dataset ? ae.dataset.id : null;
    const chats = chatList(), channels = subscribedChannels();
    if (!chats.length && !channels.length) {
      root.innerHTML = '<div class="chat-list-empty"><p>Чатов пока нет. Найдите собеседника в разделе «Люди» и напишите первым.</p><button type="button" class="btn" data-action="to-people">Открыть «Люди»</button></div>';
      return;
    }
    let html = chats.map(chatItemHTML).join('');
    if (channels.length) html += '<div class="list-sep">Каналы</div>' + channels.map(channelItemHTML).join('');
    root.innerHTML = html;
    if (keepId) { const el = root.querySelector('[data-id="' + CSS.escape(keepId) + '"]'); if (el) el.focus({ preventScroll: true }); }
  }
  function renderAppbar(chat) {
    const bar = $('#appbar'), main = $('#hubMain');
    const open = !!(ui.appbar && chat);
    main.classList.toggle('appbar-open', open);
    const btn = $('#appbarBtn'); if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!chat) { bar.innerHTML = ''; return; }
    const keep = focusSelectorFor(document.activeElement, bar);
    const leaveBtn = chat.kind === 'group'
      ? '<button type="button" class="ab-btn ab-danger' + (ui.confirmLeave ? ' armed' : '') + '" data-action="leave-chat" aria-label="' + (ui.confirmLeave ? 'Нажмите ещё раз, чтобы выйти из группы' : 'Покинуть группу') + '">' + icon('leave') + '<span>' + (ui.confirmLeave ? 'Точно выйти?' : 'Покинуть') + '</span></button>'
      : '';
    bar.innerHTML = '<div class="appbar-inner">' +
      '<button type="button" class="ab-btn" data-action="to-people" aria-label="Открыть раздел Люди">' + icon('people') + '<span>Люди</span></button>' +
      '<button type="button" class="ab-btn" data-action="open-search" aria-label="Поиск по сообщениям">' + icon('search') + '<span>Поиск</span></button>' +
      leaveBtn +
      '<button type="button" class="ab-btn" data-action="close-appbar" aria-label="Скрыть панель команд">' + icon('close') + '<span>Скрыть</span></button></div>';
    if (keep) { const el = bar.querySelector(keep); if (el) el.focus({ preventScroll: true }); }
  }
  function msgHTML(chat, m, prevKey, prevTs, prevDay) {
    let html = '';
    const t = tsOf(m.createdAt), dk = dayKey(t);
    if (dk !== prevDay.value) { html += '<div class="day"><span>' + fmtDay(t) + '</span></div>'; prevDay.value = dk; prevKey.value = null; }
    const mine = data.user && m.senderId === data.user.id;
    const key = mine ? 'me' : String(m.senderId);
    const first = prevKey.value === null || prevKey.value !== key || (t - prevTs.value) > 5 * 60000;
    const author = (!mine && chat.kind === 'group') ? '<span class="bubble-author">' + esc(m.sender ? m.sender.displayName : 'Участник') + '</span>' : '';
    const ticks = (mine && chat.kind === 'direct') ? '<span class="ticks' + (seenByPeer(chat, m.id) ? ' read' : '') + '" title="' + (seenByPeer(chat, m.id) ? 'Прочитано' : 'Отправлено') + '" aria-label="' + (seenByPeer(chat, m.id) ? 'Прочитано' : 'Отправлено') + '">' + (seenByPeer(chat, m.id) ? '✓✓' : '✓') + '</span>' : '';
    html += '<div class="msg' + (mine ? ' me' : '') + (first ? ' first' : '') + '" data-mid="' + esc(String(m.id)) + '">' +
      '<div class="bubble">' + author + '<span class="bubble-text">' + esc(m.text) + '</span></div>' +
      '<span class="msg-meta">' + fmtTime(t) + ticks + '</span></div>';
    prevKey.value = key; prevTs.value = t;
    return html;
  }
  function highlightMessage(mid) {
    const el = $('#msgs').querySelector('[data-mid="' + CSS.escape(String(mid)) + '"]');
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 2000);
  }
  function renderChat(opts) {
    opts = opts || {};
    const chat = activeChat(), main = $('#hubMain');
    main.classList.toggle('no-chat', !chat);
    if (!chat) { $('#chatHead').innerHTML = ''; $('#msgs').innerHTML = ''; renderAppbar(null); return; }
    const head = $('#chatHead');
    const color = chat.avatarColor || '#647687', title = chatTitle(chat);
    const typingText = chat.typingUser ? (chat.typingUser.name + ' печатает…') : '';
    const keepHead = focusSelectorFor(document.activeElement, head);
    const dot = (chat.kind === 'direct') ? '<i class="online-dot' + (chat.peer && uiOnline(chat.peer.id, chat.peer.online) ? '' : ' off') + '" aria-hidden="true"></i>' : '';
    head.innerHTML = '<button type="button" class="icon-btn chat-back" data-action="hub-back" aria-label="К списку чатов">' + icon('back') + '</button>' +
      '<span class="chat-avatar' + (chat.kind === 'group' ? ' group' : '') + '" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + chatAvatarInner(chat) + '</span>' +
      '<div class="chat-meta"><h2>' + esc(title) + '</h2><p' + (typingText ? ' class="typing"' : '') + '>' + (typingText ? '' : dot) + '<span>' + esc(typingText || chatSubtitle(chat)) + '</span></p></div>' +
      '<div class="chat-actions"><button type="button" class="icon-btn" data-action="toggle-appbar" id="appbarBtn" aria-label="Команды чата" aria-expanded="' + (ui.appbar ? 'true' : 'false') + '" aria-controls="appbar">' + icon('more') + '</button></div>';
    if (keepHead) { const el = head.querySelector(keepHead); if (el) el.focus({ preventScroll: true }); }

    const msgs = $('#msgs');
    const prevTop = msgs.scrollTop, prevH = msgs.scrollHeight, prevClient = msgs.clientHeight;
    const nearBottom = prevH - prevTop - prevClient < 100;
    const list = data.messages.get(chat.id);
    let html = '<div class="msgs-inner">';
    if (!Array.isArray(list)) {
      html += '<div class="msgs-loading">Загружаем сообщения…</div></div>';
      msgs.innerHTML = html; renderAppbar(chat); return;
    }
    if (data.hasMore.get(chat.id)) {
      html += '<button type="button" class="load-more" data-action="load-older"' + (ui.loadingOlder ? ' disabled' : '') + '>' + (ui.loadingOlder ? 'Загружаем…' : 'Показать более ранние сообщения') + '</button>';
    }
    const prevKey = { value: null }, prevTs = { value: 0 }, prevDay = { value: null };
    if (list.length) list.forEach((m) => { html += msgHTML(chat, m, prevKey, prevTs, prevDay); });
    const pending = data.pending.filter((p) => p.chatId === chat.id);
    pending.forEach((p) => {
      const t = tsOf(p.createdAt);
      if (dayKey(t) !== prevDay.value) { html += '<div class="day"><span>' + fmtDay(t) + '</span></div>'; prevDay.value = dayKey(t); prevKey.value = null; }
      html += '<div class="msg me first pending"><div class="bubble"><span class="bubble-text">' + esc(p.text) + '</span></div><span class="msg-meta">Отправляется…</span></div>';
      prevKey.value = 'me';
    });
    if (chat.typingUser) {
      html += '<div class="msg typing-row on" role="status" aria-label="' + esc(typingText) + '"><div class="bubble typing-bubble" aria-hidden="true"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div></div>';
    }
    if (!list.length && !pending.length && !chat.typingUser) {
      html += '<div class="msgs-empty"><h3>Начните разговор</h3><p>' + (chat.kind === 'group' ? 'В группе пока тихо. Напишите первое сообщение — участники увидят его сразу.' : 'Напишите первое сообщение — ' + esc(title) + ' увидит его сразу, как только откроет мессенджер.') + '</p></div>';
    }
    html += '</div>';
    msgs.innerHTML = html;
    renderAppbar(chat);
    if (ui.highlight) { const h = ui.highlight; ui.highlight = null; if (!opts.preserveScroll) highlightMessage(h); }
    if (opts.preserveScroll) msgs.scrollTop = Math.max(0, prevTop + (msgs.scrollHeight - prevH));
    else if (opts.keepScroll && !nearBottom) msgs.scrollTop = prevTop;
    else msgs.scrollTop = msgs.scrollHeight;
  }
  async function loadOlderMessages() {
    const chat = activeChat(); if (!chat || ui.loadingOlder) return;
    const list = data.messages.get(chat.id) || [];
    const minId = list.filter((m) => m.id > 0).reduce((mn, m) => Math.min(mn, m.id), Infinity);
    if (!Number.isFinite(minId)) return;
    ui.loadingOlder = true; renderChat({ keepScroll: true });
    try {
      const res = await api('GET', '/api/chats/' + chat.id + '/messages?before=' + minId + '&limit=50');
      if (activeChat() && activeChat().id === chat.id) {
        if (res.messages.length) { data.messages.set(chat.id, res.messages.concat(data.messages.get(chat.id) || [])); }
        data.hasMore.set(chat.id, !!res.hasMore);
      }
    } catch (err) { showToast({ title: 'Не удалось загрузить сообщения', text: err.message }); }
    finally { ui.loadingOlder = false; if (activeChat() && activeChat().id === chat.id) renderChat({ preserveScroll: true }); }
  }

  /* ================= Отправка сообщений ================= */
  function updateComposer() {
    const chat = activeChat(), inp = $('#msgInput'), btn = $('#sendBtn');
    if (!inp || !btn) return;
    btn.disabled = !chat || !inp.value.trim();
    if (chat) inp.placeholder = 'Сообщение · ' + chatTitle(chat); else inp.placeholder = 'Введите сообщение';
  }
  function autoGrow() {
    const inp = $('#msgInput'); if (!inp) return;
    inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 132) + 'px';
    updateComposer();
  }
  function hideEmojiPanel() {
    ui.emoji = false;
    const p = $('#emojiPanel'), b = $('#emojiBtn');
    if (p) p.hidden = true; if (b) b.setAttribute('aria-expanded', 'false');
  }
  function insertEmoji(em) {
    const inp = $('#msgInput'); if (!inp) return;
    const start = typeof inp.selectionStart === 'number' ? inp.selectionStart : inp.value.length;
    const end = typeof inp.selectionEnd === 'number' ? inp.selectionEnd : start;
    const next = inp.value.slice(0, start) + em + inp.value.slice(end);
    if (next.length > 4000) return;
    inp.value = next;
    const pos = start + em.length;
    inp.focus();
    try { inp.setSelectionRange(pos, pos); } catch (e) { /* не поддерживается */ }
    autoGrow();
  }
  async function sendMessage() {
    const chat = activeChat(); if (!chat) return;
    const inp = $('#msgInput');
    const text = inp.value.replace(/\s+$/, '').trim();
    if (!text) { updateComposer(); return; }
    if (text.length > 4000) { showToast({ title: 'Слишком длинное сообщение', text: 'До 4000 символов.' }); return; }
    const tempId = 'p' + (++tempSeq) + '-' + Date.now();
    const pendingItem = { chatId: chat.id, tempId, text, createdAt: new Date().toISOString() };
    data.pending.push(pendingItem);
    inp.value = ''; data.drafts.delete(chat.id); hideEmojiPanel(); autoGrow();
    inputTypingState(false, true);
    renderChat(); renderSidebar();
    try {
      const res = await api('POST', '/api/chats/' + chat.id + '/messages', { text });
      data.pending = data.pending.filter((p) => p.tempId !== tempId);
      rememberChatUsers(res.chat); data.chats.set(res.chat.id, res.chat);
      if (data.messages.has(chat.id)) mergeMessages(chat.id, [res.message]);
      if (ui.screen === 'hub' && ui.loadedChat === chat.id) { renderChat(); } else renderSidebar();
      if (activeChat() && activeChat().id === chat.id) maybeMarkRead();
    } catch (err) {
      data.pending = data.pending.filter((p) => p.tempId !== tempId);
      const cur = data.chats.get(chat.id);
      if (ui.loadedChat === chat.id && !$('#msgInput').value.trim()) { $('#msgInput').value = text; autoGrow(); }
      if (ui.screen === 'hub') renderChat({ keepScroll: true });
      showToast({ title: 'Сообщение не отправлено', text: err.message });
    }
  }
  let inputTypingTimer = null;
  function inputTypingState(typing, force) {
    const chat = activeChat(); if (!chat) return;
    if (typing) {
      notifyTyping();
      ui.persistTyping.add(chat.id);
      clearTimeout(inputTypingTimer);
      inputTypingTimer = setTimeout(() => inputTypingState(false), 2600);
    } else if (ui.persistTyping.has(chat.id) || force) {
      ui.persistTyping.delete(chat.id);
      clearTimeout(inputTypingTimer);
      sendWS({ type: 'typing', chatId: chat.id, typing: false });
    }
  }
  function setInputForChat(chatId) {
    const inp = $('#msgInput'); if (!inp) return;
    inp.value = (chatId && data.drafts.get(chatId)) || '';
    autoGrow();
  }
  /* ================= Панели: поиск, настройки, «Поделиться», устройства, группа ================= */
  function markActiveCharm() {
    $$('.charm').forEach((b) => {
      const p = b.dataset.pane; if (!p) return;
      const on = !!ui.pane && p === ui.pane;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function openCharms() {
    if (!data.user) return;
    if (ui.pane) closePane();
    hideEmojiPanel();
    ui.charms = true;
    document.body.classList.add('charms-open');
    $('#charms').setAttribute('aria-hidden', 'false');
    markActiveCharm();
  }
  function closeCharms() {
    if (!ui.charms) return;
    ui.charms = false;
    document.body.classList.remove('charms-open');
    $('#charms').setAttribute('aria-hidden', 'true');
  }
  function focusPaneId(id) { const el = $('#' + id); if (el) el.focus({ preventScroll: true }); }
  function focusPaneSel(sel) { const el = $('#pane').querySelector(sel); if (el) el.focus({ preventScroll: true }); }
  function openPane(kind) {
    if (!data.user || !['search', 'settings', 'share', 'devices', 'group', 'channel', 'community', 'communityAdd', 'communityChat'].includes(kind)) return;
    ui.pane = kind; ui.groupErr = ''; ui.paneBusy = false;
    closeCharms(); hideEmojiPanel();
    if (ui.appbar && ui.screen === 'hub') { ui.appbar = false; if (activeChat()) renderAppbar(activeChat()); }
    const pane = $('#pane');
    pane.setAttribute('aria-hidden', 'false');
    document.body.classList.add('pane-open');
    renderPane();
    setTimeout(() => {
      if (ui.pane !== kind) return;
      if (kind === 'search') { const i = $('#searchInput'); if (i) i.focus(); }
      else if (kind === 'group') { const i = $('#groupTitle'); if (i) i.focus(); }
      else if (kind === 'channel') { const i = $('#chTitle'); if (i) i.focus(); }
      else if (kind === 'community') { const i = $('#comTitle'); if (i) i.focus(); }
      else if (kind === 'communityAdd') { const i = $('#addSearch'); if (i) i.focus(); }
      else if (kind === 'communityChat') { const i = $('#comChatTitle'); if (i) i.focus(); }
      else { const b = pane.querySelector('.pane-head [data-action="close-pane"]'); if (b) b.focus(); }
    }, 40);
  }
  function closePane() {
    if (!ui.pane) return;
    ui.pane = null;
    document.body.classList.remove('pane-open');
    $('#pane').setAttribute('aria-hidden', 'true');
    markActiveCharm();
    const ae = document.activeElement;
    if (!ae || ae === document.body || ae.closest('#pane')) {
      const sel = ui.screen === 'start' ? '#startTiles .tile'
        : ui.screen === 'hub' ? '#chatList .chat-item[aria-current="true"], #msgInput'
        : ui.screen === 'people' ? '#peopleSearch'
        : ui.screen === 'channels' ? '#channelsSearch'
        : ui.screen === 'communities' ? '#communitiesSearch'
        : ui.screen === 'channelView' ? '#channelHead .chat-back'
        : ui.screen === 'communityView' ? '#communityHead .chat-back'
        : '#loginUsername';
      const f = document.querySelector(sel);
      if (f && f.focus) f.focus({ preventScroll: true });
    }
  }
  function renderPane() {
    const kind = ui.pane; if (!kind) return;
    const titles = { search: 'Поиск', settings: 'Настройки', share: 'Поделиться', devices: 'Устройства', group: 'Новая группа', channel: 'Новый канал', community: 'Новое сообщество', communityAdd: 'Добавить участников', communityChat: 'Новый чат' };
    const icons = { search: 'search', settings: 'gear', share: 'share', devices: 'devices', group: 'group', channel: 'broadcast', community: 'community', communityAdd: 'plus', communityChat: 'group' };
    $('#paneTitle').textContent = titles[kind];
    $('use', $('#paneIcon')).setAttribute('href', '#i-' + icons[kind]);
    const body = $('#paneBody');
    if (kind === 'search') body.innerHTML = searchPaneHTML();
    else if (kind === 'settings') body.innerHTML = settingsPaneHTML();
    else if (kind === 'share') body.innerHTML = sharePaneHTML();
    else if (kind === 'devices') body.innerHTML = devicesPaneHTML();
    else if (kind === 'group') body.innerHTML = groupPaneHTML();
    else if (kind === 'channel') body.innerHTML = channelPaneHTML();
    else if (kind === 'community') body.innerHTML = communityPaneHTML();
    else if (kind === 'communityAdd') body.innerHTML = addMembersPaneHTML();
    else body.innerHTML = communityChatPaneHTML();
    markActiveCharm();
  }

  /* ---------- Поиск ---------- */
  function markText(text, q) {
    const safe = esc(text), needle = String(q || '').trim();
    if (!needle) return safe;
    const pattern = esc(needle).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try { return safe.replace(new RegExp(pattern, 'ig'), '<mark>$&</mark>'); } catch (e) { return safe; }
  }
  function searchPaneHTML() {
    return '<div class="search-box">' + icon('search') + '<input id="searchInput" type="search" placeholder="Чаты, люди, сообщения" aria-label="Поиск по чатам, людям и сообщениям" value="' + esc(ui.search) + '" maxlength="60" autocomplete="off" spellcheck="false"></div>' +
      '<p class="search-hint" id="searchHint" role="status">' + (normalizeText(ui.search) ? 'Ищем…' : 'Введите слово — поиск идёт по названиям чатов, людям и тексту сообщений в ваших чатах.') + '</p>' +
      '<div class="results" id="searchResults"></div>';
  }
  let searchTimer = null;
  function scheduleSearch() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 220);
  }
  async function runSearch() {
    const q = ui.search.trim(), seq = ++ui.searchSeq;
    if (!normalizeText(q)) { const hint = $('#searchHint'), res = $('#searchResults'); if (hint) hint.textContent = 'Введите слово — поиск идёт по названиям чатов, людям и тексту сообщений в ваших чатах.'; if (res) res.innerHTML = ''; return; }
    try {
      const res = await api('GET', '/api/search?q=' + encodeURIComponent(q));
      if (seq !== ui.searchSeq) return;
      ui.searchResult = res;
      (res.users || []).forEach((u) => upsertUser(u));
      renderSearchResults(q);
    } catch (err) {
      if (seq !== ui.searchSeq) return;
      const hint = $('#searchHint'); if (hint) hint.textContent = 'Не удалось выполнить поиск: ' + err.message;
    }
  }
  function renderSearchResults(q) {
    const res = ui.searchResult || { messages: [], users: [], chats: [], channels: [], communities: [], channelMessages: [] };
    const hint = $('#searchHint'), box = $('#searchResults'); if (!hint || !box) return;
    const channels = res.channels || [], communities = res.communities || [], channelMessages = res.channelMessages || [];
    const total = res.chats.length + res.messages.length + res.users.length + channels.length + communities.length + channelMessages.length;
    hint.textContent = total ? ('Найдено: ' + total) : 'Ничего не найдено. Попробуйте другое слово или часть фразы.';
    if (!total) { box.innerHTML = ''; return; }
    let html = '';
    if (res.chats.length) {
      html += '<h3 class="res-head">Чаты</h3>' + res.chats.map((c) => {
        const color = c.avatarColor || '#647687';
        return '<button type="button" class="result" data-action="search-open-chat" data-chat="' + c.id + '" aria-label="Открыть чат ' + esc(chatTitle(c)) + '"><span class="r-ava" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + chatAvatarInner(c) + '</span>' +
          '<span class="r-body"><span class="r-top"><span class="r-name">' + markText(chatTitle(c), q) + '</span><span class="r-time">' + (c.kind === 'group' ? 'группа' : 'личный') + '</span></span><span class="r-text">' + esc(previewText(c)) + '</span></span></button>';
      }).join('');
    }
    if (res.users.length) {
      html += '<h3 class="res-head">Люди</h3>' + res.users.map((u) => {
        const color = u.color || '#647687';
        const label = u.displayName + ', #' + u.username + (u.directChatId ? '. Открыть чат' : '. Написать личное сообщение');
        return '<button type="button" class="result" data-action="search-open-user" data-user="' + u.id + '" aria-label="' + esc(label) + '"><span class="r-ava" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar(u) + '</span>' +
          '<span class="r-body"><span class="r-top"><span class="r-name">' + markText(u.displayName, q) + '</span><span class="r-time">' + (uiOnline(u.id, u.online) ? 'в сети' : 'не в сети') + '</span></span><span class="r-text">#' + markText(u.username, q) + (u.directChatId ? ' · чат уже есть' : ' · начать чат') + '</span></span></button>';
      }).join('');
    }
    if (channels.length) {
      html += '<h3 class="res-head">Каналы</h3>' + channels.map((ch) => {
        const title = channelTitle(ch), color = ch.color || '#647687';
        return '<button type="button" class="result" data-action="search-open-channel" data-channel="' + ch.id + '" aria-label="Открыть канал ' + esc(title) + '"><span class="r-ava" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar(channelEntity(ch)) + '</span>' +
          '<span class="r-body"><span class="r-top"><span class="r-name">' + markText(title, q) + '</span><span class="r-time">' + (ch.subscribed ? 'вы подписаны' : 'канал') + '</span></span><span class="r-text">' + esc(ch.description || channelPreview(ch)) + '</span></span></button>';
      }).join('');
    }
    if (communities.length) {
      html += '<h3 class="res-head">Сообщества</h3>' + communities.map((com) => {
        const title = com.title || 'Сообщество', color = com.color || '#647687';
        return '<button type="button" class="result" data-action="search-open-community" data-community="' + com.id + '" aria-label="Открыть сообщество ' + esc(title) + '"><span class="r-ava" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar({ avatarUrl: com.avatarUrl, title }) + '</span>' +
          '<span class="r-body"><span class="r-top"><span class="r-name">' + markText(title, q) + '</span><span class="r-time">' + (com.isMember ? 'вы участник' : 'сообщество') + '</span></span><span class="r-text">' + esc(com.description || ('участников: ' + (com.membersCount || 0))) + '</span></span></button>';
      }).join('');
    }
    if (res.messages.length) {
      html += '<h3 class="res-head">Сообщения</h3>' + res.messages.map((m) => {
        const mine = data.user && m.senderId === data.user.id;
        const who = mine ? 'Вы' : (m.sender ? m.sender.displayName : 'Участник');
        const label = 'Открыть чат ' + m.chatTitle + ': ' + m.text;
        return '<button type="button" class="result" data-action="search-open-msg" data-chat="' + m.chatId + '" data-msg="' + m.id + '" aria-label="' + esc(label) + '"><span class="r-ava" style="background:' + (m.sender && m.sender.color || '#647687') + ';color:#fff" aria-hidden="true">' + (m.sender && m.sender.avatarUrl ? '<img src="' + esc(m.sender.avatarUrl) + '" alt="" loading="lazy">' : esc(firstInitial(who))) + '</span>' +
          '<span class="r-body"><span class="r-top"><span class="r-name">' + esc(m.chatTitle) + '</span><span class="r-time">' + fmtListTime(tsOf(m.createdAt)) + '</span></span><span class="r-text">' + esc(who) + ': ' + markText(m.text, q) + '</span></span></button>';
      }).join('');
    }
    if (channelMessages.length) {
      html += '<h3 class="res-head">Публикации каналов</h3>' + channelMessages.map((m) => {
        const who = m.sender ? m.sender.displayName : 'Канал';
        return '<button type="button" class="result" data-action="search-open-channel-msg" data-channel="' + m.channelId + '" data-msg="' + m.id + '" aria-label="Открыть канал ' + esc(m.channelTitle) + ': ' + esc(m.text) + '"><span class="r-ava" style="background:' + ((m.sender && m.sender.color) || '#647687') + ';color:#fff" aria-hidden="true">' + (m.sender && m.sender.avatarUrl ? '<img src="' + esc(m.sender.avatarUrl) + '" alt="" loading="lazy">' : esc(firstInitial(who))) + '</span>' +
          '<span class="r-body"><span class="r-top"><span class="r-name">' + esc(m.channelTitle) + '</span><span class="r-time">' + fmtListTime(tsOf(m.createdAt)) + '</span></span><span class="r-text">' + markText(m.text, q) + '</span></span></button>';
      }).join('');
    }
    box.innerHTML = html;
  }
  function updateSearchResults() { if (ui.searchResult) renderSearchResults(ui.search.trim()); }

  /* ---------- Настройки ---------- */
  function settingsPaneHTML() {
    const u = data.user;
    const swatches = ACCENTS.map((c) => '<button type="button" class="swatch" data-action="set-accent" data-color="' + c + '" style="background:' + c + '" aria-label="Цвет акцента ' + c + '" aria-pressed="' + (prefs.accent === c ? 'true' : 'false') + '">' + (prefs.accent === c ? icon('check') : '') + '</button>').join('');
    const themeCard = (id, label) => '<button type="button" class="theme-card" data-action="set-theme" data-theme="' + id + '" aria-pressed="' + (prefs.theme === id ? 'true' : 'false') + '"><span class="t-prev t-prev-' + id + '" aria-hidden="true"><i></i><i></i></span><span class="t-name">' + label + '</span></button>';
    const switchBtn = (id, action, on, label) => '<button type="button" class="switch" id="' + id + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" data-action="' + action + '" aria-label="' + label + '"></button>';
    const swatchesColors = ACCENTS.map((c) => '<button type="button" class="swatch" data-action="set-color" data-color="' + c + '" style="background:' + c + '" aria-label="Цвет профиля ' + c + '" aria-pressed="' + (u.color === c ? 'true' : 'false') + '">' + (u.color === c ? icon('check') : '') + '</button>').join('');
    return '<section class="set-group"><h3>Профиль</h3>' +
        '<div class="profile-row"><span class="profile-ava" style="background:' + u.color + ';color:' + inkFor(u.color) + '" aria-hidden="true">' + entityAvatar(u) + '</span>' +
        '<div class="profile-info"><b>' + esc(u.displayName) + '</b><span>#' + esc(u.username) + ' · ' + (uiOnline(u.id, true) ? 'в сети' : 'не в сети') + '</span></div></div>' +
        '<div class="profile-actions"><button type="button" class="btn ghost" data-action="upload-avatar" data-kind="me">' + icon('image') + (u.avatarUrl ? 'Сменить фото' : 'Загрузить фото') + '</button>' +
        (u.avatarUrl ? '<button type="button" class="btn ghost" data-action="remove-avatar" data-kind="me">' + icon('close') + 'Убрать фото</button>' : '') + '</div>' +
        '<p class="set-note">JPG, PNG или WebP до 512 КБ. Без фото показывается первая буква имени на цветном фоне.</p>' +
        '<label class="set-note" for="nameInput">Имя, которое увидят другие пользователи</label>' +
        '<div class="field"><input id="nameInput" type="text" maxlength="40" value="' + esc(u.displayName) + '" aria-label="Отображаемое имя" aria-describedby="nameErr"><button type="button" class="btn" data-action="save-name">Сохранить</button></div>' +
        '<p class="field-err" id="nameErr" role="alert"></p>' +
        '<div class="set-note">Цвет плитки и аватара</div><div class="swatches">' + swatchesColors + '</div>' +
        '<button type="button" class="btn ghost" data-action="copy-profile-link">' + icon('link') + 'Скопировать мою ссылку</button></section>' +
      '<section class="set-group"><h3>Цвет акцента</h3><div class="swatches">' + swatches + '</div>' +
        '<p class="set-note">Акцент меняет цвет плитки «Сообщения», кнопок, своих сообщений и активных элементов. Хранится в этом браузере.</p></section>' +
      '<section class="set-group"><h3>Тема</h3><div class="theme-row">' + themeCard('dark', 'Тёмная') + themeCard('light', 'Светлая') + '</div></section>' +
      '<section class="set-group"><h3>Уведомления</h3>' +
        '<div class="toggle-row"><div class="tl"><b>Звук уведомлений</b><span>Короткий сигнал при новом сообщении</span></div>' + switchBtn('swSound', 'toggle-sound', prefs.sound, 'Звук уведомлений') + '</div>' +
        '<div class="toggle-row"><div class="tl"><b>Всплывающие уведомления</b><span>Показывать, когда вкладка не активна</span></div>' + switchBtn('swNotif', 'toggle-notifications', prefs.notifications, 'Всплывающие уведомления') + '</div>' +
      '</section>' +
      '<section class="set-group"><h3>Аккаунт</h3>' +
        '<button type="button" class="btn ghost" data-action="logout">' + icon('logout') + 'Выйти из аккаунта</button>' +
        '<p class="set-note">Выйти можно на любом устройстве — сессия хранится на сервере до 30 дней.</p></section>';
  }

  /* ---------- Поделиться ---------- */
  function sharePaneHTML() {
    const chat = activeChat() || chatList()[0] || null;
    if (!chat) return '<p class="set-note">Пока нечем поделиться: чатов нет. Найдите собеседника в разделе «Люди» и начните переписку.</p>';
    const list = data.messages.get(chat.id) || [];
    let m = null;
    for (let i = list.length - 1; i >= 0; i--) { if (data.user && list[i].senderId !== data.user.id) { m = list[i]; break; } }
    if (!m) m = list[list.length - 1] || null;
    if (!m) return '<p class="set-note">Пока нечем поделиться: в чате «' + esc(chatTitle(chat)) + '» ещё нет сообщений. Напишите первым — и последнее сообщение появится здесь.</p>';
    const who = data.user && m.senderId === data.user.id ? data.user.displayName : (m.sender ? m.sender.displayName : chatTitle(chat));
    const when = fmtDay(tsOf(m.createdAt)) + ', ' + fmtTime(tsOf(m.createdAt));
    const full = '«' + m.text + '» — ' + who + ', ' + when + ' (Modern messenger)';
    const canShare = typeof navigator.share === 'function';
    const link = chat.kind === 'direct' && chat.peer ? chatInviteLink(chat.peer.username) : null;
    return '<p class="set-note">Поделиться последним входящим сообщением из чата «' + esc(chatTitle(chat)) + '».</p>' +
      '<div class="share-preview"><b>' + esc(who) + '</b><p>' + esc(m.text) + '</p><span class="set-note">' + esc(when) + '</span></div>' +
      '<div class="share-actions"><button type="button" class="btn" data-action="share-copy" data-text="' + esc(full) + '">' + icon('copy') + 'Скопировать текст</button>' +
      (link ? '<button type="button" class="btn ghost" data-action="share-copy" data-text="' + esc(link) + '">' + icon('link') + 'Скопировать ссылку на чат с ' + esc(chat.peer.displayName) + '</button>' : '') +
      (canShare
        ? '<button type="button" class="btn ghost" data-action="share-native" data-text="' + esc(full) + '">' + icon('share') + 'Системное окно «Поделиться»</button>'
        : '<button type="button" class="btn ghost" disabled title="Браузер не поддерживает системное окно «Поделиться»">' + icon('share') + 'Системное окно «Поделиться»</button>' +
          '<p class="set-note">Этот браузер не поддерживает системное окно «Поделиться» — используйте копирование текста или ссылки.</p>') +
      '</div>';
  }

  /* ---------- Устройства ---------- */
  function devicesPaneHTML() {
    const dpr = window.devicePixelRatio || 1;
    const rows = [
      ['Экран', window.screen.width + ' × ' + window.screen.height + ' px' + (dpr !== 1 ? ' · масштаб ' + dpr : '')],
      ['Окно', window.innerWidth + ' × ' + window.innerHeight + ' px'],
      ['Оформление', (prefs.theme === 'light' ? 'светлая тема' : 'тёмная тема') + ', акцент ' + prefs.accent],
      ['Соединение', ui.wsReady ? 'WebSocket подключён' : (navigator.onLine ? 'переподключаемся…' : 'нет сети')],
      ['Звук', prefs.sound ? 'включён' : 'выключен'],
      ['Уведомления', prefs.notifications ? 'включены' : 'выключены'],
      ['Аккаунт', data.user ? data.user.displayName + ' (#' + data.user.username + ')' : '—']
    ];
    return '<div class="pane-list">' + rows.map(([a, b]) => '<div class="pane-row"><span>' + a + '</span><span>' + esc(b) + '</span></div>').join('') + '</div>' +
      '<div class="toggle-row" style="padding-top:0"><div class="tl"><b>Проверить звук</b><span>Короткий двойной сигнал, как при новом сообщении</span></div><button type="button" class="btn ghost" data-action="test-sound">' + icon('sound') + 'Проверить</button></div>' +
      '<p class="set-note">Сообщения хранятся на сервере Modern messenger, а не в браузере: откройте сайт с другого устройства и войдите под тем же аккаунтом.</p>';
  }

  /* ---------- Новая группа ---------- */
  async function loadGroupUsers(query) {
    const seq = ++ui.groupSeq;
    try {
      const res = await api('GET', '/api/users' + (query ? '?q=' + encodeURIComponent(query) : ''));
      if (seq !== ui.groupSeq) return;
      ui.groupUsers = res.users || [];
      ui.groupUsers.forEach((u) => upsertUser(u));
      if (ui.pane === 'group') { const box = $('#groupUsers'); if (box) { box.innerHTML = groupUsersHTML(); } }
    } catch (err) { showToast({ title: 'Не удалось загрузить пользователей', text: err.message }); }
  }
  function groupUsersHTML() {
    const list = ui.groupUsers || [];
    if (!list.length) return '<p class="set-note">' + (ui.groupUserQuery ? 'Никого не нашли. Измените запрос.' : 'Других зарегистрированных пользователей пока нет.') + '</p>';
    return list.map((u) => {
      const checked = ui.groupSel.has(u.id);
      const color = u.color || '#647687';
      return '<label class="check-row"><input type="checkbox" data-action="group-toggle" data-id="' + u.id + '"' + (checked ? ' checked' : '') + ' aria-label="Добавить ' + esc(u.displayName) + '">' +
        '<span class="cr-ava" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar(u) + '</span>' +
        '<span class="cr-name"><b>' + esc(u.displayName) + '</b><span>#' + esc(u.username) + '</span></span>' +
        '<span class="cr-on' + (uiOnline(u.id, u.online) ? ' on' : '') + '" aria-hidden="true"></span></label>';
    }).join('');
  }
  function groupPaneHTML() {
    const sel = Array.from(ui.groupSel).map((id) => data.users.get(id)).filter(Boolean);
    const chips = sel.map((u) => '<span class="chip">' + esc(u.displayName) + '<button type="button" data-action="group-toggle" data-id="' + u.id + '" aria-label="Убрать ' + esc(u.displayName) + ' из группы">' + icon('close') + '</button></span>').join('');
    return '<p class="set-note">Группа — общий чат для нескольких зарегистрированных пользователей. Сообщения в ней видят все участники.</p>' +
      '<label class="set-note" for="groupTitle">Название группы</label>' +
      '<div class="field"><input id="groupTitle" type="text" maxlength="60" placeholder="например, Команда проекта" aria-label="Название группы" aria-describedby="groupErr" value="' + esc(ui.groupTitle || '') + '"></div>' +
      '<p class="field-err" id="groupErr" role="alert">' + esc(ui.groupErr || '') + '</p>' +
      '<div class="set-note">Участники' + (sel.length ? ' · выбрано: ' + sel.length : '') + '</div>' +
      (sel.length ? '<div class="chips" id="groupChips">' + chips + '</div>' : '') +
      '<div class="search-box">' + icon('search') + '<input id="groupSearch" type="search" placeholder="Найти пользователя" aria-label="Поиск участников" maxlength="50" autocomplete="off" value="' + esc(ui.groupUserQuery || '') + '"></div>' +
      '<div class="checks" id="groupUsers">' + groupUsersHTML() + '</div>' +
      '<button type="button" class="btn" data-action="create-group" id="createGroupBtn"' + (ui.groupBusy ? ' disabled' : '') + '>' + icon('group') + (ui.groupBusy ? 'Создаём…' : 'Создать группу') + '</button>';
  }
  async function createGroup() {
    if (ui.groupBusy) return;
    const titleInput = $('#groupTitle'), err = $('#groupErr');
    const title = titleInput ? titleInput.value.trim().replace(/\s+/g, ' ') : '';
    ui.groupTitle = titleInput ? titleInput.value : '';
    const ids = Array.from(ui.groupSel);
    let message = '';
    if (!title) message = 'Введите название группы.';
    else if (title.length > 60) message = 'Название: не длиннее 60 символов.';
    else if (!ids.length) message = 'Выберите хотя бы одного участника.';
    ui.groupErr = message; if (err) err.textContent = message;
    if (message) { if (titleInput) { titleInput.setAttribute('aria-invalid', message && !title ? 'true' : 'false'); titleInput.focus(); } return; }
    ui.groupBusy = true; const btn = $('#createGroupBtn'); if (btn) { btn.disabled = true; btn.textContent = 'Создаём…'; }
    try {
      const res = await api('POST', '/api/chats/group', { title, memberIds: ids });
      rememberChatUsers(res.chat); data.chats.set(res.chat.id, res.chat);
      ui.groupSel.clear(); ui.groupTitle = ''; ui.groupUserQuery = ''; ui.groupErr = ''; ui.groupBusy = false;
      closePane(); hideToast();
      await openChat(res.chat.id);
      showToast({ title: 'Группа создана', text: '«' + res.chat.title + '» — участников: ' + (res.chat.members || []).length });
    } catch (err) {
      ui.groupBusy = false; ui.groupErr = err.message;
      if (ui.pane === 'group') { const e = $('#groupErr'); if (e) e.textContent = err.message; const b = $('#createGroupBtn'); if (b) { b.disabled = false; b.innerHTML = icon('group') + 'Создать группу'; } }
    }
  }

  /* ================= Каналы ================= */
  function refreshCatalogViews() {
    if (!data.user) return;
    if (ui.screen === 'start') renderStart();
    else if (ui.screen === 'hub') renderSidebar();
    else if (ui.screen === 'channels') renderChannels();
    else if (ui.screen === 'channelView') renderChannel({ keepScroll: true });
    else if (ui.screen === 'communities') renderCommunities();
    else if (ui.screen === 'communityView') renderCommunity();
  }
  async function loadChannels(query) {
    if (!data.user) return;
    const seq = ++ui.channelsSeq;
    try {
      const res = await api('GET', '/api/channels' + (query ? '?q=' + encodeURIComponent(query) : ''));
      if (seq !== ui.channelsSeq) return;
      const items = res.channels || [];
      if (!query) {
        ui.channelsTotal = res.total || 0;
        data.channels = new Map();
        ui.channelItems = items;
        items.forEach((ch) => storeChannel(ch));
        refreshCatalogViews();
      } else {
        ui.channelItems = items;
        items.forEach((ch) => storeChannel(ch));
        if (ui.screen === 'channels') renderChannels();
      }
    } catch (err) {
      if (seq !== ui.channelsSeq) return;
      showToast({ title: 'Не удалось загрузить каналы', text: err.message });
    }
  }
  function renderChannels() {
    const count = $('#channelsCount');
    if (count) count.textContent = ui.channelsTotal ? ('Всего каналов: ' + ui.channelsTotal) : '';
    const list = $('#channelsList'), empty = $('#channelsEmpty'); if (!list || !empty) return;
    const keep = focusSelectorFor(document.activeElement, list);
    const items = ui.channelItems || Array.from(data.channels.values());
    list.innerHTML = items.map(channelCatalogHTML).join('');
    if (!items.length) {
      empty.hidden = false;
      empty.innerHTML = ui.channelsQ
        ? '<h2>Каналы не найдены</h2><p>По запросу «' + esc(ui.channelsQ) + '» ничего нет. Измените запрос.</p>'
        : '<h2>Каналов пока нет</h2><p>Создайте первый канал — публикуйте новости и заметки, а остальные пользователи смогут подписаться.</p><button type="button" class="btn" data-action="open-create-channel-pane">' + icon('broadcast') + 'Создать канал</button>';
    } else { empty.hidden = true; empty.innerHTML = ''; }
    if (keep) { const el = list.querySelector(keep); if (el) el.focus({ preventScroll: true }); }
  }
  function channelCatalogHTML(ch) {
    const color = ch.color || '#647687', title = channelTitle(ch);
    const subs = ch.subscribersCount || 0;
    let action;
    if (ch.isOwner) action = '<button type="button" class="btn ghost catalog-action on" disabled title="Вы владелец канала">Владелец</button>';
    else action = '<button type="button" class="btn' + (ch.subscribed ? ' ghost' : '') + ' catalog-action' + (ch.subscribed ? ' on' : '') + '" data-action="channel-subscribe-toggle" data-id="' + ch.id + '" data-sub="' + (ch.subscribed ? '1' : '0') + '" aria-label="' + esc((ch.subscribed ? 'Отписаться от канала ' : 'Подписаться на канал ') + title) + '">' + (ch.subscribed ? 'Подписан' : 'Подписаться') + '</button>';
    return '<div class="catalog-item"><button type="button" class="catalog-main" data-action="open-channel" data-id="' + ch.id + '" aria-label="Открыть канал ' + esc(title) + '">' +
      '<span class="r-ava" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar(channelEntity(ch)) + '</span>' +
      '<span class="r-body"><span class="r-top"><span class="r-name">' + esc(title) + '</span><span class="r-time">' + (ch.unread ? ch.unread + ' ' + plural(ch.unread, 'новый', 'новых', 'новых') : '') + '</span></span>' +
      '<span class="r-text">' + esc(ch.description || channelPreview(ch)) + '</span>' +
      '<span class="r-kind">' + subs + ' ' + plural(subs, 'подписчик', 'подписчика', 'подписчиков') + (ch.lastMessage ? ' · ' + fmtListTime(tsOf(ch.lastMessage.createdAt)) : '') + '</span></span></button>' + action + '</div>';
  }
  async function toggleChannelSubscribe(id, currentlySub) {
    try {
      const res = await api('POST', '/api/channels/' + id + '/' + (currentlySub ? 'unsubscribe' : 'subscribe'), {});
      storeChannel(res.channel);
      refreshCatalogViews();
      showToast({ title: res.channel.subscribed ? 'Вы подписались' : 'Вы отписались', text: 'Канал «' + res.channel.title + '»' });
    } catch (err) { showToast({ title: 'Не удалось изменить подписку', text: err.message }); }
  }
  async function openChannel(id) {
    hideEmojiPanel(); closePane(); closeCharms();
    if (!data.channels.has(id)) return;
    ui.channelId = id; ui.confirmDeleteChannel = false;
    showScreen('channelView');
    const token = (ui.channelOpenToken = (ui.channelOpenToken || 0) + 1);
    const needMsgs = !data.channelMessages.has(id);
    try {
      const [chRes, msgRes] = await Promise.all([
        api('GET', '/api/channels/' + id),
        needMsgs ? api('GET', '/api/channels/' + id + '/messages?limit=50') : Promise.resolve(null)
      ]);
      if (ui.channelOpenToken !== token || ui.screen !== 'channelView' || ui.channelId !== id) return;
      storeChannel(chRes.channel);
      if (msgRes) { data.channelMessages.set(id, msgRes.messages.slice()); data.channelHasMore.set(id, !!msgRes.hasMore); }
      renderChannel();
      maybeMarkChannelRead();
    } catch (err) {
      if (ui.channelOpenToken !== token) return;
      showToast({ title: 'Не удалось открыть канал', text: err.message });
    }
  }
  async function resyncOpenChannel() {
    if (ui.screen !== 'channelView' || !ui.channelId) return;
    const id = ui.channelId;
    try {
      const [chRes, msgRes] = await Promise.all([
        api('GET', '/api/channels/' + id),
        data.channelMessages.has(id) ? Promise.resolve(null) : api('GET', '/api/channels/' + id + '/messages?limit=50')
      ]);
      if (ui.screen !== 'channelView' || ui.channelId !== id) return;
      storeChannel(chRes.channel);
      if (msgRes) { data.channelMessages.set(id, msgRes.messages.slice()); data.channelHasMore.set(id, !!msgRes.hasMore); }
      renderChannel({ keepScroll: true });
      maybeMarkChannelRead();
    } catch (e) { /* попробуем при следующем событии */ }
  }
  function channelMsgHTML(ch, m, prevKey, prevTs, prevDay) {
    let html = '';
    const t = tsOf(m.createdAt), dk = dayKey(t);
    if (dk !== prevDay.value) { html += '<div class="day"><span>' + fmtDay(t) + '</span></div>'; prevDay.value = dk; prevKey.value = null; }
    const mine = data.user && m.senderId === data.user.id;
    const key = mine ? 'me' : String(m.senderId);
    const first = prevKey.value === null || prevKey.value !== key || (t - prevTs.value) > 5 * 60000;
    html += '<div class="msg' + (mine ? ' me' : '') + (first ? ' first' : '') + '" data-mid="' + esc(String(m.id)) + '">' +
      '<div class="bubble"><span class="bubble-text">' + esc(m.text) + '</span></div>' +
      '<span class="msg-meta">' + fmtTime(t) + '</span></div>';
    prevKey.value = key; prevTs.value = t;
    return html;
  }
  function renderChannel(opts) {
    opts = opts || {};
    const ch = data.channels.get(ui.channelId);
    const head = $('#channelHead'), info = $('#channelInfo'), msgs = $('#channelMsgs'), comp = $('#channelComposer');
    if (!head || !info || !msgs || !comp) return;
    if (!ch) { head.innerHTML = ''; info.innerHTML = ''; msgs.innerHTML = ''; comp.hidden = true; renderChannelAppbar(null); return; }
    const color = ch.color || '#647687', title = channelTitle(ch);
    const subs = ch.subscribersCount || 0;
    const keepHead = focusSelectorFor(document.activeElement, head);
    head.innerHTML = '<button type="button" class="icon-btn chat-back" data-action="channel-back" aria-label="К списку каналов">' + icon('back') + '</button>' +
      '<span class="chat-avatar channel" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar(channelEntity(ch)) + '</span>' +
      '<div class="chat-meta"><h2>' + esc(title) + '</h2><p><span>' + esc(subs + ' ' + plural(subs, 'подписчик', 'подписчика', 'подписчиков') + (ch.unread ? ' · новых: ' + ch.unread : '')) + '</span></p></div>' +
      '<div class="chat-actions"><button type="button" class="icon-btn" data-action="toggle-channel-appbar" id="channelAppbarBtn" aria-label="Команды канала" aria-expanded="' + (ui.channelAppbar ? 'true' : 'false') + '" aria-controls="channelAppbar">' + icon('more') + '</button></div>';
    if (keepHead) { const el = head.querySelector(keepHead); if (el) el.focus({ preventScroll: true }); }
    let infoHtml = '';
    if (ch.description) infoHtml += '<p>' + esc(ch.description) + '</p>';
    let row = '';
    if (ch.isOwner) row += '<span class="channel-hint">Вы владелец — можно публиковать посты</span>';
    else row += '<button type="button" class="btn' + (ch.subscribed ? ' ghost' : '') + '" data-action="channel-subscribe-toggle" data-id="' + ch.id + '" data-sub="' + (ch.subscribed ? '1' : '0') + '">' + (ch.subscribed ? 'Вы подписаны · отписаться' : 'Подписаться') + '</button>';
    if (ch.isOwner) {
      row += '<button type="button" class="btn ghost" data-action="upload-avatar" data-kind="channel" data-id="' + ch.id + '">' + icon('image') + (ch.avatarUrl ? 'Сменить фото' : 'Фото канала') + '</button>';
      if (ch.avatarUrl) row += '<button type="button" class="btn ghost" data-action="remove-avatar" data-kind="channel" data-id="' + ch.id + '">' + icon('close') + 'Убрать фото</button>';
    }
    infoHtml += '<div class="channel-info-row">' + row + '</div>';
    info.innerHTML = infoHtml;
    const list = data.channelMessages.get(ch.id);
    const prevTop = msgs.scrollTop, prevH = msgs.scrollHeight, prevClient = msgs.clientHeight;
    const nearBottom = prevH - prevTop - prevClient < 100;
    let html = '<div class="msgs-inner">';
    if (!Array.isArray(list)) {
      html += '<div class="msgs-loading">Загружаем публикации…</div></div>'; msgs.innerHTML = html; renderChannelAppbar(ch); updateChannelComposer(); return;
    }
    if (data.channelHasMore.get(ch.id)) html += '<button type="button" class="load-more" data-action="load-older-channel"' + (ui.loadingOlderChannel ? ' disabled' : '') + '>' + (ui.loadingOlderChannel ? 'Загружаем…' : 'Показать более ранние посты') + '</button>';
    const prevKey = { value: null }, prevTs = { value: 0 }, prevDay = { value: null };
    list.forEach((m) => { html += channelMsgHTML(ch, m, prevKey, prevTs, prevDay); });
    if (!list.length) html += '<div class="msgs-empty"><h3>Пока нет публикаций</h3><p>' + (ch.isOwner ? 'Напишите первый пост — подписчики увидят его сразу.' : 'Загляните позже или подпишитесь, чтобы не пропустить новые посты.') + '</p></div>';
    html += '</div>';
    msgs.innerHTML = html;
    renderChannelAppbar(ch);
    comp.hidden = !ch.isOwner;
    updateChannelComposer();
    if (opts.keepScroll && !nearBottom) msgs.scrollTop = prevTop;
    else msgs.scrollTop = msgs.scrollHeight;
  }
  function renderChannelAppbar(ch) {
    const bar = $('#channelAppbar'), view = $('#channelView'); if (!bar) return;
    const open = !!(ui.channelAppbar && ch);
    if (view) view.classList.toggle('appbar-open', open);
    const btn = $('#channelAppbarBtn'); if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!ch) { bar.innerHTML = ''; return; }
    const keep = focusSelectorFor(document.activeElement, bar);
    bar.innerHTML = '<div class="appbar-inner">' +
      '<button type="button" class="ab-btn" data-action="to-channels" aria-label="Открыть раздел Каналы">' + icon('broadcast') + '<span>Каналы</span></button>' +
      (ch.isOwner
        ? '<button type="button" class="ab-btn ab-danger' + (ui.confirmDeleteChannel ? ' armed' : '') + '" data-action="delete-channel" aria-label="' + (ui.confirmDeleteChannel ? 'Нажмите ещё раз, чтобы удалить канал' : 'Удалить канал') + '">' + icon('close') + '<span>' + (ui.confirmDeleteChannel ? 'Точно удалить?' : 'Удалить канал') + '</span></button>'
        : '<button type="button" class="ab-btn" data-action="channel-subscribe-toggle" data-id="' + ch.id + '" data-sub="' + (ch.subscribed ? '1' : '0') + '" aria-label="' + (ch.subscribed ? 'Отписаться от канала' : 'Подписаться на канал') + '">' + icon('check') + '<span>' + (ch.subscribed ? 'Отписаться' : 'Подписаться') + '</span></button>') +
      '<button type="button" class="ab-btn" data-action="close-channel-appbar" aria-label="Скрыть панель команд">' + icon('close') + '<span>Скрыть</span></button></div>';
    if (keep) { const el = bar.querySelector(keep); if (el) el.focus({ preventScroll: true }); }
  }
  function maybeMarkChannelRead() {
    if (ui.screen !== 'channelView' || document.hidden) return;
    const ch = data.channels.get(ui.channelId); if (!ch || !ch.subscribed) return;
    const list = data.channelMessages.get(ch.id) || [];
    const maxId = list.reduce((mx, m) => Math.max(mx, m.id > 0 ? m.id : 0), 0);
    if (ch.unread > 0 || (maxId && maxId > (ch.lastReadMessageId || 0))) {
      const hadUnread = ch.unread > 0;
      if (hadUnread) ch.unread = 0;
      if (maxId > (ch.lastReadMessageId || 0)) ch.lastReadMessageId = maxId;
      if (hadUnread) renderChannel({ keepScroll: true });
      api('POST', '/api/channels/' + ch.id + '/read', maxId ? { messageId: maxId } : {})
        .then((res) => { if (res && res.channel) storeChannel(res.channel); })
        .catch(() => {});
    }
  }
  function updateChannelComposer() {
    const inp = $('#channelInput'), btn = $('#channelSendBtn'); if (!inp || !btn) return;
    btn.disabled = !inp.value.trim() || !!ui.channelBusy;
  }
  function autoGrowChannel() {
    const inp = $('#channelInput'); if (!inp) return;
    inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 160) + 'px';
    updateChannelComposer();
  }
  async function sendChannelPost() {
    if (ui.channelBusy) return;
    const inp = $('#channelInput'), btn = $('#channelSendBtn'); if (!inp) return;
    const ch = data.channels.get(ui.channelId); if (!ch || !ch.isOwner) return;
    const text = inp.value.replace(/\s+$/, '').trim();
    if (!text) { updateChannelComposer(); return; }
    if (text.length > 4000) { showToast({ title: 'Слишком длинный пост', text: 'До 4000 символов.' }); return; }
    ui.channelBusy = true; if (btn) btn.disabled = true;
    try {
      const res = await api('POST', '/api/channels/' + ch.id + '/messages', { text });
      if (res.channel) storeChannel(res.channel);
      const list = data.channelMessages.get(ch.id);
      if (Array.isArray(list)) { if (!list.some((m) => m.id === res.message.id)) list.push(res.message); }
      else data.channelMessages.set(ch.id, [res.message]);
      if (inp.value.trim() === text) { inp.value = ''; inp.style.height = 'auto'; }
      ui.channelBusy = false;
      if (ui.screen === 'channelView' && ui.channelId === ch.id) renderChannel();
    } catch (err) {
      ui.channelBusy = false;
      showToast({ title: 'Пост не опубликован', text: err.message });
      updateChannelComposer();
    }
  }
  async function loadOlderChannelMessages() {
    const ch = data.channels.get(ui.channelId); if (!ch || ui.loadingOlderChannel) return;
    const list = data.channelMessages.get(ch.id) || [];
    const minId = list.filter((m) => m.id > 0).reduce((mn, m) => Math.min(mn, m.id), Infinity);
    if (!Number.isFinite(minId)) return;
    ui.loadingOlderChannel = true; renderChannel({ keepScroll: true });
    try {
      const res = await api('GET', '/api/channels/' + ch.id + '/messages?before=' + minId + '&limit=50');
      if (ui.screen === 'channelView' && ui.channelId === ch.id) {
        if (res.messages.length) data.channelMessages.set(ch.id, res.messages.concat(data.channelMessages.get(ch.id) || []));
        data.channelHasMore.set(ch.id, !!res.hasMore);
      }
    } catch (err) { showToast({ title: 'Не удалось загрузить посты', text: err.message }); }
    finally { ui.loadingOlderChannel = false; if (ui.screen === 'channelView' && ui.channelId === ch.id) renderChannel({ keepScroll: true }); }
  }
  function disarmChannelLater() {
    clearTimeout(ui.armChannelTimer);
    ui.armChannelTimer = setTimeout(() => { if (ui.confirmDeleteChannel) { ui.confirmDeleteChannel = false; if (ui.screen === 'channelView' && data.channels.get(ui.channelId)) renderChannelAppbar(data.channels.get(ui.channelId)); } }, 4000);
  }
  async function deleteChannel() {
    const ch = data.channels.get(ui.channelId); if (!ch || !ch.isOwner) return;
    if (!ui.confirmDeleteChannel) {
      ui.confirmDeleteChannel = true; renderChannelAppbar(ch); disarmChannelLater();
      const b = $('#channelAppbar [data-action="delete-channel"]'); if (b) b.focus({ preventScroll: true });
      return;
    }
    try {
      await api('DELETE', '/api/channels/' + ch.id);
      data.channels.delete(ch.id); data.channelMessages.delete(ch.id); data.channelHasMore.delete(ch.id);
      ui.confirmDeleteChannel = false; ui.channelId = null;
      showScreen('channels');
      showToast({ title: 'Канал удалён', text: '«' + ch.title + '» больше не виден пользователям.' });
    } catch (err) {
      ui.confirmDeleteChannel = false; renderChannelAppbar(ch);
      showToast({ title: 'Не удалось удалить канал', text: err.message });
    }
  }

  /* ================= Сообщества ================= */
  async function loadCommunities(query) {
    if (!data.user) return;
    const seq = ++ui.communitiesSeq;
    try {
      const res = await api('GET', '/api/communities' + (query ? '?q=' + encodeURIComponent(query) : ''));
      if (seq !== ui.communitiesSeq) return;
      const items = res.communities || [];
      if (!query) {
        ui.communitiesTotal = res.total || 0;
        ui.communityItems = items;
        items.forEach((c) => storeCommunity(c));
        refreshCatalogViews();
      } else {
        ui.communityItems = items;
        items.forEach((c) => storeCommunity(c));
        if (ui.screen === 'communities') renderCommunities();
      }
    } catch (err) {
      if (seq !== ui.communitiesSeq) return;
      showToast({ title: 'Не удалось загрузить сообщества', text: err.message });
    }
  }
  function renderCommunities() {
    const count = $('#communitiesCount');
    if (count) count.textContent = ui.communitiesTotal ? ('Всего сообществ: ' + ui.communitiesTotal) : '';
    const list = $('#communitiesList'), empty = $('#communitiesEmpty'); if (!list || !empty) return;
    const keep = focusSelectorFor(document.activeElement, list);
    const items = ui.communityItems || Array.from(data.communities.values());
    list.innerHTML = items.map(communityCatalogHTML).join('');
    if (!items.length) {
      empty.hidden = false;
      empty.innerHTML = ui.communitiesQ
        ? '<h2>Сообщества не найдены</h2><p>По запросу «' + esc(ui.communitiesQ) + '» ничего нет. Измените запрос.</p>'
        : '<h2>Сообществ пока нет</h2><p>Создайте сообщество — внутри будет «Общий чат», а участники и дополнительные чаты добавляются в один клик.</p><button type="button" class="btn" data-action="open-create-community-pane">' + icon('community') + 'Создать сообщество</button>';
    } else { empty.hidden = true; empty.innerHTML = ''; }
    if (keep) { const el = list.querySelector(keep); if (el) el.focus({ preventScroll: true }); }
  }
  function communityCatalogHTML(com) {
    const color = com.color || '#647687', title = com.title || 'Сообщество';
    const members = com.membersCount || 0, chats = com.chatsCount || 0;
    const action = com.isMember
      ? '<button type="button" class="btn ghost catalog-action" data-action="open-community" data-id="' + com.id + '" aria-label="Открыть сообщество ' + esc(title) + '">Открыть</button>'
      : '<button type="button" class="btn catalog-action" data-action="community-join" data-id="' + com.id + '" aria-label="Вступить в сообщество ' + esc(title) + '">Вступить</button>';
    return '<div class="catalog-item"><button type="button" class="catalog-main" data-action="open-community" data-id="' + com.id + '" aria-label="Открыть сообщество ' + esc(title) + '">' +
      '<span class="r-ava" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar({ avatarUrl: com.avatarUrl, title }) + '</span>' +
      '<span class="r-body"><span class="r-top"><span class="r-name">' + esc(title) + '</span><span class="r-time">' + (com.unread ? com.unread + ' ' + plural(com.unread, 'новый', 'новых', 'новых') : '') + '</span></span>' +
      '<span class="r-text">' + esc(com.description || 'Описание пока не добавлено') + '</span>' +
      '<span class="r-kind">' + members + ' ' + plural(members, 'участник', 'участника', 'участников') + ' · ' + chats + ' ' + plural(chats, 'чат', 'чата', 'чатов') + '</span></span></button>' + action + '</div>';
  }
  async function openCommunity(id) {
    hideEmojiPanel(); closePane(); closeCharms();
    if (!data.communities.has(id)) return;
    ui.communityId = id; ui.confirmLeaveCommunity = false; ui.confirmDeleteCommunity = false;
    showScreen('communityView');
    const token = (ui.communityOpenToken = (ui.communityOpenToken || 0) + 1);
    try {
      const res = await api('GET', '/api/communities/' + id);
      if (ui.communityOpenToken !== token || ui.screen !== 'communityView' || ui.communityId !== id) return;
      storeCommunity(res.community);
      renderCommunity();
    } catch (err) {
      if (ui.communityOpenToken !== token) return;
      showToast({ title: 'Не удалось открыть сообщество', text: err.message });
    }
  }
  function communityChatRowHTML(c0) {
    const c = data.chats.get(c0.id) || c0;
    const title = c.title || c0.title || 'Чат';
    const color = c.avatarColor || c0.avatarColor || '#647687';
    const members = c.members ? c.members.length : (c0.membersCount || 0);
    const unread = c.unread || c0.unread || 0;
    const last = c.lastMessage;
    const time = last ? fmtListTime(tsOf(last.createdAt)) : (c.createdAt ? fmtListTime(tsOf(c.createdAt)) : '');
    return '<button type="button" class="chat-item" data-action="community-open-chat" data-id="' + c0.id + '" aria-label="Открыть чат ' + esc(title) + '">' +
      '<span class="ci-ava group" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar({ avatarUrl: c.avatarUrl || c0.avatarUrl, title }) + '</span>' +
      '<span class="ci-body"><span class="ci-top"><span class="ci-name">' + esc(title) + '</span><span class="ci-time">' + time + '</span></span>' +
      '<span class="ci-bottom"><span class="ci-preview">' + esc(last ? previewText(c) : (members + ' ' + plural(members, 'участник', 'участника', 'участников'))) + '</span>' + (unread ? '<span class="ci-badge">' + (unread > 99 ? '99+' : unread) + '</span>' : '') + '</span></span></button>';
  }
  function memberRowHTML(m) {
    const color = m.color || '#647687';
    const role = m.role === 'owner' ? '<span class="member-role owner">владелец</span>' : (m.role === 'admin' ? '<span class="member-role">админ</span>' : '');
    const online = uiOnline(m.id, m.online);
    const isMe = data.user && m.id === data.user.id;
    return '<div class="member-row"><span class="member-ava" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar(m) + '</span>' +
      '<span class="member-body"><b>' + esc(m.displayName) + (isMe ? ' (вы)' : '') + '</b><span>#' + esc(m.username) + ' · ' + (online ? 'в сети' : fmtLastSeen(m.lastSeenAt)) + '</span></span>' + role + '</div>';
  }
  function renderCommunity() {
    const com = data.communities.get(ui.communityId);
    const head = $('#communityHead'), body = $('#communityBody'); if (!head || !body) return;
    if (!com) { head.innerHTML = ''; body.innerHTML = ''; renderCommunityAppbar(null); return; }
    const color = com.color || '#647687', title = com.title || 'Сообщество';
    const keepHead = focusSelectorFor(document.activeElement, head);
    const subtitle = (com.isMember ? 'Вы участник' : 'Вы не участник') + ' · ' + (com.chatsCount || 0) + ' ' + plural(com.chatsCount || 0, 'чат', 'чата', 'чатов');
    head.innerHTML = '<button type="button" class="icon-btn chat-back" data-action="community-back" aria-label="К списку сообществ">' + icon('back') + '</button>' +
      '<span class="chat-avatar" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar({ avatarUrl: com.avatarUrl, title }) + '</span>' +
      '<div class="chat-meta"><h2>' + esc(title) + '</h2><p><span>' + esc(subtitle) + '</span></p></div>' +
      '<div class="chat-actions"><button type="button" class="icon-btn" data-action="toggle-community-appbar" id="communityAppbarBtn" aria-label="Команды сообщества" aria-expanded="' + (ui.communityAppbar ? 'true' : 'false') + '" aria-controls="communityAppbar">' + icon('more') + '</button></div>';
    if (keepHead) { const el = head.querySelector(keepHead); if (el) el.focus({ preventScroll: true }); }
    const keepBody = focusSelectorFor(document.activeElement, body);
    let html = '<div class="community-inner">';
    html += '<p class="community-desc">' + (com.description ? esc(com.description) : 'Описание пока не добавлено.') + '</p>';
    let acts = '';
    if (!com.isMember) acts += '<button type="button" class="btn" data-action="community-join" data-id="' + com.id + '">' + icon('community') + 'Вступить в сообщество</button>';
    if (com.isMember) {
      if (com.canManage) {
        acts += '<button type="button" class="btn ghost" data-action="upload-avatar" data-kind="community" data-id="' + com.id + '">' + icon('image') + (com.avatarUrl ? 'Сменить фото' : 'Фото сообщества') + '</button>';
        if (com.avatarUrl) acts += '<button type="button" class="btn ghost" data-action="remove-avatar" data-kind="community" data-id="' + com.id + '">' + icon('close') + 'Убрать фото</button>';
        acts += '<button type="button" class="btn ghost" data-action="community-add-open" data-id="' + com.id + '">' + icon('plus') + 'Добавить участников</button>';
        acts += '<button type="button" class="btn ghost" data-action="community-new-chat" data-id="' + com.id + '">' + icon('group') + 'Новый чат</button>';
      }
      if (com.isOwner) acts += '<button type="button" class="btn ghost ab-danger' + (ui.confirmDeleteCommunity ? ' armed' : '') + '" data-action="community-delete" data-id="' + com.id + '">' + icon('close') + (ui.confirmDeleteCommunity ? 'Точно удалить?' : 'Удалить сообщество') + '</button>';
      else acts += '<button type="button" class="btn ghost ab-danger' + (ui.confirmLeaveCommunity ? ' armed' : '') + '" data-action="community-leave" data-id="' + com.id + '">' + icon('leave') + (ui.confirmLeaveCommunity ? 'Точно выйти?' : 'Покинуть сообщество') + '</button>';
    }
    html += '<div class="community-actions">' + acts + '</div>';
    if (com.isMember) {
      const chats = com.chats || [];
      html += '<section class="community-section"><h3 class="res-head">Чаты сообщества</h3>';
      if (chats.length) html += '<div class="community-chats">' + chats.map(communityChatRowHTML).join('') + '</div>';
      else html += '<p class="community-note">В сообществе пока нет чатов. Владелец может создать первый чат.</p>';
      html += '</section>';
      const members = com.members || [];
      html += '<section class="community-section"><h3 class="res-head">Участники · ' + (members.length || com.membersCount || 0) + '</h3>';
      if (members.length) html += '<div class="member-list">' + members.map(memberRowHTML).join('') + '</div>';
      else html += '<p class="community-note">Список участников загружается…</p>';
      html += '</section>';
    } else {
      html += '<p class="community-note">' + (com.membersCount || 0) + ' ' + plural(com.membersCount || 0, 'участник', 'участника', 'участников') + ' · ' + (com.chatsCount || 0) + ' ' + plural(com.chatsCount || 0, 'чат', 'чата', 'чатов') + '. Вступите, чтобы видеть чаты и участников.</p>';
    }
    html += '</div>';
    body.innerHTML = html;
    renderCommunityAppbar(com);
    if (keepBody) { const el = body.querySelector(keepBody); if (el) el.focus({ preventScroll: true }); }
  }
  function renderCommunityAppbar(com) {
    const bar = $('#communityAppbar'), view = $('#communityView'); if (!bar) return;
    const open = !!(ui.communityAppbar && com);
    if (view) view.classList.toggle('appbar-open', open);
    const btn = $('#communityAppbarBtn'); if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!com) { bar.innerHTML = ''; return; }
    const keep = focusSelectorFor(document.activeElement, bar);
    bar.innerHTML = '<div class="appbar-inner">' +
      '<button type="button" class="ab-btn" data-action="to-communities" aria-label="Открыть раздел Сообщества">' + icon('community') + '<span>Сообщества</span></button>' +
      (com.isMember && (com.chats || []).length ? '<button type="button" class="ab-btn" data-action="open-community-chats" aria-label="Открыть первый чат сообщества">' + icon('chat') + '<span>Открыть чат</span></button>' : '') +
      (com.canManage ? '<button type="button" class="ab-btn" data-action="community-add-open" aria-label="Добавить участников">' + icon('plus') + '<span>Участники</span></button>' : '') +
      '<button type="button" class="ab-btn" data-action="close-community-appbar" aria-label="Скрыть панель команд">' + icon('close') + '<span>Скрыть</span></button></div>';
    if (keep) { const el = bar.querySelector(keep); if (el) el.focus({ preventScroll: true }); }
  }
  function disarmCommunityLater() {
    clearTimeout(ui.armCommunityTimer);
    ui.armCommunityTimer = setTimeout(() => { if (ui.confirmLeaveCommunity || ui.confirmDeleteCommunity) { ui.confirmLeaveCommunity = false; ui.confirmDeleteCommunity = false; if (ui.screen === 'communityView' && data.communities.get(ui.communityId)) renderCommunity(); } }, 4000);
  }
  async function joinCommunityById(id) {
    try {
      const res = await api('POST', '/api/communities/' + id + '/join', {});
      if (res.community) storeCommunity(res.community);
      await refreshChats().catch(() => {});
      if (ui.screen === 'communityView' && ui.communityId === id) await openCommunity(id);
      else {
        if (ui.communityItems) { const it = ui.communityItems.find((c) => c.id === id); if (it && res.community) Object.assign(it, res.community); }
        refreshCatalogViews();
      }
      showToast({ title: 'Вы вступили', text: 'Сообщество «' + ((res.community && res.community.title) || '') + '» — чаты добавлены в «Сообщения».' });
    } catch (err) { showToast({ title: 'Не удалось вступить в сообщество', text: err.message }); }
  }
  async function leaveCommunity(id) {
    const com = data.communities.get(id); if (!com) return;
    if (!ui.confirmLeaveCommunity) {
      ui.confirmLeaveCommunity = true; renderCommunity(); disarmCommunityLater();
      const b = $('#communityBody [data-action="community-leave"]'); if (b) b.focus({ preventScroll: true });
      return;
    }
    try {
      await api('POST', '/api/communities/' + id + '/leave', {});
      (com.chats || []).forEach((c) => { data.chats.delete(c.id); data.messages.delete(c.id); data.typing.delete(c.id); });
      const fresh = Object.assign({}, com, { isMember: false, myRole: null, canManage: false, isOwner: false, chats: [], members: [], unread: 0 });
      data.communities.set(id, fresh);
      if (ui.communityItems) { const it = ui.communityItems.find((c) => c.id === id); if (it) Object.assign(it, fresh); }
      ui.confirmLeaveCommunity = false;
      if (ui.screen === 'communityView' && ui.communityId === id) renderCommunity();
      showToast({ title: 'Вы покинули сообщество', text: '«' + com.title + '». Его чаты убраны из ваших чатов.' });
    } catch (err) { ui.confirmLeaveCommunity = false; if (ui.screen === 'communityView' && ui.communityId === id) renderCommunity(); showToast({ title: 'Не удалось покинуть сообщество', text: err.message }); }
  }
  async function deleteCommunity(id) {
    const com = data.communities.get(id); if (!com || !com.isOwner) return;
    if (!ui.confirmDeleteCommunity) {
      ui.confirmDeleteCommunity = true; renderCommunity(); disarmCommunityLater();
      const b = $('#communityBody [data-action="community-delete"]'); if (b) b.focus({ preventScroll: true });
      return;
    }
    try {
      await api('DELETE', '/api/communities/' + id);
      data.communities.delete(id);
      if (ui.communityItems) ui.communityItems = ui.communityItems.filter((c) => c.id !== id);
      (com.chats || []).forEach((c) => { const full = data.chats.get(c.id); if (full) full.communityId = null; });
      ui.confirmDeleteCommunity = false; ui.communityId = null;
      showScreen('communities');
      showToast({ title: 'Сообщество удалено', text: '«' + com.title + '». Его чаты остались в «Сообщениях» как обычные группы.' });
    } catch (err) { ui.confirmDeleteCommunity = false; if (ui.screen === 'communityView' && ui.communityId === id) renderCommunity(); showToast({ title: 'Не удалось удалить сообщество', text: err.message }); }
  }

  /* ================= Панели: канал, сообщество, участники, чат сообщества ================= */
  const CH_COLORS = ['#00ABA9', '#0050EF', '#008A00', '#A20025', '#D80073', '#6A00FF', '#FA6800', '#647687'];
  function colorSwatches(action, selected) {
    return '<div class="swatches">' + CH_COLORS.map((c) => '<button type="button" class="swatch" data-action="' + action + '" data-color="' + c + '" style="background:' + c + '" aria-label="Цвет ' + c + '" aria-pressed="' + (selected === c ? 'true' : 'false') + '">' + (selected === c ? icon('check') : '') + '</button>').join('') + '</div>';
  }
  function channelPaneHTML() {
    const color = ui.chColor || CH_COLORS[0];
    return '<p class="set-note">Канал — лента публикаций: посты пишет только владелец, остальные подписываются и читают. Канал виден всем пользователям.</p>' +
      '<label class="set-note" for="chTitle">Название канала</label>' +
      '<div class="field"><input id="chTitle" type="text" maxlength="60" placeholder="например, Новости проекта" aria-label="Название канала" aria-describedby="chErr" value="' + esc(ui.chTitle || '') + '"></div>' +
      '<label class="set-note" for="chDesc">Описание (необязательно)</label>' +
      '<div class="field"><input id="chDesc" type="text" maxlength="300" placeholder="О чём канал" aria-label="Описание канала" value="' + esc(ui.chDesc || '') + '"></div>' +
      '<p class="field-err" id="chErr" role="alert"></p>' +
      '<div class="set-note">Цвет канала</div>' + colorSwatches('set-ch-color', color) +
      '<button type="button" class="btn" data-action="create-channel" id="createChannelBtn"' + (ui.paneBusy ? ' disabled' : '') + '>' + icon('broadcast') + (ui.paneBusy ? 'Создаём…' : 'Создать канал') + '</button>';
  }
  function communityUsersHTML() {
    const list = ui.cUsers || [];
    if (!list.length) return '<p class="set-note">' + (ui.cQuery ? 'Никого не нашли. Измените запрос.' : 'Других зарегистрированных пользователей пока нет — сообщество можно создать и без них.') + '</p>';
    return list.map((u) => {
      const checked = ui.cSel.has(u.id), color = u.color || '#647687';
      return '<label class="check-row"><input type="checkbox" data-action="com-user-toggle" data-id="' + u.id + '"' + (checked ? ' checked' : '') + ' aria-label="Добавить ' + esc(u.displayName) + '">' +
        '<span class="cr-ava" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar(u) + '</span>' +
        '<span class="cr-name"><b>' + esc(u.displayName) + '</b><span>#' + esc(u.username) + '</span></span>' +
        '<span class="cr-on' + (uiOnline(u.id, u.online) ? ' on' : '') + '" aria-hidden="true"></span></label>';
    }).join('');
  }
  async function loadCommunityUsers(query) {
    const seq = ++ui.cSeq;
    try {
      const res = await api('GET', '/api/users' + (query ? '?q=' + encodeURIComponent(query) : ''));
      if (seq !== ui.cSeq) return;
      ui.cUsers = res.users || [];
      ui.cUsers.forEach((u) => upsertUser(u));
      if (ui.pane === 'community') { const box = $('#comUsers'); if (box) box.innerHTML = communityUsersHTML(); }
    } catch (err) { showToast({ title: 'Не удалось загрузить пользователей', text: err.message }); }
  }
  function communityPaneHTML() {
    const color = ui.comColor || CH_COLORS[1];
    const sel = Array.from(ui.cSel).map((id) => data.users.get(id)).filter(Boolean);
    const chips = sel.map((u) => '<span class="chip">' + esc(u.displayName) + '<button type="button" data-action="com-user-toggle" data-id="' + u.id + '" aria-label="Убрать ' + esc(u.displayName) + '">' + icon('close') + '</button></span>').join('');
    return '<p class="set-note">Сообщество объединяет чаты, как в WhatsApp: вы становитесь владельцем, добавляете участников, а внутри сразу появляется «Общий чат».</p>' +
      '<label class="set-note" for="comTitle">Название сообщества</label>' +
      '<div class="field"><input id="comTitle" type="text" maxlength="60" placeholder="например, Университет" aria-label="Название сообщества" aria-describedby="comErr" value="' + esc(ui.comTitle || '') + '"></div>' +
      '<label class="set-note" for="comDesc">Описание (необязательно)</label>' +
      '<div class="field"><input id="comDesc" type="text" maxlength="300" placeholder="О чём сообщество" aria-label="Описание сообщества" value="' + esc(ui.comDesc || '') + '"></div>' +
      '<p class="field-err" id="comErr" role="alert"></p>' +
      '<div class="set-note">Цвет сообщества</div>' + colorSwatches('set-com-color', color) +
      '<div class="set-note">Участники (необязательно)' + (sel.length ? ' · выбрано: ' + sel.length : '') + '</div>' +
      (sel.length ? '<div class="chips" id="comChips">' + chips + '</div>' : '') +
      '<div class="search-box">' + icon('search') + '<input id="comSearch" type="search" placeholder="Найти пользователя" aria-label="Поиск участников" maxlength="50" autocomplete="off" value="' + esc(ui.cQuery || '') + '"></div>' +
      '<div class="checks" id="comUsers">' + communityUsersHTML() + '</div>' +
      '<button type="button" class="btn" data-action="create-community" id="createCommunityBtn"' + (ui.paneBusy ? ' disabled' : '') + '>' + icon('community') + (ui.paneBusy ? 'Создаём…' : 'Создать сообщество') + '</button>';
  }
  function addUsersHTML() {
    const com = data.communities.get(ui.communityId);
    const inCom = new Set(((com && com.members) || []).map((m) => m.id));
    const list = (ui.addUsers || []).filter((u) => !inCom.has(u.id));
    if (!list.length) return '<p class="set-note">' + (ui.addQuery ? 'Никого не нашли. Измените запрос.' : 'Все зарегистрированные пользователи уже в сообществе.') + '</p>';
    return list.map((u) => {
      const checked = ui.addSel.has(u.id), color = u.color || '#647687';
      return '<label class="check-row"><input type="checkbox" data-action="add-user-toggle" data-id="' + u.id + '"' + (checked ? ' checked' : '') + ' aria-label="Добавить ' + esc(u.displayName) + '">' +
        '<span class="cr-ava" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar(u) + '</span>' +
        '<span class="cr-name"><b>' + esc(u.displayName) + '</b><span>#' + esc(u.username) + '</span></span>' +
        '<span class="cr-on' + (uiOnline(u.id, u.online) ? ' on' : '') + '" aria-hidden="true"></span></label>';
    }).join('');
  }
  async function loadAddUsers(query) {
    const seq = ++ui.addSeq;
    try {
      const res = await api('GET', '/api/users' + (query ? '?q=' + encodeURIComponent(query) : ''));
      if (seq !== ui.addSeq) return;
      ui.addUsers = res.users || [];
      ui.addUsers.forEach((u) => upsertUser(u));
      if (ui.pane === 'communityAdd') { const box = $('#addUsers'); if (box) box.innerHTML = addUsersHTML(); }
    } catch (err) { showToast({ title: 'Не удалось загрузить пользователей', text: err.message }); }
  }
  function addMembersPaneHTML() {
    const com = data.communities.get(ui.communityId);
    const sel = Array.from(ui.addSel).map((id) => data.users.get(id)).filter(Boolean);
    const chips = sel.map((u) => '<span class="chip">' + esc(u.displayName) + '<button type="button" data-action="add-user-toggle" data-id="' + u.id + '" aria-label="Убрать ' + esc(u.displayName) + '">' + icon('close') + '</button></span>').join('');
    return '<p class="set-note">Добавление участников в сообщество «' + esc(com ? com.title : '') + '». Новые участники сразу попадут во все его чаты.</p>' +
      '<div class="set-note">Выбрано: ' + (sel.length ? sel.length : 'пока никого') + '</div>' +
      (sel.length ? '<div class="chips">' + chips + '</div>' : '') +
      '<div class="search-box">' + icon('search') + '<input id="addSearch" type="search" placeholder="Найти пользователя" aria-label="Поиск пользователей" maxlength="50" autocomplete="off" value="' + esc(ui.addQuery || '') + '"></div>' +
      '<div class="checks" id="addUsers">' + addUsersHTML() + '</div>' +
      '<p class="field-err" id="addErr" role="alert"></p>' +
      '<button type="button" class="btn" data-action="add-members" id="addMembersBtn"' + (ui.paneBusy ? ' disabled' : '') + '>' + icon('plus') + (ui.paneBusy ? 'Добавляем…' : 'Добавить выбранных') + '</button>';
  }
  function communityChatPaneHTML() {
    const com = data.communities.get(ui.communityId);
    return '<p class="set-note">Новый чат внутри сообщества «' + esc(com ? com.title : '') + '». В него войдут все участники сообщества.</p>' +
      '<label class="set-note" for="comChatTitle">Название чата</label>' +
      '<div class="field"><input id="comChatTitle" type="text" maxlength="60" placeholder="например, Объявления" aria-label="Название чата" aria-describedby="comChatErr" value="' + esc(ui.comChatTitle || '') + '"></div>' +
      '<p class="field-err" id="comChatErr" role="alert"></p>' +
      '<button type="button" class="btn" data-action="create-community-chat" id="createComChatBtn"' + (ui.paneBusy ? ' disabled' : '') + '>' + icon('group') + (ui.paneBusy ? 'Создаём…' : 'Создать чат') + '</button>';
  }
  async function createChannel() {
    if (ui.paneBusy) return;
    const titleInput = $('#chTitle'), descInput = $('#chDesc'), err = $('#chErr');
    const title = titleInput ? titleInput.value.trim().replace(/\s+/g, ' ') : '';
    const description = descInput ? descInput.value.trim() : '';
    ui.chTitle = titleInput ? titleInput.value : ''; ui.chDesc = descInput ? descInput.value : '';
    let message = '';
    if (!title) message = 'Введите название канала.';
    else if (title.length > 60) message = 'Название: не длиннее 60 символов.';
    else if (description.length > 300) message = 'Описание: не длиннее 300 символов.';
    if (err) err.textContent = message;
    if (message) { if (titleInput) { titleInput.setAttribute('aria-invalid', message && !title ? 'true' : 'false'); titleInput.focus(); } return; }
    ui.paneBusy = true; const btn = $('#createChannelBtn'); if (btn) { btn.disabled = true; btn.textContent = 'Создаём…'; }
    try {
      const res = await api('POST', '/api/channels', { title, description, color: ui.chColor || CH_COLORS[0] });
      storeChannel(res.channel);
      ui.chTitle = ''; ui.chDesc = ''; ui.chColor = null; ui.paneBusy = false;
      closePane(); hideToast();
      await openChannel(res.channel.id);
      showToast({ title: 'Канал создан', text: '«' + res.channel.title + '» — публикуйте посты, подписчики увидят их сразу.' });
    } catch (e) {
      ui.paneBusy = false;
      if (ui.pane === 'channel') { const el = $('#chErr'); if (el) el.textContent = e.message; const b = $('#createChannelBtn'); if (b) { b.disabled = false; b.innerHTML = icon('broadcast') + 'Создать канал'; } }
    }
  }
  async function createCommunity() {
    if (ui.paneBusy) return;
    const titleInput = $('#comTitle'), descInput = $('#comDesc'), err = $('#comErr');
    const title = titleInput ? titleInput.value.trim().replace(/\s+/g, ' ') : '';
    const description = descInput ? descInput.value.trim() : '';
    ui.comTitle = titleInput ? titleInput.value : ''; ui.comDesc = descInput ? descInput.value : '';
    const ids = Array.from(ui.cSel);
    let message = '';
    if (!title) message = 'Введите название сообщества.';
    else if (title.length > 60) message = 'Название: не длиннее 60 символов.';
    else if (description.length > 300) message = 'Описание: не длиннее 300 символов.';
    else if (ids.length > 50) message = 'На старте можно выбрать не больше 50 участников.';
    if (err) err.textContent = message;
    if (message) { if (titleInput && !title) { titleInput.setAttribute('aria-invalid', 'true'); titleInput.focus(); } return; }
    ui.paneBusy = true; const btn = $('#createCommunityBtn'); if (btn) { btn.disabled = true; btn.textContent = 'Создаём…'; }
    try {
      const res = await api('POST', '/api/communities', { title, description, color: ui.comColor || CH_COLORS[1], memberIds: ids });
      if (res.community) storeCommunity(res.community);
      await refreshChats().catch(() => {});
      ui.cSel.clear(); ui.comTitle = ''; ui.comDesc = ''; ui.comColor = null; ui.cQuery = ''; ui.paneBusy = false;
      closePane(); hideToast();
      await openCommunity(res.community.id);
      showToast({ title: 'Сообщество создано', text: '«' + res.community.title + '» — внутри уже есть «Общий чат».' });
    } catch (e) {
      ui.paneBusy = false;
      if (ui.pane === 'community') { const el = $('#comErr'); if (el) el.textContent = e.message; const b = $('#createCommunityBtn'); if (b) { b.disabled = false; b.innerHTML = icon('community') + 'Создать сообщество'; } }
    }
  }
  async function addCommunityMembers() {
    if (ui.paneBusy) return;
    const com = data.communities.get(ui.communityId); if (!com) return;
    const inCom = new Set((com.members || []).map((m) => m.id));
    const ids = Array.from(ui.addSel).filter((id) => !inCom.has(id));
    const err = $('#addErr');
    if (!ids.length) { if (err) err.textContent = 'Выберите хотя бы одного пользователя, которого ещё нет в сообществе.'; return; }
    if (ids.length > 50) { if (err) err.textContent = 'За раз можно добавить не больше 50 участников.'; return; }
    ui.paneBusy = true; const btn = $('#addMembersBtn'); if (btn) { btn.disabled = true; btn.textContent = 'Добавляем…'; }
    try {
      const res = await api('POST', '/api/communities/' + com.id + '/members', { userIds: ids });
      if (res.community) storeCommunity(res.community);
      await refreshChats().catch(() => {});
      ui.addSel.clear(); ui.addQuery = ''; ui.paneBusy = false;
      closePane(); hideToast();
      if (ui.communityId === com.id) renderCommunity();
      showToast({ title: 'Участники добавлены', text: 'Добавлено: ' + (res.added != null ? res.added : ids.length) + '. Они вошли во все чаты сообщества.' });
    } catch (e) {
      ui.paneBusy = false;
      if (ui.pane === 'communityAdd') { const el = $('#addErr'); if (el) el.textContent = e.message; const b = $('#addMembersBtn'); if (b) { b.disabled = false; b.innerHTML = icon('plus') + 'Добавить выбранных'; } }
    }
  }
  async function createCommunityChat() {
    if (ui.paneBusy) return;
    const com = data.communities.get(ui.communityId); if (!com) return;
    const inp = $('#comChatTitle'), err = $('#comChatErr');
    const title = inp ? inp.value.trim().replace(/\s+/g, ' ') : '';
    ui.comChatTitle = inp ? inp.value : '';
    let message = '';
    if (!title) message = 'Введите название чата.';
    else if (title.length > 60) message = 'Название: не длиннее 60 символов.';
    if (err) err.textContent = message;
    if (message) { if (inp) { inp.setAttribute('aria-invalid', message && !title ? 'true' : 'false'); inp.focus(); } return; }
    ui.paneBusy = true; const btn = $('#createComChatBtn'); if (btn) { btn.disabled = true; btn.textContent = 'Создаём…'; }
    try {
      const res = await api('POST', '/api/communities/' + com.id + '/chats', { title });
      if (res.chat) { rememberChatUsers(res.chat); data.chats.set(res.chat.id, res.chat); }
      ui.comChatTitle = ''; ui.paneBusy = false;
      closePane(); hideToast();
      if (ui.communityId === com.id) await openCommunity(com.id);
      showToast({ title: 'Чат создан', text: '«' + title + '» — участники сообщества уже добавлены.' });
    } catch (e) {
      ui.paneBusy = false;
      if (ui.pane === 'communityChat') { const el = $('#comChatErr'); if (el) el.textContent = e.message; const b = $('#createComChatBtn'); if (b) { b.disabled = false; b.innerHTML = icon('group') + 'Создать чат'; } }
    }
  }

  /* ================= Аватарки: загрузка и удаление ================= */
  let avatarTarget = null;
  function avatarEndpoint(kind, id) {
    if (kind === 'me') return '/api/me/avatar';
    if (kind === 'chat') return '/api/chats/' + id + '/avatar';
    if (kind === 'channel') return '/api/channels/' + id + '/avatar';
    if (kind === 'community') return '/api/communities/' + id + '/avatar';
    return '';
  }
  function pickAvatar(kind, id) {
    avatarTarget = { kind, id: id || null };
    let inp = $('#avatarFile');
    if (!inp) {
      inp = document.createElement('input');
      inp.type = 'file'; inp.id = 'avatarFile'; inp.accept = 'image/jpeg,image/png,image/webp'; inp.hidden = true;
      document.body.appendChild(inp);
      inp.addEventListener('change', onAvatarPicked);
    }
    inp.value = '';
    inp.click();
  }
  async function onAvatarPicked(e) {
    const inp = e.target, file = inp.files && inp.files[0], tgt = avatarTarget;
    inp.value = '';
    if (!file || !tgt) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) { showToast({ title: 'Неподдерживаемый формат', text: 'Подойдут JPG, PNG или WebP.' }); return; }
    if (file.size > 512 * 1024) { showToast({ title: 'Фото слишком большое', text: 'Максимум 512 КБ. Выберите файл поменьше.' }); return; }
    try {
      const res = await fetch(avatarEndpoint(tgt.kind, tgt.id), { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': file.type, Accept: 'application/json' }, body: file });
      let json = null; try { json = await res.json(); } catch (err) { /* тело не JSON */ }
      if (res.status === 401) { handleSessionLost(); return; }
      if (!res.ok) throw new Error((json && json.error && json.error.message) || 'Ошибка сервера (' + res.status + ').');
      applyAvatarResult(tgt, json);
      showToast({ title: 'Фото обновлено', text: 'Новое изображение уже видят другие пользователи.' });
    } catch (err) { showToast({ title: 'Не удалось загрузить фото', text: err.message || 'Проверьте подключение к интернету.' }); }
  }
  async function removeAvatar(kind, id) {
    try {
      const res = await api('DELETE', avatarEndpoint(kind, id || null));
      applyAvatarResult({ kind, id }, res);
      showToast({ title: 'Фото убрано', text: 'Снова показывается первая буква имени.' });
    } catch (err) { showToast({ title: 'Не удалось убрать фото', text: err.message }); }
  }
  function applyAvatarResult(tgt, res) {
    if (tgt.kind === 'me') {
      if (res.user) { data.user = Object.assign({}, data.user, res.user); upsertUser(res.user); }
      renderChip();
    } else if (tgt.kind === 'chat') {
      if (res.chat) { rememberChatUsers(res.chat); data.chats.set(res.chat.id, res.chat); }
    } else if (tgt.kind === 'channel') {
      if (res.channel) storeChannel(res.channel);
    } else if (tgt.kind === 'community') {
      if (res.community) storeCommunity(res.community);
    }
    refreshCatalogViews();
    if (ui.screen === 'people') renderPeople();
    if (ui.pane === 'settings' || ui.pane === 'share' || ui.pane === 'channel' || ui.pane === 'community' || ui.pane === 'communityAdd') renderPane();
  }

  /* ================= Навигация ================= */
  function showScreen(name) {
    if (!data.user) return;
    const screens = ['start', 'hub', 'people', 'channels', 'channelView', 'communities', 'communityView'];
    if (!screens.includes(name)) name = 'start';
    ui.screen = name;
    screens.forEach((n) => { const el = document.getElementById(n); if (el) el.hidden = (n !== name); });
    $('#app').hidden = false;
    closePane(); closeCharms(); hideEmojiPanel();
    ui.appbar = false; ui.confirmLeave = false;
    ui.channelAppbar = false; ui.confirmDeleteChannel = false;
    ui.communityAppbar = false; ui.confirmLeaveCommunity = false; ui.confirmDeleteCommunity = false;
    if (name === 'start') {
      renderStart();
    } else if (name === 'hub') {
      if (!$('#msgInput').value) updateComposer();
      renderSidebar(); renderChat();
    } else if (name === 'people') {
      renderPeople();
      loadPeople(ui.peopleQ);
    } else if (name === 'channels') {
      renderChannels();
      loadChannels(ui.channelsQ);
    } else if (name === 'channelView') {
      renderChannel();
    } else if (name === 'communities') {
      renderCommunities();
      loadCommunities(ui.communitiesQ);
    } else if (name === 'communityView') {
      renderCommunity();
    }
  }
  async function openUserChat(userId) {
    try { await openChatWithUser(userId); }
    catch (err) { showToast({ title: 'Не удалось открыть чат', text: err.message }); }
  }
  function copyInvite() {
    const me = data.user; if (!me) return;
    const link = chatInviteLink(me.username);
    copyText(link).then((ok) => showToast({ title: ok ? 'Ссылка скопирована' : 'Не удалось скопировать', text: ok ? link + ' — друзья откроют её, зарегистрируются и сразу попадут в чат с вами.' : 'Скопируйте вручную: ' + link }));
  }
  function disarmLater() {
    clearTimeout(ui.armTimer);
    ui.armTimer = setTimeout(() => { if (ui.confirmLeave) { ui.confirmLeave = false; if (activeChat()) renderAppbar(activeChat()); } }, 4000);
  }
  async function leaveGroup() {
    const chat = activeChat(); if (!chat || chat.kind !== 'group') return;
    if (!ui.confirmLeave) {
      ui.confirmLeave = true; renderAppbar(chat); disarmLater();
      const b = $('#appbar [data-action="leave-chat"]'); if (b) b.focus({ preventScroll: true });
      return;
    }
    try {
      await api('POST', '/api/chats/' + chat.id + '/leave', {});
      data.chats.delete(chat.id); data.messages.delete(chat.id); data.typing.delete(chat.id);
      ui.loadedChat = null; ui.appbar = false; ui.confirmLeave = false;
      const next = chatList()[0] || null;
      $('#hubMain').classList.add('no-chat'); $('#chatHead').innerHTML = ''; $('#msgs').innerHTML = ''; $('#msgInput').value = ''; updateComposer();
      renderSidebar();
      if (window.matchMedia('(max-width: 819px)').matches) $('#hub').classList.remove('chat-open');
      showToast({ title: 'Вы вышли из группы', text: chat.title + (next ? '. Открыт чат: ' + chatTitle(next) : '') });
      if (next) setTimeout(() => { if (ui.screen === 'hub' && !ui.loadedChat) openChat(next.id); }, 500);
    } catch (err) {
      ui.confirmLeave = false; renderAppbar(chat);
      showToast({ title: 'Не удалось выйти из группы', text: err.message });
    }
  }
  async function copyProfileLink() {
    const link = chatInviteLink(data.user.username);
    const ok = await copyText(link);
    showToast({ title: ok ? 'Ссылка скопирована' : 'Не удалось скопировать', text: ok ? link : 'Скопируйте вручную: ' + link });
  }

  /* ================= События ================= */
  document.addEventListener('submit', (e) => {
    if (e.target.id === 'loginForm') submitLogin(e);
    else if (e.target.id === 'registerForm') submitRegister(e);
    else if (e.target.id === 'composer') { e.preventDefault(); sendMessage(); }
    else if (e.target.id === 'channelComposer') { e.preventDefault(); sendChannelPost(); }
  });
  document.addEventListener('click', (e) => {
    const t = e.target.closest ? e.target.closest('[data-action],[data-auth]') : null;
    if (!t) { if (ui.emoji && e.target.closest && !e.target.closest('.composer')) hideEmojiPanel(); return; }
    if (t.dataset.auth) { setAuthMode(t.dataset.auth); return; }
    const act = t.dataset.action;
    switch (act) {
      case 'auth-retry': showAuthBoot(true); bootstrap(); break;
      case 'go-start': showScreen('start'); break;
      case 'open-messages': showScreen('hub'); if (data.chats.size && window.matchMedia('(max-width: 819px)').matches) $('#hub').classList.add('chat-open'); break;
      case 'open-chat': openChat(Number(t.dataset.id)); break;
      case 'open-user': openUserChat(Number(t.dataset.id)); break;
      case 'to-people': showScreen('people'); break;
      case 'to-channels': showScreen('channels'); break;
      case 'to-communities': showScreen('communities'); break;
      case 'open-channel': openChannel(Number(t.dataset.id)); break;
      case 'channel-back': showScreen('channels'); break;
      case 'channel-subscribe-toggle': toggleChannelSubscribe(Number(t.dataset.id), t.dataset.sub === '1'); break;
      case 'toggle-channel-appbar': { const ch = data.channels.get(ui.channelId); if (!ch) break; ui.channelAppbar = !ui.channelAppbar; ui.confirmDeleteChannel = false; renderChannelAppbar(ch); const b = ui.channelAppbar ? $('#channelAppbar .ab-btn') : $('#channelAppbarBtn'); if (b) b.focus({ preventScroll: true }); break; }
      case 'close-channel-appbar': ui.channelAppbar = false; ui.confirmDeleteChannel = false; renderChannelAppbar(data.channels.get(ui.channelId)); { const b = $('#channelAppbarBtn'); if (b) b.focus({ preventScroll: true }); } break;
      case 'delete-channel': deleteChannel(); break;
      case 'load-older-channel': loadOlderChannelMessages(); break;
      case 'open-community': openCommunity(Number(t.dataset.id)); break;
      case 'community-back': showScreen('communities'); break;
      case 'community-join': joinCommunityById(Number(t.dataset.id)); break;
      case 'community-leave': leaveCommunity(Number(t.dataset.id)); break;
      case 'community-delete': deleteCommunity(Number(t.dataset.id)); break;
      case 'community-add-open': closePane(); openPane('communityAdd'); ui.addQuery = ''; loadAddUsers(''); break;
      case 'community-new-chat': openPane('communityChat'); ui.comChatTitle = ''; break;
      case 'community-open-chat': openChat(Number(t.dataset.id)); break;
      case 'open-community-chats': { const com = data.communities.get(ui.communityId); const first = com && (com.chats || [])[0]; if (first) openChat(first.id); else showToast({ title: 'В сообществе пока нет чатов', text: 'Владелец может создать первый чат.' }); break; }
      case 'toggle-community-appbar': { const com = data.communities.get(ui.communityId); if (!com) break; ui.communityAppbar = !ui.communityAppbar; ui.confirmLeaveCommunity = false; ui.confirmDeleteCommunity = false; renderCommunityAppbar(com); const b = ui.communityAppbar ? $('#communityAppbar .ab-btn') : $('#communityAppbarBtn'); if (b) b.focus({ preventScroll: true }); break; }
      case 'close-community-appbar': ui.communityAppbar = false; renderCommunityAppbar(data.communities.get(ui.communityId)); { const b = $('#communityAppbarBtn'); if (b) b.focus({ preventScroll: true }); } break;
      case 'open-create-channel-pane': openPane('channel'); ui.chTitle = ''; ui.chDesc = ''; ui.chColor = CH_COLORS[0]; break;
      case 'open-create-community-pane': openPane('community'); ui.comTitle = ''; ui.comDesc = ''; ui.comColor = CH_COLORS[1]; ui.cSel.clear(); ui.cQuery = ''; loadCommunityUsers(''); break;
      case 'set-ch-color': ui.chColor = t.dataset.color; renderPane(); focusPaneSel('.swatch[data-action="set-ch-color"][data-color="' + ui.chColor + '"]'); break;
      case 'set-com-color': ui.comColor = t.dataset.color; renderPane(); focusPaneSel('.swatch[data-action="set-com-color"][data-color="' + ui.comColor + '"]'); break;
      case 'create-channel': createChannel(); break;
      case 'create-community': createCommunity(); break;
      case 'com-user-toggle': {
        const id = Number(t.dataset.id);
        if (t.tagName === 'INPUT' && t.type === 'checkbox') { if (t.checked) ui.cSel.add(id); else ui.cSel.delete(id); }
        else { if (ui.cSel.has(id)) ui.cSel.delete(id); else ui.cSel.add(id); }
        const ti = $('#comTitle'), di = $('#comDesc'), qi = $('#comSearch');
        if (ti) ui.comTitle = ti.value; if (di) ui.comDesc = di.value; if (qi) ui.cQuery = qi.value;
        const body = $('#paneBody'); const scroll = body ? body.scrollTop : 0;
        if (body) { body.innerHTML = communityPaneHTML(); body.scrollTop = scroll; }
        break;
      }
      case 'add-user-toggle': {
        const id = Number(t.dataset.id);
        if (t.tagName === 'INPUT' && t.type === 'checkbox') { if (t.checked) ui.addSel.add(id); else ui.addSel.delete(id); }
        else { if (ui.addSel.has(id)) ui.addSel.delete(id); else ui.addSel.add(id); }
        const qi = $('#addSearch'); if (qi) ui.addQuery = qi.value;
        const body = $('#paneBody'); const scroll = body ? body.scrollTop : 0;
        if (body) { body.innerHTML = addMembersPaneHTML(); body.scrollTop = scroll; }
        break;
      }
      case 'add-members': addCommunityMembers(); break;
      case 'create-community-chat': createCommunityChat(); break;
      case 'upload-avatar': pickAvatar(t.dataset.kind || 'me', t.dataset.id ? Number(t.dataset.id) : null); break;
      case 'remove-avatar': removeAvatar(t.dataset.kind || 'me', t.dataset.id ? Number(t.dataset.id) : null); break;
      case 'hub-back': $('#hub').classList.remove('chat-open'); const cur = $('#chatList [aria-current="true"]'); if (cur) cur.focus({ preventScroll: true }); break;
      case 'load-older': loadOlderMessages(); break;
      case 'copy-invite': copyInvite(); break;
      case 'copy-profile-link': copyProfileLink(); break;
      case 'open-group-pane': openPane('group'); ui.groupUserQuery = ''; ui.groupErr = ''; loadGroupUsers(''); break;
      case 'group-toggle': {
        const id = Number(t.dataset.id);
        if (t.tagName === 'INPUT' && t.type === 'checkbox') { if (t.checked) ui.groupSel.add(id); else ui.groupSel.delete(id); }
        else { if (ui.groupSel.has(id)) ui.groupSel.delete(id); else ui.groupSel.add(id); }
        ui.groupErr = '';
        const titleVal = $('#groupTitle') ? $('#groupTitle').value : '';
        const qVal = $('#groupSearch') ? $('#groupSearch').value : '';
        ui.groupTitle = titleVal; ui.groupUserQuery = qVal;
        const body = $('#paneBody'); const scroll = body ? body.scrollTop : 0;
        if (body) { body.innerHTML = groupPaneHTML(); body.scrollTop = scroll; }
        break;
      }
      case 'create-group': createGroup(); break;
      case 'toggle-appbar': {
        const chat = activeChat(); if (!chat) break;
        ui.appbar = !ui.appbar; ui.confirmLeave = false; hideEmojiPanel();
        renderAppbar(chat);
        const b = ui.appbar ? $('#appbar .ab-btn') : $('#appbarBtn'); if (b) b.focus({ preventScroll: true });
        break;
      }
      case 'close-appbar': ui.appbar = false; ui.confirmLeave = false; renderAppbar(activeChat()); { const b = $('#appbarBtn'); if (b) b.focus({ preventScroll: true }); } break;
      case 'leave-chat': leaveGroup(); break;
      case 'toggle-emoji': if (ui.emoji) hideEmojiPanel(); else { ui.emoji = true; $('#emojiPanel').hidden = false; $('#emojiBtn').setAttribute('aria-expanded', 'true'); } break;
      case 'emoji': insertEmoji(t.dataset.emoji); break;
      case 'charm': openPane(t.dataset.pane); break;
      case 'close-charms': closeCharms(); break;
      case 'close-pane': closePane(); break;
      case 'open-account': case 'open-settings': openPane('settings'); break;
      case 'open-search': openPane('search'); break;
      case 'set-accent': prefs.accent = t.dataset.color; applyPrefs(); savePrefs(); renderPane(); if (ui.screen === 'start') renderStart(); focusPaneSel('.swatch[data-action="set-accent"][data-color="' + prefs.accent + '"]'); break;
      case 'set-theme': prefs.theme = t.dataset.theme === 'light' ? 'light' : 'dark'; applyPrefs(); savePrefs(); renderPane(); if (ui.screen === 'start') renderStart(); focusPaneSel('.theme-card[data-theme="' + prefs.theme + '"]'); break;
      case 'set-color': {
        const color = t.dataset.color;
        if (color === data.user.color) break;
        api('PATCH', '/api/me', { color }).then((res) => {
          data.user = Object.assign({}, data.user, res.user); upsertUser(res.user);
          applyPrefs(); renderPane(); focusPaneSel('.swatch[data-action="set-color"][data-color="' + color + '"]');
          if (ui.screen === 'start') renderStart();
        }).catch((err) => showToast({ title: 'Не удалось сохранить цвет', text: err.message }));
        break;
      }
      case 'toggle-sound': prefs.sound = !prefs.sound; savePrefs(); renderPane(); focusPaneId('swSound'); if (prefs.sound) playDing(true); break;
      case 'toggle-notifications': prefs.notifications = !prefs.notifications; savePrefs(); renderPane(); focusPaneId('swNotif'); break;
      case 'save-name': {
        const inp = $('#nameInput'), err = $('#nameErr'); if (!inp || !data.user) break;
        const val = inp.value.trim().replace(/\s+/g, ' ');
        if (!val) { if (err) err.textContent = 'Введите имя — хотя бы одну букву.'; inp.setAttribute('aria-invalid', 'true'); inp.focus(); break; }
        if (val.length > 40) { if (err) err.textContent = 'Имя: не длиннее 40 символов.'; inp.setAttribute('aria-invalid', 'true'); inp.focus(); break; }
        const old = data.user.displayName;
        api('PATCH', '/api/me', { displayName: val }).then((res) => {
          data.user = Object.assign({}, data.user, res.user); upsertUser(res.user);
          applyPrefs(); renderPane(); focusPaneId('nameInput');
          if (ui.screen === 'start') renderStart();
          showToast({ title: 'Имя сохранено', text: old === val ? 'Всё осталось как было.' : 'Теперь вы — ' + res.user.displayName + '.' });
        }).catch((error) => { if (err) err.textContent = error.message; inp.setAttribute('aria-invalid', 'true'); inp.focus(); });
        break;
      }
      case 'logout': logout(); break;
      case 'test-sound': playDing(true); showToast({ title: 'Проверка звука', text: prefs.sound ? 'Прозвучал короткий сигнал уведомления.' : 'Звук выключен в настройках, но сигнал проигран для проверки.' }); break;
      case 'share-copy': copyText(t.dataset.text || '').then((ok) => showToast({ title: ok ? 'Скопировано' : 'Не удалось скопировать', text: ok ? 'Текст — в буфере обмена.' : 'Выделите текст в блоке выше и скопируйте вручную.' })); break;
      case 'share-native': if (navigator.share) navigator.share({ title: 'Modern messenger', text: t.dataset.text || '' }).catch(() => {}); break;
      case 'search-open-chat': closePane(); openChat(Number(t.dataset.chat)); break;
      case 'search-open-user': closePane(); openUserChat(Number(t.dataset.user)); break;
      case 'search-open-msg': closePane(); openChat(Number(t.dataset.chat), { messageId: Number(t.dataset.msg) }); break;
      case 'search-open-channel': closePane(); openChannel(Number(t.dataset.channel)); break;
      case 'search-open-community': closePane(); openCommunity(Number(t.dataset.community)); break;
      case 'search-open-channel-msg': {
        closePane();
        const cid = Number(t.dataset.channel), mid = Number(t.dataset.msg);
        openChannel(cid).then(() => {
          if (ui.screen !== 'channelView' || ui.channelId !== cid) return;
          const el = $('#channelMsgs [data-mid="' + CSS.escape(String(mid)) + '"]');
          if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2000); }
        });
        break;
      }
      case 'toast-open': {
        if (ui.toastChat) { const id = ui.toastChat; hideToast(); openChat(id); }
        else if (ui.toastChannel) { const id = ui.toastChannel; hideToast(); openChannel(id); }
        else if (ui.toastCommunity) { const id = ui.toastCommunity; hideToast(); openCommunity(id); }
        else hideToast();
        break;
      }
      case 'toast-close': hideToast(); break;
    }
  });
  document.addEventListener('change', (e) => { /* чекбоксы группы обрабатываются через click → group-toggle */ });
  document.addEventListener('input', (e) => {
    const t = e.target; if (!t) return;
    if (t.id === 'msgInput') {
      autoGrow();
      const chat = activeChat();
      if (chat) {
        if (t.value.trim()) { data.drafts.set(chat.id, t.value); inputTypingState(true); }
        else { data.drafts.delete(chat.id); inputTypingState(false); }
      }
    } else if (t.id === 'channelInput') { autoGrowChannel(); }
    else if (t.id === 'searchInput') { ui.search = t.value; scheduleSearch(); }
    else if (t.id === 'peopleSearch') { ui.peopleQ = t.value.trim(); loadPeople(ui.peopleQ); }
    else if (t.id === 'channelsSearch') { ui.channelsQ = t.value.trim(); loadChannels(ui.channelsQ); }
    else if (t.id === 'communitiesSearch') { ui.communitiesQ = t.value.trim(); loadCommunities(ui.communitiesQ); }
    else if (t.id === 'chTitle') { ui.chTitle = t.value; t.removeAttribute('aria-invalid'); const err = $('#chErr'); if (err) err.textContent = ''; }
    else if (t.id === 'chDesc') { ui.chDesc = t.value; }
    else if (t.id === 'comTitle') { ui.comTitle = t.value; t.removeAttribute('aria-invalid'); const err = $('#comErr'); if (err) err.textContent = ''; }
    else if (t.id === 'comDesc') { ui.comDesc = t.value; }
    else if (t.id === 'comSearch') { ui.cQuery = t.value.trim(); loadCommunityUsers(ui.cQuery); }
    else if (t.id === 'comChatTitle') { ui.comChatTitle = t.value; t.removeAttribute('aria-invalid'); const err = $('#comChatErr'); if (err) err.textContent = ''; }
    else if (t.id === 'addSearch') { ui.addQuery = t.value.trim(); loadAddUsers(ui.addQuery); }
    else if (t.id === 'groupSearch') { ui.groupUserQuery = t.value.trim(); loadGroupUsers(ui.groupUserQuery); }
    else if (t.id === 'groupTitle') { ui.groupTitle = t.value; t.removeAttribute('aria-invalid'); const err = $('#groupErr'); if (err) err.textContent = ''; }
    else if (t.id === 'nameInput') { t.removeAttribute('aria-invalid'); const err = $('#nameErr'); if (err) err.textContent = ''; }
    else if (t.id === 'loginUsername') setFieldError(t, '#loginUsernameErr', '');
    else if (t.id === 'loginPassword') setFieldError(t, '#loginPasswordErr', '');
    else if (t.id === 'regUsername') setFieldError(t, '#regUsernameErr', '');
    else if (t.id === 'regName') setFieldError(t, '#regNameErr', '');
    else if (t.id === 'regPassword') setFieldError(t, '#regPasswordErr', '');
  });
  document.addEventListener('keydown', (e) => {
    if (ui.screen === 'auth') { if (e.key === 'Escape') clearAuthErrors(); return; }
    if (e.key === 'Escape') {
      if (ui.emoji) { hideEmojiPanel(); const b = $('#emojiBtn'); if (b) b.focus(); return; }
      if (ui.pane) { closePane(); return; }
      if (ui.charms) { closeCharms(); return; }
      if (ui.appbar) { ui.appbar = false; ui.confirmLeave = false; renderAppbar(activeChat()); const b = $('#appbarBtn'); if (b) b.focus({ preventScroll: true }); return; }
      if (ui.screen === 'channelView') { if (ui.channelAppbar) { ui.channelAppbar = false; ui.confirmDeleteChannel = false; renderChannelAppbar(data.channels.get(ui.channelId)); const b = $('#channelAppbarBtn'); if (b) b.focus({ preventScroll: true }); return; } showScreen('channels'); return; }
      if (ui.screen === 'communityView') { if (ui.communityAppbar) { ui.communityAppbar = false; renderCommunityAppbar(data.communities.get(ui.communityId)); const b = $('#communityAppbarBtn'); if (b) b.focus({ preventScroll: true }); return; } showScreen('communities'); return; }
      if (ui.screen === 'hub' && $('#hub').classList.contains('chat-open') && window.matchMedia('(max-width: 819px)').matches) $('#hub').classList.remove('chat-open');
      return;
    }
    if (e.altKey && e.code === 'KeyC') { e.preventDefault(); if (ui.charms) closeCharms(); else if (ui.pane) closePane(); else openCharms(); return; }
    const t = e.target;
    if (t && t.id === 'msgInput') { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage(); } return; }
    if (t && t.id === 'channelInput') { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendChannelPost(); } return; }
    if (t && t.id === 'searchInput') { if (e.key === 'Enter') { const first = $('#searchResults .result'); if (first) { e.preventDefault(); first.click(); } } return; }
    if (t && t.id === 'groupTitle' && e.key === 'Enter') { e.preventDefault(); const b = $('#createGroupBtn'); if (b) b.click(); return; }
    if (t && t.id === 'chTitle' && e.key === 'Enter') { e.preventDefault(); const b = $('#createChannelBtn'); if (b) b.click(); return; }
    if (t && t.id === 'comTitle' && e.key === 'Enter') { e.preventDefault(); const b = $('#createCommunityBtn'); if (b) b.click(); return; }
    if (t && t.id === 'comChatTitle' && e.key === 'Enter') { e.preventDefault(); const b = $('#createComChatBtn'); if (b) b.click(); return; }
    if (t && t.id === 'nameInput' && e.key === 'Enter') { e.preventDefault(); const b = $('#pane [data-action="save-name"]'); if (b) b.click(); return; }
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    if (!typing && e.key === '/' && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); openPane('search'); }
  });

  /* Наведение к правому краю открывает «Чармс» */
  [['#charmZoneTop'], ['#charmZoneBottom']].forEach(([sel]) => {
    const z = $(sel); if (!z) return; let timer = null;
    z.addEventListener('mouseenter', () => { clearTimeout(timer); timer = setTimeout(() => { if (data.user && !ui.pane && !ui.charms && !document.hidden) openCharms(); }, 170); });
    z.addEventListener('mouseleave', () => clearTimeout(timer));
  });
  window.addEventListener('online', () => { if (data.user) connectWS(); });
  window.addEventListener('offline', () => setServerOnline(false));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopPersistedTyping();
    else { maybeMarkRead(); maybeMarkChannelRead(); if (data.user) { refreshChats().catch(() => {}); loadChannels('').catch(() => {}); loadCommunities('').catch(() => {}); } }
  });
  window.addEventListener('beforeunload', () => { stopPersistedTyping(); });

  /* ================= Часы, эмодзи, запуск ================= */
  function tickClock() {
    const d = new Date(), t = $('#authTime'), dt = $('#authDate');
    if (t) t.textContent = pad(d.getHours()) + ':' + pad(d.getMinutes());
    if (dt) dt.textContent = fmtLockDate(d);
  }
  function flipTiles() {
    if (ui.screen !== 'start' || document.hidden || !data.user) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const tiles = $$('#startTiles .tile.flip'); if (!tiles.length) return;
    tiles.forEach((t, i) => { const inner = t.querySelector('.tile-inner'); if (inner) inner.style.transitionDelay = (i % 4) * 45 + 'ms'; t.classList.add('flipped'); });
    setTimeout(() => { tiles.forEach((t) => { const inner = t.querySelector('.tile-inner'); t.classList.remove('flipped'); if (inner) inner.style.transitionDelay = ''; }); }, 3800);
  }
  function populateEmoji() {
    const panel = $('#emojiPanel'); if (!panel) return;
    panel.innerHTML = EMOJIS.map((em) => '<button type="button" data-action="emoji" data-emoji="' + em + '" aria-label="Вставить эмодзи ' + em + '">' + em + '</button>').join('');
  }
  async function bootstrap() {
    $('#authRetry').hidden = true;
    $('#authBoot').hidden = false; $('#authBoot').textContent = 'Проверяем вход…';
    try {
      const res = await api('GET', '/api/me');
      await enterApp(res.user);
    } catch (err) {
      if (err.network) { $('#authBoot').hidden = true; showAuthRetry('Не удалось связаться с сервером. Проверьте подключение к интернету.'); return; }
      if (err.status === 401) { showAuth(); return; }
      $('#authBoot').hidden = true; showAuthRetry(err.message || 'Сервер недоступен. Попробуйте ещё раз.');
    }
  }
  function init() {
    populateEmoji(); applyPrefs(); tickClock();
    setAuthMode('login');
    setInterval(tickClock, 15000);
    setInterval(flipTiles, 8000);
    setInterval(() => { if (ui.screen === 'hub' && activeChat() && ui.wsReady) maybeMarkRead(); if (ui.screen === 'channelView' && ui.wsReady) maybeMarkChannelRead(); }, 5000);
    bootstrap();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();