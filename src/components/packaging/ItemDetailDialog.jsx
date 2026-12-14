import React, { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fefoBatch, fmtQty, loadItemBatches } from "@/lib/packaging";
import { fmtDay } from "@/lib/labels";

// Batch and rack breakdown for one item, with expiry dates and the FEFO pick.
export default function ItemDetailDialog({ open, item, onClose }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !item) return;
    let active = true;
    setLoading(true);
    setError("");
    loadItemBatches(item.id)
      .then((res) => { if (active) setRows(res); })
      .catch((err) => {
        if (active) {
          setRows([]);
          setError(err?.message || "Could not load batch breakdown.");
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, item?.id]);

  const suggested = fefoBatch(rows);
  const total = rows.reduce((s, r) => s + r.quantity, 0);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose?.()}>
      <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-[#0F294A]">{item?.item_code} · Batch &amp; Rack</DialogTitle>
          <DialogDescription className="text-[#64748B] text-sm">
            {item?.description} · {fmtQty(total)} {item?.unit || ""} ({rows.filter((r) => r.quantity > 0).length} lots)
          </DialogDescription>
        </DialogHeader>

        {suggested && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            FEFO pick: <span className="font-mono font-semibold">{suggested.batch_number}</span>
            {suggested.expiry_date ? ` (exp ${fmtDay(suggested.expiry_date)})` : ""} · Rack {suggested.rack_location || "—"}
          </div>
        )}

        {error && <p className="text-xs text-rose-600">{error}</p>}

        <div className="rounded-xl border border-[#E2E8F0] overflow-x-auto">
          <Table className="min-w-[440px]">
            <TableHeader>
              <TableRow className="border-[#E2E8F0] hover:bg-transparent">
                <TableHead className="text-[#64748B] whitespace-nowrap">Batch</TableHead>
                <TableHead className="text-[#64748B] whitespace-nowrap">Rack</TableHead>
                <TableHead className="text-[#64748B] whitespace-nowrap">Expiry</TableHead>
                <TableHead className="text-[#64748B] text-right whitespace-nowrap">Quantity</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && (
                <TableRow><TableCell colSpan={4} className="text-[#64748B] text-center py-6">Loading…</TableCell></TableRow>
              )}
              {!loading && rows.length === 0 && (
                <TableRow><TableCell colSpan={4} className="text-[#64748B] text-center py-6">No stock movements yet.</TableCell></TableRow>
              )}
              {!loading && rows.map((r) => (
                <TableRow key={r.key} className="border-[#E2E8F0] hover:bg-[#F1F5F9]">
                  <TableCell className="text-[#0F294A] whitespace-nowrap">{r.batch_number || "—"}</TableCell>
                  <TableCell className="text-[#64748B] whitespace-nowrap">{r.rack_location || "—"}</TableCell>
                  <TableCell className="text-[#64748B] whitespace-nowrap">{r.expiry_date ? fmtDay(r.expiry_date) : "—"}</TableCell>
                  <TableCell className={`text-right font-medium whitespace-nowrap ${r.quantity > 0 ? "text-[#0F294A]" : "text-[#64748B]"}`}>
                    {fmtQty(r.quantity)} {item?.unit || ""}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </DialogContent>
    </Dialog>
  );
}