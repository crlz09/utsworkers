import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAccess } from '../lib/accessContext';
import { canAccessPayroll } from '../lib/payrollAccess';
import { payrollAmounts, payrollWeek } from '../lib/payroll';
import ContractorPaystubs from '../components/ContractorPaystubs';
import PayrollWeeklyReport from '../components/PayrollWeeklyReport';
import './PayrollPage.css';

export default function PayrollPage() {
  const { access } = useAccess();
  const allowed = canAccessPayroll(access);
  const [params,setParams] = useSearchParams();
  const [view,setView] = useState(() => params.get('view') === 'weekly' ? 'weekly' : 'paystubs');
  const [weeklyOpened,setWeeklyOpened] = useState(() => params.get('view') === 'weekly');
  const [weeklyPaystub,setWeeklyPaystub] = useState(null);
  const [week,setWeek] = useState(() => {
    const requested=params.get('week');
    return /^\d{4}-\d{2}-\d{2}$/.test(requested || '') ? payrollWeek(requested) : payrollWeek();
  });
  const [reload,setReload] = useState(0);
  const [source,setSource] = useState({rows:[],loading:true,error:''});
  useEffect(() => {
    if (params.get('week') !== week || params.get('view') !== view) setParams({week,view},{replace:true});
  },[params,setParams,week,view]);
  useEffect(() => {
    if (!allowed) return;
    let active=true;
    const load=async()=>{
      setSource(s=>({...s,loading:true,error:''}));
      try {
        const [assignments,report,drafts]=await Promise.all([
          supabase.from('cts_job_candidates').select('id,worker_id,payment_type,rate_snapshot,per_diem_snapshot').eq('hiring_mode','owned').eq('payment_type','1099').eq('candidate_status','placed'),
          supabase.rpc('get_payroll_cts_week',{p_week_start:week}),
          supabase.from('payroll_draft_lines').select('*').eq('week_start',week),
        ]);
        for (const result of [assignments,report,drafts]) if (result.error) throw result.error;
        const reviews=new Map((report.data?.lines||[]).map(line=>[line.assignment_id,line]));
        const savedDrafts=new Map((drafts.data||[]).map(draft=>[draft.assignment_id,draft]));
        const rows=(assignments.data||[]).map(assignment=>({
          assignment,
          ...payrollAmounts(assignment,reviews.get(assignment.id),savedDrafts.get(assignment.id)),
        }));
        if(active)setSource({rows,loading:false,error:''});
      } catch(e) {
        if(active)setSource({rows:[],loading:false,error:e.message});
      }
    };
    void load();
    return()=>{active=false;};
  },[allowed,week,reload]);
  if (!allowed) return <main className="payroll-page"><section className="pay-card pay-empty"><ShieldCheck size={28}/><h1>Payroll</h1><p>Payroll administrator access is required to view this information.</p></section></main>;
  return <main className="payroll-page">
    <header className="pay-header"><div><p className="pay-kicker">UTS OPERATIONS · OWNED TEAM</p><h1>Payroll</h1><p className="pay-subtitle">Weekly UTS reporting and 1099 contractor paystubs.</p></div>{view==='paystubs'&&<button className="pay-btn" onClick={()=>setReload(n=>n+1)} disabled={source.loading}><RefreshCw size={14} className={source.loading?'pay-spin':''}/>Refresh view</button>}</header>
    <div className="payroll-view-tabs" role="tablist" aria-label="Payroll workspace"><button id="weekly-tab" aria-controls="weekly-panel" className="pay-btn" role="tab" aria-selected={view==='weekly'} onClick={()=>{setWeeklyOpened(true);setView('weekly');}}>Reporte semanal UTS</button><button id="paystubs-tab" aria-controls="paystubs-panel" className="pay-btn" role="tab" aria-selected={view==='paystubs'} onClick={()=>setView('paystubs')}>1099 paystubs</button></div>
    {view==='paystubs'&&source.error&&<div role="alert" className="pay-alert error">Payroll defaults could not be loaded: {source.error}. Enter and verify the statement amounts manually. <button onClick={()=>setReload(n=>n+1)}>Retry</button></div>}
    <div id="weekly-panel" role="tabpanel" aria-labelledby="weekly-tab" hidden={view!=='weekly'}>{weeklyOpened&&<PayrollWeeklyReport week={week} onWeekChange={value=>{setWeeklyPaystub(null);setWeek(value);}} onPreparePaystub={handoff=>{setWeeklyPaystub(handoff);setWeek(handoff.values.period_start);setView('paystubs');}}/>}</div>
    <div id="paystubs-panel" role="tabpanel" aria-labelledby="paystubs-tab" hidden={view!=='paystubs'}><ContractorPaystubs week={week} onWeekChange={value=>{setWeeklyPaystub(null);setWeek(value);}} sourceRows={source.rows} sourceLoading={source.loading} weeklyHandoff={weeklyPaystub} onClearHandoff={()=>setWeeklyPaystub(null)}/></div>
  </main>;
}
