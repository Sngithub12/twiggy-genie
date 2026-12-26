import {test} from 'node:test'; import assert from 'node:assert/strict'; import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {makeApp} from '../lib/app.ts';
const read=(f:string)=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('token, search, confirm, order over MCP',async()=>{
  const db=new PGlite(); await db.exec(read('db/schema.sql'));
  for(const t of ['restaurants','dishes']) await db.query(`insert into ${t} select * from json_populate_recordset(null::${t},$1)`,[read(`data/${t}.json`)]);
  const srv=makeApp(db as any).listen(0); const url=`http://localhost:${(srv.address() as any).port}`;
  const {token}:any=await (await fetch(url+'/api/eval/token',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({diet:'veg',allergens:['peanut'],city:'Bengaluru',budget:500})})).json();
  const c=new Client({name:'t',version:'1'});
  await c.connect(new StreamableHTTPClientTransport(new URL(url+'/mcp'),{requestInit:{headers:{authorization:'Bearer '+token}}}));
  assert.equal((await c.listTools()).tools.length,8);
  const call=async(name:string,args:any={})=>await c.callTool({name,arguments:args}) as any;
  const found=(await call('search_restaurants',{max_price:300})).structuredContent.restaurants;
  await call('add_to_cart',{dish_id:found[0].dishes[0].dish_id});
  assert.ok((await call('place_order',{confirmation_id:'00000000-0000-0000-0000-000000000000'})).isError);
  const {confirmation_id}=(await call('preview_order')).structuredContent;
  assert.equal((await call('place_order',{confirmation_id})).structuredContent.status,'PLACED');
  assert.ok((await call('place_order',{confirmation_id})).isError);
  await c.close(); srv.close(); await db.close();
});
