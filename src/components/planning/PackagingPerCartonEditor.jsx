import React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2 } from "lucide-react";
import { inputClass, selectClass } from "@/components/planning/styles";

// Packaging items used per carton, picked from the Packaging Stock item list.
export default function PackagingPerCartonEditor({ value = [], onChange, items = [] }) {
  const update = (idx, patch) => onChange(value.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  const remove = (idx) => onChange(value.filter((_, i) => i !== idx));

  const pick = (idx, itemId) => {
    const item = items.find((i) => i.id === itemId);
    if (!item) return;
    update(idx, {
      item_id: item.id,
      item_code: item.item_code,
      item_name: item.description || item.item_code,
      unit: item.unit || "",
    });
  };

  const add = () =>
    onChange([...value, { item_id: "", item_code: "", item_name: "", unit: "", quantity: 1 }]);

  return (
    <div className="space-y-2.5">
      {value.length === 0 && (
        <p className="text-xs text-[#64748B]">No packaging items added.</p>
      )}
      {value.map((row, idx) => (
        <div key={idx} className="grid grid-cols-[1fr_auto_44px] sm:grid-cols-[1fr_92px_56px_40px] gap-2 items-center">
          <div className="col-span-3 sm:col-span-1 min-w-0">
            <Select value={row.item_id || undefined} onValueChange={(v) => pick(idx, v)}>
              <SelectTrigger className={selectClass}><SelectValue placeholder="Select packaging item" /></SelectTrigger>
              <SelectContent>
                {items.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.item_code} · {item.description}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Input
            type="number"
            min="0"
            step="any"
            value={row.quantity ?? ""}
            onChange={(e) => update(idx, { quantity: e.target.value === "" ? "" : e.target.value })}
            className={inputClass}
            placeholder="Qty"
          />
          <span className="text-xs text-[#64748B] truncate">{row.unit || "—"}</span>
          <Button variant="ghost" size="icon" onClick={() => remove(idx)} className="h-11 w-11 sm:h-10 sm:w-10 text-[#64748B] hover:text-rose-600 hover:bg-rose-600/10">
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      ))}
      <Button variant="outline" onClick={add} className="w-full min-h-[44px] sm:min-h-[40px] border-dashed border-[#E2E8F0] bg-transparent text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F294A]">
        <Plus className="w-4 h-4 mr-1.5" /> Add packaging item
      </Button>
    </div>
  );
}