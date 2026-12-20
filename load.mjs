// Banc fermé. Aucun paramètre réseau ni aucune cible externe.
import {randomBytes,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {createPool,migrate} from './db.mjs';
import {start} from './server.mjs';
import {promote} from './auth.mjs';

const schema='bench_ric_'+randomBytes(8).toString('hex');
const pool=createPool({schema});
let app;
const report={date:new Date().toISOString(),node:process.version,stages:[]};
async function run(label,n,clients,work){
  const times=[];
  let errors=0,index=0;
  const begin=performance.now();
  await Promise.all(Array.from({length:clients},async()=>{
    while(index<n){
      const i=index++;
      const t=performance.now();
      try{await work(i)}
      catch(e){if(!errors++)console.error(label,e.code??e.name,e.status??'')}
      times.push(performance.now()-t);
    }
  }));
  const seconds=(performance.now()-begin)/1000;
  times.sort((a,b)=>a-b);
  const pct=p=>Math.round(times[Math.ceil(n*p)-1]);
  const result={label,n,clients,seconds:+seconds.toFixed(2),rps:+((n-errors)/seconds).toFixed(1),p50:pct(.50),p95:pct(.95),p99:pct(.99),errors};
  report.stages.push(result);
  console.log(JSON.stringify(result));
  assert.equal(errors,0);
}
async function post(a,cookie=''){
  const r=await fetch(app.url+'/api',{method:'POST',headers:{Origin:app.url,Cookie:cookie,'Content-Type':'application/json'},
    body:JSON.stringify(a),signal:AbortSignal.timeout(30000)});
  const data=await r.json();
  if(!r.ok) throw Object.assign(new Error('HTTP'),{status:r.status});
  return {data,cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
try{
  await migrate(pool);
  report.pg=(await pool.query('SHOW server_version')).rows[0].server_version;
  app=await start({pool,limits:false});
  const t=performance.now();
  await pool.query(`INSERT INTO users(name,email,issuer,subject)
    SELECT 'Essai '||i,'profil'||i||'@example.test','benchmark',i::text FROM generate_series(1,1000000) i`);
  report.seedSeconds=+((performance.now()-t)/1000).toFixed(2);
  report.profiles=(await pool.query('SELECT count(*)::int n FROM users')).rows[0].n;
  assert.equal(report.profiles,1000000);
  console.log('Profils externes synthétiques',report.profiles,report.seedSeconds);
  await pool.query('ANALYZE users');
  const creds=Array.from({length:32},(_,i)=>({email:'register'+i+'@example.test',password:randomBytes(18).toString('hex'),name:'Membre '+i}));
  await run('Inscriptions HTTP',32,4,i=>post({type:'register',...creds[i]}));
  await run('Connexions HTTP',32,4,i=>post({type:'login',...creds[i]}));
  await promote(pool,creds[0].email);
  const mod=(await post({type:'login',...creds[0]})).cookie;
  const {actor:admin}=(await post({type:'list'},mod)).data;
  // Sessions de banc distinctes créées en lot, comme après une identification externe.
  const {rows:sample}=await pool.query("SELECT id FROM users WHERE issuer='benchmark' LIMIT 100000");
  const sessions=sample.map(({id})=>({id,token:randomBytes(32).toString('hex')}));
  await pool.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
    SELECT h,id,now()+interval '1 hour' FROM unnest($1::text[],$2::uuid[]) AS v(h,id)`,
    [sessions.map(s=>createHash('sha256').update(s.token).digest('hex')),sessions.map(s=>s.id)]);
  const api=(i,a)=>post({...a,actor:sessions[i].id},'ric_v2_session='+sessions[i].token);
  await app.stop();
  app=await start({pool});
  const {data:{changed:id}}=await api(0,{type:'create',title:'Question synthétique de charge',description:'Données de banc isolées uniquement',topic:'Démocratie'});
  const move=(type,expectedPhase)=>post({type,id,actor:admin,expectedPhase},mod);
  await move('approve','pending');
  for(let i=0;i<3;i++)await api(i,{type:'support',id,expectedPhase:'support'});
  await move('open','debate');
  const bulk=performance.now();
  await pool.query(`WITH marked AS (
      INSERT INTO attendance SELECT $1,u.id FROM users u WHERE issuer='benchmark'
        AND NOT EXISTS(SELECT FROM sessions s WHERE s.user_id=u.id) RETURNING proposal,participant
    ), votes AS (
      INSERT INTO ballots SELECT $1, CASE WHEN n<=540000 THEN 'oui' WHEN n<=720000 THEN 'non' ELSE 'blanc' END
      FROM generate_series(1,900000) n
    ) INSERT INTO counters SELECT proposal,get_byte(uuid_send(participant),0),count(*) FROM marked GROUP BY 1,2`,[id]);
  report.bulkSeconds=+((performance.now()-bulk)/1000).toFixed(2);
  report.bulkBallots=900000;
  console.log('Injection SQL',report.bulkSeconds);
  await run('Fiches authentifiées HTTP',2000,32,i=>api(i,{type:'list',id}));
  const choices=['oui','oui','oui','non','blanc'];
  let offset=0;
  for(const [clients,n] of [[8,5000],[32,20000],[96,75000]]){
    const tasks=[run('Votes HTTP',n,clients,i=>api(offset+i,{type:'vote',id,expectedPhase:'vote',choice:choices[i%5]}))];
    if(clients===96) tasks.push(run('Lectures pendant votes',10000,8,i=>api(i,{type:'list',id})));
    await Promise.all(tasks);
    offset+=n;
  }
  const closing=performance.now();
  await move('close','vote');
  report.closeMs=Math.round(performance.now()-closing);
  const p=(await post({type:'list',id})).data.items[0];
  report.result=p.result;
  assert.equal(p.votes,1000000);
  assert.deepEqual(p.result,{oui:600000,non:200000,blanc:200000,consensus:true});
  report.dbBytes=Number((await pool.query('SELECT sum(pg_total_relation_size(oid)) n FROM pg_class WHERE relnamespace=current_schema()::regnamespace AND relkind=$1',['r'])).rows[0].n);
  console.log('Recomptage vérifié',report.result);
  writeFileSync('charge.json',JSON.stringify(report,null,2)+'\n');
}finally{
  await app?.stop();
  if(/^bench_ric_[a-f0-9]{16}$/.test(schema)) await pool.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');
  await pool.end();
}
