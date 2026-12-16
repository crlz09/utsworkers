import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {readSheet} from 'concept-excel-reader/browser';
import {supabase} from '../lib/supabase';
import {importedHoursTotal,parseCtsHoursRows} from '../lib/ctsHoursImport';
import './CtsMonthlyHoursPage.css';
const currentMonth=()=>{const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Indiana/Indianapolis',year:'numeric',month:'2-digit'}).formatToParts(new Date());return `${parts.find(p=>p.type==='year').value}-${parts.find(p=>p.type==='month').value}`;};
const checked=result=>{if(result.error)throw result.error;return result.data||[];};
export default function CtsMonthlyHoursPage(){
 const [month,setMonth]=useState(currentMonth),[assignments,setAssignments]=useState([]),[records,setRecords]=useState([]),[preview,setPreview]=useState([]),[file,setFile]=useState(null),[hash,setHash]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState(''),[query,setQuery]=useState('');
 const generation=useRef(0);
 const load=useCallback(async()=>{
  const request=++generation.current;
  setLoading(true);setError('');
  try {
   const first=`${month}-01`,end=new Date(`${first}T12:00:00Z`);end.setUTCMonth(end.getUTCMonth()+1);const limit=end.toISOString().slice(0,10);
   const candidates=[];for(let offset=0;;offset+=1000){const part=checked(await supabase.from('cts_job_candidates').select('id,worker_id,cts_job_id,name_snapshot,candidate_status,hiring_mode,worker:workers(name),job:cts_jobs(level_type)').order('name_snapshot').order('id').range(offset,offset+999));candidates.push(...part);if(part.length<1000)break;}
   const options=candidates.filter(a=>a.hiring_mode!=='owned').map(a=>({...a,name:a.name_snapshot||a.worker?.name||'Sin nombre',project:a.job?.level_type||'Sin proyecto'}));
   const all=[];
   for(let offset=0;;offset+=1000){const part=checked(await supabase.from('cts_hours_import_rows').select('*').gte('week_ending_date',first).lt('week_ending_date',limit).order('week_ending_date',{ascending:false}).order('id').range(offset,offset+999));all.push(...part);if(part.length<1000)break;}
   if(request!==generation.current)return;
   const ids=new Set(options.map(a=>a.id));setAssignments(options);setRecords(all.filter(r=>ids.has(r.cts_job_candidate_id)));
  }catch(e){if(request===generation.current)setError(e.message||'No se pudieron cargar los reportes CTS.');}
  finally{if(request===generation.current)setLoading(false);}
 },[month]);
 useEffect(()=>{void load();},[load]);
 const visible=useMemo(()=>records.filter(r=>`${r.source_employee_name} ${assignments.find(a=>a.id===r.cts_job_candidate_id)?.project||''}`.toLowerCase().includes(query.toLowerCase())),[records,assignments,query]);
 const importFile=async event=>{
  const selected=event.target.files?.[0];event.target.value='';if(!selected)return;
  setBusy(true);setError('');setMessage('');
  try{if(selected.size>10*1024*1024)throw new Error('El archivo supera 10 MB.');const rows=await readSheet(selected);const parsed=parseCtsHoursRows(rows,assignments);const digest=await crypto.subtle.digest('SHA-256',await selected.arrayBuffer());setPreview(parsed);setFile(selected);setHash([...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join(''));}
  catch(e){setError(e.message);setPreview([]);setFile(null);}
  finally{setBusy(false);}
 };
 const commit=async override=>{
  setBusy(true);setError('');setMessage('');
  try{
   const rows=preview.map(row=>{const a=assignments.find(a=>a.id===row.assignmentId);if(!a)throw new Error('Confirma la asignación Sourcing de cada registro.');if(!a.worker_id||!a.cts_job_id)throw new Error('Vincula el trabajador y el proyecto de la asignación Sourcing antes de importar sus horas.');return {...Object.fromEntries(['source_row_key','source_employee_name','source_memo','source_customer','source_invoice_number','week_ending_date','regular_hours','overtime_hours','double_time_hours'].map(k=>[k,row[k]])),cts_job_candidate_id:a.id,cts_job_id:a.cts_job_id,worker_id:a.worker_id};});
   const result=await supabase.rpc(override?'import_and_override_cts_weekly_hours':'import_cts_weekly_hours',{p_filename:file.name,p_file_sha256:hash,p_rows:rows});if(result.error)throw result.error;
   const targetMonth=rows[0].week_ending_date.slice(0,7);setPreview([]);setFile(null);setHash('');setMessage(override?'Reporte CTS importado y confirmado como fuente de facturación.':'Reporte CTS importado para revisión.');if(targetMonth!==month)setMonth(targetMonth);else await load();
  }catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const unresolved=preview.some(r=>!r.assignmentId||!assignments.some(a=>a.id===r.assignmentId));
 return <main className="cts-monthly-page"><header><p>HOURS · CTS</p><h1>Reportes mensuales · Sourcing</h1><p>Horas recibidas de CTS para referrals. Cada registro conserva su semana y la referencia de la factura original.</p></header>
 <nav aria-label="Reportes CTS"><Link to="/hours/cts-weekly">Semanales · Owned</Link><Link aria-current="page" to="/hours/cts-monthly">Mensuales · Sourcing</Link></nav>
 <div className="cts-monthly-toolbar"><label>Mes del reporte<input type="month" value={month} disabled={busy||!!preview.length} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></label><button disabled={busy||loading} onClick={()=>void load()}>Actualizar</button><label className="cts-monthly-upload">Importar reporte CTS<input aria-label="Importar reporte mensual CTS" type="file" accept=".xlsx" disabled={busy||loading||!!preview.length} onChange={importFile}/></label></div>
 {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 {!!preview.length&&<section className="cts-monthly-preview"><h2>Revisar importación · {file?.name}</h2><p>{preview.length} registros · {preview.reduce((n,r)=>n+importedHoursTotal(r),0)} horas. Confirma las asignaciones antes de guardar.</p><div className="cts-monthly-grid">{preview.map(r=><article key={r.source_row_key}><h3>{r.source_employee_name}</h3><p>Week Ending {r.week_ending_date} · {r.source_memo}</p><p>REG {r.regular_hours} · OT {r.overtime_hours} · DT {r.double_time_hours}</p><label>Asignación Sourcing<select aria-label={`Asignación Sourcing fila ${r.source_row_key}`} value={r.assignmentId||''} disabled={busy} onChange={e=>setPreview(old=>old.map(row=>row.source_row_key===r.source_row_key?{...row,assignmentId:e.target.value}:row))}><option value="">Confirmar empleado y proyecto…</option>{assignments.map(a=><option key={a.id} value={a.id}>{a.name} · {a.project} · {a.candidate_status}</option>)}</select></label></article>)}</div><div className="cts-monthly-toolbar"><button disabled={busy||unresolved} onClick={()=>void commit(false)}>Importar para revisión</button><button disabled={busy||unresolved} onClick={()=>void commit(true)}>Importar y confirmar CTS</button><button disabled={busy} onClick={()=>{setPreview([]);setFile(null);}}>Cancelar importación</button></div><p>Confirmar CTS aprueba y bloquea las semanas seleccionadas y reemplaza su fuente anterior. No genera facturas ni pagos.</p></section>}
 <section><div className="cts-monthly-toolbar"><h2>Horas reportadas</h2><input aria-label="Buscar horas Sourcing" placeholder="Buscar empleado o proyecto…" value={query} onChange={e=>setQuery(e.target.value)}/></div><p>{new Set(visible.map(r=>r.cts_job_candidate_id)).size} asignaciones · {visible.reduce((n,r)=>n+importedHoursTotal(r),0)} horas</p>{loading?<p role="status">Cargando reportes…</p>:!visible.length?<p>No hay horas CTS importadas para este mes.</p>:<div className="cts-monthly-grid">{visible.map(r=><article key={r.id}><h3>{r.source_employee_name}</h3><p>{assignments.find(a=>a.id===r.cts_job_candidate_id)?.project}</p><p>Week Ending {r.week_ending_date}</p><dl><div><dt>REG</dt><dd>{r.regular_hours}</dd></div><div><dt>OT</dt><dd>{r.overtime_hours}</dd></div><div><dt>DT</dt><dd>{r.double_time_hours}</dd></div><div><dt>Total</dt><dd>{importedHoursTotal(r)}</dd></div></dl><small>CTS {r.source_invoice_number||'Sin número'} · {r.source_memo}</small></article>)}</div>}</section>
 </main>;
}
