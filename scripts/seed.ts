import {readFileSync} from 'node:fs'; import pg from 'pg';
const read=(f:string)=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const db=new pg.Client({connectionString:process.env.DATABASE_URL}); await db.connect();
await db.query(read('db/schema.sql'));
for(const t of ['restaurants','dishes']) // ids are kept as given; safe to re-run
  await db.query(`insert into ${t} select * from json_populate_recordset(null::${t},$1) on conflict (id) do nothing`,[read(`data/${t}.json`)]);
await db.end(); console.log('seeded');
