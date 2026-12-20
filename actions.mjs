import {transaction} from './db.mjs';

export const topics=['Démocratie','Économie','Environnement','Justice','Éducation','Santé','Autre'];
export function fail(message,status=400){throw Object.assign(new Error(message),{status})}
export function uuid(value){
  if(typeof value!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) fail('Identifiant invalide.');
  return value;
}
function field(raw,min,max){
  const value=typeof raw==='string'?raw.normalize('NFC').trim().replace(/\s+/gu,' '):'';
  if([...value].length<min||value.length>max||value.includes('\0')) fail('Saisir entre '+min+' et '+max+' caractères.');
  return value;
}
export async function change(pool,user,a,client=null){
  if(!user) fail('Connexion requise.',401);
  const who=user.id;
  if(who!==a.actor) fail('Compte modifié. Rechargez la page.',409);
  const admin=['approve','reject','open','close'].includes(a.type);
  if(admin!==(user.role==='mod')) fail('Rôle incompatible avec cette action.',403);
  if(a.type==='create'){
    if(!topics.includes(a.topic)) fail('Thème inconnu.');
    const title=field(a.title,10,160);
    const {rows}=await (client??pool).query(`INSERT INTO initiatives(author,title,description,topic)
      SELECT $1,$2,$3,$4 WHERE NOT EXISTS(SELECT FROM initiatives WHERE lower(title)=lower($2)
      AND phase NOT IN ('pending','rejected')) RETURNING id`,[who,title,field(a.description,10,1200),a.topic]);
    if(!rows.length) fail('Titre déjà publié.');
    return rows[0].id;
  }
  const id=uuid(a.id);
  const write=async c=>{
    const exclusive=admin||a.type==='support';
    const {rows:[p]}=await c.query('SELECT phase,author FROM initiatives WHERE id=$1 FOR '+(exclusive?'UPDATE':'SHARE'),[id]);
    if(!p||(!admin&&['pending','rejected'].includes(p.phase)&&p.author!==who)) fail('Initiative introuvable.',404);
    const expected={approve:'pending',reject:'pending',support:'support',argue:'debate',point:'debate',open:'debate',vote:'vote',close:'vote'};
    if(p.phase!==a.expectedPhase||p.phase!==expected[a.type]) fail('Action impossible à cette étape.',409);
    async function move(next,reason='',result=null){
      await c.query(`UPDATE initiatives SET phase=$2,reason=$3,result=$4,
        history=history||jsonb_build_object('phase',$2::text,'date',clock_timestamp()) WHERE id=$1`,[id,next,reason,result]);
    }
    switch(a.type){
      case 'approve':await move('support');break;
      case 'reject':await move('rejected',field(a.reason,3,300));break;
      case 'support':{
        await c.query('INSERT INTO supports VALUES($1,$2)',[id,who]);
        const {rows:[{n}]}=await c.query('SELECT count(*)::int n FROM supports WHERE proposal=$1',[id]);
        if(n===3) await move('debate');
        break;
      }
      case 'argue':
        if(!['pour','contre'].includes(a.side)) fail('Choisir pour ou contre.');
        await c.query('INSERT INTO arguments(proposal,author,side,content) VALUES($1,$2,$3,$4)',[id,who,a.side,field(a.text,10,700)]);
        break;
      case 'point':{
        if(typeof a.active!=='boolean') fail('Point invalide.');
        const arg=uuid(a.argId);
        const locked=await c.query('SELECT id FROM arguments WHERE id=$1 AND proposal=$2 FOR UPDATE',[arg,id]);
        if(!locked.rowCount) fail('Argument introuvable.',404);
        const sql=a.active?'INSERT INTO points VALUES($1,$2)':'DELETE FROM points WHERE arg=$1 AND participant=$2';
        if(!(await c.query(sql,[arg,who])).rowCount) fail('Aucun point à retirer.');
        await c.query('UPDATE arguments SET score=score+$2 WHERE id=$1',[arg,a.active?1:-1]);
        break;
      }
      case 'open':await move('vote');break;
      case 'vote':
        if(!['oui','non','blanc'].includes(a.choice)) fail('Bulletin invalide.');
        await c.query(`WITH marked AS (
          INSERT INTO attendance VALUES($1,$2) RETURNING proposal,participant
        ), cast_vote AS (
          INSERT INTO ballots SELECT proposal,$3 FROM marked
        )
        INSERT INTO counters SELECT proposal,get_byte(uuid_send(participant),0),1 FROM marked
        ON CONFLICT(proposal,bucket) DO UPDATE SET n=counters.n+1`,[id,who,a.choice]);
        break;
      case 'close':{
        const {rows:[r]}=await c.query(`SELECT count(*) FILTER(WHERE choice='oui')::int oui,
          count(*) FILTER(WHERE choice='non')::int non,count(*) FILTER(WHERE choice='blanc')::int blanc,
          (SELECT count(*)::int FROM attendance WHERE proposal=$1) n FROM ballots WHERE proposal=$1`,[id]);
        const {oui,non,blanc}=r;
        if(oui+non+blanc!==r.n) fail('Écart de décompte. Clôture suspendue.',409);
        await move('closed','',{oui,non,blanc,consensus:oui+non>0 && oui*4>=3*(oui+non)});
        break;
      }
      default:fail('Action inconnue.');
    }
    return id;
  };
  return client?write(client):transaction(pool,write);
}
