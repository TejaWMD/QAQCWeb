import React, { useState } from "react";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { undoImport } from "@/lib/productImportFlow";
import { Undo2 } from "lucide-react";
import { subtleButton, panelClass } from "@/components/planning/styles";
import { TableScrollBox } from "@/components/ui/TableScrollBox";

const when = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

// Every import is kept with its counts and can be undone once.
export default function ImportsTab({ imports = [], user, onReload }) {
  const { toast } = useToast();
  const [pending, setPending] = useState("");
  const [busy, setBusy] = useState("");

  const undo = async (record) => {
    if (pending !== record.id) { setPending(record.id); return; }
    setBusy(record.id);
    try {
      await undoImport({ record, user });
      toast({ title: "Import undone", description: `${record.file_name} reversed.` });
      setPending("");
      await onReload?.();
    } catch (e) {
      toast({ title: "Could not undo", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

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
              <th className="px-3 py-2.5 whitespace-nowrap" />
            </tr>
          </thead>
          <tbody>
            {imports.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-[#64748B]">No imports yet.</td></tr>
            ) : imports.map((record) => (
              <tr key={record.id} className="border-b border-[#E2E8F0] hover:bg-[#F1F5F9]">
                <td className="px-3 py-2 text-[#0F294A] max-w-[240px] truncate" title={record.file_name}>{record.file_name}</td>
                <td className="px-3 py-2 text-[#64748B] whitespace-nowrap">{when(record.imported_at)}</td>
                <td className="px-3 py-2 text-[#64748B] whitespace-nowrap">{record.imported_by || "—"}</td>
                <td className="px-3 py-2 text-right text-emerald-700 whitespace-nowrap">{record.created_count || 0}</td>
                <td className="px-3 py-2 text-right text-[#1D4ED8] whitespace-nowrap">{record.updated_count || 0}</td>
                <td className="px-3 py-2 text-right text-amber-700 whitespace-nowrap">{record.warnings_count || 0}</td>
                <td className="px-3 py-2 text-right text-rose-600 whitespace-nowrap">{record.errors_count ?? record.skipped_count ?? 0}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap">
                  {record.undone ? (
                    <span className="text-xs text-[#64748B]">Undone</span>
                  ) : (
                    <Button variant="outline" onClick={() => undo(record)} disabled={busy === record.id} className={`${subtleButton} min-h-[40px] sm:min-h-[36px] whitespace-nowrap`}>
                      <Undo2 className="w-3.5 h-3.5 mr-1.5" />
                      {pending === record.id ? "Confirm undo" : "Undo"}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScrollBox>
    </div>
  );
}