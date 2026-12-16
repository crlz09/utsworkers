import { useEffect, useRef, useState } from 'react';
const titles={omit:'Omitir de nómina',include:'Incluir en nómina',override:'Aceptar registros separados',remove:'Eliminar del borrador'};
function ResolutionDialog({row,action,busy,onResolve,onClose}) {
  const ref=useRef(null),[reason,setReason]=useState('');
  useEffect(()=>{ref.current.showModal();},[]);
  return <dialog ref={ref} className="concept-editor" aria-label={titles[action]} onCancel={onClose}>
    <h2>{titles[action]}</h2><p>{row.sourceName} · {row.project}</p>
    <p>{action==='omit'?'Se conserva la facturación CTS y se excluye este registro del pago, CSV de Gusto y paystubs.':action==='remove'?'Se retira esta fila de los cálculos de nómina y facturación del borrador. Podrás restaurarla. Si cambia el total CTS, deberás explicar la conciliación. El archivo original permanece intacto.':action==='override'?'Confirma que son conceptos distintos y que el importe no está ya incluido en otra fila o en Extras. Este permiso solo resuelve la advertencia de duplicado de esta fila; revisa cada registro incluido.':'Se incluirá nuevamente en el pago y deberás confirmar sus condiciones.'}</p>
    <label>Motivo<textarea aria-label="Motivo de resolución" value={reason} onChange={e=>setReason(e.target.value)} maxLength={500}/></label>
    <div className="concept-actions"><button disabled={busy} onClick={onClose}>Cancelar</button><button disabled={busy||reason.trim().length<5} onClick={()=>{onResolve(row.id,action,reason);onClose();}}>{titles[action]}</button></div>
  </dialog>;
}
export default function ConceptRowResolution({row,busy,locked,onResolve}) {
  const [action,setAction]=useState('');
  return <><details className="concept-row-options"><summary>Opciones de fila</summary><div className="concept-actions">
    <button disabled={busy||locked} onClick={()=>setAction(row.paymentIncluded===false?'include':'omit')}>{row.paymentIncluded===false?'Incluir en nómina':'Omitir de nómina'}</button>
    {row.paymentIncluded!==false && <button disabled={busy||locked} onClick={()=>setAction('override')}>Override de duplicado</button>}
    <button disabled={busy||locked} onClick={()=>setAction('remove')}>Eliminar del borrador</button>
  </div>{row.paymentIncluded===false&&<small>Omitido: {row.paymentExclusionReason}</small>}{row.duplicateOverrideReason&&<small>Override: {row.duplicateOverrideReason}</small>}</details>
  {action&&<ResolutionDialog row={row} action={action} busy={busy} onResolve={onResolve} onClose={()=>setAction('')}/>}</>;
}
