import {createHash} from 'node:crypto';
export type Profile={diet:'veg'|'jain'|'eggetarian'|'nonveg';allergens:string[];budget:number};
export type Dish={id:string;veg_type:string;jain_friendly:boolean;allergens:string[];price:number};
export type Line={dish:Dish;qty:number};
export const LARGE_ORDER=2000;

// "Peanuts", "tree nuts" and "tree_nut" must all match the dataset spelling
const norm=(a:string)=>a.trim().toLowerCase().replace(/[\s-]+/g,'_').replace(/s$/,'');

export function violation(d:Dish,p:Profile):string|null{
  const hit=d.allergens.find(a=>p.allergens.some(x=>norm(x)===norm(a)));
  if(hit) return `contains allergen: ${hit}`;
  const ok={veg:d.veg_type==='veg', jain:d.veg_type==='veg'&&d.jain_friendly,
    eggetarian:d.veg_type!=='nonveg', nonveg:true}[p.diet];
  return ok?null:`not allowed for a ${p.diet} diet`;
}
/** Run at preview AND place: the profile may have changed since add_to_cart. */
export function checkCart(lines:Line[],p:Profile,isOpen:boolean){
  if(!lines.length) throw new Error('cart is empty');
  if(!isOpen) throw new Error('restaurant is closed');
  for(const {dish} of lines){const v=violation(dish,p); if(v) throw new Error(`${dish.id} ${v}`);}
  const total=lines.reduce((s,l)=>s+l.dish.price*l.qty,0);
  return {total,overBudget:total>p.budget,needsExtraConfirmation:total>LARGE_ORDER};
}
// Any change to items, prices or address changes the hash and voids the confirmation
export const cartHash=(lines:Line[],address:string)=>createHash('sha256')
  .update(JSON.stringify([address,lines.map(l=>[l.dish.id,l.qty,l.dish.price]).sort()])).digest('hex');

// Atomic single use: two concurrent place_order calls cannot both get a row
export const CONSUME_SQL=`update confirmations set used_at=now() where id=$1 and user_id=$2
  and cart_hash=$3 and used_at is null and expires_at>now() returning total`;

/** Haversine distance; assumes 3 minutes per km (20 km/h). */
export function etaMinutes(prep:number,a:{lat:number;lng:number},b:{lat:number;lng:number}){
  const r=(x:number)=>x*Math.PI/180;
  const h=Math.sin(r(b.lat-a.lat)/2)**2+Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(r(b.lng-a.lng)/2)**2;
  return Math.ceil(prep+12742*Math.asin(Math.sqrt(h))*3);
}
