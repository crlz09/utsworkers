import { useEffect, useState } from 'react';
import { Download, Eye, Mail, RefreshCw, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { PAYSTUB_FIELDS, downloadPaystub, downloadPaystubZip, paystubDate, paystubUsd } from '../lib/contractorPaystub';
import PaystubPreviewDialog from './PaystubPreviewDialog';
import './ContractorPaystubs.css';
import PaystubEmailDialog from './PaystubEmailDialog';
import { DELIVERY_FIELDS, paystubEmailRequest, paystubEmailStatus, isPaystubEmailFinal } from '../lib/paystubEmail';
import { payrollWeek } from '../lib/payroll';

const PAGE_SIZE=20;
export default function ContractorPaystubHistory({ workerId='', employeeMode=false, candidateMode=false, initialStatementId='' }) {
  const [query,setQuery]=useState(''),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0);
  const [state,setState]=useState({loading:true,rows:[],count:0,error:''});
  const [selected,setSelected]=useState(null),[actionError,setActionError]=useState(''),[downloading,setDownloading]=useState('');
  const [checked,setChecked]=useState([]),[emailIds,setEmailIds]=useState(null);
  const [period,setPeriod]=useState('');
  const currentPageFinals=state.rows.filter(s=>s.is_current);
  const downloadPage=async()=>{
    setDownloading('zip');setActionError('');
    try{await downloadPaystubZip(currentPageFinals,`UTS-1099-${period||'history'}-page-${page+1}.zip`);}
    catch(e){setActionError(e.message);}finally{setDownloading('');}
  };
  useEffect(() => {
    let active=true;
    const load=async()=>{
      setState(p=>({...p,loading:true,error:''}));
      let req=supabase.from('contractor_paystub_history').select(`${PAYSTUB_FIELDS},is_current`,{count:'exact'}).order('period_start',{ascending:false}).order('revision',{ascending:false}).order('id').range(page*PAGE_SIZE,(page+1)*PAGE_SIZE-1);
      if(workerId) req=req.eq('worker_id',workerId);
      if(period) req=req.eq('period_start',period);
      if(query.trim()) req=req.ilike('worker_name',`%${query.trim().replace(/[\\%_]/g,'\\$&')}%`);
      const {data,error,count}=await req;
      let deliveries=[],mailError='',statuses=[];
      if(candidateMode&&!error&&data?.length){
        const result=await supabase.from('contractor_paystub_deliveries').select('paystub_id,state').in('paystub_id',data.map(s=>s.id));
        deliveries=result.data||[];
        mailError=result.error?.message||'';
      }else if(!employeeMode&&!error&&data?.length){
        const [result,cached]=await Promise.all([
          supabase.from('contractor_paystub_deliveries').select(DELIVERY_FIELDS).in('paystub_id',data.map(s=>s.id)),
          supabase.from('contractor_paystub_email_status').select('*').in('paystub_id',data.map(s=>s.id)),
        ]);
        deliveries=result.data||[];statuses=cached.data||[];
        mailError=result.error?.message||cached.error?.message||'';
      }
      if(active)setState({loading:false,rows:data||[],count:count||0,error:error?.message||'',deliveries,mailError,statuses});
    };
    void load();return()=>{active=false;};
  },[workerId,query,page,refresh,employeeMode,period,candidateMode]);
  const pendingStatusKey=employeeMode||state.loading?'':(state.deliveries||[]).filter(d=>d.state==='sent'&&!isPaystubEmailFinal(state.statuses?.find(s=>s.paystub_id===d.paystub_id))).map(d=>d.paystub_id).join(',');
  useEffect(()=>{
    if(!pendingStatusKey)return;
    let active=true,inFlight=false;
    const update=async()=>{
      if(inFlight)return;
      inFlight=true;
      try{
        const result=await paystubEmailRequest({action:'status',ids:pendingStatusKey.split(',')});
        if(active)setState(s=>({...s,mailError:result.warning||'',statuses:[...(s.statuses||[]).filter(old=>!result.statuses.some(next=>next.paystub_id===old.paystub_id)),...result.statuses]}));
      }catch(e){if(active)setState(s=>({...s,mailError:e.message}));}
      finally{inFlight=false;}
    };
    void update();
    const timer=setInterval(()=>{if(document.visibilityState==='visible')void update();},60000);
    return()=>{active=false;clearInterval(timer);};
  },[pendingStatusKey]);
  useEffect(()=>{
    if(!initialStatementId)return;
    let active=true;
    void supabase.from('contractor_paystub_history').select(`${PAYSTUB_FIELDS},is_current`).eq('id',initialStatementId).maybeSingle().then(({data,error})=>{
      if(!active)return;
      if(error||!data)setActionError('This statement is unavailable for your account.');else setSelected(data);
    });
    return()=>{active=false;};
  },[initialStatementId]);
  const download=async(stub)=>{
    setDownloading(stub.id);setActionError('');
    try{await downloadPaystub(stub);}catch(e){setActionError(e.message);}finally{setDownloading('');}
  };
  const [resend,setResend]=useState(false);
  function candidateEmail(stub){
    if(!candidateMode||!stub.is_current||state.mailError)return null;
    const status=state.deliveries?.find(d=>d.paystub_id===stub.id)?.state;
    const label=status==='sent'?'Resend':status==='sending'?'Review send':'Send';
    return <button type="button" className="pay-btn primary" aria-label={label+" paystub for "+stub.worker_name+" "+stub.period_end}
      onClick={()=>{setResend(status==='sent');setEmailIds([stub.id]);}}>
      <Mail size={15}/>{label}
    </button>;
  }
  return <section className="pay-card paystub-history">
    <div className="pay-section-top"><div><h2>{candidateMode?'1099 paystubs':employeeMode?'My paystubs':'Final paystub history'}</h2><p>Final statements only. Previous versions remain available after a correction.</p></div><button className="pay-btn" onClick={()=>setRefresh(r=>r+1)} disabled={state.loading}><RefreshCw size={15}/>Refresh history</button></div>
    {!employeeMode&&<div className="pay-toolbar"><label className="pay-search"><Search size={15}/><input aria-label="Search paystub employee" placeholder="Search employee name…" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);setChecked([]);}}/></label><label className="paystub-history-week">Week starting (optional)<input type="date" value={period} onChange={e=>{setPeriod(e.target.value?payrollWeek(e.target.value):'');setPage(0);setChecked([]);}}/></label><div className="paystub-actions"><button className="pay-btn" disabled={state.loading||!state.rows.some(s=>s.is_current)} onClick={()=>setChecked(state.rows.filter(s=>s.is_current&&!state.deliveries?.some(d=>d.paystub_id===s.id&&d.state==='sent')).map(s=>s.id))}>Select unsent on this page</button><button className="pay-btn primary" disabled={state.loading||!checked.length} onClick={()=>setEmailIds(checked)}><Mail size={14}/>Email selected ({checked.length})</button></div></div>}
    {!employeeMode&&<div className="paystub-download-toolbar"><div><strong>Download current finals</strong><p>ZIP includes current versions on this page only ({currentPageFinals.length}). Use the week filter to find the payroll you need.</p></div><button className="pay-btn primary" disabled={state.loading||!!state.error||!!downloading||!currentPageFinals.length} onClick={()=>void downloadPage()}><Download size={16}/>{downloading==='zip'?'Preparing ZIP…':`Download page ZIP (${currentPageFinals.length})`}</button></div>}
    {state.mailError&&<p className="paystub-error" role="alert">Email status could not be loaded: {state.mailError}. The last saved status is shown. Refresh history to try again.</p>}
    {actionError&&<p className="paystub-error" role="alert">{actionError}</p>}
    {state.loading?<p className="pay-empty" role="status">Loading final paystubs…</p>:state.error?<div className="pay-empty" role="alert">{state.error}<button className="pay-btn" onClick={()=>setRefresh(r=>r+1)}>Retry</button></div>:!state.rows.length?<p className="pay-empty">{candidateMode?'No 1099 paystubs available for this candidate yet.':employeeMode?'No final paystubs have been published for you yet.':'No final paystubs found. Finalize a statement to add it to the history.'}</p>:<>
      <div className="paystub-history-table-wrap"><table className={`paystub-history-table${employeeMode?' employee':''}`}><thead><tr>{!employeeMode&&<><th>Select</th><th>Employee</th></>}<th>{candidateMode?'Week ending':'Period'}</th><th>Payment date</th><th>Net payment</th><th>Version</th>{!employeeMode&&<th>Email</th>}<th>Actions</th></tr></thead><tbody>{state.rows.map(stub=><tr key={stub.id}>
        {!employeeMode&&<td className="paystub-history-select" data-label="Select for email"><input type="checkbox" aria-label={`Select paystub for ${stub.worker_name} ${stub.period_start} v${stub.revision}`} checked={checked.includes(stub.id)} disabled={!stub.is_current||state.deliveries?.some(d=>d.paystub_id===stub.id&&d.state==='sent')} onChange={e=>setChecked(ids=>e.target.checked?[...ids,stub.id]:ids.filter(id=>id!==stub.id))}/></td>}
        {!employeeMode&&<td className="paystub-history-person"><strong>{stub.worker_name}</strong><small>{stub.project_name}</small></td>}<td data-label={candidateMode?'Week ending':'Period'}>{!candidateMode && paystubDate(stub.period_start)+' – '}{paystubDate(stub.period_end)}{employeeMode&&<small>{stub.project_name}</small>}</td><td data-label="Payment date">{paystubDate(stub.payment_date)}</td><td data-label="Net payment" className="paystub-history-total"><strong>{paystubUsd(stub.net_payment)}</strong></td><td data-label="Version">v{stub.revision}<small>{stub.is_current?'Final':'Replaced'}</small></td>{!employeeMode&&<td data-label="Email" className="paystub-history-email">{paystubEmailStatus(state.deliveries?.find(d=>d.paystub_id===stub.id),state.statuses?.find(s=>s.paystub_id===stub.id),!!state.mailError)}<small>{state.deliveries?.find(d=>d.paystub_id===stub.id)?.email_to}</small></td>}<td className="paystub-history-actions"><div className="paystub-actions"><button className="pay-btn" aria-label={`View paystub for ${stub.worker_name} ${stub.period_start} v${stub.revision}`} onClick={()=>setSelected(stub)}>{candidateMode&&<Eye size={15}/>}View</button><button className="pay-btn" disabled={!!downloading} aria-label={`Download PDF for ${stub.worker_name} ${stub.period_start} v${stub.revision}`} onClick={()=>void download(stub)}><Download size={14}/>{downloading===stub.id?'Preparing…':'PDF'}</button>{candidateEmail(stub)}{!employeeMode&&stub.is_current&&<button className="pay-btn" onClick={()=>setEmailIds([stub.id])}><Mail size={14}/>Email</button>}</div></td>
      </tr>)}</tbody></table></div>
      <div className="paystub-pagination"><span>{state.count} final statement{state.count===1?'':'s'}</span><button className="pay-btn" disabled={page===0} onClick={()=>{setPage(p=>p-1);setChecked([]);}}>Previous</button><span>Page {page+1}</span><button className="pay-btn" disabled={(page+1)*PAGE_SIZE>=state.count} onClick={()=>{setPage(p=>p+1);setChecked([]);}}>Next</button></div>
    </>}
    {selected&&<PaystubPreviewDialog stub={selected} downloading={!!downloading} onDownload={()=>void download(selected)} onClose={()=>setSelected(null)}/>}

    {emailIds&&<PaystubEmailDialog resend={candidateMode&&resend} ids={emailIds} onClose={()=>setEmailIds(null)} onSent={()=>{setChecked([]);setRefresh(r=>r+1);}}/>}
  </section>;
}
