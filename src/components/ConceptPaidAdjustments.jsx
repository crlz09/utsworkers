import {shiftPayrollWeek} from "../lib/payroll";
import ConceptBreakdown from "../components/ConceptBreakdown";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { productCents, summary } from "../lib/conceptEngine";

const usd = cents => (cents / 100).toLocaleString("en-US", {style:"currency",currency:"USD"});
const fields = "id,worker_id,worker_name,project_name,regular_hours,overtime_hours,hourly_rate,per_diem,net_payment,statement_number,revision";

export default function ConceptPaidAdjustments({doc, busy, workers}) {
  const [data,setData] = useState(null);
  const [error,setError] = useState("");
  const [saving,setSaving] = useState(false);
  const load = useCallback(async () => {
    const [links,stubs] = await Promise.all([
      supabase.from("concept_payroll_adjustments").select("id,worker_id,paystub_id,reason,cts_reference,recognized_at,cts_approval_reference,cts_approved_at,expected_invoice_week").eq("payroll_id",doc.id).order("recorded_at"),
      supabase.from("contractor_paystubs").select(fields).eq("period_end",doc.weekEnding).order("revision",{ascending:false}),
    ]);
    if (links.error || stubs.error) throw links.error || stubs.error;
    const rows = links.data.map(link=>({...link,stub:stubs.data.find(s=>s.id===link.paystub_id)}));
    if (rows.some(r=>!r.stub)) throw new Error("No se pudo verificar el comprobante de un ajuste.");
    setData({rows,stubs:stubs.data});
    setError("");
  },[doc.id,doc.weekEnding]);
  useEffect(()=>{load().catch(e=>setError(e.message));},[load]);

  async function submit(event,link,approve=false) {
    event.preventDefault();
    const values=new FormData(event.currentTarget);
    const reason=String(values.get("reason")||"").trim();
    const stub=data.stubs.find(s=>s.id===values.get("stub"));
    if(!link && !stub) return;
    const week=values.get("week");
    const question=approve ? "¿Registrar la aprobación de CTS para "+link.stub.worker_name+" con facturación prevista el "+week+"?" : link ? "¿Confirmar que la factura CTS incluye las horas de "+link.stub.worker_name+" con la referencia "+reason+"?"
      : "¿Registrar como ya pagado a "+stub.worker_name+" por "+usd(productCents(stub.net_payment))+"? Se sumará a Finance sin emitir un pago.";
    if (!window.confirm(question)) return;
    setSaving(true);
    try {
      const table=supabase.from("concept_payroll_adjustments");
      const result=await (approve ? table.update({cts_approval_reference:reason,expected_invoice_week:week}).eq("id",link.id).is("recognized_at",null).is("cts_approved_at",null)
        : link ? table.update({cts_reference:reason}).eq("id",link.id).is("recognized_at",null)
        : table.insert({payroll_id:doc.id,paystub_id:stub.id,reason})).select("id").single();
      if(result.error) throw result.error;
      setData(null);
      await load();
    } catch(e){setError(e.message);}
    finally{setSaving(false);}
  }

  const rows=data?.rows||[];
  const included=new Set([...doc.rows.filter(r=>r.paymentIncluded!==false),...rows].map(r=>r.worker_id||r.workerId));
  const available=(data?.stubs||[]).filter((s,i,all)=>!included.has(s.worker_id) && Number(s.net_payment)>0 && all.findIndex(t=>t.worker_id===s.worker_id)===i);
  const extra=rows.reduce((n,r)=>n+productCents(r.stub.net_payment),0);
  const base=summary(doc.rows,doc.adjustments).totalPay;
  return <section className="concept-card concept-paid" aria-label="Payroll Adjustments">
    <h2>Payroll Adjustments · Pagos adicionales</h2>
    {error && <p role="alert">{error} <button onClick={()=>load().catch(e=>setError(e.message))}>Actualizar</button></p>}
    {!data && !error && <p>Cargando ajustes…</p>}
    {data && <>
      <p>Semana del {doc.weekEnding} · Nómina original <b>{usd(base)}</b> · Ajustes pagados <b>{usd(extra)}</b> · Total con ajustes <b>{usd(base+extra)}</b></p>
      <small>Estos pagos ya se realizaron. No se agregan al CSV de Gusto ni generan otra factura o paystub.</small>
      <ConceptBreakdown doc={doc} links={rows} workers={workers} busy={busy||saving}/>
      {rows.map(link=>{
        const s=link.stub;
        return <article key={link.id}>
          <strong>{s.worker_name} · {s.project_name} · Pagado {usd(productCents(s.net_payment))}</strong>
          <p>Paystub {s.statement_number} · {s.regular_hours} REG × {usd(productCents(s.hourly_rate))}/h · {s.overtime_hours} OT · Per diem {usd(productCents(s.per_diem))}</p>
          <p>{link.reason}</p>
          {link.cts_approved_at && <p>Aprobación · {link.cts_approval_reference} · Semana prevista {link.expected_invoice_week}</p>}
          {!link.recognized_at && !link.cts_approved_at && <details>
            <summary>Registrar aprobación de CTS sin facturar</summary>
            <form onSubmit={e=>submit(e,link,true)}>
              <label>Referencia de aprobación<input name="reason" required minLength={3} maxLength={250}/></label>
              <label>Semana prevista de facturación<input type="date" name="week" required min={shiftPayrollWeek(doc.weekEnding,7)} step="7" defaultValue={shiftPayrollWeek(doc.weekEnding,7)}/></label>
              <button disabled={busy||saving}>Guardar aprobación</button>
            </form>
          </details>}
          {link.recognized_at ? <strong>Reconocido por CTS · {link.cts_reference}</strong> :
            <details><summary>{link.cts_approved_at?"Aprobado por CTS, pendiente de facturación":"Pendiente de reconocimiento por CTS"}</summary>
              <form onSubmit={e=>submit(e,link)}>
                <label>Referencia de la factura CTS<input name="reason" required minLength={3} maxLength={250}/></label>
                <button disabled={busy||saving}>Confirmar inclusión en factura</button>
              </form>
            </details>}
        </article>;
      })}
      {doc.status==="Paid" && <details key={rows.length}>
        <summary>Registrar pago adicional</summary>
        {available.length ? <form onSubmit={e=>submit(e)}>
          <label>Paystub de esta semana<select name="stub" required defaultValue="">
            <option value="">Selecciona un comprobante…</option>
            {available.map(s=><option key={s.id} value={s.id}>{s.worker_name} · {s.statement_number} · {usd(productCents(s.net_payment))}</option>)}
          </select></label>
          <label>Motivo y respaldo<input name="reason" required minLength={5} maxLength={500}/></label>
          <button disabled={busy||saving}>Vincular pago ya realizado</button>
        </form> : <p>No hay paystubs adicionales disponibles para esta semana. Solo se admiten trabajadores fuera de la nómina original.</p>}
      </details>}
    </>}
  </section>;
}

export function ExpectedAdjustments({doc}) {
  const [items,setItems]=useState([]);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    supabase.from("concept_payroll_adjustments")
      .select("id,worker_id,contractor_paystubs(worker_name,period_end,regular_hours,overtime_hours)")
      .eq("expected_invoice_week",doc.weekEnding).is("recognized_at",null)
      .then(({data,error})=>{
        if(!active)return;
        if(error)setError("No se pudieron consultar los ajustes por facturar.");
        else setItems(data);
      });
    return ()=>{active=false;};
  },[doc.weekEnding]);
  if(error)return <p role="alert">{error}</p>;
  if(!items.length)return null;
  return <section className="concept-card">
    <h3>Aprobado por CTS, pendiente de facturación</h3>
    {items.map(({id,worker_id,contractor_paystubs:s})=><p key={id}>
      <strong>{s?.worker_name} · {s?.regular_hours} REG · {s?.overtime_hours} OT</strong>
      {" · "}Pagado en la semana del {s?.period_end}. Verifica la línea de esa semana en CTS y exclúyela del pago UTS.
      {" "}Confirma la factura en Payroll Adjustments de la semana original.
      {doc.rows.some(r=>r.workerId===worker_id && r.paymentIncluded!==false) &&
        <strong> Revisa las horas incluidas en esta nómina para evitar duplicados.</strong>}
    </p>)}
  </section>;
}
