import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, RefreshCw, Save } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { assignmentPerDiem, assignmentWeeklyInput, calculateWeeklyModel, createWeeklyInputs, weeklyModelCsv, weeklyPaystubValues } from '../lib/payrollWeeklyModel.js';
import { shiftPayrollWeek } from '../lib/payroll.js';
import './PayrollWeeklyReport.css';

const ASSIGNMENTS = 'id,worker_id,cts_job_id,name_snapshot,hiring_mode,payment_type,rate_snapshot,per_diem_snapshot,updated_at,candidate_status,worker:workers!worker_id(id,name),job:cts_jobs!cts_job_id(level_type)';
const usd = value => value == null ? 'Pendiente' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
const person = assignment => assignment.worker?.name || assignment.name_snapshot;

export default function PayrollWeeklyReport({ week, onWeekChange, onPreparePaystub }) {
  const [catalog, setCatalog] = useState({ loading: true, reports: [], assignments: [], error: '' });
  const [reload, setReload] = useState(0), [selected, setSelected] = useState('');
  const [draft, setDraft] = useState({ loading: false, inputs: [], adjustmentLinks: {}, saved: null, stale: false, error: '' });
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [dirty, setDirty] = useState(false);
  const [reviewedConversions, setReviewedConversions] = useState({});
  const [convertedIds, setConvertedIds] = useState([]);
  const [filter, setFilter] = useState('all');
  const report = catalog.reports.find(row => row.id === selected);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [reports, assignments] = await Promise.all([
          supabase.from('cts_weekly_reports').select('id,week_ending,payload,revision,total,invoice_id').order('week_ending', { ascending: false }),
          supabase.from('cts_job_candidates').select(ASSIGNMENTS).eq('hiring_mode', 'owned').order('name_snapshot'),
        ]);
        if (reports.error || assignments.error) throw reports.error || assignments.error;
        if (!active) return;
        setCatalog({ loading: false, reports: reports.data || [], assignments: assignments.data || [], error: '' });
        setSelected(previous => (reports.data || []).some(row => row.id === previous) ? previous : (reports.data || []).find(row => row.week_ending === shiftPayrollWeek(week, 6))?.id || reports.data?.[0]?.id || '');
      } catch (error) { if (active) setCatalog({ loading: false, reports: [], assignments: [], error: error.message }); }
    };
    void load(); return () => { active = false; };
    // The selected report owns its period. Changing reports does not refetch the directory.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload]);
  useEffect(() => {
    if (!report) return;
    let active = true;
    const load = async () => {
      setDraft({ loading: true, inputs: [], adjustmentLinks: {}, saved: null, stale: false, error: '' });
      setDirty(false); setMessage('');
      try {
        const [preparation, matches] = await Promise.all([
          supabase.from('payroll_weekly_preparations').select('*').eq('report_id', report.id).maybeSingle(),
          supabase.rpc('get_payroll_cts_week', { p_week_start: shiftPayrollWeek(report.week_ending, -6) }),
        ]);
        if (preparation.error || matches.error) throw preparation.error || matches.error;
        if (!active) return;
        const saved = preparation.data, stale = !!saved && saved.source_revision !== report.revision;
        setDraft({ loading: false, inputs: saved && !stale ? saved.inputs.lines : createWeeklyInputs(report.payload, catalog.assignments, matches.data?.entries || []), adjustmentLinks: saved && !stale ? saved.inputs.adjustmentLinks : {}, saved, stale, error: '' });
      } catch (error) { if (active) setDraft({ loading: false, inputs: [], adjustmentLinks: {}, saved: null, stale: false, error: error.message }); }
    };
    void load(); return () => { active = false; };
    // Updating one assignment must not replace the other unsaved weekly inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report]);
  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const model = useMemo(() => report && draft.inputs.length && !draft.loading && !draft.error ? calculateWeeklyModel(report.payload, draft.inputs, catalog.assignments, draft.adjustmentLinks) : null, [report, draft.inputs, draft.loading, draft.error, draft.adjustmentLinks, catalog.assignments]);
  const conversions = catalog.assignments.filter(row => assignmentPerDiem(row.per_diem_snapshot).legacy100 && !convertedIds.includes(row.id));
  const update = (key, changes) => { setDraft(value => ({ ...value, inputs: value.inputs.map(input => input.key === key ? { ...input, ...changes } : input) })); setDirty(true); setMessage(''); };
  const switchReport = event => {
    if (dirty && !window.confirm('¿Descartar los cambios sin guardar de esta semana?')) return;
    const next = catalog.reports.find(row => row.id === event.target.value);
    setSelected(next?.id || ''); if (next) onWeekChange(shiftPayrollWeek(next.week_ending, -6));
  };
  const save = async () => {
    if (!report || !model || busy || draft.stale) return;
    setBusy(true); setMessage('');
    try {
      const { data, error } = await supabase.rpc('save_payroll_weekly_preparation', { p_report_id: report.id, p_source_revision: report.revision, p_revision: draft.saved?.revision ?? null, p_inputs: { lines: draft.inputs, adjustmentLinks: draft.adjustmentLinks } }).single();
      if (error) throw error;
      if (!data?.revision) throw new Error('No se pudo confirmar el guardado. Actualiza la vista antes de reintentar.');
      setDraft(value => ({ ...value, saved: data, error: '' })); setDirty(false); setMessage('Preparación guardada. Los pendientes permanecen visibles.');
    } catch (error) { setMessage(`No se pudo confirmar el guardado: ${error.message}. Actualiza para comprobar la preparación antes de reintentar.`); }
    finally { setBusy(false); }
  };
  const convert = async assignment => {
    if (busy || !reviewedConversions[assignment.id]) return;
    if (dirty && !window.confirm('La asignación se actualizará. Guarda primero si deseas conservar los cambios de esta semana. ¿Continuar?')) return;
    setBusy(true); setMessage('');
    try {
      const result = await supabase.rpc('confirm_owned_hourly_per_diem', { p_assignment_id: assignment.id, p_expected_value: assignment.per_diem_snapshot });
      if (result.error) throw result.error;
      // Existing weekly drafts remain unchanged; refresh to explicitly review new terms.
      setMessage(`${person(assignment)}: per diem actualizado a $10/hr. Actualiza las condiciones de la semana cuando corresponda.`);
      setConvertedIds(value => [...value, assignment.id]);
      setReviewedConversions(value => ({ ...value, [assignment.id]: false }));
    } catch (error) { setMessage(`No se actualizó la asignación: ${error.message}`); }
    finally { setBusy(false); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([weeklyModelCsv(report.payload, model, report)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `UTS-weekly-${report.week_ending}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const refreshAssignment = async row => {
    setBusy(true); setMessage('');
    try {
      const { data, error } = await supabase.from('cts_job_candidates').select(ASSIGNMENTS).eq('id', row.input.assignmentId).eq('hiring_mode', 'owned').single();
      if (error) throw error;
      if (!data) throw new Error('La asignación Owned ya no está disponible.');
      setCatalog(value => ({ ...value, assignments: value.assignments.map(assignment => assignment.id === data.id ? data : assignment) }));
      const next = assignmentWeeklyInput(row, data);
      update(row.key, { ...next, extras: row.input.extras, recoveries: row.input.recoveries, w2Cost: row.input.w2Cost, notes: row.input.notes });
    } catch (error) { setMessage(`No se pudieron actualizar las condiciones: ${error.message}`); }
    finally { setBusy(false); }
  };
  const disabled = busy || draft.loading || draft.stale;
  const preparePaystub = async row => {
    if (disabled || dirty || !draft.saved) return;
    setBusy(true); setMessage('');
    try {
      const values = weeklyPaystubValues(row, shiftPayrollWeek(report.week_ending, -6));
      const [currentReport, currentDraft] = await Promise.all([
        supabase.from('cts_weekly_reports').select('id,revision').eq('id', report.id).single(),
        supabase.from('payroll_weekly_preparations').select('revision,source_revision').eq('report_id', report.id).single(),
      ]);
      if (currentReport.error || currentDraft.error) throw currentReport.error || currentDraft.error;
      if (currentReport.data.revision !== report.revision || currentDraft.data.revision !== draft.saved.revision || currentDraft.data.source_revision !== report.revision) throw new Error('La fuente o la preparación cambió. Actualiza antes de continuar.');
      onPreparePaystub({ assignmentId: row.assignment.id, values, reportId: report.id, sourceRevision: report.revision, preparationRevision: draft.saved.revision, token: crypto.randomUUID() });
    } catch (error) { setMessage(`No se pudo preparar el paystub: ${error.message}`); }
    finally { setBusy(false); }
  };
  const rows = model?.rows.filter(row => filter === 'all' || (filter === 'pending' ? row.issues.length : row.active && row.input.payType === filter)) || [];
  return <section className="weekly-uts" aria-label="Reporte semanal UTS">
    <div className="pay-card weekly-heading"><div><h2>Reporte semanal UTS</h2><p>Parte del reporte CTS y de las condiciones de CTS Jobs. Revisa pagos, costos y margen antes de recuperaciones.</p></div><button className="pay-btn" disabled={busy || catalog.loading || draft.loading} onClick={() => { if (!dirty || window.confirm('¿Descartar los cambios sin guardar y actualizar?')) { setCatalog(value => ({ ...value, loading: true })); setReload(value => value + 1); } }}><RefreshCw size={15}/>Actualizar</button></div>
    {catalog.error && <p role="alert" className="pay-alert error">{catalog.error}</p>}
    {catalog.loading ? <p role="status">Cargando reportes CTS y asignaciones…</p> : <>
      <section className="pay-card weekly-source"><label>Semana CTS<select value={selected} disabled={busy || draft.loading} onChange={switchReport}><option value="">Elige un reporte…</option>{catalog.reports.map(row => <option key={row.id} value={row.id}>{row.week_ending} · {row.invoice_id ? 'Facturado' : 'Guardado'} · v{row.revision}</option>)}</select></label><Link className="pay-btn" to={report ? `/hours/cts-weekly?report=${report.id}` : '/hours/cts-weekly'}>{report ? 'Abrir reporte CTS' : 'Importar reporte CTS'}</Link>{report && <span>{report.payload.sourceFilename || 'Reporte capturado en UTS'}</span>}</section>
      <details className="pay-card weekly-conversions"><summary>Per diem Owned de $100 diarios: {conversions.length} asignaciones por revisar</summary><p>Confirma cada cambio a $10 por hora regular y OT. Se actualiza CTS Jobs; las preparaciones guardadas conservan sus importes.</p>{conversions.map(assignment => <div key={assignment.id}><span><strong>{person(assignment)}</strong><small>{assignment.job?.level_type} · {assignment.candidate_status} · {assignment.per_diem_snapshot}</small></span><label><input type="checkbox" disabled={busy} checked={!!reviewedConversions[assignment.id]} onChange={event => setReviewedConversions(value => ({ ...value, [assignment.id]: event.target.checked }))}/>Revisé que corresponde $10/hr</label><button className="pay-btn" disabled={busy || !reviewedConversions[assignment.id]} onClick={() => void convert(assignment)}>Confirmar $10/hr</button></div>)}</details>
    </>}
    {draft.loading && <p role="status">Preparando la semana desde CTS…</p>}
    {draft.error && <p role="alert" className="pay-alert error">No se pudo cargar la preparación: {draft.error}. Comprueba que la actualización de Payroll esté instalada.</p>}
    {draft.stale && <div role="alert" className="pay-alert error">CTS cambió desde la preparación guardada. <button onClick={() => { setDraft(value => ({ ...value, stale: false })); setDirty(true); }}>Recrear preparación con el CTS actual</button></div>}
    {message && <p role="status" className={`pay-alert ${message.startsWith('No se') ? 'error' : ''}`}>{message}</p>}
    {model && <>
      <div className="weekly-metrics">{[['Factura CTS', model.summary.invoice], ['Total nómina estimada', model.summary.payroll], ['1099 por pagar', model.summary.contractors], ['W2 devengado bruto', model.summary.w2Gross], ['Costo total W2', model.summary.w2Cost], ['Recuperaciones', model.summary.recoveries], ['Fee de servicio incluido', model.summary.fee], ['Margen antes de recuperaciones', model.summary.margin]].map(([label, value]) => <div className="pay-card" key={label}><span>{label}</span><strong>{usd(value)}</strong></div>)}</div>
      <div className="weekly-toolbar"><label>Mostrar<select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">Todos</option><option value="pending">Pendientes</option><option value="1099">1099</option><option value="W2">W2</option></select></label><span>{model.summary.pending} empleados pendientes · {dirty ? 'Cambios sin guardar' : draft.saved ? `Preparación v${draft.saved.revision}` : 'Nueva preparación'}</span><button className="pay-btn" disabled={disabled} onClick={download}><Download size={15}/>Exportar revisión CSV</button><button className="pay-btn primary" disabled={disabled || !dirty && !!draft.saved} onClick={() => void save()}><Save size={15}/>Guardar preparación</button></div>
      {(model.warnings.length > 0 || Math.abs(model.sourceDifference) > 0.01) && <div role="alert" className="pay-alert error"><p>El reporte CTS tiene diferencias que deben revisarse en su origen. Diferencia del total: {usd(model.sourceDifference)}.</p>{model.warnings.map((warning, i) => <p key={i}>{warning}</p>)}</div>}
      <div className="pay-card weekly-table-wrap"><table className="weekly-table"><thead><tr>{['Empleado / proyecto CTS', 'Horas', 'Condiciones UTS', 'Ajustes semanales', 'Resultado'].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{rows.map(row => <tr key={row.key}>
        <td><strong>{row.name}</strong><small>{row.contractor}</small>{row.notes.map((note, index) => <small key={index}>{note}</small>)}{!row.active && <small>Sin horas ni importes</small>}<label>Asignación Owned<select aria-label={`Asignación ${row.name}`} disabled={disabled} value={row.input.assignmentId} onChange={event => { const assignment = catalog.assignments.find(a => a.id === event.target.value); update(row.key, assignmentWeeklyInput(row, assignment)); }}><option value="">Seleccionar…</option>{catalog.assignments.map(assignment => <option key={assignment.id} value={assignment.id}>{person(assignment)} · {assignment.job?.level_type}</option>)}</select></label>{row.assignment && <><Link target="_blank" rel="noreferrer" to={`/cts-jobs/${row.assignment.cts_job_id}`}>Ver CTS Job</Link><button className="weekly-inline" disabled={disabled} onClick={() => void refreshAssignment(row)}>Usar condiciones actuales de la asignación</button></>}</td>
        <td><span>REG UTS <b>{row.regular}</b></span><span>OT UTS <b>{row.overtime}</b></span>{row.doubleTime > 0 && <span>DT UTS <b>{row.doubleTime}</b></span>}{(row.regular!==row.sourceRegular||row.overtime!==row.sourceOvertime)&&<small>Fuente CTS: {row.sourceRegular} REG / {row.sourceOvertime} OT</small>}<details><summary>Revisar horas de pago</summary><p>Conserva CTS como fuente de facturación. Explica cualquier diferencia en las notas.</p><label>REG UTS revisadas<Numeric name={`REG UTS revisadas ${row.name}`} value={row.input.regularOverride??''} disabled={disabled} onChange={value=>update(row.key,{regularOverride:value})}/></label><label>OT UTS revisadas<Numeric name={`OT UTS revisadas ${row.name}`} value={row.input.overtimeOverride??''} disabled={disabled} onChange={value=>update(row.key,{overtimeOverride:value})}/></label><button className="weekly-inline" disabled={disabled} onClick={()=>update(row.key,{regularOverride:'',overtimeOverride:''})}>Usar horas CTS</button></details><small>Ingreso CTS {usd(row.income)}</small><small>Fee incluido {usd(row.fee)}</small></td>
        <td><label>Sueldo base / hr<Numeric name={`Sueldo ${row.name}`} value={row.input.baseRate} disabled={disabled} onChange={value => update(row.key, { baseRate: value })}/></label><label>Clasificación<select aria-label={`Tipo ${row.name}`} disabled={disabled} value={row.input.payType} onChange={event => update(row.key, { payType: event.target.value })}><option value="">Revisar…</option><option value="W2">W2</option><option value="1099">1099</option></select></label><label>Per diem<select aria-label={`Per diem ${row.name}`} disabled={disabled} value={row.input.perDiemMode} onChange={event => update(row.key, { perDiemMode: event.target.value })}><option value="review">Pendiente de revisión</option><option value="none">Sin per diem</option><option value="hourly">Por hora (REG + OT)</option><option value="daily">Por día</option><option value="weekly">Importe semanal aprobado</option></select></label>{['hourly', 'daily'].includes(row.input.perDiemMode) && <label>Tarifa per diem<Numeric name={`Tarifa per diem ${row.name}`} value={row.input.perDiemRate} disabled={disabled} onChange={value => update(row.key, { perDiemRate: value })}/></label>}{row.input.perDiemMode === 'daily' && <label>Días elegibles<Numeric name={`Días per diem ${row.name}`} value={row.input.perDiemDays} disabled={disabled} onChange={value => update(row.key, { perDiemDays: value })}/></label>}{row.input.perDiemMode === 'weekly' && <label>Per diem aprobado<Numeric name={`Per diem semanal ${row.name}`} value={row.input.perDiemWeekly} disabled={disabled} onChange={value => update(row.key, { perDiemWeekly: value })}/></label>}</td>
        <td>{[['extras', 'Extras'], ['recoveries', 'Recuperación de pagos anteriores'], ...(row.input.payType === 'W2' ? [['w2Cost', 'Costo W2 total, incluido devengado']] : [])].map(([key, label]) => <label key={key}>{label}<Numeric name={`${label} ${row.name}`} value={row.input[key]} disabled={disabled} onChange={value => update(row.key, { [key]: value })}/></label>)}<label>Motivo / notas<textarea aria-label={`Notas ${row.name}`} maxLength={1000} value={row.input.notes} disabled={disabled} onChange={event => update(row.key, { notes: event.target.value })}/></label></td>
        <td><span>Sueldo <b>{usd(row.wages)}</b></span><span>Per diem <b>{usd(row.perDiem)}</b></span><span>{row.input.payType === 'W2' ? 'Bruto menos recuperaciones' : 'Pago 1099'} <b>{usd(row.net)}</b></span><span>Costo <b>{usd(row.cost)}</b></span><span className={row.margin != null && row.margin < 0 ? 'weekly-loss' : ''}>Margen <b>{usd(row.margin)}</b></span>{row.carryForward > 0 && <small>Recuperación pendiente: {usd(row.carryForward)}</small>}{row.issues.length > 0 && <ul className="weekly-issues">{row.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}{row.active && row.input.payType === '1099' && <button className="pay-btn" disabled={disabled || dirty || !draft.saved || !!row.issues.length || row.assignment?.payment_type !== '1099' || row.assignment?.candidate_status !== 'placed' || !row.assignment?.worker_id} onClick={() => void preparePaystub(row)}>Revisar paystub 1099</button>}</td>
      </tr>)}</tbody></table>{!rows.length && <p className="pay-empty">No hay empleados en este filtro.</p>}</div>
      <details className="pay-card weekly-adjustments"><summary>Cargos generales y per diem separado de CTS · {usd(model.general)}</summary>{model.adjustments.map(item => <label key={item.index}>{item.description} · {usd(item.amount)}<select aria-label={`Asignar cargo ${item.index + 1}`} disabled={disabled} value={item.target} onChange={event => { setDraft(value => ({ ...value, adjustmentLinks: { ...value.adjustmentLinks, [item.index]: event.target.value } })); setDirty(true); }}><option value="">General CTS</option>{model.rows.map(row => <option key={row.key} value={row.key}>{row.name} · {row.contractor}</option>)}</select></label>)}{(report.payload.deductions || []).map((item, index) => <p key={index}>{item.description}: {usd(-item.amount)}</p>)}</details>
      <p className="weekly-note">Preparación interna. Nómina estimada = costo total W2 + pagos 1099. El margen excluye otros gastos de UTS no registrados aquí. Las recuperaciones reducen el pago, no el costo del trabajo. Los importes W2 no son el neto después de impuestos. Guardar esta preparación no emite paystubs.</p>
    </>}
  </section>;
}

function Numeric({ name, value, disabled, onChange }) {
  return <input aria-label={name} type="number" step="0.01" min="0" max="999999.99" value={value ?? ''} disabled={disabled} onChange={event => onChange(event.target.value)} />;
}
