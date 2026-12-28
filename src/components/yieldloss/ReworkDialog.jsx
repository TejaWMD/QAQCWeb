import React, { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import Field from "@/components/planning/Field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Checkbox } from "@/components/ui/checkbox";
import { dialogClass, inputClass, selectClass, primaryButton, subtleButton, panelClass, labelClass } from "@/components/planning/styles";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { base44 } from "@/api/base44Client";
import { actingUserName } from "@/lib/permissions";
import { num } from "@/lib/planning";
import { loadMachineOptions } from "@/lib/masterOptions";
import { todayStr } from "@/lib/warehouse";
import {
  DISPOSITIONS, SHIFTS, canApproveRework, fmtKg, logYieldAudit, nextReworkLotId, outputKgFor, reworkPctFor,
} from "@/lib/yieldLoss";

export default function ReworkDialog({ open, onClose, settings, records = [], products = [], yields = [], reworks = [], onSaved }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState({
    rework_date: todayStr(), shift_type: "Morning", production_line: "", source_batch: "", quantity_kg: "",
    reason: "", disposition: "Reprocessed", reused_batch: "", reused_qty_kg: "",
    allergen_concern: false, halal_concern: false, qa_clearance: "Pending", notes: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [machineLines, setMachineLines] = useState([]);

  useEffect(() => {
    if (!open || machineLines.length) return;
    loadMachineOptions()
      .then(setMachineLines)
      .catch((err) => {
        console.warn("[ReworkDialog] Failed to load machine lines:", err?.message || err);
        toast({
          variant: "destructive",
          title: "Could not load production lines",
          description: err?.message || "Please try again.",
        });
      });
  }, [open, machineLines.length]);

  useEffect(() => {
    if (!open) return;
    setError("");
    setForm({
      rework_date: todayStr(), shift_type: "Morning", production_line: "", source_batch: "", quantity_kg: "",
      reason: settings.rework_reasons?.[0] || "Other", disposition: "Reprocessed", reused_batch: "", reused_qty_kg: "",
      allergen_concern: false, halal_concern: false, qa_clearance: "Pending", notes: "",
    });
  }, [open, settings.rework_reasons]);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const sourceRecord = records.find((r) => r.batch_number === form.source_batch) || null;
  const product = products.find((p) => p.id === sourceRecord?.product_id || (sourceRecord?.product_code && p.product_code === sourceRecord.product_code)) || null;
  const yieldRecord = yields.find((y) => y.batch_number === form.source_batch) || null;
  const batchOutputKg =
    num(yieldRecord?.output_kg) ||
    outputKgFor({
      cartons: sourceRecord?.quantity_cartons,
      cartonSize: product?.carton_size || sourceRecord?.pcs_per_carton,
      netWeightG: product?.target_net_weight_g || (num(product?.net_weight_kg) * 1000),
    }) ||
    num(product?.batch_output_kg);
  const pct = reworkPctFor(form.quantity_kg, batchOutputKg);
  const exceeds = batchOutputKg > 0 && pct > num(settings.max_rework_pct);
  const lotId = useMemo(() => nextReworkLotId(reworks, form.rework_date), [reworks, form.rework_date]);

  const batchOptions = useMemo(
    () =>
      records
        .filter((r) => !r.deleted && r.batch_number)
        .map((r) => ({
          value: r.batch_number,
          label: `${r.batch_number} — ${r.product_name || r.product_code || ""}`.trim(),
        })),
    [records]
  );

  const reuseBatchOptions = useMemo(
    () => batchOptions.filter((b) => b.value !== form.source_batch),
    [batchOptions, form.source_batch]
  );

  const save = async () => {
    if (!form.source_batch) return setError("Select the source batch.");
    if (!(num(form.quantity_kg) > 0)) return setError("Enter the rework quantity in kg.");
    if (!form.reason) return setError("Select a rework reason.");
    const effectiveClearance = canApproveRework(user) ? form.qa_clearance : "Pending";
    if (form.disposition === "Reused in new batch") {
      if (!form.reused_batch) return setError("Select the batch the rework is used in.");
      const reusedQty = num(form.reused_qty_kg);
      if (!(reusedQty > 0)) return setError("Enter the quantity used (kg) for the receiving batch.");
      if (reusedQty > num(form.quantity_kg)) return setError("Quantity used (kg) cannot exceed total rework quantity.");
      if ((form.allergen_concern || form.halal_concern) && effectiveClearance !== "Cleared") {
        return setError("Allergen / halal concerns must be QA Cleared before reusing in a new batch.");
      }
    }
    setSaving(true);
    setError("");
    try {
      const payload = {
        rework_lot_id: lotId,
        rework_date: form.rework_date,
        shift_type: form.shift_type,
        production_line: form.production_line || sourceRecord?.machine || "",
        source_batch: form.source_batch,
        product_id: sourceRecord?.product_id || "",
        product_code: sourceRecord?.product_code || "",
        product_name: sourceRecord?.product_name || "",
        quantity_kg: num(form.quantity_kg),
        batch_output_kg: Math.round(batchOutputKg * 100) / 100,
        rework_pct: pct,
        exceeds_max: exceeds,
        reason: form.reason,
        disposition: form.disposition,
        reused_batch: form.disposition === "Reused in new batch" ? form.reused_batch : "",
        reused_qty_kg: form.disposition === "Reused in new batch" ? num(form.reused_qty_kg) : 0,
        allergen_concern: !!form.allergen_concern,
        halal_concern: !!form.halal_concern,
        qa_clearance: effectiveClearance,
        qa_approved_by: effectiveClearance !== "Pending" ? actingUserName(user) : "",
        qa_approved_date: effectiveClearance !== "Pending" ? new Date().toISOString() : "",
        status: effectiveClearance !== "Pending" ? "Closed" : "Open",
        notes: form.notes.trim(),
      };
      const created = await base44.entities.ReworkRecord.create(payload);
      await logYieldAudit({
        user,
        action: "Created",
        recordId: created?.id || lotId,
        details: `Rework ${lotId} from batch ${form.source_batch}: ${fmtKg(payload.quantity_kg)} · ${payload.reason} · ${payload.disposition}${payload.reused_batch ? ` → ${payload.reused_batch}` : ""}`,
        newValue: exceeds ? "Above maximum rework %" : "Within maximum rework %",
      });
      toast({ title: "Rework recorded", description: `${lotId}${exceeds ? " · above the maximum rework %" : ""}` });
      onSaved?.();
      onClose();
    } catch (e) {
      setError(e?.message || "Could not save the rework record.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !saving && onClose()}>
      <DialogContent className={dialogClass}>
        <DialogHeader>
          <DialogTitle className="text-[#0F294A]">New Rework Record · {lotId}</DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Date">
            <Input type="date" value={form.rework_date} onChange={(e) => set("rework_date", e.target.value)} className={inputClass} />
          </Field>
          <Field label="Shift">
            <Select value={form.shift_type} onValueChange={(v) => set("shift_type", v)}>
              <SelectTrigger className={selectClass}><SelectValue /></SelectTrigger>
              <SelectContent>{SHIFTS.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Line">
            <SearchableSelect
              value={form.production_line || ""}
              onValueChange={(v) => set("production_line", v)}
              options={machineLines}
              placeholder="Select line"
              searchPlaceholder="Search line..."
            />
          </Field>
          <Field label="Source batch" className="sm:col-span-2">
            <SearchableSelect
              value={form.source_batch || ""}
              onValueChange={(v) => set("source_batch", v)}
              options={batchOptions}
              placeholder="Select batch"
              searchPlaceholder="Search source batch..."
              allowCustom
            />
          </Field>
          <Field label="Quantity (kg)">
            <Input type="number" min="0" step="0.01" value={form.quantity_kg} onChange={(e) => set("quantity_kg", e.target.value)} className={inputClass} placeholder="0" />
          </Field>
          <Field label="Reason" hint="Managed in Settings">
            <Select value={form.reason || undefined} onValueChange={(v) => set("reason", v)}>
              <SelectTrigger className={selectClass}><SelectValue placeholder="Select reason" /></SelectTrigger>
              <SelectContent>{(settings.rework_reasons || []).map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Disposition">
            <Select value={form.disposition} onValueChange={(v) => set("disposition", v)}>
              <SelectTrigger className={selectClass}><SelectValue /></SelectTrigger>
              <SelectContent>{DISPOSITIONS.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          {form.disposition === "Reused in new batch" && (
            <>
              <Field label="Used in batch">
                <SearchableSelect
                  value={form.reused_batch || ""}
                  onValueChange={(v) => set("reused_batch", v)}
                  options={reuseBatchOptions}
                  placeholder="Select batch"
                  searchPlaceholder="Search receiving batch..."
                  allowCustom
                />
              </Field>
              <Field label="Quantity used (kg)">
                <Input type="number" min="0" step="0.01" value={form.reused_qty_kg} onChange={(e) => set("reused_qty_kg", e.target.value)} className={inputClass} placeholder="0" />
              </Field>
            </>
          )}
        </div>

        <div className={`${panelClass} p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3`}>
          <div><p className={labelClass}>Batch output</p><p className="text-[#0F294A] text-sm font-semibold">{batchOutputKg ? fmtKg(batchOutputKg) : "unknown"}</p></div>
          <div><p className={labelClass}>Rework %</p><p className={`text-sm font-semibold ${exceeds ? "text-rose-600" : "text-emerald-700"}`}>{pct}%</p></div>
          <div><p className={labelClass}>Max allowed</p><p className="text-[#0F294A] text-sm font-semibold">{settings.max_rework_pct}%</p></div>
        </div>
        {exceeds && <p className="text-xs text-rose-600">Exceeds max rework % — will be flagged for QA.</p>}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
          <label className="flex items-center gap-2.5 text-sm sm:text-xs text-[#64748B] min-h-[40px] cursor-pointer">
            <Checkbox checked={form.allergen_concern} onCheckedChange={(v) => set("allergen_concern", !!v)} />
            Allergen concern
          </label>
          <label className="flex items-center gap-2.5 text-sm sm:text-xs text-[#64748B] min-h-[40px] cursor-pointer">
            <Checkbox checked={form.halal_concern} onCheckedChange={(v) => set("halal_concern", !!v)} />
            Halal concern
          </label>
          {canApproveRework(user) ? (
            <Field label="QA clearance">
              <Select value={form.qa_clearance} onValueChange={(v) => set("qa_clearance", v)}>
                <SelectTrigger className={selectClass}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Pending">Pending</SelectItem>
                  <SelectItem value="Cleared">Cleared</SelectItem>
                  <SelectItem value="Rejected">Rejected</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          ) : (
            <p className="text-xs text-amber-700">QA approval required (QA, Manager, or Admin).</p>
          )}
        </div>

        {(form.allergen_concern || form.halal_concern) && (
          <p className="text-xs text-amber-700">QA clearance required before reusing allergen/halal rework.</p>
        )}

        <Field label="Notes">
          <Textarea value={form.notes} onChange={(e) => set("notes", e.target.value)} className={`${inputClass} min-h-[70px]`} placeholder="Optional" />
        </Field>

        {error && <p className="text-sm text-rose-600">{error}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} className={`${subtleButton} w-full sm:w-auto`}>Cancel</Button>
          <Button onClick={save} disabled={saving} className={`${primaryButton} w-full sm:w-auto`}>{saving ? "Saving..." : "Save rework"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}