import React, { useEffect, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Trash2 } from "lucide-react";
import { saveProductSettings } from "@/lib/productMaster";
import { inputClass, subtleButton, primaryButton, dialogClass, labelClass } from "@/components/planning/styles";

const NameList = ({ title, hint, rows, setRows, placeholder }) => {
  const [draft, setDraft] = useState("");

  const add = () => {
    const name = draft.trim();
    if (!name || rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) return;
    setRows([...rows, { name, status: "Active", active: true }]);
    setDraft("");
  };

  return (
    <div className="space-y-2">
      <p className={labelClass}>{title}</p>
      <p className="text-xs text-[#64748B]">{hint}</p>
      <div className="flex gap-2">
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} placeholder={placeholder} className={`${inputClass} min-h-[44px] sm:min-h-[40px] w-full`} />
        <Button type="button" variant="outline" onClick={add} disabled={!draft.trim()} aria-label={`Add ${title}`} className={`${subtleButton} min-h-[44px] sm:min-h-[40px] min-w-[44px] shrink-0`}><Plus className="w-4 h-4" /></Button>
      </div>
      <div className="rounded-xl border border-[#E2E8F0] divide-y divide-[#E2E8F0] max-h-52 overflow-y-auto">
        {rows.length === 0 ? (
          <p className="px-3 py-3 text-xs text-[#64748B]">None yet.</p>
        ) : (
          rows.map((row, index) => (
            <div key={`${row.name}-${index}`} className="flex items-center gap-2 px-3 py-2">
              <span className="flex-1 min-w-0 text-sm text-[#0F294A] truncate">{row.name}</span>
              <select
                value={row.status || "Active"}
                onChange={(e) => setRows(rows.map((entry, i) => (i === index ? { ...entry, status: e.target.value, active: e.target.value === "Active" } : entry)))}
                className="min-h-[38px] sm:min-h-[34px] bg-[#F6F8FC] border border-[#E2E8F0] rounded-lg text-xs text-[#64748B] px-2 py-1"
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
              <button type="button" aria-label={`Remove ${row.name}`} onClick={() => setRows(rows.filter((_, i) => i !== index))} className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-[#64748B] hover:text-rose-600 hover:bg-rose-50 shrink-0">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

// Brands and the customer / channel list used across the master datasheet.
export default function MasterSettingsDialog({ open, onClose, settings, onSaved }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [brands, setBrands] = useState([]);
  const [channels, setChannels] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBrands(settings.brands || []);
    setChannels(settings.channels || []);
  }, [open, settings]);

  const save = async () => {
    setSaving(true);
    try {
      await saveProductSettings({ settings: { ...settings, brands, channels }, user });
      toast({ title: "Master lists saved", description: `${brands.length} brand(s), ${channels.length} channel(s).` });
      onSaved?.();
      onClose();
    } catch (e) {
      toast({ title: "Could not save", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !saving && onClose()}>
      <DialogContent className={dialogClass}>
        <DialogHeader>
          <DialogTitle className="text-[#0F294A]">Product Master Settings</DialogTitle>
          <p className="text-xs text-[#64748B]">Brands and channels for the datasheet (auto-populated on import).</p>
        </DialogHeader>

        <NameList title="Brands" hint="Inactive brands stay in history but hide from dropdowns." rows={brands} setRows={setBrands} placeholder="Add brand" />
        <NameList title="Customers / Channels" hint="Customers or sales channels." rows={channels} setRows={setChannels} placeholder="Add customer or channel" />

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} className={`${subtleButton} min-h-[44px] sm:min-h-[40px] w-full sm:w-auto`}>Cancel</Button>
          <Button type="button" onClick={save} disabled={saving} className={`${primaryButton} min-h-[44px] sm:min-h-[40px] w-full sm:w-auto`}>{saving ? "Saving..." : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}