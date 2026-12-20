import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {createPool,migrate} from './db.mjs';
import {handleAuth,authenticate,promote} from './auth.mjs';
import {change,fail} from './actions.mjs';
import {list} from './views.mjs';

const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',ttf:'font/ttf'};
const resources=['index.html','app.js','style.css','urne.svg','Poppins-Regular.ttf','Poppins-SemiBold.ttf','Poppins-Bold.ttf'];
async function body(req){
  if(req.headers['content-type']?.split(';')[0]!=='application/json') fail('Format JSON requis.',415);
  const chunks=[];
  let size=0;
  for await(const part of req){
    if((size+=part.length)>16384) fail('Requête trop grande.',413);
    chunks.push(part);
  }
  let value;
  try{value=JSON.parse(Buffer.concat(chunks).toString())}catch{fail('JSON invalide.')}
  if(!value||typeof value.type!=='string') fail('Action requise.');
  return value;
}
function limiter(){
  const buckets=new Map();
  let period=-1;
  return (key,max)=>{
    const minute=Math.floor(Date.now()/60000);
    if(period!==minute){buckets.clear();period=minute}
    if(!buckets.has(key)) buckets.set(key,{n:0});
    if(++buckets.get(key).n>max) fail('Limite atteinte. Réessayez dans une minute.',429);
  };
}
export async function start({pool,mock=false,port=0,limits=true}){
  const files=new Map(resources.map(name=>[name==='index.html'?'/':'/'+name,
    {type:types[name.split('.').at(-1)],data:readFileSync(new URL('./public/'+name,import.meta.url))}]));
  const limit=limiter();
  const server=createServer({requestTimeout:15000,headersTimeout:10000},async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'none'");
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    try{
      if('http://'+req.headers.host!==url) fail('Hôte refusé.',403);
      if(req.method==='GET'&&files.has(req.url)){
        const file=files.get(req.url);
        res.setHeader('Content-Type',file.type);
        return res.end(file.data);
      }
      if(req.url!=='/api'||req.method!=='POST') fail('Page inconnue.',404);
      if(req.headers.origin!==url) fail('Origine non autorisée.',403);
      const a=await body(req);
      const send=data=>res.end(JSON.stringify(data));
      if(['login','register','logout','mock'].includes(a.type)){
        if(limits&&a.type!=='logout') limit('auth:'+req.socket.remoteAddress,30);
        const current=await authenticate(pool,req,mock);
        if((a.actor??null)!==(current?.id??null)) fail('Compte modifié. Rechargez la page.',409);
        return send(await handleAuth(pool,req,res,a,{mock}));
      }
      const user=await authenticate(pool,req,mock);
      if(limits) limit((a.type==='list'?'read:':'write:')+(user?.id??'guest'),a.type==='list'?240:80);
      if(a.type==='list') return send(await list(pool,user,a,mock));
      send({ok:true,changed:await change(pool,user,a)});
    }catch(e){
      const duplicate=e.code==='23505';
      res.statusCode=duplicate?422:e.status??500;
      if(res.statusCode===500) console.error('Échec serveur',e.code??e.name);
      res.end(JSON.stringify({error:duplicate?'Doublon ou participation déjà enregistrée.':e.status?e.message:'Erreur de traitement.'}));
    }
  });
  server.listen(port,'127.0.0.1');
  await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port;
  return {url,async stop(){const done=once(server,'close');server.close();await done}};
}
if(import.meta.main){
  const pool=createPool();
  await migrate(pool);
  if(process.argv[2]==='promote'){
    try{await promote(pool,process.argv[3]);console.log('Modération attribuée.')}
    finally{await pool.end()}
  }else{
    const app=await start({pool,mock:process.argv.includes('--mock')});
    console.log(app.url);
    console.log('Prototype local · Ctrl+C pour arrêter');
    process.once('SIGINT',async()=>{await app.stop();await pool.end()});
  }
}
