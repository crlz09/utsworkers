// Role/navigation checks with isolated auth/API fixtures; no production writes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Buffer} from 'node:buffer';
const {chromium}=await import(process.env.UTS_PLAYWRIGHT_MODULE||'playwright');
const env=readFileSync(new URL('../.env.local',import.meta.url),'utf8');
const host=new URL(env.match(/^VITE_SUPABASE_URL\s*=\s*["']?([^\s"']+)/m)[1]).hostname;
const browser=await chromium.launch({headless:true});
try{
  for(const [index,email,allowed] of [[1,'carlosjmr12@gmail.com',true],[2,'enmanuel2050@gmail.com',true],[3,'andrearamirez@universaltalentsource.com',false],[4,'mariaalana@universaltalentsource.com',false]]){
    const user={id:`00000000-0000-4000-8000-${String(index).padStart(12,'0')}`,email,aud:'authenticated',app_metadata:{},user_metadata:{can_access_payroll:true}};
    const context=await browser.newContext();let payrollReads=0;
    const token=Buffer.from(JSON.stringify({sub:user.id,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url');
    await context.addInitScript(({key,user,token})=>localStorage.setItem(key,JSON.stringify({access_token:`e30.${token}.mock`,refresh_token:'mock',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user})),{key:`sb-${host.split('.')[0]}-auth-token`,user,token});
    await context.route(`https://${host}/**`,async route=>{
      const req=route.request(),url=new URL(req.url()),table=url.pathname.split('/').at(-1);
      const send=value=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(value)});
      if(url.pathname.includes('/auth/v1/user'))return send(user);
      if(table==='admin_permissions')return send({user_id:user.id,can_edit_workers:true,can_delete_workers:index!==4,can_access_payroll:allowed});
      if(table==='client_users')return send(null);
      if(table==='planner_note_unread_count')return send(0);
      if(table==='get_payroll_cts_week'){payrollReads++;assert.ok(allowed);return send({report:null,lines:[],entries:[]});}
      if(table==='payroll_draft_lines'){payrollReads++;assert.ok(allowed);}
      assert.equal(req.method(),'GET',`Unexpected write ${url.pathname}`);return send([]);
    });
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(`${process.env.UTS_BASE_URL||'http://127.0.0.1:5174'}/payroll?view=paystubs`);
    if(allowed){await page.getByRole('heading',{name:'1099 weekly paystubs',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Payroll',exact:true}).count(),1);assert.ok(payrollReads>0);}
    else{await page.getByText('Payroll administrator access is required to view this information.',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Payroll',exact:true}).count(),0);assert.equal(payrollReads,0);}
    if(index===3)assert.equal(await page.getByRole('button',{name:'Activity',exact:true}).count(),1,'Other supervisor tools remain available');
    assert.deepEqual(errors,[]);await context.close();
  }
  console.log('Browser verified: Carlos and Enmanuel allowed; Andrea and other staff denied, Payroll navigation hidden, direct route denied, metadata ignored, no unauthorized Payroll requests.');
}finally{await browser.close();}
