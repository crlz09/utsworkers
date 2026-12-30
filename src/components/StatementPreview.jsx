import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { PAYSTUB_FIELDS, downloadPaystub } from "../lib/contractorPaystub";
import PaystubPreviewDialog from "./PaystubPreviewDialog";
import "./ContractorPaystubs.css";

export default function StatementPreview({ id, onClose }) {
  const [stub, setStub] = useState(null),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    supabase
      .from("contractor_paystub_history")
      .select(PAYSTUB_FIELDS + ",is_current")
      .eq("id", id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !data) setFailed(true);
        else setStub(data);
      });
    return () => {
      active = false;
    };
  }, [id]);
  async function download() {
    setBusy(true);
    try {
      await downloadPaystub(stub);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  if (failed)
    return (
      <p role="alert">
        Unable to open or download this statement.{" "}
        <button onClick={onClose}>Close</button>
      </p>
    );
  if (!stub) return <p role="status">Opening statement…</p>;
  return (
    <PaystubPreviewDialog
      stub={stub}
      downloading={busy}
      onDownload={download}
      onClose={onClose}
    />
  );
}
