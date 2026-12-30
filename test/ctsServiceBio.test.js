import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import { buildCtsBioBlob, editableCtsBio, validateCtsBio } from "../src/lib/ctsBio.js";

const source = await readFile(new URL("../src/assets/cts-service-bios.docx", import.meta.url));
const worker = {
  name: "A & B <Example>", date_of_birth: "1995-03-01", available_from: "2027-01-03",
  city: "Indianapolis", state: "IN", trades: { name: "Electrician" }, rate: "$31/hr",
  worker_languages: [{ language_name: "Spanish" }], total_experience_years: 4.5,
  commercial_experience_years: 3, industrial_experience_years: 1, residential_experience_years: 1,
  worker_certifications: ["OSHA 30","First Aid"].map(name => ({certifications:{name}})),
};
const bio = { ...editableCtsBio(worker), level:"Journeyman", englishLevel:"75", serviceFee:"$4/hr", localTraveler:"Local",
  projects:"One\nTwo\nThree\nFour\nFive & Six", strengths:"Wiring\nTesting", notes:"Private note" };

test("preserve the CTS Word package and fill every section, including long lists", async () => {
  const template = await JSZip.loadAsync(source);
  const zip = await JSZip.loadAsync(await (await buildCtsBioBlob(bio, source)).arrayBuffer());
  for (const [path, file] of Object.entries(template.files)) {
    if (!file.dir && path !== "word/document.xml")
      assert.deepEqual(await zip.file(path).async("nodebuffer"),await file.async("nodebuffer"),path);
  }
  const xml = await zip.file("word/document.xml").async("string");
  const plain = xml.replace(/<[^>]+>/g,"").replace(/\s+/g," ");
  for (const value of ["A &amp; B &lt;Example&gt;", "Indianapolis, IN", "Electrician – Journeyman",
    "Spanish", "03/01/1995","4 Years 6 Months","Commercial Experience: 60%","Industrial Experience: 20%",
    "Residential Experience: 20%","Five &amp; Six","Wiring","Testing","OSHA 30","First Aid",
    "$31.00/hr + $4.00/hr service fee","ASAP"]) assert.ok(plain.includes(value),value);
  assert.doesNotMatch(plain,/Private note|CANDIDATE BIO|Local|undefined/);
  assert.equal(xml.match(/<w:numId w:val="14"/g).length,5);
});
test("upgrade saved years and legacy certifications without losing edited data",()=>{
  const migrated=editableCtsBio(worker,{totalExperience:"3.25",trade:"Edited",certifications:"OSHA 30, First Aid"});
  assert.deepEqual([migrated.totalExperience,migrated.experienceMonths,migrated.trade,migrated.certifications],
    ["3","3","Edited","OSHA 30\nFirst Aid"]);
});
test("reject invalid experience, dates and missing fee",()=>{
  assert.equal(validateCtsBio(bio),"");
  for(const change of [{experienceMonths:12},{dob:"2023-02-29"},{serviceFee:""},{commercialExperience:110,industrialExperience:-30}])
    assert.ok(validateCtsBio({...bio,...change}));
});

test("new Bios default to ASAP, saved dates and hourly fees round-trip", async () => {
  assert.equal(editableCtsBio(worker).dateAvailable, "ASAP");
  const saved=editableCtsBio(worker,{...bio,serviceFee:"$5.25/hr service fee",dateAvailable:"2027-04-17"});
  assert.equal(saved.serviceFee,"5.25");
  assert.equal(saved.suggestedRate,"31");
  const zip=await JSZip.loadAsync(await (await buildCtsBioBlob(saved,source)).arrayBuffer());
  const xml=await zip.file("word/document.xml").async("string");
  assert.ok(xml.includes("04/17/2027") && xml.includes("$31.00/hr + $5.25/hr service fee"));
  for (const value of ["-1","2.345","1e2"]) assert.ok(validateCtsBio({...bio,serviceFee:value}));
  assert.equal(validateCtsBio({...bio,serviceFee:0}),"");
});

test("large profiles keep every project, strength and certification in order",async()=>{
  const items=Array.from({length:80},(_,i)=>String(i+1).padStart(3,"0"));
  const worker_projects=items.map((n,i)=>({project_name:"Site "+n,project_location:"IN",duration:"2 months",description:"Install; test "+n,sort_order:i}));
  const profile={...worker,worker_projects:[...worker_projects].reverse()};
  const legacy=worker_projects.map(p=>p.project_name+", IN").join("\n");
  const upgraded=editableCtsBio(profile,{projects:legacy,templateVersion:2});
  assert.equal(editableCtsBio(profile,{projects:"Reviewed history"}).projects,"Reviewed history");
  const data={...bio,projects:upgraded.projects,strengths:items.map(n=>"Skill "+n).join("\n"),
    certifications:items.map(n=>"Certificate "+n).join("\n")};
  const zip=await JSZip.loadAsync(await (await buildCtsBioBlob(data,source)).arrayBuffer());
  const xml=await zip.file("word/document.xml").async("string");
  let last=0;
  for (const list of [data.projects,data.strengths,data.certifications]) {
    for (const item of list.split("\n")) {
      const position=xml.indexOf(item);
      assert.ok(position>last,item);
      last=position;
    }
  }
  assert.ok(xml.indexOf("ASAP")>last);
});

test("English is a whole percentage and public observations follow availability", async () => {
  for (const englishLevel of ["",0,-1,101,7.5,"1e1"]) assert.match(validateCtsBio({...bio,englishLevel}), /English Level/);
  for (const englishLevel of [1,100]) assert.equal(validateCtsBio({...bio,englishLevel}),"");
  const profile = {...worker,worker_languages:[{language_name:"English", proficiency_percent:65}]};
  assert.equal(editableCtsBio(profile).englishLevel,"65");
  const saved = editableCtsBio(profile,{...bio,languages:"Spanish, English 65%",observations:"Ready & available\nBring <tools>"});
  assert.equal(saved.englishLevel,"75");
  const zip = await JSZip.loadAsync(await (await buildCtsBioBlob(saved,source)).arrayBuffer());
  const xml = await zip.file("word/document.xml").async("string");
  const plain = xml.replace(/<[^>]+>/g,"");
  assert.match(plain,/Spanish, English.*English Level: 75%.*DOB:.*Date Available: ASAP.*Observations:Ready &amp; availableBring &lt;tools&gt;/);
  assert.doesNotMatch(plain,/65%|Private note/);
  assert.match(xml,/Ready &amp; available.*<w:br\/>.*Bring &lt;tools&gt;/);
});
