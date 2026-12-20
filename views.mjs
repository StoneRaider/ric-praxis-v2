import {topics,uuid,fail} from './actions.mjs';

const pageNumber=x=>Number.isSafeInteger(x)&&x>0&&x<=1000000?x:1;
export async function list(pool,user,a,mock){
  const actor=user?.id??null,role=user?.role??'guest';
  const profiles={},params=[actor];
  const where=[role==='mod'?'TRUE':"(i.phase NOT IN ('pending','rejected') OR i.author=$1)"];
  const add=(col,val)=>where.push(col+'$'+params.push(val));
  const active=`(i.author=$1 OR EXISTS(SELECT FROM supports WHERE proposal=i.id AND participant=$1)
    OR EXISTS(SELECT FROM attendance WHERE proposal=i.id AND participant=$1)
    OR EXISTS(SELECT FROM arguments ar WHERE ar.proposal=i.id AND
      (ar.author=$1 OR EXISTS(SELECT FROM points WHERE arg=ar.id AND participant=$1))))`;
  if(a.id) add('i.id=',uuid(a.id));
  else{
    if(a.filter&&a.filter!=='all') add('i.phase=',String(a.filter).slice(0,20));
    if(a.query) add("lower(i.title||' '||i.topic) LIKE ","%"+String(a.query).toLowerCase().slice(0,160).replaceAll('\\','\\\\').replace(/[%_]/g,'\\$&')+"%");
    if(a.mine) where.push(active);
  }
  const page=a.id?1:pageNumber(a.page);
  const scope=where.join(' AND ');
  const {rows}=await pool.query(`SELECT i.id,i.author,u.name,i.title,i.description,i.topic,i.phase,i.reason,i.history,i.result,
    (SELECT count(*)::int FROM supports WHERE proposal=i.id) supports,
    EXISTS(SELECT FROM supports WHERE proposal=i.id AND participant=$1) supported,
    (SELECT coalesce(sum(n),0)::int FROM counters WHERE proposal=i.id) votes,
    EXISTS(SELECT FROM attendance WHERE proposal=i.id AND participant=$1) voted,
    (SELECT count(*)::int FROM arguments WHERE proposal=i.id) AS "argCount",
    coalesce(${active},false) participated
    FROM (SELECT * FROM initiatives i WHERE ${scope} ORDER BY created_at DESC,id DESC LIMIT 20 OFFSET ${20*(page-1)}) i
    JOIN users u ON u.id=i.author ORDER BY i.created_at DESC,i.id DESC`,params);
  if(a.id&&!rows.length) fail('Initiative introuvable.',404);
  let pages=1;
  if(!a.id&&(rows.length===20||page>1)){
    const count=await pool.query('SELECT count(*) n FROM initiatives i WHERE $1::uuid IS NOT DISTINCT FROM $1 AND '+scope,params);
    pages=Math.max(1,Math.ceil(Number(count.rows[0].n)/20));
  }
  for(const p of rows){
    profiles[p.author]=p.name;
    delete p.name;
    p.args=[];
    p.argPages=Math.max(1,Math.ceil(p.argCount/50));
    if(a.id&&p.argCount){
      const res=await pool.query(`SELECT ar.id,ar.author,u.name,ar.side,ar.content AS text,ar.score AS count,
        EXISTS(SELECT FROM points WHERE arg=ar.id AND participant=$1) mine
        FROM arguments ar JOIN users u ON ar.author=u.id
        WHERE ar.proposal=$2 ORDER BY ar.score DESC,ar.created_at,ar.id LIMIT 50 OFFSET $3`,
        [actor,p.id,50*(pageNumber(a.argPage)-1)]);
      for(const row of res.rows){profiles[row.author]=row.name;delete row.name}
      p.args=res.rows;
    }
  }
  if(user) profiles[actor]=user.name;
  let stats=null;
  if(role==='mod'&&!a.id){
    stats=(await pool.query(`SELECT (SELECT count(*)::int FROM users) users,
      count(*) FILTER(WHERE phase='pending')::int pending,count(*) FILTER(WHERE phase='debate')::int debate,
      count(*) FILTER(WHERE phase='vote')::int vote,count(*) FILTER(WHERE phase='closed')::int closed FROM initiatives`)).rows[0];
  }
  return {actor,role,mock,profiles,topics,items:rows,page,pages,stats};
}
