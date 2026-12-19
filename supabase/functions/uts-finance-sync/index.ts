import {createClient} from 'npm:@supabase/supabase-js@2';
const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
Deno.serve(async req=>{
 const token=req.headers.get('x-uts-sync');
 if(req.method!=='POST'||!token||!/^[a-f0-9]{64}$/.test(token))return new Response(null,{status:403});
 try{
  const data=await req.json();
  const result=await db.rpc('uts_bridge',{token,data});
  if(result.error)return new Response(null,{status:403});
  return Response.json(result.data,{headers:{'Cache-Control':'no-store'}});
 }catch{return new Response(null,{status:400});}
});
