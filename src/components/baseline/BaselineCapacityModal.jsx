import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { SlidersHorizontal, X } from "lucide-react";
import { loadLineTypeOptions, loadProductOptions } from "@/lib/masterOptions";
import { ACTUAL_PACKAGING_LINES } from "@/lib/shiftLogConstants";
import { BASELINE_PACKAGING_LINES } from "@/lib/baselineCapacityData";

const Section = ({ title, children }) => (
  <div className="mt-5 first:mt-0">
    <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">{title}</p>
    {children}
  </div>
);

const Field = ({ label, children }) => (
  <div className="min-w-0">
    <Label className="text-xs sm:text-sm text-gray-500 font-normal mb-1.5 block">{label}</Label>
    {children}
  </div>
);

const defaults = {
  product_name: "", packing_line_code: "", thermal_state: "", line_setup: "",
  packaging_config_type: "", next_step: "", remark_downtime: "",
  machine_setup_time_min: "", acceptable_downtime_min: "", manpower_req: "",
  unit_per_cycle: "", unit_per_minute: "", theoretical_uph: "", adjusted_uph: "",
  changeover_complexity: "Low", remarks_viscosity: "", remarks_thermal: "", remarks_packaging: "",
};

export default function BaselineCapacityModal({ open, onClose, onSave, editData }) {
  const [form, setForm] = useState(defaults);
  const [saving, setSaving] = useState(false);
  const [opts, setOpts] = useState({ products: [], lines: [] });

  useEffect(() => {
    if (open) setForm(editData ? { ...defaults, ...editData } : defaults);
  }, [open, editData]);

  useEffect(() => {
    if (!open || opts.products.length) return;
    Promise.all([loadProductOptions(), loadLineTypeOptions()])
      .then(([products, dbLines]) => {
        const merged = Array.from(
          new Set([
            ...ACTUAL_PACKAGING_LINES,
            ...BASELINE_PACKAGING_LINES,
            ...(dbLines || []).map((l) => l.value).filter(Boolean),
          ])
        ).sort();
        setOpts({ products, lines: merged.map((v) => ({ value: v, label: v })) });
      })
      .catch((err) => {
        console.warn("[BaselineCapacityModal] Failed to load options:", err?.message || err);
        toast.error(err?.message || "Could not load product and line options.");
      });
  }, [open, opts.products.length]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const handleSave = async () => {
    if (!String(form.product_name || "").trim() || !String(form.packing_line_code || "").trim()) {
      toast.error("Enter Product Name and Packing Line Code.");
      return;
    }
    setSaving(true);
    try {
      const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));
      const upm = num(form.unit_per_minute);
      const theoUph = num(form.theoretical_uph) ?? (upm !== null ? Math.round(upm * 60) : null);
      await onSave({
        ...form,
        machine_setup_time_min: num(form.machine_setup_time_min),
        acceptable_downtime_min: num(form.acceptable_downtime_min),
        manpower_req: num(form.manpower_req),
        unit_per_minute: upm,
        theoretical_uph: theoUph,
        adjusted_uph: num(form.adjusted_uph),
      });
      onClose();
    } catch {
      // Parent onSave already surfaced error toast
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-w-2xl p-0 gap-0 flex flex-col max-h-[90dvh] overflow-hidden [&>button:last-of-type]:hidden">
        <DialogHeader className="shrink-0 bg-gray-900 px-4 sm:px-6 py-3.5 sm:py-4 pr-3 sm:pr-5 flex flex-row items-center justify-between space-y-0 border-b border-slate-800">
          <DialogTitle className="text-white flex items-center gap-2 text-base font-semibold">
            <SlidersHorizontal className="w-5 h-5 shrink-0" />
            {editData ? "Edit Baseline" : "New Baseline"}
          </DialogTitle>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-white/80 hover:text-white min-h-[40px] min-w-[40px] flex items-center justify-center rounded-md hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </DialogHeader>

        <div className="px-4 sm:px-6 py-4 flex-1 min-h-0 overflow-y-auto">
          <Section title="Product & Line">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <Field label="Product Name">
                <SearchableSelect
                  value={form.product_name}
                  onValueChange={(v) => set("product_name", v)}
                  options={opts.products.map((p) => ({
                    value: p.product_name,
                    label: p.product_code ? `${p.product_code} — ${p.product_name}` : p.product_name,
                  }))}
                  placeholder="Select product..."
                  searchPlaceholder="Search product..."
                  allowCustom
                />
              </Field>
              <Field label="Packing Line Code">
                <SearchableSelect
                  value={form.packing_line_code}
                  onValueChange={(v) => set("packing_line_code", v)}
                  options={opts.lines}
                  placeholder="Select line..."
                  searchPlaceholder="Search line..."
                  allowCustom
                />
              </Field>
              <Field label="Thermal / Viscosity"><Input value={form.thermal_state} onChange={(e) => set("thermal_state", e.target.value)} /></Field>
              <Field label="Line Setup"><Input value={form.line_setup} onChange={(e) => set("line_setup", e.target.value)} /></Field>
            </div>
          </Section>

          <Section title="Packaging">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <Field label="Config Type"><Input value={form.packaging_config_type} onChange={(e) => set("packaging_config_type", e.target.value)} /></Field>
              <Field label="Next Step"><Input value={form.next_step} onChange={(e) => set("next_step", e.target.value)} /></Field>
            </div>
          </Section>

          <Section title="Time & Manpower">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
              <Field label="Setup Time (min)"><Input type="number" value={form.machine_setup_time_min} onChange={(e) => set("machine_setup_time_min", e.target.value)} /></Field>
              <Field label="Max Downtime (min)"><Input type="number" value={form.acceptable_downtime_min} onChange={(e) => set("acceptable_downtime_min", e.target.value)} /></Field>
              <Field label="Manpower"><Input type="number" value={form.manpower_req} onChange={(e) => set("manpower_req", e.target.value)} /></Field>
            </div>
          </Section>

          <Section title="Throughput Rates">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 mb-3">
              <Field label="Units / Cycle (UPC)"><Input value={form.unit_per_cycle} onChange={(e) => set("unit_per_cycle", e.target.value)} placeholder="e.g. 6 units/cycle" /></Field>
              <Field label="Units / Min (UPM)"><Input type="number" value={form.unit_per_minute} onChange={(e) => set("unit_per_minute", e.target.value)} /></Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <Field label="Theoretical UPH"><Input type="number" value={form.theoretical_uph} onChange={(e) => set("theoretical_uph", e.target.value)} /></Field>
              <Field label="Adjusted UPH"><Input type="number" value={form.adjusted_uph} onChange={(e) => set("adjusted_uph", e.target.value)} /></Field>
            </div>
          </Section>

          <Section title="Changeover & Remarks">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <Field label="Complexity">
                <Select value={form.changeover_complexity} onValueChange={(v) => set("changeover_complexity", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Low">Low</SelectItem>
                    <SelectItem value="Medium">Medium</SelectItem>
                    <SelectItem value="High">High</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 mt-3">
              <Field label="Viscosity / Flow Remarks"><Textarea rows={2} value={form.remarks_viscosity} onChange={(e) => set("remarks_viscosity", e.target.value)} /></Field>
              <Field label="Thermal / Labeling Remarks"><Textarea rows={2} value={form.remarks_thermal} onChange={(e) => set("remarks_thermal", e.target.value)} /></Field>
              <Field label="Packaging Flow Remarks"><Textarea rows={2} value={form.remarks_packaging} onChange={(e) => set("remarks_packaging", e.target.value)} /></Field>
              <Field label="Downtime Remarks"><Textarea rows={2} value={form.remark_downtime} onChange={(e) => set("remark_downtime", e.target.value)} /></Field>
            </div>
          </Section>
        </div>

        <div className="shrink-0 px-4 sm:px-6 py-3.5 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 border-t border-slate-200">
          <Button type="button" variant="outline" onClick={onClose} className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto">Cancel</Button>
          <Button type="button" onClick={handleSave} disabled={saving} className="bg-sky-600 hover:bg-sky-700 text-white font-semibold min-h-[44px] sm:min-h-[40px] w-full sm:w-auto">
            {saving ? "Saving..." : "Save"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}