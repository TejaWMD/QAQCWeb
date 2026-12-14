import React from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Trash2 } from "lucide-react";

const FIELD = "w-full min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]";

// One stock-in line: item, quantity, batch, rack, expiry.
export default function InLineRow({ line, items, defaultRack, onChange, onRemove, removable }) {
  const item = items.find((i) => i.id === line.item_id);
  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-[#F6F8FC] p-3.5 sm:p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">Line</p>
        {removable && (
          <Button type="button" variant="ghost" size="icon" onClick={onRemove} aria-label="Remove line" className="h-9 w-9 text-rose-600 hover:bg-rose-600/10">
            <Trash2 className="w-4 h-4" />
          </Button>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-3 space-y-1">
          <label className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">Item *</label>
          <Select
            value={line.item_id || undefined}
            onValueChange={(v) => {
              const picked = items.find((i) => i.id === v);
              onChange({ item_id: v, rack_location: line.rack_location || picked?.default_rack || defaultRack || "" });
            }}
          >
            <SelectTrigger className={FIELD}><SelectValue placeholder="Select item" /></SelectTrigger>
            <SelectContent>
              {items.map((i) => (
                <SelectItem key={i.id} value={i.id}>{i.item_code} · {i.description || "—"}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <label className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">Qty {item?.unit ? `(${item.unit})` : ""} *</label>
          <Input type="number" min="0" step="0.001" value={line.quantity} onChange={(e) => onChange({ quantity: e.target.value })} placeholder="0" className={FIELD} />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">Batch / Lot #</label>
          <Input value={line.batch_number || ""} onChange={(e) => onChange({ batch_number: e.target.value.toUpperCase() })} placeholder="Optional" className={FIELD} />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">Rack</label>
          <Input value={line.rack_location || ""} onChange={(e) => onChange({ rack_location: e.target.value })} placeholder={item?.default_rack || "Optional"} className={FIELD} />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">Expiry Date</label>
          <Input type="date" value={line.expiry_date || ""} onChange={(e) => onChange({ expiry_date: e.target.value })} className={FIELD} />
        </div>
        <div className="sm:col-span-2 space-y-1">
          <label className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">Remarks</label>
          <Input value={line.remarks} onChange={(e) => onChange({ remarks: e.target.value })} placeholder="Optional" className={FIELD} />
        </div>
      </div>
    </div>
  );
}