import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdirSync,existsSync,writeFileSync,readFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true}).trim();
const name='ric-local-'+(await import('node:crypto')).createHash('sha256').update(import.meta.url).digest('hex').slice(0,12);
mkdirSync('.local',{recursive:true,mode:0o700});
if(process.argv[2]==='stop'){
  docker('stop',name);
  console.log('Base arrêtée. Les données restent dans le conteneur.');
  process.exit();
}
if(!docker('ps','-a','--filter','name=^/'+name+'$','--format','{{.Names}}')){
  if(existsSync('.local/db.json')) throw Error('Configuration déjà présente sans conteneur. Vérifier le dossier et Docker.');
  const password=randomBytes(32).toString('hex');
  execFileSync('docker',['run','-d','--name',name,'--label','app=ric-praxis-v2',
    '--publish','127.0.0.1::5432','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB=ric',
    'postgres:17-alpine'],{env:{...process.env,POSTGRES_PASSWORD:password},windowsHide:true});
  const port=Number(docker('port',name,'5432/tcp').split(':').at(-1));
  if(!port) throw Error('Port local absent');
  writeFileSync('.local/db.json',JSON.stringify({port,password}),{mode:0o600,flag:'wx'});
}else if(docker('inspect','--format','{{.State.Running}}',name)!=='true') docker('start',name);
const saved=JSON.parse(readFileSync('.local/db.json','utf8'));
const bound=docker('port',name,'5432/tcp');
if(!/^127\.0\.0\.1:\d+$/.test(bound)) throw Error('Vérifier le port local.');
const current=Number(bound.split(':')[1]);
if(current!==saved.port) writeFileSync('.local/db.json',JSON.stringify({...saved,port:current}));
for(let attempt=0;attempt<60;attempt++){
  try{docker('exec',name,'pg_isready','-h','127.0.0.1','-U','postgres','-d','ric');break}
  catch{if(attempt===59) throw Error('PostgreSQL indisponible');await wait(500)}
}
console.log('PostgreSQL local prêt.');
