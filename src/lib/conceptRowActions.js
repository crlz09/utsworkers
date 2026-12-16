// Draft-only changes retain removed source rows for review and restoration.
export function resolveConceptRow(doc, id, action, reason = '') {
  if (doc.status !== 'Draft') throw new Error('Reabre el borrador antes de modificar registros.');
  if (!['omit', 'include', 'override', 'remove', 'restore'].includes(action)) throw new Error('Acción de fila inválida.');
  if (action !== 'restore' && reason.trim().length < 5) throw new Error('Explica el motivo con al menos cinco caracteres.');
  const removedRows = doc.removedRows || [];
  if (action === 'restore') {
    const archived = removedRows.find(row => row.id === id);
    if (!archived || doc.rows.some(row => row.id === id)) throw new Error('No se puede restaurar este registro.');
    const row = { ...archived, paymentConfirmed:false, billingConfirmed:false };
    delete row.removalReason; delete row.removedAt;
    return { ...doc, rows:[...doc.rows,row], removedRows:removedRows.filter(row=>row.id!==id) };
  }
  const row = doc.rows.find(row => row.id === id);
  if (!row) throw new Error('El registro ya no está en el borrador.');
  if (action === 'remove') return { ...doc, rows:doc.rows.filter(row=>row.id!==id), removedRows:[...removedRows,{...row,removalReason:reason.trim(),removedAt:new Date().toISOString()}] };
  const patch = action === 'override' ? { duplicateOverrideReason:reason.trim() }
    : { paymentIncluded:action==='include', paymentExclusionReason:action==='omit'?reason.trim():'', duplicateOverrideReason:'' };
  return { ...doc, rows:doc.rows.map(row=>row.id===id?{...row,...patch,paymentConfirmed:false,w2Reviewed:false}:row) };
}
