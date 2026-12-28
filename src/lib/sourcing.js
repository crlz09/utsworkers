import {profileRateForAssignment} from "./candidateCompensation.js";

export const columns = {
  name:"Name",email:"Email",phone:"Phone",exp:"Exp",rate:"Rate",english:"English",
  dob:"DOB",last:"SSN (last 4)",project:"Project",notes:"Observations"
};

export function candidate(worker, assignment={}, project="") {
  const digits = String(worker.phone || assignment.phone_snapshot || "").replace(/\D/g,"").replace(/^1(?=\d{10}$)/,"");
  const base = profileRateForAssignment(assignment.rate_snapshot ?? worker.rate);
  return {
    id:worker.id,name:worker.name || assignment.name_snapshot || "",email:worker.email || "",
    phone:digits.replace(/^(\d{3})(\d{3})(\d{4})$/,"($1) $2-$3") || assignment.phone_snapshot || "",
    exp:assignment.class_snapshot || "",english:assignment.english_snapshot || "",
    rate:base ? "$"+base+"/hr" : "",project,notes:"",dob:"",last:""
  };
}

export function privateFields(worker) {
  const dob=String(worker?.date_of_birth || "");
  const last=String(worker?.ssn_last4 ?? "");
  return {dob:/^\d{4}-\d\d-\d\d$/.test(dob)?dob.replace(/^(\d{4})-(\d\d)-(\d\d)$/,"$2/$3/$1"):"",
    last:/^\d{4}$/.test(last)?last:""};
}

const escape = text => String(text).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
const rich = text => escape(text).replace(/\r?\n/g,"<br>");
export function message(rows,keys,before,after) {
  const matrix=[keys.map(k=>columns[k]),...rows.map(row=>keys.map(k=>row[k] || ""))];
  const table='<table style="border-collapse:collapse;font:14px Arial,sans-serif;color:#222">'+matrix.map((values,i)=>{
    const tag=i?"td":"th";
    const style=i?"border:1px solid #ccc;text-align:left":"border:1px solid #111;background:#4285f4;color:white;text-align:center";
    return "<tr>"+values.map(v=>"<"+tag+' style="padding:5px 8px;white-space:nowrap;'+style+'">'+rich(v)+"</"+tag+">").join("")+"</tr>";
  }).join("")+"</table>";
  const plain=matrix.map(row=>row.join("\t")).join("\n");
  return {table,plain,html:'<div style="font:14px Arial,sans-serif;color:#222">'+[rich(before),table,rich(after)].filter(Boolean).join("<br><br>")+"</div>",
    text:[before,plain,after].filter(Boolean).join("\n\n")};
}

export function gmailUrl({to,cc,bcc,subject}) {
  const params=new URLSearchParams({view:"cm",fs:"1",su:subject});
  const used=new Set();
  for(const [field,value] of Object.entries({to,cc,bcc})){
    const addresses=value.toLowerCase().split(/[,;\s]+/).filter(Boolean);
    const valid=[];
    for(const address of addresses){
      if(!/^[^@<>]+@[^@<>]+\.[^@<>]+$/.test(address))throw Error("Check the "+field.toUpperCase()+" addresses.");
      if(!used.has(address))valid.push(address);
      used.add(address);
    }
    if(valid.length)params.set(field,valid.join(","));
  }
  return "https://mail.google.com/mail/u/cmolina@universaltalentsource.com/?"+params;
}

// Manual sourcing never inherits a previous assignment's project or negotiated rate.
export function sourcingDefaults(job,manualName=""){
  const project=job?[job.level_type,job.city].filter(Boolean).join(" - "):manualName.trim();
  const location=job?[job.city,job.state].filter(Boolean).join(", "):"";
  const name=job?.level_type || project || "requested";
  return {
    project,
    subject:project?"Candidates for "+project:"Available candidates",
    before:"Good afternoon Omar,\n\nHere are the candidates available for the "+name+" project"+(location?" in "+location:"")+":"
  };
}

export function projectRows(rows,project){
  return rows.map(row=>row.project==null?{...row,project}:row);
}
