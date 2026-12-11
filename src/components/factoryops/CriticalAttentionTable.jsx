import React from "react";
import { Button } from "@/components/ui/button";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { AlertTriangle, FolderOpen } from "lucide-react";
import { fmtDay } from "@/lib/labels";

const STATUS_STYLES = {
  "Overdue": "bg-[#ec532f]/15 text-[#c93b1a] border border-[#ec532f]/40",
  "Pending Verification": "bg-[#f9ca76]/45 text-[#965214] border border-[#fab247]/60",
  "Open": "bg-[#51426e]/12 text-[#51426e] border border-[#51426e]/25",
  "Verified": "bg-[#8eba4e]/22 text-[#466b18] border border-[#8eba4e]/50",
};

export default function CriticalAttentionTable({ items, onOpen }) {
  return (
    <div className="bg-white rounded-3xl border-2 border-[#efd5b6] overflow-hidden shadow-sm">
      <div className="px-5 py-4 border-b border-[#efd5b6] bg-[#fdf7ef] flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2.5 text-[#51426e] text-base font-extrabold">
          <span className="w-8 h-8 rounded-2xl bg-[#ec532f]/15 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4 text-[#ec532f]" />
          </span>
          Attention Required
        </h3>
        <span className="text-xs text-white bg-[#ec532f] rounded-full px-3 py-1 font-extrabold shadow-sm">
          {items.length}
        </span>
      </div>

      {/* Mobile card list */}
      <div className="md:hidden divide-y divide-[#efd5b6] max-h-[60vh] overflow-y-auto">
        {items.length === 0 && (
          <p className="text-center text-[#6e5c52] text-sm py-9 px-4 font-medium">
            All clear for this filter.
          </p>
        )}
        {items.map((item, i) => (
          <div key={i} className="p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[#51426e] text-sm font-bold leading-snug">{item.item}</p>
              <span className={`text-xs font-bold rounded-full px-3 py-0.5 shrink-0 ${STATUS_STYLES[item.status] || STATUS_STYLES["Open"]}`}>
                {item.status}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6e5c52]">
              <span>{item.module} · {item.owner || "—"} · {item.due ? fmtDay(item.due) : "—"}</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onOpen(item)}
                className="h-8 rounded-full bg-[#fdf7ef] border-[#fab247] text-[#51426e] hover:bg-[#f9ca76]/50 text-xs font-bold px-3.5"
              >
                <FolderOpen className="w-3.5 h-3.5 mr-1.5" /> Open
              </Button>
            </div>
          </div>
        ))}
      </div>

      {/* Desktop table */}
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow className="border-[#efd5b6] hover:bg-transparent">
              <TableHead className="text-[#51426e] font-bold">Item</TableHead>
              <TableHead className="text-[#51426e] font-bold">Module</TableHead>
              <TableHead className="text-[#51426e] font-bold">Owner</TableHead>
              <TableHead className="text-[#51426e] font-bold">Due Date</TableHead>
              <TableHead className="text-[#51426e] font-bold">Status</TableHead>
              <TableHead className="text-[#51426e] w-[105px]"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 && (
              <TableRow className="border-[#efd5b6]">
                <TableCell colSpan={6} className="text-center text-[#6e5c52] py-9 font-medium">
                  All clear for this filter.
                </TableCell>
              </TableRow>
            )}
            {items.map((item, i) => (
              <TableRow key={i} className="border-[#efd5b6] hover:bg-[#f9ca76]/20">
                <TableCell className="text-[#51426e] text-sm font-bold">{item.item}</TableCell>
                <TableCell className="text-[#3a2e52] text-sm">{item.module}</TableCell>
                <TableCell className="text-[#3a2e52] text-sm">{item.owner || "—"}</TableCell>
                <TableCell className="text-[#3a2e52] text-sm">{item.due ? fmtDay(item.due) : "—"}</TableCell>
                <TableCell>
                  <span className={`text-xs font-bold rounded-full px-3 py-1 ${STATUS_STYLES[item.status] || STATUS_STYLES["Open"]}`}>
                    {item.status}
                  </span>
                </TableCell>
                <TableCell>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onOpen(item)}
                    className="rounded-full bg-[#fdf7ef] border-[#fab247] text-[#51426e] hover:bg-[#f9ca76]/50 font-bold px-3.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5 mr-1.5" /> Open
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
