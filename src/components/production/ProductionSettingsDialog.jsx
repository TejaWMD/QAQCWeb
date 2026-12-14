import React, { useEffect, useState } from "react";
import { useToast } from "@/components/ui/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2 } from "lucide-react";
import {
  BATCH_PATTERN_DEFAULT, buildBatchCodes, saveProductionSettings,
} from "@/lib/production";
import { inputClass, primaryButton, subtleButton, labelClass } from "@/components/planning/styles";

const TOKEN_HELP = [
  ["{CODE}", "product code"],
  ["{DDMMYY}", "production date (DDMMYY)"],
  ["{YYMMDD}", "short date"],
  ["{LETTER}", "A, B, C…"],
  ["{SEQ}", "01, 02, 03…"],
];

// Batch number pattern, editable per plant. The preview uses a sample product
// code and today's date so the result is visible before saving.
export default function ProductionSettingsDialog({ open, onClose, settings, user, onSaved }) {
  const { toast } = useToast();
  const [pattern, setPattern] = useState(BATCH_PATTERN_DEFAULT);
  const [defaultCph, setDefaultCph] = useState(300);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPattern(settings?.batch_pattern || BATCH_PATTERN_DEFAULT);
    setDefaultCph(settings?.default_cph || 300);
    setSaving(false);
  }, [open, settings]);

  const normalPreview = buildBatchCodes({
    code: "RCE",
    plannedStart: new Date().toISOString(),
    count: 5,
    pattern: pattern || BATCH_PATTERN_DEFAULT,
  }).join(", ");

  const exceptionPreview = buildBatchCodes({
    code: "RCP",
    plannedStart: new Date().toISOString(),
    count: 3,
    pattern: pattern || BATCH_PATTERN_DEFAULT,
    forceUniquePerBatch: true,
  }).join(", ");

  const save = async () => {
    setSaving(true);
    try {
      await saveProductionSettings({ settings: { id: settings?.id, batch_pattern: pattern, default_cph: defaultCph }, user });
      toast({ title: "Production settings saved", description: `Batch pattern set to ${pattern || BATCH_PATTERN_DEFAULT}.` });
      onSaved?.();
      onClose();
    } catch (e) {
      toast({ title: "Could not save the settings", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] max-w-lg max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-[#0F294A]">Production Settings</DialogTitle>
          <p className="text-xs text-[#64748B]">Applies to new orders.</p>
        </DialogHeader>

        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <label className={labelClass}>Batch number pattern</label>
            <Input value={pattern} onChange={(e) => setPattern(e.target.value)} className={inputClass} placeholder={BATCH_PATTERN_DEFAULT} />
            <p className="text-xs text-[#64748B]">
              Daily sequence: <span className="text-[#1D4ED8] font-mono break-all">{normalPreview}</span>
            </p>
            <p className="text-xs text-[#64748B]">
              Per-batch (Rasto 200g/220g/350g): <span className="text-[#1D4ED8] font-mono break-all">{exceptionPreview}</span>
            </p>
          </div>

          <div className="rounded-lg border border-[#E2E8F0] bg-white p-2.5">
            <p className="text-[10px] uppercase tracking-widest text-[#64748B] font-semibold mb-1.5">Tokens</p>
            <div className="flex flex-wrap gap-1.5">
              {TOKEN_HELP.map(([token, label]) => (
                <button
                  key={token}
                  type="button"
                  onClick={() => setPattern((p) => `${p || ""}${token}`)}
                  className="min-h-[34px] text-xs px-2.5 py-1 rounded-lg bg-[#EBF3FF] text-[#1D4ED8] border border-[#BFD7FF] hover:bg-[#DCEBFF]"
                >
                  {token} <span className="text-[#64748B]">{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className={labelClass}>Default capacity (cartons / hour)</label>
            <Input type="number" min="1" value={defaultCph} onChange={(e) => setDefaultCph(e.target.value)} className={inputClass} />
            <p className="text-xs text-[#64748B]">Fallback when machine capacity is unset.</p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setPattern(BATCH_PATTERN_DEFAULT)} className={`${subtleButton} w-full sm:w-auto`} disabled={saving}>Reset</Button>
          <Button onClick={save} disabled={saving} className={`${primaryButton} w-full sm:w-auto`}>
            {saving && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}