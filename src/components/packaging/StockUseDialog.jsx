import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { fefoBatch, fmtQty, loadItemBatches, loadProductionOrders, submitStockUse } from "@/lib/packaging";
import { loadMachineOptions } from "@/lib/masterOptions";
import { todayStr } from "@/lib/warehouse";
import { fmtDay } from "@/lib/labels";

const FIELD = "bg-white border-[#E2E8F0] text-[#0F294A]";

export default function StockUseDialog({ open, item, user, threshold = 0, onClose, onSaved }) {
  const [form, setForm] = useState({
    date: todayStr(),
    quantity: "",
    production_order: "",
    production_line: "",
    batch_number: "",
    rack_location: "",
    remarks: "",
  });
  const [orderOptions, setOrderOptions] = useState([]);
  const [lineOptions, setLineOptions] = useState([]);
  const [fefoHint, setFefoHint] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !item) return;
    setForm({
      date: todayStr(),
      quantity: "",
      production_order: "",
      production_line: "",
      batch_number: "",
      rack_location: item.default_rack || "",
      remarks: "",
    });
    setFefoHint(null);
    setError("");
    let active = true;
    Promise.all([
      loadProductionOrders().catch(() => []),
      loadMachineOptions().catch(() => []),
      loadItemBatches(item.id).catch(() => []),
    ]).then(([orders, lines, batches]) => {
      if (!active) return;
      setOrderOptions(orders);
      setLineOptions(lines);
      const suggested = fefoBatch(batches);
      setFefoHint(suggested);
      if (suggested && !item.default_rack && suggested.rack_location) {
        setForm((prev) => ({
          ...prev,
          rack_location: prev.rack_location || suggested.rack_location,
        }));
      }
    });
    return () => { active = false; };
  }, [open, item?.id]);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const qty = Number(form.quantity) || 0;
  const needsApproval = threshold > 0 && qty > threshold;
  const available = Number(item?.quantity) || 0;

  const save = async () => {
    if (!(qty > 0)) return setError("Quantity must be greater than zero.");
    if (qty > available) return setError(`Only ${fmtQty(available)} ${item.unit || ""} in stock.`);
    setError("");
    setSaving(true);
    try {
      const result = await submitStockUse({
        item,
        quantity: qty,
        user,
        threshold,
        extras: {
          movement_date: form.date || todayStr(),
          production_order: form.production_order.trim(),
          production_line: form.production_line.trim(),
          batch_number: form.batch_number.trim().toUpperCase(),
          rack_location: form.rack_location.trim(),
          remarks: form.remarks,
          source: "Stock use",
        },
      });
      onSaved?.(result);
      onClose?.();
    } catch (e) {
      setError(e?.message || "Could not record the stock use.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose?.()}>
      <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] max-h-[88vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-[#0F294A]">Use stock</DialogTitle>
          <DialogDescription className="text-[#64748B] text-sm">
            {item ? `${item.description || item.item_code} · available ${fmtQty(available)} ${item.unit || ""}` : ""}
          </DialogDescription>
        </DialogHeader>

        {fefoHint && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800">
            FEFO suggestion: lot <span className="font-mono font-semibold">{fefoHint.batch_number}</span>
            {fefoHint.expiry_date ? ` (exp ${fmtDay(fefoHint.expiry_date)})` : ""}
            {fefoHint.rack_location ? ` · rack ${fefoHint.rack_location}` : ""}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-widest text-[#64748B] font-semibold">Date *</label>
            <Input type="date" value={form.date} onChange={(e) => set("date", e.target.value)} className={FIELD} />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-widest text-[#64748B] font-semibold">Quantity *</label>
            <Input type="number" min="0" step="0.001" value={form.quantity} onChange={(e) => set("quantity", e.target.value)} placeholder="0" className={FIELD} />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-widest text-[#64748B] font-semibold">Production Order</label>
            <SearchableSelect
              value={form.production_order}
              onValueChange={(v) => {
                const match = orderOptions.find((o) => o.value === v);
                setForm((prev) => ({
                  ...prev,
                  production_order: v,
                  production_line: prev.production_line || match?.machine || "",
                  batch_number: prev.batch_number || match?.batch_number || "",
                }));
              }}
              options={orderOptions}
              placeholder="Optional order..."
              searchPlaceholder="Search order..."
              allowCustom
              clearable
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-widest text-[#64748B] font-semibold">Packaging Line</label>
            <SearchableSelect
              value={form.production_line}
              onValueChange={(v) => set("production_line", v)}
              options={lineOptions}
              placeholder="Optional line..."
              searchPlaceholder="Search line..."
              allowCustom
              clearable
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-widest text-[#64748B] font-semibold">Batch / Lot #</label>
            <Input value={form.batch_number} onChange={(e) => set("batch_number", e.target.value.toUpperCase())} placeholder="Optional batch code" className={FIELD} />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-widest text-[#64748B] font-semibold">Rack</label>
            <Input value={form.rack_location} onChange={(e) => set("rack_location", e.target.value)} placeholder="Optional rack" className={FIELD} />
          </div>
          <div className="sm:col-span-2 space-y-1">
            <label className="text-[10px] uppercase tracking-widest text-[#64748B] font-semibold">Remarks</label>
            <Input value={form.remarks} onChange={(e) => set("remarks", e.target.value)} placeholder="Optional" className={FIELD} />
          </div>
        </div>

        {needsApproval && (
          <p className="text-[11px] text-amber-700">
            {fmtQty(qty)} is above the {fmtQty(threshold)} approval threshold — this issue will be sent to approvals instead of being deducted.
          </p>
        )}
        {error && <p className="text-xs text-rose-600">{error}</p>}

        <DialogFooter className="pt-2">
          <Button type="button" variant="outline" onClick={onClose} className="border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9]">Cancel</Button>
          <Button type="button" onClick={save} disabled={saving} className="bg-[#0F294A] hover:bg-[#193B68] text-white font-semibold">
            {saving ? "Saving..." : needsApproval ? "Send for approval" : "Record use"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
