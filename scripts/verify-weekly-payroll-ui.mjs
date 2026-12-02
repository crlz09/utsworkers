// Browser/API contract verification with isolated fixtures. No production writes.
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { Buffer } from 'node:buffer';
const { chromium } = await import(process.env.UTS_PLAYWRIGHT_MODULE || 'playwright');
const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8');
const host = new URL(env.match(/^VITE_SUPABASE_URL\s*=\s*["']?([^\s"']+)/m)[1]).hostname;
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const admin = {id:id(1),email:'admin@example.test',app_metadata:{},user_metadata:{},aud:'authenticated'};
const candidate = (n,name,rate,pd,type='1099') => ({id:id(n),worker_id:id(n+100),cts_job_id:id(500),name_snapshot:name,worker:{id:id(n+100),name},job:{level_type:'Gaylor'},hiring_mode:'owned',candidate_status:'placed',rate_snapshot:rate,per_diem_snapshot:pd,payment_type:type,updated_at:'2026-12-01T12:00:00Z'});
const roster=[candidate(2,'Manuel Centeno',32,'$10/hr'),candidate(3,'Sindy Ruiz',28,'NO','W2'),candidate(4,'Missing Pay',null,'NO'),candidate(5,'Legacy Worker',30,'100/day')];
const payload={weekEnding:'2026-11-22',fee:5,entries:[
  {name:'CENTENO, MANUEL',contractor:'Gaylor',regular:40,overtime:36.5,rate:47,perDiemDays:0,perDiemRate:0},
  {name:'RUIZ, SINDY',contractor:'Gaylor',regular:40,overtime:25,rate:33,perDiemDays:0,perDiemRate:0},
  {name:'PAY, MISSING',contractor:'Gaylor',regular:40,overtime:0,rate:35,perDiemDays:0,perDiemRate:0},
],adjustments:[],deductions:[],sourceTotal:8257,sourceFilename:'CTS fixture.xlsx',warnings:[]};
let report={id:id(20),week_ending:payload.weekEnding,payload,revision:1,total:8257,invoice_id:id(21)},saved=null,saves=0,conversions=0;
const browser=await chromium.launch({headless:true,...(process.env.UTS_CHROME_PATH?{executablePath:process.env.UTS_CHROME_PATH}:{})});
try {
  mkdirSync('tmp/weekly-payroll-verification',{recursive:true});
  const context=await browser.newContext({viewport:{width:1440,height:1050},acceptDownloads:true});
  const token=Buffer.from(JSON.stringify({sub:admin.id,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url');
  await context.addInitScript(({key,user,token})=>localStorage.setItem(key,JSON.stringify({access_token:`e30.${token}.mock`,refresh_token:'mock',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user})),{key:`sb-${host.split('.')[0]}-auth-token`,user:admin,token});
  await context.route(`https://${host}/**`,async route=>{
    const req=route.request(),url=new URL(req.url()),table=url.pathname.split('/').at(-1);
    const send=(value,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
    assert.ok(!url.pathname.includes('/functions/'),'Weekly preparation must never send emails or invoke payment functions');
    if(url.pathname.includes('/auth/v1/user'))return send(admin);
    if(table==='admin_permissions')return send({can_edit_workers:true,can_delete_workers:true,can_access_payroll:true});
    if(table==='client_users')return send(null);
    if(table==='planner_note_unread_count')return send(0);
    if(table==='cts_weekly_reports')return send(url.searchParams.has('id')?report:[report]);
    if(table==='cts_job_candidates')return send(url.searchParams.has('id')?roster.find(a=>`eq.${a.id}`===url.searchParams.get('id')):roster);
    if(table==='get_payroll_cts_week')return send({report:{id:report.id,revision:report.revision},lines:[],entries:payload.entries.map((e,i)=>({row_index:i,assignment_id:roster[i].id}))});
    if(table==='payroll_weekly_preparations'){assert.equal(req.method(),'GET');return send(saved);}
    if(table==='next_contractor_paystub_number')return send('120126-01');
    if(table==='contractor_paystubs'){
      assert.equal(req.method(),'GET','Handoff must not publish a paystub');return send([]);
    }
    if(table==='save_payroll_weekly_preparation'){
      const body=req.postDataJSON();assert.equal(body.p_report_id,report.id);assert.equal(body.p_source_revision,report.revision);
      assert.equal(body.p_revision,saved?.revision??null);assert.equal(body.p_inputs.lines.length,3);
      assert.equal(body.p_inputs.lines[0].baseRate,32,'Invoice rate 47 must never become base pay');
      saved={report_id:report.id,source_revision:report.revision,revision:(saved?.revision||0)+1,inputs:body.p_inputs};saves++;return send(saved);
    }
    if(table==='confirm_owned_hourly_per_diem'){
      assert.deepEqual(req.postDataJSON(),{p_assignment_id:roster[3].id,p_expected_value:'100/day'});
      conversions++;roster[3]={...roster[3],per_diem_snapshot:'$10/hr',updated_at:'2026-12-01T13:00:00Z'};return send(null);
    }
    assert.equal(req.method(),'GET',`Unexpected write: ${url.pathname}`);return send([]);
  });
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`${process.env.UTS_BASE_URL || 'http://127.0.0.1:5173'}/payroll?view=weekly&week=2026-11-16`);
  const panel=page.getByRole('region',{name:'Reporte semanal UTS'});
  await panel.getByLabel('Sueldo CENTENO, MANUEL',{exact:true}).waitFor();
  assert.equal(await panel.getByLabel('Sueldo CENTENO, MANUEL',{exact:true}).inputValue(),'32');
  assert.equal(await panel.getByLabel('Tarifa per diem CENTENO, MANUEL',{exact:true}).inputValue(),'10');
  assert.equal(await panel.getByLabel('Sueldo PAY, MISSING',{exact:true}).inputValue(),'');
  await panel.getByLabel('Sueldo PAY, MISSING',{exact:true}).fill('30');
  await panel.getByLabel('Costo W2 total, incluido devengado RUIZ, SINDY',{exact:true}).fill('2336');
  await panel.getByLabel('Recuperación de pagos anteriores CENTENO, MANUEL',{exact:true}).fill('1000');
  await panel.getByLabel('Notas CENTENO, MANUEL',{exact:true}).fill('Recovery of prior advance.');
  await panel.getByText('$924.00',{exact:true}).waitFor();
  assert.ok((await panel.innerText()).includes('$3,997.00'),'1099 payment includes recovery, margin does not');
  await panel.getByRole('button',{name:'Guardar preparación',exact:true}).click();
  await panel.getByText('Preparación guardada. Los pendientes permanecen visibles.',{exact:true}).waitFor();assert.equal(saves,1);
  assert.equal(saved.inputs.lines[0].recoveries,'1000');
  // Switching workspaces keeps an unsaved edit in memory.
  await panel.getByLabel('Extras CENTENO, MANUEL',{exact:true}).fill('25');
  await page.getByRole('tab',{name:'1099 paystubs',exact:true}).click();
  await page.getByRole('tab',{name:'Reporte semanal UTS',exact:true}).click();
  assert.equal(await panel.getByLabel('Extras CENTENO, MANUEL',{exact:true}).inputValue(),'25');
  await panel.getByLabel('Extras CENTENO, MANUEL',{exact:true}).fill('0');
  await panel.getByRole('button',{name:'Guardar preparación',exact:true}).click();
  await panel.getByRole('button',{name:'Guardar preparación',exact:true}).waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('.weekly-toolbar')?.textContent.includes('Preparación v2'));
  const manuel=panel.locator('tr').filter({hasText:'CENTENO, MANUEL'});
  await manuel.getByRole('button',{name:'Revisar paystub 1099',exact:true}).click();
  const editor=page.locator('form.paystub-editor');
  await editor.getByLabel('Rate / hour',{exact:true}).waitFor();
  assert.equal(await editor.getByLabel('Rate / hour',{exact:true}).inputValue(),'32');
  assert.equal(await editor.getByLabel('Per diem · weekly total',{exact:true}).inputValue(),'765');
  assert.equal(await editor.getByLabel('Deductions (subtract)',{exact:true}).inputValue(),'1000');
  assert.equal(await editor.getByLabel('Extras',{exact:true}).inputValue(),'0');
  assert.equal(await editor.getByRole('button',{name:'Finalize paystub',exact:true}).isEnabled(),false,'A separate final approval is required');
  await page.getByRole('tab',{name:'Reporte semanal UTS',exact:true}).click();
  const downloadPromise=page.waitForEvent('download');await panel.getByRole('button',{name:'Exportar revisión CSV'}).click();
  const download=await downloadPromise,csv=readFileSync(await download.path(),'utf8');assert.ok(csv.includes('Margin before recoveries'));assert.ok(csv.includes(',924,'));
  await panel.getByText(/Per diem Owned de \$100 diarios:/).click();
  const conversion=panel.getByRole('button',{name:'Confirmar $10/hr',exact:true});assert.equal(await conversion.isEnabled(),false);
  await panel.getByLabel('Revisé que corresponde $10/hr',{exact:true}).check();await conversion.click();
  await panel.getByText(/Legacy Worker: per diem actualizado/).waitFor();assert.equal(conversions,1);
  assert.equal(saved.inputs.lines[0].perDiemMode,'hourly');
  await page.screenshot({path:'tmp/weekly-payroll-verification/desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>getComputedStyle(document.body).paddingLeft==='0px');
  await page.screenshot({path:'tmp/weekly-payroll-verification/mobile.png',fullPage:true});
  const overflow=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:window.innerWidth,elements:[...document.querySelectorAll('main,.weekly-uts,.weekly-uts>*,.payroll-page>*,[role=tabpanel]')].map(e=>({tag:e.tagName,class:e.className,right:e.getBoundingClientRect().right,width:e.getBoundingClientRect().width,overflow:getComputedStyle(e).overflowX})).filter(e=>e.right>window.innerWidth)}));
  assert.ok(overflow.scroll<=overflow.width,`No mobile page overflow: ${JSON.stringify(overflow)}`);
  await page.setViewportSize({width:1440,height:1050});
  report={...report,revision:2};await panel.getByRole('button',{name:'Actualizar',exact:true}).click();
  await panel.getByText(/CTS cambió desde la preparación guardada/).waitFor();
  assert.equal(await panel.getByRole('button',{name:'Guardar preparación',exact:true}).isEnabled(),false);
  await panel.getByRole('button',{name:'Recrear preparación con el CTS actual',exact:true}).click();
  assert.equal(await panel.getByRole('button',{name:'Guardar preparación',exact:true}).isEnabled(),true);
  assert.equal(errors.length,0,errors.join('\n'));
  console.log(JSON.stringify({browser:'verified',saves,explicitConversions:conversions,sourceRevisionGuard:true,mobileOverflow:false,csv:'verified',pageErrors:errors}));
} finally {await browser.close();}
