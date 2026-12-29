'use strict';
// Отправка push-уведомлений через Firebase Cloud Messaging (FCM HTTP v1).
// Включается переменными окружения на сервере:
//   FIREBASE_ANDROID_CONFIG — параметры Android-приложения из Firebase (google-services.json),
//       можно передать как {projectId, appId, apiKey, senderId} или как весь google-services.json;
//   FIREBASE_SERVICE_ACCOUNT — JSON сервисного аккаунта Firebase (можно в base64) с правом отправки FCM.
// Если переменные не заданы — модуль выключен и ничего не отправляет.

const https = require('node:https');
const crypto = require('node:crypto');

function parseJson(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  const s = String(raw).trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) { /* возможно base64 */ }
  try { return JSON.parse(Buffer.from(s, 'base64').toString('utf8')); } catch (e) { return null; }
}

function normalizeAndroidConfig(raw) {
  const j = parseJson(raw);
  if (!j || typeof j !== 'object') return null;
  const out = {
    projectId: String(j.projectId || j.project_id || ''),
    appId: String(j.appId || j.mobilesdk_app_id || ''),
    apiKey: String(j.apiKey || j.api_key || ''),
    senderId: String(j.senderId || j.gcm_defaultSenderId || j.gcmDefaultSenderId || '')
  };
  if ((!out.projectId || !out.appId || !out.apiKey || !out.senderId) && j.project_info) {
    out.projectId = out.projectId || String(j.project_info.project_id || '');
    out.senderId = out.senderId || String(j.project_info.project_number || '');
    const client = Array.isArray(j.client) ? j.client[0] : null;
    if (client) {
      out.appId = out.appId || String((client.client_info && client.client_info.mobilesdk_app_id) || '');
      if (!out.apiKey) {
        const keys = Array.isArray(client.api_key) ? client.api_key : [];
        const first = keys[0] || {};
        out.apiKey = String(first.current_key || '');
      }
    }
  }
  if (!out.projectId || !out.appId || !out.apiKey || !out.senderId) return null;
  return out;
}

function normalizeServiceAccount(raw) {
  const j = parseJson(raw);
  if (!j || typeof j !== 'object') return null;
  const privateKey = String(j.private_key || '').replace(/\\n/g, '\n');
  const clientEmail = String(j.client_email || '');
  const projectId = String(j.project_id || '');
  if (!privateKey || !clientEmail || !projectId) return null;
  return { clientEmail, privateKey, projectId, tokenUri: j.token_uri || 'https://oauth2.googleapis.com/token' };
}

function b64url(v) {
  return Buffer.from(v).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function httpsRequest(url, options, body) {
  return new Promise((resolve, reject) => {
    let target;
    try { target = new URL(url); } catch (e) { reject(e); return; }
    const headers = Object.assign({}, (options && options.headers) || {});
    if (body !== undefined && body !== null && headers['Content-Length'] === undefined) {
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    const req = https.request({
      hostname: target.hostname, port: target.port || 443, path: target.pathname + target.search,
      method: (options && options.method) || 'GET', headers, timeout: 12000
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode || 0, body: data }));
    });
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
    req.on('error', reject);
    if (body !== undefined && body !== null) req.write(body);
    req.end();
  });
}

function createFcm(env) {
  const src = env || process.env;
  const androidConfig = normalizeAndroidConfig(src.FIREBASE_ANDROID_CONFIG || src.FIREBASE_ANDROID_CONFIG_JSON || '');
  const serviceAccount = normalizeServiceAccount(src.FIREBASE_SERVICE_ACCOUNT || src.FIREBASE_SERVICE_ACCOUNT_JSON || src.GOOGLE_SERVICE_ACCOUNT_JSON || '');
  const projectId = (serviceAccount && serviceAccount.projectId) || (androidConfig && androidConfig.projectId) || '';
  const enabled = !!(androidConfig && serviceAccount && projectId);
  let cached = { token: '', exp: 0 };

  async function getAccessToken() {
    const now = Math.floor(Date.now() / 1000);
    if (cached.token && cached.exp - 60 > now) return cached.token;
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = b64url(JSON.stringify({
      iss: serviceAccount.clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: serviceAccount.tokenUri,
      iat: now,
      exp: now + 3600
    }));
    const input = header + '.' + claim;
    const signature = crypto.createSign('RSA-SHA256').update(input).sign(serviceAccount.privateKey);
    const assertion = input + '.' + b64url(signature);
    const form = 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + encodeURIComponent(assertion);
    const res = await httpsRequest(serviceAccount.tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    }, form);
    let j = null;
    try { j = JSON.parse(res.body || '{}'); } catch (e) { j = null; }
    if (res.status < 200 || res.status >= 300 || !j || !j.access_token) {
      throw new Error('OAuth ' + res.status + ': ' + String(res.body || '').slice(0, 200));
    }
    cached = { token: j.access_token, exp: now + (Number(j.expires_in) || 3600) };
    return cached.token;
  }

  // Возвращает список токенов, которые FCM признал недействительными (их нужно удалить из базы).
  async function sendToTokens(tokens, data) {
    if (!enabled || !Array.isArray(tokens) || !tokens.length) return [];
    let accessToken;
    try { accessToken = await getAccessToken(); }
    catch (err) { console.error('[fcm] не удалось получить токен доступа:', (err && err.message) || err); return []; }
    const fields = {};
    Object.keys(data || {}).forEach((k) => { fields[k] = String(data[k] == null ? '' : data[k]).slice(0, 1500); });
    const url = 'https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(projectId) + '/messages:send';
    const invalid = [];
    const results = await Promise.all(tokens.map(async (token) => {
      try {
        const body = JSON.stringify({ message: { token, data: fields, android: { priority: 'high' } } });
        const res = await httpsRequest(url, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' }
        }, body);
        if (res.status >= 200 && res.status < 300) return null;
        const text = String(res.body || '');
        if (res.status === 404 || /UNREGISTERED/i.test(text)) return token;
        console.error('[fcm] ошибка отправки:', res.status, text.slice(0, 240));
        return null;
      } catch (err) {
        console.error('[fcm] сетевая ошибка:', (err && err.message) || err);
        return null;
      }
    }));
    results.forEach((t) => { if (t) invalid.push(t); });
    return invalid;
  }

  return { enabled, androidConfig, sendToTokens };
}

module.exports = { createFcm, normalizeAndroidConfig, normalizeServiceAccount };
