'use strict';
// Пароли (scrypt), сессии в базе и cookie, разбор cookie для HTTP и WebSocket.

const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);

const COOKIE_NAME = 'mm_sid';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 дней
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

async function verifyPassword(password, stored) {
  try {
    const parts = String(stored).split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]), r = Number(parts[2]), p = Number(parts[3]);
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    if (!N || !r || !p || !expected.length) return false;
    const actual = await scrypt(password, salt, expected.length, { N, r, p });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch (_) {
    return false;
  }
}

function newSessionToken() { return crypto.randomBytes(32).toString('base64url'); }
function hashToken(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const key = part.slice(0, i).trim();
    if (!key) return;
    let value = part.slice(i + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    try { out[key] = decodeURIComponent(value); } catch (_) { out[key] = value; }
  });
  return out;
}

function getCookie(req, name) {
  return parseCookies(req.headers && req.headers.cookie)[name];
}

function isSecureRequest(req) {
  if (req.secure) return true;
  const proto = String((req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function serializeCookie(req, name, value, maxAgeSec) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function setSessionCookie(req, res, token) {
  res.append('Set-Cookie', serializeCookie(req, COOKIE_NAME, token, Math.floor(SESSION_TTL_MS / 1000)));
}

function clearSessionCookie(req, res) {
  res.append('Set-Cookie', serializeCookie(req, COOKIE_NAME, '', 0));
}

async function createSession(db, userId) {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.query('insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)', [hashToken(token), userId, expiresAt]);
  return token;
}

async function userByToken(db, token) {
  if (!token) return null;
  const r = await db.query(
    `select u.id::int as id, u.username, u.display_name, u.color, u.avatar_id::int as avatar_id, u.is_admin,
            u.tag_server_id::int as tag_server_id, u.tag_enabled,
            (case when u.tag_enabled then (select sv.tag from servers sv join server_members sm on sm.server_id = sv.id and sm.user_id = u.id where sv.id = u.tag_server_id and sv.tag is not null) else null end) as user_tag,
            u.created_at, u.last_seen_at
       from sessions s join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now() and u.banned_at is null`, [hashToken(token)]);
  return r.rows[0] || null;
}

async function destroySession(db, token) {
  if (token) await db.query('delete from sessions where token_hash = $1', [hashToken(token)]);
}

function attachUser(db) {
  return async (req, res, next) => {
    try {
      const token = getCookie(req, COOKIE_NAME) || bearerToken(req);
      req.sessionToken = token || null;
      req.user = token ? await userByToken(db, token) : null;
      next();
    } catch (err) {
      next(err);
    }
  };
}

// Токен сессии из заголовка Authorization: Bearer … (для нативных приложений, где cookie недоступны)
function bearerToken(req) {
  const h = String((req.headers && req.headers.authorization) || '');
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: { code: 'unauthorized', message: 'Нужно войти в аккаунт' } });
  }
  next();
}

module.exports = {
  COOKIE_NAME, hashPassword, verifyPassword, newSessionToken, hashToken,
  parseCookies, getCookie, isSecureRequest, setSessionCookie, clearSessionCookie,
  createSession, userByToken, destroySession, attachUser, requireAuth, bearerToken
};
