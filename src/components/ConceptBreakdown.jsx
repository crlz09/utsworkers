import {useState} from "react";
import {Download} from "lucide-react";
import {breakdown} from "../lib/conceptBreakdown";
import {downloadFile} from "../lib/conceptExport";
import "./ConceptBreakdown.css";

const money = value => value == null ? "—" : value.toLocaleString("en-US",{style:"currency",currency:"USD"});

export default function ConceptBreakdown({doc,links=[],workers,busy}) {
  const [open,setOpen] = useState(false);
  const [query,setQuery] = useState("");
  const [error,setError] = useState("");
  const [writing,setWriting] = useState(false);
  const report = open ? breakdown(doc,links,workers) : null;
  async function download(){
    setWriting(true);
    setError("");
    try {
      const {conceptWorkbook} = await import("../lib/conceptWorkbook");
      downloadFile(await conceptWorkbook(report), "UTS-"+doc.weekEnding+"-"+report.stage+".xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    } catch(e) { setError("No se pudo generar el Excel. "+e.message); }
    finally {setWriting(false);}
  }
  return <div className="cb-report">
    <div className="concept-actions">
      <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?"Ocultar desglose":"Generar reporte semanal"}</button>
      {open && <button type="button" disabled={busy||writing} onClick={download}><Download size={16}/>{writing?"Generando…":"Descargar Excel completo"}</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {open && <>
      <h3>CTS y UTS · {doc.weekEnding} · {report.stage}</h3>
      <div className="cb-stats">
        <span>Reporte original CTS<strong>{money(report.source)}</strong></span>
        <span>UTS con ajustes<strong>{money(report.total)}</strong></span>
        <span>Horas pendientes CTS<strong>{report.pending}</strong></span>
      </div>
      <p>Importes UTS antes de retenciones W2. El Excel incluye toda la semana actual, incluso cambios sin guardar.</p>
      {report.total==null && <p role="alert">Faltan datos de cálculo. El total UTS se mostrará al completarlos.</p>}
      <input type="search" aria-label="Filtrar reporte" placeholder="Empleado, proyecto o estado" value={query} onChange={e=>setQuery(e.target.value)}/>
      <div className="cb-scroll"><table aria-label="Comparación semanal"><thead><tr>{report.sheets[1][1].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{report.lines.filter(row=>row.join(" ").toLowerCase().includes(query.trim().toLowerCase())).map((row,i)=>
          <tr key={i} className={row[6]>0?"cb-pending":""}>{row.map((v,j)=><td key={j}>{j===3||j===5?money(v):v??"—"}</td>)}</tr>)}</tbody>
      </table></div>
    </>}
  </div>;
}
