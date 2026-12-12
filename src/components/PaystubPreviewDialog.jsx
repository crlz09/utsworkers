import { useEffect, useRef } from 'react';
import { Download } from 'lucide-react';
import { paystubDate, paystubUsd } from '../lib/contractorPaystub';
import ContractorPaystubView from './ContractorPaystubView';

// Preview only: renders the saved final and delegates its existing PDF download.
export default function PaystubPreviewDialog({ stub, downloading, onDownload, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="paystub-preview-dialog" aria-labelledby="paystub-preview-title" onCancel={onClose}>
    <header className="paystub-preview-header">
      <div>
        <h3 id="paystub-preview-title">{stub.worker_name}</h3>
        <p>{paystubDate(stub.period_start)} – {paystubDate(stub.period_end)} · v{stub.revision} · {stub.is_current === false ? 'Replaced' : 'Final'}</p>
        <strong>{paystubUsd(stub.net_payment)}</strong>
      </div>
      <div className="paystub-actions">
        <button className="pay-btn primary" disabled={downloading} onClick={onDownload}><Download size={16}/>{downloading ? 'Preparing…' : 'Download PDF'}</button>
        <button className="pay-btn" onClick={onClose}>Close statement</button>
      </div>
    </header>
    <ContractorPaystubView stub={stub}/>
  </dialog>;
}
