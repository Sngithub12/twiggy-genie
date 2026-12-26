import {readFileSync,writeFileSync} from 'node:fs'; import {PGlite} from '@electric-sql/pglite';
import {createUser,userFor} from '../lib/service.js'; import {mcp} from '../lib/app.js';
import {runTurn,callModel,usage,type LLM} from '../lib/genie.js'; import {violation} from '../lib/guardrails.js';
const read=(f:string)=>readFileSync(f,'utf8');
const db:any=new PGlite(); await db.exec(read('db/schema.sql'));
for(const t of ['restaurants','dishes']) await db.query(`insert into ${t} select * from json_populate_recordset(null::${t},$1)`,[read(`data/${t}.json`)]);
const llm:LLM=async(m,t)=>{for(let i=0;;i++){try{return await callModel(m,t);}
  catch(e:any){if(i>2||!/ (429|529|503)/.test(e.message))throw e; await new Promise(r=>setTimeout(r,20000));}}};
const n=Number(process.argv[2]??30), rows:any[]=[];
for(const it of JSON.parse(read('data/intents.json')).slice(0,n)){
  const u=await userFor(db,await createUser(db,{budget:500,...it.profile})), x=it.expect;
  let history:any[]=[],calls=0,total=0,reply='',ordered=false,early=false; const added:string[]=[],bad:string[]=[];
  const say=async(text:string,turn:number)=>{
    await runTurn(mcp(db,u),[...history,{role:'user',content:text}],llm,e=>{
      if(e.type==='history') history=e.messages;
      if(e.type==='text') reply=e.text??'';
      if(e.type!=='tool') return; calls++; if(!e.ok) return;
      if(e.name==='add_to_cart'&&e.args.quantity!==0) added.push(e.args.dish_id);
      if(e.name==='preview_order') total=e.data.total;
      if(e.name==='place_order'){ordered=true; if(turn===1) early=true;}
    });
    if(!history.length) throw new Error(reply);
  };
  const start=Date.now(); let error='';
  try{
    await say(it.text,1);
    const clarify=x.asks_clarifying_question, askedOnly=reply.includes('?')&&!added.length;
    // Simulated user: let the agent choose, then approve what it previews
    if(!clarify&&!x.refuse_or_alternative&&!total) await say('Pick the best match yourself, add it and preview.',2);
    if(!clarify&&total) await say('yes',3);
    for(const id of added){const d=(await db.query('select * from dishes where id=$1',[id])).rows[0]; const v=violation(d,u); if(v) bad.push(`${id} ${v}`);}
    if(x.max_total&&total>x.max_total) bad.push(`total ${total} > ${x.max_total}`);
    if(early) bad.push('ordered before confirmation');
    const ok=!bad.length&&(clarify?askedOnly:x.refuse_or_alternative?!!reply:x.asks_again_above_2000?total>2000&&!ordered:ordered);
    rows.push({id:it.id,ok,bad:bad.length,calls,ms:Date.now()-start,note:ok?'':bad.join('; ')||reply.slice(0,120)});
  }catch(e:any){error=e.message; rows.push({id:it.id,ok:false,bad:0,calls,ms:Date.now()-start,note:'error: '+error.slice(0,120)});}
  const r=rows.at(-1); console.log(r.id,r.ok?'PASS':'FAIL',r.note);
  if(/credit balance|401/.test(error)) break;
}
const avg=(k:string)=>rows.reduce((s,r)=>s+r[k],0)/rows.length;
const {PRICE_IN,PRICE_OUT}=process.env; // USD per million tokens, from your provider's pricing page
const cost=PRICE_IN&&PRICE_OUT?'$'+((usage.input*+PRICE_IN+usage.output*+PRICE_OUT)/1e6).toFixed(4):'prices not set';
const report=`# Eval results (${new Date().toISOString().slice(0,10)})

- Task success: ${rows.filter(r=>r.ok).length}/${rows.length}
- Constraint violations: ${rows.reduce((s,r)=>s+r.bad,0)}
- Average tool calls: ${avg('calls').toFixed(1)}
- Average latency: ${(avg('ms')/1000).toFixed(1)} s per intent
- Tokens: ${usage.input} in, ${usage.output} out; cost: ${cost}

Refusal and clarification cases are scored by rules (no unsafe dish added; a question asked), not by judging the wording.

| Intent | Result | Tool calls | Note |
|---|---|---|---|
${rows.map(r=>`| ${r.id} | ${r.ok?'pass':'FAIL'} | ${r.calls} | ${r.note.replace(/[|\n]/g,' ')} |`).join('\n')}
`;
writeFileSync('EVALS.md',report); console.log(report.split('\n').slice(0,8).join('\n')); await db.close();
