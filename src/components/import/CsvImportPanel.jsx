import React, { useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { actingUserName } from "@/lib/permissions";
import { parseCsv, coerceValue } from "@/lib/csv";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import FieldMappingList from "@/components/import/FieldMappingList";
import { syncOvertimeFromOperationLogs } from "@/services/shiftLogService";
import { Upload, FileText, Loader2, CheckCircle2, AlertTriangle } from "lucide-react";

const CHUNK_SIZE = 100;
const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

const WASTE_COLS = [
  "bottle_waste", "jar_waste", "plastic_waste", "pouch_waste", "foil_waste",
  "cup_waste", "tub_waste", "cap_waste", "lid_waste", "packet_waste",
  "shrink_label_waste", "label_waste", "extra_sticker_waste", "carton_box_waste",
];

function normalizeHHMM(timeVal) {
  if (!timeVal) return "";
  const raw = String(timeVal).trim();
  if (!raw || raw === "—") return "";
  const ampm = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (ampm) {
    let h = Number(ampm[1]);
    const min = Number(ampm[2]);
    const period = ampm[3].toUpperCase();
    if (period === "PM" && h < 12) h += 12;
    if (period === "AM" && h === 12) h = 0;
    return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  }
  const hm = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (hm) return `${String(Number(hm[1])).padStart(2, "0")}:${hm[2]}`;
  const d = new Date(raw);
  if (!Number.isNaN(d.getTime())) {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  return raw;
}

function combineDateTime(dateStr, timeVal, startTimeVal) {
  if (!timeVal) return undefined;
  const raw = String(timeVal).trim();
  if (!raw || raw === "—") return undefined;
  // Already ISO datetime
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) return raw;
  const normalized = normalizeHHMM(raw);
  const m = normalized.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m || !dateStr) return raw;
  const [y, mo, da] = String(dateStr).slice(0, 10).split("-").map(Number);
  const h = Number(m[1]);
  const min = Number(m[2]);
  const sec = Number(m[3] || 0);
  const d = new Date(y, mo - 1, da, h, min, sec, 0);
  if (Number.isNaN(d.getTime())) return undefined;
  if (startTimeVal) {
    const sm = normalizeHHMM(startTimeVal).match(/^(\d{1,2}):(\d{2})/);
    if (sm) {
      const sMin = Number(sm[1]) * 60 + Number(sm[2]);
      const eMin = h * 60 + min;
      if (eMin <= sMin) d.setDate(d.getDate() + 1);
    }
  }
  return d.toISOString();
}

function isSummaryOrTestRow(row, rec) {
  const firstCell = String(row[0] || "").trim().toUpperCase();
  if (firstCell === "TOTAL" || firstCell === "GRAND TOTAL" || firstCell === "SUMMARY") return true;
  const prod = String(rec.product_sku || rec.product_name || "").trim().toUpperCase();
  const batch = String(rec.batch_number || "").trim().toUpperCase();
  if (prod === "TEST PRODUCT" || prod === "TEST SAMPLE PRODUCT" || /^TEST\d*$/.test(batch)) return true;
  return false;
}

// Builds the import payload: only mapped fields with a value are sent, so
// entity defaults apply to the rest. Automatically skips TOTAL/test rows,
// normalizes OperationLog times & batch tags, and clamps negative wastage.
function buildRecords({ entity, fields, required, headers, rows, mapping }) {
  const labelOf = (key) => fields.find((f) => f.key === key)?.key || key;
  const records = [];
  const errors = [];
  let ignoredSummary = 0;

  rows.forEach((row, idx) => {
    const firstCell = String(row[0] || "").trim().toUpperCase();
    if (firstCell === "TOTAL" || firstCell === "GRAND TOTAL" || firstCell === "SUMMARY") {
      ignoredSummary++;
      return;
    }

    const rec = {};
    let rowError = null;
    for (const f of fields) {
      const col = mapping[f.key];
      if (!col) continue;
      const raw = row[headers.indexOf(col)];
      if (raw === undefined || raw === "") continue;
      const coerced = coerceValue(f, raw);
      if (coerced.skip) continue;
      if (coerced.error) { rowError = `${f.key}: ${coerced.error}`; break; }
      rec[f.key] = coerced.value;
    }
    if (rowError) { errors.push({ row: idx + 2, error: rowError }); return; }

    if (isSummaryOrTestRow(row, rec)) {
      ignoredSummary++;
      return;
    }

    if (entity === "ShiftLog") {
      const st = String(rec.shift_type || "").trim().toLowerCase();
      rec.shift_type = st.includes("night") ? "Night" : "Morning";
      if (rec.start_time) rec.start_time = normalizeHHMM(rec.start_time);
      if (rec.end_time) rec.end_time = normalizeHHMM(rec.end_time);
      if (rec.batch_number) rec.batch_number = String(rec.batch_number).trim().toUpperCase();
      if (rec.staff_name) {
        const names = String(rec.staff_name)
          .split(",")
          .map((n) => n.trim())
          .filter(Boolean);
        rec.staff_names = names;
        if (!rec.staff_count && names.length) rec.staff_count = names.length;
      }
      if (!rec.staff_count) rec.staff_count = 1;
      if (rec.hourly_ot_rate === undefined) rec.hourly_ot_rate = 12;
      if (rec.break_duration === undefined) rec.break_duration = 1;
      if (!rec.planned_qty && rec.planned_cartons && rec.pcs_per_carton) {
        rec.planned_qty = Number(rec.planned_cartons) * Number(rec.pcs_per_carton);
      }
      let componentSum = 0;
      for (const col of WASTE_COLS) {
        if (rec[col] !== undefined) {
          rec[col] = Math.max(0, Number(rec[col]) || 0);
          componentSum += rec[col];
        }
      }
      if (rec.rejected_qty === undefined || Number(rec.rejected_qty) < componentSum) {
        rec.rejected_qty = componentSum;
      }
      const rawStatus = String(rec.status || "").trim().toLowerCase();
      const allTasks =
        Boolean(rec.task_filled_packed) &&
        Boolean(rec.task_capped) &&
        Boolean(rec.task_label_applied) &&
        Boolean(rec.task_carton_packed);
      rec.status = rawStatus === "complete" || allTasks ? "complete" : "incomplete";
    }

    if (entity === "OperationLog") {
      const rb = String(rec.record_batch || "").trim().toLowerCase();
      rec.record_batch = rb === "legacy" ? "legacy" : "current";
      if (!rec.product_name && rec.product_sku) rec.product_name = rec.product_sku;
      const rawStart = rec.ot_start;
      const rawEnd = rec.ot_end;
      if (rawStart) rec.ot_start = combineDateTime(rec.ot_date, rawStart);
      if (rawEnd) rec.ot_end = combineDateTime(rec.ot_date, rawEnd, rawStart);
      if (rec.hourly_ot_rate === undefined) rec.hourly_ot_rate = 12;
    }

    if (entity === "WastageLog") {
      let componentSum = 0;
      for (const col of WASTE_COLS) {
        if (rec[col] !== undefined) {
          rec[col] = Math.max(0, Number(rec[col]) || 0);
          componentSum += rec[col];
        }
      }
      if (rec.total_waste === undefined || Number(rec.total_waste) < componentSum) {
        rec.total_waste = componentSum;
      }
    }

    const missing = required.filter((k) => rec[k] === undefined || rec[k] === "");
    if (missing.length) { errors.push({ row: idx + 2, error: `Missing required field(s): ${missing.map(labelOf).join(", ")}` }); return; }
    records.push(rec);
  });
  return { records, errors, ignoredSummary };
}

function ResultBanner({ result, label }) {
  const ok = result.created > 0 && result.rowErrors.length === 0;
  const shown = result.rowErrors.slice(0, 15);
  return (
    <div className={`rounded-lg border px-4 py-3 space-y-2 ${ok ? "border-emerald-300 bg-emerald-50" : "border-amber-300 bg-amber-50"}`}>
      <div className="flex items-start gap-2 text-sm">
        {ok ? <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" /> : <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />}
        <span className="text-[#0F294A] font-medium min-w-0 break-words">
          {result.created} added to {label}
          {result.duplicatesSkipped > 0 && `, ${result.duplicatesSkipped} duplicate${result.duplicatesSkipped === 1 ? "" : "s"} skipped`}
          {result.ignoredSummary > 0 && `, ${result.ignoredSummary} summary/test row${result.ignoredSummary === 1 ? "" : "s"} ignored`}
          {result.rowErrors.length > 0 && `, ${result.rowErrors.length} error${result.rowErrors.length === 1 ? "" : "s"}`}
          .
        </span>
      </div>
      {shown.length > 0 && (
        <ul className="text-xs text-[#64748B] space-y-1 max-h-40 overflow-y-auto">
          {shown.map((e, i) => (
            <li key={i} className="break-words">Row {e.row ?? "?"}: {e.error}</li>
          ))}
          {result.rowErrors.length > shown.length && <li>… and {result.rowErrors.length - shown.length} more</li>}
        </ul>
      )}
    </div>
  );
}

// One-time historical CSV import with automatic deduplication against existing
// Supabase records so re-uploading the same file never creates duplicate rows.
export default function CsvImportPanel({ config, onImported }) {
  const { entity, label, fields, required, dedupKey } = config;
  const { user } = useAuth();
  const { toast } = useToast();
  const fileRef = useRef(null);
  const [fileName, setFileName] = useState(null);
  const [headers, setHeaders] = useState([]);
  const [rows, setRows] = useState([]);
  const [mapping, setMapping] = useState({});
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState(null);

  const onFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = null;
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseCsv(reader.result);
      if (!parsed.headers.length || !parsed.rows.length) {
        toast({ title: "Invalid CSV", description: "Needs a header row and at least one data row.", variant: "destructive" });
        return;
      }
      const auto = {};
      const usedHeaders = new Set();
      fields.forEach((f) => {
        const candidates = [f.key, f.key.replace(/_/g, " "), ...(f.aliases || [])].map(norm);
        const hit = parsed.headers.find((h) => !usedHeaders.has(h) && candidates.includes(norm(h)));
        if (hit) usedHeaders.add(hit);
        auto[f.key] = hit || "";
      });
      setHeaders(parsed.headers);
      setRows(parsed.rows);
      setMapping(auto);
      setFileName(file.name);
      setResult(null);
    };
    reader.readAsText(file);
  };

  const runImport = async () => {
    const { records, errors, ignoredSummary } = buildRecords({ entity, fields, required, headers, rows, mapping });
    if (!records.length) {
      setResult({ created: 0, duplicatesSkipped: 0, ignoredSummary, rowErrors: errors });
      return;
    }
    setImporting(true);
    setResult(null);

    // Fetch existing rows to prevent duplicate records in Supabase on re-import
    let toInsert = records;
    let duplicatesSkipped = 0;
    if (typeof dedupKey === "function") {
      try {
        const existing = await base44.entities[entity].list({ sort: "-created_date", limit: 2000, throwOnError: true });
        const existingKeys = new Set((Array.isArray(existing) ? existing : []).map(dedupKey));
        const seenInFile = new Set();
        toInsert = [];
        for (const rec of records) {
          const k = dedupKey(rec);
          if (existingKeys.has(k) || seenInFile.has(k)) {
            duplicatesSkipped++;
            continue;
          }
          seenInFile.add(k);
          toInsert.push(rec);
        }
      } catch (err) {
        setImporting(false);
        toast({
          title: "Could not verify existing records",
          description: err?.message || "Aborted import to prevent duplicate rows. Please try again.",
          variant: "destructive",
        });
        return;
      }
    }

    if (!toInsert.length) {
      setImporting(false);
      setResult({ created: 0, duplicatesSkipped, ignoredSummary, rowErrors: errors });
      return;
    }

    setProgress({ done: 0, total: toInsert.length });
    let created = 0;
    const rowErrors = [...errors];
    if (entity === "ShiftLog") {
      // Import via recordShiftLog so every row mirrors cleanly into OperationLog, OTLog & WastageLog.
      const SHIFT_BATCH = 5;
      for (let i = 0; i < toInsert.length; i += SHIFT_BATCH) {
        const slice = toInsert.slice(i, i + SHIFT_BATCH);
        await Promise.all(
          slice.map(async (rec) => {
            try {
              await base44.functions.invoke("recordShiftLog", { shiftLog: rec });
              created++;
            } catch (err) {
              rowErrors.push({
                row: null,
                error: `${err?.message || String(err)} (${rec.shift_date || ""} · ${rec.product_name || ""})`,
              });
            }
          })
        );
        setProgress({ done: Math.min(i + SHIFT_BATCH, toInsert.length), total: toInsert.length });
      }
    } else {
      for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
        const chunk = toInsert.slice(i, i + CHUNK_SIZE);
        try {
          await base44.entities[entity].bulkCreate(chunk);
          created += chunk.length;
        } catch {
          // A few bad rows can fail a whole batch: retry them one by one so the
          // good rows still get in.
          for (const rec of chunk) {
            try {
              await base44.entities[entity].create(rec);
              created++;
            } catch (err) {
              rowErrors.push({ row: null, error: `${err?.message || String(err)} (${required[0]}: ${rec[required[0]]})` });
            }
          }
        }
        setProgress({ done: Math.min(i + CHUNK_SIZE, toInsert.length), total: toInsert.length });
      }
    }
    if (entity === "OperationLog" && created > 0) {
      await syncOvertimeFromOperationLogs({ force: true, limit: 1500 }).catch(() => {});
    }
    setImporting(false);
    setResult({ created, duplicatesSkipped, ignoredSummary, rowErrors });
    if (created > 0) {
      onImported?.({ entity, created });
    }
    try {
      const now = new Date();
      await base44.entities.AuditLog.create({
        event_time: now.toISOString(),
        event_stamp: now.toISOString().slice(0, 19).replace("T", " "),
        user_name: actingUserName(user) || "—",
        module: "CSV Data Import",
        action: "Imported",
        record_id: label,
        details: `Imported ${created} record(s) into ${label} from ${fileName}`,
        new_value: `${created} created`,
      });
    } catch {
      // The import itself already succeeded; the audit entry must not undo it.
    }
  };

  return (
    <div className="bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
      <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={onFile} disabled={importing} />
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <Button
          onClick={() => fileRef.current?.click()}
          disabled={importing}
          variant="outline"
          className="w-full sm:w-auto min-h-[42px] bg-white border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9] hover:text-[#0F294A]"
        >
          <Upload className="w-4 h-4 mr-1.5" /> Choose CSV
        </Button>
        {fileName && (
          <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-[#64748B] min-w-0 break-all">
            <FileText className="w-4 h-4 text-[#1D4ED8] shrink-0" />
            <span>{fileName} ({rows.length} rows, {headers.length} cols)</span>
          </span>
        )}
      </div>

      {rows.length > 0 && (
        <FieldMappingList
          fields={fields}
          headers={headers}
          mapping={mapping}
          required={required}
          onChange={setMapping}
          disabled={importing}
        />
      )}

      {rows.length > 0 && (
        <Button onClick={runImport} disabled={importing} className="w-full sm:w-auto min-h-[44px] bg-[#0F294A] hover:bg-[#193B68] text-white">
          {importing && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
          {importing ? `Importing ${progress.done} / ${progress.total}...` : `Import ${rows.length} rows to ${label}`}
        </Button>
      )}

      {result && <ResultBanner result={result} label={label} />}
    </div>
  );
}