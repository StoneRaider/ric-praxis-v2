import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { promote } from './auth.mjs';
import { createPool, migrate } from './db.mjs';
import { start } from './server.mjs';

const schema = `test_api_${randomBytes(6).toString('hex')}`;
const guest = { actor: null, role: 'guest' };
const topic = 'Démocratie';
const description = 'Organiser une consultation publique dans chaque quartier.';
let pool, server, api, mod, author, alice, bob, carol, david;

async function post(user, body, origin = api.origin) {
  const headers = { 'Content-Type': 'application/json' };
  if (origin !== null) headers.Origin = origin;
  if (user.cookie) headers.Cookie = user.cookie;
  const response = await fetch(api, {
    method: 'POST', headers, body: JSON.stringify(body), redirect: 'manual',
  });
  const data = await response.json();
  return { response, data, type: body.type };
}

function success({ response, data, type }) {
  assert.ok(response.ok, `${type} a renvoyé HTTP ${response.status}`);
  return data;
}

function refused({ response, data, type }) {
  assert.ok(response.status >= 400 && response.status < 500,
    `${type} devait être refusé, reçu HTTP ${response.status}`);
  assert.equal(typeof data.error, 'string');
  assert.ok(data.error.trim().length > 0);
}

async function list(user, options = {}) {
  const data = success(await post(user, { type: 'list', ...options }));
  assert.equal(data.actor, user.actor);
  assert.equal(data.role, user.role);
  return data;
}

async function account(name, moderator = false) {
  const email = `${name.toLowerCase()}-${randomBytes(6).toString('hex')}@example.test`;
  const password = randomBytes(18).toString('hex');
  let auth = await post(guest, { type: 'register', name, email, password });
  assert.equal(success(auth).ok, true);
  if (moderator) {
    await promote(pool, email);
    auth = await post(guest, { type: 'login', email, password });
    assert.equal(success(auth).ok, true);
  }
  const cookie = auth.response.headers.getSetCookie()[0]?.split(';')[0];
  assert.ok(cookie, 'Cookie de session absent');
  const { actor, role } = success(await post({ cookie }, { type: 'list' }));
  assert.match(actor, /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i);
  assert.equal(role, moderator ? 'mod' : 'member');
  return { cookie, actor, role, email };
}

function creation(user, title) {
  return { type: 'create', actor: user.actor, title, topic, description };
}

async function create(user, title) {
  const data = success(await post(user, creation(user, title)));
  assert.equal(data.ok, true);
  assert.ok(data.changed);
  return data.changed;
}

function action(user, type, id, expectedPhase, fields = {}) {
  return post(user, { type, actor: user.actor, id, expectedPhase, ...fields });
}

function changed(reply, id) {
  const data = success(reply);
  assert.equal(data.ok, true);
  assert.equal(data.changed, id);
}

async function mutate(user, type, id, phase, fields) {
  changed(await action(user, type, id, phase, fields), id);
}

async function detail(user, id, argPage = 1) {
  const { items } = await list(user, { id, argPage });
  assert.equal(items.length, 1);
  assert.equal(items[0].id, id);
  return items[0];
}

async function hidden(user, id, title) {
  assert.equal((await list(user, { query: title })).items.length, 0);
  const reply = await post(user, { type: 'list', id });
  if (reply.response.ok) assert.deepEqual(reply.data.items, []);
  else refused(reply);
}

async function approved(title, user = author) {
  const id = await create(user, title);
  await mutate(mod, 'approve', id, 'pending', { reason: 'Proposition recevable' });
  return id;
}

async function debate(title) {
  const id = await approved(title);
  for (const user of [alice, bob, carol]) await mutate(user, 'support', id, 'support');
  assert.equal((await detail(guest, id)).phase, 'debate');
  return id;
}

async function ballot(title) {
  const id = await debate(title);
  await mutate(mod, 'open', id, 'debate');
  return id;
}

async function duplicate(user, type, id, phase, fields) {
  const send = () => action(user, type, id, phase, fields);
  const replies = await Promise.all([send(), send()]);
  assert.equal(replies.filter(r => r.response.ok).length, 1, type);
  for (const reply of replies) {
    if (reply.response.ok) changed(reply, id);
    else refused(reply);
  }
}

describe('POST /api', () => {
  before(async () => {
    pool = createPool({ schema });
    await migrate(pool);
    server = await start({ pool, mock: true, port: 0, limits: false });
    api = new URL('/api', server.url);
    mod = await account('Moderation', true);
    author = await account('Auteur');
    alice = await account('Alice');
    bob = await account('Bob');
    carol = await account('Carole');
    david = await account('David');
  });

  after(async () => {
    try {
      await server?.stop();
    } finally {
      if (pool) {
        try {
          await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        } finally {
          await pool.end();
        }
      }
    }
  });

  test('une adresse ne permet qu’une inscription, même avec une casse différente', async () => {
    refused(await post(guest, {
      type: 'register', name: 'Autre membre', email: alice.email.toUpperCase(),
      password: randomBytes(18).toString('hex'),
    }));
  });

  test('un formulaire périmé ne peut remplacer ni fermer une autre session', async () => {
    refused(await post(alice,{type:'logout',actor:bob.actor}));
    refused(await post(alice,{type:'mock',actor:bob.actor}));
    assert.equal((await list(alice)).actor,alice.actor);
  });

  test('le quota d’accès est actif par défaut même si la simulation est désactivée',async()=>{
    const app=await start({pool});
    try{
      const send=()=>fetch(app.url+'/api',{method:'POST',headers:{Origin:app.url,'Content-Type':'application/json'},body:'{"type":"mock"}'});
      let limited=false;
      for(let i=0;i<62;i++){
        const res=await send();
        await res.text();
        if(res.status===429){limited=true;break}
        assert.equal(res.status,403);
      }
      assert.ok(limited);
    }finally{await app.stop()}
  });

  test('origine exacte, session et identité de la mutation', async () => {
    const home = await list(guest);
    assert.equal(home.mock, true);
    assert.ok(home.topics.includes(topic));
    assert.equal(home.stats, null);
    const body = creation(author, 'Consultation des habitants');
    refused(await post(author, body, null));
    refused(await post(author, body, 'https://example.test'));
    refused(await post(guest, body));
    refused(await post(alice, body));
    refused(await post(author, { ...body, title: 'Trop bref' }));
    refused(await post(author, { ...body, topic: 'Inconnu' }));
    assert.equal((await list(mod, { query: body.title })).items.length, 0);
  });

  test('seuls l’auteur et la modération voient les dépôts et les refus', async () => {
    const title = 'Publier les comptes rendus locaux';
    const id = await create(author, title);
    const pending = await detail(author, id);
    assert.equal(pending.author, author.actor);
    assert.equal(pending.phase, 'pending');
    assert.equal(pending.topic, topic);
    assert.equal((await list(author)).stats, null);
    const queue = await list(mod, { filter: 'pending', query: title });
    assert.deepEqual(queue.items.map(item => item.id), [id]);
    assert.ok(queue.stats.pending >= 1);
    assert.equal(queue.profiles[author.actor], 'Auteur');
    await hidden(guest, id, title);
    await hidden(alice, id, title);

    const reason = 'Préciser le calendrier de publication.';
    refused(await action(author, 'approve', id, 'pending', { reason }));
    refused(await action(author, 'reject', id, 'pending', { reason }));
    refused(await action(mod, 'reject', id, 'pending', { reason: 'ab' }));
    await mutate(mod, 'reject', id, 'pending', { reason });
    for (const user of [author, mod]) {
      const item = await detail(user, id);
      assert.equal(item.phase, 'rejected');
      assert.equal(item.reason, reason);
    }
    await hidden(guest, id, title);
    await hidden(bob, id, title);
    refused(await action(mod, 'approve', id, 'rejected', { reason }));
  });

  test('trois soutiens distincts déclenchent le débat, puis arguments et points', async () => {
    const title = 'Réunir une assemblée de quartier';
    const id = await approved(title);
    assert.equal((await detail(guest, id)).phase, 'support');
    refused(await action(mod, 'open', id, 'support'));
    refused(await action(alice, 'support', id, 'pending'));
    await duplicate(alice, 'support', id, 'support');
    const first = await detail(alice, id);
    assert.equal(first.supports, 1);
    assert.equal(first.supported, true);
    assert.equal((await detail(bob, id)).supported, false);
    await mutate(bob, 'support', id, 'support');
    assert.equal((await detail(guest, id)).phase, 'support');
    await mutate(carol, 'support', id, 'support');
    const item = await detail(guest, id);
    assert.equal(item.supports, 3);
    assert.equal(item.phase, 'debate');
    refused(await action(alice, 'vote', id, 'debate', { choice: 'oui' }));

    const text = 'Les habitants pourront débattre directement.';
    refused(await action(alice, 'argue', id, 'debate', { side: 'neutre', text }));
    await mutate(alice, 'argue', id, 'debate', { side: 'pour', text });
    await mutate(bob, 'argue', id, 'debate', { side: 'contre', text: 'Le lieu reste difficile d’accès.' });
    const [summary] = (await list(alice, { query: title, filter: 'debate' })).items;
    assert.equal(summary.argCount, 2);
    assert.equal(summary.participated, true);
    assert.equal(summary.args?.length ?? 0, 0);
    const { args } = await detail(carol, id);
    assert.equal(args.length, 2);
    const arg = args.find(a => a.side === 'pour');
    assert.equal(arg.author, alice.actor);
    assert.equal(arg.text, text);
    const point = { argId: arg.id, active: true };
    await mutate(carol, 'point', id, 'debate', point);
    for (const user of [carol, bob]) {
      const voted = (await detail(user, id)).args.find(a => a.id === arg.id);
      assert.equal(voted.count, 1);
      assert.equal(voted.mine, user === carol);
    }
    await mutate(carol, 'point', id, 'debate', { ...point, active: false });
    const cleared = (await detail(carol, id)).args.find(a => a.id === arg.id);
    assert.equal(cleared.count, 0);
    assert.equal(cleared.mine, false);
  });

  test('le modérateur ne peut pas voter dans un scrutin ouvert', async () => {
    const id = await ballot('Consulter les habitants sur le budget');
    refused(await action(mod, 'vote', id, 'vote', { choice: 'oui' }));
    const item = await detail(mod, id);
    assert.equal(item.phase, 'vote');
    assert.equal(item.voted, false);
    assert.equal(item.votes, 0);
  });

  test('scrutin réservé à la bonne phase, décompte unique et résultats cachés jusqu’à la clôture', async () => {
    const title = 'Créer un conseil des habitants';
    const id = await debate(title);
    refused(await action(author, 'open', id, 'debate'));
    await mutate(mod, 'open', id, 'debate');
    refused(await action(author, 'close', id, 'vote'));
    refused(await action(alice, 'argue', id, 'vote', {
      side: 'pour', text: 'Rouvrir la discussion publique.',
    }));
    refused(await action(bob, 'vote', id, 'vote', { choice: 'peut-être' }));
    await duplicate(alice, 'vote', id, 'vote', { choice: 'oui' });
    refused(await action(alice, 'vote', id, 'vote', { choice: 'non' }));

    for (const user of [guest, alice, bob, mod]) {
      const { items } = await list(user, { filter: 'vote', query: title });
      assert.equal(items.length, 1);
      for (const item of [items[0], await detail(user, id)]) {
        assert.equal(item.phase, 'vote');
        assert.equal(item.votes, 1);
        assert.equal(item.voted, user === alice);
        assert.equal(item.result, null);
        for (const key of ['oui', 'non', 'blanc', 'consensus', 'choice']) {
          assert.equal(Object.hasOwn(item, key), false, key);
        }
      }
    }

    await mutate(mod, 'close', id, 'vote');
    refused(await action(bob, 'vote', id, 'vote', { choice: 'non' }));
    refused(await action(bob, 'vote', id, 'closed', { choice: 'non' }));
    const closed = await detail(guest, id);
    assert.equal(closed.phase, 'closed');
    assert.equal(closed.votes, 1);
    assert.deepEqual(closed.result, { oui: 1, non: 0, blanc: 0, consensus: true });
    assert.deepEqual(closed.history.map(h => h.phase), ['pending', 'support', 'debate', 'vote', 'closed']);
  });

  test('pagination des initiatives par 20 après recherche et filtrage', async () => {
    const query = 'Consultation municipale';
    const ids = [];
    for (let i = 1; i <= 21; i++) ids.push(await create(author, `${query} numéro ${i}`));
    await create(author, 'Aménager les espaces publics');
    const publicId = await approved(`${query} approuvée`);
    const aliceId = await approved(`${query} complémentaire`, alice);
    const options = { query, filter: 'pending', mine: true };
    const first = await list(author, options);
    const second = await list(author, { ...options, page: 2 });
    assert.equal(first.page, 1);
    assert.equal(second.page, 2);
    assert.equal(first.pages, 2);
    assert.equal(second.pages, 2);
    assert.equal(first.items.length, 20);
    assert.equal(second.items.length, 1);
    assert.deepEqual([...first.items, ...second.items].map(i => i.id).sort(), ids.sort());
    const visible = await list(alice, { query, filter: 'support' });
    assert.deepEqual(visible.items.map(i => i.id).sort(), [publicId, aliceId].sort());
    const mine = await list(alice, { query, filter: 'support', mine: true });
    assert.deepEqual(mine.items.map(i => i.id), [aliceId]);
  });

  test('pagination de la fiche par 50 arguments sans perte ni doublon', async () => {
    const title = 'Organiser des ateliers participatifs';
    const id = await debate(title);
    const texts = [];
    for (let i = 1; i <= 51; i++) {
      const text = `Observation sur les ateliers numéro ${i}`;
      texts.push(text);
      await mutate(alice, 'argue', id, 'debate', { side: 'pour', text });
    }
    const first = await detail(guest, id);
    const second = await detail(guest, id, 2);
    assert.equal(first.argCount, 51);
    assert.equal(first.argPages, 2);
    assert.equal(second.argPages, 2);
    assert.equal(first.args.length, 50);
    assert.equal(second.args.length, 1);
    const args = [...first.args, ...second.args];
    assert.equal(new Set(args.map(a => a.id)).size, 51);
    assert.deepEqual(args.map(a => a.text).sort(), texts.sort());
  });

  for (const [label, result] of [
    ['75 % des exprimés malgré un blanc', { oui: 3, non: 1, blanc: 1, consensus: true }],
    ['aucun suffrage exprimé', { oui: 0, non: 0, blanc: 1, consensus: false }],
    ['38 sur 51, soit 74,51 % arrondis à deux décimales', { oui: 38, non: 13, blanc: 0, consensus: false }],
  ]) {
    test(`consensus avec ${label}`, async () => {
      const id = await ballot(`Consultation citoyenne avec ${label}`);
      const voters = [alice, bob, carol, author, david];
      for (const choice of ['oui', 'non', 'blanc']) {
        for (let i = 0; i < result[choice]; i++) {
          const user = voters.shift() ?? await account(`Electeur${choice}${i}`);
          await mutate(user, 'vote', id, 'vote', { choice });
        }
      }
      await mutate(mod, 'close', id, 'vote');
      const item = await detail(guest, id);
      assert.equal(item.votes, result.oui + result.non + result.blanc);
      assert.deepEqual(item.result, result);
    });
  }
});
