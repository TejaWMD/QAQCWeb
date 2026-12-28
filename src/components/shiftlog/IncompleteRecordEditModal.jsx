import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Save } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { DEFAULT_EMPLOYEES, calculateNationalityOt, loadEmployees } from "@/lib/employeeList";
import {
  ACTUAL_PACKAGING_LINES,
  normalizePackagingLineName,
  productionLines,
  productNames,
  wasteComponents,
} from "@/lib/shiftLogConstants";
import { BASELINE_PACKAGING_LINES } from "@/lib/baselineCapacityData";
import {
  loadGeneratedBatchOptions,
  loadProductOptions,
} from "@/lib/masterOptions";

const MAX_REASONABLE_SHIFT_HOURS = 12;

const toMinutes = (t) => {
  if (!t || !String(t).includes(":")) return null;
  const [h, m] = String(t).split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
};

const TASK_CHECKLIST = [
  { key: "task_filled_packed", label: "Filled & Packed" },
  { key: "task_capped", label: "Capped" },
  { key: "task_label_applied", label: "Label Applied" },
  { key: "task_carton_packed", label: "Carton Packed" },
];

const toNamesArray = (record) => {
  if (Array.isArray(record.staff_names) && record.staff_names.length) return record.staff_names;
  if (record.staff_name) return record.staff_name.split(",").map((s) => s.trim()).filter(Boolean);
  return [""];
};

export default function IncompleteRecordEditModal({ record, open, onClose, onSaved }) {
  const [form, setForm] = useState(null);
  const [staffNames, setStaffNames] = useState([""]);
  const [saving, setSaving] = useState(false);
  const [opts, setOpts] = useState({ products: [], batches: [], employees: DEFAULT_EMPLOYEES });

  useEffect(() => {
    if (!open || opts.products.length) return;
    Promise.all([loadProductOptions(), loadGeneratedBatchOptions(), loadEmployees().catch(() => DEFAULT_EMPLOYEES)])
      .then(([products, batches, employees]) => setOpts({ products, batches, employees }))
      .catch((err) => {
        console.warn("[IncompleteRecordEditModal] Failed to load options:", err?.message || err);
        toast.error(err?.message || "Could not load product and batch options.");
      });
  }, [open, opts.products.length]);

  useEffect(() => {
    if (!record) return;
    setForm({
      shift_date: record.shift_date || "",
      shift_type: record.shift_type || "Morning",
      production_line: record.production_line || productionLines[0],
      task: record.task || "Carton Packing",
      product_name: record.product_name || "",
      product_type: record.product_type || "",
      batch_number: record.batch_number || "",
      staff_count: record.staff_count ?? 1,
      start_time: record.start_time || "",
      end_time: record.end_time || "",
      break_duration: record.break_duration ?? 1,
      hourly_ot_rate: record.hourly_ot_rate ?? 12,
      planned_qty: record.planned_qty || "",
      actual_output: record.actual_output || "",
      rejected_qty: record.rejected_qty || "",
      task_filled_packed: !!record.task_filled_packed,
      task_capped: !!record.task_capped,
      task_label_applied: !!record.task_label_applied,
      task_carton_packed: !!record.task_carton_packed,
    });
    setStaffNames(toNamesArray(record));
  }, [record]);

  if (!form) return null;

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const status = TASK_CHECKLIST.every((t) => form[t.key]) ? "complete" : "incomplete";

  const packagingLineOptions = (() => {
    const map = new Map();
    const add = (val) => {
      const cleaned = String(val || "").trim();
      if (!cleaned) return;
      const key = cleaned.toUpperCase();
      if (!map.has(key)) map.set(key, cleaned);
    };
    ACTUAL_PACKAGING_LINES.forEach(add);
    opts.products.forEach((p) => add(normalizePackagingLineName(p.line_type)));
    productionLines.forEach(add);
    BASELINE_PACKAGING_LINES.forEach(add);
    add(form.production_line);
    return Array.from(map.values());
  })();

  const handleProductChange = (nextProductName) => {
    const match = opts.products.find(
      (p) =>
        p.product_name === nextProductName ||
        p.product_code === nextProductName ||
        p.label === nextProductName
    );
    const resolvedLine = normalizePackagingLineName(match?.line_type);
    setForm((f) => ({
      ...f,
      product_name: nextProductName,
      production_line: resolvedLine || f.production_line,
    }));
  };

  const startMin = toMinutes(form.start_time);
  const endMin = toMinutes(form.end_time);
  const hasInvalidTimeRange = startMin !== null && endMin !== null && endMin <= startMin;
  const shiftHours = startMin !== null && endMin !== null && endMin > startMin ? (endMin - startMin) / 60 : 0;

  const handleSave = async () => {
    if (hasInvalidTimeRange) {
      toast.error("End Time must be after Start Time.");
      return;
    }
    if (
      shiftHours > MAX_REASONABLE_SHIFT_HOURS &&
      !window.confirm(
        `The entered shift duration is ${shiftHours.toFixed(2)} hours (exceeds ${MAX_REASONABLE_SHIFT_HOURS} hours). Please verify the Start and End times (AM/PM). Save anyway?`
      )
    ) {
      return;
    }
    const cleaned = staffNames.map((n) => n.trim()).filter(Boolean);
    // Overtime is recomputed from the edited times using employee nationality rules;
    // wastage details carry over from the stored record because this modal does not edit them.
    const natOt = calculateNationalityOt({
      start: form.start_time,
      end: form.end_time,
      staffNames: cleaned,
      staffCount: Number(form.staff_count) || cleaned.length || 0,
      employees: opts.employees,
      hourlyRate: Number(form.hourly_ot_rate) || 12,
    });
    const otHours = natOt.effectiveOtHoursPerStaff;
    const compWasteTotal = wasteComponents.reduce((sum, c) => sum + (Number(record[`${c.key}_waste`]) || 0), 0);
    const payload = {
      ...form,
      session_id: record.session_id || undefined,
      ot_duration_hours: Number(otHours.toFixed(2)) || 0,
      planned_cartons: record.planned_cartons ?? 0,
      pcs_per_carton: record.pcs_per_carton ?? 0,
      downtime_min: record.downtime_min ?? 0,
      downtime_remarks: record.downtime_remarks || "",
      ...Object.fromEntries(wasteComponents.map((c) => [`${c.key}_used`, Number(record[`${c.key}_used`]) || 0])),
      ...Object.fromEntries(wasteComponents.map((c) => [`${c.key}_waste`, Number(record[`${c.key}_waste`]) || 0])),
      staff_count: Number(form.staff_count) || 0,
      break_duration: Number(form.break_duration) || 0,
      hourly_ot_rate: Number(form.hourly_ot_rate) || 0,
      planned_qty: Number(form.planned_qty) || 0,
      actual_output: Number(form.actual_output) || 0,
      rejected_qty: compWasteTotal > 0 ? compWasteTotal : (Number(record.rejected_qty) || 0),
      staff_name: cleaned.join(", "),
      staff_names: cleaned,
      status,
    };
    setSaving(true);
    try {
      // Route through the shift log sync so the Operation, Overtime and
      // Wastage records stay linked to this session.
      const res = await base44.functions.invoke("recordShiftLog", { shiftLog: payload, shiftLogId: record.id });
      onSaved && onSaved(res?.data?.shiftLog || { ...record, ...payload });
      onClose();
    } catch (e) {
      toast.error("Save failed: " + (e?.message || "Unknown error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-slate-800">Edit Shift Log</DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5 sm:gap-3">
          <Field label="Date">
            <Input type="date" value={form.shift_date} onChange={(e) => set("shift_date", e.target.value)} className="min-h-[44px] sm:min-h-[40px]" />
          </Field>
          <Field label="Shift">
            <Select value={form.shift_type} onValueChange={(v) => set("shift_type", v)}>
              <SelectTrigger className="min-h-[44px] sm:min-h-[40px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Morning">Morning</SelectItem>
                <SelectItem value="Night">Night</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Packaging Line">
            <SearchableSelect
              value={form.production_line}
              onValueChange={(v) => set("production_line", v)}
              options={packagingLineOptions}
              placeholder="Select line"
              searchPlaceholder="Search line..."
              allowCustom
            />
          </Field>
          <Field label="Product" required>
            <SearchableSelect
              value={form.product_name}
              onValueChange={handleProductChange}
              options={
                opts.products.length
                  ? opts.products.map((p) => ({
                      value: p.product_name,
                      label: p.product_name,
                      sublabel: [p.brand, normalizePackagingLineName(p.line_type)].filter(Boolean).join(" · ") || undefined,
                    }))
                  : productNames
              }
              placeholder="Select product"
              searchPlaceholder="Search product..."
              allowCustom
              showFullOptions
            />
          </Field>
          <Field label="Product Type / Size">
            <Input value={form.product_type} onChange={(e) => set("product_type", e.target.value)} placeholder="e.g. 1L, 200g" className="min-h-[44px] sm:min-h-[40px]" />
          </Field>
          <Field label="Lot # (Batch)" required>
            <SearchableSelect
              value={form.batch_number}
              onValueChange={(v) => set("batch_number", String(v || "").trim().toUpperCase())}
              options={opts.batches}
              placeholder="Select or enter batch..."
              searchPlaceholder="Search or type batch..."
              emptyText="No matching batch. Type to add a custom batch."
              allowCustom
              clearable
              showFullOptions
            />
          </Field>
          <Field label="Staff Count" required>
            <Input type="number" min="1" value={form.staff_count} onChange={(e) => set("staff_count", e.target.value)} className="min-h-[44px] sm:min-h-[40px]" />
          </Field>
          <Field label="Start Time">
            <Input
              type="time"
              value={form.start_time}
              onChange={(e) => set("start_time", e.target.value)}
              className={`min-h-[44px] sm:min-h-[40px] ${hasInvalidTimeRange ? "border-red-400 focus-visible:ring-red-400" : ""}`}
            />
          </Field>
          <Field label="End Time">
            <Input
              type="time"
              value={form.end_time}
              onChange={(e) => set("end_time", e.target.value)}
              className={`min-h-[44px] sm:min-h-[40px] ${hasInvalidTimeRange ? "border-red-400 focus-visible:ring-red-400" : ""}`}
            />
            {hasInvalidTimeRange && (
              <p className="text-[11px] text-red-600 mt-1">End Time must be after Start Time.</p>
            )}
            {!hasInvalidTimeRange && shiftHours > MAX_REASONABLE_SHIFT_HOURS && (
              <p className="text-[11px] text-amber-700 mt-1">
                Duration is {shiftHours.toFixed(2)} hrs (&gt; {MAX_REASONABLE_SHIFT_HOURS} hrs). Please verify AM/PM.
              </p>
            )}
          </Field>
          <Field label="Planned Qty">
            <Input type="number" value={form.planned_qty} onChange={(e) => set("planned_qty", e.target.value)} className="min-h-[44px] sm:min-h-[40px]" />
          </Field>
          <Field label="Actual Output">
            <Input type="number" value={form.actual_output} onChange={(e) => set("actual_output", e.target.value)} className="min-h-[44px] sm:min-h-[40px]" />
          </Field>
        </div>

        <Field label="Staff Names" required>
          <div className="space-y-2">
            {staffNames.map((name, i) => (
              <div key={i} className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <SearchableSelect
                    value={name}
                    onValueChange={(v) => setStaffNames((a) => a.map((n, idx) => idx === i ? v : n))}
                    options={(opts.employees || [])
                      .filter((e) => e.active !== false && e.name)
                      .map((e) => ({ value: e.name, label: e.name, sublabel: e.nationality === "I" ? "IDN (OT > 8pm)" : "NI (OT > 5pm)" }))}
                    placeholder={`Select staff ${i + 1}`}
                    searchPlaceholder="Search staff..."
                    allowCustom
                  />
                </div>
                {staffNames.length > 1 && (
                  <Button variant="ghost" size="icon" onClick={() => setStaffNames((a) => a.filter((_, idx) => idx !== i))} className="text-red-400 hover:text-red-600 h-10 w-10 sm:h-9 sm:w-9 shrink-0">
                    ✕
                  </Button>
                )}
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={() => setStaffNames((a) => [...a, ""])} className="min-h-[40px] sm:min-h-[34px] text-sky-600 border-sky-200 hover:bg-sky-50">
              + Add Name
            </Button>
          </div>
        </Field>

        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Task Checklist</p>
          <div className="grid grid-cols-1 min-[400px]:grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
            {TASK_CHECKLIST.map((t) => (
              <label key={t.key} className="flex items-center gap-2 min-h-[36px] sm:min-h-0 cursor-pointer">
                <Checkbox checked={form[t.key]} onCheckedChange={(c) => set(t.key, c === true)} />
                <span className="text-sm text-slate-700">{t.label}</span>
              </label>
            ))}
          </div>
        </div>

        <DialogFooter className="pt-2">
          <Button variant="outline" onClick={onClose} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px]">Cancel</Button>
          <Button onClick={handleSave} disabled={saving} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-sky-600 hover:bg-sky-700 text-white">
            <Save className="w-4 h-4 mr-1.5" /> {saving ? "Saving..." : "Save Log"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children, required }) {
  return (
    <div>
      <Label className="block text-xs font-medium text-slate-500 mb-1">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </Label>
      {children}
    </div>
  );
}