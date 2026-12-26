import express from 'express'; import {z} from 'zod';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as s from './service.js';
import {runTurn,callModel,type LLM} from './genie.js';
const str=z.string(),num=z.number(),int=z.number().int();
const item=z.object({dish_id:str,name:str,qty:int,price:int}), cartOut={items:z.array(item),total:int};
const orderOut={order_id:str,status:str,total:int,items:z.array(item),eta_minutes:int};
const oid={order_id:str.uuid()};

export function mcp(db:s.DB,u:any){
  const m=new McpServer({name:'twiggy',version:'1.0.0'});
  const tool=(name:string,description:string,inputSchema:any,outputSchema:any,fn:(a:any)=>Promise<any>)=>
    m.registerTool(name,{description,inputSchema,outputSchema},async(a:any)=>{
      try{const out=await fn(a); return {content:[{type:'text' as const,text:JSON.stringify(out)}],structuredContent:out};}
      catch(e:any){return {content:[{type:'text' as const,text:e.message}],isError:true};}});
  const dish=z.object({dish_id:str,name:str,price:int,spice_level:int,eta_minutes:int});
  tool('search_restaurants',"Search open restaurants in the user's city; results already respect diet and allergies",
    {query:str.optional(),cuisine:str.optional(),veg_only:z.boolean().optional(),max_price:num.optional(),min_rating:num.optional(),max_eta:num.optional(),min_spice:int.optional()},
    {restaurants:z.array(z.object({restaurant_id:str,name:str,cuisine:str,rating:num,dishes:z.array(dish)}))},a=>s.search(db,u,a));
  tool('get_menu','Menu of one restaurant; blocked_reason marks dishes this user cannot order',{restaurant_id:str},
    {restaurant_id:str,name:str,is_open:z.boolean(),dishes:z.array(dish.extend({veg_type:str,allergens:z.array(str),blocked_reason:str.nullable()}))},
    a=>s.menu(db,u,a.restaurant_id));
  tool('add_to_cart','Add quantity of a dish; quantity 0 removes it',{dish_id:str,quantity:int.min(0).max(20).default(1)},cartOut,a=>s.addToCart(db,u,a));
  tool('view_cart','Show the cart',{},cartOut,()=>s.viewCart(db,u));
  tool('preview_order','Preview the cart and get a confirmation_id. Show it to the user and wait for yes',{max_total:num.optional()},
    {...cartOut,confirmation_id:str,address:str,eta_minutes:int,over_budget:z.boolean(),needs_extra_confirmation:z.boolean()},a=>s.preview(db,u,a));
  tool('place_order','Place the order, only after the user approved the preview',{confirmation_id:str.uuid(),acknowledged_total:int.optional()},orderOut,a=>s.place(db,u,a));
  tool('track_order','Order status',oid,orderOut,a=>s.track(db,u,a.order_id));
  tool('cancel_order','Cancel an order before preparation starts',oid,orderOut,a=>s.cancel(db,u,a.order_id));
  return m;
}
const profile=z.object({diet:z.enum(['veg','jain','eggetarian','nonveg']),allergens:z.array(str).default([]),city:str,budget:int.positive().default(500)});
const signup=profile.extend({email:str.email(),password:str.min(8),address:str.optional()});

export function makeApp(db:s.DB,llm:LLM=callModel){
  const app=express(); app.use(express.json({limit:'1mb'})); app.use(express.static('public')); app.get('/',(_req,res)=>res.redirect('/index.html'));
  const route=(path:string,fn:(b:any)=>Promise<string>)=>app.post(path,async(req,res)=>{
    try{res.json({token:await fn(req.body)});}catch(e:any){res.status(400).json({error:e.code==='23505'?'email already registered':e.message});}});
  route('/api/eval/token',b=>s.createUser(db,profile.parse(b)));
  route('/api/signup',b=>s.createUser(db,signup.parse(b)));
  route('/api/login',b=>s.login(db,str.parse(b.email),str.parse(b.password)));
  app.post('/api/chat',async(req,res)=>{
    const u=await s.userFor(db,req.headers.authorization?.replace(/^Bearer /i,'')??'');
    if(!u) return void res.status(401).json({error:'please log in'});
    res.setHeader('content-type','application/x-ndjson');
    const emit=(e:any)=>res.write(JSON.stringify(e)+'\n');
    try{await runTurn(mcp(db,u),req.body.messages??[],llm,emit);}catch(e:any){emit({type:'text',text:e.message});}
    res.end();
  });
  app.all('/mcp',async(req,res)=>{
    const u=await s.userFor(db,req.headers.authorization?.replace(/^Bearer /i,'')??'');
    if(!u) return void res.status(401).json({error:'invalid bearer token'});
    if(req.method!=='POST') return void res.status(405).end(); // stateless: no sessions
    const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
    await mcp(db,u).connect(transport); await transport.handleRequest(req,res,req.body);
  });
  return app;
}
