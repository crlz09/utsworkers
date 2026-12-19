export const FINANCE_CATEGORIES = {equipment:'Equipos y herramientas',training:'Cursos y certificaciones',insurance:'Seguros',fees:'Comisiones y servicios',other:'Otros gastos'};
export const financeUsd = cents => cents == null ? 'Pendiente' : new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
export const financeDate = value => value ? new Intl.DateTimeFormat('es-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(`${value}T12:00:00Z`)) : '—';
export function cents(value) {
  const text=String(value??'0');
  if(!/^\d+(\.\d{1,2})?$/.test(text)) throw new Error('El importe debe ser positivo y tener hasta dos decimales.');
  const [whole,decimal='']=text.split('.');
  const result=Number(BigInt(whole)*100n+BigInt(decimal.padEnd(2,'0')));
  if(!Number.isSafeInteger(result)||result>99999999999999)throw new Error('El importe es demasiado grande.');
  return result;
}
export function validFinanceDate(value){const date=new Date(`${value}T12:00:00Z`);return /^\d{4}-\d{2}-\d{2}$/.test(value||'')&&Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;}
export function financeWeek(date){const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+(7-d.getUTCDay())%7);return d.toISOString().slice(0,10);}
export function periodStart(ending){const d=new Date(`${ending}T12:00:00Z`);d.setUTCDate(d.getUTCDate()-6);return d.toISOString().slice(0,10);}
export function financeSummary(entries,expenses,period='all') {
  const inPeriod=r=>!r.voided&&(period==='all'||(r.reference_date>=periodStart(period)&&r.reference_date<=period));
  const income=entries.filter(inPeriod), costs=expenses.filter(inPeriod);
  const revenue=income.reduce((n,r)=>n+cents(r.amount),0);
  const pendingPayroll=income.filter(r=>r.payroll_cost==null);
  const payroll=pendingPayroll.length?null:income.reduce((n,r)=>n+cents(r.payroll_cost),0);
  const overhead=costs.reduce((n,r)=>n+(r.amount==null?0:cents(r.amount)),0);
  const pending=costs.filter(r=>r.amount==null);
  const receivables=income.filter(r=>!r.paid_at).reduce((n,r)=>n+(r.billed==null?cents(r.amount):Math.max(0,cents(r.billed)-cents(r.amount))),0);
  const weeks=new Map();
  for(const r of income){const week=financeWeek(r.reference_date),row=weeks.get(week)||{week,revenue:0,payroll:0,profit:0};row.revenue+=cents(r.amount);row.payroll+=cents(r.payroll_cost);row.pendingPayroll=(row.pendingPayroll||0)+(r.payroll_cost==null?1:0);row.profit=row.pendingPayroll?null:row.revenue-row.payroll;weeks.set(week,row);}
  return {income,costs,revenue,payroll,overhead,pending,pendingPayroll,receivables,gross:payroll==null?null:revenue-payroll,balance:payroll==null?null:revenue-payroll-overhead,weeks:[...weeks.values()].sort((a,b)=>a.week.localeCompare(b.week))};
}
export function financePayload(kind,values){
  if(!validFinanceDate(values.reference_date))throw new Error('Elige una fecha válida.');
  const description=String(values.description||'').trim();
  if(!description||description.length>300)throw new Error('Escribe una descripción de hasta 300 caracteres.');
  const result={reference_date:values.reference_date,description,notes:String(values.notes||'').trim()};
  if(result.notes.length>2000)throw new Error('La nota es demasiado larga.');
  result.amount=kind==='expense'&&values.amount===''?null:(cents(values.amount)/100).toFixed(2);
  if(kind==='expense'){
    if(!FINANCE_CATEGORIES[values.category])throw new Error('Selecciona una categoría.');
    result.category=values.category;
  }else{
    if(!['invoice','referral'].includes(values.kind))throw new Error('Selecciona un tipo de ingreso.');
    if(values.payroll_override_reason!=null){result.payroll_override_reason=String(values.payroll_override_reason).trim();if(result.payroll_override_reason.length>500)throw new Error('Resume el motivo del ajuste a 500 caracteres.');}
    result.kind=values.kind;result.payroll_cost=values.payroll_cost===''||values.payroll_cost==null?null:(cents(values.payroll_cost)/100).toFixed(2);
    for(const k of ['issued_at','paid_at']){if(values[k]&&!validFinanceDate(values[k]))throw new Error('Revisa las fechas de la factura.');result[k]=values[k]||null;}
    if(result.paid_at&&result.issued_at&&result.paid_at<result.issued_at)throw new Error('La fecha de cobro no puede ser anterior a la emisión.');
  }
  return result;
}

export function financeNotePayload(values) {
 if(!validFinanceDate(values.reference_date))throw new Error('Elige una fecha válida.');
 const description=String(values.description||'').trim();
 if(!description||description.length>2000)throw new Error('Escribe una nota de hasta 2000 caracteres.');
 if(!['note','obligation','included_adjustment'].includes(values.kind))throw new Error('Selecciona un tipo de nota.');
 return {reference_date:values.reference_date,description,kind:values.kind,amount:values.amount==null||values.amount===''?null:(cents(values.amount)/100).toFixed(2)};
}
