import React from "react";
import { panelClass } from "@/components/planning/styles";
import { TableScrollBox } from "@/components/ui/TableScrollBox";

const when = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

// Every import is kept with its counts.
export default function ImportsTab({ imports = [] }) {
  return (
    <div className={`${panelClass} overflow-hidden`}>
      <TableScrollBox>
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-[#64748B] border-b border-[#E2E8F0]">
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">File</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Imported</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">By</th>
              <th className="text-right font-semibold px-3 py-2.5 whitespace-nowrap">Created</th>
              <th className="text-right font-semibold px-3 py-2.5 whitespace-nowrap">Updated</th>
              <th className="text-right font-semibold px-3 py-2.5 whitespace-nowrap">Warnings</th>
              <th className="text-right font-semibold px-3 py-2.5 whitespace-nowrap">Errors</th>
            </tr>
          </thead>
          <tbody>
            {imports.length === 0 ? (
              <tr><td colSpan={7} className="px-3 py-8 text-center text-[#64748B]">No imports yet.</td></tr>
            ) : imports.map((record) => (
              <tr key={record.id} className="border-b border-[#E2E8F0] hover:bg-[#F1F5F9]">
                <td className="px-3 py-2 text-[#0F294A] max-w-[260px] truncate" title={record.file_name}>
                  <span>{record.file_name}</span>
                  {record.undone && <span className="ml-2 text-[11px] text-[#64748B]">(Undone)</span>}
                </td>
                <td className="px-3 py-2 text-[#64748B] whitespace-nowrap">{when(record.imported_at)}</td>
                <td className="px-3 py-2 text-[#64748B] whitespace-nowrap">{record.imported_by || "—"}</td>
                <td className="px-3 py-2 text-right text-emerald-700 whitespace-nowrap">{record.created_count || 0}</td>
                <td className="px-3 py-2 text-right text-[#1D4ED8] whitespace-nowrap">{record.updated_count || 0}</td>
                <td className="px-3 py-2 text-right text-amber-700 whitespace-nowrap">{record.warnings_count || 0}</td>
                <td className="px-3 py-2 text-right text-rose-600 whitespace-nowrap">{record.errors_count ?? record.skipped_count ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScrollBox>
    </div>
  );
}