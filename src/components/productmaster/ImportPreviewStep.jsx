import React from "react";
import { AlertTriangle, CheckCircle2, Copy, XCircle } from "lucide-react";
import { panelClass, labelClass } from "@/components/planning/styles";
import { TableScrollBox } from "@/components/ui/TableScrollBox";

const ACTION_STYLE = {
  create: "bg-emerald-50 text-emerald-700 border-emerald-300",
  update: "bg-[#EBF3FF] text-[#1D4ED8] border-[#BFD7FF]",
  error: "bg-rose-600/10 text-rose-600 border-rose-300",
};

const badge = (label, value, icon) => (
  <span className="inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded-full border border-[#E2E8F0] text-[#64748B]">
    {icon}{value} {label}
  </span>
);

// Row-level preview: what will be created, updated or rejected.
export default function ImportPreviewStep({ preview }) {
  const { counts, entries = [] } = preview;
  const failed = entries.filter((entry) => entry.action === "error");
  const warned = entries.filter((entry) => entry.action !== "error" && entry.warnings.length);

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap gap-2">
        {badge("new", counts.create, <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />)}
        {badge("update", counts.update, <Copy className="w-3.5 h-3.5 text-[#1D4ED8]" />)}
        {badge("errors", counts.errors, <XCircle className="w-3.5 h-3.5 text-rose-600" />)}
        {badge("warnings", counts.warnings, <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />)}
      </div>

      {failed.length > 0 && (
        <div className={`${panelClass} p-3 space-y-1 max-h-36 overflow-y-auto`}>
          <p className={`${labelClass} text-rose-600`}>Rejected rows</p>
          {failed.map((entry) => (
            <p key={entry.row} className="text-xs text-amber-700 break-words">Row {entry.row} · {entry.label}: {entry.errors.join("; ")}</p>
          ))}
        </div>
      )}

      {warned.length > 0 && (
        <div className={`${panelClass} p-3 space-y-1 max-h-36 overflow-y-auto`}>
          <p className={`${labelClass} text-amber-700`}>Warnings (still imported)</p>
          {warned.map((entry) => (
            <p key={entry.row} className="text-xs text-[#64748B] break-words">Row {entry.row} · {entry.label}: {entry.warnings.join("; ")}</p>
          ))}
        </div>
      )}

      <div className={`${panelClass} overflow-hidden`}>
        <TableScrollBox maxHeightClass="max-h-[38vh]">
          <table className="w-full min-w-[960px] text-xs">
            <thead className="sticky top-0 bg-white">
              <tr className="text-[11px] uppercase tracking-wider text-[#64748B] border-b border-[#E2E8F0]">
                <th className="text-left font-semibold px-2.5 py-2 whitespace-nowrap">Row</th>
                <th className="text-left font-semibold px-2.5 py-2 whitespace-nowrap">Item Code</th>
                <th className="text-left font-semibold px-2.5 py-2 whitespace-nowrap">Product Name</th>
                <th className="text-left font-semibold px-2.5 py-2 whitespace-nowrap">Carton Description</th>
                <th className="text-right font-semibold px-2.5 py-2 whitespace-nowrap">Batch Out (kg)</th>
                <th className="text-right font-semibold px-2.5 py-2 whitespace-nowrap">Pcs</th>
                <th className="text-right font-semibold px-2.5 py-2 whitespace-nowrap">Net Wt</th>
                <th className="text-right font-semibold px-2.5 py-2 whitespace-nowrap">Net Fill</th>
                <th className="text-right font-semibold px-2.5 py-2 whitespace-nowrap">Ctn/Batch</th>
                <th className="text-left font-semibold px-2.5 py-2 whitespace-nowrap">Customer</th>
                <th className="text-left font-semibold px-2.5 py-2 whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.row} className="border-b border-[#E2E8F0]">
                  <td className="px-2.5 py-2 text-[#64748B] whitespace-nowrap">{entry.row}</td>
                  <td className="px-2.5 py-2 text-[#0F294A] font-medium whitespace-nowrap">{entry.record.product_code || "—"}</td>
                  <td className="px-2.5 py-2 text-[#0F294A] max-w-[220px] truncate" title={entry.record.display_name}>{entry.record.display_name || "—"}</td>
                  <td className="px-2.5 py-2 text-[#64748B] max-w-[240px] truncate" title={entry.record.product_name}>{entry.record.product_name || "—"}</td>
                  <td className="px-2.5 py-2 text-right text-[#0F294A] font-medium whitespace-nowrap">{entry.record.batch_output_kg || "—"}</td>
                  <td className="px-2.5 py-2 text-right text-[#64748B] whitespace-nowrap">{entry.record.carton_size || "—"}</td>
                  <td className="px-2.5 py-2 text-right text-[#64748B] whitespace-nowrap">{entry.record.net_weight_kg || "—"}</td>
                  <td className="px-2.5 py-2 text-right text-[#1D4ED8] whitespace-nowrap">{entry.record.net_filling_kg || "—"}</td>
                  <td className="px-2.5 py-2 text-right text-[#1D4ED8] whitespace-nowrap">{entry.record.cartons_per_batch || "—"}</td>
                  <td className="px-2.5 py-2 text-[#64748B] whitespace-nowrap">{entry.record.customer || "—"}</td>
                  <td className="px-2.5 py-2 whitespace-nowrap">
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${ACTION_STYLE[entry.action]}`}>
                      {entry.action}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScrollBox>
      </div>
    </div>
  );
}