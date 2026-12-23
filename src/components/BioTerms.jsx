import React from "react";

export default function BioTerms({ bio, update, onBlur, inputStyle }) {
  const input = { className: "candidate-bio-input", style: inputStyle, onBlur };
  return <>
    {[["suggestedRate", "Rate", "0.01"], ["serviceFee", "Service Fee", "0"]].map(([key, label, min]) => (
      <label key={key} className="candidate-bio-field" style={{display:"grid", gap:6}}>
        <span>{label} ($/hour) *</span>
        <input {...input} type="number" required min={min} step="0.01" value={bio[key] ?? ""}
          onChange={event => update(key, event.target.value)} />
      </label>
    ))}
    <div className="candidate-bio-field" style={{display:"grid", gap:6}}>
      <label style={{display:"grid", gap:6}}>
        <span>Date Available *</span>
        <select {...input} value={bio.dateAvailable === "ASAP" ? "ASAP" : "date"}
          onChange={event => update("dateAvailable", event.target.value === "ASAP" ? "ASAP" : "")}>
          <option value="ASAP">ASAP</option>
          <option value="date">Specific date</option>
        </select>
      </label>
      {bio.dateAvailable !== "ASAP" && <input {...input} type="date" required aria-label="Availability date"
        value={bio.dateAvailable} onChange={event => update("dateAvailable", event.target.value)} />}
    </div>
  </>;
}
