'use strict';
// Облачное хранилище вложений: TeraBox-совместимый адаптер.
// Два режима работы:
//  1) terabox — если заданы TERABOX_NDUS и TERABOX_JSTOKEN (неофициальный API TeraBox через terabox-upload-tool):
//     байты файлов лежат в аккаунте TeraBox, в базе мессенджера — только метаданные (storage='terabox', remote_key, remote_id);
//  2) test — тестовый режим: байты файлов лежат в базе (таблица cloud_files, storage='test').

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const KINDS = ['image', 'video', 'file', 'sticker'];
const MIME_EXT = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif',
  'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov', 'video/x-msvideo': '.avi', 'video/3gpp': '.3gp',
  'audio/mpeg': '.mp3', 'audio/ogg': '.ogg', 'audio/wav': '.wav', 'application/pdf': '.pdf'
};

function envNum(name, def, min) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= min ? Math.floor(n) : def;
}

function envMb(name, def) { return envNum(name, def, 1); }
function envDays(name, def) { return envNum(name, def, 0); }

function httpError(status, code, message) {
  const e = new Error(message);
  e.status = status;
  e.code = code;
  return e;
}

// Определяем тип картинки по сигнатуре файла.
function detectImageMime(buf) {
  if (!buf || !buf.length) return null;
  if (buf.length >= 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47 && buf[4] === 0x0D && buf[5] === 0x0A && buf[6] === 0x1A && buf[7] === 0x0A) return 'image/png';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length >= 6 && buf.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  if (buf.length >= 4 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.length >= 12 && buf.toString('latin1', 8, 12) === 'WAVE') return 'audio/wav';
  if (buf.length >= 4 && buf.toString('latin1', 0, 4) === 'OggS') return 'audio/ogg';
  if (buf.length >= 4 && buf.toString('latin1', 0, 4) === 'fLaC') return 'audio/flac';
  return null;
}

function detectVideoMime(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf.toString('latin1', 4, 8) === 'ftyp') {
    const brand = buf.toString('latin1', 8, 12);
    if (brand === 'qt  ') return 'video/quicktime';
    if (brand === 'M4V ' || brand === 'M4VH' || brand === 'M4VP') return 'video/x-m4v';
    if (brand === '3gp4' || brand === '3gp5' || brand === '3g2a') return 'video/3gpp';
    return 'video/mp4';
  }
  if (buf[0] === 0x1A && buf[1] === 0x45 && buf[2] === 0xDF && buf[3] === 0xA3) return 'video/webm';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'AVI ') return 'video/x-msvideo';
  return null;
}

function cleanName(raw, fallback) {
  const s = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, '').trim() : '';
  return (s || fallback || 'файл').slice(0, 140);
}

// Расширение для имени файла в TeraBox: из исходного имени (латиница/цифры) или по MIME.
function sanitizeExt(name, mime) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(String(name || ''));
  if (m) return '.' + m[1].toLowerCase();
  return MIME_EXT[mime] || '';
}

// Достаём jsToken и bdstoken из HTML страницы TeraBox (/main): в ней есть встроенный скрипт
//   "jsToken":"function%20fn%28a%29%7Bwindow.jsToken%20%3D%20a%7D%3Bfn%28%22<токен>%22%29"
// Это настоящий jsToken для API (cookie jstoken2 для precreate не подходит — TeraBox отвечает "need verify").
function extractTeraboxTokens(html) {
  const src = String(html || '');
  let jsToken = '';
  const m = /"jsToken"\s*:\s*"([^"]+)"/.exec(src);
  if (m) {
    let dec = m[1];
    try { dec = decodeURIComponent(m[1]); } catch (_) { /* оставляем как есть */ }
    const fm = /fn\(\s*["']([^"']+)["']/.exec(dec);
    if (fm) jsToken = fm[1];
  }
  const bt = /"bdstoken"\s*:\s*"([^"]+)"/.exec(src);
  return { jsToken, bdstoken: bt ? bt[1] : '' };
}

const TB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TB_SESSION_TTL_MS = 10 * 60 * 1000;

// Подпись ссылки скачивания TeraBox (алгоритм из terabox-upload-tool, MIT).
function tbGenerateSign(s1, s2) {
  try {
    const p = new Uint8Array(256), a = new Uint8Array(256), result = [];
    for (let i = 0; i < 256; i++) { a[i] = s1.charCodeAt(i % s1.length); p[i] = i; }
    let j = 0;
    for (let i = 0; i < 256; i++) {
      j = (j + p[i] + a[i]) % 256;
      const tmp = p[i]; p[i] = p[j]; p[j] = tmp;
    }
    let i = 0; j = 0;
    for (let q = 0; q < s2.length; q++) {
      i = (i + 1) % 256;
      j = (j + p[i]) % 256;
      const tmp = p[i]; p[i] = p[j]; p[j] = tmp;
      result.push(s2.charCodeAt(q) ^ p[(p[i] + p[j]) % 256]);
    }
    return Buffer.from(result).toString('base64');
  } catch (_) { return null; }
}

function createCloud({ db, options }) {
  options = options || {};
  const remoteDir = String(options.dir || process.env.TERABOX_DIR || '/modern-messenger').replace(/\/+$/, '') || '/modern-messenger';
  const tbCreds = options.terabox || {
    ndus: process.env.TERABOX_NDUS || '',
    jsToken: process.env.TERABOX_JSTOKEN || '',
    appId: process.env.TERABOX_APP_ID || '250528',
    bdstoken: process.env.TERABOX_BDSTOKEN || '',
    browserId: process.env.TERABOX_BROWSER_ID || ''
  };
  const fetchFn = options.fetch || global.fetch;
  const uploaderFactory = options.uploaderFactory || null;
  const injectedUploader = options.teraboxUploader || null;
  let uploader = injectedUploader;
  let uploaderAt = 0;
  let lastCreds = null;
  let initError = null;
  // TeraBox включается, если задан TERABOX_NDUS (и/или передан готовый загрузчик в тестах).
  // jsToken не обязателен: при необходимости он получается со страницы /main по куки ndus.
  const teraboxOn = !!(injectedUploader || tbCreds.ndus);

  async function ensureUploader(force) {
    if (injectedUploader) return injectedUploader;
    if (!teraboxOn) throw httpError(503, 'storage_unavailable', 'TeraBox не настроен на сервере.');
    if (uploader && !force && (Date.now() - uploaderAt) < TB_SESSION_TTL_MS) return uploader;
    let jsToken = tbCreds.jsToken || '';
    let bdstoken = tbCreds.bdstoken || '';
    if (!jsToken || force) {
      const cookieParts = ['ndus=' + tbCreds.ndus, 'lang=ru'];
      if (tbCreds.browserid) cookieParts.push('browserid=' + tbCreds.browserid);
      let html = '';
      try {
        const res = await fetchFn('https://www.terabox.com/main?category=all', {
          headers: { 'User-Agent': TB_UA, Cookie: cookieParts.join('; '), 'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8', Accept: 'text/html,application/xhtml+xml' }
        });
        if (res && res.ok) html = await res.text();
      } catch (err) { initError = err; }
      const tk = extractTeraboxTokens(html);
      if (!tk.jsToken) {
        initError = new Error('jsToken не найден на странице TeraBox');
        throw httpError(502, 'storage_error', 'TeraBox: не удалось получить jsToken — проверьте TERABOX_NDUS (куки аккаунта TeraBox).');
      }
      jsToken = tk.jsToken;
      if (tk.bdstoken) bdstoken = tk.bdstoken;
    }
    const creds = {
      ndus: tbCreds.ndus, jsToken, appId: tbCreds.appId || '250528',
      bdstoken: bdstoken || '', browserId: tbCreds.browserId || ''
    };
    lastCreds = creds;
    if (uploaderFactory) {
      uploader = uploaderFactory(creds);
    } else {
      let TeraboxUploader;
      try { TeraboxUploader = require('terabox-upload-tool'); }
      catch (err) {
        initError = err;
        throw httpError(503, 'storage_unavailable', 'TeraBox: не установлен пакет terabox-upload-tool.');
      }
      uploader = new TeraboxUploader(creds);
    }
    uploaderAt = Date.now();
    return uploader;
  }

  function isVerifyError(res) {
    const m = res && res.message ? (typeof res.message === 'string' ? res.message : JSON.stringify(res.message)) : '';
    return /need verify|verify|jstoken|token/i.test(m);
  }

  async function withUploader(fn) {
    let up = await ensureUploader(false);
    try { return await fn(up); }
    catch (err) {
      if (!isVerifyError(err)) throw err;
      up = await ensureUploader(true);
      return await fn(up);
    }
  }
  const maxFileSize = envMb('CLOUD_MAX_FILE_MB', 10) * 1024 * 1024;
  const quotaPerUser = envMb('CLOUD_QUOTA_MB', teraboxOn ? 2048 : 200) * 1024 * 1024;
  const retentionDays = envDays('CLOUD_RETENTION_DAYS', 30);
  const dbBudgetMb = envMb('CLOUD_DB_BUDGET_MB', 400);
  let remoteDirReady = false;

  function info() {
    if (teraboxOn) {
      return {
        enabled: true, mode: 'terabox', backend: 'terabox', label: 'TeraBox (1 ТБ)',
        note: 'Файлы хранятся в аккаунте TeraBox (неофициальный API), в базе мессенджера — только метаданные.',
        maxFileSize, quotaPerUser, remoteDir
      };
    }
    return {
      enabled: true, mode: 'test', backend: 'test', label: 'TeraBox (тестовый режим)',
      note: initError
        ? 'TeraBox не инициализирован — работает тестовый режим на сервере мессенджера.'
        : 'Тестовый режим: файлы хранятся на сервере мессенджера, а не в самом TeraBox. Официального API загрузки у TeraBox нет.',
      maxFileSize, quotaPerUser, remoteDir
    };
  }

  function toMeta(row) {
    return {
      cloudId: row.id, id: row.id, storage: row.storage,
      remoteKey: row.remote_key || null, remoteId: row.remote_id || null,
      kind: row.kind, name: row.name, mime: row.mime, size: Number(row.size) || 0, sha256: row.sha256,
      url: '/api/cloud/files/' + row.id,
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString()
    };
  }

  async function usage(ownerId) {
    const r = await db.query('select coalesce(sum(size), 0)::bigint as used, count(*)::int as files from cloud_files where owner_id = $1', [ownerId]);
    return { used: Number(r.rows[0].used) || 0, files: r.rows[0].files || 0 };
  }

  function tbErr(res, what) {
    const m = res && res.message ? (typeof res.message === 'string' ? res.message : JSON.stringify(res.message)) : '';
    return httpError(502, 'storage_error', 'TeraBox: не удалось ' + what + (m ? ' (' + m.slice(0, 200) + ')' : '') + '.');
  }

  async function tbEnsureDir(up) {
    if (remoteDirReady) return;
    try { await up.createDirectory(remoteDir); } catch (_) { /* папка уже есть или ошибка проверится при загрузке */ }
    remoteDirReady = true;
  }

  async function tbFindFsId(fsPath, fileName) {
    try {
      const up = await ensureUploader(false);
      const res = await up.fetchFileList(remoteDir);
      if (!res || !res.success) return null;
      const list = (res.data && res.data.list) || [];
      const hit = list.find((x) => x && (x.path === fsPath || (fileName && x.server_filename === fileName)));
      return hit && hit.fs_id != null ? String(hit.fs_id) : null;
    } catch (_) { return null; }
  }

  async function putToTerabox(buf, ext) {
    const remoteName = 'mm_' + crypto.randomUUID() + ext;
    // Библиотека TeraBox берёт имя файла из basename локального пути, поэтому кладём временный файл
    // в отдельную папку с нужным именем — тогда и в облаке файл получит имя mm_<uuid>.<ext>.
    const tmpDir = path.join(os.tmpdir(), 'mm-tb-' + crypto.randomBytes(8).toString('hex'));
    fs.mkdirSync(tmpDir, { recursive: true });
    const tmp = path.join(tmpDir, remoteName);
    fs.writeFileSync(tmp, buf);
    try {
      return await withUploader(async (up) => {
        await tbEnsureDir(up);
        const res = await up.uploadFile(tmp, null, remoteDir);
        if (!res || !res.success) throw tbErr(res, 'загрузить файл');
        const details = res.fileDetails || {};
        const fsPath = details.path || (remoteDir + '/' + remoteName);
        let fsId = details.fs_id != null ? String(details.fs_id) : null;
        if (!fsId) fsId = await tbFindFsId(fsPath, remoteName);
        return { remoteKey: fsPath, remoteId: fsId };
      });
    } finally {
      try { fs.unlinkSync(tmp); } catch (_) { /* уже удалён */ }
      try { fs.rmdirSync(tmpDir); } catch (_) { /* папка уже удалена */ }
    }
  }

  async function put({ ownerId, buf, name, kind, mime }) {
    if (!Buffer.isBuffer(buf) || !buf.length) throw httpError(400, 'validation', 'Пустой файл.');
    if (buf.length > maxFileSize) throw httpError(413, 'too_large', 'Файл больше ' + Math.round(maxFileSize / (1024 * 1024)) + ' МБ — уменьшите файл.');
    const k = KINDS.includes(kind) ? kind : 'file';
    let finalMime = typeof mime === 'string' ? mime.trim().toLowerCase().slice(0, 100) : '';
    if (!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(finalMime)) finalMime = '';
    const img = detectImageMime(buf);
    const vid = detectVideoMime(buf);
    if (k === 'sticker' || k === 'image') {
      if (!img) throw httpError(415, 'bad_image', 'Поддерживаются только JPG, PNG, WebP и GIF.');
      finalMime = img;
    } else if (k === 'video') {
      if (vid) finalMime = vid;
      else if (!finalMime.startsWith('video/')) throw httpError(415, 'bad_video', 'Поддерживаются видео MP4, WebM, MOV, AVI и 3GP.');
    } else {
      if (img) finalMime = img;
      else if (vid) finalMime = vid;
      if (!finalMime) finalMime = 'application/octet-stream';
    }
    const fname = cleanName(name, k === 'sticker' ? 'Стикер' : k === 'image' ? 'Фото' : k === 'video' ? 'Видео' : 'файл');
    const used = await usage(ownerId);
    if (used.used + buf.length > quotaPerUser) {
      throw httpError(413, 'quota_exceeded', 'Закончилось место в облаке: занято ' + Math.round(used.used / (1024 * 1024)) + ' МБ из ' + Math.round(quotaPerUser / (1024 * 1024)) + ' МБ.');
    }
    const sha = crypto.createHash('sha256').update(buf).digest('hex');

    if (teraboxOn) {
      let remote;
      try { remote = await putToTerabox(buf, sanitizeExt(fname, finalMime)); }
      catch (err) {
        if (err && err.status) throw err;
        throw httpError(502, 'storage_error', 'TeraBox: ошибка загрузки — ' + ((err && err.message) || 'неизвестная ошибка'));
      }
      const r = await db.query(
        "insert into cloud_files (owner_id, storage, remote_key, remote_id, name, mime, kind, size, sha256, data) values ($1, 'terabox', $2, $3, $4, $5, $6, $7, $8, null) returning id::int as id, storage, remote_key, remote_id, kind, name, mime, size, sha256, created_at",
        [ownerId, remote.remoteKey, remote.remoteId, fname, finalMime, k, buf.length, sha]);
      return toMeta(r.rows[0]);
    }

    const r = await db.query(
      "insert into cloud_files (owner_id, storage, name, mime, kind, size, sha256, data) values ($1, 'test', $2, $3, $4, $5, $6, $7) returning id::int as id, storage, remote_key, remote_id, kind, name, mime, size, sha256, created_at",
      [ownerId, fname, finalMime, k, buf.length, sha, buf]);
    return toMeta(r.rows[0]);
  }

  async function row(id) {
    const r = await db.query('select id::int as id, owner_id::int as owner_id, storage, remote_key, remote_id, kind, name, mime, size, sha256, created_at from cloud_files where id = $1', [id]);
    return r.rows[0] || null;
  }

  // Ссылка на скачивание для TeraBox: home/info → sign → /api/download → dlink.
  // Используем www.terabox.com (у библиотеки downloadFile зашит 1024terabox.com, который отдаёт пустые данные).
  async function tbGetDownloadLink(fsId, retried) {
    let jsToken = (lastCreds && lastCreds.jsToken) || tbCreds.jsToken || '';
    if (!jsToken) { await ensureUploader(false); jsToken = (lastCreds && lastCreds.jsToken) || ''; }
    const cookie = 'ndus=' + tbCreds.ndus + '; lang=ru' + (tbCreds.browserId ? '; browserid=' + tbCreds.browserId : '');
    const headers = { 'User-Agent': TB_UA, Cookie: cookie, Accept: 'application/json', Referer: 'https://www.terabox.com/main?category=all' };
    let j1 = null;
    try {
      const r1 = await fetchFn('https://www.terabox.com/api/home/info?app_id=250528&web=1&channel=dubox&clienttype=0', { headers });
      if (r1 && r1.ok) j1 = await r1.json();
    } catch (_) { j1 = null; }
    const d = j1 && j1.data;
    if (!d || !d.sign1 || !d.sign3 || !d.timestamp) throw httpError(502, 'storage_error', 'TeraBox: не удалось получить подпись для скачивания.');
    const sign = tbGenerateSign(d.sign3, d.sign1);
    if (!sign) throw httpError(502, 'storage_error', 'TeraBox: ошибка подписи ссылки.');
    const params = new URLSearchParams({
      app_id: tbCreds.appId || '250528', web: '1', channel: 'dubox', clienttype: '0',
      jsToken: jsToken || '', 'dp-logid': crypto.randomBytes(10).toString('hex').toUpperCase(),
      fidlist: '[' + String(fsId) + ']', type: 'dlink', vip: '2', sign, timestamp: String(d.timestamp), need_speed: '0'
    });
    let j2 = null;
    try {
      const r2 = await fetchFn('https://www.terabox.com/api/download?' + params.toString(), { headers });
      if (r2 && r2.ok) j2 = await r2.json();
    } catch (_) { j2 = null; }
    const link = j2 && (Array.isArray(j2.dlink) ? (j2.dlink[0] && j2.dlink[0].dlink) : j2.dlink);
    if (!link) {
      const msg = (j2 && (j2.errmsg || j2.show_msg)) || 'нет ссылки';
      if (!retried && /need verify|verify|jstoken|token/i.test(String(msg))) {
        try { await ensureUploader(true); } catch (_) { /* повторим ещё раз и вернём ошибку */ }
        return tbGetDownloadLink(fsId, true);
      }
      throw httpError(502, 'storage_error', 'TeraBox: не удалось получить ссылку на скачивание (' + String(msg).slice(0, 120) + ').');
    }
    return link;
  }

  async function data(id) {
    const r = await db.query('select storage, remote_key, remote_id, mime, name, data from cloud_files where id = $1', [id]);
    const rowData = r.rows[0];
    if (!rowData) return null;
    if (rowData.storage === 'terabox') {
      if (!teraboxOn) throw httpError(503, 'storage_unavailable', 'TeraBox не настроен на сервере.');
      let fsId = rowData.remote_id || null;
      if (!fsId) {
        fsId = await tbFindFsId(rowData.remote_key, path.basename(String(rowData.remote_key || '')));
        if (fsId) await db.query('update cloud_files set remote_id = $2 where id = $1', [id, fsId]);
      }
      if (!fsId) throw httpError(502, 'storage_error', 'TeraBox: файл не найден в облаке.');
      const link = await tbGetDownloadLink(fsId, false);
      let res;
      try {
        res = await fetchFn(link, { headers: { 'User-Agent': TB_UA, Cookie: 'ndus=' + tbCreds.ndus } });
      } catch (err) { throw httpError(502, 'storage_error', 'TeraBox: не удалось скачать файл.'); }
      if (!res || !res.ok) throw httpError(502, 'storage_error', 'TeraBox: сервер хранения вернул ошибку ' + (res ? res.status : ''));
      const buf = Buffer.from(await res.arrayBuffer());
      return { mime: rowData.mime, name: rowData.name, data: buf };
    }
    return { mime: rowData.mime, name: rowData.name, data: Buffer.isBuffer(rowData.data) ? rowData.data : Buffer.from(rowData.data || []) };
  }

  async function remove(id, ownerId) {
    const r = await db.query('select storage, remote_key, remote_id from cloud_files where id = $1 and owner_id = $2', [id, ownerId]);
    const rowR = r.rows[0];
    if (!rowR) return false;
    if (rowR.storage === 'terabox' && teraboxOn && rowR.remote_key) {
      try { const up = await ensureUploader(false); await up.deleteFiles([rowR.remote_key]); }
      catch (err) { console.error('[cloud] TeraBox: не удалось удалить файл из облака:', (err && err.message) || err); }
    }
    const del = await db.query('delete from cloud_files where id = $1 and owner_id = $2 returning id', [id, ownerId]);
    return del.rowCount > 0;
  }

  async function list(ownerId) {
    const r = await db.query('select id::int as id, storage, remote_key, remote_id, kind, name, mime, size, sha256, created_at from cloud_files where owner_id = $1 order by id desc limit 200', [ownerId]);
    const stats = await usage(ownerId);
    return { files: r.rows.map(toMeta), used: stats.used, filesCount: stats.files, quota: quotaPerUser, maxFileSize };
  }

  // Доступ к файлу: владелец или участник чата/канала/сервера, в сообщении которого есть этот cloudId.
  async function canAccess(userId, id) {
    const own = await db.query('select 1 from cloud_files where id = $1 and owner_id = $2', [id, userId]);
    if (own.rows.length) return true;
    const p1 = '%"cloudId":' + id + '}%';
    const p2 = '%"cloudId":' + id + ',%';
    const r = await db.query(
      `select 1 as ok from messages m join chat_members cm on cm.chat_id = m.chat_id and cm.user_id = $1 where m.attachment like $2 or m.attachment like $3
       union all
       select 1 as ok from channel_messages m join channels c on c.id = m.channel_id left join channel_subscribers cs on cs.channel_id = c.id and cs.user_id = $1 where (m.attachment like $2 or m.attachment like $3) and (c.owner_id = $1 or cs.user_id = $1)
       union all
       select 1 as ok from server_messages m join server_channels sc on sc.id = m.channel_id join server_members sm on sm.server_id = sc.server_id and sm.user_id = $1 where m.attachment like $2 or m.attachment like $3
       limit 1`, [userId, p1, p2]);
    return r.rows.length > 0;
  }

  // Автоочистка, чтобы не заполнить базу (1 ГБ Neon): удаляем старые тестовые вложения
  // и следим, чтобы байты тестового режима не превышали CLOUD_DB_BUDGET_MB.
  async function cleanup() {
    const out = { removedOld: 0, removedOverBudget: 0 };
    if (retentionDays > 0) {
      try {
        const del = await db.query(
          "delete from cloud_files where storage = 'test' and created_at < now() - ($1::int * interval '1 day') returning id",
          [retentionDays]);
        out.removedOld = del.rowCount || 0;
      } catch (err) { console.error('[cloud] cleanup old:', (err && err.message) || err); }
    }
    try {
      const usedRes = await db.query("select coalesce(sum(size), 0)::bigint as used from cloud_files where storage = 'test'");
      let bytes = Number(usedRes.rows[0].used) || 0;
      const budget = dbBudgetMb * 1024 * 1024;
      while (bytes > budget) {
        const del = await db.query(
          "delete from cloud_files where id = (select id from cloud_files where storage = 'test' order by created_at asc, id asc limit 1) returning size");
        if (!del.rows.length) break;
        bytes -= Number(del.rows[0].size) || 0;
        out.removedOverBudget++;
      }
    } catch (err) { console.error('[cloud] cleanup budget:', (err && err.message) || err); }
    return out;
  }

  return { info, put, row, data, remove, list, canAccess, usage, cleanup, maxFileSize, quotaPerUser };
}

module.exports = { createCloud, detectImageMime, detectVideoMime, KINDS, extractTeraboxTokens };
