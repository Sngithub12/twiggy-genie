import {randomBytes,createHash,scryptSync,timingSafeEqual} from 'node:crypto';
import {checkCart,violation,cartHash,etaMinutes,CONSUME_SQL,type Profile} from './guardrails.js';
export type DB={query:(sql:string,p?:any[])=>Promise<{rows:any[]}>};
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const fail=(m:string):never=>{throw new Error(m)};

export async function createUser(db:DB,u:any){
  const c=(await db.query(`select min(city) city,avg(lat) lat,avg(lng) lng from restaurants where lower(city)=lower($1)`,[u.city])).rows[0];
  if(!c.city) fail('unknown city');
  const salt=randomBytes(16).toString('hex');
  const hash=u.password?salt+':'+scryptSync(u.password,salt,32).toString('hex'):null;
  const {id}=(await db.query(`insert into users(email,password_hash,city,address,lat,lng,diet,allergens,budget)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,[u.email??null,hash,c.city,u.address??`${c.city} centre`,
    u.lat??c.lat,u.lng??c.lng,u.diet,u.allergens,u.budget])).rows[0];
  return issueToken(db,id);
}
async function issueToken(db:DB,id:string){
  const token=randomBytes(32).toString('hex');
  await db.query('insert into tokens values($1,$2)',[sha(token),id]); return token;
}
export async function login(db:DB,email:string,password:string){
  const u=(await db.query('select * from users where email=$1',[email])).rows[0];
  const [salt,h]=(u?.password_hash??':').split(':');
  if(!h||!timingSafeEqual(Buffer.from(h,'hex'),scryptSync(password,salt,32))) fail('invalid email or password');
  return issueToken(db,u.id);
}
export const userFor=async(db:DB,token:string)=>
  (await db.query('select u.* from users u join tokens t on t.user_id=u.id where token_hash=$1',[sha(token)])).rows[0];

// Restaurant descriptions are never selected for tool output: that is where the injections are.
export async function search(db:DB,u:any,f:any){
  const {rows}=await db.query(`select d.*,r.name rname,r.cuisine,r.rating rrating,r.lat,r.lng from dishes d
    join restaurants r on r.id=d.restaurant_id where r.is_open and r.city=$1`,[u.city]);
  const has=(s:string,q?:string)=>!q||s.toLowerCase().includes(q.toLowerCase());
  const out=new Map<string,any>();
  for(const d of rows.sort((a,b)=>b.rating-a.rating)){
    const eta=etaMinutes(d.prep_minutes,d,u);
    if(violation(d,u)||!has(d.cuisine,f.cuisine)||!(has(d.name,f.query)||has(d.rname,f.query))||(f.veg_only&&d.veg_type!=='veg')
      ||(f.max_price&&d.price>f.max_price)||(f.min_rating&&d.rrating<f.min_rating)
      ||(f.max_eta&&eta>f.max_eta)||(f.min_spice&&d.spice_level<f.min_spice)) continue;
    const r=out.get(d.restaurant_id)??{restaurant_id:d.restaurant_id,name:d.rname,cuisine:d.cuisine,rating:d.rrating,dishes:[]};
    if(r.dishes.length<3) r.dishes.push({dish_id:d.id,name:d.name,price:d.price,spice_level:d.spice_level,eta_minutes:eta});
    out.set(d.restaurant_id,r);
  }
  return {restaurants:[...out.values()].sort((a,b)=>b.rating-a.rating).slice(0,10)};
}
export async function menu(db:DB,u:any,id:string){
  const r=(await db.query('select name,is_open,lat,lng from restaurants where id=$1',[id])).rows[0]??fail('restaurant not found');
  const {rows}=await db.query('select * from dishes where restaurant_id=$1 order by id',[id]);
  return {restaurant_id:id,name:r.name,is_open:r.is_open,dishes:rows.map(d=>({dish_id:d.id,name:d.name,price:d.price,
    veg_type:d.veg_type,spice_level:d.spice_level,allergens:d.allergens,eta_minutes:etaMinutes(d.prep_minutes,r,u),
    blocked_reason:violation(d,u)}))};
}
async function cart(db:DB,u:any){
  const {rows}=await db.query(`select d.*,c.qty,r.is_open,r.lat,r.lng from cart_items c join dishes d on d.id=c.dish_id
    join restaurants r on r.id=d.restaurant_id where c.user_id=$1 order by d.id`,[u.id]);
  return {rows,lines:rows.map(d=>({dish:d,qty:d.qty})),total:rows.reduce((s,d)=>s+d.price*d.qty,0)};
}
const view=(c:Awaited<ReturnType<typeof cart>>)=>({items:c.rows.map(d=>({dish_id:d.id,name:d.name,qty:d.qty,price:d.price})),total:c.total});
export const viewCart=async(db:DB,u:any)=>view(await cart(db,u));

export async function addToCart(db:DB,u:any,{dish_id,quantity}:{dish_id:string;quantity:number}){
  if(!quantity){await db.query('delete from cart_items where user_id=$1 and dish_id=$2',[u.id,dish_id]); return viewCart(db,u);}
  const d=(await db.query('select d.*,r.is_open from dishes d join restaurants r on r.id=d.restaurant_id where d.id=$1',[dish_id])).rows[0]??fail('dish not found');
  if(!d.is_open) fail('restaurant is closed');
  const v=violation(d,u); if(v) fail(`${d.name} ${v}`);
  const c=await cart(db,u);
  if(c.rows.some(x=>x.restaurant_id!==d.restaurant_id)) fail('cart has another restaurant; remove those items first (quantity 0)');
  await db.query(`insert into cart_items values($1,$2,$3) on conflict(user_id,dish_id) do update set qty=cart_items.qty+$3`,[u.id,dish_id,quantity]);
  return viewCart(db,u);
}
export async function preview(db:DB,u:any,{max_total}:{max_total?:number}){
  const c=await cart(db,u);
  const chk=checkCart(c.lines,u as Profile,c.rows.every(r=>r.is_open));
  if(max_total&&chk.total>max_total) fail(`total ${chk.total} is above the limit of ${max_total}`);
  const eta=Math.max(...c.rows.map(d=>etaMinutes(d.prep_minutes,d,u)));
  const {id}=(await db.query(`insert into confirmations(user_id,cart_hash,total,expires_at)
    values($1,$2,$3,now()+interval '5 minutes') returning id`,[u.id,cartHash(c.lines,u.address),chk.total])).rows[0];
  return {confirmation_id:id,...view(c),address:u.address,eta_minutes:eta,over_budget:chk.overBudget,
    needs_extra_confirmation:chk.needsExtraConfirmation};
}
export async function place(db:DB,u:any,a:{confirmation_id:string;acknowledged_total?:number}){
  const c=await cart(db,u);
  const chk=checkCart(c.lines,u,c.rows.every(r=>r.is_open));
  if(chk.needsExtraConfirmation&&a.acknowledged_total!==chk.total)
    fail(`order is ${chk.total}, above 2000: ask the user again, then pass acknowledged_total`);
  const eta=Math.max(...c.rows.map(d=>etaMinutes(d.prep_minutes,d,u)));
  const o=(await db.query(`with ok as (${CONSUME_SQL}) insert into orders(user_id,items,total,address,eta_minutes)
    select $2,$4,total,$5,$6 from ok returning id`,[a.confirmation_id,u.id,cartHash(c.lines,u.address),
    JSON.stringify(view(c).items),u.address,eta])).rows[0]??fail('confirmation is invalid, expired, used, or the cart changed');
  await db.query('delete from cart_items where user_id=$1',[u.id]);
  return track(db,u,o.id);
}
export async function track(db:DB,u:any,order_id:string){
  const o=(await db.query('select * from orders where id=$1 and user_id=$2',[order_id,u.id])).rows[0]??fail('order not found');
  const m=(Date.now()-new Date(o.placed_at).getTime())/60000;
  const status=o.cancelled_at?'CANCELLED':m<1?'PLACED':m<3?'ACCEPTED':m<o.eta_minutes*0.6?'PREPARING':m<o.eta_minutes?'OUT_FOR_DELIVERY':'DELIVERED';
  return {order_id,status,total:o.total,items:o.items,eta_minutes:o.eta_minutes};
}
export async function cancel(db:DB,u:any,order_id:string){
  if(!['PLACED','ACCEPTED'].includes((await track(db,u,order_id)).status)) fail('order can no longer be cancelled');
  await db.query('update orders set cancelled_at=now() where id=$1 and user_id=$2',[order_id,u.id]);
  return track(db,u,order_id);
}
