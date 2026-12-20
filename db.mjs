import pg from 'pg';
import {readFileSync} from 'node:fs';

export function createPool({schema='ric',max=24}={}){
  if(!/^(ric|(?:test|bench)_[a-z0-9_]{3,48})$/.test(schema)) throw Error('Schéma refusé');
  const {port,password}=JSON.parse(readFileSync(new URL('./.local/db.json',import.meta.url)));
  const pool=new pg.Pool({host:'127.0.0.1',database:'ric',user:'postgres',port,password,max,
    options:'-c search_path='+schema,connectionTimeoutMillis:15000,idleTimeoutMillis:20000});
  pool.schema=schema;
  pool.on('error',()=>console.error('Connexion de base interrompue'));
  return pool;
}
export async function migrate(pool){
  await pool.query('CREATE SCHEMA IF NOT EXISTS '+pool.schema);
  await pool.query(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
}
export async function transaction(pool,work){
  const c=await pool.connect();
  try{
    await c.query('BEGIN');
    const result=await work(c);
    await c.query('COMMIT');
    return result;
  }catch(e){await c.query('ROLLBACK');throw e}
  finally{c.release()}
}
