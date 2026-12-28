import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { calculateOTMetrics } from "@/lib/otCalculations";
import { loadEmployees } from "@/lib/employeeList";
import { productionLines, taskOptions } from "@/lib/shiftLogConstants";
import { BASELINE_PACKAGING_LINES } from "@/lib/baselineCapacityData";
import { loadProductOptions } from "@/lib/masterOptions";
import { todayStr } from "@/lib/warehouse";

const objectives = ["Regular shift run", "Production Catch-up", "Maintenance", "Cleaning", "Changeover", "Quality Issue", "Trial Run", "To complete the day's order"];

function Field({ label, children }) {
  return (
    <div className="min-w-0">
      <Label className="text-xs text-slate-500 mb-1.5 block">{label}</Label>
      {children}
    </div>
  );
}

function SummaryItem({ label, value, color = "text-slate-800" }) {
  return (
    <div className="bg-white rounded-lg border border-slate-200 px-3 py-2 min-w-0">
      <p className="text-xs text-slate-500 truncate">{label}</p>
      <p className={`text-sm font-semibold ${color}`}>{value}</p>
    </div>
  );
}

const createDefaultForm = () => ({
  ot_date: todayStr(),
  production_line: "",
  product_sku: "",
  task: "",
  staff_count: "1",
  staff_name: "",
  ot_objective: "Production Catch-up",
  ot_start: "",
  ot_end: "",
  hourly_ot_rate: "12",
  planned_ot_qty: "",
  actual_good_output: "",
  rejected_wasted_qty: "",
  downtime_min: "",
  record_batch: "current",
});

const toLocalDatetimeInput = (val) => {
  if (!val) return "";
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(str)) return str;
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str.substring(0, 16);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export default function OperationLogModal({ open, onClose, onSave, editData }) {
  const [formData, setFormData] = useState(createDefaultForm);
  const [opts, setOpts] = useState({ products: [] });
  const [saving, setSaving] = useState(false);
  const [, setEmpRev] = useState(0);

  useEffect(() => {
    if (!open) return;
    loadEmployees()
      .then(() => setEmpRev((v) => v + 1))
      .catch((err) => {
        console.warn("[OperationLogModal] Failed to load employees:", err?.message || err);
      });
    if (opts.products.length) return;
    loadProductOptions()
      .then((products) => setOpts({ products }))
      .catch((err) => {
        console.warn("[OperationLogModal] Failed to load products:", err?.message || err);
        toast.error(err?.message || "Could not load product options.");
      });
  }, [open, opts.products.length]);

  useEffect(() => {
    if (open) {
      if (editData) {
        setFormData({
          ...editData,
          planned_ot_qty: editData.planned_ot_qty || "",
          actual_good_output: editData.actual_good_output ?? "",
          rejected_wasted_qty: editData.rejected_wasted_qty ?? "",
          downtime_min: editData.downtime_min ?? "",
          ot_start: toLocalDatetimeInput(editData.ot_start),
          ot_end: toLocalDatetimeInput(editData.ot_end),
        });
      } else {
        setFormData(createDefaultForm());
      }
    }
  }, [open, editData]);

  const objectiveChoices = formData.ot_objective && !objectives.includes(formData.ot_objective)
    ? [formData.ot_objective, ...objectives]
    : objectives;

  const m = calculateOTMetrics(formData);
  const update = (key, value) => setFormData((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async () => {
    if (saving) return;
    if (!formData.production_line || !formData.product_sku) {
      toast.error("Select a Production Line and Product / SKU.");
      return;
    }
    setSaving(true);
    try {
      await onSave({
        ...formData,
        staff_count: Number(formData.staff_count) || 0,
        hourly_ot_rate: Number(formData.hourly_ot_rate) || 0,
        planned_ot_qty: Number(formData.planned_ot_qty) || 0,
        actual_good_output: Number(formData.actual_good_output) || 0,
        rejected_wasted_qty: Number(formData.rejected_wasted_qty) || 0,
        downtime_min: Number(formData.downtime_min) || 0,
      });
    } catch (err) {
      toast.error(err?.message || "Failed to save operation log.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editData ? "Edit Operation Record" : "New Operation Record"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 sm:space-y-5">
          <div>
            <h4 className="text-sm font-semibold text-slate-700 mb-2.5">Shift Details</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <Field label="Date">
                <Input type="date" value={formData.ot_date} onChange={(e) => update("ot_date", e.target.value)} />
              </Field>
              <Field label="Packaging Line">
                <SearchableSelect
                  value={formData.production_line || ""}
                  onValueChange={(v) => update("production_line", v)}
                  options={Array.from(new Set([...productionLines, ...BASELINE_PACKAGING_LINES]))}
                  placeholder="Select line..."
                  searchPlaceholder="Search line..."
                  allowCustom
                />
              </Field>
              <Field label="Product / SKU">
                <SearchableSelect
                  value={formData.product_sku}
                  onValueChange={(v) => {
                    const prod = opts.products.find((p) => p.product_code === v || p.product_name === v || p.value === v);
                    const resolvedName = prod?.product_name || v;
                    setFormData((prev) => ({
                      ...prev,
                      product_sku: resolvedName,
                      product_name: resolvedName,
                    }));
                  }}
                  options={opts.products.map((p) => ({
                    value: p.product_name || p.product_code,
                    label: p.product_name || p.product_code,
                    sublabel: p.brand,
                  }))}
                  placeholder="Select product..."
                  searchPlaceholder="Search product..."
                  allowCustom
                />
              </Field>
              <Field label="Task">
                <SearchableSelect
                  value={formData.task}
                  onValueChange={(v) => update("task", v)}
                  options={taskOptions}
                  placeholder="Select task..."
                  searchPlaceholder="Search task..."
                  allowCustom
                />
              </Field>
              <Field label="Staff Count">
                <Input type="number" value={formData.staff_count} onChange={(e) => update("staff_count", e.target.value)} />
              </Field>
              <Field label="Name">
                <Input
                  value={formData.staff_name || ""}
                  onChange={(e) => update("staff_name", e.target.value)}
                  placeholder="Staff name..."
                />
              </Field>
              <Field label="Objective">
                <Select value={formData.ot_objective} onValueChange={(v) => update("ot_objective", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {objectiveChoices.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </div>

          <div>
            <h4 className="text-sm font-semibold text-slate-700 mb-2.5">Timing</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <Field label="Start">
                <Input type="datetime-local" value={formData.ot_start} onChange={(e) => update("ot_start", e.target.value)} />
              </Field>
              <Field label="End">
                <Input type="datetime-local" value={formData.ot_end} onChange={(e) => update("ot_end", e.target.value)} />
              </Field>
              <Field label="Hourly Rate (RM)">
                <Input type="number" step="0.01" value={formData.hourly_ot_rate} onChange={(e) => update("hourly_ot_rate", e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-3">
              <SummaryItem label="OT Hours" value={m.ot_duration_hours.toFixed(2)} />
              <SummaryItem label="OT Man-Hours" value={m.ot_man_hours.toFixed(1)} />
              <SummaryItem label="OT Spend" value={`RM ${m.expenditure_ot_man_hr.toFixed(2)}`} color="text-amber-600" />
            </div>
          </div>

          <div>
            <h4 className="text-sm font-semibold text-slate-700 mb-2.5">Production Output</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Field label="Planned Qty">
                <Input type="number" value={formData.planned_ot_qty} onChange={(e) => update("planned_ot_qty", e.target.value)} placeholder="—" />
              </Field>
              <Field label="Good Output">
                <Input type="number" value={formData.actual_good_output} onChange={(e) => update("actual_good_output", e.target.value)} />
              </Field>
              <Field label="Rejected Qty">
                <Input type="number" value={formData.rejected_wasted_qty} onChange={(e) => update("rejected_wasted_qty", e.target.value)} />
              </Field>
              <Field label="Downtime (min)">
                <Input type="number" value={formData.downtime_min} onChange={(e) => update("downtime_min", e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mt-3">
              <SummaryItem label="Yield %" value={`${m.ot_quality_yield_pct.toFixed(1)}%`} color={m.ot_quality_yield_pct >= 95 ? "text-green-600" : "text-red-500"} />
              <SummaryItem label="Variance" value={m.output_variance.toLocaleString()} color={m.output_variance >= 0 ? "text-green-600" : "text-red-500"} />
              <SummaryItem label="Achieve %" value={`${m.achievement_pct.toFixed(1)}%`} color={m.achievement_pct >= 90 ? "text-green-600" : "text-red-500"} />
              <SummaryItem label="Good / Man-Hr" value={m.good_output_per_man_hour.toFixed(1)} />
              <SummaryItem label="Actual UPM" value={m.actual_upm.toFixed(2)} />
              <SummaryItem label="Net Prod (hrs)" value={m.net_productive_ot_hours.toFixed(2)} />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving} className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto">Cancel</Button>
          <Button onClick={handleSubmit} disabled={saving} className="bg-sky-600 hover:bg-sky-700 text-white min-h-[44px] sm:min-h-[40px] w-full sm:w-auto">
            {saving ? "Saving..." : editData ? "Save Changes" : "Save Record"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}