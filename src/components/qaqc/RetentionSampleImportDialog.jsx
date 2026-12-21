import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { exportToXlsx } from "@/lib/excelUtils";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { TableScrollBox } from "@/components/ui/TableScrollBox";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload, X } from "lucide-react";

const FIELD_ALIASES = {
  product: [
    "product",
    "product name",
    "item",
    "item name",
    "sku",
    "product code",
    "item code",
    "description",
    "product description",
    "carton description",
    "nama produk",
  ],
  batch_number: [
    "batch no",
    "batch number",
    "batch #",
    "batch",
    "lot",
    "lot no",
    "lot number",
    "lot #",
    "batch id",
  ],
  number_of_sample: [
    "samples",
    "sample",
    "no of samples",
    "no of sample",
    "number of samples",
    "number of sample",
    "sample qty",
    "sample quantity",
    "qty",
    "quantity",
    "pcs",
    "units",
    "count",
  ],
  ph: ["ph", "ph value", "ph level", "p h"],
  brix: ["brix", "brix value", "brix level", "deg brix", "brix %", "brix percent"],
  keep_until: [
    "keep until",
    "keep_until",
    "retention until",
    "retain until",
    "hold until",
    "expiry",
    "expiry date",
    "exp date",
    "best before",
    "discard date",
    "disposal date",
    "due date",
    "date",
  ],
  remarks: ["remarks", "remark", "notes", "note", "comment", "comments", "location"],
};

const normalizeHeader = (raw) =>
  String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[°]/g, "")
    .replace(/[._/\-()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const matchFieldKey = (headerCell) => {
  const norm = normalizeHeader(headerCell);
  if (!norm) return null;
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    if (aliases.includes(norm)) return field;
  }
  return null;
};

const toIsoLocal = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const fmtShortDate = (iso) => {
  if (!iso) return "—";
  const clean = String(iso).slice(0, 10);
  const [y, m, d] = clean.split("-");
  if (y && m && d) return `${d}/${m}/${y}`;
  return String(iso);
};

const parseKeepUntil = (raw, XLSX) => {
  if (raw === null || raw === undefined || raw === "") return "";
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return toIsoLocal(raw);
  }
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 1000 && XLSX?.SSF?.parse_date_code) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, "0")}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
    }
  }
  const s = String(raw).trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    return s.slice(0, 10);
  }
  const dmy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    return toIsoLocal(dt);
  }
  return s;
};

const parseSampleQty = (raw) => {
  if (raw === null || raw === undefined || raw === "") return "";
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.max(0, Math.round(raw));
  }
  const cleaned = String(raw).replace(/,/g, "").trim();
  if (!cleaned) return "";
  const direct = Number(cleaned);
  if (Number.isFinite(direct)) return Math.max(0, Math.round(direct));
  const leading = cleaned.match(/^(\d+(?:\.\d+)?)/);
  if (leading) return Math.max(0, Math.round(Number(leading[1])));
  return "";
};

const parseMeasurement = (raw) => {
  if (raw === null || raw === undefined || raw === "") return "";
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return String(Number(raw.toFixed(4)));
  }
  return String(raw).trim();
};

export default function RetentionSampleImportDialog({
  open,
  onOpenChange,
  resolveProductName,
  onImport,
}) {
  const fileInputRef = useRef(null);
  const [fileName, setFileName] = useState("");
  const [reading, setReading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [parsedRows, setParsedRows] = useState([]);
  const [skippedRows, setSkippedRows] = useState([]);
  const [parseError, setParseError] = useState("");

  useEffect(() => {
    if (!open) {
      setFileName("");
      setReading(false);
      setImporting(false);
      setDragActive(false);
      setParsedRows([]);
      setSkippedRows([]);
      setParseError("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }, [open]);

  const handleDownloadTemplate = async () => {
    try {
      await exportToXlsx("retention_samples_template.xlsx", "Retention Samples", [
        {
          Product: "Sample Product 200G",
          "Batch no.": "DSJ291026A",
          Samples: 2,
          pH: "4.2",
          Brix: "12.5",
          "Keep until": "2027-06-30",
          Remarks: "Stored in retention rack A1",
        },
      ]);
      toast.success("Template downloaded.");
    } catch (err) {
      toast.error(err?.message || "Failed to generate template.");
    }
  };

  const processFile = async (file) => {
    if (!file) return;
    setReading(true);
    setParseError("");
    setParsedRows([]);
    setSkippedRows([]);
    setFileName(file.name);

    try {
      const XLSX = await import("xlsx");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array", cellDates: true });
      const sheetName = wb.SheetNames[0];
      if (!sheetName) {
        setParseError("The uploaded file contains no worksheets.");
        return;
      }
      const ws = wb.Sheets[sheetName];
      const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
      if (!Array.isArray(matrix) || matrix.length === 0) {
        setParseError("No rows found in the file.");
        return;
      }

      // Auto-detect the header row within the first 10 rows
      let headerRowIndex = -1;
      let bestMatchCount = 0;
      const scanLimit = Math.min(matrix.length, 10);
      for (let r = 0; r < scanLimit; r += 1) {
        const row = matrix[r];
        if (!Array.isArray(row)) continue;
        const matched = new Set();
        row.forEach((cell) => {
          const field = matchFieldKey(cell);
          if (field) matched.add(field);
        });
        if (matched.has("product") && matched.size > bestMatchCount) {
          bestMatchCount = matched.size;
          headerRowIndex = r;
        }
      }

      if (headerRowIndex === -1) {
        setParseError(
          "Could not find a 'Product' column header. Expected columns: Product, Batch no., Samples, pH, Brix, Keep until, Remarks."
        );
        return;
      }

      const headerRow = matrix[headerRowIndex] || [];
      const colMap = {};
      headerRow.forEach((cell, colIdx) => {
        const field = matchFieldKey(cell);
        if (field && colMap[field] === undefined) {
          colMap[field] = colIdx;
        }
      });

      const valid = [];
      const skipped = [];
      const stamp = Date.now();

      for (let r = headerRowIndex + 1; r < matrix.length; r += 1) {
        const row = matrix[r];
        if (!Array.isArray(row)) continue;
        const hasAnyValue = row.some((cell) => String(cell ?? "").trim() !== "");
        if (!hasAnyValue) continue;

        const rawProduct = colMap.product !== undefined ? row[colMap.product] : "";
        const productText = String(rawProduct ?? "").trim();
        if (!productText) {
          skipped.push({ rowNum: r + 1, reason: "Missing Product" });
          continue;
        }

        const resolvedProduct =
          typeof resolveProductName === "function" ? resolveProductName(productText) : productText;

        const rawBatch = colMap.batch_number !== undefined ? row[colMap.batch_number] : "";
        const rawSamples = colMap.number_of_sample !== undefined ? row[colMap.number_of_sample] : "";
        const rawPh = colMap.ph !== undefined ? row[colMap.ph] : "";
        const rawBrix = colMap.brix !== undefined ? row[colMap.brix] : "";
        const rawKeepUntil = colMap.keep_until !== undefined ? row[colMap.keep_until] : "";
        const rawRemarks = colMap.remarks !== undefined ? row[colMap.remarks] : "";

        valid.push({
          id: `smp-imp-${stamp}-${valid.length}`,
          product: resolvedProduct || productText,
          batch_number: String(rawBatch ?? "").trim().toUpperCase(),
          number_of_sample: parseSampleQty(rawSamples),
          ph: parseMeasurement(rawPh),
          brix: parseMeasurement(rawBrix),
          keep_until: parseKeepUntil(rawKeepUntil, XLSX),
          remarks: String(rawRemarks ?? "").trim(),
        });
      }

      if (valid.length === 0) {
        setParseError(
          skipped.length > 0
            ? `No valid rows found (${skipped.length} row(s) missing Product).`
            : "No data rows found below the header row."
        );
        setSkippedRows(skipped);
        return;
      }

      setParsedRows(valid);
      setSkippedRows(skipped);
    } catch (err) {
      setParseError(err?.message || "Failed to read spreadsheet. Please upload a valid .xlsx, .xls, or .csv file.");
    } finally {
      setReading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleConfirmImport = async () => {
    if (importing || parsedRows.length === 0) return;
    setImporting(true);
    try {
      const ok = await onImport(parsedRows);
      if (ok) {
        onOpenChange(false);
      }
    } finally {
      setImporting(false);
    }
  };

  const clearSelectedFile = () => {
    setFileName("");
    setParsedRows([]);
    setSkippedRows([]);
    setParseError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !importing && onOpenChange(next)}>
      <DialogContent className="bg-[#111827] border-[#1e293b] text-slate-100 sm:max-w-3xl max-h-[90dvh] flex flex-col overflow-hidden p-4 sm:p-6">
        <DialogHeader className="shrink-0">
          <DialogTitle className="text-white">Import Retention Samples</DialogTitle>
          <p className="text-xs text-slate-400">
            Upload an Excel (.xlsx, .xls) or CSV file. Expected columns: Product, Batch no., Samples, pH, Brix, Keep until, Remarks.
          </p>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-0.5">
          {/* File Picker / Dropzone */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,text/csv"
            className="hidden"
            onChange={(e) => processFile(e.target.files?.[0])}
            disabled={reading || importing}
          />

          {!fileName ? (
            <div className="space-y-3">
              <div
                role="button"
                tabIndex={0}
                onClick={() => !reading && fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" || e.key === " ") && !reading) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const dropped = e.dataTransfer?.files?.[0];
                  if (dropped) processFile(dropped);
                }}
                className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-7 sm:py-9 text-center cursor-pointer transition-colors ${
                  dragActive
                    ? "border-[#fab247] bg-[#f9ca76]/20"
                    : "border-[#bfbcb4] bg-[#fffdf9] hover:border-[#c48044] hover:bg-[#fdf8f1]"
                }`}
              >
                {reading ? (
                  <Loader2 className="w-7 h-7 text-[#51426e] animate-spin" />
                ) : (
                  <Upload className="w-7 h-7 text-[#51426e]" />
                )}
                <span className="text-sm font-semibold text-[#51426e]">
                  {reading ? "Reading spreadsheet..." : "Tap to choose file or drag & drop here"}
                </span>
                <span className="text-xs text-[#756256]">
                  Supports .xlsx, .xls, and .csv files · Preview before saving
                </span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl bg-[#0b1120] border border-[#1e293b] px-3.5 py-2.5">
                <span className="text-xs text-slate-400">Need a formatted spreadsheet template?</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadTemplate}
                  className="w-full sm:w-auto min-h-[40px] sm:min-h-[34px] bg-[#fffdf9] border-[#bfbcb4] text-[#51426e] hover:bg-[#efd5b6]"
                >
                  <Download className="w-3.5 h-3.5 mr-1.5" /> Download template
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Selected file bar */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-xl bg-[#0b1120] border border-[#1e293b] px-3.5 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <FileSpreadsheet className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span className="text-xs font-medium text-slate-100 truncate" title={fileName}>
                    {fileName}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={reading || importing}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex-1 sm:flex-none min-h-[38px] sm:min-h-[32px] text-xs bg-[#fffdf9] border-[#bfbcb4] text-[#51426e] hover:bg-[#efd5b6]"
                  >
                    Change file
                  </Button>
                  <button
                    type="button"
                    disabled={reading || importing}
                    onClick={clearSelectedFile}
                    className="h-9 w-9 sm:h-8 sm:w-8 inline-flex items-center justify-center rounded-lg border border-[#293548] text-slate-400 hover:text-rose-400 hover:bg-[#1e293b] shrink-0"
                    title="Remove file"
                    aria-label="Remove file"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Parse error */}
              {parseError && (
                <div className="flex items-start gap-2 rounded-xl bg-rose-500/15 border border-rose-500/40 px-3.5 py-3 text-xs text-rose-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{parseError}</span>
                </div>
              )}

              {/* Summary badges */}
              {parsedRows.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {parsedRows.length} row{parsedRows.length === 1 ? "" : "s"} ready to import
                  </span>
                  {skippedRows.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 font-medium">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {skippedRows.length} skipped (missing Product)
                    </span>
                  )}
                </div>
              )}

              {/* Mobile responsive card preview (< sm) */}
              {parsedRows.length > 0 && (
                <div className="sm:hidden space-y-2.5">
                  {parsedRows.slice(0, 50).map((row, idx) => (
                    <div
                      key={row.id}
                      className="rounded-xl bg-[#0b1120] border border-[#1e293b] p-3 space-y-1.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-slate-100 leading-snug">{row.product}</p>
                        <span className="text-[10px] text-slate-400 shrink-0">#{idx + 1}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                        <div>
                          <span className="text-slate-400">Batch: </span>
                          <span className="font-mono text-slate-200">{row.batch_number || "—"}</span>
                        </div>
                        <div>
                          <span className="text-slate-400">Samples: </span>
                          <span className="text-slate-200">
                            {row.number_of_sample !== "" ? row.number_of_sample : "—"}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">pH: </span>
                          <span className="text-slate-200">{row.ph || "—"}</span>
                        </div>
                        <div>
                          <span className="text-slate-400">Brix: </span>
                          <span className="text-slate-200">{row.brix || "—"}</span>
                        </div>
                        <div className="col-span-2">
                          <span className="text-slate-400">Keep until: </span>
                          <span className="text-slate-200">{fmtShortDate(row.keep_until)}</span>
                        </div>
                        {row.remarks && (
                          <div className="col-span-2">
                            <span className="text-slate-400">Remarks: </span>
                            <span className="text-slate-300">{row.remarks}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                  {parsedRows.length > 50 && (
                    <p className="text-[11px] text-center text-slate-400 py-1">
                      Showing first 50 of {parsedRows.length} rows. All {parsedRows.length} rows will be imported.
                    </p>
                  )}
                </div>
              )}

              {/* Tablet / Desktop table preview (sm+) */}
              {parsedRows.length > 0 && (
                <div className="hidden sm:block rounded-xl border border-[#1e293b] overflow-hidden">
                  <TableScrollBox maxHeightClass="max-h-[min(42vh,340px)]">
                    <table className="w-full min-w-[640px] text-xs">
                      <thead className="bg-[#0b1120]/60 text-slate-400 border-b border-[#1e293b] whitespace-nowrap">
                        <tr>
                          <th className="text-left px-3 py-2 font-medium">#</th>
                          <th className="text-left px-3 py-2 font-medium">Product</th>
                          <th className="text-left px-3 py-2 font-medium">Batch no.</th>
                          <th className="text-left px-3 py-2 font-medium">Samples</th>
                          <th className="text-left px-3 py-2 font-medium">pH</th>
                          <th className="text-left px-3 py-2 font-medium">Brix</th>
                          <th className="text-left px-3 py-2 font-medium">Keep until</th>
                          <th className="text-left px-3 py-2 font-medium">Remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1e293b]">
                        {parsedRows.slice(0, 100).map((row, idx) => (
                          <tr key={row.id} className="hover:bg-[#1e293b]/30">
                            <td className="px-3 py-2 text-slate-400 whitespace-nowrap">{idx + 1}</td>
                            <td className="px-3 py-2 text-slate-100 font-medium">{row.product}</td>
                            <td className="px-3 py-2 font-mono text-slate-300 whitespace-nowrap">
                              {row.batch_number || "—"}
                            </td>
                            <td className="px-3 py-2 text-slate-200 whitespace-nowrap">
                              {row.number_of_sample !== "" ? row.number_of_sample : "—"}
                            </td>
                            <td className="px-3 py-2 text-slate-200 whitespace-nowrap">{row.ph || "—"}</td>
                            <td className="px-3 py-2 text-slate-200 whitespace-nowrap">{row.brix || "—"}</td>
                            <td className="px-3 py-2 text-slate-300 whitespace-nowrap">
                              {fmtShortDate(row.keep_until)}
                            </td>
                            <td className="px-3 py-2 text-slate-300">{row.remarks || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableScrollBox>
                  {parsedRows.length > 100 && (
                    <div className="px-3 py-2 border-t border-[#1e293b] text-[11px] text-slate-400">
                      Showing first 100 of {parsedRows.length} rows. All {parsedRows.length} rows will be imported.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="pt-2 border-t border-[#1e293b]/60 shrink-0">
          <Button
            type="button"
            variant="outline"
            disabled={importing}
            onClick={() => onOpenChange(false)}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] border-[#293548] bg-transparent text-slate-300 hover:bg-[#1e293b] hover:text-white"
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={reading || importing || parsedRows.length === 0}
            onClick={handleConfirmImport}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-[#51426e] hover:bg-[#3f3257] text-white font-semibold"
          >
            {importing ? (
              <>
                <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Importing...
              </>
            ) : (
              <>
                <Upload className="w-4 h-4 mr-1.5" />
                {parsedRows.length > 0
                  ? `Import ${parsedRows.length} item${parsedRows.length === 1 ? "" : "s"}`
                  : "Import"}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
