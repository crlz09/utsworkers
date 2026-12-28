import {useEffect,useRef,useState} from "react";
import {Mail,Copy,X,ExternalLink} from "lucide-react";
import {supabase} from "../lib/supabase";
import {candidate,columns,privateFields,message,gmailUrl,sourcingDefaults,projectRows} from "../lib/sourcing";
import "./SourcingEmail.css";

const contacts=[
  ["Omar","omarvargas@commercialtradesource.com","to"],
  ["Chelsea","chelsea@commercialtradesource.com","to"],
  ["Enmanuel","ealana@universaltalentsource.com","cc"],
  ["Maria","mariaalana@universaltalentsource.com","cc"]
];

export default function SourcingEmail(props){
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className={props.buttonClass || "btn white"} onClick={()=>setOpen(true)}><Mail size={16}/>Sourcing email</button>
    {open && <Composer {...props} close={()=>setOpen(false)}/>}
  </>;
}

function Composer({job,assigned=[],directory=[],close}){
  const dialog=useRef(null);
  const [manualName,setManualName]=useState("");
  const {project,subject,before}=sourcingDefaults(job,manualName);
  const needsProject=!job&&!project;
  const [draft,setMail]=useState({to:contacts[0][1],cc:"",bcc:"",
    after:"Please let me know if you have any questions.\n\nBest Regards,"});
  const [date,setDate]=useState("");
  const mail={subject,before,...draft};
  const [entries,setRows]=useState([]);
  const rows=projectRows(entries,project);
  const [query,setQuery]=useState("");
  const [results,setResults]=useState([]);
  const [searchStatus,setSearchStatus]=useState("");
  const [visible,setVisible]=useState(["name","email","phone","exp","rate","english","dob","last","project"]);
  const [fee,setFee]=useState("");
  const [notice,setNotice]=useState("");
  const [loading,setLoading]=useState(false);
  const [editing,setEditing]=useState(null);
  const keys=Object.keys(columns).filter(k=>visible.includes(k));
  const sensitive=keys.some(k=>k==="dob"||k==="last");
  const missing=rows.filter(row=>keys.some(k=>k!=="notes"&&!row[k]?.trim())).length;
  const start=date ? (rows.length===1?"This candidate is":"They are all")+" available to start on "+date.replace(/^(....)-(..)-(..)$/,"$2/$3/$1")+"." : "";
  const invalidLast=keys.includes("last")&&rows.some(r=>r.last&&!/^\d{4}$/.test(r.last));
  const formatted=rows.map(r=>({...r,rate:fee&&/^\$?\d+(?:\.\d+)?(?:\/hr)?$/.test(r.rate)?r.rate.replace("/hr","")+" + "+fee+"/hr":r.rate}));
  const body=message(formatted,keys,mail.before,[start,mail.after].filter(Boolean).join("\n\n"));
  const update=(key,value)=>{setNotice("");setMail(old=>({...old,[key]:value}));};
  const dismiss=()=>{if(window.confirm("Discard this email draft? Project records will stay unchanged."))close();};
  useEffect(()=>{const el=dialog.current;el.showModal();return ()=>el.close();},[]);
  useEffect(()=>{
    const term=query.trim().replace(/[%_]/g,"");
    if(term.length<2)return;
    let active=true;
    const timer=setTimeout(async()=>{
      const {data,error}=await supabase.from("workers").select("id,name,email,phone,rate,city,state").ilike("name","%"+term+"%").order("name").limit(40);
      if(active){setResults(data||[]);setSearchStatus(error?"Directory unavailable.":data.length===40?"First 40 matches. Refine your search.":"");}
    },250);
    return ()=>{active=false;clearTimeout(timer);};
  },[query]);
  const people=new Map();
  for(const r of assigned){
    if(!r.worker_id)continue;
    people.set(r.worker_id,{worker:{id:r.worker_id,name:r.worker_name,email:r.worker_email,phone:r.worker_phone},assignment:r,info:"Project · "+r.candidate_status});
  }
  const term=query.trim().toLowerCase();
  for(const worker of directory){
    if(!term || [worker.name,worker.email,worker.phone].some(value=>String(value||"").toLowerCase().includes(term))){
      people.set(worker.id,{worker,info:"Directory"});
    }
  }
  for(const worker of results)if(!people.has(worker.id))people.set(worker.id,{worker,info:[worker.city,worker.state].filter(Boolean).join(", ")||"Directory"});
  const options=[...people.values()].filter(({worker,assignment})=>!assignment || [worker.name,assignment.name_snapshot,worker.email].join(" ").toLowerCase().includes(query.trim().toLowerCase()));

  async function toggle(worker,assignment){
    if(rows.some(r=>r.id===worker.id)){remove(worker.id);return;}
    const row=candidate(worker,assignment,project);
    setLoading(true);
    try{
      const {data,error}=await supabase.from("workers")
        .select("id,name,email,phone,rate,date_of_birth,ssn_last4")
        .eq("id",worker.id).maybeSingle();
      const selected=data?{...candidate(data,assignment,project),...privateFields(data)}:row;
      setRows(old=>[...old,{...selected,project:null}]);
      setEditing(row.id);
      setNotice(error||!data?"Profile unavailable. Check the fields manually.":"");
    }catch{setNotice("Could not load the candidate. Please try again.");}
    finally{setLoading(false);}
  }
  function remove(id){
    setRows(old=>old.filter(r=>r.id!==id));setNotice("");
    if(editing===id)setEditing(null);
  }
  function toggleColumn(k){
    const on=visible.includes(k);
    const next=on?visible.filter(x=>x!==k):[...visible,k];
    setVisible(next);
    setNotice("");
  }
  async function copy(part){
    try{
      if(part==="subject")await navigator.clipboard.writeText(mail.subject);
      else{
        const html=part==="table"?body.table:body.html;
        const text=part==="table"?body.plain:body.text;
        if(!window.ClipboardItem||!navigator.clipboard?.write)throw Error();
        await navigator.clipboard.write([new ClipboardItem({"text/html":new Blob([html],{type:"text/html"}),"text/plain":new Blob([text],{type:"text/plain"})})]);
      }
      setNotice("Copied "+part+". Paste into Gmail.");
    }catch{setNotice("Clipboard unavailable. Select and copy the preview manually.");}
  }
  function gmail(){
    try{window.open(gmailUrl(mail),"_blank","noopener,noreferrer");setNotice("Paste the copied message in Gmail. Check recipients before sending.");}
    catch(e){setNotice(e.message);}
  }
  const current=rows.find(r=>r.id===editing);
  const field=(key,label,area=false)=>{
    const props={value:mail[key],onChange:e=>update(key,e.target.value)};
    return <label>{label}{area?<textarea rows={3} {...props}/>:<input {...props}/>}</label>;
  };
  return <dialog ref={dialog} className="sourcing" aria-label="Sourcing email" onCancel={e=>{e.preventDefault();dismiss();}}>
    <header><div><small>PROJECTS / {job?project:"All Candidates"}</small><h2>Sourcing email</h2></div><button onClick={dismiss} aria-label="Close draft"><X size={18}/></button></header>
    <div className="se-scroll">
      {!job && <section>
        <label>Project name<input required value={manualName} placeholder="e.g. Walmart - Avon" onChange={e=>{setManualName(e.target.value);setNotice("");}}/></label>
        <small>Used in the subject, message and table unless edited individually. No project or assignment will be created.</small>
      </section>}
      <section className="se-grid">
        <div>
          <h3>Candidates · {rows.length} selected</h3>
          <input type="search" aria-label="Find candidates" placeholder="Search all candidates by name" value={query} onChange={e=>{setQuery(e.target.value);setResults([]);setSearchStatus("");}}/>
          <div className="se-people">
            {options.map(({worker,assignment,info})=><label key={worker.id}><input type="checkbox" disabled={loading} checked={rows.some(r=>r.id===worker.id)} onChange={()=>toggle(worker,assignment)}/><span>{worker.name||assignment?.name_snapshot}<small>{info} · {worker.email||worker.phone}</small></span></label>)}
            {!options.length && <p>Type at least two letters to search the directory.</p>}
            {searchStatus && <small>{searchStatus}</small>}
          </div>
          <small>Selections and edits apply only to this draft.</small>
        </div>
        <div>
          <h3>Recipients</h3>
          <div className="se-row">{contacts.map(([name,address,key])=>{
            const list=mail[key].split(/[,;\s]+/).filter(Boolean);
            const on=list.some(a=>a.toLowerCase()===address);
            return <button key={address} aria-pressed={on} onClick={()=>update(key,(on?list.filter(a=>a.toLowerCase()!==address):[...list,address]).join(", "))}>{on?"✓ ":"+ "}{name} · {key.toUpperCase()}</button>;
          })}</div>
          {field("to","To")}
          <div className="se-pair">{field("cc","Cc")}{field("bcc","Bcc")}</div>
          {field("subject","Subject")}
        </div>
      </section>
      <section>
        <div className="se-pair">{field("before","Opening message",true)}{field("after","Closing message",true)}</div>
        <div className="se-pair"><label>Available from (optional)<input type="date" value={date} onChange={e=>{setDate(e.target.value);setNotice("");}}/></label>
        <label>Additional $/hr for simple rates (optional)<input inputMode="decimal" placeholder="e.g. 4.5" value={fee} onChange={e=>{setNotice("");if(/^(?:\d{1,3}(?:\.\d{0,2})?)?$/.test(e.target.value))setFee(e.target.value);}}/></label></div>
        <h3>Table columns</h3>
        <div className="se-row">{Object.entries(columns).map(([k,title])=><label key={k}><input type="checkbox" disabled={loading||k==="name"} checked={visible.includes(k)} onChange={()=>toggleColumn(k)}/>{title}</label>)}</div>
        {invalidLast && <p role="alert">Enter exactly four SSN digits or clear the field.</p>}
        {sensitive && <p className="se-warning">Personal information included. Verify all recipients before copying.</p>}
        {!!rows.length && <><h3>Edit candidate details</h3>
          <div className="se-row">{rows.map(r=><button key={r.id} aria-pressed={editing===r.id} onClick={()=>setEditing(r.id)}>{r.name||"Unnamed"}</button>)}</div>
          {current && <div className="se-fields">{keys.map(k=><label key={k}>{columns[k]}<input autoComplete="off" disabled={loading} value={current[k]} placeholder={k==="rate"?"$30 + 4.5/hr":k==="english"?"80%":"—"} onChange={e=>{
              const v=k==="last"?e.target.value.replace(/\D/g,"").slice(0,4):e.target.value;
              setRows(old=>old.map(r=>r.id===editing?{...r,[k]:v}:r));setNotice("");
            }}/></label>)}<button disabled={loading} onClick={()=>remove(current.id)}>Remove candidate</button></div>}
          {missing>0 && <p className="se-warning">{missing} of {rows.length} rows have blank fields. Review rates and any additional hourly fee before copying.</p>}
        </>}
      </section>
      <section><h3>Gmail preview</h3>{rows.length?<div className="se-preview" dangerouslySetInnerHTML={{__html:body.html}}/>:<p>Select candidates to preview the email.</p>}</section>
    </div>
    <footer><span role="status">{notice||(needsProject?"Enter a project name to continue.":"Copy the body, then open Gmail and paste. Nothing is sent automatically.")}</span>
      <button disabled={needsProject} onClick={()=>copy("subject")}>Copy subject</button>
      <button disabled={needsProject||!rows.length||loading||invalidLast} onClick={()=>copy("table")}>Copy table</button>
      <button className="se-primary" disabled={needsProject||!rows.length||loading||invalidLast} onClick={()=>copy("message")}><Copy size={15}/>Copy body + table</button>
      <button disabled={needsProject||!rows.length||loading||invalidLast} onClick={gmail}>Open Gmail <ExternalLink size={15}/></button>
    </footer>
  </dialog>;
}
