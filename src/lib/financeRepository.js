import {supabase} from './supabase';

export async function loadFinance(){
  const {data,error}=await supabase.rpc('finance_snapshot');
  if(error)throw error;
  if(!data)throw new Error('No se pudo verificar el acceso a Finanzas.');
  return data;
}
export async function saveFinance(kind,payload,existing){
  if(kind!=='expense'||existing||payload.amount==null)throw new Error('Solo puedes agregar gastos con importe.');
  const table='finance_expenses';
  if(!existing){
    if(!payload.id)throw new Error('Falta el identificador del registro.');
    const found=await supabase.from(table).select('*').eq('id',payload.id).maybeSingle();
    if(found.error)throw found.error;
    if(found.data){
      if(Object.entries(payload).every(([k,v])=>['amount','payroll_cost'].includes(k)?(v==null?found.data[k]==null:Number(found.data[k])===Number(v)):String(found.data[k]??'')===String(v??'')))return found.data;
      throw new Error('Este registro ya se guardó. Actualiza la vista para editarlo.');
    }
  }
  const query=supabase.from(table).insert(payload);
  const {data,error}=await query.select().maybeSingle();
  if(error)throw error;
  if(!data)throw new Error('El registro cambió en otra sesión. Actualiza la vista y vuelve a intentarlo.');
  return data;
}
