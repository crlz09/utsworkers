import {perDiemValue,profileRateForAssignment} from "./candidateCompensation.js";

export function ownedPlacement(row) {
  return row.candidate_status === "placed" && row.hiring_mode === "owned";
}

export function placementTerms(row) {
  const rate = profileRateForAssignment(row.rate_snapshot);
  const diem = perDiemValue(row.per_diem_snapshot);
  return {
    rate: rate ? "$" + Number(rate).toFixed(2) + "/hr" : "—",
    perDiem: diem === "NO" ? null : diem,
  };
}

export function candidateTerms(worker, placements) {
  const owned = placements.filter(ownedPlacement);
  if (!owned.length) return {rate:worker?.rate || "—",perDiem:worker?.per_diem || "—"};
  const terms = owned.map(placementTerms);
  const common = key => terms.every(t=>t[key]===terms[0][key]) ? terms[0][key] || "—" : "See placements";
  return {rate:common("rate"),perDiem:common("perDiem")};
}
