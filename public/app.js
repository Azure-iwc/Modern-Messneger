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
    comChatTitle: '', paneBusy: false,
    serversQ: '', serversSeq: 0, serversTotal: 0, serverItems: [], serverId: null, serverChannelId: null, serverOpenToken: 0,
    serverMembersOpen: false, confirmLeaveServer: false, confirmDeleteServer: false, loadingOlderServer: false, serverBusy: false,
    svTitle: '', svDesc: '', svColor: null, svEditTitle: '', svEditDesc: '', svEditColor: null, svChannelTitle: '', svChannelDesc: '',
    adminTab: 'overview', adminStats: null, adminUsers: [], adminContent: null, adminQ: '', adminLoading: false, adminConfirm: null, adminTimer: null,
    call: null, callDraft: '', callSeq: 0,
    botToken: '', botBusy: false, botBuilder: null, botBuilderSel: ''
  };
  const data = {
    user: null, users: new Map(), online: new Set(), chats: new Map(),
    cloud: null, bots: { directory: [], mine: [], maxBots: 10 }, blobs: new Set(),
    messages: new Map(), hasMore: new Map(), typing: new Map(), drafts: new Map(), pending: [],
    channels: new Map(), communities: new Map(), channelMessages: new Map(), channelHasMore: new Map(),
    servers: new Map(), serverMessages: new Map(), serverHasMore: new Map(), serverMembers: new Map(),
    tagOptions: { tags: [], selectedServerId: null, enabled: true }
  };
  let prefs;
  try { prefs = Object.assign({ theme: 'dark', accent: '#1BA1E2', sound: true, notifications: true }, JSON.parse(localStorage.getItem(PREF_KEY) || '{}')); }
  catch (e) { prefs = { theme: 'dark', accent: '#1BA1E2', sound: true, notifications: true }; }
  if (!ACCENTS.includes(prefs.accent)) prefs.accent = '#1BA1E2';
  prefs.theme = prefs.theme === 'light' ? 'light' : 'dark';
  function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* хранилище недоступно */ } }

  /* ================= Сеть: API ================= */
  // Нативный режим (Electron-приложение на ПК, Android-приложение): страницы и скрипты лежат локально,
  // а к серверу идут только запросы API/WebSocket. Такой оболочке доступен адрес сервера через мост,
  // сессия — по токену (Authorization: Bearer), без cookie.
  const NATIVE_SERVER = (function () {
    try {
      if (window.MMDesktop && window.MMDesktop.serverUrl) return String(window.MMDesktop.serverUrl).replace(/\/+$/, '');
      if (window.AndroidShell && window.AndroidShell.getServerUrl) return String(window.AndroidShell.getServerUrl()).replace(/\/+$/, '');
    } catch (e) { /* не нативный режим */ }
    return '';
  })();
  const NATIVE = !!NATIVE_SERVER;
  const LINK_BASE = NATIVE ? NATIVE_SERVER : location.origin;
  const TOKEN_KEY = 'mm_token_v1';
  function authToken() { if (!NATIVE) return ''; try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function setAuthToken(t) { if (!NATIVE) return; try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) { /* хранилище недоступно */ } }
  function apiUrl(url) { return NATIVE && url.startsWith('/') ? NATIVE_SERVER + url : url; }
  // Абсолютный адрес картинки-аватарки для нативного режима (токен — в query, т. к. <img> не шлёт заголовки).
  function avatarSrc(url) {
    if (!url) return '';
    if (!NATIVE) return url;
    const abs = /^https?:\/\//i.test(url) ? url : NATIVE_SERVER + (url.startsWith('/') ? '' : '/') + url;
    const t = authToken();
    if (!t) return abs;
    return abs + (abs.indexOf('?') >= 0 ? '&' : '?') + 'token=' + encodeURIComponent(t);
  }
  let tempSeq = 0;
  async function api(method, url, body) {
    const opts = { method, credentials: NATIVE ? 'omit' : 'same-origin', headers: { Accept: 'application/json' } };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    if (NATIVE) { const t = authToken(); if (t) opts.headers.Authorization = 'Bearer ' + t; }
    let res;
    try { res = await fetch(apiUrl(url), opts); }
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
    if (NATIVE && json && typeof json.token === 'string' && json.token) setAuthToken(json.token);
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

  /* ================= Системные уведомления (пуш) ================= */
  // Когда приложение свёрнуто/в фоне, о новом сообщении сообщает системное уведомление:
  // Android — через мост AndroidShell.notify (NotificationManager), ПК — через MMDesktop.notify (Electron Notification),
  // браузер — через Notification API (если пользователь разрешил).
  function appInBackground() { return document.hidden || (NATIVE && !document.hasFocus()); }
  function systemNotify(title, text, opts) {
    const o = opts || {};
    if (!prefs || !prefs.notifications) return;
    const t = String(title || 'Modern messenger').slice(0, 120);
    const body = String(text || '').slice(0, 400);
    try {
      if (window.MMDesktop && typeof window.MMDesktop.notify === 'function') { window.MMDesktop.notify(t, body, Number(o.chatId) || 0); return; }
      if (window.AndroidShell && typeof window.AndroidShell.notify === 'function') {
        const cid = Number(o.chatId) || 0, tag = String(o.tag || '');
        if (tag && typeof window.AndroidShell.notifyTagged === 'function') window.AndroidShell.notifyTagged(t, body, cid, tag);
        else window.AndroidShell.notify(t, body, cid);
        return;
      }
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const n = new Notification(t, { body, icon: 'favicon.svg', tag: o.tag || undefined });
        n.onclick = () => { try { window.focus(); n.close(); } catch (e) { /* окно недоступно */ } if (o.chatId) window.__mmOpenChatFromNative(o.chatId); };
      }
    } catch (e) { /* уведомления недоступны */ }
  }
  // Разрешение на системные уведомления в браузере запрашиваем только по действию пользователя.
  function ensureNotifyPermission() {
    if (NATIVE) return;
    try {
      if (typeof Notification === 'undefined') return;
      if (Notification.permission === 'default') {
        Notification.requestPermission().then((perm) => {
          if (perm === 'denied') showToast({ title: 'Уведомления браузера запрещены', text: 'Разрешите их в настройках сайта, чтобы получать системные уведомления.' });
        }).catch(() => {});
      } else if (Notification.permission === 'denied') {
        showToast({ title: 'Уведомления браузера запрещены', text: 'Разрешите уведомления для сайта в настройках браузера.' });
      }
    } catch (e) { /* нет Notification API */ }
  }
  // Нажатие на системное уведомление (ПК/Android): открыть нужный чат.
  window.__mmOpenChatFromNative = function (chatId) {
    const id = Number(chatId);
    if (!id) return;
    if (!data.user) { window.__mmPendingChatId = id; return; }
    const go = () => { if (data.chats && data.chats.has(id)) { openChat(id).catch(() => {}); } };
    if (data.chats && data.chats.has(id)) { go(); return; }
    refreshChats().then(go).catch(() => {});
  };

  /* ================= FCM-уведомления (Android) ================= */
  // Токен устройства регистрируется на сервере; сервер присылает push, когда приложение в фоне/закрыто.
  const pushState = { token: '', tokenUser: null, initedUser: null };
  async function registerAndroidPushToken(token) {
    if (!token || !data.user) return;
    const t = String(token).slice(0, 4096);
    if (pushState.token === t && pushState.tokenUser === data.user.id) return;
    try {
      const res = await api('POST', '/api/push/token', { token: t, platform: 'android' });
      if (res && res.ok) { pushState.token = t; pushState.tokenUser = data.user.id; }
    } catch (e) { /* повторим при следующем запуске или входе */ }
  }
  async function initAndroidPush() {
    if (!window.AndroidShell || !data.user) return;
    if (pushState.initedUser === data.user.id) return;
    pushState.initedUser = data.user.id;
    try {
      const saved = typeof window.AndroidShell.getPushToken === 'function' ? String(window.AndroidShell.getPushToken() || '') : '';
      if (saved) registerAndroidPushToken(saved);
    } catch (e) { /* мост недоступен */ }
    try {
      const cfg = await api('GET', '/api/push/config');
      if (cfg && cfg.enabled && cfg.config && typeof window.AndroidShell.initPush === 'function') {
        window.AndroidShell.initPush(JSON.stringify(cfg.config));
      }
    } catch (e) { /* FCM не настроен на сервере */ }
  }
  window.__mmOnPushToken = function (token) { registerAndroidPushToken(String(token || '')).catch(() => {}); };
  function unregisterAndroidPush() {
    const t = pushState.token;
    pushState.token = ''; pushState.tokenUser = null; pushState.initedUser = null;
    if (!t || !window.AndroidShell) return;
    try { api('DELETE', '/api/push/token', { token: t }).catch(() => {}); } catch (e) { /* выходим в любом случае */ }
  }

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
    let wsUrl;
    if (NATIVE) {
      wsUrl = NATIVE_SERVER.replace(/^http/i, 'ws') + '/ws';
      const t = authToken(); if (t) wsUrl += '?token=' + encodeURIComponent(t);
    } else {
      const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      wsUrl = proto + location.host + '/ws';
    }
    let sock;
    try { sock = new WebSocket(wsUrl); } catch (e) { scheduleReconnect(); return; }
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
    return (me ? 'Вы: ' : who) + msgPreview(m);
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
    if (p.isBot) return 'бот';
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
  function chatInviteLink(username) { return LINK_BASE + '/#' + encodeURIComponent(username); }
  function cleanUsername(v) { return String(v == null ? '' : v).trim().toLowerCase().replace(/^[#@\s]+/, ''); }
  // Аватар сущности: загруженная картинка или первая буква имени на цветном фоне.
  function entityAvatar(entity) {
    if (entity && entity.avatarUrl) return '<img src="' + esc(avatarSrc(entity.avatarUrl)) + '" alt="" loading="lazy">';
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
  // Тег сервера рядом с именем: небольшая плашка «TAG».
  function tagBadge(entity) {
    const tag = entity && entity.tag ? String(entity.tag) : '';
    if (!tag) return '';
    return '<span class="utag" title="Тег сервера">' + esc(tag) + '</span>';
  }
  function serverTagBadge(sv) {
    return sv && sv.tag ? '<span class="utag sv-tag" title="Тег сервера">' + esc(sv.tag) + '</span>' : '';
  }
  // Плашка «БОТ» рядом с именем бота.
  function botBadge(entity) {
    return entity && entity.isBot ? '<span class="utag bot-tag" title="Бот">БОТ</span>' : '';
  }
  async function loadMyTags() {
    if (!data.user) return;
    try {
      const res = await api('GET', '/api/me/tags');
      data.tagOptions = { tags: res.tags || [], selectedServerId: res.selectedServerId ?? null, enabled: res.enabled !== false };
      if (ui.pane === 'settings') renderPane();
    } catch (e) { /* необязательные данные */ }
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
    return msgPreview(m) || 'Пока нет публикаций';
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
  /* Серверы (как в Discord): общие помощники */
  function storeServer(sv) {
    if (!sv || !sv.id) return sv;
    const prev = data.servers.get(sv.id) || {};
    const next = Object.assign({}, prev, sv);
    if (!sv.members && prev.members) next.members = prev.members;
    data.servers.set(sv.id, next);
    if (sv.owner) upsertUser(Object.assign({}, sv.owner));
    return next;
  }
  function serverTitle(sv) { return sv ? (sv.title || 'Сервер') : ''; }
  function serverEntity(sv) { return { title: serverTitle(sv), color: sv && sv.color }; }
  function serversUnread() { let n = 0; data.servers.forEach((sv) => { n += sv.unread || 0; }); return n; }
  function serverInviteLink(sv) { return sv && sv.inviteCode ? LINK_BASE + '/invite/' + sv.inviteCode : ''; }
  function serverChannelTitle(ch) { return ch ? (ch.title || 'канал') : ''; }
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
    data.servers.clear(); data.serverMessages.clear(); data.serverHasMore.clear(); data.serverMembers.clear();
    ui.loadedChat = null; ui.channelId = null; ui.communityId = null; ui.serverId = null; ui.serverChannelId = null;
    cleanupCall();
    try { await loadAll(); }
    catch (err) { if (err.status === 401) { showAuth(); return; } showToast({ title: 'Не удалось загрузить данные', text: err.message }); }
    $('#auth').hidden = true; $('#app').hidden = false;
    applyPrefs();
    syncAttachmentButtons();
    ui.peopleQ = ''; ui.search = ''; ui.channelsQ = ''; ui.communitiesQ = ''; ui.serversQ = '';
    connectWS();
    initAndroidPush().catch(() => {});
    // Открытие чата по нажатию на системное уведомление (Android / ПК), если приложение запущено с ним.
    if (window.__mmPendingChatId) {
      const pendingId = window.__mmPendingChatId; window.__mmPendingChatId = 0;
      if (data.chats.has(pendingId)) { openChat(pendingId).catch(() => {}); return; }
    }
    // Нативный режим (file:// в Electron, assets в Android): адрес страницы не меняем, приглашения — только через #.
    const clearRoute = () => { try { if (history.replaceState && !NATIVE) history.replaceState(null, '', '/'); else if (history.replaceState && location.hash) history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* file:// может запрещать замену адреса */ } };
    // Приглашение на сервер: /invite/КОД (только в веб-версии)
    const srvInvite = NATIVE ? null : location.pathname.match(/^\/invite\/([A-Za-z0-9_-]{4,64})\/?$/);
    if (srvInvite) {
      clearRoute();
      joinServerByCode(srvInvite[1]).then(() => { if (ui.serverId) openServer(ui.serverId); }).catch(() => {});
      return;
    }
    // Приглашение по ссылке: /#логин (и старый вариант /@логин)
    const hashMatch = location.hash.match(/^#([a-zA-Z0-9_]{3,20})$/);
    const pathMatch = NATIVE ? null : location.pathname.match(/^\/@([a-zA-Z0-9_]{3,20})\/?$/);
    const inv = (hashMatch && hashMatch[1]) || (pathMatch && pathMatch[1]) || null;
    if (inv && inv.toLowerCase() !== user.username) {
      const low = inv.toLowerCase();
      let target = Array.from(data.users.values()).find((u) => u.username === low);
      if (!target) {
        // Пользователь мог скрыться из «Люди» — ищем по точному логину, чтобы ссылка-приглашение работала.
        try { const r = await api('GET', '/api/users/resolve?username=' + encodeURIComponent(low)); if (r && r.user) { target = r.user; upsertUser(target); } } catch (e) { /* не нашли */ }
      }
      if (target) {
        clearRoute();
        openChatWithUser(target.id).catch((e) => showToast({ title: 'Не удалось открыть чат', text: e.message }));
        return;
      }
    }
    showScreen('start');
    if (!NATIVE && history.replaceState && (location.pathname !== '/' || location.hash)) history.replaceState(null, '', '/');
    else if (NATIVE) clearRoute();
  }
  async function loadAll() {
    const [meRes, chatsRes, usersRes, channelsRes, communitiesRes, serversRes] = await Promise.all([
      api('GET', '/api/me'), api('GET', '/api/chats'), api('GET', '/api/users'), api('GET', '/api/channels'), api('GET', '/api/communities'), api('GET', '/api/servers')
    ]);
    data.user = meRes.user; data.cloud = meRes.cloud || null; upsertUser(meRes.user);
    data.online = new Set(); usersRes.users.forEach((u) => { upsertUser(u); if (u.online) data.online.add(u.id); }); data.online.add(data.user.id);
    data.chats = new Map(); chatsRes.chats.forEach((c) => { rememberChatUsers(c); data.chats.set(c.id, c); });
    data.channels = new Map(); ui.channelsTotal = channelsRes.total || 0;
    (channelsRes.channels || []).forEach((ch) => { data.channels.set(ch.id, ch); if (ch.owner) upsertUser(Object.assign({}, ch.owner)); });
    data.communities = new Map(); ui.communitiesTotal = communitiesRes.total || 0;
    (communitiesRes.communities || []).forEach((com) => { data.communities.set(com.id, com); if (com.owner) upsertUser(Object.assign({}, com.owner)); });
    data.servers = new Map(); ui.serversTotal = serversRes.total || 0;
    (serversRes.servers || []).forEach((sv) => storeServer(sv));
  }
  function handleSessionLost() {
    if (NATIVE) setAuthToken(null);
    if (ui.screen === 'auth') return;
    showAuth(); setAuthMessage($('#loginForm'), 'Сессия истекла — войдите снова.');
  }
  async function logout() {
    unregisterAndroidPush();
    try { await api('POST', '/api/logout'); } catch (e) { /* выходим в любом случае */ }
    setAuthToken(null);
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
        retryAllWants();
        if (ui.screen === 'start') renderStart(); else if (ui.screen === 'people') renderPeople(); else if (ui.screen === 'hub') { renderSidebar(); if (ui.loadedChat) renderChat({ keepScroll: true }); }
        else if (ui.screen === 'servers') renderServers(); else if (ui.screen === 'serverView') renderServerView({ keepScroll: true });
        break;
      }
      case 'presence': {
        upsertUser({ id: msg.userId, lastSeenAt: msg.lastSeenAt || new Date().toISOString(), online: !!msg.online });
        if (msg.online) { data.online.add(msg.userId); stopTypingBy(msg.userId); retryWantsFor(msg.userId); } else data.online.delete(msg.userId);
        if (ui.screen === 'start') renderStart();
        else if (ui.screen === 'people') renderPeople();
        else if (ui.screen === 'hub') { renderSidebar(); if (ui.loadedChat) renderChat({ keepScroll: true }); }
        else if (ui.screen === 'serverView' && ui.serverMembersOpen) renderServerMembers();
        if (ui.pane === 'search') updateSearchResults();
        break;
      }
      case 'p2p': {
        handleP2P(msg.from, msg.data).catch(() => {});
        break;
      }
      case 'relay': {
        handleRelay(msg.from, msg.data);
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
              if (prefs.notifications && appInBackground()) {
                showToast({ chatId: msg.chatId, title: chatTitle(merged), text: msgPreview(msg.message) });
                systemNotify(chatTitle(merged), msgPreview(msg.message), { chatId: msg.chatId, tag: 'chat-' + msg.chatId });
              }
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
        const ut = msg.user.tag || null;
        data.chats.forEach((c) => {
          if (c.peer && c.peer.id === msg.user.id) { c.peer.displayName = msg.user.displayName; c.peer.color = msg.user.color; c.peer.avatarUrl = msg.user.avatarUrl || null; c.peer.tag = ut; c.title = msg.user.displayName; c.avatarColor = msg.user.color; }
          if (c.members) c.members.forEach((m) => { if (m.id === msg.user.id) { m.displayName = msg.user.displayName; m.color = msg.user.color; m.avatarUrl = msg.user.avatarUrl || null; m.tag = ut; } });
          (data.messages.get(c.id) || []).forEach((m) => { if (m.senderId === msg.user.id && m.sender) { m.sender.displayName = msg.user.displayName; m.sender.color = msg.user.color; m.sender.avatarUrl = msg.user.avatarUrl || null; m.sender.tag = ut; } });
        });
        data.channels.forEach((ch) => { if (ch.owner && ch.owner.id === msg.user.id) Object.assign(ch.owner, { displayName: msg.user.displayName, color: msg.user.color, avatarUrl: msg.user.avatarUrl || null }); });
        data.communities.forEach((com) => {
          if (com.owner && com.owner.id === msg.user.id) Object.assign(com.owner, { displayName: msg.user.displayName, color: msg.user.color, avatarUrl: msg.user.avatarUrl || null });
          if (com.members) com.members.forEach((m) => { if (m.id === msg.user.id) { m.displayName = msg.user.displayName; m.color = msg.user.color; m.avatarUrl = msg.user.avatarUrl || null; m.tag = ut; } });
        });
        data.servers.forEach((sv) => {
          if (sv.owner && sv.owner.id === msg.user.id) Object.assign(sv.owner, { displayName: msg.user.displayName, color: msg.user.color, avatarUrl: msg.user.avatarUrl || null });
          if (sv.members) sv.members.forEach((m) => { if (m.id === msg.user.id) { m.displayName = msg.user.displayName; m.color = msg.user.color; m.avatarUrl = msg.user.avatarUrl || null; m.tag = ut; } });
        });
        (data.serverMessages || new Map()).forEach((list) => { (list || []).forEach((m) => { if (m.senderId === msg.user.id && m.sender) { m.sender.displayName = msg.user.displayName; m.sender.color = msg.user.color; m.sender.avatarUrl = msg.user.avatarUrl || null; m.sender.tag = ut; } }); });
        (data.channelMessages || new Map()).forEach((list) => { (list || []).forEach((m) => { if (m.senderId === msg.user.id && m.sender) { m.sender.displayName = msg.user.displayName; m.sender.color = msg.user.color; m.sender.avatarUrl = msg.user.avatarUrl || null; m.sender.tag = ut; } }); });
        if (ui.peopleList) ui.peopleList.forEach((u) => { if (u.id === msg.user.id) { u.displayName = msg.user.displayName; u.color = msg.user.color; u.avatarUrl = msg.user.avatarUrl || null; u.tag = ut; if (msg.user.hiddenFromPeople !== undefined) u.hiddenFromPeople = !!msg.user.hiddenFromPeople; } });
        if (ui.adminUsers) ui.adminUsers.forEach((u) => { if (u.id === msg.user.id) { u.displayName = msg.user.displayName; u.color = msg.user.color; u.avatarUrl = msg.user.avatarUrl || null; u.tag = ut; } });
        if (data.user && msg.user.id === data.user.id) {
          Object.assign(data.user, {
            displayName: msg.user.displayName, color: msg.user.color, avatarUrl: msg.user.avatarUrl || null,
            tag: ut, tagServerId: msg.user.tagServerId !== undefined ? msg.user.tagServerId : data.user.tagServerId,
            tagEnabled: msg.user.tagEnabled !== undefined ? !!msg.user.tagEnabled : data.user.tagEnabled,
            hiddenFromPeople: msg.user.hiddenFromPeople !== undefined ? !!msg.user.hiddenFromPeople : data.user.hiddenFromPeople,
            isAdmin: msg.user.isAdmin !== undefined ? !!msg.user.isAdmin : data.user.isAdmin
          });
          renderChip();
        }
        if (ui.serverMembersOpen && ui.screen === 'serverView') renderServerMembers();
        refreshCatalogViews();
        if (ui.screen === 'people') renderPeople();
        if (ui.screen === 'hub' && ui.loadedChat) renderChat({ keepScroll: true });
        if (ui.screen === 'admin') renderAdmin();
        if (ui.pane) renderPane();
        break;
      }
      case 'catalog:update': {
        if (data.user) { loadChannels('').catch(() => {}); loadCommunities('').catch(() => {}); loadServers('').catch(() => {}); }
        break;
      }
      case 'server:new': {
        storeServer(msg.server);
        loadMyTags();
        refreshCatalogViews();
        if (ui.screen === 'start') renderStart();
        break;
      }
      case 'server:update': {
        storeServer(msg.server);
        if (msg.removedChannelId) {
          data.serverMessages.delete(msg.removedChannelId); data.serverHasMore.delete(msg.removedChannelId);
          if (ui.serverChannelId === msg.removedChannelId) {
            const sv = data.servers.get(msg.server.id);
            const first = sv && sv.channels && sv.channels[0];
            ui.serverChannelId = first ? first.id : null;
            if (first && ui.screen === 'serverView') openServerChannel(first.id).catch(() => {});
          }
        }
        refreshCatalogViews();
        loadMyTags();
        if (ui.screen === 'serverView' && ui.serverMembersOpen && ui.serverId === msg.server.id) {
          api('GET', '/api/servers/' + msg.server.id).then((res) => {
            if (res && res.server && res.server.members) {
              setServerMembers(msg.server.id, res.server.members);
              if (ui.screen === 'serverView' && ui.serverId === msg.server.id && ui.serverMembersOpen) renderServerMembers();
            }
          }).catch(() => {});
        }
        break;
      }
      case 'server:removed': {
        data.servers.delete(msg.serverId);
        data.serverMembers.delete(msg.serverId);
        loadMyTags();
        if (ui.screen === 'serverView' && ui.serverId === msg.serverId) {
          ui.serverId = null; ui.serverChannelId = null; ui.serverMembersOpen = false;
          showScreen('servers');
        } else refreshCatalogViews();
        if (ui.screen === 'start') renderStart();
        break;
      }
      case 'server:message': {
        const sv = storeServer(msg.server);
        const list = data.serverMessages.get(msg.channelId);
        if (Array.isArray(list) && !list.some((m) => m.id === msg.message.id)) list.push(msg.message);
        const isActive = ui.screen === 'serverView' && ui.serverChannelId === msg.channelId && !document.hidden;
        const inbound = data.user && msg.message.senderId !== data.user.id;
        if (isActive) { renderServerView(); maybeMarkServerChannelRead(); if (inbound) playDing(); }
        else {
          refreshCatalogViews();
          if (inbound) {
            const ch = sv && (sv.channels || []).find((c) => c.id === msg.channelId);
            const nTitle = 'Сервер «' + serverTitle(sv) + '»' + (ch ? ' · #' + ch.title : '');
            if (prefs.notifications && appInBackground()) {
              showToast({ title: nTitle, text: msgPreview(msg.message) });
              systemNotify(nTitle, msgPreview(msg.message), { tag: 'server-' + msg.channelId });
            }
            playDing();
          }
        }
        break;
      }
      case 'call:incoming': {
        if (ui.call) { sendWS({ type: 'call:decline', callId: msg.call.id }); break; }
        ui.call = { id: msg.call.id, type: msg.call.type, direction: 'incoming', peer: msg.call.from, state: 'ringing', startedAt: null, messages: [], muted: false, camOff: false };
        ui.callDraft = '';
        startRingtone();
        showToast({ title: callKindLabel(msg.call.type, true), text: (msg.call.from.displayName || 'Собеседник') + ' звонит вам' });
        renderCallModal();
        break;
      }
      case 'call:ringing': {
        ui.call = { id: msg.callId, type: msg.call.type, direction: 'outgoing', peer: msg.call.peer, state: 'ringing', startedAt: null, messages: [], muted: false, camOff: false };
        ui.callDraft = '';
        renderCallModal();
        break;
      }
      case 'call:accepted': {
        if (!ui.call || ui.call.id !== msg.callId) break;
        if (ui.call.state === 'active') break;
        ui.call.state = 'active';
        ui.call.startedAt = msg.call.startedAt || new Date().toISOString();
        ui.call.seq = (ui.call.seq || 0) + 1;
        stopRingtone();
        renderCallModal();
        startCallTimer();
        if (ui.call.type === 'audio' || ui.call.type === 'video') {
          beginRtc(ui.call.direction === 'outgoing').catch(() => {});
        } else if (ui.call.type === 'text') {
          setTimeout(() => { const i = $('#callTextInput'); if (i) i.focus({ preventScroll: true }); }, 60);
        }
        break;
      }
      case 'call:signal': {
        if (!ui.call || ui.call.id !== msg.callId || ui.call.state !== 'active') break;
        handleRtcSignal(msg.data || {}).catch(() => {});
        break;
      }
      case 'call:text': {
        if (!ui.call || ui.call.id !== msg.callId) break;
        const m = msg.message;
        if (!ui.call.messages.some((x) => x.id === m.id)) ui.call.messages.push(m);
        const inbound = data.user && m.fromId !== data.user.id;
        renderCallTextMessages();
        if (inbound) playDing();
        break;
      }
      case 'call:history': {
        if (!ui.call || ui.call.id !== msg.callId) break;
        ui.call.messages = (msg.messages || []).slice();
        renderCallTextMessages();
        break;
      }
      case 'call:ended': {
        if (!ui.call || ui.call.id !== msg.callId) break;
        const reason = msg.reason || 'ended';
        const wasActive = ui.call.state === 'active';
        const type = ui.call.type;
        cleanupCall();
        const texts = {
          declined: 'Звонок отклонён', cancelled: 'Звонок отменён', ended: 'Звонок завершён', no_answer: 'Нет ответа',
          peer_offline: 'Собеседник отключился', busy: 'Собеседник занят'
        };
        showToast({ title: (callTypeName(type) || 'Звонок') + (wasActive ? ' завершён' : ''), text: texts[reason] || 'Звонок завершён' });
        break;
      }
      case 'call:unavailable': {
        if (ui.call && ui.call.direction === 'outgoing' && ui.call.peer && msg.to && ui.call.peer.id === msg.to) {
          const name = ui.call.peer.displayName || 'Собеседник';
          cleanupCall();
          showToast({ title: 'Звонок не состоялся', text: msg.reason === 'busy' ? name + ' сейчас занят(а) другим звонком.' : name + ' не в сети.' });
        }
        break;
      }
      case 'call:error': {
        showToast({ title: 'Звонок', text: msg.message || 'Не удалось выполнить действие.' });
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
            const nTitle = 'Канал «' + channelTitle(ch) + '»';
            if (prefs.notifications && appInBackground()) {
              showToast({ channelId: msg.channelId, title: nTitle, text: msgPreview(msg.message) });
              systemNotify(nTitle, msgPreview(msg.message), { tag: 'channel-' + msg.channelId });
            }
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
    const sig = data.user.id + '|' + data.user.displayName + '|' + data.user.color + '|' + (data.user.avatarUrl || '') + '|' + (data.user.tag || '');
    if (chip.dataset.sig === sig) return;
    chip.dataset.sig = sig;
    chip.innerHTML = '<span class="ava" style="background:' + data.user.color + ';color:' + inkFor(data.user.color) + '" aria-hidden="true">' + entityAvatar(data.user) + '</span>' +
      '<span class="who"><b>' + esc(data.user.displayName) + '</b>' + tagBadge(data.user) + '<span>#' + esc(data.user.username) + '</span></span>';
    chip.setAttribute('aria-label', 'Профиль ' + data.user.displayName + ': открыть настройки');
    chip.title = 'Профиль: ' + data.user.displayName + ' (@' + data.user.username + ')';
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
    const srvUnread = serversUnread();
    const total = totalUnread() + channelsUnread() + srvUnread;
    const large = '<button type="button" class="tile tile-large tile-app tile-messages" data-action="open-messages" ' + tileVars(prefs.accent) + ' aria-label="Сообщения' + (total ? ', непрочитанных: ' + total : '') + '. Открыть чаты">' +
      '<span class="tile-face tile-front"><span class="tile-icon" aria-hidden="true">' + icon('chat') + '</span>' + (total ? '<span class="tile-badge" aria-hidden="true">' + (total > 99 ? '99+' : total) + '</span>' : '') + '<span class="tile-title tile-title-lg">Сообщения</span></span></button>';
    const chatTiles = chats.map((c, i) => chatTileHTML(c, i < 2 ? 'wide' : 'small')).join('') + channels.map((ch) => channelTileHTML(ch, 'small')).join('');
    const appDefs = [
      ['to-people', 'people', 'Люди', 'Найти собеседника', '#6D8764', 0],
      ['to-servers', 'server', 'Серверы', 'Каналы как в Discord', '#7E3878', srvUnread],
      ['to-channels', 'broadcast', 'Каналы', 'Лента и подписки', '#00ABA9', 0],
      ['to-communities', 'community', 'Сообщества', 'Чаты и участники', '#0050EF', 0],
      ['open-group-pane', 'group', 'Новая группа', 'Собрать участников', '#008A00', 0],
      ['open-search', 'search', 'Поиск', 'Чаты, люди, каналы', '#76608A', 0],
      ['open-settings', 'gear', 'Настройки', 'Профиль и оформление', '#647687', 0]
    ];
    if (data.user.isAdmin) appDefs.splice(1, 0, ['to-admin', 'shield', 'Админ-панель', 'Пользователи и контент', '#A20025', 0]);
    const apps = appDefs.map(([action, ic, label, sub, color, badge]) => '<button type="button" class="tile tile-app tile-small" data-action="' + action + '" ' + tileVars(color) + ' aria-label="' + label + ': ' + sub + (badge ? ', непрочитанных: ' + badge : '') + '">' +
      '<span class="tile-face tile-front"><span class="tile-icon" aria-hidden="true">' + icon(ic) + '</span>' + (badge ? '<span class="tile-badge" aria-hidden="true">' + (badge > 99 ? '99+' : badge) + '</span>' : '') + '<span class="tile-label">' + label + '</span><span class="tile-sub">' + sub + '</span></span></button>').join('');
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
    const list = (ui.peopleList || []).filter((u) => !u.hiddenFromPeople);
    grid.innerHTML = list.map((u) => {
      const color = u.color || '#647687';
      const online = uiOnline(u.id, u.online);
      const status = online ? 'в сети' : fmtLastSeen(u.lastSeenAt);
      const label = u.displayName + ', #' + u.username + ', ' + status + '. Открыть личный чат';
      return '<button type="button" class="person-tile" data-action="open-user" data-id="' + u.id + '" style="--tile-bg:' + color + ';--tile-ink:' + inkFor(color) + '" data-ink="' + (inkFor(color) === '#141414' ? 'dark' : 'light') + '" aria-label="' + esc(label) + '">' +
        '<span class="p-ava" aria-hidden="true">' + entityAvatar(u) + (online ? '<span class="p-on"></span>' : '') + '</span>' +
        '<span class="p-name">' + esc(u.displayName) + (u.tag ? ' ' + tagBadge(u) : '') + '</span><span class="p-role">#' + esc(u.username) + '</span><span class="p-role">' + esc(status) + '</span></button>';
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
      '<span class="ci-body"><span class="ci-top"><span class="ci-name">' + esc(title) + (c.kind === 'direct' && c.peer ? ' ' + botBadge(c.peer) + ' ' + tagBadge(c.peer) : '') + '</span><span class="ci-time">' + time + '</span></span>' +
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
    const author = (!mine && chat.kind === 'group') ? '<span class="bubble-author">' + esc(m.sender ? m.sender.displayName : 'Участник') + (m.sender ? ' ' + botBadge(m.sender) + ' ' + tagBadge(m.sender) : '') + '</span>' : '';
    const ticks = (mine && chat.kind === 'direct') ? '<span class="ticks' + (seenByPeer(chat, m.id) ? ' read' : '') + '" title="' + (seenByPeer(chat, m.id) ? 'Прочитано' : 'Отправлено') + '" aria-label="' + (seenByPeer(chat, m.id) ? 'Прочитано' : 'Отправлено') + '">' + (seenByPeer(chat, m.id) ? '✓✓' : '✓') + '</span>' : '';
    const botButtons = (!mine && Array.isArray(m.buttons) && m.buttons.length)
      ? '<div class="bubble-buttons">' + m.buttons.map((b) => {
          const label = String((b && b.text) || '');
          return '<button type="button" class="bot-choice" data-action="bot-button" data-label="' + esc(label) + '">' + esc(label) + '</button>';
        }).join('') + '</div>'
      : '';
    html += '<div class="msg' + (mine ? ' me' : '') + (first ? ' first' : '') + (m.attachment && m.attachment.kind === 'sticker' ? ' msg-sticker' : '') + '" data-mid="' + esc(String(m.id)) + '">' +
      '<div class="bubble">' + author + (m.attachment ? attachmentHTML(m) : '') + (m.text ? '<span class="bubble-text">' + esc(m.text) + '</span>' : '') + botButtons + '</div>' +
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
    const callBtns = (chat.kind === 'direct' && chat.peer && data.user && chat.peer.id !== data.user.id)
      ? '<button type="button" class="icon-btn" data-action="call-start" data-type="audio" data-user="' + chat.peer.id + '" aria-label="Аудиозвонок с ' + esc(chat.peer.displayName || '') + '" title="Аудиозвонок">' + icon('phone') + '</button>' +
        '<button type="button" class="icon-btn" data-action="call-start" data-type="video" data-user="' + chat.peer.id + '" aria-label="Видеозвонок с ' + esc(chat.peer.displayName || '') + '" title="Видеозвонок">' + icon('video') + '</button>' +
        '<button type="button" class="icon-btn" data-action="call-start" data-type="text" data-user="' + chat.peer.id + '" aria-label="Текстовый звонок с ' + esc(chat.peer.displayName || '') + '" title="Текстовый звонок">' + icon('textcall') + '</button>'
      : '';
    head.innerHTML = '<button type="button" class="icon-btn chat-back" data-action="hub-back" aria-label="К списку чатов">' + icon('back') + '</button>' +
      '<span class="chat-avatar' + (chat.kind === 'group' ? ' group' : '') + '" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + chatAvatarInner(chat) + '</span>' +
      '<div class="chat-meta"><h2>' + esc(title) + (chat.kind === 'direct' && chat.peer ? ' ' + botBadge(chat.peer) + ' ' + tagBadge(chat.peer) : '') + '</h2><p' + (typingText ? ' class="typing"' : '') + '>' + (typingText ? '' : dot) + '<span>' + esc(typingText || chatSubtitle(chat)) + '</span></p></div>' +
      '<div class="chat-actions">' + callBtns + '<button type="button" class="icon-btn" data-action="toggle-appbar" id="appbarBtn" aria-label="Команды чата" aria-expanded="' + (ui.appbar ? 'true' : 'false') + '" aria-controls="appbar">' + icon('more') + '</button></div>';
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
      html += '<div class="msg me first pending"><div class="bubble">' + (p.attachment ? attachmentHTML({ attachment: p.attachment, senderId: data.user ? data.user.id : 0 }) : '') + (p.text ? '<span class="bubble-text">' + esc(p.text) + '</span>' : '') + '</div><span class="msg-meta">Отправляется…</span></div>';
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
    hydrateAttachments(msgs);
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
  async function sendMessage(attachment, textOverride) {
    const chat = activeChat(); if (!chat) return false;
    const inp = $('#msgInput');
    const text = (textOverride !== undefined && textOverride !== null ? String(textOverride) : inp.value).replace(/\s+$/, '').trim();
    if (!text && !attachment) { updateComposer(); return false; }
    if (text.length > 4000) { showToast({ title: 'Слишком длинное сообщение', text: 'До 4000 символов.' }); return false; }
    const tempId = 'p' + (++tempSeq) + '-' + Date.now();
    const pendingItem = { chatId: chat.id, tempId, text, attachment: attachment || null, createdAt: new Date().toISOString() };
    data.pending.push(pendingItem);
    if (textOverride === undefined || textOverride === null) { inp.value = ''; data.drafts.delete(chat.id); hideEmojiPanel(); autoGrow(); }
    inputTypingState(false, true);
    renderChat(); renderSidebar();
    try {
      const payload = { text }; if (attachment) payload.attachment = attachment;
      const res = await api('POST', '/api/chats/' + chat.id + '/messages', payload);
      data.pending = data.pending.filter((p) => p.tempId !== tempId);
      rememberChatUsers(res.chat); data.chats.set(res.chat.id, res.chat);
      if (data.messages.has(chat.id)) mergeMessages(chat.id, [res.message]);
      if (ui.screen === 'hub' && ui.loadedChat === chat.id) { renderChat(); } else renderSidebar();
      if (activeChat() && activeChat().id === chat.id) maybeMarkRead();
      return true;
    } catch (err) {
      data.pending = data.pending.filter((p) => p.tempId !== tempId);
      if ((textOverride === undefined || textOverride === null) && ui.loadedChat === chat.id && !$('#msgInput').value.trim()) { $('#msgInput').value = text; autoGrow(); }
      if (ui.screen === 'hub') renderChat({ keepScroll: true });
      showToast({ title: 'Сообщение не отправлено', text: err.message });
      return false;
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
    if (!data.user || !['search', 'settings', 'share', 'devices', 'group', 'channel', 'community', 'communityAdd', 'communityChat', 'server', 'serverJoin', 'serverEdit', 'serverChannel', 'botBuilder'].includes(kind)) return;
    ui.pane = kind; ui.groupErr = ''; ui.paneBusy = false;
    closeCharms(); hideEmojiPanel();
    if (ui.appbar && ui.screen === 'hub') { ui.appbar = false; if (activeChat()) renderAppbar(activeChat()); }
    const pane = $('#pane');
    pane.setAttribute('aria-hidden', 'false');
    document.body.classList.add('pane-open');
    renderPane();
    if (kind === 'settings') { loadMyTags(); loadBots(); }
    setTimeout(() => {
      if (ui.pane !== kind) return;
      if (kind === 'search') { const i = $('#searchInput'); if (i) i.focus(); }
      else if (kind === 'group') { const i = $('#groupTitle'); if (i) i.focus(); }
      else if (kind === 'channel') { const i = $('#chTitle'); if (i) i.focus(); }
      else if (kind === 'community') { const i = $('#comTitle'); if (i) i.focus(); }
      else if (kind === 'communityAdd') { const i = $('#addSearch'); if (i) i.focus(); }
      else if (kind === 'communityChat') { const i = $('#comChatTitle'); if (i) i.focus(); }
      else if (kind === 'server') { const i = $('#srvTitle'); if (i) i.focus(); }
      else if (kind === 'serverJoin') { const i = $('#srvCode'); if (i) i.focus(); }
      else if (kind === 'serverEdit') { const i = $('#srvEditTitle'); if (i) i.focus(); }
      else if (kind === 'serverChannel') { const i = $('#srvChannelTitle'); if (i) i.focus(); }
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
        : ui.screen === 'servers' ? '#serversSearch'
        : ui.screen === 'serverView' ? '#serverSideHead [data-action="server-back"], #serverInput'
        : ui.screen === 'admin' ? '#adminTabs .admin-tab[aria-selected="true"]'
        : ui.screen === 'channelView' ? '#channelHead .chat-back'
        : ui.screen === 'communityView' ? '#communityHead .chat-back'
        : '#loginUsername';
      const f = document.querySelector(sel);
      if (f && f.focus) f.focus({ preventScroll: true });
    }
  }
  function renderPane() {
    const kind = ui.pane; if (!kind) return;
    const titles = { search: 'Поиск', settings: 'Настройки', share: 'Поделиться', devices: 'Устройства', group: 'Новая группа', channel: 'Новый канал', community: 'Новое сообщество', communityAdd: 'Добавить участников', communityChat: 'Новый чат', server: 'Новый сервер', serverJoin: 'Войти по коду', serverEdit: 'Изменить сервер', serverChannel: 'Новый канал сервера', botBuilder: 'Конструктор ботов' };
    const icons = { search: 'search', settings: 'gear', share: 'share', devices: 'devices', group: 'group', channel: 'broadcast', community: 'community', communityAdd: 'plus', communityChat: 'group', server: 'server', serverJoin: 'link', serverEdit: 'gear', serverChannel: 'hash', botBuilder: 'gear' };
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
    else if (kind === 'communityChat') body.innerHTML = communityChatPaneHTML();
    else if (kind === 'server') body.innerHTML = serverPaneHTML();
    else if (kind === 'serverJoin') body.innerHTML = serverJoinPaneHTML();
    else if (kind === 'serverEdit') body.innerHTML = serverEditPaneHTML();
    else if (kind === 'botBuilder') body.innerHTML = botBuilderPaneHTML();
    else body.innerHTML = serverChannelPaneHTML();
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
      (function tagSection() {
        const tOpts = data.tagOptions || { tags: [], selectedServerId: null, enabled: true };
        if (!tOpts.tags.length) {
          return '<section class="set-group" id="tagGroup"><h3>Тег сервера</h3>' +
            '<p class="set-note">Пока нет доступных тегов. Тег появляется здесь после вступления на сервер, у которого есть тег (владелец или админ сервера задаёт его в настройках сервера).</p></section>';
        }
        const selected = tOpts.tags.find((t) => t.serverId === tOpts.selectedServerId) || null;
        return '<section class="set-group" id="tagGroup"><h3>Тег сервера</h3>' +
          '<div class="toggle-row"><div class="tl"><b>Показывать тег рядом с именем</b><span>' + (selected ? 'Выбран тег «' + esc(selected.tag) + '» с сервера «' + esc(selected.title) + '»' : 'Тег не выбран') + '</span></div>' +
          switchBtn('swTag', 'toggle-tag', tOpts.enabled, 'Показывать тег рядом с именем') + '</div>' +
          '<div class="tag-options" role="radiogroup" aria-label="Тег сервера в профиле">' +
          '<button type="button" class="tag-option" data-action="tag-select" data-id="0" role="radio" aria-checked="' + (!selected ? 'true' : 'false') + '"><span class="tag-option-mark" aria-hidden="true">—</span><span class="tag-option-title">Не выбран</span></button>' +
          tOpts.tags.map((t) => '<button type="button" class="tag-option" data-action="tag-select" data-id="' + t.serverId + '" role="radio" aria-checked="' + (tOpts.selectedServerId === t.serverId ? 'true' : 'false') + '"><span class="utag" aria-hidden="true">' + esc(t.tag) + '</span><span class="tag-option-title">' + esc(t.title) + '</span></button>').join('') +
          '</div><p class="set-note">Тег показывается рядом с вашим именем в чатах, списке людей и на серверах. Выключите переключатель, чтобы скрыть тег, не удаляя выбор.</p></section>';
      })() +
      '<section class="set-group" id="privacyGroup"><h3>Приватность</h3>' +
        '<div class="toggle-row"><div class="tl"><b>Скрыть меня из «Люди»</b><span>Другие пользователи не увидят вас в списке людей. Написать вам можно по ссылке-приглашению.</span></div>' + switchBtn('swHidden', 'toggle-hidden-people', !!u.hiddenFromPeople, 'Скрыть меня из раздела Люди') + '</div>' +
        (attachmentSendingEnabled()
          ? '<p class="set-note">Фото, видео, файлы и стикеры загружаются в облако: ' + esc((data.cloud && data.cloud.label) || 'TeraBox') + '. В тестовом режиме файлы хранятся на сервере мессенджера (до ' + Math.round(((data.cloud && data.cloud.maxFileSize) || 10485760) / (1024 * 1024)) + ' МБ на файл).</p>'
          : '<p class="set-note">Отправка фото, видео, файлов и стикеров сейчас недоступна: облачное хранилище не подключено.</p>') +
      '</section>' +
      (function botsSection() {
        const b = data.bots || { directory: [], mine: [], maxBots: 10 };
        const botRow = (bot, own) => {
          const sc = bot.scenario || null;
          const enabled = !!(sc && sc.enabled && Array.isArray(sc.steps) && sc.steps.length);
          const actions = (own
            ? '<button type="button" class="btn ghost" data-action="open-bot-builder" data-id="' + bot.id + '">' + (enabled ? 'Конструктор' : 'Настроить') + '</button>' : '') +
            '<button type="button" class="btn ghost" data-action="open-bot" data-user="' + bot.userId + '">Написать</button>' +
            (own ? '<button type="button" class="btn ghost" data-action="delete-bot" data-id="' + bot.id + '">Удалить</button>' : '');
          return '<div class="toggle-row bot-row"><div class="tl"><b>' + esc(bot.name) + ' ' + botBadge({ isBot: true }) + (own ? ' <span class="bot-state ' + (enabled ? 'on' : 'off') + '">' + (enabled ? 'сценарий включён' : 'сценарий выключен') + '</span>' : '') + '</b><span>#' + esc(bot.username) + (bot.description ? ' · ' + esc(bot.description) : '') + '</span></div><div class="bot-row-actions">' + actions + '</div></div>';
        };
        let html = '<section class="set-group" id="botsGroup"><h3>Боты</h3>' +
          '<p class="set-note">Встроенный эхо-бот отвечает на сообщения и команды /start, /help. Для своих ботов доступен визуальный конструктор сценариев: сообщения с кнопками, вопросы, условия и переходы — без программирования. Bot API (getUpdates / sendMessage) тоже работает, токен показывается один раз после создания.</p>';
        if ((b.directory || []).length) html += (b.directory || []).map((x) => botRow(x, false)).join('');
        if ((b.mine || []).length) html += '<h4 class="res-head">Мои боты</h4>' + b.mine.map((x) => botRow(x, true)).join('');
        html += '<p class="set-note">Новый бот: логин из латиницы, цифр и подчёркивания (3–20 символов), другие увидят его как #логин.</p>' +
          '<div class="field"><input id="botUsername" type="text" maxlength="20" placeholder="Логин бота, например mybot" aria-label="Логин бота" autocomplete="off"></div>' +
          '<div class="field"><input id="botName" type="text" maxlength="40" placeholder="Имя бота" aria-label="Имя бота" autocomplete="off"><button type="button" class="btn" data-action="create-bot">Создать бота</button></div>' +
          '<div class="field"><input id="botDesc" type="text" maxlength="200" placeholder="Описание (необязательно)" aria-label="Описание бота" autocomplete="off"></div>' +
          '<p class="field-err" id="botErr" role="alert"></p>';
        if (ui.botToken) html += '<div class="share-preview"><b>Токен бота — сохраните, он показывается один раз</b><p style="word-break:break-all">' + esc(ui.botToken) + '</p><button type="button" class="btn" data-action="copy-bot-token">' + icon('copy') + 'Скопировать токен</button></div>';
        return html + '</section>';
      })() +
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
    else if (ui.screen === 'servers') renderServers();
    else if (ui.screen === 'serverView') renderServerView({ keepScroll: true });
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
    html += '<div class="msg' + (mine ? ' me' : '') + (first ? ' first' : '') + (m.attachment && m.attachment.kind === 'sticker' ? ' msg-sticker' : '') + '" data-mid="' + esc(String(m.id)) + '">' +
      '<div class="bubble">' + (m.attachment ? attachmentHTML(m) : '') + (m.text ? '<span class="bubble-text">' + esc(m.text) + '</span>' : '') + '</div>' +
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
    hydrateAttachments(msgs);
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
  async function sendChannelPost(attachment) {
    if (ui.channelBusy) return false;
    const inp = $('#channelInput'), btn = $('#channelSendBtn'); if (!inp) return false;
    const ch = data.channels.get(ui.channelId); if (!ch || !ch.isOwner) return false;
    const text = inp.value.replace(/\s+$/, '').trim();
    if (!text && !attachment) { updateChannelComposer(); return false; }
    if (text.length > 4000) { showToast({ title: 'Слишком длинный пост', text: 'До 4000 символов.' }); return false; }
    ui.channelBusy = true; if (btn) btn.disabled = true;
    try {
      const payload = { text }; if (attachment) payload.attachment = attachment;
      const res = await api('POST', '/api/channels/' + ch.id + '/messages', payload);
      if (res.channel) storeChannel(res.channel);
      const list = data.channelMessages.get(ch.id);
      if (Array.isArray(list)) { if (!list.some((m) => m.id === res.message.id)) list.push(res.message); }
      else data.channelMessages.set(ch.id, [res.message]);
      if (inp.value.trim() === text) { inp.value = ''; inp.style.height = 'auto'; }
      ui.channelBusy = false;
      if (ui.screen === 'channelView' && ui.channelId === ch.id) renderChannel();
      return true;
    } catch (err) {
      ui.channelBusy = false;
      showToast({ title: 'Пост не опубликован', text: err.message });
      updateChannelComposer();
      return false;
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
      '<span class="member-body"><b>' + esc(m.displayName) + (m.tag ? ' ' + tagBadge(m) : '') + (isMe ? ' (вы)' : '') + '</b><span>#' + esc(m.username) + ' · ' + (online ? 'в сети' : fmtLastSeen(m.lastSeenAt)) + '</span></span>' + role + '</div>';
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
      const upHeaders = { 'Content-Type': file.type, Accept: 'application/json' };
      if (NATIVE) { const t = authToken(); if (t) upHeaders.Authorization = 'Bearer ' + t; }
      const res = await fetch(apiUrl(avatarEndpoint(tgt.kind, tgt.id)), { method: 'POST', credentials: NATIVE ? 'omit' : 'same-origin', headers: upHeaders, body: file });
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
    const screens = ['start', 'hub', 'people', 'channels', 'channelView', 'communities', 'communityView', 'servers', 'serverView', 'admin'];
    if (!screens.includes(name)) name = 'start';
    if (name === 'admin' && !data.user.isAdmin) name = 'start';
    ui.screen = name;
    screens.forEach((n) => { const el = document.getElementById(n); if (el) el.hidden = (n !== name); });
    $('#app').hidden = false;
    closePane(); closeCharms(); hideEmojiPanel();
    ui.appbar = false; ui.confirmLeave = false;
    ui.channelAppbar = false; ui.confirmDeleteChannel = false;
    ui.communityAppbar = false; ui.confirmLeaveCommunity = false; ui.confirmDeleteCommunity = false;
    ui.confirmLeaveServer = false; ui.confirmDeleteServer = false;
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
    } else if (name === 'servers') {
      renderServers();
      loadServers(ui.serversQ);
    } else if (name === 'serverView') {
      renderServerView();
    } else if (name === 'admin') {
      renderAdmin();
      loadAdmin();
    }
  }
  async function openUserChat(userId) {
    try { await openChatWithUser(userId); }
    catch (err) { showToast({ title: 'Не удалось открыть чат', text: err.message }); }
  }
  /* ---------- Боты (настройки) ---------- */
  async function loadBots() {
    if (!data.user) return;
    try {
      const res = await api('GET', '/api/bots');
      data.bots = { directory: res.directory || [], mine: res.mine || [], maxBots: res.maxBots || 10 };
      data.bots.directory.concat(data.bots.mine).forEach((b) => upsertUser({ id: b.userId, username: b.username, displayName: b.name, isBot: true }));
      if (ui.pane === 'settings') renderPane();
    } catch (err) { /* необязательные данные */ }
  }
  async function createBot() {
    if (ui.botBusy) return;
    const username = cleanUsername(($('#botUsername') || {}).value || '');
    const name = (($('#botName') || {}).value || '').trim();
    const description = (($('#botDesc') || {}).value || '').trim();
    const errEl = $('#botErr'); if (errEl) errEl.textContent = '';
    ui.botBusy = true;
    try {
      const res = await api('POST', '/api/bots', { username, name, description });
      if (res.user) upsertUser(res.user);
      data.bots.mine = (data.bots.mine || []).concat([res.bot]);
      ui.botToken = res.token || '';
      renderPane();
      showToast({ title: 'Бот создан', text: 'Логин #' + res.bot.username + '. Токен показан в настройках — сохраните его, он показывается один раз.' });
    } catch (err) {
      if (errEl) errEl.textContent = err.message;
      showToast({ title: 'Не удалось создать бота', text: err.message });
    } finally { ui.botBusy = false; }
  }
  async function deleteBot(id) {
    try {
      await api('DELETE', '/api/bots/' + id);
      data.bots.mine = (data.bots.mine || []).filter((b) => b.id !== id);
      renderPane();
      showToast({ title: 'Бот удалён', text: 'Бот и его сообщения удалены.' });
    } catch (err) { showToast({ title: 'Не удалось удалить бота', text: err.message }); }
  }
  /* ---------- Конструктор ботов (как в amo) ---------- */
  const BOT_STEP_TITLES = { start: 'Старт', message: 'Сообщение', question: 'Вопрос', condition: 'Условие', goto: 'Переход', stop: 'Стоп' };
  const BOT_CONDITION_TITLES = { equals: 'равно', not_equals: 'не равно', contains: 'содержит', empty: 'пусто', not_empty: 'не пусто' };

  function botDefaultScenario(bot) {
    const title = (bot && bot.name) || 'бот';
    return {
      enabled: true,
      startStepId: 'start',
      steps: [
        { id: 'start', type: 'start', next: 'hello' },
        { id: 'hello', type: 'message', text: 'Привет! Я ' + title + '. Чем помочь?', buttons: [
          { text: 'Рассказать о боте', next: 'about' },
          { text: 'Оставить сообщение', next: 'ask' }
        ], next: '' },
        { id: 'about', type: 'message', text: 'Это бот Modern messenger. Его сценарий можно изменить в конструкторе.', buttons: [], next: 'stop' },
        { id: 'ask', type: 'question', text: 'Напишите коротко, что вы хотите передать:', variable: 'message', next: 'thanks' },
        { id: 'thanks', type: 'message', text: 'Спасибо! Я сохранил ваш ответ.', buttons: [], next: 'stop' },
        { id: 'stop', type: 'stop', next: '' }
      ]
    };
  }

  function openBotBuilder(id) {
    const all = (data.bots.mine || []).concat(data.bots.directory || []);
    const bot = all.find((x) => x.id === id);
    if (!bot || bot.builtin) { showToast({ title: 'Конструктор недоступен', text: 'Выберите своего бота в разделе «Мои боты».' }); return; }
    let scenario = bot.scenario;
    if (!scenario || !Array.isArray(scenario.steps) || !scenario.steps.length) scenario = botDefaultScenario(bot);
    else { try { scenario = JSON.parse(JSON.stringify(scenario)); } catch (e) { scenario = botDefaultScenario(bot); } }
    ui.botBuilder = { botId: bot.id, userId: bot.userId, name: bot.name, username: bot.username, scenario };
    openPane('botBuilder');
  }

  function botStepOptions(steps, selected, emptyLabel) {
    let html = '<option value="">' + esc(emptyLabel || '— остановить бота —') + '</option>';
    (steps || []).forEach((s) => {
      let snippet = '';
      if (s.type === 'message' || s.type === 'question') snippet = String(s.text || '').replace(/\s+/g, ' ').trim().slice(0, 32);
      const label = (BOT_STEP_TITLES[s.type] || s.type) + ' · ' + s.id + (snippet ? ' · ' + snippet : '');
      html += '<option value="' + esc(s.id) + '"' + (s.id === selected ? ' selected' : '') + '>' + esc(label) + '</option>';
    });
    return html;
  }

  function botBuilderPaneHTML() {
    const b = ui.botBuilder;
    if (!b) return '<p class="set-note">Бот не выбран.</p>';
    const sc = b.scenario || { enabled: false, steps: [] };
    const steps = sc.steps || [];
    const stepField = (step, prop, tag, extra) => {
      const value = step[prop] == null ? '' : String(step[prop]);
      if (tag === 'textarea') return '<textarea rows="2" maxlength="2000" data-bot-step="' + esc(step.id) + '" data-bot-prop="' + prop + '" aria-label="' + esc(extra || prop) + '">' + esc(value) + '</textarea>';
      if (tag === 'select') return '<select data-bot-step="' + esc(step.id) + '" data-bot-prop="' + prop + '" aria-label="' + esc(extra || prop) + '">' + botStepOptions(steps, value, extra) + '</select>';
      return '<input type="text" maxlength="' + (prop === 'variable' ? 32 : 200) + '" value="' + esc(value) + '" data-bot-step="' + esc(step.id) + '" data-bot-prop="' + prop + '" aria-label="' + esc(extra || prop) + '" autocomplete="off">';
    };
    let html = '<div class="bot-builder">' +
      '<div class="bot-builder-bar"><div class="bot-builder-title"><b>' + esc(b.name) + '</b><span>#' + esc(b.username) + '</span></div>' +
      '<button type="button" class="switch" role="switch" aria-checked="' + (sc.enabled ? 'true' : 'false') + '" data-action="bot-toggle-enabled" aria-label="Включить сценарий бота"></button></div>' +
      '<p class="set-note">Соберите цепочку как конструктор: <b>Старт → Сообщение / Вопрос / Условие → следующий шаг</b>. Сценарий работает в личном чате с ботом и запускается командой <b>/start</b> или первым сообщением. Кнопки под сообщением ведут в свою ветку.</p>' +
      '<div class="bot-builder-actions">' +
        '<button type="button" class="btn ghost" data-action="bot-builder-back">' + icon('back') + 'К ботам</button>' +
        '<button type="button" class="btn ghost" data-action="bot-test-scenario">' + icon('chat') + 'Проверить в чате</button>' +
        '<button type="button" class="btn" data-action="bot-save-scenario">' + icon('check') + 'Сохранить сценарий</button>' +
      '</div><div class="bot-steps">';

    steps.forEach((step, idx) => {
      const title = BOT_STEP_TITLES[step.type] || step.type;
      let body = '';
      if (step.type === 'start') {
        body = '<label class="bot-field-label">После запуска перейти к шагу</label><div class="field">' + stepField(step, 'next', 'select', '— выберите шаг —') + '</div>';
      } else if (step.type === 'message') {
        body = '<label class="bot-field-label">Текст сообщения</label><div class="field">' + stepField(step, 'text', 'textarea', 'Текст сообщения') + '</div>' +
          '<label class="bot-field-label">Кнопки под сообщением (до 3)</label>' +
          '<div class="bot-buttons-editor">';
        (step.buttons || []).forEach((button, bi) => {
          body += '<div class="bot-btn-row">' +
            '<input type="text" maxlength="60" placeholder="Текст кнопки" aria-label="Текст кнопки" data-bot-step="' + esc(step.id) + '" data-bot-button="' + bi + '" data-bot-prop="text" value="' + esc(button.text || '') + '" autocomplete="off">' +
            '<select aria-label="Куда ведёт кнопка" data-bot-step="' + esc(step.id) + '" data-bot-button="' + bi + '" data-bot-prop="next">' + botStepOptions(steps, button.next || '', '— остановить бота —') + '</select>' +
            '<button type="button" class="btn ghost" data-action="bot-del-button" data-step="' + esc(step.id) + '" data-index="' + bi + '">Убрать</button></div>';
        });
        if ((step.buttons || []).length < 3) body += '<button type="button" class="btn ghost" data-action="bot-add-button" data-step="' + esc(step.id) + '">' + icon('plus') + 'Добавить кнопку</button>';
        body += '</div>';
        if (!(step.buttons || []).length) body += '<label class="bot-field-label">Следующий шаг</label><div class="field">' + stepField(step, 'next', 'select') + '</div>';
      } else if (step.type === 'question') {
        body = '<label class="bot-field-label">Текст вопроса</label><div class="field">' + stepField(step, 'text', 'textarea', 'Текст вопроса') + '</div>' +
          '<label class="bot-field-label">Куда сохранить ответ (переменная)</label><div class="field">' + stepField(step, 'variable', 'input', 'Имя переменной') + '</div>' +
          '<label class="bot-field-label">После ответа перейти к шагу</label><div class="field">' + stepField(step, 'next', 'select') + '</div>';
      } else if (step.type === 'condition') {
        const ops = Object.keys(BOT_CONDITION_TITLES).map((op) => '<option value="' + op + '"' + (step.operator === op ? ' selected' : '') + '>' + BOT_CONDITION_TITLES[op] + '</option>').join('');
        body = '<div class="bot-condition-row"><div><label class="bot-field-label">Переменная</label><div class="field">' + stepField(step, 'variable', 'input', 'Имя переменной') + '</div></div>' +
          '<div><label class="bot-field-label">Условие</label><div class="field"><select data-bot-step="' + esc(step.id) + '" data-bot-prop="operator" aria-label="Условие">' + ops + '</select></div></div>' +
          '<div><label class="bot-field-label">Значение</label><div class="field">' + stepField(step, 'value', 'input', 'Значение') + '</div></div></div>' +
          '<label class="bot-field-label">Если условие выполнено — перейти к</label><div class="field">' + stepField(step, 'yes', 'select') + '</div>' +
          '<label class="bot-field-label">Если не выполнено — перейти к</label><div class="field">' + stepField(step, 'no', 'select') + '</div>';
      } else if (step.type === 'goto') {
        body = '<label class="bot-field-label">Перейти к шагу</label><div class="field">' + stepField(step, 'next', 'select') + '</div>';
      } else if (step.type === 'stop') {
        body = '<p class="set-note">Диалог завершится, сохранённое состояние пользователя сбросится.</p>';
      }
      html += '<details class="bot-step" ' + (idx === 0 ? 'open' : '') + '><summary><span class="bot-step-type type-' + esc(step.type) + '">' + esc(title) + '</span><span class="bot-step-id">' + esc(step.id) + '</span>' +
        (step.type === 'start' ? '' : '<button type="button" class="btn ghost bot-step-del" data-action="bot-del-step" data-step="' + esc(step.id) + '">Удалить</button>') +
        '</summary><div class="bot-step-body">' + body + '</div></details>';
    });
    html += '</div>' +
      '<div class="bot-add-row"><span class="bot-field-label">Добавить шаг:</span>' +
        '<button type="button" class="btn ghost" data-action="bot-add-step" data-type="message">Сообщение</button>' +
        '<button type="button" class="btn ghost" data-action="bot-add-step" data-type="question">Вопрос</button>' +
        '<button type="button" class="btn ghost" data-action="bot-add-step" data-type="condition">Условие</button>' +
        '<button type="button" class="btn ghost" data-action="bot-add-step" data-type="goto">Переход</button>' +
        '<button type="button" class="btn ghost" data-action="bot-add-step" data-type="stop">Стоп</button>' +
      '</div><p class="field-err" id="botBuilderErr" role="alert"></p></div>';
    return html;
  }

  function botNextId(scenario) {
    const ids = new Set((scenario.steps || []).map((s) => s.id));
    let n = 1;
    while (ids.has('step' + n)) n++;
    return 'step' + n;
  }

  function botAddStep(type) {
    const b = ui.botBuilder; if (!b) return;
    const sc = b.scenario; sc.steps = sc.steps || [];
    const id = botNextId(sc);
    const step = { id, type };
    if (type === 'message') { step.text = 'Новое сообщение'; step.buttons = []; step.next = ''; }
    else if (type === 'question') { step.text = 'Введите ответ:'; step.variable = 'answer'; step.next = ''; }
    else if (type === 'condition') { step.variable = 'answer'; step.operator = 'equals'; step.value = ''; step.yes = ''; step.no = ''; }
    else if (type === 'goto') { step.next = ''; }
    else step.type = 'stop';
    const stopIdx = sc.steps.findIndex((s) => s.type === 'stop');
    if (stopIdx >= 0) sc.steps.splice(stopIdx, 0, step); else sc.steps.push(step);
    renderPane();
    const cards = $$('.bot-step', $('#paneBody')); const last = cards[cards.length - 1]; if (last) { last.open = true; last.scrollIntoView({ block: 'nearest' }); }
  }

  function botDeleteStep(stepId) {
    const b = ui.botBuilder; if (!b || !stepId) return;
    const sc = b.scenario;
    sc.steps = (sc.steps || []).filter((s) => s.id !== stepId);
    const fix = (v) => (v === stepId ? '' : v);
    sc.steps.forEach((s) => {
      if (s.next === stepId) s.next = '';
      if (s.yes === stepId) s.yes = '';
      if (s.no === stepId) s.no = '';
      (s.buttons || []).forEach((btn) => { if (btn.next === stepId) btn.next = ''; });
    });
    if (sc.startStepId === stepId) { const st = sc.steps.find((s) => s.type === 'start') || sc.steps[0]; sc.startStepId = st ? st.id : ''; }
    renderPane();
  }

  function botAddButton(stepId) {
    const sc = ui.botBuilder && ui.botBuilder.scenario; if (!sc) return;
    const step = (sc.steps || []).find((s) => s.id === stepId); if (!step) return;
    step.buttons = step.buttons || [];
    if (step.buttons.length >= 3) return;
    step.buttons.push({ text: 'Кнопка ' + (step.buttons.length + 1), next: '' });
    renderPane();
  }

  function botDeleteButton(stepId, index) {
    const sc = ui.botBuilder && ui.botBuilder.scenario; if (!sc) return;
    const step = (sc.steps || []).find((s) => s.id === stepId); if (!step || !Array.isArray(step.buttons)) return;
    step.buttons.splice(index, 1);
    renderPane();
  }

  function updateBotBuilderField(t) {
    const b = ui.botBuilder; if (!b || !b.scenario) return;
    const step = (b.scenario.steps || []).find((s) => s.id === t.dataset.botStep); if (!step) return;
    const prop = t.dataset.botProp;
    if (!prop) return;
    if (t.dataset.botButton !== undefined) {
      const bi = Number(t.dataset.botButton);
      step.buttons = step.buttons || [];
      if (step.buttons[bi]) {
        if (prop === 'text') step.buttons[bi].text = t.value;
        else if (prop === 'next') step.buttons[bi].next = t.value;
      }
    } else if (prop === 'text') {
      step.text = t.value;
    } else if (prop === 'operator') {
      step.operator = t.value;
    } else if (prop === 'next' || prop === 'yes' || prop === 'no') {
      step[prop] = t.value;
    } else if (prop === 'variable' || prop === 'value') {
      step[prop] = t.value;
    }
  }

  async function saveBotScenario(openChatAfter) {
    const b = ui.botBuilder; if (!b) return;
    const errEl = $('#botBuilderErr'); if (errEl) errEl.textContent = '';
    try {
      const res = await api('PUT', '/api/bots/' + b.botId + '/scenario', { scenario: b.scenario });
      if (res.bot) {
        b.scenario = res.bot.scenario || b.scenario;
        const idx = (data.bots.mine || []).findIndex((x) => x.id === b.botId);
        if (idx >= 0) data.bots.mine[idx] = Object.assign({}, data.bots.mine[idx], res.bot);
      }
      showToast({ title: 'Сценарий сохранён', text: 'Бот готов отвечать в личном чате.' });
      if (openChatAfter) { const uid = b.userId; closePane(); openUserChat(uid); }
      else if (ui.pane === 'botBuilder') renderPane();
    } catch (err) {
      if (errEl) errEl.textContent = err.message || 'Не удалось сохранить сценарий.';
      showToast({ title: 'Не удалось сохранить сценарий', text: err.message || 'Проверьте шаги и попробуйте снова.' });
    }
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

  /* ================= Серверы (как в Discord) ================= */
  function setServerMembers(id, members) {
    if (!Array.isArray(members)) return;
    data.serverMembers.set(id, members);
    const sv = data.servers.get(id); if (sv) sv.members = members;
  }
  async function loadServers(query) {
    if (!data.user) return;
    const seq = ++ui.serversSeq;
    try {
      const res = await api('GET', '/api/servers' + (query ? '?q=' + encodeURIComponent(query) : ''));
      if (seq !== ui.serversSeq) return;
      const items = res.servers || [];
      if (!query) {
        ui.serversTotal = res.total || 0;
        ui.serverItems = items;
        const prevMembers = new Map();
        data.servers.forEach((sv) => { if (sv.members) prevMembers.set(sv.id, sv.members); });
        data.servers = new Map();
        items.forEach((sv) => { storeServer(sv); if (prevMembers.has(sv.id)) data.servers.get(sv.id).members = prevMembers.get(sv.id); });
        refreshCatalogViews();
      } else {
        ui.serverItems = items;
        items.forEach((sv) => storeServer(sv));
        if (ui.screen === 'servers') renderServers();
      }
    } catch (err) {
      if (seq !== ui.serversSeq) return;
      showToast({ title: 'Не удалось загрузить серверы', text: err.message });
    }
  }
  function renderServers() {
    const count = $('#serversCount');
    if (count) count.textContent = ui.serversTotal ? ('Всего серверов: ' + ui.serversTotal) : '';
    const list = $('#serversList'), empty = $('#serversEmpty'); if (!list || !empty) return;
    const keep = focusSelectorFor(document.activeElement, list);
    const items = ui.serverItems || Array.from(data.servers.values());
    list.innerHTML = items.map(serverCatalogHTML).join('');
    if (!items.length) {
      empty.hidden = false;
      empty.innerHTML = ui.serversQ
        ? '<h2>Серверы не найдены</h2><p>По запросу «' + esc(ui.serversQ) + '» ничего нет. Измените запрос.</p>'
        : '<h2>Серверов пока нет</h2><p>Создайте первый сервер — внутри уже будет канал #общий, а друзей можно пригласить ссылкой или кодом.</p><button type="button" class="btn" data-action="open-create-server-pane">' + icon('server') + 'Создать сервер</button>';
    } else { empty.hidden = true; empty.innerHTML = ''; }
    if (keep) { const el = list.querySelector(keep); if (el) el.focus({ preventScroll: true }); }
  }
  function serverCatalogHTML(sv) {
    const color = sv.color || '#647687', title = serverTitle(sv);
    const members = sv.membersCount || 0, chans = sv.channelsCount || 0;
    const action = sv.isMember
      ? '<button type="button" class="btn ghost catalog-action" data-action="open-server" data-id="' + sv.id + '" aria-label="Открыть сервер ' + esc(title) + '">Открыть</button>'
      : '<button type="button" class="btn catalog-action" data-action="server-join" data-id="' + sv.id + '" aria-label="Вступить на сервер ' + esc(title) + '">Вступить</button>';
    const role = sv.myRole === 'owner' ? 'владелец' : sv.myRole === 'admin' ? 'админ' : sv.myRole === 'member' ? 'участник' : '';
    return '<div class="catalog-item"><button type="button" class="catalog-main" data-action="open-server" data-id="' + sv.id + '" aria-label="Открыть сервер ' + esc(title) + '">' +
      '<span class="r-ava" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar(serverEntity(sv)) + '</span>' +
      '<span class="r-body"><span class="r-top"><span class="r-name">' + esc(title) + (sv.tag ? ' ' + serverTagBadge(sv) : '') + '</span><span class="r-time">' + (sv.unread ? sv.unread + ' ' + plural(sv.unread, 'новый', 'новых', 'новых') : '') + '</span></span>' +
      '<span class="r-text">' + esc(sv.description || 'Описание пока не добавлено') + '</span>' +
      '<span class="r-kind">' + members + ' ' + plural(members, 'участник', 'участника', 'участников') + ' · ' + chans + ' ' + plural(chans, 'канал', 'канала', 'каналов') + (role ? ' · ваша роль: ' + role : '') + '</span></span></button>' + action + '</div>';
  }
  function extractInviteCode(raw) {
    let v = String(raw || '').trim();
    const m = v.match(/\/invite\/([A-Za-z0-9_-]{4,64})/);
    if (m) v = m[1];
    return v.replace(/^#+\s*/, '');
  }
  async function joinServerByCode(rawCode) {
    const code = extractInviteCode(rawCode);
    if (!code) { showToast({ title: 'Введите код', text: 'Например, AbCdEf12 или ссылку-приглашение.' }); return null; }
    const res = await api('POST', '/api/servers/join', { code });
    const sv = storeServer(res.server);
    if (res.server.members) setServerMembers(sv.id, res.server.members);
    await loadServers('').catch(() => {});
    ui.svCode = ''; ui.paneBusy = false;
    if (ui.pane === 'serverJoin') closePane();
    ui.serverChannelId = null;
    await openServer(sv.id);
    loadMyTags();
    showToast({ title: res.added ? 'Вы вступили на сервер' : 'Вы уже на этом сервере', text: '«' + serverTitle(sv) + '»' });
    return sv;
  }
  async function joinServerById(id) {
    try {
      const res = await api('POST', '/api/servers/' + id + '/join', {});
      const sv = storeServer(res.server);
      if (res.server.members) setServerMembers(sv.id, res.server.members);
      if (ui.screen === 'serverView' && ui.serverId === id) { ui.serverChannelId = null; await openServer(id); }
      else if (ui.screen === 'servers') { await loadServers(ui.serversQ).catch(() => {}); renderServers(); }
      else refreshCatalogViews();
      loadMyTags();
      showToast({ title: 'Вы вступили на сервер', text: '«' + serverTitle(sv) + '»' });
    } catch (err) { showToast({ title: 'Не удалось вступить на сервер', text: err.message }); }
  }

  async function openServer(id, channelId) {
    hideEmojiPanel(); closePane(); closeCharms();
    if (!data.servers.has(id)) {
      try { const res = await api('GET', '/api/servers/' + id); storeServer(res.server); if (res.server.members) setServerMembers(id, res.server.members); }
      catch (err) { showToast({ title: 'Не удалось открыть сервер', text: err.message }); return; }
    }
    ui.serverId = id; ui.confirmLeaveServer = false; ui.confirmDeleteServer = false;
    const token = (ui.serverOpenToken = (ui.serverOpenToken || 0) + 1);
    showScreen('serverView');
    try {
      const res = await api('GET', '/api/servers/' + id);
      if (ui.serverOpenToken !== token || ui.screen !== 'serverView' || ui.serverId !== id) return;
      const sv = storeServer(res.server);
      if (res.server.members) setServerMembers(id, res.server.members);
      if (!sv.isMember) { renderServerView(); return; }
      const hasCurrent = ui.serverChannelId && (sv.channels || []).some((c) => c.id === ui.serverChannelId);
      const target = channelId || (hasCurrent ? ui.serverChannelId : (sv.channels && sv.channels[0] && sv.channels[0].id));
      if (target) await openServerChannel(target); else renderServerView();
    } catch (err) {
      if (ui.serverOpenToken !== token) return;
      showToast({ title: 'Не удалось открыть сервер', text: err.message });
    }
  }
  async function openServerChannel(channelId) {
    const sv = data.servers.get(ui.serverId); if (!sv) return;
    const ch = (sv.channels || []).find((c) => c.id === channelId); if (!ch) return;
    ui.serverChannelId = ch.id;
    renderServerView();
    if (!data.serverMessages.has(ch.id)) {
      try {
        const res = await api('GET', '/api/servers/channels/' + ch.id + '/messages?limit=50');
        data.serverMessages.set(ch.id, res.messages.slice());
        data.serverHasMore.set(ch.id, !!res.hasMore);
      } catch (err) {
        data.serverMessages.set(ch.id, []);
        showToast({ title: 'Не удалось загрузить сообщения канала', text: err.message });
      }
    }
    if (ui.screen === 'serverView' && ui.serverChannelId === ch.id) { renderServerView(); maybeMarkServerChannelRead(); }
  }
  function renderServerChannels(sv) {
    const box = $('#serverChannels'); if (!box) return;
    const chans = sv.channels || [];
    box.innerHTML = '<div class="sv-ch-label">Текстовые каналы</div>' + chans.map((ch) => {
      const active = ui.screen === 'serverView' && ui.serverChannelId === ch.id;
      return '<button type="button" class="sv-channel' + (active ? ' active' : '') + '" data-action="server-open-channel" data-id="' + ch.id + '"' + (active ? ' aria-current="true"' : '') + ' aria-label="Канал ' + esc(ch.title) + (ch.unread ? ', непрочитанных: ' + ch.unread : '') + '">' +
        '<span class="sv-ch-hash" aria-hidden="true">#</span><span class="sv-ch-name">' + esc(ch.title) + '</span>' + (ch.unread ? '<span class="sv-ch-badge">' + (ch.unread > 99 ? '99+' : ch.unread) + '</span>' : '') + '</button>';
    }).join('');
  }
  function renderServerSide(sv) {
    const head = $('#serverSideHead'); if (!head) return;
    if (!sv) { head.innerHTML = ''; const c = $('#serverChannels'); if (c) c.innerHTML = ''; const f = $('#serverSideFoot'); if (f) f.innerHTML = ''; return; }
    const color = sv.color || '#647687';
    const role = sv.myRole === 'owner' ? 'владелец' : sv.myRole === 'admin' ? 'админ' : sv.myRole === 'member' ? 'участник' : '';
    head.innerHTML = '<button type="button" class="icon-btn" data-action="server-back" aria-label="К списку серверов">' + icon('back') + '</button>' +
      '<span class="sv-logo" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar(serverEntity(sv)) + '</span>' +
      '<div class="sv-meta"><h2>' + esc(serverTitle(sv)) + (sv.tag ? ' ' + serverTagBadge(sv) : '') + '</h2><p>' + esc((sv.membersCount || 0) + ' ' + plural(sv.membersCount || 0, 'участник', 'участника', 'участников') + (role ? ' · ' + role : '')) + '</p></div>';
    renderServerChannels(sv);
    let foot = '';
    if (sv.isMember) {
      foot += '<button type="button" class="sv-foot-btn" data-action="server-toggle-members" aria-label="Участники сервера">' + icon('people') + '<span>Участники</span></button>';
      foot += '<button type="button" class="sv-foot-btn" data-action="server-copy-invite" aria-label="Скопировать ссылку-приглашение">' + icon('link') + '<span>Пригласить</span></button>';
      if (sv.canManage) {
        foot += '<button type="button" class="sv-foot-btn" data-action="server-channel-new-open" aria-label="Создать канал">' + icon('plus') + '<span>Канал</span></button>';
        foot += '<button type="button" class="sv-foot-btn" data-action="server-edit-open" aria-label="Изменить сервер">' + icon('gear') + '<span>Изменить</span></button>';
      }
    }
    const f = $('#serverSideFoot'); if (f) f.innerHTML = foot;
  }

  function serverMsgHTML(sv, m, prevKey, prevTs, prevDay) {
    let html = '';
    const t = tsOf(m.createdAt), dk = dayKey(t);
    if (dk !== prevDay.value) { html += '<div class="day"><span>' + fmtDay(t) + '</span></div>'; prevDay.value = dk; prevKey.value = null; }
    const mine = data.user && m.senderId === data.user.id;
    const key = mine ? 'me' : String(m.senderId);
    const first = prevKey.value === null || prevKey.value !== key || (t - prevTs.value) > 5 * 60000;
    const author = !mine ? '<span class="bubble-author">' + esc(m.sender ? m.sender.displayName : 'Участник') + (m.sender ? ' ' + tagBadge(m.sender) : '') + '</span>' : '';
    html += '<div class="msg' + (mine ? ' me' : '') + (first ? ' first' : '') + (m.attachment && m.attachment.kind === 'sticker' ? ' msg-sticker' : '') + '" data-mid="' + esc(String(m.id)) + '">' +
      '<div class="bubble">' + author + (m.attachment ? attachmentHTML(m) : '') + (m.text ? '<span class="bubble-text">' + esc(m.text) + '</span>' : '') + '</div>' +
      '<span class="msg-meta">' + fmtTime(t) + '</span></div>';
    prevKey.value = key; prevTs.value = t;
    return html;
  }
  function renderServerView(opts) {
    opts = opts || {};
    const sv = data.servers.get(ui.serverId);
    renderServerSide(sv);
    const mem = $('#serverMembers');
    const head = $('#serverChannelHead'), msgs = $('#serverMsgs'), comp = $('#serverComposer');
    if (!head || !msgs || !comp) return;
    if (!sv) { head.innerHTML = ''; msgs.innerHTML = ''; comp.hidden = true; if (mem) mem.hidden = true; return; }
    if (mem) { mem.hidden = !(ui.serverMembersOpen && sv.isMember); if (!mem.hidden) renderServerMembers(); }
    if (!sv.isMember) {
      if (mem) mem.hidden = true;
      comp.hidden = true;
      head.innerHTML = '<span class="chat-avatar" style="background:' + (sv.color || '#647687') + ';color:' + inkFor(sv.color || '#647687') + '" aria-hidden="true">' + entityAvatar(serverEntity(sv)) + '</span>' +
        '<div class="chat-meta"><h2>' + esc(serverTitle(sv)) + '</h2><p><span>' + esc((sv.membersCount || 0) + ' ' + plural(sv.membersCount || 0, 'участник', 'участника', 'участников') + ' · ' + (sv.channelsCount || 0) + ' ' + plural(sv.channelsCount || 0, 'канал', 'канала', 'каналов')) + '</span></p></div>';
      msgs.innerHTML = '<div class="msgs-inner"><div class="msgs-empty"><h3>' + esc(serverTitle(sv)) + '</h3><p>' + esc(sv.description || 'Описание пока не добавлено.') + '</p>' +
        '<button type="button" class="btn" data-action="server-join" data-id="' + sv.id + '">' + icon('server') + 'Вступить на сервер</button></div></div>';
      return;
    }
    const ch = (sv.channels || []).find((c) => c.id === ui.serverChannelId) || null;
    if (!ch) {
      head.innerHTML = '<div class="chat-meta"><h2>' + esc(serverTitle(sv)) + '</h2><p><span>Выберите канал слева</span></p></div>';
      msgs.innerHTML = '<div class="msgs-inner"><div class="msgs-empty"><h3>Каналов пока нет</h3><p>' + (sv.canManage ? 'Создайте первый канал кнопкой «Канал» в левой колонке.' : 'Владелец сервера скоро добавит каналы.') + '</p></div></div>';
      comp.hidden = true; return;
    }
    const keepHead = focusSelectorFor(document.activeElement, head);
    const isOwnerOrAdmin = !!(sv.isOwner || (data.user && data.user.isAdmin));
    const danger = isOwnerOrAdmin
      ? '<button type="button" class="icon-btn ab-danger' + (ui.confirmDeleteServer ? ' armed' : '') + '" data-action="server-delete" aria-label="' + (ui.confirmDeleteServer ? 'Нажмите ещё раз, чтобы удалить сервер' : 'Удалить сервер') + '" title="Удалить сервер">' + icon('close') + '</button>'
      : '<button type="button" class="icon-btn ab-danger' + (ui.confirmLeaveServer ? ' armed' : '') + '" data-action="server-leave" aria-label="' + (ui.confirmLeaveServer ? 'Нажмите ещё раз, чтобы покинуть сервер' : 'Покинуть сервер') + '" title="Покинуть сервер">' + icon('leave') + '</button>';
    head.innerHTML = '<span class="sv-ch-mark big" aria-hidden="true">#</span>' +
      '<div class="chat-meta"><h2>' + esc(ch.title) + '</h2><p><span>' + esc(ch.description || (serverTitle(sv) + ' · ' + (sv.membersCount || 0) + ' ' + plural(sv.membersCount || 0, 'участник', 'участника', 'участников'))) + '</span></p></div>' +
      '<div class="chat-actions"><button type="button" class="icon-btn" data-action="server-toggle-members" aria-label="Участники сервера" title="Участники">' + icon('people') + '</button>' +
      '<button type="button" class="icon-btn" data-action="server-copy-invite" aria-label="Скопировать ссылку-приглашение" title="Пригласить">' + icon('link') + '</button>' + danger + '</div>';
    if (keepHead) { const el = head.querySelector(keepHead); if (el) el.focus({ preventScroll: true }); }
    const prevTop = msgs.scrollTop, prevH = msgs.scrollHeight, prevClient = msgs.clientHeight;
    const nearBottom = prevH - prevTop - prevClient < 100;
    const list = data.serverMessages.get(ch.id);
    let html = '<div class="msgs-inner">';
    if (!Array.isArray(list)) {
      html += '<div class="msgs-loading">Загружаем сообщения…</div></div>';
      msgs.innerHTML = html; comp.hidden = false; updateServerComposer(); return;
    }
    if (data.serverHasMore.get(ch.id)) html += '<button type="button" class="load-more" data-action="load-older-server"' + (ui.loadingOlderServer ? ' disabled' : '') + '>' + (ui.loadingOlderServer ? 'Загружаем…' : 'Показать более ранние сообщения') + '</button>';
    const prevKey = { value: null }, prevTs = { value: 0 }, prevDay = { value: null };
    list.forEach((m) => { html += serverMsgHTML(sv, m, prevKey, prevTs, prevDay); });
    if (!list.length) html += '<div class="msgs-empty"><h3>#' + esc(ch.title) + '</h3><p>В этом канале пока тихо. Напишите первое сообщение — участники сервера увидят его сразу.</p></div>';
    html += '</div>';
    msgs.innerHTML = html;
    hydrateAttachments(msgs);
    comp.hidden = false;
    updateServerComposer();
    if (opts.preserveScroll) msgs.scrollTop = Math.max(0, prevTop + (msgs.scrollHeight - prevH));
    else if (opts.keepScroll && !nearBottom) msgs.scrollTop = prevTop;
    else msgs.scrollTop = msgs.scrollHeight;
  }
  function updateServerComposer() {
    const inp = $('#serverInput'), btn = $('#serverSendBtn'); if (!inp || !btn) return;
    const sv = data.servers.get(ui.serverId);
    const ch = sv && (sv.channels || []).find((c) => c.id === ui.serverChannelId);
    btn.disabled = !sv || !sv.isMember || !ch || !inp.value.trim() || ui.serverBusy;
    if (ch) inp.placeholder = 'Сообщение в #' + ch.title; else inp.placeholder = 'Выберите канал';
  }
  function autoGrowServer() {
    const inp = $('#serverInput'); if (!inp) return;
    inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 132) + 'px';
    updateServerComposer();
  }
  async function sendServerMessage(attachment) {
    if (ui.serverBusy) return false;
    const sv = data.servers.get(ui.serverId);
    const ch = sv && (sv.channels || []).find((c) => c.id === ui.serverChannelId);
    if (!sv || !ch || !sv.isMember) return false;
    const inp = $('#serverInput'); if (!inp) return false;
    const text = inp.value.replace(/\s+$/, '').trim();
    if (!text && !attachment) { updateServerComposer(); return false; }
    if (text.length > 4000) { showToast({ title: 'Слишком длинное сообщение', text: 'До 4000 символов.' }); return false; }
    ui.serverBusy = true; updateServerComposer();
    try {
      const payload = { text }; if (attachment) payload.attachment = attachment;
      const res = await api('POST', '/api/servers/channels/' + ch.id + '/messages', payload);
      const list = data.serverMessages.get(ch.id);
      if (Array.isArray(list)) { if (!list.some((m) => m.id === res.message.id)) list.push(res.message); }
      else data.serverMessages.set(ch.id, [res.message]);
      if (inp.value.trim() === text) { inp.value = ''; inp.style.height = 'auto'; }
      ui.serverBusy = false;
      if (ui.screen === 'serverView' && ui.serverChannelId === ch.id) renderServerView();
      return true;
    } catch (err) {
      ui.serverBusy = false; updateServerComposer();
      showToast({ title: 'Сообщение не отправлено', text: err.message });
      return false;
    }
  }
  function maybeMarkServerChannelRead() {
    if (ui.screen !== 'serverView' || document.hidden) return;
    const sv = data.servers.get(ui.serverId); if (!sv || !sv.isMember) return;
    const ch = (sv.channels || []).find((c) => c.id === ui.serverChannelId); if (!ch) return;
    const list = data.serverMessages.get(ch.id) || [];
    const maxId = list.reduce((mx, m) => Math.max(mx, m.id > 0 ? m.id : 0), 0);
    if ((ch.unread || 0) > 0 || (maxId && maxId > (ch.lastReadMessageId || 0))) {
      ch.unread = 0;
      if (maxId > (ch.lastReadMessageId || 0)) ch.lastReadMessageId = maxId;
      renderServerSide(sv);
      api('POST', '/api/servers/channels/' + ch.id + '/read', maxId ? { messageId: maxId } : {})
        .then((res) => { if (res && res.server) storeServer(res.server); })
        .catch(() => {});
    }
  }
  async function loadOlderServerMessages() {
    const sv = data.servers.get(ui.serverId);
    const ch = sv && (sv.channels || []).find((c) => c.id === ui.serverChannelId);
    if (!ch || ui.loadingOlderServer) return;
    const list = data.serverMessages.get(ch.id) || [];
    const minId = list.filter((m) => m.id > 0).reduce((mn, m) => Math.min(mn, m.id), Infinity);
    if (!Number.isFinite(minId)) return;
    ui.loadingOlderServer = true; renderServerView({ keepScroll: true });
    try {
      const res = await api('GET', '/api/servers/channels/' + ch.id + '/messages?before=' + minId + '&limit=50');
      if (ui.screen === 'serverView' && ui.serverChannelId === ch.id) {
        if (res.messages.length) data.serverMessages.set(ch.id, res.messages.concat(data.serverMessages.get(ch.id) || []));
        data.serverHasMore.set(ch.id, !!res.hasMore);
      }
    } catch (err) { showToast({ title: 'Не удалось загрузить сообщения', text: err.message }); }
    finally { ui.loadingOlderServer = false; if (ui.screen === 'serverView' && ui.serverChannelId === ch.id) renderServerView({ preserveScroll: true }); }
  }
  function renderServerMembers() {
    const box = $('#serverMembers'); const sv = data.servers.get(ui.serverId); if (!box || !sv) return;
    const members = data.serverMembers.get(sv.id) || sv.members || [];
    const me = data.user;
    const ownerOrAdmin = !!me && (sv.isOwner || me.isAdmin);
    const canKick = sv.canManage;
    let html = '<header class="sv-mem-head"><b>Участники · ' + (members.length || sv.membersCount || 0) + '</b><button type="button" class="icon-btn" data-action="server-toggle-members" aria-label="Скрыть участников">' + icon('close') + '</button></header><div class="sv-mem-list">';
    if (!members.length) html += '<p class="community-note">Список участников загружается…</p>';
    members.forEach((m) => {
      const role = m.role === 'owner' ? '<span class="member-role owner">владелец</span>' : (m.role === 'admin' ? '<span class="member-role">админ</span>' : '');
      const online = uiOnline(m.id, m.online);
      const isMe = me && m.id === me.id;
      let acts = '';
      if (m.role !== 'owner' && !isMe) {
        if (ownerOrAdmin) acts += '<button type="button" class="sv-mem-act" data-action="server-member-role" data-id="' + m.id + '" data-role="' + (m.role === 'admin' ? 'member' : 'admin') + '" aria-label="' + (m.role === 'admin' ? 'Снять админа с ' : 'Назначить админом ') + esc(m.displayName) + '" title="' + (m.role === 'admin' ? 'Снять админа' : 'Назначить админом') + '">' + icon(m.role === 'admin' ? 'close' : 'shield') + '</button>';
        if (canKick && (m.role !== 'admin' || sv.isOwner || (me && me.isAdmin))) acts += '<button type="button" class="sv-mem-act danger" data-action="server-member-kick" data-id="' + m.id + '" aria-label="Исключить ' + esc(m.displayName) + '" title="Исключить">' + icon('leave') + '</button>';
      }
      html += '<div class="member-row"><span class="member-ava" style="background:' + (m.color || '#647687') + ';color:' + inkFor(m.color || '#647687') + '" aria-hidden="true">' + entityAvatar(m) + '</span>' +
        '<span class="member-body"><b>' + esc(m.displayName) + (m.tag ? ' ' + tagBadge(m) : '') + (isMe ? ' (вы)' : '') + '</b><span>#' + esc(m.username) + ' · ' + (online ? 'в сети' : fmtLastSeen(m.lastSeenAt)) + '</span></span>' + role + acts + '</div>';
    });
    html += '</div>';
    box.innerHTML = html;
  }

  function serverPaneHTML() {
    const color = ui.svColor || CH_COLORS[0];
    return '<p class="set-note">Сервер — пространство с текстовыми каналами, как в Discord. Вы становитесь владельцем: создаёте каналы, приглашаете людей по ссылке и назначаете администраторов.</p>' +
      '<label class="set-note" for="srvTitle">Название сервера</label>' +
      '<div class="field"><input id="srvTitle" type="text" maxlength="60" placeholder="например, Друзья" aria-label="Название сервера" aria-describedby="srvErr" value="' + esc(ui.svTitle || '') + '"></div>' +
      '<label class="set-note" for="srvDesc">Описание (необязательно)</label>' +
      '<div class="field"><input id="srvDesc" type="text" maxlength="300" placeholder="О чём сервер" aria-label="Описание сервера" value="' + esc(ui.svDesc || '') + '"></div>' +
      '<label class="set-note" for="srvTag">Тег сервера (необязательно)</label>' +
      '<div class="field"><input id="srvTag" type="text" maxlength="8" placeholder="например, DRU" aria-label="Тег сервера: до 8 символов" aria-describedby="srvErr" value="' + esc(ui.svTag || '') + '"></div>' +
      '<p class="set-note">Короткий тег (1–8 букв, цифр или «_») участники смогут выбрать в настройках профиля и показывать рядом со своим именем.</p>' +
      '<p class="field-err" id="srvErr" role="alert"></p>' +
      '<div class="set-note">Цвет сервера</div>' + colorSwatches('set-srv-color', color) +
      '<button type="button" class="btn" data-action="create-server" id="createServerBtn"' + (ui.paneBusy ? ' disabled' : '') + '>' + icon('server') + (ui.paneBusy ? 'Создаём…' : 'Создать сервер') + '</button>';
  }
  function serverJoinPaneHTML() {
    return '<p class="set-note">Вставьте код-приглашение или ссылку вида /invite/КОД — сервер откроется, и вы сразу станете его участником.</p>' +
      '<label class="set-note" for="srvCode">Код или ссылка</label>' +
      '<div class="field"><input id="srvCode" type="text" maxlength="120" placeholder="например, AbCdEf12" aria-label="Код или ссылка-приглашение" aria-describedby="srvJoinErr" value="' + esc(ui.svCode || '') + '"></div>' +
      '<p class="field-err" id="srvJoinErr" role="alert"></p>' +
      '<button type="button" class="btn" data-action="join-server-by-code" id="joinServerBtn"' + (ui.paneBusy ? ' disabled' : '') + '>' + icon('link') + (ui.paneBusy ? 'Входим…' : 'Войти на сервер') + '</button>';
  }
  function serverEditPaneHTML() {
    const sv = data.servers.get(ui.serverId);
    if (!sv) return '<p class="set-note">Сервер не найден.</p>';
    const color = ui.svEditColor || sv.color || CH_COLORS[0];
    return '<p class="set-note">Изменение сервера «' + esc(serverTitle(sv)) + '». Доступно владельцу и администраторам сервера.</p>' +
      '<label class="set-note" for="srvEditTitle">Название сервера</label>' +
      '<div class="field"><input id="srvEditTitle" type="text" maxlength="60" aria-label="Название сервера" aria-describedby="srvEditErr" value="' + esc(ui.svEditTitle) + '"></div>' +
      '<label class="set-note" for="srvEditDesc">Описание (необязательно)</label>' +
      '<div class="field"><input id="srvEditDesc" type="text" maxlength="300" aria-label="Описание сервера" value="' + esc(ui.svEditDesc) + '"></div>' +
      '<label class="set-note" for="srvEditTag">Тег сервера (необязательно)</label>' +
      '<div class="field"><input id="srvEditTag" type="text" maxlength="8" placeholder="например, DRU" aria-label="Тег сервера: до 8 символов" aria-describedby="srvEditErr" value="' + esc(ui.svEditTag || '') + '"></div>' +
      '<p class="set-note">Тег показывается рядом с именами участников, выбравших его в настройках профиля. Пустое поле — убрать тег. Допустимы буквы, цифры и «_», до 8 символов.</p>' +
      '<p class="field-err" id="srvEditErr" role="alert"></p>' +
      '<div class="set-note">Цвет сервера</div>' + colorSwatches('set-srv-edit-color', color) +
      '<button type="button" class="btn" data-action="save-server-edit" id="saveServerEditBtn"' + (ui.paneBusy ? ' disabled' : '') + '>' + icon('check') + (ui.paneBusy ? 'Сохраняем…' : 'Сохранить') + '</button>';
  }
  function serverChannelPaneHTML() {
    const sv = data.servers.get(ui.serverId);
    return '<p class="set-note">Новый текстовый канал на сервере «' + esc(sv ? serverTitle(sv) : '') + '». Писать в нём смогут все участники.</p>' +
      '<label class="set-note" for="srvChannelTitle">Название канала</label>' +
      '<div class="field"><input id="srvChannelTitle" type="text" maxlength="60" placeholder="например, новости" aria-label="Название канала" aria-describedby="srvChannelErr" value="' + esc(ui.svChannelTitle || '') + '"></div>' +
      '<label class="set-note" for="srvChannelDesc">Описание (необязательно)</label>' +
      '<div class="field"><input id="srvChannelDesc" type="text" maxlength="300" placeholder="О чём канал" aria-label="Описание канала" value="' + esc(ui.svChannelDesc || '') + '"></div>' +
      '<p class="field-err" id="srvChannelErr" role="alert"></p>' +
      '<button type="button" class="btn" data-action="create-server-channel" id="createServerChannelBtn"' + (ui.paneBusy ? ' disabled' : '') + '>' + icon('hash') + (ui.paneBusy ? 'Создаём…' : 'Создать канал') + '</button>';
  }
  async function createServer() {
    if (ui.paneBusy) return;
    const ti = $('#srvTitle'), di = $('#srvDesc'), tagi = $('#srvTag'), err = $('#srvErr');
    const title = ti ? ti.value.trim().replace(/\s+/g, ' ') : '';
    const description = di ? di.value.trim() : '';
    const tagRaw = tagi ? tagi.value.trim() : '';
    const tag = tagRaw.replace(/^#+/, '').trim().toUpperCase();
    ui.svTitle = ti ? ti.value : ''; ui.svDesc = di ? di.value : ''; ui.svTag = tagi ? tagi.value : '';
    let message = '';
    if (!title) message = 'Введите название сервера.';
    else if (title.length > 60) message = 'Название: не длиннее 60 символов.';
    else if (description.length > 300) message = 'Описание: не длиннее 300 символов.';
    else if (tag && !/^[A-ZА-ЯЁ0-9_]{1,8}$/.test(tag)) message = 'Тег сервера: 1–8 символов — буквы, цифры или «_», без пробелов.';
    if (err) err.textContent = message;
    if (message) { if (ti && !title) { ti.setAttribute('aria-invalid', 'true'); ti.focus(); } else if (tagi && /^Тег/.test(message)) { tagi.setAttribute('aria-invalid', 'true'); tagi.focus(); } return; }
    ui.paneBusy = true; const btn = $('#createServerBtn'); if (btn) { btn.disabled = true; btn.textContent = 'Создаём…'; }
    try {
      const res = await api('POST', '/api/servers', { title, description, color: ui.svColor || CH_COLORS[0], tag: tag || '' });
      storeServer(res.server);
      ui.svTitle = ''; ui.svDesc = ''; ui.svTag = ''; ui.svColor = null; ui.paneBusy = false;
      closePane(); hideToast();
      ui.serverChannelId = null;
      await openServer(res.server.id);
      showToast({ title: 'Сервер создан', text: '«' + res.server.title + '» — канал #общий уже готов. Приглашайте участников ссылкой.' });
    } catch (e) {
      ui.paneBusy = false;
      if (ui.pane === 'server') { const el = $('#srvErr'); if (el) el.textContent = e.message; const b = $('#createServerBtn'); if (b) { b.disabled = false; b.innerHTML = icon('server') + 'Создать сервер'; } }
    }
  }
  async function submitJoinServer() {
    if (ui.paneBusy) return;
    const inp = $('#srvCode'), err = $('#srvJoinErr');
    const raw = inp ? inp.value : '';
    const code = extractInviteCode(raw);
    ui.svCode = raw;
    let message = '';
    if (!code) message = 'Введите код или ссылку-приглашение.';
    else if (!/^[A-Za-z0-9_-]{4,64}$/.test(code)) message = 'Код выглядит некорректно. Проверьте ссылку или код.';
    if (err) err.textContent = message;
    if (message) { if (inp) { inp.setAttribute('aria-invalid', 'true'); inp.focus(); } return; }
    ui.paneBusy = true; const btn = $('#joinServerBtn'); if (btn) { btn.disabled = true; btn.textContent = 'Входим…'; }
    try { await joinServerByCode(code); }
    catch (e) {
      ui.paneBusy = false;
      if (ui.pane === 'serverJoin') { const el = $('#srvJoinErr'); if (el) el.textContent = e.message; const b = $('#joinServerBtn'); if (b) { b.disabled = false; b.innerHTML = icon('link') + 'Войти на сервер'; } }
    }
  }
  async function saveServerEdit() {
    const sv = data.servers.get(ui.serverId); if (!sv || ui.paneBusy) return;
    const ti = $('#srvEditTitle'), di = $('#srvEditDesc'), tagi = $('#srvEditTag'), err = $('#srvEditErr');
    const title = ti ? ti.value.trim().replace(/\s+/g, ' ') : '';
    const description = di ? di.value.trim() : '';
    const tagRaw = tagi ? tagi.value.trim() : '';
    const tag = tagRaw.replace(/^#+/, '').trim().toUpperCase();
    ui.svEditTitle = ti ? ti.value : ''; ui.svEditDesc = di ? di.value : ''; ui.svEditTag = tagi ? tagi.value : '';
    let message = '';
    if (!title) message = 'Введите название сервера.';
    else if (title.length > 60) message = 'Название: не длиннее 60 символов.';
    else if (description.length > 300) message = 'Описание: не длиннее 300 символов.';
    else if (tag && !/^[A-ZА-ЯЁ0-9_]{1,8}$/.test(tag)) message = 'Тег сервера: 1–8 символов — буквы, цифры или «_», без пробелов.';
    if (err) err.textContent = message;
    if (message) { if (ti && !title) { ti.setAttribute('aria-invalid', 'true'); ti.focus(); } else if (tagi && /^Тег/.test(message)) { tagi.setAttribute('aria-invalid', 'true'); tagi.focus(); } return; }
    ui.paneBusy = true; const btn = $('#saveServerEditBtn'); if (btn) { btn.disabled = true; btn.textContent = 'Сохраняем…'; }
    try {
      const res = await api('PATCH', '/api/servers/' + sv.id, { title, description, color: ui.svEditColor || sv.color, tag: tag || '' });
      storeServer(res.server); if (res.server.members) setServerMembers(sv.id, res.server.members);
      ui.paneBusy = false; closePane(); renderServerView(); hideToast();
      loadMyTags();
      showToast({ title: 'Сервер обновлён', text: '«' + res.server.title + '»' });
    } catch (e) {
      ui.paneBusy = false;
      if (ui.pane === 'serverEdit') { const el = $('#srvEditErr'); if (el) el.textContent = e.message; const b = $('#saveServerEditBtn'); if (b) { b.disabled = false; b.innerHTML = icon('check') + 'Сохранить'; } }
    }
  }
  async function createServerChannel() {
    const sv = data.servers.get(ui.serverId); if (!sv || ui.paneBusy) return;
    const ti = $('#srvChannelTitle'), di = $('#srvChannelDesc'), err = $('#srvChannelErr');
    const title = ti ? ti.value.trim().replace(/\s+/g, ' ').replace(/^#+/, '').trim() : '';
    const description = di ? di.value.trim() : '';
    ui.svChannelTitle = ti ? ti.value : ''; ui.svChannelDesc = di ? di.value : '';
    let message = '';
    if (!title) message = 'Введите название канала.';
    else if (title.length > 60) message = 'Название: не длиннее 60 символов.';
    else if (description.length > 300) message = 'Описание: не длиннее 300 символов.';
    if (err) err.textContent = message;
    if (message) { if (ti && !title) { ti.setAttribute('aria-invalid', 'true'); ti.focus(); } return; }
    ui.paneBusy = true; const btn = $('#createServerChannelBtn'); if (btn) { btn.disabled = true; btn.textContent = 'Создаём…'; }
    try {
      const res = await api('POST', '/api/servers/' + sv.id + '/channels', { title, description });
      if (res.server) { storeServer(res.server); if (res.server.members) setServerMembers(sv.id, res.server.members); }
      ui.svChannelTitle = ''; ui.svChannelDesc = ''; ui.paneBusy = false; closePane(); hideToast();
      if (res.channelId) await openServerChannel(res.channelId);
      showToast({ title: 'Канал создан', text: '#' + title });
    } catch (e) {
      ui.paneBusy = false;
      if (ui.pane === 'serverChannel') { const el = $('#srvChannelErr'); if (el) el.textContent = e.message; const b = $('#createServerChannelBtn'); if (b) { b.disabled = false; b.innerHTML = icon('hash') + 'Создать канал'; } }
    }
  }
  async function leaveServer() {
    const sv = data.servers.get(ui.serverId); if (!sv || sv.isOwner) return;
    if (!ui.confirmLeaveServer) {
      ui.confirmLeaveServer = true; renderServerView();
      setTimeout(() => { if (ui.confirmLeaveServer && ui.screen === 'serverView' && data.servers.get(ui.serverId)) { ui.confirmLeaveServer = false; renderServerView({ keepScroll: true }); } }, 4000);
      return;
    }
    try {
      await api('POST', '/api/servers/' + sv.id + '/leave', {});
      data.servers.delete(sv.id); data.serverMembers.delete(sv.id);
      ui.confirmLeaveServer = false; ui.serverId = null; ui.serverChannelId = null; ui.serverMembersOpen = false;
      showScreen('servers'); loadMyTags();
      showToast({ title: 'Вы покинули сервер', text: '«' + serverTitle(sv) + '»' });
    } catch (err) { ui.confirmLeaveServer = false; renderServerView(); showToast({ title: 'Не удалось покинуть сервер', text: err.message }); }
  }
  async function deleteServer() {
    const sv = data.servers.get(ui.serverId); if (!sv) return;
    if (!(sv.isOwner || (data.user && data.user.isAdmin))) return;
    if (!ui.confirmDeleteServer) {
      ui.confirmDeleteServer = true; renderServerView();
      setTimeout(() => { if (ui.confirmDeleteServer && ui.screen === 'serverView' && data.servers.get(ui.serverId)) { ui.confirmDeleteServer = false; renderServerView({ keepScroll: true }); } }, 4000);
      return;
    }
    try {
      await api('DELETE', '/api/servers/' + sv.id);
      data.servers.delete(sv.id); data.serverMembers.delete(sv.id);
      ui.confirmDeleteServer = false; ui.serverId = null; ui.serverChannelId = null; ui.serverMembersOpen = false;
      showScreen('servers'); loadMyTags();
      showToast({ title: 'Сервер удалён', text: '«' + serverTitle(sv) + '»' });
    } catch (err) { ui.confirmDeleteServer = false; renderServerView(); showToast({ title: 'Не удалось удалить сервер', text: err.message }); }
  }
  async function serverMemberRole(uid, role) {
    const sv = data.servers.get(ui.serverId); if (!sv) return;
    try {
      const res = await api('POST', '/api/servers/' + sv.id + '/members/' + uid + '/role', { role });
      if (res.server) { storeServer(res.server); if (res.server.members) setServerMembers(sv.id, res.server.members); }
      renderServerView({ keepScroll: true });
      showToast({ title: role === 'admin' ? 'Назначен администратор' : 'Права администратора сняты' });
    } catch (err) { showToast({ title: 'Не удалось изменить роль', text: err.message }); }
  }
  async function serverMemberKick(uid) {
    const sv = data.servers.get(ui.serverId); if (!sv) return;
    try {
      const res = await api('DELETE', '/api/servers/' + sv.id + '/members/' + uid);
      if (res.server) { storeServer(res.server); if (res.server.members) setServerMembers(sv.id, res.server.members); }
      renderServerView({ keepScroll: true });
      showToast({ title: 'Участник исключён', text: 'Его больше нет на сервере «' + serverTitle(sv) + '».' });
    } catch (err) { showToast({ title: 'Не удалось исключить участника', text: err.message }); }
  }

  /* ================= Админ-панель ================= */
  async function loadAdmin() {
    if (!data.user || !data.user.isAdmin) return;
    ui.adminLoading = true;
    try {
      const [stRes, usRes, ctRes] = await Promise.all([
        api('GET', '/api/admin/stats'),
        api('GET', '/api/admin/users' + (ui.adminQ ? '?q=' + encodeURIComponent(ui.adminQ) : '')),
        api('GET', '/api/admin/content')
      ]);
      ui.adminStats = stRes.stats || null;
      ui.adminUsers = usRes.users || [];
      ui.adminContent = ctRes || null;
    } catch (err) {
      if (err.status === 403) { data.user.isAdmin = false; showScreen('start'); showToast({ title: 'Доступ закрыт', text: 'Раздел доступен только администраторам.' }); return; }
      showToast({ title: 'Не удалось загрузить админ-панель', text: err.message });
    } finally { ui.adminLoading = false; }
    if (ui.screen === 'admin') renderAdmin();
  }
  function renderAdmin() {
    const tabs = $('#adminTabs'), body = $('#adminBody'), count = $('#adminCount');
    if (!tabs || !body) return;
    const online = (ui.adminStats && ui.adminStats.online) || 0;
    if (count) count.textContent = ui.adminStats ? ('Пользователей: ' + ui.adminStats.users + ' · в сети: ' + online) : '';
    const tabDefs = [['overview', 'Обзор', 'search'], ['users', 'Пользователи', 'people'], ['content', 'Контент', 'broadcast']];
    tabs.innerHTML = tabDefs.map(([id, label, ic]) => '<button type="button" class="admin-tab" role="tab" data-action="admin-tab" data-tab="' + id + '" aria-selected="' + (ui.adminTab === id ? 'true' : 'false') + '">' + icon(ic) + '<span>' + label + '</span></button>').join('');
    if (ui.adminLoading && !ui.adminStats) { body.innerHTML = '<div class="msgs-loading">Загружаем данные админ-панели…</div>'; return; }
    if (ui.adminTab === 'users') body.innerHTML = adminUsersHTML();
    else if (ui.adminTab === 'content') body.innerHTML = adminContentHTML();
    else body.innerHTML = adminOverviewHTML();
  }
  function adminOverviewHTML() {
    const st = ui.adminStats || {};
    const cards = [
      ['Пользователи', st.users || 0, '#1BA1E2'], ['В сети', st.online || 0, '#008A00'], ['Администраторы', st.admins || 0, '#A20025'], ['Заблокировано', st.banned || 0, '#E51400'],
      ['Чаты', st.chats || 0, '#0050EF'], ['Сообщения', st.messages || 0, '#00ABA9'], ['Каналы', st.channels || 0, '#7E3878'], ['Публикации каналов', st.channel_messages || 0, '#FA6800'],
      ['Сообщества', st.communities || 0, '#6A00FF'], ['Серверы', st.servers || 0, '#60A917'], ['Каналы серверов', st.server_channels || 0, '#647687'], ['Сообщения серверов', st.server_messages || 0, '#825A2C']
    ];
    return '<div class="admin-stats">' + cards.map(([label, val, color]) => '<div class="admin-stat" style="--tile-bg:' + color + ';--tile-ink:' + inkFor(color) + '"><span class="as-num">' + val + '</span><span class="as-label">' + label + '</span></div>').join('') + '</div>' +
      '<p class="set-note">Данные обновляются при открытии вкладки и по кнопке «Обновить».</p>';
  }
  function adminUsersHTML() {
    const me = data.user;
    const list = ui.adminUsers || [];
    return '<div class="search-box people-search admin-search">' + icon('search') + '<input id="adminUserSearch" type="search" placeholder="Найти пользователя по имени или логину" aria-label="Поиск пользователей" maxlength="50" autocomplete="off" value="' + esc(ui.adminQ) + '"></div>' +
      '<div class="admin-users">' + (list.length ? list.map((u) => {
        const color = u.color || '#647687';
        const online = uiOnline(u.id, u.online);
        const isMe = me && u.id === me.id;
        const badges = (u.isAdmin ? '<span class="member-role owner">админ</span>' : '') + (u.banned ? '<span class="member-role banned">заблокирован</span>' : '') + (online && !u.banned ? '<span class="admin-on">в сети</span>' : '');
        let acts = '';
        if (!isMe) {
          if (!(u.isAdmin && u.username === 'azure')) acts += '<button type="button" class="btn ghost admin-act" data-action="admin-toggle-admin" data-id="' + u.id + '" data-on="' + (u.isAdmin ? '1' : '0') + '">' + (u.isAdmin ? 'Снять админа' : 'Сделать админом') + '</button>';
          if (!u.isAdmin) acts += '<button type="button" class="btn ghost admin-act' + (u.banned ? '' : ' ab-danger') + '" data-action="admin-toggle-ban" data-id="' + u.id + '" data-ban="' + (u.banned ? '1' : '0') + '">' + (u.banned ? 'Разблокировать' : 'Заблокировать') + '</button>';
        }
        return '<div class="admin-user"><span class="member-ava" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar(u) + '</span>' +
          '<span class="member-body"><b>' + esc(u.displayName) + (u.tag ? ' ' + tagBadge(u) : '') + (isMe ? ' (вы)' : '') + ' ' + badges + '</b><span>#' + esc(u.username) + ' · сообщений: ' + (u.messagesCount || 0) + ' · ' + (u.banned ? 'заблокирован' : (online ? 'в сети' : fmtLastSeen(u.lastSeenAt))) + '</span></span>' +
          '<span class="admin-user-acts">' + acts + '</span></div>';
      }).join('') : '<p class="set-note">' + (ui.adminQ ? 'Пользователи не найдены.' : 'Пользователей пока нет.') + '</p>') + '</div>';
  }
  function adminContentHTML() {
    const c = ui.adminContent || { channels: [], communities: [], servers: [] };
    const section = (title, kind, items, emptyText) => '<h3 class="res-head">' + title + ' · ' + items.length + '</h3>' + (items.length ? '<div class="admin-content-list">' + items.map((it) => {
      const key = kind + ':' + it.id;
      const armed = ui.adminConfirm === key;
      const meta = kind === 'server'
        ? 'каналов: ' + (it.channelsCount || 0) + ' · участников: ' + (it.itemsCount || 0) + ' · сообщений: ' + (it.messagesCount || 0)
        : kind === 'channel' ? 'подписчиков: ' + (it.itemsCount || 0) + ' · сообщений: ' + (it.messagesCount || 0)
        : 'участников: ' + (it.itemsCount || 0) + ' · чатов: ' + (it.messagesCount || 0);
      return '<div class="admin-content-row"><span class="r-ava" style="background:' + (it.color || '#647687') + ';color:' + inkFor(it.color || '#647687') + '" aria-hidden="true">' + esc(firstInitial(it.title)) + '</span>' +
        '<span class="member-body"><b>' + esc(it.title) + '</b><span>владелец: ' + esc(it.owner ? it.owner.displayName : '—') + ' (#' + esc(it.owner ? it.owner.username : '') + ') · ' + meta + '</span></span>' +
        '<button type="button" class="btn ghost admin-act ab-danger' + (armed ? ' armed' : '') + '" data-action="admin-delete-content" data-kind="' + kind + '" data-id="' + it.id + '">' + icon('close') + (armed ? 'Точно удалить?' : 'Удалить') + '</button></div>';
    }).join('') + '</div>' : '<p class="set-note">' + emptyText + '</p>');
    return section('Каналы', 'channel', c.channels || [], 'Каналов пока нет.') + section('Сообщества', 'community', c.communities || [], 'Сообществ пока нет.') + section('Серверы', 'server', c.servers || [], 'Серверов пока нет.');
  }
  async function adminToggleAdmin(id, makeAdmin) {
    try {
      const res = await api('POST', '/api/admin/users/' + id + '/admin', { isAdmin: makeAdmin });
      showToast({ title: makeAdmin ? 'Права администратора выданы' : 'Права администратора сняты', text: res.user.displayName + ' (#' + res.user.username + ')' });
      await loadAdmin();
    } catch (err) { showToast({ title: 'Не удалось изменить права', text: err.message }); }
  }
  async function adminToggleBan(id, banned) {
    try {
      const res = await api('POST', '/api/admin/users/' + id + '/ban', { banned });
      showToast({ title: banned ? 'Пользователь заблокирован' : 'Пользователь разблокирован', text: res.user.displayName + ' (#' + res.user.username + ')' });
      await loadAdmin();
    } catch (err) { showToast({ title: 'Не удалось изменить блокировку', text: err.message }); }
  }
  async function adminDeleteContent(kind, id) {
    const key = kind + ':' + id;
    if (ui.adminConfirm !== key) {
      ui.adminConfirm = key; renderAdmin();
      clearTimeout(ui.adminTimer);
      ui.adminTimer = setTimeout(() => { if (ui.adminConfirm === key) { ui.adminConfirm = null; if (ui.screen === 'admin') renderAdmin(); } }, 4000);
      return;
    }
    ui.adminConfirm = null;
    try {
      const base = kind === 'channel' ? '/api/admin/channels/' : kind === 'community' ? '/api/admin/communities/' : '/api/admin/servers/';
      await api('DELETE', base + id);
      if (kind === 'channel') { data.channels.delete(id); data.channelMessages.delete(id); data.channelHasMore.delete(id); }
      if (kind === 'community') data.communities.delete(id);
      if (kind === 'server') {
        data.servers.delete(id); data.serverMembers.delete(id);
        if (ui.serverId === id) { ui.serverId = null; ui.serverChannelId = null; ui.serverMembersOpen = false; }
      }
      showToast({ title: 'Удалено', text: kind === 'channel' ? 'Канал удалён.' : kind === 'community' ? 'Сообщество удалено.' : 'Сервер удалён.' });
      await loadAdmin();
      refreshCatalogViews();
    } catch (err) { showToast({ title: 'Не удалось удалить', text: err.message }); }
  }

  /* ================= Звонки: аудио, видео и текстовый звонок ================= */
  let callRingTimer = null;
  let callTimerInt = null;
  let rtc = null;
  let pendingCallSignals = [];
  const RTC_CONFIG = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478', 'stun:stun.sipnet.ru:3478', 'stun:stun.linphone.org:3478', 'stun:stun.nextcloud.com:443'] }] };

  function callTypeName(type) { return type === 'video' ? 'Видеозвонок' : type === 'text' ? 'Текстовый звонок' : type === 'audio' ? 'Аудиозвонок' : 'Звонок'; }
  function callKindLabel(type, incoming) {
    if (type === 'video') return incoming ? 'Входящий видеозвонок' : 'Исходящий видеозвонок';
    if (type === 'text') return incoming ? 'Входящий текстовый звонок' : 'Исходящий текстовый звонок';
    return incoming ? 'Входящий звонок' : 'Исходящий звонок';
  }
  function stopRingtone() { if (callRingTimer) { clearInterval(callRingTimer); callRingTimer = null; } }
  function startRingtone() {
    stopRingtone();
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      audioCtx = audioCtx || new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const ctx = audioCtx;
      const ringOnce = () => {
        if (!ui.call || ui.call.state !== 'ringing') return;
        try {
          const t = ctx.currentTime;
          for (let burst = 0; burst < 2; burst++) {
            const b = t + burst * 0.55;
            for (let i = 0; i < 8; i++) {
              const s = b + i * 0.06;
              const o = ctx.createOscillator(), g = ctx.createGain();
              o.type = 'square'; o.frequency.value = i % 2 ? 1175 : 1568;
              g.gain.setValueAtTime(0.0001, s);
              g.gain.exponentialRampToValueAtTime(0.07, s + 0.008);
              g.gain.exponentialRampToValueAtTime(0.0001, s + 0.05);
              o.connect(g); g.connect(ctx.destination); o.start(s); o.stop(s + 0.055);
            }
          }
        } catch (e) { /* звук недоступен */ }
      };
      ringOnce();
      callRingTimer = setInterval(ringOnce, 2400);
    } catch (e) { /* звук недоступен */ }
  }
  function updateCallTimer() {
    if (!ui.call || ui.call.state !== 'active' || !ui.call.startedAt) return;
    const el = $('#callTimer'); if (!el) return;
    const sec = Math.max(0, Math.floor((Date.now() - tsOf(ui.call.startedAt)) / 1000));
    el.textContent = pad(Math.floor(sec / 60)) + ':' + pad(sec % 60);
  }
  function startCallTimer() { clearInterval(callTimerInt); callTimerInt = setInterval(updateCallTimer, 1000); updateCallTimer(); }
  function callTextMsgsHTML() {
    const call = ui.call; if (!call || call.type !== 'text') return '';
    if (!call.messages.length) return '<div class="call-text-empty"><h3>Текстовый звонок начался</h3><p>Напишите первое сообщение — собеседник увидит его сразу, как при обычном звонке, только текстом.</p></div>';
    return call.messages.map((m) => {
      const mine = data.user && m.fromId === data.user.id;
      const who = mine ? 'Вы' : ((call.peer && call.peer.displayName) || 'Собеседник');
      return '<div class="call-text-msg' + (mine ? ' me' : '') + '"><span class="ctm-author">' + esc(who) + '</span><span class="ctm-bubble">' + esc(m.text) + '</span><span class="ctm-time">' + fmtTime(tsOf(m.createdAt)) + '</span></div>';
    }).join('');
  }
  function renderCallTextMessages() {
    const box = $('#callTextMsgs'); if (!box) return;
    box.innerHTML = callTextMsgsHTML();
    box.scrollTop = box.scrollHeight;
  }
  function attachRtcMedia() {
    if (!rtc || !rtc.remoteStream) return;
    const audio = $('#callRemoteAudio');
    if (audio && audio.srcObject !== rtc.remoteStream) { audio.srcObject = rtc.remoteStream; try { audio.play().catch(() => {}); } catch (e) { /* автозапуск */ } }
    const rem = $('#callRemoteVideo');
    if (rem && rem.srcObject !== rtc.remoteStream) { rem.srcObject = rtc.remoteStream; try { rem.play().catch(() => {}); } catch (e) { /* автозапуск */ } }
    const loc = $('#callLocalVideo');
    if (loc && rtc.localStream && loc.srcObject !== rtc.localStream) { loc.srcObject = rtc.localStream; try { loc.play().catch(() => {}); } catch (e) { /* автозапуск */ } }
  }
  function renderCallModal() {
    const modal = $('#callModal'), scrim = $('#callScrim'), card = $('#callCard');
    if (!modal || !scrim || !card) return;
    const call = ui.call;
    if (!call) { modal.hidden = true; scrim.hidden = true; card.innerHTML = ''; return; }
    modal.hidden = false; scrim.hidden = false;
    modal.dataset.type = call.type; modal.dataset.state = call.state;
    const peer = call.peer || {};
    const color = peer.color || '#647687';
    const ava = '<span class="call-ava" style="background:' + color + ';color:' + inkFor(color) + '" aria-hidden="true">' + entityAvatar(peer) + '</span>';
    if (call.state === 'ringing') {
      const label = callKindLabel(call.type, call.direction === 'incoming');
      card.innerHTML = '<div class="call-ring">' + ava +
        '<div class="call-kind">' + esc(label) + '</div>' +
        '<h2 class="call-name">' + esc(peer.displayName || 'Собеседник') + '</h2>' +
        '<div class="call-sub">#' + esc(peer.username || '') + (call.type === 'text' ? ' · общение сообщениями вместо голоса' : call.type === 'video' ? ' · видео и звук' : ' · голос') + '</div>' +
        '<div class="call-actions">' +
          (call.direction === 'incoming'
            ? '<button type="button" class="call-btn accept" data-action="call-accept" aria-label="Принять звонок" title="Принять">' + icon('phone') + '</button>' +
              '<button type="button" class="call-btn decline" data-action="call-decline" aria-label="Отклонить звонок" title="Отклонить">' + icon('hangup') + '</button>'
            : '<button type="button" class="call-btn decline" data-action="call-decline" aria-label="Отменить звонок" title="Отменить">' + icon('hangup') + '</button>') +
        '</div>' +
        '<div class="call-hint">' + (call.direction === 'incoming' ? 'Примите звонок или отклоните' : 'Ожидаем ответа…') + '</div></div>';
      return;
    }
    if (call.state !== 'active') return;
    if (call.type === 'audio') {
      card.innerHTML = '<div class="call-ring call-active-audio">' + ava +
        '<div class="call-kind">Аудиозвонок</div><h2 class="call-name">' + esc(peer.displayName || 'Собеседник') + '</h2>' +
        '<div class="call-sub"><span id="callTimer">00:00</span> · ' + (call.direction === 'outgoing' ? 'вы позвонили' : 'входящий вызов') + '</div>' +
        '<audio id="callRemoteAudio" autoplay></audio>' +
        '<div class="call-actions">' +
          '<button type="button" class="call-btn ghost" data-action="call-mute" aria-label="' + (call.muted ? 'Включить микрофон' : 'Выключить микрофон') + '" aria-pressed="' + (call.muted ? 'true' : 'false') + '" title="' + (call.muted ? 'Включить микрофон' : 'Выключить микрофон') + '">' + icon(call.muted ? 'micoff' : 'mic') + '</button>' +
          '<button type="button" class="call-btn decline" data-action="call-end" aria-label="Завершить звонок" title="Завершить">' + icon('hangup') + '</button>' +
        '</div><div class="call-hint">Аудиозвонок через WebRTC · звук идёт напрямую между устройствами</div></div>';
    } else if (call.type === 'video') {
      card.innerHTML = '<div class="call-video-wrap">' +
        '<div class="call-video-stage"><video id="callRemoteVideo" class="call-remote-video" autoplay playsinline></video>' +
        '<video id="callLocalVideo" class="call-local-video" autoplay playsinline muted></video>' +
        '<div class="call-video-top"><span class="call-video-name">' + esc(peer.displayName || 'Собеседник') + '</span><span id="callTimer">00:00</span></div></div>' +
        '<audio id="callRemoteAudio" autoplay></audio>' +
        '<div class="call-actions call-video-actions">' +
          '<button type="button" class="call-btn ghost" data-action="call-mute" aria-label="' + (call.muted ? 'Включить микрофон' : 'Выключить микрофон') + '" aria-pressed="' + (call.muted ? 'true' : 'false') + '" title="Микрофон">' + icon(call.muted ? 'micoff' : 'mic') + '</button>' +
          '<button type="button" class="call-btn ghost" data-action="call-cam" aria-label="' + (call.camOff ? 'Включить камеру' : 'Выключить камеру') + '" aria-pressed="' + (call.camOff ? 'true' : 'false') + '" title="Камера">' + icon('video') + '</button>' +
          '<button type="button" class="call-btn decline" data-action="call-end" aria-label="Завершить звонок" title="Завершить">' + icon('hangup') + '</button>' +
        '</div></div>';
    } else {
      card.innerHTML = '<div class="call-text-wrap">' +
        '<header class="call-text-head">' + ava + '<div class="call-text-meta"><b>' + esc(peer.displayName || 'Собеседник') + '</b><span>Текстовый звонок · <span id="callTimer">00:00</span></span></div>' +
        '<button type="button" class="call-btn decline small" data-action="call-end" aria-label="Завершить звонок" title="Завершить">' + icon('hangup') + '</button></header>' +
        '<div class="call-text-note">' + icon('textcall') + '<span>Звонок идёт как обычный, но вы общаетесь текстом — без микрофона и камеры.</span></div>' +
        '<div class="call-text-msgs" id="callTextMsgs" aria-live="polite"></div>' +
        '<form class="call-text-form" id="callTextForm" autocomplete="off"><input id="callTextInput" type="text" maxlength="4000" placeholder="Напишите сообщение…" aria-label="Сообщение текстового звонка" value="' + esc(ui.callDraft || '') + '"><button type="submit" class="send-btn" aria-label="Отправить">' + icon('send') + '</button></form>' +
        '</div>';
    }
    renderCallTextMessages();
    updateCallTimer();
    attachRtcMedia();
    if (call.type === 'text') setTimeout(() => { const i = $('#callTextInput'); if (i && ui.call && ui.call.state === 'active') i.focus({ preventScroll: true }); }, 50);
  }
  function cleanupCall() {
    stopRingtone(); clearInterval(callTimerInt); callTimerInt = null;
    pendingCallSignals = [];
    if (rtc) {
      try { if (rtc.pc) rtc.pc.close(); } catch (e) { /* уже закрыто */ }
      if (rtc.localStream) rtc.localStream.getTracks().forEach((tr) => { try { tr.stop(); } catch (e) { /* уже остановлен */ } });
      rtc = null;
    }
    ui.call = null; ui.callDraft = '';
    const modal = $('#callModal'), scrim = $('#callScrim'), card = $('#callCard');
    if (modal) { modal.hidden = true; delete modal.dataset.type; delete modal.dataset.state; }
    if (scrim) scrim.hidden = true;
    if (card) card.innerHTML = '';
  }
  function startCall(type, userId) {
    if (!data.user) return;
    if (ui.call) { showToast({ title: 'Вы уже в звонке', text: 'Завершите текущий звонок, чтобы начать новый.' }); return; }
    const peer = data.users.get(userId);
    if (!peer) { showToast({ title: 'Собеседник не найден' }); return; }
    if (!uiOnline(userId, peer.online)) { showToast({ title: (peer.displayName || 'Собеседник') + ' не в сети', text: 'Звонок можно начать, когда собеседник в сети.' }); return; }
    if (!ui.wsReady || !sendWS({ type: 'call:invite', to: userId, callType: type })) { showToast({ title: 'Не удалось начать звонок', text: 'Нет соединения с сервером.' }); return; }
  }
  function acceptCall() {
    if (!ui.call || ui.call.state !== 'ringing' || ui.call.direction !== 'incoming') return;
    stopRingtone();
    if (!sendWS({ type: 'call:accept', callId: ui.call.id })) { cleanupCall(); showToast({ title: 'Нет соединения', text: 'Не удалось принять звонок.' }); }
  }
  function declineCall() {
    const call = ui.call; if (!call) return;
    const incomingRinging = call.direction === 'incoming' && call.state === 'ringing';
    sendWS({ type: incomingRinging ? 'call:decline' : 'call:end', callId: call.id });
    cleanupCall();
  }
  function endCallNow() {
    const call = ui.call; if (!call) return;
    sendWS({ type: 'call:end', callId: call.id });
    cleanupCall();
  }
  function toggleCallMute() {
    if (!ui.call || !rtc || !rtc.localStream) return;
    ui.call.muted = !ui.call.muted;
    rtc.localStream.getAudioTracks().forEach((tr) => { tr.enabled = !ui.call.muted; });
    renderCallModal();
  }
  function toggleCallCam() {
    if (!ui.call || ui.call.type !== 'video' || !rtc || !rtc.localStream) return;
    ui.call.camOff = !ui.call.camOff;
    rtc.localStream.getVideoTracks().forEach((tr) => { tr.enabled = !ui.call.camOff; });
    renderCallModal();
  }
  function sendCallText() {
    const call = ui.call; if (!call || call.type !== 'text' || call.state !== 'active') return;
    const inp = $('#callTextInput'); if (!inp) return;
    const text = inp.value.trim(); if (!text) return;
    if (text.length > 4000) { showToast({ title: 'Слишком длинное сообщение', text: 'До 4000 символов.' }); return; }
    if (!sendWS({ type: 'call:text', callId: call.id, text })) { showToast({ title: 'Сообщение не отправлено', text: 'Нет соединения с сервером.' }); return; }
    inp.value = ''; ui.callDraft = '';
  }
  async function handleRtcSignal(data) {
    if (!rtc || !rtc.pc) { pendingCallSignals.push(data); return; }
    const pc = rtc.pc;
    if (data.sdp) {
      await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      if (data.sdp.type === 'offer') {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (ui.call) sendWS({ type: 'call:signal', callId: ui.call.id, data: { sdp: { type: answer.type, sdp: answer.sdp } } });
      }
      for (const c of rtc.pendingCandidates) { try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch (e) { /* пропускаем */ } }
      rtc.pendingCandidates = [];
    } else if (data.candidate) {
      if (pc.remoteDescription && pc.remoteDescription.type) { try { await pc.addIceCandidate(new RTCIceCandidate(data.candidate)); } catch (e) { /* пропускаем */ } }
      else rtc.pendingCandidates.push(data.candidate);
    }
  }
  async function flushPendingSignals() {
    const list = pendingCallSignals; pendingCallSignals = [];
    for (const d of list) { try { await handleRtcSignal(d); } catch (e) { /* пропускаем */ } }
  }
  async function beginRtc(isCaller) {
    const call = ui.call; if (!call || (call.type !== 'audio' && call.type !== 'video')) return;
    if (rtc && rtc.callId === call.id) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast({ title: 'Звонки недоступны', text: 'Браузер не поддерживает доступ к микрофону и камере.' });
      sendWS({ type: 'call:end', callId: call.id }); cleanupCall(); return;
    }
    const constraints = call.type === 'video' ? { audio: true, video: { width: { ideal: 1280 }, height: { ideal: 720 } } } : { audio: true, video: false };
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia(constraints); }
    catch (err) {
      showToast({ title: 'Нет доступа к микрофону' + (call.type === 'video' ? ' или камере' : ''), text: 'Разрешите доступ в браузере и попробуйте снова.' });
      sendWS({ type: 'call:end', callId: call.id }); cleanupCall(); return;
    }
    if (!ui.call || ui.call.id !== call.id) { stream.getTracks().forEach((tr) => tr.stop()); return; }
    if (call.muted) stream.getAudioTracks().forEach((tr) => { tr.enabled = false; });
    if (call.camOff) stream.getVideoTracks().forEach((tr) => { tr.enabled = false; });
    const pc = new RTCPeerConnection(RTC_CONFIG);
    rtc = { callId: call.id, pc, localStream: stream, remoteStream: new MediaStream(), pendingCandidates: [], isCaller };
    stream.getTracks().forEach((tr) => pc.addTrack(tr, stream));
    pc.onicecandidate = (ev) => { if (ev.candidate && ui.call && ui.call.id === call.id) sendWS({ type: 'call:signal', callId: call.id, data: { candidate: ev.candidate } }); };
    pc.ontrack = (ev) => { if (!rtc) return; rtc.remoteStream.addTrack(ev.track); attachRtcMedia(); };
    pc.onconnectionstatechange = () => {
      if (!rtc || ui.call?.id !== call.id) return;
      if (pc.connectionState === 'failed') { showToast({ title: 'Связь потеряна', text: 'Не удалось установить соединение. Попробуйте позвонить ещё раз.' }); sendWS({ type: 'call:end', callId: call.id }); cleanupCall(); }
    };
    attachRtcMedia();
    await flushPendingSignals();
    if (isCaller) {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWS({ type: 'call:signal', callId: call.id, data: { sdp: { type: offer.type, sdp: offer.sdp } } });
      } catch (err) { showToast({ title: 'Ошибка звонка', text: 'Не удалось создать предложение соединения.' }); sendWS({ type: 'call:end', callId: call.id }); cleanupCall(); }
    }
  }

  /* ================= Вложения: локальное хранилище и P2P-передача ================= */
  // Файлы, фото, видео и стикеры НЕ загружаются на сервер. Они сохраняются локально у отправителя
  // (в приложении на ПК — в папке данных Modern messenger, в браузере и на Android — в IndexedDB)
  // и передаются получателю напрямую через WebRTC DataChannel. Сервер хранит только метаданные
  // и пересылает сигнальные сообщения (SDP/запросы), поэтому память сервиса не расходуется.
  const ATTACH_LIMIT = 2 * 1024 * 1024 * 1024; // 2 ГБ на файл
  const P2P_CHUNK = 64 * 1024; // размер куска при передаче по DataChannel
  const blobUrls = new Map(); // blobId -> object URL для показа на странице
  const attachNodes = new Map(); // blobId -> Set<DOM-элементов .attach>
  const p2pSessions = new Map(); // tid -> активная сессия передачи
  const p2pWants = new Map(); // blobId -> { meta, senderId, timer } — какие файлы мы ждём
  const P2P_MSG_MAX = 60 * 1024;
  // Запасной путь для небольших файлов (стикеры, фото, скриншоты), если прямое P2P-соединение
  // не установилось (разные сети, NAT оператора): файл передаётся кусками через WebSocket-сервер
  // транзитом — сервер ничего не хранит и не пишет на диск.
  const RELAY_MAX = 4 * 1024 * 1024; // 4 МБ
  const RELAY_CHUNK = 32 * 1024; // байт в одном куске (base64 ≈ 43 КБ)
  const RELAY_WAIT_MS = 6000; // сколько ждём прямое P2P, прежде чем попросить передачу через сервер

  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' Б';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' КБ';
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0) + ' МБ';
    return (n / (1024 * 1024 * 1024)).toFixed(2) + ' ГБ';
  }
  function randomHex(bytes) {
    const a = new Uint8Array(bytes);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(a);
    else for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
    return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  const newBlobId = () => randomHex(16);
  const newTid = () => randomHex(8);
  function attachmentKind(file, asSticker) {
    const mime = String((file && file.type) || '').toLowerCase();
    if (asSticker) return mime.startsWith('image/') ? 'sticker' : null;
    if (mime.startsWith('image/')) return 'image';
    if (mime.startsWith('video/')) return 'video';
    return 'file';
  }
  function attachmentLabel(a) {
    if (!a) return '';
    if (a.kind === 'image') return 'Фото';
    if (a.kind === 'video') return 'Видео';
    if (a.kind === 'sticker') return 'Стикер';
    return 'Файл: ' + (a.name || '');
  }
  function msgPreview(m) {
    if (!m) return '';
    const t = String(m.text || '').replace(/\s+/g, ' ').trim();
    const a = m.attachment ? attachmentLabel(m.attachment) : '';
    if (t && a) return t + ' · ' + a;
    return t || a || '';
  }

  // Локальное хранилище файлов: на ПК (Electron) — файлы в папке данных приложения через мост,
  // в браузере и Android WebView — IndexedDB (тоже локально на устройстве).
  const blobStore = (function () {
    const native = (window.MMDesktop && window.MMDesktop.media) ? window.MMDesktop.media : null;
    const DB_NAME = 'mm_blobs_v1', STORE = 'blobs';
    let dbp = null;
    function openDb() {
      if (dbp) return dbp;
      dbp = new Promise((resolve, reject) => {
        if (!window.indexedDB) { reject(new Error('хранилище недоступно')); return; }
        const rq = indexedDB.open(DB_NAME, 1);
        rq.onupgradeneeded = () => { const d = rq.result; if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' }); };
        rq.onsuccess = () => resolve(rq.result);
        rq.onerror = () => reject(rq.error || new Error('хранилище недоступно'));
      });
      dbp.catch(() => { dbp = null; });
      return dbp;
    }
    function idb(mode, fn) {
      return openDb().then((db) => new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const rq = fn(tx.objectStore(STORE));
        let out;
        if (rq) rq.onsuccess = () => { out = rq.result; };
        tx.oncomplete = () => resolve(out);
        tx.onerror = () => reject(tx.error || new Error('ошибка локального хранилища'));
        tx.onabort = () => reject(tx.error || new Error('ошибка локального хранилища'));
      }));
    }
    async function put(id, blob, meta) {
      if (native && native.put) { const buf = await blob.arrayBuffer(); await native.put(id, new Uint8Array(buf), meta || {}); return; }
      await idb('readwrite', (st) => st.put({ id, blob, meta: meta || {} }));
    }
    async function get(id) {
      if (native && native.get) {
        const r = await native.get(id);
        if (!r || !r.data) return null;
        const bytes = r.data instanceof Uint8Array ? r.data : new Uint8Array(r.data);
        const meta = r.meta || {};
        return { id, blob: new Blob([bytes], { type: meta.mime || 'application/octet-stream' }), meta };
      }
      const rec = await idb('readonly', (st) => st.get(id));
      return rec || null;
    }
    async function remove(id) {
      if (native && native.remove) { await native.remove(id); return; }
      await idb('readwrite', (st) => st.delete(id));
    }
    return { put, get, remove };
  })();

  function registerAttachNode(el, id) {
    let set = attachNodes.get(id);
    if (!set) { set = new Set(); attachNodes.set(id, set); }
    set.add(el);
  }
  function attachmentHTML(m) {
    const a = m && m.attachment;
    if (!a || !a.id) return '';
    const kind = ['image', 'video', 'file', 'sticker'].includes(a.kind) ? a.kind : 'file';
    const size = Number(a.size) || 0;
    const name = String(a.name || 'файл');
    let ph;
    if (kind === 'image') ph = '<span class="attach-ph">' + icon('image') + '<span>Фото · ' + fmtBytes(size) + '</span></span>';
    else if (kind === 'video') ph = '<span class="attach-ph">' + icon('video') + '<span>Видео · ' + fmtBytes(size) + '</span></span>';
    else if (kind === 'sticker') ph = '<span class="attach-ph">Загрузка стикера…</span>';
    else ph = '<span class="attach-ph"><span class="attach-ic" aria-hidden="true">' + icon('attach') + '</span><span class="attach-info"><b>' + esc(name) + '</b><span>' + fmtBytes(size) + ' · загрузка…</span></span></span>';
    const cloudId = Number(a.cloudId) || 0;
    return '<div class="attach attach-' + kind + ' is-loading" data-attach="' + esc(String(a.id)) + '" data-kind="' + kind + '" data-sender="' + esc(String(m.senderId || '')) + '" data-name="' + esc(name) + '" data-mime="' + esc(String(a.mime || '')) + '" data-size="' + size + '" data-cloud="' + cloudId + '">' + ph + '</div>';
  }
  function paintAttachment(el, id, url) {
    const src = url || blobUrls.get(id); if (!src) return;
    const kind = el.dataset.kind || 'file';
    const name = el.dataset.name || 'файл';
    const size = Number(el.dataset.size) || 0;
    const mime = el.dataset.mime || '';
    el.classList.remove('is-loading', 'is-error');
    el.dataset.bound = '1'; el.dataset.binding = '1';
    if (kind === 'image') el.innerHTML = '<img class="attach-img" src="' + esc(src) + '" alt="' + esc(name) + '" loading="lazy">';
    else if (kind === 'sticker') el.innerHTML = '<img class="attach-sticker-img" src="' + esc(src) + '" alt="Стикер" loading="lazy">';
    else if (kind === 'video') el.innerHTML = '<video class="attach-video" src="' + esc(src) + '" controls preload="metadata" playsinline></video>';
    else el.innerHTML = '<a class="attach-file-link" href="' + esc(src) + '" download="' + esc(name) + '" target="_blank" rel="noopener"><span class="attach-ic" aria-hidden="true">' + icon('attach') + '</span><span class="attach-info"><b>' + esc(name) + '</b><span>' + fmtBytes(size) + (mime ? ' · ' + esc(mime) : '') + '</span></span><span class="attach-dl">Скачать</span></a>';
  }
  function attachmentError(el, text) {
    const id = el.dataset.attach || '';
    const kind = el.dataset.kind || 'file';
    const name = el.dataset.name || 'файл';
    el.classList.remove('is-loading'); el.classList.add('is-error');
    el.dataset.binding = '0'; el.dataset.bound = '0';
    el.innerHTML = '<span class="attach-ph"><span class="attach-ic" aria-hidden="true">' + icon('info') + '</span><span class="attach-info"><b>' + esc(kind === 'file' ? name : attachmentLabel({ kind, name })) + '</b><span>' + esc(text) + '</span><button type="button" class="attach-retry" data-action="attach-retry" data-attach="' + esc(id) + '">Повторить</button></span></span>';
  }
  function paintBlobNodes(id) {
    const set = attachNodes.get(id); if (!set) return;
    Array.from(set).forEach((el) => { if (el.isConnected) paintAttachment(el, id); else set.delete(el); });
  }
  function failBlobNodes(id, text) {
    const set = attachNodes.get(id); if (!set) return;
    Array.from(set).forEach((el) => { if (el.isConnected) attachmentError(el, text); else set.delete(el); });
  }
  async function bindAttachment(el) {
    if (!el || el.dataset.bound === '1' || el.dataset.binding === '1') return;
    const id = el.dataset.attach; if (!id) return;
    el.dataset.binding = '1';
    registerAttachNode(el, id);
    const senderId = Number(el.dataset.sender) || 0;
    if (blobUrls.has(id)) { paintAttachment(el, id); return; }
    try {
      const rec = await blobStore.get(id);
      if (rec && rec.blob) {
        if (!blobUrls.has(id)) blobUrls.set(id, URL.createObjectURL(rec.blob));
        paintAttachment(el, id);
        return;
      }
    } catch (e) { /* хранилище недоступно — попробуем получить по сети */ }
    const cloudId = Number(el.dataset.cloud) || 0;
    if (cloudId) { await downloadCloudAttachment(el, id, cloudId); return; }
    if (data.user && senderId === data.user.id) { attachmentError(el, 'Файл не найден в локальном хранилище этого устройства'); return; }
    if (!senderId) { attachmentError(el, 'Файл недоступен'); return; }
    el.classList.add('is-loading');
    const meta = { id, kind: el.dataset.kind || 'file', name: el.dataset.name || 'файл', mime: el.dataset.mime || '', size: Number(el.dataset.size) || 0 };
    requestBlob(meta, senderId);
  }
  function hydrateAttachments(root) {
    const scope = root || document;
    if (!scope.querySelectorAll) return;
    scope.querySelectorAll('.attach[data-attach]').forEach((el) => { bindAttachment(el).catch(() => {}); });
  }

  /* ---------- P2P: запросы и WebRTC DataChannel ---------- */
  function scheduleWantRetry(w, ms) {
    clearTimeout(w.timer);
    w.timer = setTimeout(() => {
      w.timer = null;
      if (!p2pWants.has(w.meta.id)) return;
      if (!ui.wsReady) { scheduleWantRetry(w, 3000); return; }
      sendWant(w);
      scheduleWantRetry(w, 15000);
    }, ms);
  }
  function sendWant(w) {
    if (!p2pWants.has(w.meta.id)) return;
    w.lastWantAt = Date.now();
    w.tries = (w.tries || 0) + 1;
    sendWS({ type: 'p2p', to: w.senderId, data: { kind: 'want', blobId: w.meta.id } });
    // После нескольких попыток показываем мягкую ошибку с кнопкой «Повторить», но продолжаем ждать файл:
    // его может отдать другое устройство отправителя, как только оно появится в сети.
    if (w.tries === 3) failBlobNodes(w.meta.id, 'Файл пока недоступен: отправитель не в сети или файла нет на его устройстве');
  }
  function bytesToB64(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function b64ToBytes(b64) {
    const bin = atob(b64); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }
  function requestRelay(w) {
    if (!w || !p2pWants.has(w.meta.id) || w.relay) return;
    if (!ui.wsReady || !data.online.has(w.senderId)) return;
    sendWS({ type: 'p2p', to: w.senderId, data: { kind: 'relay-request', blobId: w.meta.id } });
  }
  function scheduleRelayRetry(w, ms) {
    clearTimeout(w.relayTimer);
    w.relayTimer = setTimeout(() => {
      w.relayTimer = null;
      if (!p2pWants.has(w.meta.id) || blobUrls.has(w.meta.id)) return;
      requestRelay(w);
      scheduleRelayRetry(w, 10000);
    }, ms);
  }
  function requestBlob(meta, senderId) {
    const id = meta.id;
    if (blobUrls.has(id)) { paintBlobNodes(id); return; }
    let w = p2pWants.get(id);
    if (w) {
      w.senderId = senderId; w.meta = Object.assign({}, meta);
      if (Date.now() - (w.lastWantAt || 0) > 1500) sendWant(w);
      if (!w.timer) scheduleWantRetry(w, 15000);
      if (!w.relayTimer && !w.relay) scheduleRelayRetry(w, RELAY_WAIT_MS);
      return;
    }
    w = { meta: Object.assign({}, meta), senderId, timer: null, relayTimer: null, relay: null, tries: 0, lastWantAt: 0 };
    p2pWants.set(id, w);
    sendWant(w);
    scheduleWantRetry(w, 15000);
    scheduleRelayRetry(w, RELAY_WAIT_MS);
  }
  function finishWant(id) {
    const w = p2pWants.get(id);
    if (w) { clearTimeout(w.timer); clearTimeout(w.relayTimer); if (w.relay && w.relay.timer) clearTimeout(w.relay.timer); p2pWants.delete(id); }
  }
  function retryWantsFor(userId) {
    p2pWants.forEach((w) => { if (w.senderId === userId && ui.wsReady) { clearTimeout(w.timer); sendWS({ type: 'p2p', to: userId, data: { kind: 'want', blobId: w.meta.id } }); scheduleWantRetry(w, 15000); if (!w.relay && !w.relayTimer) scheduleRelayRetry(w, RELAY_WAIT_MS); } });
  }
  function retryAllWants() { p2pWants.forEach((w) => { if (ui.wsReady) { clearTimeout(w.timer); sendWS({ type: 'p2p', to: w.senderId, data: { kind: 'want', blobId: w.meta.id } }); scheduleWantRetry(w, 15000); } }); }
  function waitIceGathering(pc, ms) {
    return new Promise((resolve) => {
      if (pc.iceGatheringState === 'complete') { resolve(); return; }
      let done = false;
      const fin = () => { if (done) return; done = true; clearTimeout(t); try { pc.removeEventListener('icegatheringstatechange', onState); } catch (e) { /* нет */ } resolve(); };
      const onState = () => { if (pc.iceGatheringState === 'complete') fin(); };
      const t = setTimeout(fin, ms || 2000);
      try { pc.addEventListener('icegatheringstatechange', onState); } catch (e) { fin(); }
    });
  }
  function closeP2P(ses) {
    if (!ses) return;
    clearTimeout(ses.timer);
    if (p2pSessions.get(ses.tid) === ses) p2pSessions.delete(ses.tid);
    try { if (ses.dc) ses.dc.close(); } catch (e) { /* уже закрыт */ }
    try { ses.pc.close(); } catch (e) { /* уже закрыт */ }
  }
  async function serveBlob(requesterId, blobId, blob) {
    let pc;
    try { pc = new RTCPeerConnection(RTC_CONFIG); } catch (e) { return; }
    const tid = newTid();
    const ses = { tid, pc, role: 'sender', blobId, requesterId, dc: null, timer: null };
    p2pSessions.set(tid, ses);
    ses.timer = setTimeout(() => closeP2P(ses), 120000);
    try {
      const dc = pc.createDataChannel('mmfile', { ordered: true });
      dc.binaryType = 'arraybuffer';
      ses.dc = dc;
      let started = false;
      dc.onopen = async () => {
        if (started) return; started = true;
        try {
          dc.send(JSON.stringify({ t: 'begin', size: blob.size, mime: blob.type || '' }));
          const buf = await blob.arrayBuffer();
          const total = buf.byteLength; let offset = 0;
          const pump = () => {
            try {
              while (offset < total) {
                if (dc.bufferedAmount > 4 * 1024 * 1024) {
                  dc.bufferedAmountLowThreshold = 1024 * 1024;
                  dc.onbufferedamountlow = () => { dc.onbufferedamountlow = null; pump(); };
                  return;
                }
                const end = Math.min(total, offset + P2P_CHUNK);
                dc.send(buf.slice(offset, end));
                offset = end;
              }
              dc.send(JSON.stringify({ t: 'end' }));
            } catch (e) { closeP2P(ses); }
          };
          pump();
        } catch (e) { closeP2P(ses); }
      };
      dc.onclose = () => { clearTimeout(ses.timer); ses.timer = setTimeout(() => closeP2P(ses), 5000); };
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') closeP2P(ses); };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitIceGathering(pc, 3500);
      sendWS({ type: 'p2p', to: requesterId, data: { kind: 'offer', tid, blobId, sdp: pc.localDescription.sdp } });
    } catch (e) { closeP2P(ses); }
  }
  async function storeReceivedBlob(id, blob, meta) {
    try {
      await blobStore.put(id, blob, meta);
    } catch (e) {
      failBlobNodes(id, 'Не удалось сохранить файл локально');
      return;
    }
    const old = blobUrls.get(id);
    if (old) { try { URL.revokeObjectURL(old); } catch (e) { /* нет */ } }
    blobUrls.set(id, URL.createObjectURL(blob));
    paintBlobNodes(id);
  }
  async function finishReceive(ses) {
    const w = p2pWants.get(ses.blobId);
    const meta = w ? Object.assign({}, w.meta) : { id: ses.blobId, kind: 'file', name: 'файл', mime: ses.begin && ses.begin.mime || 'application/octet-stream', size: 0 };
    const blob = new Blob(ses.chunks, { type: meta.mime || (ses.begin && ses.begin.mime) || 'application/octet-stream' });
    closeP2P(ses);
    finishWant(ses.blobId);
    await storeReceivedBlob(ses.blobId, blob, meta);
  }
  async function finishRelayReceive(w, r) {
    const id = w.meta.id;
    const meta = Object.assign({}, w.meta, { mime: r.mime || w.meta.mime || 'application/octet-stream', name: r.name || w.meta.name || 'файл' });
    const blob = new Blob(r.chunks, { type: meta.mime });
    p2pSessions.forEach((s) => { if (s.blobId === id) closeP2P(s); });
    finishWant(id);
    await storeReceivedBlob(id, blob, meta);
  }
  function handleRelay(from, d) {
    if (!d || typeof d !== 'object') return;
    const blobId = String(d.blobId || '');
    const w = p2pWants.get(blobId);
    if (!w || blobUrls.has(blobId)) return;
    if ((Number(from) || 0) !== w.senderId) return;
    const tid = String(d.tid || '');
    if (!tid) return;
    let r = w.relay;
    if (!r) {
      r = w.relay = { tid, chunks: [], got: 0, total: Math.max(0, Number(d.total) || 0), mime: String(d.mime || ''), name: String(d.name || ''), timer: null };
      clearTimeout(w.relayTimer); w.relayTimer = null;
      // Незавершённый поток забываем, чтобы можно было запросить файл заново.
      r.timer = setTimeout(() => { if (w.relay === r) w.relay = null; }, 30000);
    }
    if (r.tid !== tid) return;
    if (typeof d.chunk === 'string' && d.chunk) {
      try { const part = b64ToBytes(d.chunk); r.chunks.push(part); r.got += part.byteLength; } catch (e) { return; }
    }
    if (d.done) {
      if (r.timer) clearTimeout(r.timer);
      const need = r.total || r.got;
      if (r.got !== need) { if (w.relay === r) w.relay = null; scheduleRelayRetry(w, 3000); return; }
      finishRelayReceive(w, r).catch(() => {});
    }
  }
  async function relayServe(requesterId, blobId) {
    if (!/^[a-f0-9]{16,64}$/i.test(blobId)) return;
    let rec = null;
    try { rec = await blobStore.get(blobId); } catch (e) { rec = null; }
    if (!rec || !rec.blob) return;
    const blob = rec.blob;
    if (!blob.size || blob.size > RELAY_MAX) return; // большие файлы передаются только напрямую
    let bytes;
    try { bytes = new Uint8Array(await blob.arrayBuffer()); } catch (e) { return; }
    const meta = rec.meta || {};
    const tid = newTid();
    const total = bytes.byteLength;
    const count = Math.max(1, Math.ceil(total / RELAY_CHUNK));
    for (let i = 0; i < count; i++) {
      const part = bytes.subarray(i * RELAY_CHUNK, Math.min(total, (i + 1) * RELAY_CHUNK));
      const sent = sendWS({
        type: 'relay', to: requesterId,
        data: { blobId, tid, seq: i, total, mime: meta.mime || blob.type || 'application/octet-stream', name: meta.name || '', chunk: bytesToB64(part), done: i === count - 1 }
      });
      if (!sent) return;
      let guard = 0;
      while (ws && ws.readyState === 1 && ws.bufferedAmount > 512 * 1024 && guard++ < 80) await new Promise((res) => setTimeout(res, 40));
    }
  }
  async function acceptP2POffer(from, d) {
    const blobId = String(d.blobId || ''), tid = String(d.tid || '');
    if (!/^[a-f0-9]{16,64}$/i.test(blobId) || !tid || typeof d.sdp !== 'string' || d.sdp.length > P2P_MSG_MAX) return;
    if (!p2pWants.has(blobId)) return;
    p2pSessions.forEach((s) => { if (s.role === 'receiver' && s.blobId === blobId) closeP2P(s); });
    let pc;
    try { pc = new RTCPeerConnection(RTC_CONFIG); } catch (e) { return; }
    const ses = { tid, pc, role: 'receiver', blobId, dc: null, timer: null, chunks: [], got: 0, begin: null };
    p2pSessions.set(tid, ses);
    ses.timer = setTimeout(() => closeP2P(ses), 120000);
    try {
      pc.ondatachannel = (ev) => {
        const dc = ev.channel; ses.dc = dc; dc.binaryType = 'arraybuffer';
        dc.onmessage = (me) => {
          const data = me.data;
          if (typeof data === 'string') {
            let j = null; try { j = JSON.parse(data); } catch (e) { return; }
            if (j && j.t === 'begin') { ses.begin = j; return; }
            if (j && j.t === 'end') { finishReceive(ses).catch(() => closeP2P(ses)); return; }
          } else {
            const buf = data instanceof ArrayBuffer ? data : (data && data.buffer ? data.buffer : null);
            if (buf) { ses.chunks.push(buf); ses.got += buf.byteLength; }
          }
        };
        dc.onerror = () => closeP2P(ses);
      };
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') closeP2P(ses); };
      await pc.setRemoteDescription({ type: 'offer', sdp: d.sdp });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitIceGathering(pc, 3500);
      sendWS({ type: 'p2p', to: from, data: { kind: 'answer', tid, blobId, sdp: pc.localDescription.sdp } });
    } catch (e) { closeP2P(ses); }
  }
  async function acceptP2PAnswer(from, d) {
    const ses = p2pSessions.get(String(d.tid || ''));
    if (!ses || ses.role !== 'sender' || typeof d.sdp !== 'string' || d.sdp.length > P2P_MSG_MAX) return;
    try { await ses.pc.setRemoteDescription({ type: 'answer', sdp: d.sdp }); } catch (e) { closeP2P(ses); }
  }
  async function handleP2P(from, d) {
    if (!d || typeof d !== 'object' || !d.kind) return;
    const senderId = Number(from) || 0;
    if (!senderId) return;
    if (d.kind === 'want') {
      const blobId = String(d.blobId || '');
      if (!/^[a-f0-9]{16,64}$/i.test(blobId)) return;
      let rec = null;
      try { rec = await blobStore.get(blobId); } catch (e) { rec = null; }
      // Файла нет на этом устройстве — молчим и не мешаем: его может отдать другое устройство
      // того же аккаунта (например, ПК-приложение, с которого файл отправлен).
      if (!rec || !rec.blob) return;
      await serveBlob(senderId, blobId, rec.blob);
      return;
    }
    if (d.kind === 'relay-request') {
      // Получатель не смог соединиться напрямую — отдаём небольшой файл кусками через сервер.
      await relayServe(senderId, String(d.blobId || ''));
      return;
    }
    if (d.kind === 'unavailable') {
      // Ответ «нет файла» от одного из устройств отправителя не обрывает ожидание:
      // файл может прийти с другого его устройства.
      return;
    }
    if (d.kind === 'offer') { await acceptP2POffer(senderId, d); return; }
    if (d.kind === 'answer') { await acceptP2PAnswer(senderId, d); return; }
    if (d.kind === 'cancel') { const ses = p2pSessions.get(String(d.tid || '')); if (ses) closeP2P(ses); }
  }

  /* ---------- Отправка файлов, фото, видео и стикеров ---------- */
  // Вложения отправляются в облачное хранилище (TeraBox-совместимый адаптер, тестовый режим):
  // байты загружаются на сервер по /api/cloud/files, получатель скачивает их по cloudId.
  function attachmentSendingEnabled() { return NATIVE || !!(data.cloud && data.cloud.enabled); }
  async function uploadCloudFile(file, kind, name) {
    const q = '?name=' + encodeURIComponent(name) + '&kind=' + encodeURIComponent(kind);
    const headers = { 'Content-Type': file.type || (kind === 'image' || kind === 'sticker' ? 'image/png' : kind === 'video' ? 'video/mp4' : 'application/octet-stream') };
    if (NATIVE) { const t = authToken(); if (t) headers.Authorization = 'Bearer ' + t; }
    let res;
    try { res = await fetch(apiUrl('/api/cloud/files' + q), { method: 'POST', credentials: NATIVE ? 'omit' : 'same-origin', headers, body: file }); }
    catch (e) { throw new Error('Не удалось связаться с сервером. Проверьте подключение к интернету.'); }
    let json = null;
    try { json = await res.json(); } catch (e) { /* не JSON */ }
    if (!res.ok) throw new Error((json && json.error && json.error.message) || ('Не удалось загрузить файл в облако (' + res.status + ').'));
    if (!json || !json.file) throw new Error('Сервер не вернул информацию о загруженном файле.');
    return json.file;
  }
  async function downloadCloudAttachment(el, id, cloudId) {
    const meta = { id, kind: el.dataset.kind || 'file', name: el.dataset.name || 'файл', mime: el.dataset.mime || '', size: Number(el.dataset.size) || 0, cloudId };
    el.classList.add('is-loading');
    try {
      const headers = {};
      if (NATIVE) { const t = authToken(); if (t) headers.Authorization = 'Bearer ' + t; }
      let res;
      try { res = await fetch(apiUrl('/api/cloud/files/' + cloudId), { credentials: NATIVE ? 'omit' : 'same-origin', headers }); }
      catch (e) { throw new Error('Не удалось связаться с сервером. Проверьте подключение к интернету.'); }
      if (!res.ok) {
        let msg = 'Не удалось скачать файл из облака (' + res.status + ').';
        try { const j = await res.json(); if (j && j.error && j.error.message) msg = j.error.message; } catch (e) { /* не JSON */ }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const fullMeta = Object.assign({}, meta, { mime: meta.mime || blob.type || 'application/octet-stream' });
      try { await blobStore.put(id, blob, fullMeta); } catch (e) { /* кэш недоступен — покажем из памяти */ }
      const old = blobUrls.get(id); if (old) { try { URL.revokeObjectURL(old); } catch (e) { /* нет */ } }
      blobUrls.set(id, URL.createObjectURL(blob));
      paintBlobNodes(id);
    } catch (err) {
      attachmentError(el, (err && err.message) || 'Не удалось скачать файл из облака');
    }
  }
  let attachTarget = null;
  function pickAttachment(ctx, asSticker) {
    if (!attachmentSendingEnabled()) return;
    attachTarget = { ctx: ctx || 'chat', sticker: !!asSticker };
    let inp = $('#attachFile');
    if (!inp) {
      inp = document.createElement('input');
      inp.type = 'file'; inp.id = 'attachFile'; inp.hidden = true;
      document.body.appendChild(inp);
      inp.addEventListener('change', onAttachPicked);
    }
    inp.accept = asSticker ? 'image/*' : '';
    inp.multiple = !asSticker;
    inp.value = '';
    inp.click();
  }
  function syncAttachmentButtons() {
    const on = attachmentSendingEnabled();
    $$('.attach-btn').forEach((el) => { el.hidden = !on; });
  }
  async function onAttachPicked(e) {
    const inp = e.target;
    const files = Array.from(inp.files || []);
    const tgt = attachTarget;
    inp.value = '';
    if (!files.length || !tgt) return;
    for (const file of files) await sendFileAttachment(tgt, file);
  }
  async function sendFileAttachment(tgt, file) {
    if (!attachmentSendingEnabled()) return;
    const kind = attachmentKind(file, tgt.sticker);
    if (!kind) { showToast({ title: 'Стикер должен быть картинкой', text: 'Выберите PNG, JPG, WebP или GIF.' }); return; }
    if (!file.size) { showToast({ title: 'Пустой файл', text: 'Выберите другой файл.' }); return; }
    const cloud = data.cloud && data.cloud.enabled ? data.cloud : null;
    const limit = cloud ? cloud.maxFileSize : ATTACH_LIMIT;
    if (file.size > limit) {
      const mb = Math.max(1, Math.round(limit / (1024 * 1024)));
      showToast({ title: 'Файл слишком большой', text: cloud ? ('Максимум ' + mb + ' МБ — файл загружается в облако ' + cloud.label + '.') : 'Максимум 2 ГБ — файлы передаются напрямую с вашего устройства.' });
      return;
    }
    if (tgt.ctx === 'chat' && !activeChat()) { showToast({ title: 'Откройте чат', text: 'Выберите чат, в который отправить файл.' }); return; }
    const id = newBlobId();
    const name = (file.name || (kind === 'sticker' ? 'Стикер' : 'Файл')).slice(0, 140);
    const mime = String(file.type || (kind === 'sticker' || kind === 'image' ? 'image/png' : kind === 'video' ? 'video/mp4' : 'application/octet-stream')).slice(0, 100);
    const meta = { id, kind, name, size: file.size, mime };
    if (cloud) {
      let uploaded = null;
      try { uploaded = await uploadCloudFile(file, kind, name); }
      catch (err) { showToast({ title: 'Не удалось загрузить файл в облако', text: err.message }); return; }
      meta.cloudId = uploaded.cloudId;
      meta.mime = uploaded.mime || mime;
    }
    try {
      await blobStore.put(id, file, meta);
      if (!blobUrls.has(id)) blobUrls.set(id, URL.createObjectURL(file));
    } catch (err) {
      if (!cloud) { showToast({ title: 'Не удалось сохранить файл локально', text: 'Проверьте свободное место на устройстве.' }); return; }
    }
    let ok = false;
    if (tgt.ctx === 'channel') ok = await sendChannelPost(meta);
    else if (tgt.ctx === 'server') ok = await sendServerMessage(meta);
    else ok = await sendMessage(meta);
    if (!ok) await blobStore.remove(id).catch(() => {});
  }

  /* ================= События ================= */
  document.addEventListener('submit', (e) => {
    if (e.target.id === 'loginForm') submitLogin(e);
    else if (e.target.id === 'registerForm') submitRegister(e);
    else if (e.target.id === 'composer') { e.preventDefault(); sendMessage(); }
    else if (e.target.id === 'channelComposer') { e.preventDefault(); sendChannelPost(); }
    else if (e.target.id === 'serverComposer') { e.preventDefault(); sendServerMessage(); }
    else if (e.target.id === 'callTextForm') { e.preventDefault(); sendCallText(); }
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
      case 'attach-file': pickAttachment(t.dataset.ctx || 'chat', false); break;
      case 'attach-sticker': pickAttachment(t.dataset.ctx || 'chat', true); break;
      case 'attach-retry': {
        const box = t.closest('.attach');
        if (box) { box.classList.remove('is-error'); box.dataset.binding = '0'; box.dataset.bound = '0'; bindAttachment(box).catch(() => {}); }
        break;
      }
      case 'open-chat': openChat(Number(t.dataset.id)); break;
      case 'open-user': openUserChat(Number(t.dataset.id)); break;
      case 'open-bot': closePane(); openUserChat(Number(t.dataset.user)); break;
      case 'create-bot': createBot(); break;
      case 'delete-bot': deleteBot(Number(t.dataset.id)); break;
      case 'open-bot-builder': openBotBuilder(Number(t.dataset.id)); break;
      case 'bot-builder-back': openPane('settings'); break;
      case 'bot-toggle-enabled': {
        if (ui.botBuilder && ui.botBuilder.scenario) { ui.botBuilder.scenario.enabled = !ui.botBuilder.scenario.enabled; renderPane(); }
        break;
      }
      case 'bot-add-step': botAddStep(t.dataset.type || 'message'); break;
      case 'bot-del-step': botDeleteStep(t.dataset.step || ''); break;
      case 'bot-add-button': botAddButton(t.dataset.step || ''); break;
      case 'bot-del-button': botDeleteButton(t.dataset.step || '', Number(t.dataset.index)); break;
      case 'bot-save-scenario': saveBotScenario(false); break;
      case 'bot-test-scenario': saveBotScenario(true); break;
      case 'bot-button': sendMessage(null, t.dataset.label || ''); break;
      case 'copy-bot-token': {
        const tok = ui.botToken || '';
        copyText(tok).then((ok) => showToast({ title: ok ? 'Токен скопирован' : 'Не удалось скопировать', text: ok ? 'Передайте его только своему боту.' : tok }));
        break;
      }
      case 'to-people': showScreen('people'); break;
      case 'to-channels': showScreen('channels'); break;
      case 'to-communities': showScreen('communities'); break;
      case 'to-servers': showScreen('servers'); break;
      case 'to-admin': showScreen('admin'); break;
      case 'open-server': openServer(Number(t.dataset.id)); break;
      case 'server-join': joinServerById(Number(t.dataset.id)); break;
      case 'server-back': ui.serverId = null; ui.serverChannelId = null; ui.serverMembersOpen = false; showScreen('servers'); break;
      case 'server-open-channel': openServerChannel(Number(t.dataset.id)); break;
      case 'server-copy-invite': {
        const sv = data.servers.get(ui.serverId); if (!sv || !sv.inviteCode) break;
        const link = serverInviteLink(sv);
        copyText(link).then((ok) => showToast({ title: ok ? 'Ссылка-приглашение скопирована' : 'Не удалось скопировать', text: ok ? link : 'Скопируйте вручную: ' + link + ' (код: ' + sv.inviteCode + ')' }));
        break;
      }
      case 'server-toggle-members': {
        const sv = data.servers.get(ui.serverId); if (!sv || !sv.isMember) break;
        ui.serverMembersOpen = !ui.serverMembersOpen;
        if (ui.serverMembersOpen && !(data.serverMembers.get(sv.id) || sv.members || []).length) {
          api('GET', '/api/servers/' + sv.id).then((res) => { if (res.server && res.server.members) { setServerMembers(sv.id, res.server.members); renderServerMembers(); } }).catch(() => {});
        }
        renderServerView({ keepScroll: true });
        const b = ui.serverMembersOpen ? $('#serverMembers .icon-btn') : $('#serverChannelHead [data-action="server-toggle-members"]'); if (b) b.focus({ preventScroll: true });
        break;
      }
      case 'server-channel-new-open': ui.svChannelTitle = ''; ui.svChannelDesc = ''; openPane('serverChannel'); break;
      case 'server-edit-open': {
        const sv = data.servers.get(ui.serverId); if (!sv) break;
        ui.svEditTitle = sv.title || ''; ui.svEditDesc = sv.description || ''; ui.svEditColor = sv.color || CH_COLORS[0]; ui.svEditTag = sv.tag || '';
        openPane('serverEdit');
        break;
      }
      case 'toggle-tag': {
        const tOpts = data.tagOptions || { enabled: true };
        api('PATCH', '/api/me/tag', { enabled: !tOpts.enabled }).then((res) => {
          if (res.tagOptions) data.tagOptions = res.tagOptions;
          if (res.user) { data.user = Object.assign({}, data.user, res.user); renderChip(); }
          if (ui.pane === 'settings') renderPane();
          showToast({ title: (!tOpts.enabled ? 'Тег включён' : 'Тег выключен'), text: (!tOpts.enabled ? 'Тег будет показываться рядом с вашим именем.' : 'Тег скрыт и больше не показывается рядом с именем.') });
        }).catch((err) => showToast({ title: 'Не удалось изменить настройку тега', text: err.message }));
        break;
      }
      case 'toggle-hidden-people': {
        const next = !(data.user && data.user.hiddenFromPeople);
        api('PATCH', '/api/me', { hiddenFromPeople: next }).then((res) => {
          if (res.user) { data.user = Object.assign({}, data.user, res.user); upsertUser(data.user); renderChip(); }
          if (ui.pane === 'settings') renderPane();
          if (ui.screen === 'people') renderPeople();
          showToast({ title: next ? 'Вы скрыты из «Люди»' : 'Вы снова видны в «Люди»', text: next ? 'Другие пользователи не увидят вас в списке. Написать вам можно по ссылке-приглашению.' : 'Вы снова отображаетесь в разделе «Люди».' });
        }).catch((err) => showToast({ title: 'Не удалось изменить настройку', text: err.message }));
        break;
      }
      case 'tag-select': {
        const serverId = Number(t.dataset.id) || null;
        api('PATCH', '/api/me/tag', { serverId }).then((res) => {
          if (res.tagOptions) data.tagOptions = res.tagOptions;
          if (res.user) { data.user = Object.assign({}, data.user, res.user); renderChip(); }
          if (ui.pane === 'settings') renderPane();
          const picked = serverId && data.tagOptions ? data.tagOptions.tags.find((x) => x.serverId === serverId) : null;
          showToast({ title: picked ? 'Тег выбран' : 'Тег убран', text: picked ? 'Рядом с вашим именем появится «' + picked.tag + '».' : 'Тег сервера больше не показывается рядом с именем.' });
        }).catch((err) => showToast({ title: 'Не удалось выбрать тег', text: err.message }));
        break;
      }
      case 'server-leave': leaveServer(); break;
      case 'server-delete': deleteServer(); break;
      case 'load-older-server': loadOlderServerMessages(); break;
      case 'server-member-role': serverMemberRole(Number(t.dataset.id), t.dataset.role === 'admin' ? 'admin' : 'member'); break;
      case 'server-member-kick': serverMemberKick(Number(t.dataset.id)); break;
      case 'open-create-server-pane': ui.svTitle = ''; ui.svDesc = ''; ui.svTag = ''; ui.svColor = CH_COLORS[0]; openPane('server'); break;
      case 'open-join-server-pane': ui.svCode = ''; openPane('serverJoin'); break;
      case 'set-srv-color': ui.svColor = t.dataset.color; renderPane(); focusPaneSel('.swatch[data-action="set-srv-color"][data-color="' + ui.svColor + '"]'); break;
      case 'set-srv-edit-color': ui.svEditColor = t.dataset.color; renderPane(); focusPaneSel('.swatch[data-action="set-srv-edit-color"][data-color="' + ui.svEditColor + '"]'); break;
      case 'create-server': createServer(); break;
      case 'join-server-by-code': submitJoinServer(); break;
      case 'save-server-edit': saveServerEdit(); break;
      case 'create-server-channel': createServerChannel(); break;
      case 'call-start': startCall(t.dataset.type || 'audio', Number(t.dataset.user)); break;
      case 'call-accept': acceptCall(); break;
      case 'call-decline': declineCall(); break;
      case 'call-end': endCallNow(); break;
      case 'call-mute': toggleCallMute(); break;
      case 'call-cam': toggleCallCam(); break;
      case 'admin-tab': ui.adminTab = t.dataset.tab || 'overview'; ui.adminConfirm = null; renderAdmin(); break;
      case 'admin-refresh': loadAdmin(); break;
      case 'admin-toggle-admin': adminToggleAdmin(Number(t.dataset.id), t.dataset.on !== '1'); break;
      case 'admin-toggle-ban': adminToggleBan(Number(t.dataset.id), t.dataset.ban !== '1'); break;
      case 'admin-delete-content': adminDeleteContent(t.dataset.kind, Number(t.dataset.id)); break;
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
      case 'toggle-notifications':
        prefs.notifications = !prefs.notifications; savePrefs(); renderPane(); focusPaneId('swNotif');
        if (prefs.notifications) { ensureNotifyPermission(); if (!NATIVE && typeof Notification !== 'undefined' && Notification.permission === 'granted') systemNotify('Modern messenger', 'Уведомления включены — сообщения будут показываться здесь.', {}); }
        break;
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
  document.addEventListener('change', (e) => {
    const t = e.target; if (!t || !t.dataset) return;
    if (t.dataset.botStep) updateBotBuilderField(t);
  });
  document.addEventListener('input', (e) => {
    const t = e.target; if (!t) return;
    if (t.dataset && t.dataset.botStep) { updateBotBuilderField(t); return; }
    if (t.id === 'msgInput') {
      autoGrow();
      const chat = activeChat();
      if (chat) {
        if (t.value.trim()) { data.drafts.set(chat.id, t.value); inputTypingState(true); }
        else { data.drafts.delete(chat.id); inputTypingState(false); }
      }
    } else if (t.id === 'channelInput') { autoGrowChannel(); }
    else if (t.id === 'serverInput') { autoGrowServer(); }
    else if (t.id === 'callTextInput') { ui.callDraft = t.value; }
    else if (t.id === 'serversSearch') { ui.serversQ = t.value.trim(); loadServers(ui.serversQ); }
    else if (t.id === 'srvTitle') { ui.svTitle = t.value; t.removeAttribute('aria-invalid'); const err = $('#srvErr'); if (err) err.textContent = ''; }
    else if (t.id === 'srvTag') { ui.svTag = t.value; t.removeAttribute('aria-invalid'); const err = $('#srvErr'); if (err) err.textContent = ''; }
    else if (t.id === 'srvEditTag') { ui.svEditTag = t.value; t.removeAttribute('aria-invalid'); const err = $('#srvEditErr'); if (err) err.textContent = ''; }
    else if (t.id === 'srvDesc') { ui.svDesc = t.value; }
    else if (t.id === 'srvCode') { ui.svCode = t.value; t.removeAttribute('aria-invalid'); const err = $('#srvJoinErr'); if (err) err.textContent = ''; }
    else if (t.id === 'srvEditTitle') { ui.svEditTitle = t.value; t.removeAttribute('aria-invalid'); const err = $('#srvEditErr'); if (err) err.textContent = ''; }
    else if (t.id === 'srvEditDesc') { ui.svEditDesc = t.value; }
    else if (t.id === 'srvChannelTitle') { ui.svChannelTitle = t.value; t.removeAttribute('aria-invalid'); const err = $('#srvChannelErr'); if (err) err.textContent = ''; }
    else if (t.id === 'srvChannelDesc') { ui.svChannelDesc = t.value; }
    else if (t.id === 'adminUserSearch') {
      ui.adminQ = t.value.trim();
      clearTimeout(ui.adminSearchTimer);
      ui.adminSearchTimer = setTimeout(() => {
        if (ui.screen !== 'admin' || ui.adminTab !== 'users') return;
        api('GET', '/api/admin/users' + (ui.adminQ ? '?q=' + encodeURIComponent(ui.adminQ) : ''))
          .then((res) => { ui.adminUsers = res.users || []; const box = $('#adminBody'); if (box && ui.adminTab === 'users' && ui.screen === 'admin') { const inp = $('#adminUserSearch'); const pos = inp ? inp.selectionStart : null; box.innerHTML = adminUsersHTML(); const inp2 = $('#adminUserSearch'); if (inp2) { inp2.focus(); try { if (pos != null) inp2.setSelectionRange(pos, pos); } catch (e) {} } } })
          .catch(() => {});
      }, 220);
    }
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
      if (ui.screen === 'serverView') { if (ui.serverMembersOpen) { ui.serverMembersOpen = false; renderServerView({ keepScroll: true }); return; } showScreen('servers'); return; }
      if (ui.screen === 'admin') { showScreen('start'); return; }
      if (ui.screen === 'hub' && $('#hub').classList.contains('chat-open') && window.matchMedia('(max-width: 819px)').matches) $('#hub').classList.remove('chat-open');
      return;
    }
    if (e.altKey && e.code === 'KeyC') { e.preventDefault(); if (ui.charms) closeCharms(); else if (ui.pane) closePane(); else openCharms(); return; }
    const t = e.target;
    if (t && t.id === 'msgInput') { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage(); } return; }
    if (t && t.id === 'channelInput') { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendChannelPost(); } return; }
    if (t && t.id === 'serverInput') { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendServerMessage(); } return; }
    if (t && t.id === 'srvTitle' && e.key === 'Enter') { e.preventDefault(); const b = $('#createServerBtn'); if (b) b.click(); return; }
    if (t && t.id === 'srvCode' && e.key === 'Enter') { e.preventDefault(); const b = $('#joinServerBtn'); if (b) b.click(); return; }
    if (t && t.id === 'srvEditTitle' && e.key === 'Enter') { e.preventDefault(); const b = $('#saveServerEditBtn'); if (b) b.click(); return; }
    if (t && t.id === 'srvChannelTitle' && e.key === 'Enter') { e.preventDefault(); const b = $('#createServerChannelBtn'); if (b) b.click(); return; }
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
    else { maybeMarkRead(); maybeMarkChannelRead(); maybeMarkServerChannelRead(); if (data.user) { refreshChats().catch(() => {}); loadChannels('').catch(() => {}); loadCommunities('').catch(() => {}); loadServers('').catch(() => {}); } }
  });
  window.addEventListener('beforeunload', () => { stopPersistedTyping(); if (ui.call) { sendWS({ type: 'call:end', callId: ui.call.id }); } });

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
    syncAttachmentButtons();
    // ПК-приложение: клик по системному уведомлению открывает нужный чат.
    try { if (window.MMDesktop && typeof window.MMDesktop.onOpenChat === 'function') window.MMDesktop.onOpenChat((chatId) => window.__mmOpenChatFromNative(chatId)); } catch (e) { /* нет моста */ }
    setAuthMode('login');
    setInterval(tickClock, 15000);
    setInterval(flipTiles, 8000);
    setInterval(() => { if (ui.screen === 'hub' && activeChat() && ui.wsReady) maybeMarkRead(); if (ui.screen === 'channelView' && ui.wsReady) maybeMarkChannelRead(); if (ui.screen === 'serverView' && ui.wsReady) maybeMarkServerChannelRead(); }, 5000);
    bootstrap();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();