'use strict';
// Облачное хранилище вложений (TeraBox-совместимый адаптер, тестовый режим).
// Сейчас работает тестовый бэкенд: байты файлов хранятся на сервере (таблица cloud_files).
// В сообщении хранится мета-вложение с полем cloudId; получатель скачивает файл с сервера.

const crypto = require('node:crypto');

const KINDS = ['image', 'video', 'file', 'sticker'];

function envMb(name, def) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : def;
}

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

function createCloud({ db }) {
  const maxFileSize = envMb('CLOUD_MAX_FILE_MB', 10) * 1024 * 1024;
  const quotaPerUser = envMb('CLOUD_QUOTA_MB', 200) * 1024 * 1024;
  const maxNameLen = 140;

  function info() {
    return {
      enabled: true,
      mode: 'test',
      backend: 'test',
      label: 'TeraBox (тестовый режим)',
      note: 'Тестовый режим: файлы хранятся на сервере мессенджера, а не в самом TeraBox. Официального API загрузки у TeraBox нет.',
      maxFileSize,
      quotaPerUser
    };
  }

  function toMeta(row) {
    return {
      cloudId: row.id,
      id: row.id,
      storage: row.storage,
      remoteKey: row.remote_key || null,
      kind: row.kind,
      name: row.name,
      mime: row.mime,
      size: Number(row.size) || 0,
      sha256: row.sha256,
      url: '/api/cloud/files/' + row.id,
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString()
    };
  }

  async function usage(ownerId) {
    const r = await db.query('select coalesce(sum(size), 0)::bigint as used, count(*)::int as files from cloud_files where owner_id = $1', [ownerId]);
    return { used: Number(r.rows[0].used) || 0, files: r.rows[0].files || 0 };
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
    const fname = cleanName(name, k === 'sticker' ? 'Стикер' : k === 'image' ? 'Фото' : k === 'video' ? 'Видео' : 'файл').slice(0, maxNameLen);
    const used = await usage(ownerId);
    if (used.used + buf.length > quotaPerUser) {
      throw httpError(413, 'quota_exceeded', 'Закончилось место в тестовом облаке: занято ' + Math.round(used.used / (1024 * 1024)) + ' МБ из ' + Math.round(quotaPerUser / (1024 * 1024)) + ' МБ.');
    }
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    const r = await db.query(
      'insert into cloud_files (owner_id, storage, name, mime, kind, size, sha256, data) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id::int as id, storage, remote_key, kind, name, mime, size, sha256, created_at',
      [ownerId, 'test', fname, finalMime, k, buf.length, sha, buf]);
    return toMeta(r.rows[0]);
  }

  async function row(id) {
    const r = await db.query('select id::int as id, owner_id::int as owner_id, storage, remote_key, kind, name, mime, size, sha256, created_at from cloud_files where id = $1', [id]);
    return r.rows[0] || null;
  }

  async function data(id) {
    const r = await db.query('select mime, name, data from cloud_files where id = $1', [id]);
    const rowData = r.rows[0];
    if (!rowData) return null;
    return { mime: rowData.mime, name: rowData.name, data: Buffer.isBuffer(rowData.data) ? rowData.data : Buffer.from(rowData.data || []) };
  }

  async function remove(id, ownerId) {
    const r = await db.query('delete from cloud_files where id = $1 and owner_id = $2 returning id', [id, ownerId]);
    return r.rowCount > 0;
  }

  async function list(ownerId) {
    const r = await db.query('select id::int as id, storage, remote_key, kind, name, mime, size, sha256, created_at from cloud_files where owner_id = $1 order by id desc limit 200', [ownerId]);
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

  return { info, put, row, data, remove, list, canAccess, usage, maxFileSize, quotaPerUser };
}

module.exports = { createCloud, detectImageMime, detectVideoMime, KINDS };
