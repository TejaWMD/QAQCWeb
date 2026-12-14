import React, { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus, X } from "lucide-react";
import RackSettingsCard from "@/components/warehouse/RackSettingsCard";
import { PACKAGING_SETTINGS_KEY, USE_THRESHOLD_DEFAULT, loadPackagingSettings } from "@/lib/packaging";

const FIELD = "w-full min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]";

// Categories, racks and the issue-approval threshold for Packaging Stock.
export default function PackagingSettingsDialog({ open, initialTab = "categories", updatedBy, onClose, onSaved }) {
  const [docId, setDocId] = useState("");
  const [categories, setCategories] = useState([]);
  const [threshold, setThreshold] = useState(String(USE_THRESHOLD_DEFAULT));
  const [newCategory, setNewCategory] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setNewCategory("");
    loadPackagingSettings()
      .then((s) => {
        setDocId(s.id);
        setCategories(s.categories);
        setThreshold(String(s.threshold));
      })
      .catch((e) => setError(e?.message || "Could not load current settings."));
  }, [open]);

  const save = async () => {
    if (!categories.length) return setError("Keep at least one category.");
    setSaving(true);
    setError("");
    try {
      const payload = {
        key: PACKAGING_SETTINGS_KEY,
        categories,
        use_approval_threshold: Math.max(0, Number(threshold) || 0),
        updated_by: updatedBy || "",
      };
      if (docId) await base44.entities.PackagingSettings.update(docId, payload);
      else {
        const created = await base44.entities.PackagingSettings.create(payload);
        setDocId(created.id);
      }
      onSaved?.();
      onClose?.();
    } catch (e) {
      setError(e?.message || "Could not save the settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose?.()}>
      <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-[#0F294A]">Stock Settings</DialogTitle>
          <DialogDescription className="text-[#64748B] text-sm">
            Categories, racks, and approval threshold.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue={initialTab}>
          <TabsList className="bg-white border border-[#E2E8F0] w-full sm:w-auto grid grid-cols-3 sm:inline-flex h-auto p-1 gap-1">
            <TabsTrigger value="categories" className="min-h-[40px] text-xs sm:text-sm">Categories</TabsTrigger>
            <TabsTrigger value="racks" className="min-h-[40px] text-xs sm:text-sm">Racks</TabsTrigger>
            <TabsTrigger value="thresholds" className="min-h-[40px] text-xs sm:text-sm">Thresholds</TabsTrigger>
          </TabsList>

          <TabsContent value="categories" className="mt-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <Input
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="New category"
                className={FIELD}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  const value = newCategory.trim();
                  if (!value || categories.includes(value)) return;
                  setCategories((prev) => [...prev, value]);
                  setNewCategory("");
                }}
              />
              <Button
                type="button"
                onClick={() => {
                  const value = newCategory.trim();
                  if (!value || categories.includes(value)) return;
                  setCategories((prev) => [...prev, value]);
                  setNewCategory("");
                }}
                className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto shrink-0 bg-[#0F294A] hover:bg-[#193B68] text-white"
              >
                <Plus className="w-4 h-4 mr-1" /> Add
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              {categories.map((c) => (
                <span key={c} className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-white pl-3 pr-1.5 py-1 text-xs text-[#64748B]">
                  {c}
                  <button
                    type="button"
                    aria-label={`Remove ${c}`}
                    onClick={() => setCategories((prev) => prev.filter((x) => x !== c))}
                    className="p-1 rounded-full text-[#64748B] hover:text-rose-600 hover:bg-rose-50"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="racks" className="mt-4">
            <RackSettingsCard />
          </TabsContent>

          <TabsContent value="thresholds" className="mt-4 space-y-2">
            <div className="space-y-1.5">
              <label className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">Issue Approval Threshold</label>
              <Input type="number" min="0" value={threshold} onChange={(e) => setThreshold(e.target.value)} className={FIELD} />
              <p className="text-xs text-[#64748B]">Issues above this qty require approval (0 = disabled).</p>
            </div>
          </TabsContent>
        </Tabs>

        {error && <p className="text-xs text-rose-600">{error}</p>}

        <DialogFooter className="pt-2">
          <Button type="button" variant="outline" onClick={onClose} className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9]">Close</Button>
          <Button type="button" onClick={save} disabled={saving} className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto bg-[#0F294A] hover:bg-[#193B68] text-white font-semibold">
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}