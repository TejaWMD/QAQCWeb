import React from "react";
import { CheckCircle2, XCircle, AlertTriangle } from "lucide-react";
import { panelClass, labelClass } from "@/components/planning/styles";
import { TableScrollBox } from "@/components/ui/TableScrollBox";

const Stat = ({ label, value, tone }) => (
  <div className={`${panelClass} p-3`}>
    <p className={labelClass}>{label}</p>
    <p className={`text-xl font-semibold ${tone}`}>{value}</p>
  </div>
);

// The import report shown once the rows have been saved.
export default function ProductImportReport({ report }) {
  if (!report) return null;
  const { fileName, entries = [], created = 0, updated = 0, errors = 0, warnings = 0 } = report;
  const errorRows = entries.filter((entry) => entry.action === "error");
  const warnRows = entries.filter((entry) => entry.action !== "error" && entry.warnings.length);
  const imported = entries.filter((entry) => entry.action !== "error");

  return (
    <div className="space-y-3.5">
      <div className="flex items-center gap-2 text-sm text-[#0F294A] break-words">
        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" /> {fileName} imported
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 sm:gap-3">
        <Stat label="Imported" value={created + updated} tone="text-emerald-700" />
        <Stat label="Created" value={created} tone="text-[#0F294A]" />
        <Stat label="Updated" value={updated} tone="text-[#1D4ED8]" />
        <Stat label="Warnings" value={warnings} tone="text-amber-700" />
        <Stat label="Errors" value={errors} tone="text-rose-600" />
      </div>

      {warnRows.length > 0 && (
        <div className={`${panelClass} p-3 space-y-1 max-h-36 overflow-y-auto`}>
          <p className={`${labelClass} flex items-center gap-1.5 text-amber-700`}><AlertTriangle className="w-3.5 h-3.5" /> Warnings</p>
          {warnRows.map((entry) => (
            <p key={entry.row} className="text-xs text-[#64748B] break-words">Row {entry.row} · {entry.label}: {entry.warnings.join("; ")}</p>
          ))}
        </div>
      )}

      {errorRows.length > 0 && (
        <div className={`${panelClass} p-3 space-y-1 max-h-36 overflow-y-auto`}>
          <p className={`${labelClass} flex items-center gap-1.5 text-rose-600`}><XCircle className="w-3.5 h-3.5" /> Rejected rows</p>
          {errorRows.map((entry) => (
            <p key={entry.row} className="text-xs text-[#64748B] break-words">Row {entry.row} · {entry.label}: {entry.errors.join("; ")}</p>
          ))}
        </div>
      )}

      <div className={`${panelClass} overflow-hidden`}>
        <TableScrollBox maxHeightClass="max-h-[32vh]">
          <table className="w-full min-w-[700px] text-xs">
            <thead className="sticky top-0 bg-white">
              <tr className="text-[11px] uppercase tracking-wider text-[#64748B] border-b border-[#E2E8F0]">
                <th className="text-left font-semibold px-2.5 py-2 whitespace-nowrap">Row</th>
                <th className="text-left font-semibold px-2.5 py-2 whitespace-nowrap">Item Code</th>
                <th className="text-left font-semibold px-2.5 py-2 whitespace-nowrap">Product Name</th>
                <th className="text-left font-semibold px-2.5 py-2 whitespace-nowrap">Carton Description</th>
                <th className="text-right font-semibold px-2.5 py-2 whitespace-nowrap">Net Fill</th>
                <th className="text-right font-semibold px-2.5 py-2 whitespace-nowrap">Ctn/Batch</th>
                <th className="text-left font-semibold px-2.5 py-2 whitespace-nowrap">Result</th>
              </tr>
            </thead>
            <tbody>
              {imported.map((entry) => (
                <tr key={entry.row} className="border-b border-[#E2E8F0]">
                  <td className="px-2.5 py-2 text-[#64748B] whitespace-nowrap">{entry.row}</td>
                  <td className="px-2.5 py-2 text-[#0F294A] font-medium whitespace-nowrap">{entry.record.product_code}</td>
                  <td className="px-2.5 py-2 text-[#0F294A] max-w-[220px] truncate" title={entry.record.display_name}>{entry.record.display_name || "—"}</td>
                  <td className="px-2.5 py-2 text-[#64748B] max-w-[240px] truncate" title={entry.record.product_name}>{entry.record.product_name}</td>
                  <td className="px-2.5 py-2 text-right text-[#1D4ED8] whitespace-nowrap">{entry.record.net_filling_kg}</td>
                  <td className="px-2.5 py-2 text-right text-[#1D4ED8] whitespace-nowrap">{entry.record.cartons_per_batch}</td>
                  <td className="px-2.5 py-2 text-emerald-700 whitespace-nowrap">{entry.action === "create" ? "Created" : "Updated"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScrollBox>
      </div>
    </div>
  );
}