import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Area,AreaChart,CartesianGrid,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {ChartNoAxesCombined,CheckCircle2,Clock3,Download,Plus,Receipt,RefreshCw,ShieldCheck,Wallet,X} from 'lucide-react';
import {useAccess} from '../lib/accessContext';
import {FINANCE_CATEGORIES,cents,financeDate,financePayload,financeSummary,financeUsd,financeWeek} from '../lib/finance';
import {deleteFinanceExpense,loadFinance,saveFinance} from '../lib/financeRepository';

import './FinancePage.css';

const empty={entries:[],expenses:[],annotations:[]};
const usd=financeUsd;
const day=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const shortDate=date=>new Intl.DateTimeFormat('es-US',{month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));

export default function FinancePage(){
 const {access,refresh}=useAccess(),allowed=access?.financeAllowed===true;
 const [data,setData]=useState(empty),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [period,setPeriod]=useState('all'),[tab,setTab]=useState('income'),[editor,setEditor]=useState(null),[archived,setArchived]=useState(false);
 const generation=useRef(0);
 const pendingSync=data.expenses.some(row=>row.status==='pending');
 const load=useCallback(async()=>{
  if(!allowed)return;const version=++generation.current;setLoading(true);setError('');
  try{const next=await loadFinance();if(version===generation.current)setData(next);}
  catch(e){if(version===generation.current)setError(e.message||'No se pudieron cargar las finanzas.');}
  finally{if(version===generation.current)setLoading(false);}
 },[allowed]);
 useEffect(()=>{void load();return()=>{++generation.current;};},[load]);
 useEffect(()=>{
  if(!allowed)return;
  const refreshSheet=async()=>{
   if(document.hidden)return;
   const version=generation.current;
   try{const next=await loadFinance();if(version===generation.current){setData(next);setError('');}}
   catch(e){if(version===generation.current)setError(e.message);}
  };
  const timer=setInterval(refreshSheet,pendingSync?3000:12000);
  window.addEventListener('focus',refreshSheet);
  return()=>{clearInterval(timer);window.removeEventListener('focus',refreshSheet);};
 },[allowed,pendingSync]);
 const summary=useMemo(()=>financeSummary(data.entries,data.expenses,period),[data,period]);
 const periods=useMemo(()=>[...new Set([...data.entries,...data.expenses].filter(r=>!r.voided).map(r=>financeWeek(r.reference_date)))].sort().reverse(),[data.entries,data.expenses]);
 const latest=summary.weeks.at(-1);
 const source=data.entries.find(r=>r.source_ref?.startsWith('uts-invoices:')&&r.source_url)?.source_url;
 const costs=archived?data.expenses.filter(r=>r.voided&&(period==='all'||financeWeek(r.reference_date)===period)):summary.costs;
 const paidCount=summary.income.filter(r=>r.paid_at).length;
 const openEditor=()=>setEditor({});
 const exportCsv=()=>{
  const rows=[['Tipo','Fecha de referencia','Descripcion','Facturado','Recibido','Payment ID','Costo nomina','Gasto','Ganancia antes de gastos','Cobrado','Anulado'],
   ...summary.income.map(r=>['Ingreso',r.reference_date,r.description,r.billed??r.amount,r.amount,r.payment_id??'',r.payroll_cost??'PENDIENTE','',r.payroll_cost==null?'PENDIENTE':((cents(r.amount)-cents(r.payroll_cost))/100).toFixed(2),r.paid_at||'',r.voided?'SI':'NO']),
   ...summary.costs.map(r=>['Gasto',r.reference_date,r.description,'','','','',r.amount??'PENDIENTE','','',r.voided?'SI':'NO'])];
  const cell=v=>{let s=String(v);if(/^[=+@\t\r]/.test(s)||(/^-/.test(s)&&!/^[-]\d+(\.\d+)?$/.test(s)))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
  const csv='\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`UTS-finanzas-${period}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 if(!allowed)return <main className="finance-page"><section className="fin-empty"><ShieldCheck/><h1>Finance</h1><p>{access?.financeError?'No pudimos verificar tu acceso a Finanzas.':'Esta sección es privada y está disponible únicamente para sus dos administradores autorizados.'}</p>{access?.financeError&&<button className="fin-btn" onClick={refresh}>Reintentar</button>}</section></main>;
 return <main className="finance-page">
  <header className="fin-header"><div><p className="fin-eyebrow">UNIVERSAL TALENT SOURCE</p><h1>Tu negocio, en claro.</h1><p>Pagos y nómina de UTS INVOICES · Solo lectura</p></div><div className="fin-actions"><button className="fin-btn" onClick={()=>void load()} disabled={loading} aria-label="Actualizar finanzas"><RefreshCw size={17}/></button><button className="fin-btn fin-primary" onClick={openEditor} disabled={loading||!!error}><Plus size={18}/>Agregar gasto</button></div></header>
  <div className="fin-toolbar"><div className="fin-section-label"><Wallet size={18}/><strong>Finance</strong></div><label className="fin-period">Periodo<select aria-label="Periodo financiero" value={period} onChange={e=>setPeriod(e.target.value)}><option value="all">Todo el historial</option>{periods.map(w=><option key={w} value={w}>Semana al {financeDate(w)}</option>)}</select></label></div>
  {error?<section className="fin-message fin-danger" role="alert"><strong>No pudimos actualizar las finanzas.</strong><p>{error}</p><button className="fin-btn" onClick={()=>void load()}>Reintentar</button></section>:loading?<section className="fin-loading" role="status"><RefreshCw size={24}/><p>Cargando tu panorama financiero…</p></section>:<>
     {(data.sync_failed||!data.sync_ok||Date.now()-Date.parse(data.sync_ok)>720000)&&<div className="fin-message fin-warning" role="status">Sincronización pendiente de verificación. Se muestran los últimos datos disponibles.</div>}
   <section className="fin-overview"  aria-label="Resumen financiero">
    <div className="fin-balance"><div className="fin-balance-top"><span>{period==='all'?'BALANCE ACUMULADO':'RESULTADO DEL PERIODO'}</span><span className="fin-live"><CheckCircle2 size={14}/>Registros UTS</span></div><div className={`fin-hero-number ${summary.balance<0?'negative':''}`}>{usd(summary.balance)}</div><p>{summary.pendingPayroll.length?'Completa los costos de nómina pendientes para calcular el balance.':'Después de nómina y gastos generales registrados.'}</p><div className="fin-equation"><div><span>Ganancia antes de gastos</span><strong>{usd(summary.gross)}</strong></div><span className="fin-minus">−</span><div><span>Gastos generales</span><strong>{usd(summary.overhead)}</strong></div></div><small>Solo incluye ingresos recibidos. No representa el saldo bancario.</small></div>
    <div className="fin-side-cards"><article className="fin-stat"><div className="fin-stat-icon green"><ChartNoAxesCombined size={21}/></div><div><span>Ganancia de la última semana</span><strong>{latest?usd(latest.profit):'—'}</strong><small>{latest?`Al ${financeDate(latest.week)} · antes de gastos generales`:'Agrega la primera semana'}</small></div></article><article className="fin-stat"><div className="fin-stat-icon amber"><Clock3 size={21}/></div><div><span>Facturas por cobrar</span><strong>{usd(summary.receivables)}</strong><small>{summary.income.length-paidCount} pendientes de {summary.income.length} registros</small></div></article></div>
   </section>
   {summary.pendingPayroll.length>0&&<div className="fin-message fin-warning" role="status"><Clock3 size={18}/><div><strong>{summary.pendingPayroll.length} factura(s) con costo de nómina pendiente.</strong><span> Completa la nómina en UTS INVOICES.</span></div></div>}
   {summary.pending.length>0&&<div className="fin-message fin-warning" role="status"><Clock3 size={18}/><div><strong>Balance provisional: {summary.pending.length} gasto{summary.pending.length>1?'s':''} sin importe.</strong><span> {summary.pending.map(r=>r.description).join(', ')}. Confirma el importe con administración para incluirlo en el balance.</span></div><button className="fin-text-btn" onClick={()=>{setTab('expenses');setArchived(false);}}>Revisar gastos</button></div>}
   <section className="fin-middle"><article className="fin-panel fin-chart"><div className="fin-panel-heading"><div><h2>Así avanza tu ganancia</h2><p>Ingresos menos nómina, antes de gastos generales.</p></div><span className="fin-legend"><i/>Ganancia semanal</span></div>{summary.weeks.length?<div className="fin-chart-body" role="img" aria-label="Gráfica de ganancia semanal. El detalle de cada importe está en la tabla de semanas."><ResponsiveContainer width="100%" height={238}><AreaChart data={summary.weeks} margin={{top:14,right:12,left:4,bottom:0}}><defs><linearGradient id="finance-profit-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#17a786" stopOpacity={.24}/><stop offset="100%" stopColor="#17a786" stopOpacity={.01}/></linearGradient></defs><CartesianGrid stroke="#edf1f5" vertical={false}/><XAxis dataKey="week" tickFormatter={shortDate} axisLine={false} tickLine={false} tick={{fill:'#7a879a',fontSize:12}} minTickGap={20}/><YAxis tickFormatter={v=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",notation:"compact",maximumFractionDigits:1}).format(v/100)} axisLine={false} tickLine={false} tick={{fill:'#7a879a',fontSize:12}} width={45}/><Tooltip labelFormatter={financeDate} formatter={v=>[usd(v),'Ganancia']} contentStyle={{border:'1px solid #e2e8f0',borderRadius:12,fontSize:14}}/><Area type="monotone" dataKey="profit" stroke="#149b7d" strokeWidth={3} fill="url(#finance-profit-fill)" dot={{r:3,fill:'#fff',strokeWidth:2}} activeDot={{r:5}} isAnimationActive={false}/></AreaChart></ResponsiveContainer></div>:<div className="fin-empty">Todavía no hay semanas en este periodo.</div>}</article><article className="fin-panel fin-breakdown"><h2>De dónde sale el balance</h2><dl><div><dt>Ingresos facturados</dt><dd>{usd(summary.revenue)}</dd></div><div><dt>Costo de nómina</dt><dd>{summary.payroll==null?'Pendiente':`−${usd(summary.payroll)}`}</dd></div><div className="fin-subtotal"><dt>Ganancia antes de gastos</dt><dd>{usd(summary.gross)}</dd></div><div><dt>Gastos generales</dt><dd>−{usd(summary.overhead)}</dd></div><div className="fin-total"><dt>Balance</dt><dd>{usd(summary.balance)}</dd></div></dl></article></section>
   <section className="fin-panel fin-records"><div className="fin-records-head"><div className="fin-tabs" role="tablist" aria-label="Registros financieros"><button role="tab" aria-selected={tab==='income'} onClick={()=>setTab('income')}>Facturas y cobros <span>{summary.income.length}</span></button><button role="tab" aria-selected={tab==='expenses'} onClick={()=>setTab('expenses')}>Gastos <span>{summary.costs.length}</span></button></div><div className="fin-actions"><button className="fin-text-btn" onClick={exportCsv} disabled={!summary.income.length&&!summary.costs.length}><Download size={16}/>Exportar</button></div></div>
    {tab==='income'?<div className="fin-table-scroll" role="tabpanel" aria-label="Facturas y cobros"><table className="fin-table"><thead><tr><th>Semana / referencia</th><th>Facturado</th><th>Recibido</th><th>Nómina</th><th>Ganancia</th><th>Cobro</th></tr></thead><tbody>{summary.income.map(r=><tr key={r.id}><td><strong>{financeDate(r.reference_date)}</strong><small>{r.description}{r.kind==='referral'?' · Referidos':''}</small>{r.notes&&<small>{r.notes}</small>}{r.invoice_id&&<small><a href="/invoice">Billing · {r.invoice_number || 'Factura vinculada'}</a></small>}{r.invoice_total!=null&&cents(r.invoice_total)!==cents(r.amount)&&<small className="fin-loss">Revisar: factura {usd(cents(r.invoice_total))}; importe histórico conservado.</small>}</td><td>{usd(cents(r.billed??r.amount))}</td><td>{usd(cents(r.amount))}{r.payment_id&&<small>{r.payment_id}</small>}</td><td>{r.payroll_cost==null?'Pendiente':usd(cents(r.payroll_cost))}{r.concept_payroll_cost!=null&&<small>{r.payroll_override?'Ajuste manual':'Desde Concept'} · Base {usd(cents(r.concept_payroll_cost))}</small>}</td><td className={cents(r.amount)-cents(r.payroll_cost)<0?'fin-loss':'fin-profit'}>{r.payroll_cost==null?'Pendiente':usd(cents(r.amount)-cents(r.payroll_cost))}</td><td><span className={`fin-badge ${r.paid_at?'paid':'pending'}`}>{r.paid_at?<CheckCircle2 size={13}/>:<Clock3 size={13}/>} {r.paid_at?'Cobrada':'Por cobrar'}</span>{r.paid_at&&<small>{financeDate(r.paid_at)}</small>}</td></tr>)}</tbody></table>{!summary.income.length&&<div className="fin-empty">Sin ingresos en UTS INVOICES para este periodo.</div>}</div>:<div role="tabpanel" aria-label="Gastos"><div className="fin-expense-toolbar"><span>Toca el importe subrayado para editar el gasto.</span><label><input type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/>Ver anulados</label></div><div className="fin-table-scroll"><table className="fin-table"><thead><tr><th>Fecha de referencia</th><th>Descripción</th><th>Categoría</th><th>Importe</th></tr></thead><tbody>{costs.map(r=><tr key={r.id}><td>{financeDate(r.reference_date)}</td><td><strong>{r.description}</strong>{r.notes&&<small>{r.notes}</small>}</td><td><span className="fin-category">{FINANCE_CATEGORIES[r.category]}</span></td><td>
      {r.origin==='Finance' && !r.voided ? (
       <button type="button" className="fin-edit-amount"
        aria-label={`Editar ${r.description}, ${usd(cents(r.amount))}`}
        onClick={()=>setEditor({record:r})}>
        {usd(cents(r.amount))}
       </button>
      ) : r.amount==null ? <span className="fin-badge pending">Importe pendiente</span> : usd(cents(r.amount))}
     </td></tr>)}</tbody></table>{!costs.length&&<div className="fin-empty"><Receipt size={25}/><p>{archived?'No hay gastos anulados.':'No hay gastos registrados en este periodo.'}</p></div>}</div></div>}
   </section>
   {data.annotations.filter(a=>!a.voided).map(a=><p key={a.id}>{financeDate(a.reference_date)} · {a.description} {a.amount!=null&&usd(cents(a.amount))}</p>)}
   <footer className="fin-footer"><span>Pagos y nómina de {source?<a href={source} target="_blank" rel="noreferrer">UTS INVOICES</a>:'UTS INVOICES'}. Última sincronización · {data.sheet_modified_at?new Date(data.sheet_modified_at).toLocaleString('es-US'):'—'}</span><span>USD · Semana de servicio o fecha de referencia</span></footer>
  </>}
  {editor&&<FinanceEditor record={editor.record} onClose={()=>setEditor(null)} onSaved={()=>{setEditor(null);setTab("expenses");setArchived(false);void load();}}/>}
 </main>;
}

function FinanceEditor({record,onClose,onSaved}){
 const root=useRef(null),working=useRef(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [id]=useState(()=>crypto.randomUUID());
 const [confirming,setConfirming]=useState(false);
 const canDelete=record?.origin==='Finance'&&!record.voided;
 const remove=async()=>{
  if(!confirming||!canDelete||working.current)return;
  working.current=true;setBusy(true);setError('');
  try{await deleteFinanceExpense(record);onSaved();}
  catch(e){setError(e.message||'No se pudo eliminar el gasto.');}
  finally{working.current=false;setBusy(false);}
 };

 const [values,setValues]=useState(()=>({reference_date:record?.reference_date||day(),description:record?.description||'',amount:record?.amount??'',category:record?.category||'other',notes:record?.notes||''}));
 const set=(k,v)=>setValues(old=>({...old,[k]:v}));
 useEffect(()=>{const previous=document.activeElement;root.current?.querySelector('input')?.focus();const previousOverflow=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=previousOverflow;previous?.focus?.();};},[]);
 const close=()=>{if(!working.current)onClose();};
 const save=async(event)=>{
  event?.preventDefault();if(working.current)return;setError('');
  try{
   if(values.amount==='')throw new Error('Escribe el importe.');

   const payload=financePayload('expense',values);

   if(!record)payload.id=id;
   working.current=true;setBusy(true);await saveFinance('expense',payload,record);onSaved();
  }catch(e){setError(e.message||'No se pudo confirmar el guardado. Reintenta para comprobar este mismo registro.');}
  finally{working.current=false;setBusy(false);}
 };
 const trap=e=>{
  if(e.key==='Escape'){e.stopPropagation();close();}
  if(e.key==='Tab'){const items=[...root.current.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]')];if(e.shiftKey&&document.activeElement===items[0]){e.preventDefault();items.at(-1)?.focus();}else if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0]?.focus();}}
 };
 return <div className="fin-overlay" onClick={e=>{if(e.target===e.currentTarget)close();}}><section ref={root} className="fin-dialog" role="dialog" aria-modal="true" aria-labelledby="finance-editor-title" onKeyDown={trap}><header><div className="fin-editor-icon"><Receipt size={22}/></div><div><p>{record?'UTS Finance':'Nuevo registro'}</p><h2 id="finance-editor-title">{confirming?'¿Eliminar gasto?':record?'Editar gasto':'Gasto general'}</h2></div><button className="fin-icon-btn" type="button" aria-label="Cerrar" onClick={close} disabled={busy}><X size={21}/></button></header>
 {confirming&&canDelete?<div className="fin-confirm-delete">
  <p><strong>{record.description} · {usd(cents(record.amount))}</strong><br/>{financeDate(record.reference_date)}</p>
  <p>Se eliminará de Finance y de UTS EXPENSES. El resumen se actualizará automáticamente.</p>
  {error&&<p className="fin-editor-error" role="alert">{error}</p>}
  <footer>
   <button autoFocus type="button" className="fin-btn" disabled={busy} onClick={()=>{setConfirming(false);setError('');}}>Cancelar</button>
   <button type="button" className="fin-btn fin-delete-confirm" disabled={busy} onClick={remove}>{busy?'Eliminando…':'Confirmar eliminación'}</button>
  </footer>
 </div>:<form onSubmit={save}><fieldset disabled={busy}>
  <label>Descripción<input required maxLength={300} value={values.description} onChange={e=>set('description',e.target.value)} placeholder="Ej. Seguro, herramientas, cursos"/></label>
  <div className="fin-form-grid"><label>Fecha de referencia<input required type="date" value={values.reference_date} onChange={e=>set('reference_date',e.target.value)}/></label><label>Importe (USD)<input aria-label="Importe del gasto" required type="number" min="0" max="999999999999.99" step="0.01" value={values.amount} onChange={e=>set('amount',e.target.value)} placeholder="0.00"/></label></div>
  <label>Categoría<select value={values.category} onChange={e=>set('category',e.target.value)}>{Object.entries(FINANCE_CATEGORIES).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>

  <label>Nota opcional<textarea maxLength={2000} rows={3} value={values.notes} onChange={e=>set('notes',e.target.value)} placeholder="Detalle o referencia del registro"/></label>

  </fieldset>{error&&<p className="fin-editor-error" role="alert">{error}</p>}<footer className="fin-edit-footer">
   {canDelete&&<button type="button" className="fin-btn fin-delete-link" disabled={busy} onClick={()=>{setError('');setConfirming(true);}}>Eliminar gasto</button>}
   <div><button type="button" className="fin-btn" disabled={busy} onClick={close}>Cancelar</button><button type="submit" className="fin-btn fin-primary" disabled={busy}>{busy?'Guardando…':'Guardar'}</button></div></footer></form>}</section></div>;
}
