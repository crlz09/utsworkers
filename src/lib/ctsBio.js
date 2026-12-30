import JSZip from "jszip";
import { profileRateForAssignment } from "./candidateCompensation.js";

export const CTS_BIO_TRAVEL_OPTIONS = ["Local", "Traveler"];

const cleanLines = (value) => String(value || "")
  .split(/\r?\n|\s*;\s*/)
  .map((item) => item.trim().replace(/^[•*-]\s*/, ""))
  .filter(Boolean);

const experienceDistribution = (worker) => {
  const values = [
    Number(worker.commercial_experience_years || 0),
    Number(worker.industrial_experience_years || 0),
    Number(worker.residential_experience_years || 0),
  ];
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!total) return [0, 0, 0];
  // Allocate rounding remainders without inventing experience in another trade.
  const shares = values.map(value => 100 * value / total);
  const result = shares.map(Math.floor);
  const order = [0, 1, 2].sort((a, b) => (shares[b] - result[b]) - (shares[a] - result[a]));
  const remainder = 100 - result.reduce((a, b) => a + b);
  for (const i of order.slice(0, remainder)) result[i]++;
  return result;
};

export const BIO_FIELDS = [
  ["name", "Name"], ["location", "Location"], ["trade", "Trade"], ["level", "Level"],
  ["languages", "Language(s)"], ["englishLevel", "English Level (%)", "number", 100, 1],
  ["dob", "DOB", "date"],
  ["totalExperience", "Total experience in trade (years)", "number"],
  ["experienceMonths", "Additional months (0–11)", "number", 11],
  ["commercialExperience", "Commercial experience (%)", "number", 100],
  ["industrialExperience", "Industrial experience (%)", "number", 100],
  ["residentialExperience", "Residential experience (%)", "number", 100],
];

function projectTitle(project) {
  return [project.project_name, project.project_location].filter(Boolean).join(", ");
}

function projectDetails(project) {
  return [projectTitle(project), project.duration || project.project_duration,
    project.description || project.project_description]
    .filter(Boolean).map(value => String(value).replace(/\s+/g, " ").trim()).join(" — ");
}

// Older forms stored fees with currency and units in a single text field.
function hourlyFee(value) {
  const raw = String(value ?? "").trim();
  const match = raw.match(/^\$?\s*(\d+(?:\.\d{1,2})?)\s*(?:\/\s*(?:hr|hour)|per hour)?(?:\s*service fee)?$/i);
  return match?.[1] ?? "";
}

export function createInitialCtsBio(worker) {
  const months = Math.round(Number(worker.total_experience_years || 0) * 12);
  const [commercialExperience, industrialExperience, residentialExperience] = experienceDistribution(worker);
  const projects = [...(worker.worker_projects || [])]
    .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
    .map(projectDetails)
    .filter(Boolean);
  const certifications = worker.worker_certifications
    ?.map((item) => item.certifications?.name)
    .filter(Boolean) || [];
  const languages = worker.worker_languages
    ?.map((item) => item.proficiency_percent
      ? `${item.language_name} ${item.proficiency_percent}%`
      : item.language_name)
    .filter(Boolean) || [];
  return {
    name: worker.name || "",
    phone: worker.phone || "",
    email: worker.email || "",
    location: [worker.city, worker.state].filter(Boolean).join(", ") || worker.locations?.name || "",
    trade: worker.trades?.name || "",
    suggestedRate: profileRateForAssignment(worker.rate),
    localTraveler: "",
    level: worker.trade_level || "",
    dob: worker.date_of_birth?.slice(0, 10) || "",
    dateAvailable: "ASAP",
    observations: "",
    englishLevel: "",
    serviceFee: "",
    totalExperience: worker.total_experience_years == null ? "" : String(Math.floor(months / 12)),
    experienceMonths: String(months % 12),
    commercialExperience: String(commercialExperience),
    industrialExperience: String(industrialExperience),
    residentialExperience: String(residentialExperience),
    projects: projects.join("\n"),
    strengths: cleanLines(worker.strengths).join("\n"),
    certifications: certifications.join("\n"),
    languages: languages.join(", "),
    notes: "",
  };
}

export function editableCtsBio(worker, saved) {
  const initial = createInitialCtsBio(worker);
  const bio = { ...initial, ...saved };
  bio.dateAvailable ||= "ASAP";
  // Older Bios kept the percentage inline. Avoid printing two conflicting levels.
  const inline = bio.languages?.match(/\b(?:English|Inglés|Ingles)\s+(\d+)\s*%/i);
  const profile = worker.worker_languages?.find(item => /^(English|Inglés|Ingles)$/i.test(item.language_name?.trim()));
  const level = Number(inline?.[1] ?? profile?.proficiency_percent);
  if (!bio.englishLevel && Number.isInteger(level) && level >= 1 && level <= 100)
    bio.englishLevel = String(level);
  if (inline) bio.languages = bio.languages.replace(inline[0], inline[0].split(/\s/)[0]);
  bio.serviceFee = hourlyFee(bio.serviceFee);
  if (saved?.projects && saved.templateVersion !== 3) {
    const previous = [...(worker.worker_projects || [])]
      .sort((a,b) => (a.sort_order || 0) - (b.sort_order || 0))
      .map(projectTitle).filter(Boolean).join("\n");
    if (saved.projects === previous) bio.projects = initial.projects;
  }
  if (saved?.certifications && !saved.templateVersion && !saved.certifications.includes("\n")) {
    const original = initial.certifications;
    if (original.replaceAll("\n", ", ") === saved.certifications) bio.certifications = original;
  }
  if (saved && saved.experienceMonths == null && Number(saved.totalExperience) % 1) {
    const months = Math.round(Number(saved.totalExperience) * 12);
    bio.totalExperience = String(Math.floor(months / 12));
    bio.experienceMonths = String(months % 12);
  }
  return bio;
}

export function validateCtsBio(bio) {
  if (!bio?.name?.trim()) return "Candidate name is required.";
  for (const [field, label, type, max, min = 0] of BIO_FIELDS) {
    const value = String(bio[field] ?? "").trim();
    if (field === "englishLevel" && !/^(?:[1-9]\d?|100)$/.test(value))
      return "Enter English Level as a whole percentage from 1 to 100.";
    if (!value) return "Complete " + label + ".";
    if (type === "number" && (!Number.isInteger(Number(value)) || Number(value) < min || Number(value) > max))
      return "Check " + label + ".";
    if (type === "date" && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value))
      return "Check " + label + ".";
  }
  if (!hourlyFee(bio.serviceFee) || !Number.isFinite(Number(hourlyFee(bio.serviceFee)))) return "Enter a service fee of zero or more, with up to two decimals.";
  const date = bio.dateAvailable;
  if (date !== "ASAP" && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date))
    return "Select ASAP or a valid availability date.";
  const rate = profileRateForAssignment(bio.suggestedRate);
  if (!rate || !Number.isFinite(Number(rate))) {
    return "Enter a suggested hourly rate greater than zero, with up to two decimals.";
  }
  if (!CTS_BIO_TRAVEL_OPTIONS.includes(bio.localTraveler)) return "Select Local or Traveler.";
  const total = [bio.commercialExperience, bio.industrialExperience, bio.residentialExperience]
    .reduce((sum, value) => sum + Number(value || 0), 0);
  return total === 100 ? "" : `Experience distribution must total 100%. Current total: ${total}%.`;
}

export const sanitizeBioFileName = (name) => `${String(name || "Candidate")
  .trim()
  .replace(/[^a-zA-Z0-9_-]+/g, "_")}_CTS_BIO.docx`;

const xmlText = value => String(value ?? "").trim()
  .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
  .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const usDate = value => String(value || "").replace(/^(\d{4})-(\d\d)-(\d\d)$/, "$2/$3/$1");
const valueRun = value => '<w:r><w:rPr><w:rFonts w:ascii="Aptos" w:hAnsi="Aptos"/></w:rPr><w:t xml:space="preserve">' +
  value + '</w:t></w:r>';

// Preserve the CTS package including its image relationships, page setup,
// embedded fonts, list definitions and paragraph formatting.
function fillServiceForm(xml, bio) {
  const paragraphs = xml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g);
  if (paragraphs?.length !== 36 || !paragraphs[14].includes("Project(s) History") || !paragraphs[34].includes("Date Available"))
    throw new Error("Unexpected CTS Service Bio template. Check the original file.");
  const fields = new Map([
    [2,bio.name],[3,bio.location],[4,[bio.trade,bio.level].filter(Boolean).join(" – ")],
    [5,bio.languages],[6,usDate(bio.dob)],
    [32,`$${Number(profileRateForAssignment(bio.suggestedRate)).toFixed(2)}/hr + $${Number(hourlyFee(bio.serviceFee)).toFixed(2)}/hr service fee`],
    [34,usDate(bio.dateAvailable)],
  ]);
  const lists = new Map([[15,String(bio.projects || "").split(/\r?\n/).map(line => line.trim().replace(/^[•*-]\s*/, "")).filter(Boolean)], [21,cleanLines(bio.strengths)], [27,cleanLines(bio.certifications)]]);
  const percentages = [bio.commercialExperience,bio.industrialExperience,bio.residentialExperience];
  let index = 0;
  return xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, paragraph => {
    const i = index++;
    // Keep a heading with its first item and the two closing fields together.
    if ([14,20,26,32,33].includes(i)) paragraph = paragraph.replace("<w:pPr>", "<w:pPr><w:keepNext/>");
    if (fields.has(i)) {
      const space = i === 2 || i === 4 ? "" : " ";
      const filled = paragraph.replace("</w:p>", () => valueRun(space + xmlText(fields.get(i))) + "</w:p>");
      if (i !== 5 && i !== 34) return filled;
      const observations = String(bio.observations ?? "").trim();
      if (i === 34 && !observations) return filled;
      const extra = paragraph.replace(/ w14:(paraId|textId)="[^"]*"/g, "");
      if (i === 5) return filled + extra.replace("Language(s):", "English Level:")
        .replace("</w:p>", () => valueRun(" " + Number(bio.englishLevel) + "%") + "</w:p>");
      const lines = observations.split(/\r\n?|\n/).map(line => valueRun(xmlText(line))).join("<w:r><w:br/></w:r>");
      return filled + extra.replace("Date Available:", "Observations:")
        .replace('<w:spacing w:after="0"/>', '<w:spacing w:before="160" w:after="0"/>')
        .replace("</w:p>", () => "<w:r><w:br/></w:r>" + lines + "</w:p>");
    }
    if (i === 8) return paragraph
      .replace("   Years", () => "  " + xmlText(bio.totalExperience) + " Years")
      .replace("     Months", () => "    " + xmlText(bio.experienceMonths) + " Months");
    if (i >= 10 && i <= 12) return paragraph.replace(/:\s+%/, () => ":  " + xmlText(percentages[i-10]) + "%");
    for (const [start,items] of lists) {
      if (i < start || i > start + 3) continue;
      // Keep short bullets intact. Long descriptions can flow onto another page.
      const bullet = (p,item) => (item?.length < 340 ? p.replace("<w:pPr>", "<w:pPr><w:keepLines/>") : p).replace("<w:t> </w:t>", () => "<w:t>" + (xmlText(item) || " ") + "</w:t>");
      const line = bullet(paragraph,items[i-start]);
      if (i !== start+3) return line;
      // Longer histories continue as Word list items, never clipped.
      const extra = paragraph.replace(/ w14:(paraId|textId)="[^"]*"/g,"");
      return line + items.slice(4).map(item => bullet(extra,item)).join("");
    }
    return paragraph;
  });
}

export async function buildCtsBioBlob(bio, templateBytes) {
  const error = validateCtsBio(bio);
  if (error) throw new Error(error);
  if (!templateBytes) {
    const response = await fetch(new URL("../assets/cts-service-bios.docx", import.meta.url));
    if (!response.ok) throw new Error("Could not load the CTS Service Bio template.");
    templateBytes = await response.arrayBuffer();
  }
  const zip = await JSZip.loadAsync(templateBytes);
  const xml = await zip.file("word/document.xml").async("string");
  zip.file("word/document.xml",fillServiceForm(xml,bio));
  return zip.generateAsync({type:"blob",compression:"DEFLATE",mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
}
