import { calculateLine, productCents, summary } from "./conceptEngine.js";

const dollars = cents => cents == null ? null : cents / 100;
const number = value => value == null || value === "" ? null : Number(value);
const hours = r => [Number(r.regular), Number(r.overtime), Number(r.doubleTime || 0)];
const sum = values => values.reduce((a,b)=>a+b,0);

export function breakdown(doc, links, workers = []) {
  const names = new Map(workers.map(w=>[w.id,w.name]));
  const totals = summary(doc.rows,doc.adjustments);
  const lines = [], cts = [], uts = [];
  for (const r of doc.rows) {
    const a = calculateLine(r);
    const source = hours(r.sourceHours || r);
    const included = r.paymentIncluded !== false;
    const pay = included ? hours(r) : [0,0,0];
    const pending = sum(pay.map((h,i)=>Math.max(0,h-source[i])));
    const name = names.get(r.workerId) || r.sourceName;
    const status = !included ? "Solo CTS" : r.ctsConflict ? "Revisar" :
      pending || r.ctsPending ? "Pendiente CTS" : pay.some((h,i)=>h!==source[i]) ? "Revisar" : "Base";
    const billing = number(r.sourceBilling);
    lines.push([name,r.project,sum(source),billing,sum(pay),dollars(a.totalPay),pending,status]);
    cts.push([r.sourceName,r.project,...source,number(r.billRate),number(r.otBillRate),number(r.dtBillRate),
      dollars(a.serviceFee),dollars(a.billPerDiem),billing,r.sourceNotes,r.sourceRow]);
    if (included) uts.push([name,r.project,...pay,number(r.payRate),dollars(a.regularPay),dollars(a.overtimePay),
      dollars(a.doubleTimePay),dollars(a.perDiem),dollars(a.extras),dollars(a.deductions),dollars(a.totalPay),status,r.sourceName]);
  }
  for (const adj of doc.adjustments) {
    cts.push([adj.description,"Ajuste CTS",null,null,null,null,null,null,null,null,number(adj.amount)]);
    lines.push([adj.description,"",null,number(adj.amount),null,null,null,"Ajuste CTS"]);
  }
  let extra = 0;
  const adjustments = links.map(({stub:s,recognized_at,cts_reference,reason,cts_approved_at,cts_approval_reference,expected_invoice_week})=>{
    const h = Number(s.regular_hours)+Number(s.overtime_hours);
    const paid = productCents(s.net_payment);
    extra += paid;
    const status = recognized_at ? "Reconocido" : cts_approved_at ? "Aprobado por CTS, pendiente de facturación" : "Pendiente CTS";
    lines.unshift([s.worker_name,s.project_name,null,null,h,dollars(paid),recognized_at?0:h,"Ajuste · "+status]);
    return [s.worker_name,s.project_name,Number(s.regular_hours),Number(s.overtime_hours),Number(s.hourly_rate),
      Number(s.per_diem),dollars(paid),status,s.statement_number,cts_reference,reason,cts_approval_reference,expected_invoice_week];
  });
  const pending = sum(lines.map(row=>row[6]||0));
  const total = totals.incomplete ? null : dollars(totals.totalPay+extra);
  const source = number(doc.sourceTotal);
  const stage = doc.ctsStage==="parcial" ? "PRELIMINAR" : doc.status;
  const sheets = [
    ["Resumen",["Semana",doc.weekEnding],[
      ["Estado",stage],["Total reportado por CTS",source],["Nómina UTS base",totals.incomplete?null:dollars(totals.totalPay)],
      ["Ajustes ya pagados",dollars(extra)],["Total UTS con ajustes",total],["Horas por conciliar",pending],
      ["Importes UTS","Antes de retenciones W2"],["Ajustes","Incluidos una sola vez en el total UTS"],
      ["Fuente CTS","Reporte original, sin reconocimientos posteriores"]
    ],[]],
    ["Comparación",["Empleado / concepto","Proyecto","Horas CTS","Monto CTS","Horas UTS","Pago UTS","H. pendientes","Estado"],lines,[3,5]],
    ["CTS",["Empleado / concepto","Proyecto","REG","OT","DT","Tarifa REG","Tarifa OT","Tarifa DT","Service fee","Per diem","Monto CTS","Nota","Fila"],cts,[5,6,7,8,9,10]],
    ["UTS",["Empleado","Proyecto","REG","OT","DT","Tarifa","Pago REG","Pago OT","Pago DT","Per diem","Extras","Descuentos","Pago base","Estado","Nombre CTS"],uts,[5,6,7,8,9,10,11,12]],
    ["Payroll Adjustments",["Empleado","Proyecto","REG","OT","Tarifa","Per diem","Ya pagado","Estado CTS","Comprobante","Referencia CTS","Motivo","Aprobación CTS","Semana prevista"],adjustments,[4,5,6]]
  ];
  return {stage,source,total,pending,lines,sheets};
}
