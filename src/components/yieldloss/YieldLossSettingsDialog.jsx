import React, { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Field from "@/components/planning/Field";
import { dialogClass, inputClass, primaryButton, subtleButton } from "@/components/planning/styles";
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
        details: `Rework settings updated: max rework ${num(form.max_rework_pct)}%, ${rework.length} rework reason(s)`,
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
    <Dialog open={open} onOpenChange={(v) => !v && !saving && onClose()}>
      <DialogContent className={dialogClass}>
        <DialogHeader>
          <DialogTitle className="text-[#0F294A]">Rework Settings</DialogTitle>
        </DialogHeader>

        <div className="space-y-3.5">
          <Field label="Max rework % per batch" hint="Flag lots above this % of batch output">
            <Input type="number" min="0" step="0.1" value={form?.max_rework_pct ?? ""} onChange={(e) => set("max_rework_pct", e.target.value)} className={inputClass} />
          </Field>

          <Field label="Rework reasons" hint="One per line">
            <textarea
              value={form?.rework_reasons_text || ""}
              onChange={(e) => set("rework_reasons_text", e.target.value)}
              className="w-full min-h-[160px] rounded-xl border border-[#efd5b6] bg-white text-[#51426e] text-sm p-3"
            />
          </Field>
        </div>

        <p className="text-xs text-[#64748B]">QA &amp; Admin only · Changes are audit-logged.</p>
        {error && <p className="text-sm text-rose-600">{error}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} className={`${subtleButton} w-full sm:w-auto`}>Cancel</Button>
          <Button onClick={save} disabled={saving} className={`${primaryButton} w-full sm:w-auto`}>{saving ? "Saving..." : "Save settings"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}