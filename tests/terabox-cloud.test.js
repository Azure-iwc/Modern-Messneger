'use strict';
// Тесты TeraBox-адаптера облачных вложений (с подставным загрузчиком, без сети) и автоочистки базы.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createDb } = require('../server/db');
const { createRepo } = require('../server/repo');
const { createCloud, extractTeraboxTokens } = require('../server/cloud');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

class FakeUploader {
  constructor() { this.files = new Map(); this.seq = 0; this.deleted = []; this.failNext = false; this.omitFsId = false; this.uploads = []; }
  async createDirectory(dir) { this.dir = dir; return { success: true, data: { errno: 0 } }; }
  async uploadFile(filePath, cb, directory) {
    this.uploads.push({ filePath, directory });
    if (this.failNext) { this.failNext = false; return { success: false, message: 'invalid ndus' }; }
    const data = fs.readFileSync(filePath);
    const name = path.basename(filePath);
    const id = String(++this.seq);
    const fsPath = directory.replace(/\/$/, '') + '/' + name;
    this.files.set(id, { data, name, path: fsPath, fs_id: id, server_filename: name });
    return { success: true, fileDetails: this.omitFsId ? { path: fsPath } : { fs_id: id, path: fsPath } };
  }
  async fetchFileList() { return { success: true, data: { list: Array.from(this.files.values()) } }; }
  async downloadFile(fsId) {
    if (!this.files.has(String(fsId))) return { success: false, message: 'file not found' };
    return { success: true, downloadLink: 'https://tb.fake/dl/' + fsId };
  }
  async deleteFiles(paths) {
    this.deleted.push(...paths);
    for (const [id, f] of Array.from(this.files.entries())) if (paths.includes(f.path)) this.files.delete(id);
    return { success: true, result: { errno: 0 } };
  }
}

function fakeFetch(store) {
  return async (url, opts) => {
    const u = String(url);
    if (u.includes('terabox.com/api/home/info')) {
      return { ok: true, status: 200, json: async () => ({ errno: 0, data: { sign1: 'sign-one', sign3: 'sign-three', timestamp: 1700000000 } }) };
    }
    if (u.includes('terabox.com/api/download')) {
      let fid = '0';
      try { const p = new URL(u).searchParams.get('fidlist') || '[]'; fid = String(JSON.parse(p)[0]); } catch (_) { /* оставляем 0 */ }
      return { ok: true, status: 200, json: async () => ({ errno: 0, dlink: [{ dlink: 'https://tb.fake/dl/' + fid }] }) };
    }
    const m = /\/dl\/(\d+)$/.exec(u);
    const f = m && store.files.get(m[1]);
    if (!f) return new Response('not found', { status: 404 });
    const data = f.data;
    return {
      ok: true, status: 200,
      arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
    };
  };
}

async function freshDb() {
  const db = createDb({ pgliteDir: 'memory://' });
  await db.init();
  await db.migrate();
  const u = await db.query("insert into users (username, username_lc, display_name, password_hash) values ('tester','tester','Тестер','x') returning id::int as id");
  return { db, ownerId: u.rows[0].id };
}

test('TeraBox-адаптер: загрузка, метаданные в базе, скачивание, удаление', async (t) => {
  const { db, ownerId } = await freshDb();
  t.after(async () => { await db.close(); });
  const fake = new FakeUploader();
  const cloud = createCloud({
    db,
    options: {
      terabox: { ndus: 'test-ndus', jsToken: 'test-js', appId: '250528' },
      teraboxUploader: fake,
      fetch: fakeFetch(fake),
      dir: '/modern-messenger'
    }
  });

  const info = cloud.info();
  assert.equal(info.enabled, true);
  assert.equal(info.mode, 'terabox');
  assert.equal(info.backend, 'terabox');
  assert.match(info.label, /TeraBox/);
  assert.equal(info.remoteDir, '/modern-messenger');

  // загрузка: байты уходят в TeraBox, в базе только метаданные без data
  const meta = await cloud.put({ ownerId, buf: PNG, name: 'фото.png', kind: 'image', mime: 'image/png' });
  assert.equal(meta.storage, 'terabox');
  assert.match(meta.remoteKey, /^\/modern-messenger\/mm_[a-f0-9-]+\.png$/);
  assert.equal(meta.remoteId, '1');
  assert.equal(meta.mime, 'image/png');
  assert.equal(meta.size, PNG.length);
  const dbRow = await db.query('select storage, data, remote_key, remote_id from cloud_files where id = $1', [meta.cloudId]);
  assert.equal(dbRow.rows[0].storage, 'terabox');
  assert.equal(dbRow.rows[0].data, null);
  assert.equal(dbRow.rows[0].remote_id, '1');
  // временный файл для загрузки удалён
  assert.ok(!fs.existsSync(fake.uploads[0].filePath));

  // скачивание: ссылка получается через downloadFile, байты возвращаются те же
  const dl = await cloud.data(meta.cloudId);
  assert.equal(dl.mime, 'image/png');
  assert.equal(dl.name, 'фото.png');
  assert.ok(dl.data.equals(PNG));

  const list = await cloud.list(ownerId);
  assert.equal(list.files.length, 1);
  assert.equal(list.used, PNG.length);
  assert.equal(list.files[0].storage, 'terabox');

  // удаление: файл удаляется и из TeraBox, и из базы
  const okDel = await cloud.remove(meta.cloudId, ownerId);
  assert.equal(okDel, true);
  assert.equal(fake.deleted.length, 1);
  assert.equal(fake.deleted[0], meta.remoteKey);
  assert.equal(fake.files.size, 0);
  assert.equal(await cloud.data(meta.cloudId), null);
  assert.equal(await cloud.remove(meta.cloudId, ownerId), false);
});

test('TeraBox-адаптер: fs_id ищется в списке файлов, если upload не вернул его', async (t) => {
  const { db, ownerId } = await freshDb();
  t.after(async () => { await db.close(); });
  const fake = new FakeUploader();
  fake.omitFsId = true;
  const cloud = createCloud({
    db,
    options: { terabox: { ndus: 'n', jsToken: 'j', appId: '250528' }, teraboxUploader: fake, fetch: fakeFetch(fake), dir: '/tb' }
  });
  const meta = await cloud.put({ ownerId, buf: Buffer.from('hello'), name: 'note.txt', kind: 'file', mime: 'text/plain' });
  assert.equal(meta.remoteId, '1');
  const dl = await cloud.data(meta.cloudId);
  assert.equal(dl.data.toString(), 'hello');
});

test('TeraBox-адаптер: ошибка загрузки в облако — понятная ошибка 502, файл в базу не попадает', async (t) => {
  const { db, ownerId } = await freshDb();
  t.after(async () => { await db.close(); });
  const fake = new FakeUploader();
  fake.failNext = true;
  const cloud = createCloud({
    db,
    options: { terabox: { ndus: 'n', jsToken: 'j', appId: '250528' }, teraboxUploader: fake, fetch: fakeFetch(fake), dir: '/tb' }
  });
  await assert.rejects(
    () => cloud.put({ ownerId, buf: Buffer.from('data'), name: 'a.bin', kind: 'file', mime: 'application/octet-stream' }),
    (err) => err && err.status === 502 && err.code === 'storage_error' && /TeraBox/.test(err.message) && /invalid ndus/.test(err.message));
  const cnt = await db.query('select count(*)::int as n from cloud_files');
  assert.equal(cnt.rows[0].n, 0);
});

test('TeraBox-адаптер: без TERABOX_* переменных работает тестовый режим на сервере', async (t) => {
  const { db, ownerId } = await freshDb();
  t.after(async () => { await db.close(); });
  const cloud = createCloud({ db, options: { terabox: {} } });
  const info = cloud.info();
  assert.equal(info.mode, 'test');
  assert.equal(info.backend, 'test');
  assert.match(info.label, /тестовый режим/i);
  const meta = await cloud.put({ ownerId, buf: PNG, name: 'pic.png', kind: 'image', mime: 'image/png' });
  assert.equal(meta.storage, 'test');
  const row = await db.query('select storage, data from cloud_files where id = $1', [meta.cloudId]);
  assert.equal(row.rows[0].storage, 'test');
  assert.ok(Buffer.isBuffer(row.rows[0].data) || row.rows[0].data);
  const dl = await cloud.data(meta.cloudId);
  assert.ok(dl.data.equals(PNG));
});

test('Автоочистка облака: старые тестовые файлы и превышение бюджета базы', async (t) => {
  const { db, ownerId } = await freshDb();
  t.after(async () => { await db.close(); });
  const saved = { r: process.env.CLOUD_RETENTION_DAYS, b: process.env.CLOUD_DB_BUDGET_MB };
  t.after(() => {
    if (saved.r === undefined) delete process.env.CLOUD_RETENTION_DAYS; else process.env.CLOUD_RETENTION_DAYS = saved.r;
    if (saved.b === undefined) delete process.env.CLOUD_DB_BUDGET_MB; else process.env.CLOUD_DB_BUDGET_MB = saved.b;
  });

  // 1) старый файл удаляется по возрасту
  process.env.CLOUD_RETENTION_DAYS = '30';
  process.env.CLOUD_DB_BUDGET_MB = '400';
  const cloud = createCloud({ db, options: { terabox: {} } });
  const oldFile = await cloud.put({ ownerId, buf: PNG, name: 'old.png', kind: 'image', mime: 'image/png' });
  await db.query("update cloud_files set created_at = now() - interval '40 days' where id = $1", [oldFile.cloudId]);
  const fresh = await cloud.put({ ownerId, buf: PNG, name: 'fresh.png', kind: 'image', mime: 'image/png' });
  const res1 = await cloud.cleanup();
  assert.equal(res1.removedOld, 1);
  assert.equal(await cloud.data(oldFile.cloudId), null);
  assert.ok((await cloud.data(fresh.cloudId)).data.equals(PNG));

  // 2) при превышении бюджета удаляются самые старые
  process.env.CLOUD_RETENTION_DAYS = '0';
  process.env.CLOUD_DB_BUDGET_MB = '1';
  const cloudBudget = createCloud({ db, options: { terabox: {} } });
  await db.query('delete from cloud_files where owner_id = $1', [ownerId]);
  const big = Buffer.alloc(700 * 1024, 7);
  const f1 = await cloudBudget.put({ ownerId, buf: big, name: 'big1.bin', kind: 'file', mime: 'application/octet-stream' });
  const f2 = await cloudBudget.put({ ownerId, buf: big, name: 'big2.bin', kind: 'file', mime: 'application/octet-stream' });
  assert.equal((await cloudBudget.cleanup()).removedOverBudget, 1);
  assert.equal(await cloudBudget.data(f1.cloudId), null);
  assert.ok((await cloudBudget.data(f2.cloudId)).data.length === big.length);
});

test('Автоочистка очереди ботов: не больше 200 последних обновлений и не старше 7 дней', async (t) => {
  const db = createDb({ pgliteDir: 'memory://' });
  await db.init();
  await db.migrate();
  const repo = createRepo(db);
  t.after(async () => { await db.close(); });

  const bot = await repo.createBot({ ownerId: null, username: 'cleanbot', displayName: 'Clean', description: '', tokenHash: 'h', tokenPrefix: 'p', builtin: false });
  for (let i = 0; i < 230; i++) await repo.enqueueBotUpdate(bot.id, { message: { message_id: i + 1, text: 'm' + i } });
  const removed = await repo.cleanupBotUpdates(bot.id);
  assert.equal(removed, 30);
  const cnt = await db.query('select count(*)::int as n, min(id)::int as mn, max(id)::int as mx from bot_updates where bot_id = $1', [bot.id]);
  assert.equal(cnt.rows[0].n, 200);
  assert.equal(cnt.rows[0].mx, 230);
  assert.equal(cnt.rows[0].mn, 31);
  const updates = await repo.getBotUpdates(bot.id, 0, 100);
  assert.equal(updates.length, 100);
  assert.equal(updates[0].update_id, 31);
  // старые по времени удаляются даже если их меньше лимита
  await db.query("update bot_updates set created_at = now() - interval '8 days' where bot_id = $1", [bot.id]);
  assert.equal(await repo.cleanupBotUpdates(bot.id), 200);
  assert.equal((await db.query('select count(*)::int as n from bot_updates where bot_id = $1', [bot.id])).rows[0].n, 0);
});

test('TeraBox: jsToken и bdstoken извлекаются из HTML страницы /main', () => {
  const token = 'A'.repeat(128);
  const encoded = encodeURIComponent('function fn(a){window.jsToken = a};fn("' + token + '")');
  const html = '<html><script>window.__DATA__={"bdstoken":"' + 'B'.repeat(32) + '","jsToken":"' + encoded + '"}</script></html>';
  const r = extractTeraboxTokens(html);
  assert.equal(r.jsToken, token);
  assert.equal(r.bdstoken, 'B'.repeat(32));
  assert.deepEqual(extractTeraboxTokens('нет токенов'), { jsToken: '', bdstoken: '' });
});

test('TeraBox: jsToken запрашивается со страницы /main и обновляется при "need verify"', async (t) => {
  const { db, ownerId } = await freshDb();
  t.after(async () => { await db.close(); });
  const token = 'C'.repeat(128);
  const encoded = encodeURIComponent('function fn(a){window.jsToken = a};fn("' + token + '")');
  const html = '<script>{"bdstoken":"' + 'D'.repeat(32) + '","jsToken":"' + encoded + '"}</script>';
  const fake = new FakeUploader();
  let mainFetches = 0, factoryCalls = 0, lastCreds = null;
  const mixedFetch = async (url, opts) => {
    if (String(url).includes('terabox.com/main')) {
      mainFetches++;
      const cookie = (opts && opts.headers && opts.headers.Cookie) || '';
      assert.match(cookie, /ndus=test-ndus/);
      return { ok: true, status: 200, text: async () => html };
    }
    return fakeFetch(fake)(url, opts);
  };
  const uploaderFactory = (creds) => {
    factoryCalls++; lastCreds = creds;
    if (factoryCalls === 1) {
      return {
        async createDirectory() { return { success: true }; },
        async uploadFile() { return { success: false, message: 'Precreate failed: need verify' }; },
        async downloadFile() { return { success: false, message: 'need verify' }; },
        async deleteFiles() { return { success: true }; },
        async fetchFileList() { return { success: true, data: { list: [] } }; }
      };
    }
    return fake;
  };
  const cloud = createCloud({
    db,
    options: { terabox: { ndus: 'test-ndus', appId: '250528' }, uploaderFactory, fetch: mixedFetch, dir: '/tb' }
  });
  const meta = await cloud.put({ ownerId, buf: PNG, name: 'pic.png', kind: 'image', mime: 'image/png' });
  assert.equal(meta.storage, 'terabox');
  assert.ok(meta.remoteKey.startsWith('/tb/mm_'));
  assert.equal(meta.remoteId, '1');
  assert.equal(factoryCalls, 2, 'после need verify загрузчик пересоздаётся с новым jsToken');
  assert.equal(mainFetches, 2);
  assert.equal(lastCreds.jsToken, token);
  assert.equal(lastCreds.bdstoken, 'D'.repeat(32));
  const dl = await cloud.data(meta.cloudId);
  assert.ok(dl.data.equals(PNG));
});
