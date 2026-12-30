import SourcingEmail from "../components/SourcingEmail";
import "./ProjectsTablet.css";
import CandidateCompensationEditor, { CandidateCompensationInputs } from "../components/CandidateCompensationEditor";
import { candidateCompensationPayload, profileRateForAssignment, perDiemValue } from "../lib/candidateCompensation";
import useHiringModeDialog from "../components/useHiringModeDialog";
import { hiringTerms, placementModePayload } from "../lib/hiringModes";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from "lucide-react";
import UtsClientTopBar from "../components/UtsClientTopBar";
import GoToTopButton from "../components/GoToTopButton";
import { supabase } from "../lib/supabase";
import { getSearchableDateValues, matchesSearchQuery } from "../lib/search";

const EMPTY_JOB_FORM = {
  qty: 1,
  level_type: "",
  city: "",
  state: "",
  start_text: "",
  details: "",
  language_requirement: "",
  bd_rep: "",
  client_name: "CTS",
  status: "open",
  priority: "normal",
};

const CANDIDATE_STATUS_OPTIONS = [
  "sourced",
  "placed",
  "rejected",
  "on_hold",
];

function PageStyles() {
  return (
    <style>{`
      * { box-sizing: border-box; }

      html,
      body {
        margin: 0;
        width: 100%;
        overflow-x: hidden;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        background: #eef4ff;
        color: #0f172a;
      }

      #root {
        width: 100%;
        overflow-x: hidden;
      }

      input, select, textarea, button { font: inherit; }

      .uts-topbar {
        position: sticky !important;
        top: 0 !important;
        z-index: 60 !important;
      }

      .spin { animation: spin 1s linear infinite; }
      @keyframes spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }

      .jobs-test-shell {
        width: min(1480px, calc(100% - 48px));
        max-width: 1480px;
        margin: 0 auto;
        padding: 24px 0;
        display: grid;
        gap: 20px;
      }

      .glass-card {
        min-width: 0;
        background: rgba(255,255,255,0.88);
        backdrop-filter: blur(10px);
        border: 1px solid #dbeafe;
        border-radius: 28px;
        box-shadow: 0 18px 44px rgba(15, 23, 42, 0.08);
      }

      .hero-card,
      .dashboard-card {
        padding: 22px 24px;
      }

      .hero-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        flex-wrap: wrap;
      }

      .hero-title {
        margin: 0;
        font-size: clamp(28px, 3.4vw, 40px);
        line-height: 1.08;
        font-weight: 700;
        letter-spacing: -0.03em;
      }

      .btn {
        border: none;
        border-radius: 14px;
        padding: 12px 16px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        transition: 0.18s ease;
        text-decoration: none;
      }

      .btn.dark { background: #0f172a; color: #ffffff; }
      .btn.white { background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; }
      .btn:hover:not(:disabled) { transform: translateY(-1px); }
      .btn:disabled { opacity: 0.6; cursor: not-allowed; }

      .dashboard-layout {
        display: grid;
        grid-template-columns: 320px minmax(0, 1fr);
        gap: 18px;
        align-items: start;
      }

      .side-nav {
        display: grid;
        gap: 18px;
        padding: 20px;
        align-self: start;
        overflow: visible;
      }

      .side-section {
        display: grid;
        gap: 10px;
      }

      .side-section-title {
        font-size: 11px;
        color: #64748b;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.1em;
      }

      .side-nav-btn {
        width: 100%;
        min-width: 0;
        border: 1px solid #dbeafe;
        border-radius: 14px;
        background: #ffffff;
        color: #0f172a;
        padding: 10px 12px;
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 12px;
        align-items: center;
        text-align: left;
        cursor: pointer;
        transition: 0.18s ease;
      }

      .side-nav-btn:hover,
      .side-nav-btn.active {
        border-color: #0f172a;
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.12);
        transform: translateY(-1px);
      }

      .side-nav-btn.active {
        background: #0f172a;
        color: #ffffff;
      }

      .side-nav-label {
        display: block;
        min-width: 0;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 13px;
        font-weight: 500;
      }

      .job-nav-btn .side-nav-label {
        font-size: 13px;
        line-height: 1.25;
        letter-spacing: -0.01em;
        font-weight: 700;
      }

      .side-nav-meta {
        display: block;
        min-width: 0;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        margin-top: 4px;
        color: #64748b;
        font-size: 11px;
        font-weight: 400;
      }

      .side-nav-btn.active .side-nav-meta { color: rgba(255,255,255,0.72); }

      .count-badge {
        min-width: 34px;
        justify-content: center;
        display: inline-flex;
        align-items: center;
        border-radius: 999px;
        padding: 5px 10px;
        background: #eff6ff;
        color: #1e3a8a;
        font-size: 11px;
        font-weight: 500;
        line-height: 1;
      }

      .side-nav-btn.active .count-badge {
        background: rgba(255,255,255,0.15);
        color: #ffffff;
      }

      .view-panel {
        min-height: 760px;
        padding: 24px;
      }

      .view-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
        flex-wrap: wrap;
      }

      .view-title {
        margin: 0;
        font-size: clamp(22px, 2.4vw, 30px);
        font-weight: 700;
        letter-spacing: -0.025em;
      }

      .view-subtitle {
        margin: 8px 0 0 0;
        color: #64748b;
        font-size: 14px;
        line-height: 1.6;
      }

      .toolbar-row {
        margin-top: 18px;
        display: grid;
        grid-template-columns: minmax(220px, 1fr) minmax(180px, auto);
        gap: 12px;
        align-items: center;
      }

      .toolbar-row.with-filter {
        grid-template-columns: minmax(220px, 1fr) minmax(145px, 190px) minmax(120px, auto);
      }

      .toolbar-row.search-only { grid-template-columns: minmax(220px, 1fr); }

      .master-metrics { margin-top: 14px; display: grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap: 10px; }
      .master-metric { min-width: 0; border: 1px solid #dbe4f0; border-radius: 15px; background: #fff; padding: 13px 14px; text-align: left; color: #0f172a; cursor: pointer; display: grid; gap: 5px; transition: border-color .18s ease, box-shadow .18s ease, transform .18s ease; }
      .master-metric:hover { border-color: #93b4ef; box-shadow: 0 8px 22px rgba(37,99,235,.08); transform: translateY(-1px); }
      .master-metric.active { border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37,99,235,.11); background: #f8fbff; }
      .master-metric-label { color: #64748b; font-size: 11px; line-height: 1.25; font-weight: 800; text-transform: uppercase; letter-spacing: .055em; }
      .master-metric-value { font-size: 24px; line-height: 1; font-weight: 800; }
      .master-metric.paid .master-metric-value { color: #15803d; }
      .master-metric.pending .master-metric-value { color: #b45309; }

      .input,
      .select {
        width: 100%;
        border: 1px solid #cbd5e1;
        border-radius: 14px;
        background: #ffffff;
        color: #0f172a;
        padding: 12px 14px;
        outline: none;
        min-height: 48px;
      }

      .input:focus,
      .select:focus {
        border-color: #0f172a;
        box-shadow: 0 0 0 4px rgba(15, 23, 42, 0.08);
      }

      .modal-backdrop {
        position: fixed;
        inset: 0;
        z-index: 100;
        background: rgba(15, 23, 42, 0.42);
        display: grid;
        place-items: center;
        padding: 20px;
      }

      .modal-card {
        width: min(760px, 100%);
        max-height: min(760px, calc(100vh - 40px));
        overflow: auto;
        background: #ffffff;
        border: 1px solid #dbeafe;
        border-radius: 24px;
        box-shadow: 0 24px 70px rgba(15, 23, 42, 0.22);
        padding: 22px;
      }

      .form-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
      }

      .form-field {
        display: grid;
        gap: 6px;
      }

      .form-label {
        color: #64748b;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }

      .candidate-actions {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .add-candidate-modal {
        width: min(760px, 100%);
        height: min(720px, calc(100vh - 40px));
        max-height: min(720px, calc(100vh - 40px));
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }

      .add-candidate-scroll {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        padding: 0 4px 4px 0;
      }

      .add-candidate-search {
        position: sticky;
        top: 0;
        z-index: 2;
        background: linear-gradient(180deg, #ffffff 0%, rgba(255, 255, 255, 0.98) 78%, rgba(255, 255, 255, 0) 100%);
        padding: 18px 0 14px;
      }

      .search-box {
        width: 100%;
        min-height: 56px;
        border: 1px solid #cbd5e1;
        border-radius: 18px;
        background: #ffffff;
        color: #0f172a;
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 0 16px;
        box-shadow: 0 10px 28px rgba(15, 23, 42, 0.06);
      }

      .search-box svg {
        color: #64748b;
        flex: 0 0 auto;
      }

      .search-box input {
        width: 100%;
        min-width: 0;
        border: 0;
        outline: 0;
        background: transparent;
        color: #0f172a;
        font-size: 15px;
      }

      .search-box input::placeholder {
        color: #94a3b8;
      }

      .worker-results {
        display: grid;
        gap: 10px;
      }

      .worker-result-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        border: 1px solid #dbeafe;
        border-radius: 16px;
        background: #ffffff;
        padding: 12px 14px;
      }

      .worker-result-info {
        flex: 1 1 200px;
        min-width: 0;
      }

      .worker-result-name {
        color: #0f172a;
        font-size: 14px;
        font-weight: 700;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .worker-result-meta {
        color: #64748b;
        font-size: 12px;
        line-height: 1.45;
        margin-top: 3px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .mini-action-btn {
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #0f172a;
        border-radius: 12px;
        padding: 8px 10px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .mini-action-btn.danger {
        border-color: #fecaca;
        color: #b91c1c;
      }

      .mini-action-btn.success {
        border-color: #bbf7d0;
        background: #f0fdf4;
        color: #15803d;
      }

      .mini-action-btn.warning {
        border-color: #fde68a;
        background: #fffbeb;
        color: #b45309;
      }

      .table-scroll {
        width: 100%;
        overflow-x: auto;
        overflow-y: visible;
        margin-top: 18px;
        border: 1px solid #dbeafe;
        border-radius: 18px;
        background: #ffffff;
      }

      table {
        width: 100%;
        border-collapse: collapse;
        min-width: 820px;
      }

      th,
      td {
        padding: 15px 16px;
        text-align: left;
        border-bottom: 1px solid #eef2f7;
        vertical-align: middle;
      }

      th {
        background: #f8fbff;
        color: #334155;
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        font-weight: 700;
      }

      .sortable-header-button {
        width: 100%;
        border: 0;
        padding: 0;
        background: transparent;
        color: inherit;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        text-align: left;
        text-transform: inherit;
        letter-spacing: inherit;
        font: inherit;
      }

      .sortable-header-button:hover { color: #1d4ed8; }
      .sortable-header-button svg { flex: 0 0 auto; }
      .sortable-header-label { min-width: 0; white-space: normal; }

      tbody tr {
        transition: background-color 0.16s ease;
      }

      tbody tr:nth-child(even) {
        background: #fbfdff;
      }

      tbody tr:hover {
        background: #f8fbff;
      }

      tr:last-child td { border-bottom: none; }

      .candidate-name {
        font-size: 14px;
        font-weight: 700;
        color: #0f172a;
        letter-spacing: -0.01em;
        line-height: 1.35;
        white-space: normal;
        overflow-wrap: anywhere;
        word-break: normal;
      }

      .candidate-contact {
        margin-top: 9px;
        display: grid;
        gap: 5px;
        color: #64748b;
        font-size: 12px;
        line-height: 1.4;
        font-weight: 400;
      }

      .candidate-contact-line { display: block; overflow-wrap: anywhere; }
      .cts-candidate-table { table-layout: fixed; min-width: 1160px; }
      .cts-candidate-table th,
      .cts-candidate-table td { padding: 18px 14px; }
      .cts-candidate-table td { line-height: 1.45; }
      .cts-candidate-table .select { min-width: 108px; }
      .cts-candidate-table th:nth-child(7) .sortable-header-button { max-width: 94px; align-items: flex-start; }
      .placement-fee-cell { overflow-wrap: anywhere; }
      .placement-fee-invoice { margin-top: 7px; display: grid; gap: 1px; line-height: 1.3; }
      .placement-fee-invoice-number { color: #64748b; }
      .candidate-modified-date { color: #475569; font-weight: 600; white-space: nowrap; }
      .candidate-modified-time { margin-top: 3px; color: #94a3b8; white-space: nowrap; }

      .profile-action-cell {
        text-align: center;
        vertical-align: middle;
      }

      .profile-action-btn {
        width: 38px;
        height: 38px;
        padding: 0;
        border-radius: 12px;
      }

      .status-pill {
        display: inline-flex;
        align-items: center;
        border-radius: 999px;
        padding: 6px 10px;
        font-size: 11px;
        font-weight: 500;
        border: 1px solid #bfdbfe;
        background: #eff6ff;
        color: #1e3a8a;
        white-space: nowrap;
      }

      .status-pill.placed { border-color: #bbf7d0; background: #ecfdf3; color: #15803d; }
      .status-pill.sourced { border-color: #bfdbfe; background: #dbeafe; color: #1e40af; }
      .status-pill.other { border-color: #e2e8f0; background: #f8fafc; color: #475569; }

      .view-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
        flex-wrap: wrap;
      }

      .print-select-value,
      .print-candidates-report {
        display: none;
      }

      .table-project-name {
        border: none;
        background: transparent;
        color: #1d4ed8;
        font-size: 13px;
        font-weight: 700;
        padding: 0;
        cursor: pointer;
        text-align: left;
      }

      .table-muted {
        color: #64748b;
        font-size: 13px;
        font-weight: 400;
      }

      .table-muted-xs {
        color: #94a3b8;
        font-size: 12px;
        font-weight: 400;
      }

      .jobs-submenu {
        display: grid;
        gap: 8px;
        padding-left: 16px;
        border-left: 1px solid #dbeafe;
      }

      .accordion-symbol {
        display: inline-flex;
        width: 16px;
        justify-content: center;
        color: #64748b;
        font-weight: 500;
      }

      .side-nav-btn.active .accordion-symbol {
        color: rgba(255,255,255,0.78);
      }

      .job-detail-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        flex-wrap: wrap;
      }

      .job-detail-toggle {
        border: 1px solid #dbeafe;
        border-radius: 14px;
        background: #ffffff;
        color: #0f172a;
        padding: 10px 12px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }

      .job-detail-grid {
        margin-top: 12px;
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 12px;
      }

      .detail-box {
        border: 1px solid #dbeafe;
        border-radius: 16px;
        background: #f8fbff;
        padding: 14px;
      }

      .detail-label {
        font-size: 11px;
        color: #64748b;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }

      .detail-value {
        margin-top: 6px;
        color: #475569;
        font-size: 13px;
        font-weight: 400;
      }

      .job-title-wrap {
        min-width: 0;
        display: inline-flex;
        align-items: center;
        gap: 10px;
      }

      .job-title-wrap .view-title {
        min-width: 0;
        overflow-wrap: anywhere;
      }

      .job-detail-actions {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }

      .icon-danger-btn {
        width: 38px;
        height: 38px;
        padding: 0;
        border: 1px solid #fecaca;
        border-radius: 12px;
        background: #fff5f5;
        color: #b91c1c;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: 0.18s ease;
      }

      .icon-danger-btn:hover:not(:disabled) {
        background: #fee2e2;
        transform: translateY(-1px);
      }

      .icon-danger-btn:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }

      .detail-box-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }

      .detail-edit-btn {
        border: none;
        border-radius: 999px;
        background: #eff6ff;
        color: #1e3a8a;
        padding: 5px 8px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }

      .detail-edit-btn:hover:not(:disabled) {
        background: #dbeafe;
      }

      .detail-edit-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin-top: 10px;
      }

      .detail-edit-control {
        margin-top: 8px;
        min-height: 38px;
        padding: 8px 10px;
        font-size: 13px;
        border-radius: 12px;
      }

      .detail-textarea {
        min-height: 92px;
        resize: vertical;
        line-height: 1.5;
      }

      .empty-state {
        margin-top: 18px;
        border: 1px dashed #bfdbfe;
        border-radius: 18px;
        background: #f8fbff;
        padding: 26px;
        color: #475569;
        text-align: center;
        font-weight: 700;
      }

      @media print {
        @page {
          size: letter portrait;
          margin: 0.45in;
        }

        html, body, #root {
          width: auto !important;
          min-width: 0 !important;
          overflow: visible !important;
          background: #ffffff !important;
        }

        body * {
          visibility: hidden !important;
          box-shadow: none !important;
          text-shadow: none !important;
        }

        .print-candidates-report,
        .print-candidates-report * {
          visibility: visible !important;
        }

        .print-candidates-report {
          display: block !important;
          position: absolute;
          inset: 0 auto auto 0;
          width: 100% !important;
          padding: 0 !important;
          color: #0f172a !important;
          font-size: 11px !important;
          line-height: 1.35 !important;
        }

        .print-report-head {
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: 14px;
          padding-bottom: 12px;
          margin-bottom: 12px;
          border-bottom: 2px solid #0f172a;
        }

        .print-report-title {
          margin: 0;
          font-size: 20px;
          letter-spacing: -0.02em;
        }

        .print-report-meta {
          color: #475569 !important;
          font-size: 10px;
          text-align: right;
        }

        .print-candidates-table {
          width: 100% !important;
          border-collapse: collapse !important;
          table-layout: fixed !important;
        }

        .print-candidates-table th,
        .print-candidates-table td {
          border: 1px solid #cbd5e1 !important;
          padding: 7px 8px !important;
          vertical-align: top !important;
          color: #0f172a !important;
          background: #ffffff !important;
          word-break: break-word !important;
        }

        .print-candidates-table th {
          background: #f1f5f9 !important;
          font-size: 10px !important;
          text-transform: uppercase !important;
          letter-spacing: 0.08em !important;
          font-weight: 800 !important;
        }

        .print-candidates-table td {
          font-size: 11px !important;
        }

        .print-main-text {
          font-weight: 800 !important;
        }

        .print-muted-text {
          margin-top: 2px;
          color: #64748b !important;
          font-size: 10px !important;
        }

        .print-status {
          display: inline-block !important;
          border: 1px solid #cbd5e1 !important;
          border-radius: 999px !important;
          padding: 3px 8px !important;
          font-weight: 800 !important;
          background: #f8fafc !important;
        }

        .print-status.placed {
          border-color: #86efac !important;
          background: #ecfdf3 !important;
          color: #166534 !important;
        }

        .print-status.sourced {
          border-color: #bfdbfe !important;
          background: #eff6ff !important;
          color: #1d4ed8 !important;
        }

        .select, .input, button, .btn, .mini-action-btn {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }

        .print-select-value {
          display: inline !important;
        }
      }

      @media (max-width: 1024px) {
        .dashboard-layout { grid-template-columns: 1fr; }
        .side-nav { overflow: visible; }
        .job-detail-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .master-metrics { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      }

      @media (max-width: 640px) {
        .jobs-test-shell { width: min(100% - 28px, 1480px); padding: 14px 0; }
        .hero-card, .dashboard-card, .view-panel { padding: 18px; border-radius: 20px; }
        .toolbar-row, .toolbar-row.with-filter, .job-detail-grid, .form-grid { grid-template-columns: 1fr; }
        .master-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
    `}</style>
  );
}

function getTimestamp(value) {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-US");
}

function formatDateOnly(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US");
}

function formatDateAndTime(value) {
  if (!value) return { date: "—", time: "" };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { date: value, time: "" };
  return {
    date: date.toLocaleDateString("en-US"),
    time: date.toLocaleTimeString("en-US"),
  };
}

function formatStatus(status) {
  return String(status || "sourced")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function csvEscape(value) {
  const text = String(value ?? "");
  if ([",", "\n", '"'].some((char) => text.includes(char))) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function downloadCsv(filename, headers, rows) {
  const csv = [headers, ...rows].map((row) => row.map(csvEscape).join(",")).join("\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function getCandidateName(candidate) {
  return candidate.name_snapshot || candidate.worker?.name || "—";
}

function getCandidatePhone(candidate) {
  return candidate.phone_snapshot || candidate.worker?.phone || "";
}

function getCandidateProjectName(candidate) {
  return candidate.job?.level_type || "Unlinked project";
}

function getCandidateProjectLocation(candidate) {
  return [candidate.job?.city, candidate.job?.state].filter(Boolean).join(", ");
}

function getCandidateProfileUrl(candidate, mode = "admin") {
  if (mode === "admin" && candidate.worker?.id) return `${window.location.origin}/admin/workers/${candidate.worker.id}/profile`;
  return candidate.worker?.public_profile_slug ? `${window.location.origin}/profile/${candidate.worker.public_profile_slug}` : "";
}

function normalizeText(value) {
  return String(value || "").trim().toLowerCase();
}

function getCandidateStatusClass(status) {
  const normalizedStatus = String(status || "sourced").toLowerCase();
  if (normalizedStatus === "placed") return "placed";
  if (normalizedStatus === "sourced") return "sourced";
  return "other";
}

function filterCandidateByView(candidate, view) {
  if (view.type !== "candidate") return true;
  if (view.status === "all") return true;
  return String(candidate.candidate_status || "sourced").toLowerCase() === view.status;
}

function SearchToolbar({
  search,
  setSearch,
  resultCount,
  resultType = "candidates",
  showResultCount = true,
}) {
  return (
    <div className={`toolbar-row ${showResultCount ? "" : "search-only"}`}>
      <div style={{ position: "relative" }}>
        <Search size={17} style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)", color: "#64748b" }} />
        <input
          className="input"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Search candidate, phone, email, project, city, code or date" placeholder="Search candidates or projects…"
          style={{ paddingLeft: 42, paddingRight: search ? 44 : 14 }}
        />
        {search ? (
          <button
            type="button"
            onClick={() => setSearch("")}
            aria-label="Clear search"
            style={{
              position: "absolute",
              right: 10,
              top: "50%",
              transform: "translateY(-50%)",
              border: "none",
              borderRadius: 999,
              background: "#f1f5f9",
              width: 28,
              height: 28,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <X size={15} />
          </button>
        ) : null}
      </div>

      {showResultCount ? <div className="status-pill other">
        {resultCount} {resultType}
      </div> : null}
    </div>
  );
}

function MasterMetrics({ metrics, statusFilter, ownedFilter, onStatusFilter, onOwnedFilter, onClear }) {
  const cards = [
    { key: "all", label: "Matching records", value: metrics.total, active: !statusFilter && !ownedFilter, onClick: onClear },
    { key: "sourced", label: "Sourced", value: metrics.sourced, active: statusFilter === "sourced", onClick: () => onStatusFilter(statusFilter === "sourced" ? "" : "sourced") },
    { key: "placed", label: "Placed", value: metrics.placed, active: statusFilter === "placed", onClick: () => onStatusFilter(statusFilter === "placed" ? "" : "placed") },
    ...(metrics.onHold > 0 ? [{ key: "on_hold", label: "On Hold", value: metrics.onHold, active: statusFilter === "on_hold", onClick: () => onStatusFilter(statusFilter === "on_hold" ? "" : "on_hold") }] : []),
    ...(metrics.rejected > 0 ? [{ key: "rejected", label: "Rejected", value: metrics.rejected, active: statusFilter === "rejected", onClick: () => onStatusFilter(statusFilter === "rejected" ? "" : "rejected") }] : []),
    { key: "owned", label: "OWNED", value: metrics.owned, active: !!ownedFilter, onClick: () => onOwnedFilter(ownedFilter ? "" : "owned") },
  ];
  return <div className="master-metrics" aria-label="Master search metrics">{cards.map((card) => <button key={card.key} type="button" className={`master-metric ${card.tone || ""} ${card.active ? "active" : ""}`} onClick={card.onClick}><span className="master-metric-label">{card.label}</span><strong className="master-metric-value">{card.value}</strong></button>)}</div>;
}

function CandidatePrintReport({ candidates, title, subtitle }) {
  return (
    <section className="print-candidates-report" aria-hidden="true">
      <div className="print-report-head">
        <div>
          <h1 className="print-report-title">{title}</h1>
          {subtitle ? <div className="print-muted-text">{subtitle}</div> : null}
        </div>
        <div className="print-report-meta">
          <div>Printed: {formatDateTime(new Date().toISOString())}</div>
          <div>{candidates.length} candidate{candidates.length === 1 ? "" : "s"}</div>
        </div>
      </div>
      <table className="print-candidates-table">
        <thead>
          <tr>
            <th style={{ width: "23%" }}>Name</th>
            <th style={{ width: "24%" }}>Email</th>
            <th style={{ width: "16%" }}>Phone</th>
            <th style={{ width: "25%" }}>Project</th>
            <th style={{ width: "12%" }}>Status</th>
          </tr>
        </thead>
        <tbody>
          {candidates.map((candidate) => (
            <tr key={candidate.id}>
              <td>
                <div className="print-main-text">{getCandidateName(candidate)}</div>
              </td>
              <td>{candidate.worker?.email || "—"}</td>
              <td>{getCandidatePhone(candidate) || "—"}</td>
              <td>
                <div className="print-main-text">{getCandidateProjectName(candidate)}</div>
              </td>
              <td>
                <span className={`print-status ${getCandidateStatusClass(candidate.candidate_status)}`}>
                  {formatStatus(candidate.candidate_status)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function SortableCandidateHeader({ column, label, sortConfig, onSort }) {
  const active = sortConfig.key === column;
  const Icon = active ? (sortConfig.direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  const ariaSort = active ? (sortConfig.direction === "asc" ? "ascending" : "descending") : "none";

  return (
    <th aria-sort={ariaSort}>
      <button
        type="button"
        className="sortable-header-button"
        onClick={() => onSort(column)}
        title={`Sort by ${typeof label === "string" ? label : column.replaceAll("_", " ")}`}
      >
        <span className="sortable-header-label">{label}</span> <Icon size={13} aria-hidden="true" />
      </button>
    </th>
  );
}

function CandidateTable({ candidates, onOpenJob, mode = "admin", onCandidateSave, onCandidateDelete, onPlacementPaidToggle, savingIds = {}, deletingIds = {}, sortConfig, onSort }) {
  if (candidates.length === 0) {
    return <div className="empty-state">No candidates found for this view.</div>;
  }

  return (
    <div className="table-scroll project-workers-scroll">
      <div className="projects-worker-sort">
        <label>Sort workers by<select aria-label="Sort project workers" value={sortConfig.key} onChange={(e) => onSort(e.target.value)}>
          <option value="name">Name</option><option value="project">Project</option><option value="status">Status</option><option value="placement_fee">Placement fee</option><option value="last_modified">Last modified</option>
        </select></label>
        <button className="btn white" type="button" onClick={() => onSort(sortConfig.key)} aria-label="Reverse worker sort order">{sortConfig.direction === "asc" ? <ArrowUp size={16}/> : <ArrowDown size={16}/>} {sortConfig.direction === "asc" ? "Ascending" : "Descending"}</button>
      </div>
      <table className="cts-candidate-table">
        <colgroup>
          <col style={{ width: mode === "admin" ? "20%" : "27%" }} />
          <col style={{ width: mode === "admin" ? "15%" : "21%" }} />
          {mode === "admin" ? <><col style={{ width: "10%" }} /><col style={{ width: "10%" }} /><col style={{ width: "10%" }} /></> : null}
          <col style={{ width: mode === "admin" ? "11%" : "15%" }} />
          <col style={{ width: mode === "admin" ? "10%" : "14%" }} />
          <col style={{ width: mode === "admin" ? "14%" : "23%" }} />
        </colgroup>
        <thead>
          <tr>
            <SortableCandidateHeader column="name" label="Name" sortConfig={sortConfig} onSort={onSort} />
            <SortableCandidateHeader column="project" label="Project" sortConfig={sortConfig} onSort={onSort} />
            {mode === "admin" ? <><th>Rate per hour</th><th>Per Diem</th><th>Hiring method</th></> : null}
            <SortableCandidateHeader column="status" label="Status" sortConfig={sortConfig} onSort={onSort} />
            <SortableCandidateHeader column="placement_fee" label={<><span>Placement</span><br /><span>Fee</span></>} sortConfig={sortConfig} onSort={onSort} />
            <SortableCandidateHeader column="last_modified" label="Last Modified" sortConfig={sortConfig} onSort={onSort} />
          </tr>
        </thead>
        <tbody>
          {candidates.map((candidate) => {
            const worker = candidate.worker || {};
            const job = candidate.job || {};
            const candidateName = candidate.name_snapshot || worker.name || "—";
            const projectName = job.level_type || "Unlinked project";
            const projectLocation = [job.city, job.state].filter(Boolean).join(", ");
            const profileUrl = mode === "admin"
              ? (worker.id ? `/admin/workers/${worker.id}/profile` : "")
              : (worker.public_profile_slug ? `/profile/${worker.public_profile_slug}` : "");
            const canAdminEdit = mode === "admin";
            const canEditStatus = canAdminEdit || mode === "client";
            const lastModified = formatDateAndTime(candidate.updated_at || candidate.created_at);

            return (
              <tr key={candidate.id}>
                <td className="project-worker-person">
                  <div className="candidate-name">{profileUrl ? <a href={profileUrl} style={{ color: "inherit" }}>{candidateName}</a> : candidateName}</div>
                  <div className="candidate-contact">
                    <span className="candidate-contact-line">{candidate.phone_snapshot || worker.phone || "No phone"}</span>
                    <span className="candidate-contact-line">{worker.email || "No email"}</span>
                  </div>
                </td>
                <td data-label="Project" className="project-worker-project">
                  <button
                    className="table-project-name"
                    type="button"
                    onClick={() => job.id && onOpenJob(job.id)}
                    disabled={!job.id}
                  >
                    {projectName}
                  </button>
                  {projectLocation ? (
                    <div className="table-muted-xs" style={{ marginTop: 5 }}>{projectLocation}</div>
                  ) : null}
                </td>
                {canAdminEdit ? <>{["rate_snapshot", "per_diem_snapshot", "payment_type"].map((field) => <td key={field} data-label={{rate_snapshot:"Rate per hour",per_diem_snapshot:"Per diem",payment_type:"Hiring method"}[field]}><CandidateCompensationEditor field={field} key={`${candidate.id}:${candidate.updated_at}:${field}`} candidate={candidate} onSave={onCandidateSave} saving={!!savingIds[`${candidate.id}:${field === "per_diem_snapshot" ? field : "compensation"}`]} /></td>)}</> : null}
                <td data-label="Status">
                  {canEditStatus ? (
                    <select
                      className="select"
                      aria-label={`Status of ${candidateName}`}
                      value={candidate.candidate_status || "sourced"}
                      onChange={(event) => {
                        onCandidateSave({ ...candidate, candidate_status: event.target.value }, "candidate_status");
                      }}
                      disabled={!!savingIds[`${candidate.id}:candidate_status`]}
                      style={{ minHeight: 38, padding: "8px 10px", fontSize: 12 }}
                    >
                      {CANDIDATE_STATUS_OPTIONS.map((status) => (
                        <option key={status} value={status}>{formatStatus(status)}</option>
                      ))}
                    </select>
                  ) : (
                    <span className={`status-pill ${getCandidateStatusClass(candidate.candidate_status)}`}>
                      {formatStatus(candidate.candidate_status)}
                    </span>
                  )}
                  {candidate.hiring_mode && <div className="table-muted-xs" style={{ marginTop: 6 }}><strong>{hiringTerms(candidate).label}</strong> · ${hiringTerms(candidate).hourlyFee}/hr · Employer: {hiringTerms(candidate).employer}</div>}
                  <span className={`print-select-value status-pill ${getCandidateStatusClass(candidate.candidate_status)}`}>
                    {formatStatus(candidate.candidate_status)}
                  </span>
                </td>
                <td data-label="Placement fee" className="table-muted-xs placement-fee-cell">
                  {candidate.hiring_mode === "owned" ? <span>No placement fee</span> : canAdminEdit ? (
                    candidate.placement_fee_paid ? <span className="status-pill placed">Paid</span> : String(candidate.candidate_status || "").toLowerCase() === "placed" ? <button className="mini-action-btn warning" type="button" onClick={() => onPlacementPaidToggle?.(candidate)} disabled={!!savingIds[`${candidate.id}:placement_fee_paid`]}>{savingIds[`${candidate.id}:placement_fee_paid`] ? "Saving..." : "Mark Paid"}</button> : <><span className="status-pill other">Pending</span><div style={{ marginTop: 5 }}>Available when placed</div></>
                  ) : (
                    <span className={`status-pill ${candidate.placement_fee_paid ? "placed" : "other"}`}>{candidate.placement_fee_paid ? "Paid" : "Pending"}</span>
                  )}
                  {candidate.placement_fee_invoice_number ? <div className="placement-fee-invoice"><span>Invoice:</span><span className="placement-fee-invoice-number">{candidate.placement_fee_invoice_number}</span></div> : null}
                </td>
                <td data-label="Last modified" className="table-muted-xs project-worker-modified">
                  <div className="candidate-modified-date">{lastModified.date}</div>
                  {lastModified.time ? <div className="candidate-modified-time">{lastModified.time}</div> : null}
                  {canAdminEdit ? (
                    <button
                      className="mini-action-btn danger"
                      type="button"
                      onClick={() => onCandidateDelete(candidate)}
                      disabled={!!deletingIds[candidate.id]}
                      style={{ marginTop: 8 }}
                    >
                      <Trash2 size={13} />
                      {deletingIds[candidate.id] ? "Deleting..." : "Delete"}
                    </button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function JobsTable({ jobs, candidateCounts, onOpenJob }) {
  if (jobs.length === 0) {
    return <div className="empty-state">No CTS jobs found for this view.</div>;
  }

  return (
    <div className="table-scroll project-orders-scroll">
      <table className="project-orders-table">
        <thead>
          <tr>
            <th>Qty</th>
            <th>Level / Type</th>
            <th>City</th>
            <th>State</th>
            <th>Start</th>
            <th>BD Rep</th>
            <th>Status</th>
            <th>Candidates</th>
            <th>Last Modified</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => (
            <tr key={job.id}>
              <td data-label="Qty" className="table-muted">{job.qty ?? "—"}</td>
              <td data-label="Project">
                <button
                  className="table-project-name"
                  type="button"
                  onClick={() => onOpenJob(job.id)}
                >
                  {job.level_type || "Untitled job"}
                </button>
                {job.job_code ? (
                  <div className="table-muted-xs" style={{ marginTop: 5 }}>Code: {job.job_code}</div>
                ) : null}
              </td>
              <td data-label="City" className="table-muted-xs">{job.city || "—"}</td>
              <td data-label="State" className="table-muted-xs">{job.state || "—"}</td>
              <td data-label="Start" className="table-muted">{job.start_text || formatDateOnly(job.order_date)}</td>
              <td data-label="BD Rep" className="table-muted">{job.bd_rep || "—"}</td>
              <td data-label="Status"><span className="status-pill other">{formatStatus(job.status || "open")}</span></td>
              <td data-label="Workers" className="table-muted">{candidateCounts[job.id] || 0}</td>
              <td data-label="Last modified" className="table-muted">{formatDateTime(job.updated_at || job.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}


function AddCandidateModal({ open, workers, onAddCandidate, onClose, adding, error }) {
  const [workerSearch, setWorkerSearch] = useState("");
  const [payDrafts, setPayDrafts] = useState({});

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  const filteredWorkers = useMemo(() => {
    const query = normalizeText(workerSearch);
    if (!query) return workers.slice(0, 40);

    return workers
      .filter((worker) => normalizeText([worker.name, worker.phone, worker.email].filter(Boolean).join(" ")).includes(query))
      .slice(0, 40);
  }, [workerSearch, workers]);

  const submit = async (workerId) => {
    if (!workerId || adding) return;
    const added = await onAddCandidate(workerId, "sourced", payDrafts[workerId] || { rate_snapshot: profileRateForAssignment(workers.find((worker) => worker.id === workerId)?.rate) });
    if (!added) return;
    setWorkerSearch("");
    setPayDrafts({});
    onClose();
  };

  const handleEscape = (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (workerSearch) {
      setWorkerSearch("");
      return;
    }
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-candidate-title"
      onMouseDown={onClose}
      onKeyDown={handleEscape}
      tabIndex={-1}
    >
      <div className="modal-card add-candidate-modal" onMouseDown={(event) => event.stopPropagation()}>
        <div className="view-header">
          <div>
            <h2 className="view-title" id="add-candidate-title">Add Candidate</h2>
            <p className="view-subtitle">Search registered workers by name or phone.</p>
          </div>
          <button className="mini-action-btn" type="button" onClick={onClose} disabled={adding}><X size={14} />Close</button>
        </div>

        {error ? <p role="alert" style={{ color: "#b91c1c" }}>{error}</p> : null}
        <div className="add-candidate-scroll">
          <div className="add-candidate-search">
            <div className="search-box">
              <Search size={16} />
              <input
                value={workerSearch}
                onChange={(event) => setWorkerSearch(event.target.value)}
                placeholder="Search worker by name or phone..."
                autoFocus
              />
            </div>
          </div>

          <div className="worker-results" aria-live="polite">
            {filteredWorkers.length ? filteredWorkers.map((worker) => (
              <form className="worker-result-row" key={worker.id} onSubmit={(event) => { event.preventDefault(); submit(worker.id); }}>
                <div className="worker-result-info">
                  <div className="worker-result-name">{worker.name || worker.email || worker.phone || "Unnamed worker"}</div>
                  <div className="worker-result-meta">
                    {worker.phone || "No phone"}{worker.email ? ` · ${worker.email}` : ""}
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", flex: "1 1 280px", gap: 10 }}>
                  <CandidateCompensationInputs values={payDrafts[worker.id] || { rate_snapshot: profileRateForAssignment(worker.rate) }} onChange={(field, value) => setPayDrafts((prev) => ({ ...prev, [worker.id]: { rate_snapshot: profileRateForAssignment(worker.rate), ...prev[worker.id], [field]: value } }))} required disabled={adding} />
                </div>
                <button className="mini-action-btn" type="submit" disabled={adding}>
                  <Plus size={13} />
                  {adding ? "Adding..." : "Add"}
                </button>
              </form>
            )) : (
              <div className="empty-state" style={{ marginTop: 14 }}>
                No available workers match your search.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function JobFormModal({ open, form, setForm, onClose, onSave, saving }) {
  if (!open) return null;
  const update = (field, value) => setForm((prev) => ({ ...prev, [field]: value }));

  return (
    <div className="modal-backdrop">
      <div className="modal-card">
        <div className="view-header">
          <div>
            <h2 className="view-title">New CTS Job</h2>
            <p className="view-subtitle">Create a new CTS project/order.</p>
          </div>
          <button className="mini-action-btn" type="button" onClick={onClose}><X size={14} />Close</button>
        </div>
        <div className="form-grid" style={{ marginTop: 18 }}>
          <div className="form-field"><label className="form-label">Level / Type</label><input className="input" value={form.level_type} onChange={(e) => update("level_type", e.target.value)} /></div>
          <div className="form-field"><label className="form-label">Qty</label><input className="input" type="number" min="0" value={form.qty} onChange={(e) => update("qty", e.target.value)} /></div>
          <div className="form-field"><label className="form-label">City</label><input className="input" value={form.city} onChange={(e) => update("city", e.target.value)} /></div>
          <div className="form-field"><label className="form-label">State</label><input className="input" value={form.state} onChange={(e) => update("state", e.target.value)} /></div>
          <div className="form-field"><label className="form-label">Start</label><input className="input" value={form.start_text} onChange={(e) => update("start_text", e.target.value)} /></div>
          <div className="form-field"><label className="form-label">BD Rep</label><input className="input" value={form.bd_rep} onChange={(e) => update("bd_rep", e.target.value)} /></div>
          <div className="form-field"><label className="form-label">Language</label><input className="input" value={form.language_requirement} onChange={(e) => update("language_requirement", e.target.value)} /></div>
          <div className="form-field"><label className="form-label">Priority</label><select className="select" value={form.priority} onChange={(e) => update("priority", e.target.value)}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></div>
          <div className="form-field" style={{ gridColumn: "1 / -1" }}><label className="form-label">Details</label><textarea className="input" value={form.details} onChange={(e) => update("details", e.target.value)} style={{ minHeight: 90, resize: "vertical" }} /></div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 18 }}>
          <button className="mini-action-btn" type="button" onClick={onClose}>Cancel</button>
          <button className="btn dark" type="button" onClick={onSave} disabled={saving}>{saving ? "Saving..." : "Create Job"}</button>
        </div>
      </div>
    </div>
  );
}

function EditableJobDetailField({
  label,
  field,
  value,
  displayValue,
  editable = true,
  type = "text",
  options = [],
  editingField,
  setEditingField,
  onSave,
  saving = false,
}) {
  const isEditing = editingField === field;
  const [draftValue, setDraftValue] = useState(value ?? "");

  const openEditor = () => {
    if (isEditing) {
      setEditingField("");
      return;
    }
    setDraftValue(value ?? "");
    setEditingField(field);
  };

  const save = () => {
    void onSave(field, draftValue);
  };

  return (
    <div className="detail-box">
      <div className="detail-box-header">
        <div className="detail-label">{label}</div>
        {editable ? (
          <button
            className="detail-edit-btn"
            type="button"
            onClick={openEditor}
            disabled={saving}
          >
            <Pencil size={11} />
            {isEditing ? "Editing" : "Edit"}
          </button>
        ) : null}
      </div>

      {isEditing ? (
        <>
          {type === "select" ? (
            <select
              className="select detail-edit-control"
              value={draftValue}
              onChange={(event) => setDraftValue(event.target.value)}
              disabled={saving}
            >
              {options.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          ) : type === "textarea" ? (
            <textarea
              className="input detail-edit-control detail-textarea"
              value={draftValue}
              onChange={(event) => setDraftValue(event.target.value)}
              disabled={saving}
            />
          ) : (
            <input
              className="input detail-edit-control"
              type={type}
              min={type === "number" ? "0" : undefined}
              value={draftValue}
              onChange={(event) => setDraftValue(event.target.value)}
              disabled={saving}
            />
          )}
          <div className="detail-edit-actions">
            <button className="mini-action-btn" type="button" onClick={() => setEditingField("")} disabled={saving}>Cancel</button>
            <button className="mini-action-btn" type="button" onClick={save} disabled={saving}>
              <Check size={13} />
              {saving ? "Saving..." : "Save"}
            </button>
          </div>
        </>
      ) : (
        <div className="detail-value">{displayValue ?? value ?? "—"}</div>
      )}
    </div>
  );
}

function JobDetailView({
  job,
  candidates,
  onOpenJob,
  searchToolbar,
  mode = "admin",
  onAddCandidateClick,
  addingCandidate,
  onCandidateChange,
  onCandidateSave,
  onCandidateDelete,
  onPlacementPaidToggle,
  savingIds,
  deletingIds,
  onJobSaveField,
  savingJobFields = {},
  onJobDelete,
  deletingJob = false,
  onPrintCandidates,
  onExportCandidates,
  candidateSort,
  onCandidateSort,
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editingJobField, setEditingJobField] = useState("");
  const isAdmin = mode === "admin";

  if (!job) {
    return <div className="empty-state">Choose a project to review its workers.</div>;
  }

  const saveJobField = async (field, value) => {
    const saved = await onJobSaveField(job, field, value);
    if (saved) setEditingJobField("");
  };

  const commonFieldProps = {
    editable: isAdmin,
    editingField: editingJobField,
    setEditingField: setEditingJobField,
    onSave: saveJobField,
  };

  return (
    <>
      <div className="job-detail-header">
        <div className="job-title-wrap">
          <h2 className="view-title">{job.level_type || "Untitled job"}</h2>
          {isAdmin && detailsOpen ? (
            <button
              className="icon-danger-btn"
              type="button"
              onClick={() => onJobDelete(job)}
              disabled={deletingJob}
              title="Delete CTS job"
              aria-label="Delete CTS job"
            >
              <Trash2 size={17} />
            </button>
          ) : null}
        </div>
        <div className="job-detail-actions">
          <button
            className="job-detail-toggle"
            type="button"
            onClick={() => setDetailsOpen((prev) => !prev)}
            aria-expanded={detailsOpen}
          >
            <span className="accordion-symbol">{detailsOpen ? "−" : "+"}</span>
            Job Details
          </button>
        </div>
      </div>

      {detailsOpen ? (
        <>
          <div className="job-detail-grid">
            <EditableJobDetailField
              label="Level / Type"
              field="level_type"
              value={job.level_type || ""}
              displayValue={job.level_type || "Untitled job"}
              saving={!!savingJobFields.level_type}
              {...commonFieldProps}
            />
            <EditableJobDetailField
              label="Qty"
              field="qty"
              value={job.qty ?? 0}
              displayValue={job.qty ?? "—"}
              type="number"
              saving={!!savingJobFields.qty}
              {...commonFieldProps}
            />
            <EditableJobDetailField
              label="Status"
              field="status"
              value={job.status || "open"}
              displayValue={formatStatus(job.status || "open")}
              type="select"
              options={["open", "filled", "closed", "on_hold", "cancelled"].map((status) => ({ value: status, label: formatStatus(status) }))}
              saving={!!savingJobFields.status}
              {...commonFieldProps}
            />
            <EditableJobDetailField
              label="Priority"
              field="priority"
              value={job.priority || "normal"}
              displayValue={formatStatus(job.priority || "normal")}
              type="select"
              options={["low", "normal", "high", "urgent"].map((priority) => ({ value: priority, label: formatStatus(priority) }))}
              saving={!!savingJobFields.priority}
              {...commonFieldProps}
            />
            <EditableJobDetailField
              label="City"
              field="city"
              value={job.city || ""}
              displayValue={job.city || "—"}
              saving={!!savingJobFields.city}
              {...commonFieldProps}
            />
            <EditableJobDetailField
              label="State"
              field="state"
              value={job.state || ""}
              displayValue={job.state || "—"}
              saving={!!savingJobFields.state}
              {...commonFieldProps}
            />
            <EditableJobDetailField
              label="Start"
              field="start_text"
              value={job.start_text || ""}
              displayValue={job.start_text || formatDateOnly(job.order_date)}
              saving={!!savingJobFields.start_text}
              {...commonFieldProps}
            />
            <EditableJobDetailField
              label="BD Rep"
              field="bd_rep"
              value={job.bd_rep || ""}
              displayValue={job.bd_rep || "—"}
              saving={!!savingJobFields.bd_rep}
              {...commonFieldProps}
            />
            <EditableJobDetailField
              label="Language"
              field="language_requirement"
              value={job.language_requirement || ""}
              displayValue={job.language_requirement || "—"}
              saving={!!savingJobFields.language_requirement}
              {...commonFieldProps}
            />
            <EditableJobDetailField
              label="Last Modified"
              field="updated_at"
              value={formatDateTime(job.updated_at || job.created_at)}
              displayValue={formatDateTime(job.updated_at || job.created_at)}
              editable={false}
              editingField={editingJobField}
              setEditingField={setEditingJobField}
              onSave={saveJobField}
            />
          </div>

          <div style={{ marginTop: 12 }}>
            <EditableJobDetailField
              label="Details"
              field="details"
              value={job.details || ""}
              displayValue={job.details || "—"}
              type="textarea"
              saving={!!savingJobFields.details}
              {...commonFieldProps}
            />
          </div>
        </>
      ) : null}

      <div style={{ marginTop: 24 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Candidates for this job ({candidates.length})</h3>
          <div className="view-actions">
            <button className="mini-action-btn" type="button" onClick={onPrintCandidates} disabled={!candidates.length}>
              <Printer size={13} />
              Print
            </button>
            <button className="mini-action-btn" type="button" onClick={onExportCandidates} disabled={!candidates.length}>
              <Download size={13} />
              CSV
            </button>
            {mode === "admin" && <SourcingEmail job={job} buttonClass="mini-action-btn" assigned={candidates.map(r=>({
              ...r,worker_name:r.worker?.name || r.name_snapshot,worker_phone:r.worker?.phone || r.phone_snapshot,worker_email:r.worker?.email
            }))}/>}
            {mode === "admin" ? (
              <button className="mini-action-btn" type="button" onClick={onAddCandidateClick} disabled={addingCandidate}>
                <Plus size={13} />
                Add Candidate
              </button>
            ) : null}
          </div>
        </div>
        {searchToolbar}
        <CandidateTable
          candidates={candidates}
          onOpenJob={onOpenJob}
          mode={mode}
          onCandidateChange={onCandidateChange}
          onCandidateSave={onCandidateSave}
          onCandidateDelete={onCandidateDelete}
          savingIds={savingIds}
          deletingIds={deletingIds}
          onPlacementPaidToggle={onPlacementPaidToggle}
          sortConfig={candidateSort}
          onSort={onCandidateSort}
        />
      </div>

    </>
  );
}

export default function JobsPageTest({ mode = "admin" }) {
  const [chooseHiringMode, hiringModeDialog] = useHiringModeDialog();
  const [jobs, setJobs] = useState([]);
  const [jobCandidates, setJobCandidates] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ error: "", success: "" });
  const [search, setSearch] = useState("");
  const [candidateStatusFilter, setCandidateStatusFilter] = useState("");
  const [ownedFilter, setOwnedFilter] = useState("");
  const [candidateSort, setCandidateSort] = useState({ key: "last_modified", direction: "desc" });
  const [activeView, setActiveView] = useState({ type: "candidate", status: "all" });
  const [jobsListOpen, setJobsListOpen] = useState(true);
  const [jobModalOpen, setJobModalOpen] = useState(false);
  const [jobForm, setJobForm] = useState(EMPTY_JOB_FORM);
  const [savingJob, setSavingJob] = useState(false);
  const [savingJobFields, setSavingJobFields] = useState({});
  const [deletingJobIds, setDeletingJobIds] = useState({});
  const [savingIds, setSavingIds] = useState({});
  const [deletingIds, setDeletingIds] = useState({});
  const [addingCandidate, setAddingCandidate] = useState(false);
  const [candidateModalOpen, setCandidateModalOpen] = useState(false);

  const load = async ({ preserveFeedback = false } = {}) => {
    setLoading(true);
    if (!preserveFeedback) setFeedback({ error: "", success: "" });

    const [jobsRes, candidatesRes, workersRes] = await Promise.all([
      supabase.from("cts_jobs").select("*").order("updated_at", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }),
      supabase.from("cts_job_candidates").select("*").order("updated_at", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }),
      supabase.from("workers").select("id, name, phone, email, public_profile_slug, rate").order("name", { ascending: true }),
    ]);

    if (jobsRes.error || candidatesRes.error || workersRes.error) {
      setFeedback({
        error: jobsRes.error?.message || candidatesRes.error?.message || workersRes.error?.message || "Could not load CTS dashboard data.",
        success: "",
      });
      setJobs([]);
      setJobCandidates([]);
      setLoading(false);
      return;
    }

    const jobsData = jobsRes.data || [];
    const jobsById = new Map(jobsData.map((job) => [job.id, job]));
    const workersById = new Map((workersRes.data || []).map((worker) => [worker.id, worker]));

    setJobs(jobsData);
    setWorkers(workersRes.data || []);
    setJobCandidates(
      (candidatesRes.data || []).map((candidate) => ({
        ...candidate,
        job: jobsById.get(candidate.cts_job_id) || null,
        worker: workersById.get(candidate.worker_id) || null,
      }))
    );
    setLoading(false);
  };

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, []);

  const touchJobModifiedAt = async (jobId) => {
    if (!jobId) return null;
    const nowIso = new Date().toISOString();
    const { error } = await supabase.from("cts_jobs").update({ updated_at: nowIso }).eq("id", jobId);
    return error || null;
  };

  const syncWorkerStatusFromPlacement = async (workerId) => {
    if (!workerId) return null;

    const { data: placedRows, error: placedError } = await supabase
      .from("cts_job_candidates")
      .select("id")
      .eq("worker_id", workerId)
      .eq("candidate_status", "placed")
      .limit(1);

    if (placedError) return placedError;

    const desiredStatus = placedRows?.length ? "working" : "completed";
    const { error } = await supabase
      .from("workers")
      .update({ status: desiredStatus, status_updated_at: new Date().toISOString() })
      .eq("id", workerId);

    return error || null;
  };

  const saveNewJob = async () => {
    if (mode !== "admin") return;
    if (!jobForm.level_type.trim()) {
      setFeedback({ error: "Level / Type is required.", success: "" });
      return;
    }

    setSavingJob(true);
    setFeedback({ error: "", success: "" });
    const payload = {
      qty: Number(jobForm.qty || 0),
      level_type: jobForm.level_type.trim(),
      city: jobForm.city.trim() || null,
      state: jobForm.state.trim() || null,
      start_text: jobForm.start_text.trim() || null,
      details: jobForm.details.trim() || null,
      language_requirement: jobForm.language_requirement.trim() || null,
      bd_rep: jobForm.bd_rep.trim() || null,
      client_name: jobForm.client_name.trim() || "CTS",
      status: jobForm.status || "open",
      priority: jobForm.priority || "normal",
    };

    const { error } = await supabase.from("cts_jobs").insert(payload);
    setSavingJob(false);
    if (error) {
      setFeedback({ error: error.message || "Could not create CTS job.", success: "" });
      return;
    }

    setJobForm(EMPTY_JOB_FORM);
    setJobModalOpen(false);
    setFeedback({ error: "", success: "CTS job created." });
    await load({ preserveFeedback: true });
  };

  const saveJobField = async (job, field, rawValue) => {
    if (mode !== "admin" || !job?.id) return false;

    const editableFields = new Set([
      "qty",
      "level_type",
      "city",
      "state",
      "start_text",
      "details",
      "language_requirement",
      "bd_rep",
      "status",
      "priority",
    ]);
    if (!editableFields.has(field)) return false;

    let value = rawValue;
    if (typeof value === "string") value = value.trim();

    if (field === "level_type" && !value) {
      setFeedback({ error: "Level / Type is required.", success: "" });
      return false;
    }

    if (field === "qty") {
      value = Number(value || 0);
      if (Number.isNaN(value) || value < 0) {
        setFeedback({ error: "Qty must be a valid number.", success: "" });
        return false;
      }
    }

    const savingKey = `${job.id}:${field}`;
    setSavingJobFields((prev) => ({ ...prev, [savingKey]: true, [field]: true }));
    setFeedback({ error: "", success: "" });

    const updatedAt = new Date().toISOString();
    const payload = {
      [field]: value === "" ? null : value,
      updated_at: updatedAt,
    };

    const { error } = await supabase.from("cts_jobs").update(payload).eq("id", job.id);
    setSavingJobFields((prev) => ({ ...prev, [savingKey]: false, [field]: false }));
    if (error) {
      setFeedback({ error: error.message || "Could not update CTS job.", success: "" });
      return false;
    }

    setJobs((prev) => prev.map((item) => (
      item.id === job.id ? { ...item, ...payload } : item
    )));
    setJobCandidates((prev) => prev.map((candidate) => (
      candidate.cts_job_id === job.id && candidate.job
        ? { ...candidate, job: { ...candidate.job, ...payload } }
        : candidate
    )));
    setFeedback({ error: "", success: "CTS job updated." });
    return true;
  };

  const deleteJob = async (job) => {
    if (mode !== "admin" || !job?.id) return;
    const confirmed = window.confirm(
      `Delete "${job.level_type || "Untitled job"}"? This will remove the project and any assigned candidates. This action cannot be undone.`
    );
    if (!confirmed) return;

    setDeletingJobIds((prev) => ({ ...prev, [job.id]: true }));
    setFeedback({ error: "", success: "" });
    const { error } = await supabase.from("cts_jobs").delete().eq("id", job.id);
    setDeletingJobIds((prev) => ({ ...prev, [job.id]: false }));
    if (error) {
      setFeedback({ error: error.message || "Could not delete CTS job.", success: "" });
      return;
    }

    setActiveView({ type: "jobs" });
    setFeedback({ error: "", success: "CTS job deleted." });
    await load({ preserveFeedback: true });
  };

  const updateCandidateField = (candidateId, field, value) => {
    setJobCandidates((prev) => prev.map((candidate) => (
      candidate.id === candidateId ? { ...candidate, [field]: value } : candidate
    )));
  };

  const saveCandidateField = async (row, field) => {
    if (!row?.id) return;
    if (mode === "client" && field !== "candidate_status") return;
    let modePayload = {};
    if (field === "candidate_status" && row.candidate_status === "placed") {
      if (mode === "client") {
        if (!row.hiring_mode) { setFeedback({ error: "UTS must select a hiring mode before placement.", success: "" }); return; }
      } else {
        const selectedMode = await chooseHiringMode(row);
        if (!selectedMode) { await load({ preserveFeedback: true }); return; }
        modePayload = placementModePayload(selectedMode);
      }
    }
    const savingKey = `${row.id}:${field}`;
    setSavingIds((prev) => ({ ...prev, [savingKey]: true }));
    setFeedback({ error: "", success: "" });

    let value = row[field];
    if (typeof value === "string") value = value.trim();
    let compensation = {};
    if (field === "compensation") {
      try { compensation = candidateCompensationPayload(row); }
      catch (error) { setSavingIds((prev) => ({ ...prev, [savingKey]: false })); setFeedback({ error: error.message, success: "" }); return false; }
    }
    const payload = field === "compensation" ? compensation : { [field]: value === "" ? null : value, ...modePayload };

    if (field === "per_diem_snapshot") payload[field] = perDiemValue(row[field]);

    if (field === "candidate_status") {
      payload.placed_at = value === "placed" && !row.placed_at ? new Date().toISOString() : row.placed_at || null;
    }

    if (field === "name_snapshot" && !payload[field]) {
      setSavingIds((prev) => ({ ...prev, [savingKey]: false }));
      setFeedback({ error: "Candidate name cannot be empty.", success: "" });
      return;
    }

    const { data: savedCandidate, error } = await supabase.from("cts_job_candidates").update(payload).eq("id", row.id).eq("updated_at", row.updated_at).select("*").maybeSingle();
    setSavingIds((prev) => ({ ...prev, [savingKey]: false }));
    if (error || !savedCandidate) {
      setFeedback({ error: error?.message || "This candidate was updated elsewhere. Refresh and try again.", success: "" });
      return;
    }

    if (field === "candidate_status") {
      const syncError = await syncWorkerStatusFromPlacement(row.worker_id);
      if (syncError) {
        setFeedback({ error: syncError.message || "Status saved, but worker status could not be synced.", success: "" });
        await load({ preserveFeedback: true });
        return;
      }
    }

    const touchError = await touchJobModifiedAt(row.cts_job_id);
    if (touchError) {
      setFeedback({ error: touchError.message || "Candidate saved, but job modified date could not update.", success: "" });
      await load({ preserveFeedback: true });
      return;
    }

    await load({ preserveFeedback: true });
    setFeedback({ error: "", success: "Candidate updated." });
    return true;
  };



  const togglePlacementFeePaid = async (candidate) => {
    if (mode !== "admin" || !candidate?.id) return;
    if (candidate.placement_fee_paid || candidate.hiring_mode === "owned") return;
    if (String(candidate.candidate_status || "").toLowerCase() !== "placed") {
      setFeedback({ error: "The placement fee can only be marked paid while the candidate is Placed.", success: "" });
      return;
    }
    const savingKey = `${candidate.id}:placement_fee_paid`;
    setSavingIds((prev) => ({ ...prev, [savingKey]: true }));
    setFeedback({ error: "", success: "" });

    const now = new Date().toISOString();
    const payload = {
      placement_fee_paid: true,
      placement_fee_paid_at: now,
      placement_fee_billed_at: candidate.placement_fee_billed_at || now,
      placement_fee_invoice_number: candidate.placement_fee_invoice_number || null,
    };

    const { error } = await supabase.from("cts_job_candidates").update(payload).eq("id", candidate.id);
    setSavingIds((prev) => ({ ...prev, [savingKey]: false }));
    if (error) {
      setFeedback({ error: error.message || "Could not update placement fee.", success: "" });
      return;
    }

    setFeedback({ error: "", success: "Placement Fee marked paid for this candidate across all CTS projects." });
    await load({ preserveFeedback: true });
  };

  const addCandidateToJob = async (workerId, candidateStatus = "sourced", payDetails = {}) => {
    if (mode !== "admin" || activeView.type !== "job" || !activeView.jobId) return false;
    const worker = workers.find((item) => item.id === workerId);
    if (!worker) return false;

    let compensation;
    try { compensation = candidateCompensationPayload(payDetails, { required: true }); }
    catch (error) { setFeedback({ error: error.message, success: "" }); return false; }
    let placement = {};
    if (candidateStatus === "placed") {
      const selectedMode = await chooseHiringMode(worker);
      if (!selectedMode) return false;
      placement = placementModePayload(selectedMode);
    }
    setAddingCandidate(true);
    setFeedback({ error: "", success: "" });
    const paidAssignment = placement.hiring_mode === "owned" ? null : jobCandidates.find((candidate) => candidate.worker_id === worker.id && candidate.placement_fee_paid);
    const payload = {
      cts_job_id: activeView.jobId,
      worker_id: worker.id,
      name_snapshot: worker.name || worker.email || worker.phone || "Unnamed worker",
      phone_snapshot: worker.phone || null,
      candidate_status: candidateStatus || "sourced",
      ...compensation,
      per_diem_snapshot: perDiemValue(payDetails.per_diem_snapshot),
      ...placement,
      sort_order: jobCandidates.filter((candidate) => candidate.cts_job_id === activeView.jobId).length + 1,
      submitted_at: null,
      placed_at: candidateStatus === "placed" ? new Date().toISOString() : null,
      placement_fee_paid: !!paidAssignment,
      placement_fee_paid_at: paidAssignment?.placement_fee_paid_at || null,
      placement_fee_billed_at: paidAssignment?.placement_fee_billed_at || null,
      placement_fee_invoice_number: paidAssignment?.placement_fee_invoice_number || null,
      placement_fee_invoice_id: paidAssignment?.placement_fee_invoice_id || null,
    };

    const { error } = await supabase.from("cts_job_candidates").insert(payload);
    setAddingCandidate(false);
    if (error) {
      setFeedback({ error: error.message || "Could not add candidate.", success: "" });
      return false;
    }

    if (candidateStatus === "placed") {
      const syncError = await syncWorkerStatusFromPlacement(worker.id);
      if (syncError) {
        setFeedback({ error: syncError.message || "Candidate added, but worker status could not be synced.", success: "" });
        await load({ preserveFeedback: true });
        return false;
      }
    }

    await touchJobModifiedAt(activeView.jobId);
    setFeedback({ error: "", success: "Candidate added." });
    await load({ preserveFeedback: true });
    return true;
  };

  const deleteCandidate = async (candidate) => {
    if (mode !== "admin") return;
    const confirmed = window.confirm(`Remove "${candidate.name_snapshot || "candidate"}" from this CTS job?`);
    if (!confirmed) return;

    setDeletingIds((prev) => ({ ...prev, [candidate.id]: true }));
    setFeedback({ error: "", success: "" });
    const { error } = await supabase.from("cts_job_candidates").delete().eq("id", candidate.id);
    setDeletingIds((prev) => ({ ...prev, [candidate.id]: false }));
    if (error) {
      setFeedback({ error: error.message || "Could not delete candidate.", success: "" });
      return;
    }

    await syncWorkerStatusFromPlacement(candidate.worker_id);
    await touchJobModifiedAt(candidate.cts_job_id);
    setFeedback({ error: "", success: "Candidate removed." });
    await load({ preserveFeedback: true });
  };

  const candidateCounts = useMemo(() => {
    const counts = {};
    jobCandidates.forEach((candidate) => {
      counts[candidate.cts_job_id] = (counts[candidate.cts_job_id] || 0) + 1;
    });
    return counts;
  }, [jobCandidates]);

  const sortedCandidates = useMemo(() => {
    const direction = candidateSort.direction === "asc" ? 1 : -1;
    return [...jobCandidates].sort((a, b) => {
      let comparison = 0;
      if (candidateSort.key === "name") {
        comparison = normalizeText(getCandidateName(a)).localeCompare(normalizeText(getCandidateName(b)));
      } else if (candidateSort.key === "project") {
        comparison = normalizeText(getCandidateProjectName(a)).localeCompare(normalizeText(getCandidateProjectName(b)));
      } else if (candidateSort.key === "status") {
        comparison = normalizeText(formatStatus(a.candidate_status)).localeCompare(normalizeText(formatStatus(b.candidate_status)));
      } else if (candidateSort.key === "placement_fee") {
        comparison = Number(Boolean(a.placement_fee_paid)) - Number(Boolean(b.placement_fee_paid));
      } else {
        comparison = getTimestamp(a.updated_at || a.created_at) - getTimestamp(b.updated_at || b.created_at);
      }

      if (comparison === 0) comparison = getTimestamp(a.created_at) - getTimestamp(b.created_at);
      return comparison * direction;
    });
  }, [candidateSort, jobCandidates]);

  const changeCandidateSort = (key) => {
    setCandidateSort((current) => ({
      key,
      direction: current.key === key && current.direction === "asc" ? "desc" : "asc",
    }));
  };

  const searchableCandidates = useMemo(() => {
    return sortedCandidates.filter((candidate) => {
      if (activeView.type === "job" && candidate.cts_job_id !== activeView.jobId) return false;
      if (!filterCandidateByView(candidate, activeView)) return false;

      const job = candidate.job || {};
      const worker = candidate.worker || {};
      const projectLabel = [job.level_type, job.city, job.state].filter(Boolean).join(" ");
      const modifiedDateValues = getSearchableDateValues(candidate.updated_at || candidate.created_at);
      const feeLabel = candidate.hiring_mode === "owned" ? "owned no placement fee" : candidate.placement_fee_paid ? "paid placement fee paid fee paid" : "pending placement fee pending fee unpaid";
      const searchableValues = [
        candidate.name_snapshot,
        candidate.phone_snapshot,
        candidate.candidate_status,
        candidate.hiring_mode,
        formatStatus(candidate.candidate_status),
        feeLabel,
        worker.name,
        worker.phone,
        worker.email,
        projectLabel,
        job.level_type,
        job.city,
        job.state,
        job.job_code,
        job.client_name,
        ...modifiedDateValues,
      ];
      const matchesSearch = matchesSearchQuery(
        search,
        searchableValues,
        [candidate.phone_snapshot, worker.phone]
      );

      if (matchesSearch) return true;
      const tokens = normalizeText(search).split(/\s+/).filter(Boolean);
      const combinedSearchText = normalizeText(searchableValues.filter(Boolean).join(" "));
      return tokens.length > 1 && tokens.every((token) => combinedSearchText.includes(token));
    });
  }, [activeView, search, sortedCandidates]);

  const masterMetrics = useMemo(() => {
    const metrics = { total: searchableCandidates.length, sourced: 0, placed: 0, rejected: 0, onHold: 0, owned: 0 };
    searchableCandidates.forEach((candidate) => {
      const status = String(candidate.candidate_status || "sourced").toLowerCase();
      if (status === "sourced") metrics.sourced += 1;
      if (status === "placed") metrics.placed += 1;
      if (status === "rejected") metrics.rejected += 1;
      if (status === "on_hold") metrics.onHold += 1;
      if (candidate.hiring_mode === "owned") metrics.owned += 1;
    });
    return metrics;
  }, [searchableCandidates]);

  const viewCandidates = useMemo(() => searchableCandidates.filter((candidate) => {
    if (activeView.type === "candidate" && activeView.status === "all" && candidateStatusFilter) {
      const status = String(candidate.candidate_status || "sourced").toLowerCase();
      if (status !== candidateStatusFilter) return false;
    }
    if (activeView.type === "candidate" && activeView.status === "all" && ownedFilter && candidate.hiring_mode !== "owned") return false;
    return true;
  }), [activeView, candidateStatusFilter, ownedFilter, searchableCandidates]);

  const viewJobs = useMemo(() => {
    const q = search.trim().toLowerCase();

    return jobs
      .filter((job) => {
        if (activeView.type !== "jobs") return true;
        if (!q) return true;
        return [
          job.level_type,
          job.city,
          job.state,
          job.start_text,
          job.details,
          job.language_requirement,
          job.bd_rep,
          job.client_name,
          job.job_code,
          job.status,
          job.priority,
        ].filter(Boolean).some((value) => String(value).toLowerCase().includes(q));
      })
      .sort((a, b) => {
        const updatedAtA = getTimestamp(a.updated_at || a.created_at);
        const updatedAtB = getTimestamp(b.updated_at || b.created_at);
        if (updatedAtA !== updatedAtB) return updatedAtB - updatedAtA;
        return getTimestamp(b.created_at) - getTimestamp(a.created_at);
      });
  }, [activeView.type, jobs, search]);

  const selectedJob = useMemo(
    () => (activeView.type === "job" ? jobs.find((job) => job.id === activeView.jobId) || null : null),
    [activeView, jobs]
  );

  const availableWorkersForJob = useMemo(() => {
    if (activeView.type !== "job") return workers;
    const assignedIds = new Set(jobCandidates.filter((candidate) => candidate.cts_job_id === activeView.jobId).map((candidate) => candidate.worker_id));
    return workers.filter((worker) => !assignedIds.has(worker.id));
  }, [activeView, jobCandidates, workers]);

  const summary = useMemo(() => {
    return { totalJobs: jobs.length, totalCandidates: jobCandidates.length };
  }, [jobCandidates, jobs.length]);

  const activeTitle = useMemo(() => {
    if (activeView.type === "candidate") {
      if (activeView.status === "all") return "All Candidates";
      return `${formatStatus(activeView.status)} Candidates`;
    }
    if (activeView.type === "jobs") return "CTS Jobs List";
    return selectedJob?.level_type || "CTS Job Detail";
  }, [activeView, selectedJob]);

  const activeSubtitle = useMemo(() => {
    if (activeView.type === "candidate") return "Sort workers by name, project, status, placement fee or last modified.";
    if (activeView.type === "jobs") return "Choose a project to review its workers or open its full detail page.";
    return "";
  }, [activeView.type]);

  const jobNavRefs = useRef({});

  useEffect(() => {
    if (activeView.type !== "job" || !jobsListOpen) return;
    const selectedJobButton = jobNavRefs.current[activeView.jobId];
    if (selectedJobButton?.getClientRects().length) selectedJobButton.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeView, jobsListOpen]);

  const openJobView = (jobId) => {
    setJobsListOpen(true);
    setActiveView({ type: "job", jobId });
  };

  const printCandidateView = () => {
    window.print();
  };

  const exportCandidateCsv = () => {
    const slug = activeTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "candidates";
    downloadCsv(
      `cts-jobs-${slug}.csv`,
      ["Name", "Phone", "Email", "Profile", "Project", "Location", "Status", "Hiring mode", ...(mode === "admin" ? ["Rate per hour", "Per Diem", "Hiring method"] : []), "Placement Fee", "Placement Fee Invoice", "Last Modified"],
      viewCandidates.map((candidate) => [
        getCandidateName(candidate),
        getCandidatePhone(candidate),
        candidate.worker?.email || "",
        getCandidateProfileUrl(candidate, mode),
        getCandidateProjectName(candidate),
        getCandidateProjectLocation(candidate),
        formatStatus(candidate.candidate_status),
        candidate.hiring_mode ? hiringTerms(candidate).label : "",
        ...(mode === "admin" ? [candidate.rate_snapshot ?? "", perDiemValue(candidate.per_diem_snapshot), candidate.payment_type || ""] : []),
        candidate.hiring_mode === "owned" ? "Not applicable" : candidate.placement_fee_paid ? "Paid" : "Pending",
        candidate.placement_fee_invoice_number || "",
        formatDateTime(candidate.updated_at || candidate.created_at),
      ])
    );
  };

  const isClientMode = mode === "client";

  return (
    <>
      <PageStyles />
      {hiringModeDialog}
      {isClientMode ? <UtsClientTopBar /> : null}
      <main className="jobs-test-shell">
        <section className="glass-card hero-card">
          <div className="hero-top">
            <h1 className="hero-title">CTS Jobs Dashboard</h1>
          </div>
        </section>

        {feedback.error ? (
          <section className="glass-card dashboard-card" style={{ borderColor: "#fecaca", color: "#b91c1c", fontWeight: 800 }}>
            {feedback.error}
          </section>
        ) : null}

        <nav className="glass-card projects-tablet-nav" aria-label="Project selection">
          <label>Project or worker view
            <select aria-label="Choose project or worker view" value={activeView.type === "job" ? `job:${activeView.jobId}` : activeView.type === "jobs" ? "jobs" : "candidates"} onChange={(event) => {
              const value = event.target.value;
              if (value.startsWith("job:")) openJobView(value.slice(4));
              else setActiveView(value === "jobs" ? {type:"jobs"} : {type:"candidate",status:"all"});
            }}>
              <option value="candidates">All candidates ({summary.totalCandidates})</option>
              <option value="jobs">All projects ({summary.totalJobs})</option>
              <optgroup label="Projects">
                {jobs.map((job) => <option key={job.id} value={`job:${job.id}`}>{job.level_type || "Untitled job"} · {[job.city,job.state].filter(Boolean).join(", ") || "No location"} · {candidateCounts[job.id] || 0} {candidateCounts[job.id] === 1 ? "worker" : "workers"}</option>)}
              </optgroup>
            </select>
          </label>
        </nav>
        <section className="dashboard-layout">
          <aside className="glass-card side-nav" aria-label="CTS dashboard sections">
            <div className="side-section">
              <div className="side-section-title">Candidates</div>
              <button
                type="button"
                className={`side-nav-btn ${activeView.type === "candidate" && activeView.status === "all" ? "active" : ""}`}
                onClick={() => setActiveView({ type: "candidate", status: "all" })}
              >
                <span className="side-nav-label">All</span>
                <span className="count-badge">{summary.totalCandidates}</span>
              </button>
            </div>

            <div className="side-section">
              <div className="side-section-title">CTS Jobs List</div>
              <button
                type="button"
                className={`side-nav-btn job-nav-btn ${activeView.type === "jobs" ? "active" : ""}`}
                onClick={() => {
                  setJobsListOpen((prev) => !prev);
                  setActiveView({ type: "jobs" });
                }}
                aria-expanded={jobsListOpen}
              >
                <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, overflow: "hidden" }}>
                  <span className="accordion-symbol">{jobsListOpen ? "−" : "+"}</span>
                  <span className="side-nav-label">All ({summary.totalJobs})</span>
                </span>
              </button>

              {jobsListOpen ? (
                <div className="jobs-submenu">
                  {jobs.map((job) => {
                    const active = activeView.type === "job" && activeView.jobId === job.id;
                    return (
                      <button
                        key={job.id}
                        ref={(element) => {
                          if (element) jobNavRefs.current[job.id] = element;
                          else delete jobNavRefs.current[job.id];
                        }}
                        type="button"
                        className={`side-nav-btn job-nav-btn ${active ? "active" : ""}`}
                        onClick={() => openJobView(job.id)}
                        title={job.level_type || "Untitled job"}
                      >
                        <span style={{ minWidth: 0, overflow: "hidden" }}>
                          <span className="side-nav-label">{job.level_type || "Untitled job"}</span>
                          <span className="side-nav-meta">{[job.city, job.state].filter(Boolean).join(", ") || "No location"}</span>
                        </span>
                        <span className="count-badge">{candidateCounts[job.id] || 0}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </aside>

          <section className="glass-card view-panel">
            {activeView.type !== "job" ? (
              <>
                <div className="view-header">
                  <div>
                    <h2 className="view-title">{activeTitle}</h2>
                    {activeSubtitle ? <p className="view-subtitle">{activeSubtitle}</p> : null}
                  </div>
                  <div className="view-actions">
                    {activeView.type === "candidate" ? (
                      <>
                        {mode === "admin" && <SourcingEmail directory={workers}/>}
                        <button className="btn white" type="button" onClick={printCandidateView} disabled={!viewCandidates.length}>
                          <Printer size={15} />
                          Print
                        </button>
                        <button className="btn white" type="button" onClick={exportCandidateCsv} disabled={!viewCandidates.length}>
                          <Download size={15} />
                          CSV
                        </button>
                      </>
                    ) : null}
                    {mode === "admin" && activeView.type === "jobs" ? (
                      <button className="btn dark" type="button" onClick={() => setJobModalOpen(true)}>
                        <Plus size={15} />
                        New Project
                      </button>
                    ) : null}
                  </div>
                </div>

                <SearchToolbar
                  search={search}
                  setSearch={setSearch}
                  resultCount={loading ? "Loading..." : activeView.type === "jobs" ? viewJobs.length : viewCandidates.length}
                  resultType={loading ? "" : "results"}
                  showResultCount={false}
                />
                {activeView.type === "candidate" && activeView.status === "all" ? <MasterMetrics metrics={masterMetrics} statusFilter={candidateStatusFilter} ownedFilter={ownedFilter} onStatusFilter={setCandidateStatusFilter} onOwnedFilter={setOwnedFilter} onClear={() => { setCandidateStatusFilter(""); setOwnedFilter(""); }} /> : null}
              </>
            ) : null}

            {activeView.type !== "jobs" ? (
              <CandidatePrintReport candidates={viewCandidates} title={activeTitle} subtitle={activeSubtitle} />
            ) : null}

            {loading ? (
              <div className="empty-state">
                <Loader2 className="spin" size={18} style={{ marginRight: 8, verticalAlign: "middle" }} />
                Loading CTS dashboard...
              </div>
            ) : activeView.type === "jobs" ? (
              <JobsTable jobs={viewJobs} candidateCounts={candidateCounts} onOpenJob={openJobView} />
            ) : activeView.type === "job" ? (
              <JobDetailView
                key={selectedJob?.id || "job-detail"}
                job={selectedJob}
                candidates={viewCandidates}
                onOpenJob={openJobView}
                mode={mode}
                onAddCandidateClick={() => setCandidateModalOpen(true)}
                addingCandidate={addingCandidate}
                onCandidateChange={updateCandidateField}
                onCandidateSave={saveCandidateField}
                onCandidateDelete={deleteCandidate}
                savingIds={savingIds}
                deletingIds={deletingIds}
                onPlacementPaidToggle={togglePlacementFeePaid}
                onJobSaveField={saveJobField}
                savingJobFields={savingJobFields}
                onJobDelete={deleteJob}
                deletingJob={!!deletingJobIds[selectedJob?.id]}
                onPrintCandidates={printCandidateView}
                onExportCandidates={exportCandidateCsv}
                candidateSort={candidateSort}
                onCandidateSort={changeCandidateSort}
                searchToolbar={(
                  <SearchToolbar
                    search={search}
                    setSearch={setSearch}
                    resultCount={viewCandidates.length}
                    resultType="results"
                  />
                )}
              />
            ) : (
              <CandidateTable
                candidates={viewCandidates}
                onOpenJob={openJobView}
                mode={mode}
                onCandidateChange={updateCandidateField}
                onCandidateSave={saveCandidateField}
                onCandidateDelete={deleteCandidate}
                savingIds={savingIds}
                deletingIds={deletingIds}
                onPlacementPaidToggle={togglePlacementFeePaid}
                sortConfig={candidateSort}
                onSort={changeCandidateSort}
              />
            )}
          </section>
        </section>
      </main>
      <JobFormModal
        open={jobModalOpen && mode === "admin"}
        form={jobForm}
        setForm={setJobForm}
        onClose={() => setJobModalOpen(false)}
        onSave={saveNewJob}
        saving={savingJob}
      />
      <AddCandidateModal
        key={activeView.jobId || "none"}
        error={feedback.error}
        open={candidateModalOpen && mode === "admin" && activeView.type === "job"}
        workers={availableWorkersForJob}
        onAddCandidate={addCandidateToJob}
        onClose={() => setCandidateModalOpen(false)}
        adding={addingCandidate}
      />
      <GoToTopButton />
    </>
  );
}
