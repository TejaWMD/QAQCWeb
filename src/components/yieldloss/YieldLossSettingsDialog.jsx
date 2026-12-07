import React, { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Field from "@/components/planning/Field";
import { dialogClass, inputClass, primaryButton, subtleButton, labelClass } from "@/components/planning/styles";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { num } from "@/lib/planning";
import { logYieldAudit, saveYieldSettings } from "@/lib/yieldLoss";

const linesToList = (value) => (value || "").split("\n").map((r) => r.trim()).filter(Boolean);

export default function YieldLossSettingsDialog({ open, onClose, settings, onSaved }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setForm({
      ...settings,
      rework_reasons_text: (settings?.rework_reasons || []).join("\n"),
    });
  }, [open, settings]);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    const rework = linesToList(form.rework_reasons_text);
    if (!rework.length) return setError("Keep at least one rework reason.");
    setSaving(true);
    setError("");
    try {
      await saveYieldSettings({
        settings: {
          ...settings,
          ...form,
          rework_reasons: rework,
          max_rework_pct: num(form.max_rework_pct),
        },
        user,
      });
      await logYieldAudit({
        user,
        action: "Updated",
        recordId: settings?.id || "yield_loss",
        details: `Rework Items Data settings updated: max rework ${num(form.max_rework_pct)}%, ${rework.length} rework reason(s)`,
        oldValue: `${settings?.max_rework_pct}%`,
        newValue: `${num(form.max_rework_pct)}%`,
      });
      toast({ title: "Settings saved", description: "Rework settings and reason list updated." });
      onSaved?.();
      onClose();
    } catch (e) {
      setError(e?.message || "Could not save the settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className={dialogClass}>
        <DialogHeader>
          <DialogTitle className="text-[#0F294A]">Rework Items Data Settings</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <Field label="Max rework % per batch" hint="Flag rework lots exceeding this percentage of batch output">
            <Input type="number" min="0" step="0.1" value={form?.max_rework_pct ?? ""} onChange={(e) => set("max_rework_pct", e.target.value)} className={inputClass} />
          </Field>

          <Field label="Rework reasons" hint="One per line">
            <textarea
              value={form?.rework_reasons_text || ""}
              onChange={(e) => set("rework_reasons_text", e.target.value)}
              className="w-full min-h-[160px] rounded-md border border-[#E2E8F0] bg-[#F6F8FC] text-[#0F294A] text-sm p-2"
            />
          </Field>
        </div>

        <p className={labelClass}>Only QA and Admin can change these values. Every change is written to the Audit Trail Log.</p>
        {error && <p className="text-sm text-rose-600">{error}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} className={subtleButton}>Cancel</Button>
          <Button onClick={save} disabled={saving} className={primaryButton}>{saving ? "Saving..." : "Save settings"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}