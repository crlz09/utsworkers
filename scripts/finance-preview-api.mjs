// Loopback-only QA API. Synthetic sign-in only; never connect to real Auth.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
const initial=process.env.FINANCE_PREVIEW_DATA?JSON.parse(fs.readFileSync(process.env.FINANCE_PREVIEW_DATA,'utf8')):{entries:[{id:crypto.randomUUID(),reference_date:'2026-12-06',description:'Example weekly invoice',amount:10000,payroll_cost:8000,paid_at:null,kind:'invoice',version:1}],expenses:[{id:crypto.randomUUID(),reference_date:'2026-12-04',description:'Example supplies',amount:250,category:'equipment',version:1}],annotations:[]};
const data=structuredClone(initial);
const permitted={id:'00000000-0000-4000-8000-000000000001',email:'finance@example.test',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}};
const denied={...permitted,id:'00000000-0000-4000-8000-000000000002',email:'denied@example.test'};
function user(req){const token=req.headers.authorization?.slice(7)||'';try{return JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString()).sub===denied.id?denied:permitted;}catch{return null;}}
const server=http.createServer(async(req,res)=>{
 res.setHeader('Access-Control-Allow-Origin','http://127.0.0.1:4187');res.setHeader('Access-Control-Allow-Headers','*');res.setHeader('Access-Control-Allow-Methods','GET,POST,PATCH,OPTIONS');
 const send=(body,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(body));};
 if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
 let raw='';for await(const part of req)raw+=part;const body=raw?JSON.parse(raw):null;
 const url=new URL(req.url,'http://127.0.0.1:4188');
 if(url.pathname==='/auth/v1/token'){
  const u=body.email===denied.email?denied:permitted;
  const now=Math.floor(Date.now()/1000),token='e30.'+Buffer.from(JSON.stringify({sub:u.id,email:u.email,aud:'authenticated',role:'authenticated',iat:now,exp:now+3600})).toString('base64url')+'.synthetic';
  return send({access_token:token,refresh_token:'synthetic',token_type:'bearer',expires_in:3600,user:u});
 }
 if(url.pathname==='/auth/v1/user')return send(user(req)||{message:'Missing session'},user(req)?200:401);
 if(url.pathname==='/auth/v1/logout')return send({});
 const u=user(req),allow=u?.id===permitted.id;
 const name=url.pathname.split('/').at(-1);
 if(name==='admin_permissions')return send({user_id:u?.id,can_edit_workers:true,can_delete_workers:true,can_access_payroll:true});
 if(name==='client_users')return send(null);
 if(name==='finance_can_access')return send(allow);
 if(name==='finance_snapshot')return allow?send(data):send({message:'Forbidden',code:'42501'},403);
 if(name==='finance_entries'||name==='finance_expenses'||name==='finance_annotations'){
  if(!allow)return send({message:'Forbidden',code:'42501'},403);
  const list=data[name==='finance_entries'?'entries':name==='finance_expenses'?'expenses':'annotations'];
  if(req.method==='POST'){const saved={...body,version:1};list.unshift(saved);return send(saved,201);}
  const id=url.searchParams.get('id')?.replace('eq.','');const found=list.find(r=>r.id===id);
  if(req.method==='PATCH'){
   const version=Number(url.searchParams.get('version')?.replace('eq.',''));
   if(!found||found.version!==version)return send(null);
   Object.assign(found,body,{version:found.version+1});return send(found);
  }
  return send(found||null);
 }
 if(name==='workers')return send([]);
 return send([]);
});
server.listen(4188,'127.0.0.1',()=>console.log('Synthetic Finance QA API: http://127.0.0.1:4188'));
