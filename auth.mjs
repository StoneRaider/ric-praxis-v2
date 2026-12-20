import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const passwordPrefix = ['scrypt', scryptOptions.N, scryptOptions.r, scryptOptions.p, ''].join('$');
const sessionSeconds = 24 * 60 * 60;
const cookieName = 'ric_v2_session';

function error(status, message) {
  return Object.assign(new Error(message), { status });
}

function unavailable() {
  throw error(500, 'Service d’authentification indisponible.');
}

async function query(pool, sql, params) {
  try {
    return await pool.query(sql, params);
  } catch {
    unavailable();
  }
}

function normalizedEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && email.isWellFormed() && /^[^\s@\0]+@[^\s@\0]+\.[^\s@\0]+$/u.test(email)
    ? email : null;
}

function validLength(value, min, max) {
  if (typeof value !== 'string' || value.length > max * 2 || !value.isWellFormed()) return false;
  const length = Array.from(value).length;
  return length >= min && length <= max;
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, 64, scryptOptions).catch(unavailable);
  return passwordPrefix + salt.toString('hex') + '$' + key.toString('hex');
}

async function matchesPassword(password, stored) {
  // Même travail pour un compte absent. La base ne fixe jamais le coût de scrypt.
  const parts = stored?.startsWith(passwordPrefix)
    ? /^([a-f0-9]{32})\$([a-f0-9]{128})$/.exec(stored.slice(passwordPrefix.length))
    : null;
  const salt = parts ? Buffer.from(parts[1], 'hex') : Buffer.alloc(16);
  const expected = parts ? Buffer.from(parts[2], 'hex') : Buffer.alloc(64);
  const key = await derive(password, salt, expected.length, scryptOptions).catch(unavailable);
  return timingSafeEqual(key, expected) && parts !== null;
}

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function sessionHash(req) {
  const header = req.headers?.cookie;
  if (typeof header !== 'string') return null;
  let hash = null;
  for (const part of header.split(';')) {
    const cookie = part.trim();
    if (!cookie.startsWith(cookieName + '=')) continue;
    const token = cookie.slice(cookieName.length + 1);
    if (hash || !/^[0-9a-f]{64}$/.test(token)) return null;
    hash = tokenHash(token);
  }
  return hash;
}

function setCookie(res, token) {
  const age = token ? sessionSeconds : 0;
  res.setHeader('Set-Cookie', `${cookieName}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${age}`);
}

export async function authenticate(pool, req, mock = false) {
  const hash = sessionHash(req);
  if (!hash) return null;
  const { rows } = await query(pool,
    `SELECT u.id, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND ($2::boolean OR u.issuer IS DISTINCT FROM 'praxis-mock')`, [hash,mock===true]);
  return rows[0] ?? null;
}

async function register(pool, body) {
  const email = normalizedEmail(body.email);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!email || !validLength(name, 2, 40) || name.includes('\0') || !validLength(body.password, 12, 128)) {
    throw error(400, 'Informations d’inscription invalides.');
  }
  const hash = await hashPassword(body.password);
  const { rows } = await query(pool,
    `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING RETURNING id`, [email, name, hash]);
  if (!rows.length) throw error(409, 'Inscription impossible.');
  return rows[0].id;
}

async function login(pool, body) {
  const email = normalizedEmail(body.email);
  const denied = error(401, 'Identifiants incorrects.');
  if (!email || !validLength(body.password, 12, 128)) throw denied;
  const { rows } = await query(pool,
    'SELECT id, password_hash FROM users WHERE email = $1 AND issuer IS NULL AND subject IS NULL', [email]);
  if (!await matchesPassword(body.password, rows[0]?.password_hash)) throw denied;
  return rows[0].id;
}

async function mockMember(pool) {
  const { rows } = await query(pool,
    `INSERT INTO users (name, role, issuer, subject)
     VALUES ('Membre Praxis', 'member', 'praxis-mock', 'demo')
     ON CONFLICT (issuer, subject) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role
     RETURNING id`);
  return rows[0].id;
}

export async function handleAuth(pool, req, res, body, { mock } = {}) {
  const previous = sessionHash(req);
  let id;
  switch (body?.type) {
    case 'register':
      id = await register(pool, body);
      break;
    case 'login':
      id = await login(pool, body);
      break;
    case 'mock':
      if (mock !== true) throw error(403, 'Simulation indisponible.');
      id = await mockMember(pool);
      break;
    case 'logout':
      if (previous) await query(pool, 'DELETE FROM sessions WHERE token_hash = $1', [previous]);
      setCookie(res, '');
      return { ok: true };
    default:
      throw error(400, 'Action inconnue.');
  }

  const token = randomBytes(32).toString('hex');
  await query(pool,
    `WITH revoked AS (DELETE FROM sessions WHERE token_hash = $1)
     INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($2, $3, now() + $4 * interval '1 second')`,
    [previous, tokenHash(token), id, sessionSeconds]);
  setCookie(res, token);
  return { ok: true };
}

export async function promote(pool, email) {
  const normalized = normalizedEmail(email);
  if (!normalized) throw error(400, 'Adresse invalide.');
  const result = await query(pool,
    `UPDATE users SET role = 'mod' WHERE email = $1 AND issuer IS NULL AND subject IS NULL`,
    [normalized]);
  if (!result.rowCount) throw error(404, 'Compte introuvable.');
  return true;
}
