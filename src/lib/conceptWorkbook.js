import JSZip from "jszip";

const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
// eslint-disable-next-line no-control-regex -- XML 1.0 excludes these characters.
const escape = v => String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,"")
  .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const relationships = pairs => '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
  pairs.map(([type,path],i)=>`<Relationship Id="rId${i+1}" Type="${rel}/${type}" Target="${path}"/>`).join("")+"</Relationships>";
const styles = `<styleSheet xmlns="${main}">
<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00;[Red](&quot;$&quot;#,##0.00)"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF126664"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="3"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function worksheet([name,header,rows,money]) {
  const all = [header,...rows];
  const widths = header.map((_,i)=>{
    const width = Math.min(65,Math.max(16,...all.map(row=>String(row[i]??"").length+5)));
    return `<col min="${i+1}" max="${i+1}" width="${width}" customWidth="1"/>`;
  });
  const body = all.map((row,r)=>{
    const cells = row.map((v,i)=>{
      if(v==null) return "";
      const ref = String.fromCharCode(65+i)+(r+1);
      if(typeof v==="number"){
        if(!Number.isFinite(v)) throw Error("Hay un valor numérico inválido en "+name+" "+ref);
        const currency = money.includes(i) || (name==="Resumen" && r>=2 && r<=5);
        return `<c r="${ref}" s="${currency?2:0}"><v>${v}</v></c>`;
      }
      return `<c r="${ref}" t="inlineStr" s="${r?0:1}"><is><t>${escape(v)}</t></is></c>`;
    });
    return `<row r="${r+1}" ht="${r?19:26}" customHeight="1">${cells.join("")}</row>`;
  });
  const filter = rows.length && name!=="Resumen" ? `<autoFilter ref="A1:${String.fromCharCode(64+header.length)}${all.length}"/>` : "";
  return `<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.join("")}</cols><sheetData>${body.join("")}</sheetData>${filter}</worksheet>`;
}

export async function conceptWorkbook({sheets}) {
  const zip = new JSZip();
  const parts = sheets.map((_,i)=>["worksheet","worksheets/sheet"+(i+1)+".xml"]);
  const files = [...parts,["styles","styles.xml"]];
  zip.file("[Content_Types].xml",`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...files,["sheet.main","workbook.xml"]].map(([type,path])=>`<Override PartName="/xl/${path}" ContentType="${mime}${type}+xml"/>`).join("")}</Types>`);
  zip.file("_rels/.rels",relationships([["officeDocument","xl/workbook.xml"]]));
  zip.file("xl/_rels/workbook.xml.rels",relationships(files));
  zip.file("xl/styles.xml",styles);
  zip.file("xl/workbook.xml",`<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${sheets.map(([name],i)=>`<sheet name="${escape(name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join("")}</sheets></workbook>`);
  sheets.forEach((sheet,i)=>zip.file("xl/"+parts[i][1],worksheet(sheet)));
  return zip.generateAsync({type:"uint8array",compression:"DEFLATE"});
}
