import React, { useEffect, useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Loader2, Plus, Trash2, Clock, ListOrdered, Flame, Save,
  Pencil, Check, RotateCcw, AlertTriangle, ArrowLeft, CheckCircle2,
} from "lucide-react";
import { eventStamp, todayStr } from "@/lib/warehouse";
import { actingUserName } from "@/lib/permissions";
import { fmtDay } from "@/lib/labels";
import { num } from "@/lib/planning";
import { productDisplayName } from "@/lib/productMaster";
import {
  addMinutes, batchCount, buildBatchCodes, capacityOf, fmtDateTime, fmtQty, fmtTime,
  fromLocalInput, invalidateOrdersCache, localDateStr, nextOrderNumber, runMinutes, suggestedMachine,
} from "@/lib/production";
import { inputClass, primaryButton, subtleButton, labelClass } from "@/components/planning/styles";

const AUTO_PRIORITY = ["High", "Medium", "Low"];

const PRIORITY_BADGE = {
  Critical: { bg: "bg-rose-50", text: "text-rose-700", border: "border-rose-200", dot: "bg-rose-500" },
  High: { bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200", dot: "bg-amber-500" },
  Medium: { bg: "bg-blue-50", text: "text-blue-700", border: "border-blue-200", dot: "bg-blue-500" },
  Low: { bg: "bg-slate-100", text: "text-slate-600", border: "border-slate-200", dot: "bg-slate-400" },
  Normal: { bg: "bg-slate-100", text: "text-slate-600", border: "border-slate-200", dot: "bg-slate-400" },
};

let seq = 0;
const blankRow = () => ({
  key: `row_${++seq}`,
  productId: "",
  cartons: "1",
  critical: false,
  startTime: "",
  cookingHoursOverride: "",
  customBatchNo: "",
  editingBatchNo: false,
  batchDraft: "",
});

const parseBatchCodesInput = (raw) => {
  const seen = new Set();
  const out = [];
  String(raw || "")
    .split(/[,\n]+/)
    .forEach((part) => {
      const clean = part.trim().toUpperCase();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      out.push(clean);
    });
  return out;
};

// Generate Order (V2):
// Only info entered: Today's Date, Delivery Date, Product (Item Description), Cartons Needed, and Priority.
// Critical items are scheduled first; remaining items sort by longest cooking time first
// (auto-distributing High -> Medium -> Low priority in the Production Sequence preview).
export default function GenerateOrderDialog({
  open,
  onClose,
  onSaved,
  products = [],
  machines = [],
  orders = [],
  settings,
  user,
}) {
  const { toast } = useToast();
  const [todayDate, setTodayDate] = useState(todayStr());
  const [startTime, setStartTime] = useState("08:00");
  const [deliveryDate, setDeliveryDate] = useState("");
  const [items, setItems] = useState([blankRow()]);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTodayDate(todayStr());
    setStartTime("08:00");
    setDeliveryDate("");
    setItems([blankRow()]);
    setConfirming(false);
    setSaving(false);
  }, [open]);

  const productOptions = useMemo(() => {
    return [...products]
      .sort((a, b) => (a.product_name || "").localeCompare(b.product_name || "", undefined, { sensitivity: "base" }))
      .map((p) => ({
        value: p.id,
        label: [p.product_name, p.product_code].filter(Boolean).join(" · "),
        sublabel: productDisplayName(p) || p.brand || undefined,
      }));
  }, [products]);

  const setItem = (key, patch) =>
    setItems((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const removeItem = (key) =>
    setItems((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));

  const startBatchEdit = (key, initialText) => {
    setItem(key, {
      editingBatchNo: true,
      batchDraft: initialText || "",
    });
  };

  const commitBatchEdit = (key, draftValue, suggestedText) => {
    const parsed = parseBatchCodesInput(draftValue);
    const normalized = parsed.join(", ");
    setItem(key, {
      customBatchNo: !normalized || normalized === suggestedText ? "" : normalized,
      editingBatchNo: false,
      batchDraft: "",
    });
  };

  const cancelBatchEdit = (key) => {
    setItem(key, {
      editingBatchNo: false,
      batchDraft: "",
    });
  };

  const resetBatchNo = (key) => {
    setItem(key, {
      customBatchNo: "",
      editingBatchNo: false,
      batchDraft: "",
    });
  };

  const handleProductChange = (key, nextId) => {
    if (!nextId) {
      setItem(key, { productId: "", customBatchNo: "", editingBatchNo: false, batchDraft: "" });
      return;
    }
    const existing = items.find((r) => r.productId === nextId && r.key !== key);
    if (existing) {
      const current = items.find((r) => r.key === key);
      const product = products.find((p) => p.id === nextId);
      const name = product?.product_name || "This product";
      if (window.confirm(`"${name}" is already selected (${existing.cartons || 0} cartons). Combine cartons into that row?`)) {
        const merged = (num(existing.cartons) || 0) + (num(current?.cartons) || 1);
        setItems((prev) => {
          const updated = prev.map((r) => (r.key === existing.key ? { ...r, cartons: String(merged) } : r));
          return updated.length > 1 ? updated.filter((r) => r.key !== key) : updated;
        });
        return;
      }
    }
    setItem(key, { productId: nextId, customBatchNo: "", editingBatchNo: false, batchDraft: "" });
  };

  // Single source of truth for per-row calculations (used in both Order Items & Production Sequence).
  const computedRows = useMemo(() => {
    return items.map((row) => {
      const product = products.find((p) => p.id === row.productId) || null;
      const cartons = num(row.cartons);
      if (!product) return { ...row, valid: false, cartons, product: null };

      const machine = suggestedMachine(product, machines) || machines[0] || null;
      const cph = capacityOf(machine, settings);

      const netFillingPerCarton =
        num(product.net_filling_kg) ||
        (num(product.carton_size) * (num(product.net_weight_kg) || (num(product.target_net_weight_g) / 1000))) ||
        0;
      const requiredKg = Number((cartons * netFillingPerCarton).toFixed(1));

      const batchYieldKg = num(product.batch_output_kg);
      const cartonsPerBatch =
        num(product.cartons_per_batch) ||
        num(product.standard_batch_cartons);

      let batches = 1;
      if (batchYieldKg > 0 && requiredKg > 0) {
        batches = Math.max(1, Math.ceil(requiredKg / batchYieldKg));
      } else if (cartonsPerBatch > 0 && cartons > 0) {
        batches = Math.max(1, Math.ceil(cartons / cartonsPerBatch));
      } else {
        batches = batchCount(product, cartons) || 1;
      }

      const unitCookHr =
        num(product.cooking_time_hr) ||
        (num(product.cooking_time_min) ? num(product.cooking_time_min) / 60 : 0);

      const autoCookingHours = unitCookHr > 0
        ? Number((unitCookHr * batches).toFixed(1))
        : Number(((runMinutes(cartons, cph) || 60) / 60).toFixed(1));
      const overrideHr = Number(row.cookingHoursOverride);
      const cookingHours =
        row.cookingHoursOverride !== "" && Number.isFinite(overrideHr) && overrideHr > 0
          ? Number(overrideHr.toFixed(2))
          : autoCookingHours;

      const displayName = productDisplayName(product) || "—";
      const incomplete = !(netFillingPerCarton > 0) && !(unitCookHr > 0);

      return {
        ...row,
        valid: cartons > 0,
        incomplete,
        product,
        displayName,
        machine,
        cph,
        cartons,
        batches,
        autoCookingHours,
        cookingHours,
        requiredKg,
      };
    });
  }, [items, products, machines, settings]);

  // Sorted: manually-marked Critical first, then longest cooking time first (auto-assigning High / Medium / Low).
  // Pre-computes each order's planned start/end and suggested/effective batch number(s).
  const sequence = useMemo(() => {
    let nonCrit = 0;
    const sorted = computedRows
      .filter((r) => r.valid)
      .sort((a, b) => {
        if (!!a.critical !== !!b.critical) return a.critical ? -1 : 1;
        return b.cookingHours - a.cookingHours || b.batches - a.batches;
      })
      .map((r) => {
        const priority = r.critical
          ? "Critical"
          : AUTO_PRIORITY[Math.min(nonCrit, AUTO_PRIORITY.length - 1)];
        if (!r.critical) nonCrit += 1;
        return { ...r, priority };
      });

    const tankDay = String(todayDate || todayStr()).slice(0, 10);
    const baseStartIso = fromLocalInput(`${tankDay}T${startTime || "08:00"}`);
    const nextStartByTank = new Map();
    const runningOrders = [...orders];

    const existingActiveCodes = new Set();
    (orders || []).forEach((o) => {
      if (!o || o.deleted || o.status === "Cancelled") return;
      (Array.isArray(o.batch_codes) ? o.batch_codes : []).forEach((code) => {
        const clean = String(code || "").trim().toUpperCase();
        if (clean) existingActiveCodes.add(clean);
      });
    });

    const scheduled = sorted.map((row) => {
      const minutes = Math.max(15, Math.round(row.cookingHours * 60));
      const tankName = row.machine?.name || row.product.default_machine || "UNASSIGNED";
      let tankStart = row.startTime
        ? fromLocalInput(`${tankDay}T${row.startTime}`) || baseStartIso
        : nextStartByTank.get(tankName) || baseStartIso;

      if (!row.startTime) {
        const existingOnTank = runningOrders.filter(
          (o) =>
            !o.deleted &&
            o.status !== "Cancelled" &&
            String(o.machine || "").trim().toLowerCase() === tankName.trim().toLowerCase() &&
            localDateStr(o.planned_start) === tankDay
        );
        for (const ex of existingOnTank) {
          if (ex.planned_end && new Date(ex.planned_end).getTime() > new Date(tankStart).getTime()) {
            tankStart = ex.planned_end;
          }
        }
      }
      const endIso = addMinutes(tankStart, minutes);
      const prevEnd = nextStartByTank.get(tankName);
      if (!prevEnd || new Date(endIso).getTime() > new Date(prevEnd).getTime()) {
        nextStartByTank.set(tankName, endIso);
      }

      const suggestedBatchCodes = buildBatchCodes({
        code: row.product.batch_prefix || row.product.product_code,
        plannedStart: tankStart,
        count: row.batches,
        pattern: settings?.batch_pattern,
        product: row.product,
        existingOrders: runningOrders,
      });

      const activeRaw = row.editingBatchNo ? row.batchDraft : row.customBatchNo;
      const parsedCustom = parseBatchCodesInput(activeRaw);
      const batchCodes = parsedCustom.length > 0 ? parsedCustom : suggestedBatchCodes;
      const isBatchEdited =
        parsedCustom.length > 0 && parsedCustom.join(", ") !== suggestedBatchCodes.join(", ");

      runningOrders.push({
        id: `__draft_${row.key}`,
        planned_start: tankStart,
        planned_end: endIso,
        machine: tankName,
        status: "Planned",
        deleted: false,
        batch_codes: batchCodes,
      });

      return {
        ...row,
        plannedStartIso: tankStart,
        plannedEndIso: endIso,
        suggestedBatchCodes,
        batchCodes,
        isBatchEdited,
      };
    });

    const batchCountsInDialog = new Map();
    scheduled.forEach((row) => {
      row.batchCodes.forEach((c) => {
        batchCountsInDialog.set(c, (batchCountsInDialog.get(c) || 0) + 1);
      });
    });

    return scheduled.map((row) => {
      const duplicateCodes = row.batchCodes.filter(
        (c) => existingActiveCodes.has(c) || (batchCountsInDialog.get(c) || 0) > 1
      );
      return { ...row, duplicateCodes };
    });
  }, [computedRows, orders, todayDate, startTime, settings]);

  const sequenceByKey = useMemo(
    () => new Map(sequence.map((row) => [row.key, row])),
    [sequence]
  );

  const anyDuplicateBatch = useMemo(
    () => sequence.some((row) => row.duplicateCodes.length > 0),
    [sequence]
  );

  const openConfirm = () => {
    if (!deliveryDate) {
      return toast({ title: "Select delivery date", description: "Please choose a Delivery Date before generating orders.", variant: "destructive" });
    }
    if (sequence.length === 0) {
      return toast({ title: "Add at least one item", description: "Select a product and enter cartons needed.", variant: "destructive" });
    }
    // Commit any active inline batch edit cleanly before confirmation.
    setItems((prev) =>
      prev.map((row) => {
        if (!row.editingBatchNo) return row;
        const seqRow = sequenceByKey.get(row.key);
        const suggestedText = (seqRow?.suggestedBatchCodes || []).join(", ");
        const parsed = parseBatchCodesInput(row.batchDraft);
        const normalized = parsed.join(", ");
        return {
          ...row,
          customBatchNo: !normalized || normalized === suggestedText ? "" : normalized,
          editingBatchNo: false,
          batchDraft: "",
        };
      })
    );
    const missingBatch = sequence.find((r) => !r.batchCodes || r.batchCodes.length === 0);
    if (missingBatch) {
      return toast({
        title: "Missing batch number",
        description: `Enter or confirm a batch number for ${missingBatch.product.product_name}.`,
        variant: "destructive",
      });
    }
    setConfirming(true);
  };

  const save = async () => {
    if (!deliveryDate) {
      return toast({ title: "Select delivery date", description: "Please choose a Delivery Date before generating orders.", variant: "destructive" });
    }
    if (sequence.length === 0) {
      return toast({ title: "Add at least one item", description: "Select a product and enter cartons needed.", variant: "destructive" });
    }

    setSaving(true);
    try {
      const runningOrders = [...orders];
      const tankDay = String(todayDate || todayStr()).slice(0, 10);
      const baseStartIso = fromLocalInput(`${tankDay}T${startTime || "08:00"}`);
      const nextStartByTank = new Map();

      const payloads = [];
      const auditMeta = [];

      for (const row of sequence) {
        const orderNumber = nextOrderNumber(runningOrders);
        const minutes = Math.max(15, Math.round(row.cookingHours * 60));
        const tankName = row.machine?.name || row.product.default_machine || "UNASSIGNED";
        let tankStart = row.startTime
          ? fromLocalInput(`${tankDay}T${row.startTime}`) || baseStartIso
          : nextStartByTank.get(tankName) || baseStartIso;
        if (!row.startTime) {
          // Avoid overlapping existing active orders on the same Machine (Tank)
          const existingOnTank = runningOrders.filter(
            (o) =>
              !o.deleted &&
              o.status !== "Cancelled" &&
              String(o.machine || "").trim().toLowerCase() === tankName.trim().toLowerCase() &&
              localDateStr(o.planned_start) === tankDay
          );
          for (const ex of existingOnTank) {
            if (ex.planned_end && new Date(ex.planned_end).getTime() > new Date(tankStart).getTime()) {
              tankStart = ex.planned_end;
            }
          }
        }
        const endIso = addMinutes(tankStart, minutes);
        const prevEnd = nextStartByTank.get(tankName);
        if (!prevEnd || new Date(endIso).getTime() > new Date(prevEnd).getTime()) {
          nextStartByTank.set(tankName, endIso);
        }
        const codes =
          Array.isArray(row.batchCodes) && row.batchCodes.length > 0
            ? row.batchCodes
            : buildBatchCodes({
                code: row.product.batch_prefix || row.product.product_code,
                plannedStart: tankStart,
                count: row.batches,
                pattern: settings?.batch_pattern,
                product: row.product,
                existingOrders: runningOrders,
              });

        const payload = {
          order_number: orderNumber,
          product_id: row.product.id,
          product_code: row.product.product_code || "",
          product_name: row.product.product_name || "",
          priority: row.priority || "Normal",
          quantity_cartons: row.cartons,
          batch_cartons: num(row.product.cartons_per_batch) || num(row.product.standard_batch_cartons) || 0,
          batches: row.batches,
          machine: row.machine?.name || row.product.default_machine || "",
          machine_id: row.machine?.id && !String(row.machine.id).startsWith("tank-") ? row.machine.id : "",
          capacity_cph: row.cph,
          due_date: deliveryDate || null,
          planned_start: tankStart,
          planned_end: endIso,
          status: "Planned",
          batch_codes: codes,
          plan_changes: [],
          notes: `Generated on ${todayDate || todayStr()}`,
          deleted: false,
        };

        payloads.push(payload);
        runningOrders.push(payload);
        auditMeta.push({
          orderNumber,
          productName: row.product.product_name,
          cartons: row.cartons,
          batches: row.batches,
          codes,
          tankStart,
          endIso,
        });
      }

      const createdRows = await base44.entities.ProductionOrder.bulkCreate(payloads);
      invalidateOrdersCache();
      if (auditMeta.length > 0) {
        try {
          const nowIso = new Date().toISOString();
          const stamp = eventStamp();
          const actorName = actingUserName(user);
          await base44.entities.AuditLog.bulkCreate(
            auditMeta.map((meta, idx) => ({
              event_time: nowIso,
              event_stamp: stamp,
              user_name: actorName,
              module: "Production Orders",
              action: "Created",
              record_id: createdRows?.[idx]?.id || "",
              details: `${meta.orderNumber} · ${meta.productName} · ${fmtQty(meta.cartons)} cartons · ${meta.batches} batch(es) · Batch: ${meta.codes.join(", ")}`,
              old_value: "",
              new_value: `${fmtDateTime(meta.tankStart)} → ${fmtDateTime(meta.endIso)}`,
            }))
          );
        } catch {
          // Non-blocking audit log
        }
      }

      toast({
        title: `${sequence.length} Order(s) generated`,
        description: `Sorted by longest cooking time first (${sequence.map((s) => s.product.product_code || s.product.product_name).join(", ")}).`,
      });
      await onSaved?.();
      onClose();
    } catch (e) {
      toast({ title: "Could not create order(s)", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !saving && onClose()}>
      <DialogContent className="bg-[#F8FAFC] border-[#E2E8F0] text-[#0F294A] max-w-6xl max-h-[92dvh] overflow-y-auto p-4 sm:p-6">
        {confirming ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-lg sm:text-xl font-bold text-[#0F294A] flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-[#1D4ED8]" />
                Confirm Order &amp; Batch Numbers
              </DialogTitle>
              <p className="text-xs text-[#64748B]">
                Please review and confirm the batch number(s) before generating {sequence.length} production order(s).
              </p>
            </DialogHeader>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-[#E2E8F0] bg-white p-3.5 sm:p-4 shadow-sm text-xs">
              <div>
                <p className={labelClass}>Production Date</p>
                <p className="text-sm font-semibold text-[#0F294A] mt-0.5">{todayDate ? fmtDay(todayDate) : "—"}</p>
              </div>
              <div>
                <p className={labelClass}>Starting Time</p>
                <p className="text-sm font-semibold text-[#0F294A] mt-0.5 font-mono">{startTime || "08:00"}</p>
              </div>
              <div>
                <p className={labelClass}>Delivery Date</p>
                <p className="text-sm font-semibold text-[#0F294A] mt-0.5">{deliveryDate ? fmtDay(deliveryDate) : "—"}</p>
              </div>
              <div>
                <p className={labelClass}>Total Orders</p>
                <p className="text-sm font-semibold text-[#1D4ED8] mt-0.5">{sequence.length} order(s)</p>
              </div>
            </div>

            {anyDuplicateBatch && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 flex items-start gap-2.5 text-xs text-amber-800">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Duplicate batch number detected</p>
                  <p className="mt-0.5 text-amber-700">
                    One or more batch numbers already exist on an active order or another item below. Go back to edit if this was unintentional, or confirm to proceed anyway.
                  </p>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden shadow-sm">
              <div className="px-4 py-3 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[#0F294A]">Orders to Generate</span>
                <span className="text-xs text-[#64748B]">Verify batch numbers before confirming</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[740px] text-xs">
                  <thead className="bg-[#F8FAFC] whitespace-nowrap">
                    <tr className="text-[#64748B] border-b border-[#E2E8F0]">
                      <th className="text-left font-semibold px-3 sm:px-4 py-2.5 w-10">#</th>
                      <th className="text-left font-semibold px-3 sm:px-4 py-2.5">Product</th>
                      <th className="text-left font-semibold px-3 sm:px-4 py-2.5">Batch No.</th>
                      <th className="text-right font-semibold px-3 sm:px-4 py-2.5">Cartons</th>
                      <th className="text-right font-semibold px-3 sm:px-4 py-2.5">Batches</th>
                      <th className="text-left font-semibold px-3 sm:px-4 py-2.5">Tank</th>
                      <th className="text-left font-semibold px-3 sm:px-4 py-2.5">Planned Time</th>
                      <th className="text-left font-semibold px-3 sm:px-4 py-2.5">Priority</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sequence.map((row, idx) => {
                      const badge = PRIORITY_BADGE[row.priority] || PRIORITY_BADGE.Normal;
                      const dupSet = new Set(row.duplicateCodes || []);
                      return (
                        <tr key={row.key} className="border-b border-[#E2E8F0] last:border-b-0">
                          <td className="px-3 sm:px-4 py-3 text-[#1D4ED8] font-bold whitespace-nowrap">{idx + 1}</td>
                          <td className="px-3 sm:px-4 py-3">
                            <div className="text-[#0F294A] font-semibold">{row.product.product_name}</div>
                            <div className="text-[11px] text-[#64748B] font-mono">{row.product.product_code || "—"}</div>
                          </td>
                          <td className="px-3 sm:px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {row.batchCodes.map((code) => {
                                const isDup = dupSet.has(code);
                                return (
                                  <span
                                    key={code}
                                    className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-md font-mono font-semibold border ${
                                      isDup
                                        ? "bg-amber-50 text-amber-800 border-amber-300"
                                        : "bg-[#EBF3FF] text-[#1D4ED8] border-[#BFD7FF]"
                                    }`}
                                  >
                                    {isDup && <AlertTriangle className="w-3 h-3 shrink-0" />}
                                    {code}
                                  </span>
                                );
                              })}
                              <span
                                className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${
                                  row.isBatchEdited
                                    ? "bg-indigo-50 text-indigo-700 border border-indigo-200"
                                    : "bg-slate-100 text-slate-500"
                                }`}
                              >
                                {row.isBatchEdited ? "Edited" : "Suggested"}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 sm:px-4 py-3 text-right font-medium text-[#0F294A] whitespace-nowrap">{fmtQty(row.cartons)}</td>
                          <td className="px-3 sm:px-4 py-3 text-right font-semibold text-[#0F294A] whitespace-nowrap">{row.batches}</td>
                          <td className="px-3 sm:px-4 py-3 text-[#475569] whitespace-nowrap">{row.machine?.name || row.product.default_machine || "—"}</td>
                          <td className="px-3 sm:px-4 py-3 font-mono text-[11px] text-[#0F294A] whitespace-nowrap">
                            {fmtTime(row.plannedStartIso)}–{fmtTime(row.plannedEndIso)}
                          </td>
                          <td className="px-3 sm:px-4 py-3 whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${badge.bg} ${badge.text} ${badge.border}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
                              {row.priority}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <DialogFooter className="pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirming(false)}
                className={`${subtleButton} w-full sm:w-auto`}
                disabled={saving}
              >
                <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Edit
              </Button>
              <Button
                type="button"
                onClick={save}
                disabled={saving}
                className={`${primaryButton} w-full sm:w-auto`}
              >
                {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-1.5" />}
                {saving ? "Generating..." : `Confirm & Generate ${sequence.length} Order(s)`}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-lg sm:text-xl font-bold text-[#0F294A]">Generate Order</DialogTitle>
              <p className="text-xs text-[#64748B]">
                Longest cooking times schedule first.
              </p>
            </DialogHeader>

            {/* Card 1: Production Date, Starting Time & Delivery Date */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 rounded-xl border border-[#E2E8F0] bg-white p-3.5 sm:p-4 shadow-sm">
              <div className="space-y-1.5">
                <label className={labelClass}>Production Date</label>
                <Input
                  type="date"
                  value={todayDate}
                  onChange={(e) => setTodayDate(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="space-y-1.5">
                <label className={labelClass}>Starting Time</label>
                <Input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value || "08:00")}
                  className={inputClass}
                />
              </div>
              <div className="space-y-1.5">
                <label className={labelClass}>Delivery Date</label>
                <Input
                  type="date"
                  value={deliveryDate}
                  onChange={(e) => setDeliveryDate(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            {/* Card 2: Order Items */}
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 sm:p-4 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#0F294A]">Order Items</h3>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setItems((p) => [...p, blankRow()])}
                  className={subtleButton}
                >
                  <Plus className="w-3.5 h-3.5 mr-1" /> Add Item
                </Button>
              </div>

              <div className="space-y-2.5">
                {items.map((row, idx) => {
                  const c = computedRows[idx];
                  const seqRow = sequenceByKey.get(row.key);
                  const suggestedText = (seqRow?.suggestedBatchCodes || []).join(", ");
                  const batchText = (seqRow?.batchCodes || []).join(", ");
                  const isEdited = !!seqRow?.isBatchEdited;
                  const hasDup = (seqRow?.duplicateCodes || []).length > 0;
                  return (
                    <div
                      key={row.key}
                      className="grid grid-cols-2 sm:grid-cols-6 lg:grid-cols-[minmax(200px,2.2fr)_80px_minmax(175px,1.5fr)_124px_76px_104px_36px] gap-2.5 items-end p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]/60"
                    >
                      <div className="col-span-2 sm:col-span-6 lg:col-span-1 space-y-1.5 min-w-0">
                        <label className={labelClass}>Product</label>
                        <SearchableSelect
                          value={row.productId}
                          onValueChange={(v) => handleProductChange(row.key, v)}
                          options={productOptions}
                          placeholder="Search product or code..."
                          searchPlaceholder="Search product name or item code..."
                          emptyText="No products found."
                          popoverClassName="w-[min(560px,calc(100vw-2rem))] min-w-[--radix-popover-trigger-width]"
                          showFullOptions
                          clearable
                        />
                      </div>
                      <div className="col-span-1 sm:col-span-2 lg:col-span-1 space-y-1.5">
                        <label className={labelClass}>Cartons</label>
                        <Input
                          type="number"
                          min="1"
                          value={row.cartons}
                          onChange={(e) => setItem(row.key, { cartons: e.target.value })}
                          className={inputClass}
                          placeholder="1"
                        />
                      </div>
                      <div className="col-span-1 sm:col-span-4 lg:col-span-1 space-y-1.5 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <label className={labelClass}>Batch No.</label>
                          {isEdited && !row.editingBatchNo && (
                            <span className="text-[10px] font-semibold text-[#1D4ED8] bg-[#EBF3FF] px-1.5 py-0.2 rounded">
                              Edited
                            </span>
                          )}
                        </div>
                        {!row.productId || !seqRow ? (
                          <div
                            className="min-h-[44px] sm:min-h-[40px] rounded-xl border border-[#efd5b6] bg-[#F8FAFC] px-3 flex items-center justify-between text-xs text-[#aa907a] select-none"
                            title="Select a product to auto-suggest a batch number"
                          >
                            <span className="truncate">Auto</span>
                            <Pencil className="w-3.5 h-3.5 opacity-40 shrink-0 ml-1" />
                          </div>
                        ) : row.editingBatchNo ? (
                          <div className="relative flex items-center">
                            <Input
                              autoFocus
                              value={row.batchDraft}
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => setItem(row.key, { batchDraft: e.target.value.toUpperCase() })}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  commitBatchEdit(row.key, row.batchDraft, suggestedText);
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  cancelBatchEdit(row.key);
                                }
                              }}
                              onBlur={() => commitBatchEdit(row.key, row.batchDraft, suggestedText)}
                              placeholder={suggestedText || "Batch no."}
                              title={
                                (seqRow.suggestedBatchCodes?.length || 0) > 1
                                  ? "Separate multiple batch numbers with commas"
                                  : "Edit batch number and press Enter to confirm"
                              }
                              className={`${inputClass} font-mono text-xs font-semibold pr-14 border-[#1D4ED8] focus-visible:ring-[#1D4ED8]`}
                            />
                            <div className="absolute right-1.5 flex items-center gap-0.5">
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => commitBatchEdit(row.key, row.batchDraft, suggestedText)}
                                className="p-1 rounded-md text-emerald-700 hover:bg-emerald-50 transition-colors"
                                title="Confirm batch number"
                                aria-label="Confirm batch number"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => resetBatchNo(row.key)}
                                className="p-1 rounded-md text-[#64748B] hover:text-[#0F294A] hover:bg-slate-100 transition-colors"
                                title={`Reset to suggested (${suggestedText})`}
                                aria-label="Reset to suggested batch number"
                              >
                                <RotateCcw className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => startBatchEdit(row.key, batchText)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                startBatchEdit(row.key, batchText);
                              }
                            }}
                            title={
                              hasDup
                                ? `Warning: duplicate batch number (${seqRow.duplicateCodes.join(", ")}). Click to edit.`
                                : `${batchText}${isEdited ? ` (suggested: ${suggestedText})` : " (suggested)"} — click to edit`
                            }
                            className={`min-h-[44px] sm:min-h-[40px] rounded-xl border px-2.5 flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
                              hasDup
                                ? "bg-amber-50/70 border-amber-400 text-amber-900 hover:bg-amber-50"
                                : isEdited
                                  ? "bg-[#EBF3FF]/50 border-[#93C5FD] text-[#1D4ED8] hover:bg-[#EBF3FF]"
                                  : "bg-white border-[#efd5b6] text-[#51426e] hover:bg-[#fdf8f1]"
                            }`}
                          >
                            <span className="font-mono text-xs font-semibold truncate flex items-center gap-1 min-w-0">
                              {hasDup && <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                              <span className="truncate">{batchText}</span>
                            </span>
                            <span className="flex items-center gap-0.5 shrink-0">
                              {isEdited && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    resetBatchNo(row.key);
                                  }}
                                  className="p-1 rounded-md text-[#64748B] hover:text-[#0F294A] hover:bg-white/80 transition-colors"
                                  title={`Reset to suggested (${suggestedText})`}
                                  aria-label="Reset to suggested batch number"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                </button>
                              )}
                              <Pencil className="w-3.5 h-3.5 text-[#aa907a] shrink-0" />
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="col-span-1 sm:col-span-2 lg:col-span-1 space-y-1.5">
                        <label className={labelClass}>Start Time</label>
                        <Input
                          type="time"
                          value={row.startTime || ""}
                          onChange={(e) => setItem(row.key, { startTime: e.target.value })}
                          className={inputClass}
                          title="Leave blank to auto-sequence from Starting Time"
                        />
                      </div>
                      <div className="col-span-1 sm:col-span-1 lg:col-span-1 space-y-1.5">
                        <label className={labelClass}>Hours</label>
                        <Input
                          type="number"
                          min="0.25"
                          step="0.25"
                          value={row.cookingHoursOverride ?? ""}
                          onChange={(e) => setItem(row.key, { cookingHoursOverride: e.target.value })}
                          className={inputClass}
                          placeholder={c?.autoCookingHours ? String(c.autoCookingHours) : "Auto"}
                          title="Optional cooking duration override (hours)"
                        />
                      </div>
                      <div className="col-span-1 sm:col-span-2 lg:col-span-1 space-y-1.5">
                        <label className={labelClass}>Priority</label>
                        <button
                          type="button"
                          onClick={() => setItem(row.key, { critical: !row.critical })}
                          className={`w-full min-h-[44px] sm:min-h-[40px] rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                            row.critical
                              ? "bg-rose-600 text-white border-rose-600 hover:bg-rose-700"
                              : "bg-white text-[#475569] border-[#E2E8F0] hover:bg-[#F1F5F9]"
                          }`}
                          title="Toggle Critical priority (scheduled first)"
                        >
                          <Flame className="w-3.5 h-3.5" />
                          {row.critical ? "Critical" : "Normal"}
                        </button>
                      </div>
                      <div className="col-span-1 sm:col-span-1 lg:col-span-1 flex items-center justify-end gap-2 pb-0.5">
                        {c?.valid && (
                          c.incomplete ? (
                            <span
                              className="text-[10px] text-amber-600 text-center leading-tight font-medium lg:hidden"
                              title="Missing weight/cooking details — order can still be generated"
                            >
                              incomplete data
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#64748B] leading-tight whitespace-nowrap lg:hidden">
                              {c.batches} bch · {c.cookingHours}h
                            </span>
                          )
                        )}
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={items.length === 1}
                          onClick={() => removeItem(row.key)}
                          className="text-[#94A3B8] hover:text-rose-600 hover:bg-rose-50 disabled:opacity-40 h-10 w-10 sm:h-9 sm:w-9 ml-auto"
                          title="Remove item"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Card 3: Production Sequence */}
            <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden shadow-sm">
              <div className="px-4 py-3 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[#0F294A] flex items-center gap-2">
                  <ListOrdered className="w-4 h-4 text-[#1D4ED8]" /> Production Sequence
                </span>
                <span className="text-xs text-[#64748B]">
                  Longest cooking time first
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[840px] text-xs">
                  <thead className="bg-[#F8FAFC] whitespace-nowrap">
                    <tr className="text-[#64748B] border-b border-[#E2E8F0]">
                      <th className="text-left font-semibold px-3 sm:px-4 py-2.5 w-10">#</th>
                      <th className="text-left font-semibold px-3 sm:px-4 py-2.5">Item Description</th>
                      <th className="text-left font-semibold px-3 sm:px-4 py-2.5">Item Code</th>
                      <th className="text-left font-semibold px-3 sm:px-4 py-2.5">Product Name</th>
                      <th className="text-left font-semibold px-3 sm:px-4 py-2.5">Batch No.</th>
                      <th className="text-right font-semibold px-3 sm:px-4 py-2.5">Cartons</th>
                      <th className="text-right font-semibold px-3 sm:px-4 py-2.5">Required KG</th>
                      <th className="text-right font-semibold px-3 sm:px-4 py-2.5">Batches</th>
                      <th className="text-left font-semibold px-3 sm:px-4 py-2.5">Planned Time</th>
                      <th className="text-right font-semibold px-3 sm:px-4 py-2.5">Cooking (h)</th>
                      <th className="text-left font-semibold px-3 sm:px-4 py-2.5">Priority</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sequence.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="px-4 py-6 text-center text-[#64748B]">
                          Select a product and cartons to preview.
                        </td>
                      </tr>
                    ) : (
                      sequence.map((row, idx) => {
                        const badge = PRIORITY_BADGE[row.priority] || PRIORITY_BADGE.Normal;
                        const dupSet = new Set(row.duplicateCodes || []);
                        return (
                          <tr key={row.key} className="border-b border-[#E2E8F0] last:border-b-0 hover:bg-[#F8FAFC]">
                            <td className="px-3 sm:px-4 py-3 text-[#1D4ED8] font-bold whitespace-nowrap">{idx + 1}</td>
                            <td className="px-3 sm:px-4 py-3 text-[#0F294A] font-semibold">
                              {row.product.product_name}
                              {row.incomplete && (
                                <span className="ml-2 text-[10px] text-amber-600 font-medium">incomplete data</span>
                              )}
                            </td>
                            <td className="px-3 sm:px-4 py-3 font-mono text-[11px] text-[#64748B] whitespace-nowrap">{row.product.product_code || "—"}</td>
                            <td className="px-3 sm:px-4 py-3 text-[#64748B]">{row.displayName}</td>
                            <td className="px-3 sm:px-4 py-3 whitespace-nowrap">
                              <div className="flex flex-wrap items-center gap-1">
                                {row.batchCodes.map((code) => {
                                  const isDup = dupSet.has(code);
                                  return (
                                    <span
                                      key={code}
                                      className={`inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded font-mono font-medium border ${
                                        isDup
                                          ? "bg-amber-50 text-amber-800 border-amber-300"
                                          : "bg-[#EBF3FF] text-[#1D4ED8] border-[#BFD7FF]"
                                      }`}
                                    >
                                      {isDup && <AlertTriangle className="w-3 h-3 shrink-0" />}
                                      {code}
                                    </span>
                                  );
                                })}
                                {row.isBatchEdited && (
                                  <span className="text-[10px] text-indigo-600 font-medium">edited</span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 sm:px-4 py-3 text-right font-medium text-[#0F294A] whitespace-nowrap">{fmtQty(row.cartons)}</td>
                            <td className="px-3 sm:px-4 py-3 text-right font-semibold text-[#1D4ED8] whitespace-nowrap">
                              {row.requiredKg > 0 ? row.requiredKg.toLocaleString() : "—"}
                            </td>
                            <td className="px-3 sm:px-4 py-3 text-right font-semibold text-[#0F294A] whitespace-nowrap">{row.batches}</td>
                            <td className="px-3 sm:px-4 py-3 font-mono text-[11px] text-[#0F294A] whitespace-nowrap">
                              {fmtTime(row.plannedStartIso)}–{fmtTime(row.plannedEndIso)}
                            </td>
                            <td className="px-3 sm:px-4 py-3 text-right font-semibold text-emerald-600 whitespace-nowrap">
                              <span className="inline-flex items-center justify-end gap-1">
                                <Clock className="w-3.5 h-3.5" /> {row.cookingHours}
                              </span>
                            </td>
                            <td className="px-3 sm:px-4 py-3 whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${badge.bg} ${badge.text} ${badge.border}`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
                                {row.priority}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <DialogFooter className="pt-1">
              <Button variant="outline" onClick={onClose} className={`${subtleButton} w-full sm:w-auto`} disabled={saving}>
                Cancel
              </Button>
              <Button
                onClick={openConfirm}
                disabled={saving || sequence.length === 0 || !deliveryDate}
                className={`${primaryButton} w-full sm:w-auto`}
              >
                <Save className="w-4 h-4 mr-1.5" />
                {`Generate ${sequence.length || 1} Order(s)`}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
