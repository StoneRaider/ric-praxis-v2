import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import { authenticate, handleAuth, promote } from './auth.mjs';
import { createPool, migrate } from './db.mjs';

const schema = 'test_auth_' + randomBytes(6).toString('hex');
let pool;
let migrated = false;

before(async () => {
  pool = createPool({ schema });
  await migrate(pool);
  migrated = true;
  const { rows } = await pool.query('SELECT current_schema() AS name');
  assert.equal(rows[0].name, schema);
});

after(async () => {
  if (!pool) return;
  try {
    if (migrated) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
  } finally {
    await pool.end();
  }
});

const password = randomBytes(16).toString('hex');
const account = { type: 'register', name: '  Ada  ', email: '  Ada@Example.TEST ', password };
const req = cookie => ({ headers: { cookie } });
const actor = cookie => authenticate(pool, req(cookie));

async function submit(body, cookie, options) {
  let header;
  const res = {
    setHeader(name, value) {
      assert.equal(name.toLowerCase(), 'set-cookie');
      header = value;
    },
  };
  const result = await handleAuth(pool, req(cookie), res, body, options);
  assert.deepEqual(result, { ok: true });
  assert.ok(typeof header === 'string');
  const [pair, ...attributes] = header.split(/;\s*/);
  for (const attr of ['Path=/api', 'HttpOnly', 'SameSite=Strict']) assert.ok(attributes.includes(attr));
  assert.ok(!attributes.some(attr => /^domain=/i.test(attr)));
  if (body.type === 'logout') {
    assert.ok(pair === 'ric_v2_session=' && attributes.includes('Max-Age=0'));
  } else {
    assert.ok(/^ric_v2_session=[0-9a-f]{64}$/.test(pair));
    assert.ok(attributes.includes('Max-Age=86400'));
  }
  return pair;
}

async function refused(body, status, options) {
  let wroteCookie = false;
  const res = { setHeader() { wroteCookie = true; } };
  let message;
  await assert.rejects(handleAuth(pool, req(), res, body, options), err => {
    message = err.message;
    return err.status === status && typeof message === 'string' && message.length > 0;
  });
  assert.equal(wroteCookie, false);
  return message;
}

test('inscription, profil serveur, stockage et promotion locale', async () => {
  const cookie = await submit({ ...account, role: 'mod', issuer: 'praxis', subject: 'autre' });
  const user = await actor(`a=1; ${cookie}; b=2`);
  assert.deepEqual(user, { id: user.id, name: 'Ada', role: 'member' });

  const { rows: [row] } = await pool.query(
    `SELECT email, issuer, subject, password_hash, token_hash,
            expires_at BETWEEN now() AND now() + interval '1 day' AS valid
     FROM users u JOIN sessions s ON u.id = s.user_id WHERE u.id = $1`, [user.id]);
  assert.equal(row.email, 'ada@example.test');
  assert.equal(row.issuer, null);
  assert.equal(row.subject, null);
  assert.ok(row.password_hash.startsWith('scrypt$') && !row.password_hash.includes(password));
  const digest = createHash('sha256').update(cookie.split('=')[1]).digest('hex');
  assert.ok(row.token_hash === digest);
  assert.ok(row.valid);
  await refused({ ...account, email: 'ada@example.test' }, 409);
  await promote(pool, ' ADA@example.test ');
  assert.deepEqual(await actor(cookie), { ...user, role: 'mod' });
  const renewed = await submit({ type: 'login', email: account.email, password, role: 'member' });
  assert.deepEqual(await actor(renewed), { ...user, role: 'mod' });
  await assert.rejects(promote(pool, 'absent@example.test'), { status: 404 });
});

test('bornes du nom et du mot de passe, adresse et types', async () => {
  for (const change of [
    { name: ' x ' }, { name: 'x'.repeat(41) }, { name: 42 }, { name: 'ab\0' },
    { password: 'x'.repeat(11) }, { password: 'x'.repeat(129) }, { password: [] },
    { email: 'invalide' }, { email: 'a@@example.test' }, { email: null },
  ]) await refused({ ...account, ...change }, 400);

  for (const [nameLength, passwordLength] of [[2, 12], [40, 128]]) {
    const name = 'x'.repeat(nameLength);
    const email = `borne${nameLength}@example.test`;
    const password = randomBytes(passwordLength / 2).toString('hex');
    const cookie = await submit({ type: 'register', name, email, password });
    assert.equal((await actor(cookie)).name, name);
  }
});

test('sels distincts et refus générique du login', async () => {
  const email = 'sel@example.test';
  await submit({ ...account, email });
  await submit({ ...account, email: 'autre@example.test' });
  const { rows } = await pool.query(
    'SELECT password_hash FROM users WHERE email IN ($1, $2)', [email, 'autre@example.test']);
  assert.equal(rows.length, 2);
  assert.ok(rows[0].password_hash.split('$')[4] !== rows[1].password_hash.split('$')[4]);
  const login = { type: 'login', email, password };
  const message = await refused({ ...login, password: password + '!' }, 401);
  assert.equal(await refused({ ...login, email: 'inconnu@example.test' }, 401), message);
  assert.equal(await refused({ ...login, password: null }, 401), message);
  assert.ok(!message.includes(email) && !message.includes(password));
});

test('connexion, rotation, expiration et déconnexion par session', async () => {
  const email = 'sessions@example.test';
  const original = await submit({ ...account, email });
  const user = await actor(original);
  const login = { type: 'login', email: ' SESSIONS@EXAMPLE.TEST ', password, role: 'mod' };
  const renewed = await submit(login, original);
  assert.equal(await actor(original), null);
  assert.deepEqual(await actor(renewed), user);
  const other = await submit(login);
  assert.ok(other !== renewed);
  await submit({ type: 'logout' }, renewed);
  assert.equal(await actor(renewed), null);
  assert.deepEqual(await actor(other), user);
  await pool.query('UPDATE sessions SET expires_at = now() WHERE user_id = $1', [user.id]);
  assert.equal(await actor(other), null);
  await submit({ type: 'logout' });
});

test('une panne de base renvoie une erreur générique sans cookie', async () => {
  const offline = { async query() { throw new Error('Détail technique interne'); } };
  const expected = { status: 500, message: 'Service d’authentification indisponible.' };
  const res = { setHeader() { assert.fail('Cookie inattendu'); } };
  await assert.rejects(handleAuth(offline, req(), res, { ...account, type: 'login' }), expected);
  await assert.rejects(authenticate(offline, req('ric_v2_session=' + 'a'.repeat(64))), expected);
  await assert.rejects(promote(offline, account.email), expected);
});

test('cookies absents, invalides, inconnus ou ambigus', async () => {
  const cookie = await submit({ ...account, email: 'cookie@example.test' });
  assert.deepEqual(await actor('ric_session='+'0'.repeat(64)+'; '+cookie),await actor(cookie));
  for (const value of [
    undefined, '', 'ric_v2_session=%zz', 'ric_v2_session=' + '0'.repeat(64),
    'autre_' + cookie, cookie + 'a', cookie + '; ' + cookie,
  ]) assert.equal(await actor(value), null);
});

test('simulation explicitement activée, identité unique et membre uniquement', async () => {
  const body = { type: 'mock', role: 'mod', name: 'Autre', email: account.email, subject: 'autre' };
  await refused(body, 403);
  await refused(body, 403, { mock: false });
  await refused(body, 403, { mock: 'true' });
  const [a, b] = await Promise.all([body, { type: 'mock' }].map(data => submit(data, null, { mock: true })));
  assert.equal(await actor(a), null);
  const user = await authenticate(pool,req(a),true);
  assert.deepEqual(user, { id: user.id, name: 'Membre Praxis', role: 'member' });
  assert.deepEqual(await authenticate(pool,req(b),true), user);
  assert.ok(a !== b);
  const { rows } = await pool.query(
    'SELECT id, email, password_hash IS NULL AS external FROM users WHERE issuer IS NOT NULL AND subject IS NOT NULL');
  assert.deepEqual(rows, [{ id: user.id, email: null, external: true }]);
  await refused({ type: 'promote', email: account.email }, 400);
});
