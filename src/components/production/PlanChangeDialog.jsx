import React, { useEffect, useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AlertTriangle, Loader2 } from "lucide-react";
import { num } from "@/lib/planning";
import { eventStamp, todayStr } from "@/lib/warehouse";
import { actingUserName } from "@/lib/permissions";
import {
  addMinutes, buildBatchCodes, fmtDateTime, fromLocalInput, invalidateOrdersCache, isUnderMaintenance, localDateStr, logProductionAudit, overlapsOnMachine, runMinutes,
} from "@/lib/production";
import { inputClass, selectClass, primaryButton, subtleButton, labelClass } from "@/components/planning/styles";

const pad2 = (n) => String(n).padStart(2, "0");

const timeInputFromIso = (iso, fallback = "08:00") => {
  if (!iso) return fallback;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const parseMinutesHHMM = (hhmm) => {
  const m = String(hhmm || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
};

const minutesToHHMM = (totalMins) => {
  const wrapped = ((Math.round(totalMins) % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(wrapped / 60))}:${pad2(wrapped % 60)}`;
};

// Confirms a move made on the schedule. Every move needs a reason, and the
// planner can also fine-tune the target tank, date, start time, and end time.
export default function PlanChangeDialog({ open, onClose, order, target, machines = [], orders = [], products = [], settings = null, user, onSaved }) {
  const { toast } = useToast();
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [machineName, setMachineName] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [startTime, setStartTime] = useState("08:00");
  const [endTime, setEndTime] = useState("09:00");
  const [durationMin, setDurationMin] = useState(60);

  useEffect(() => {
    if (!open || !order) return;
    const origDur =
      order.planned_end && order.planned_start
        ? Math.max(15, Math.round((new Date(order.planned_end).getTime() - new Date(order.planned_start).getTime()) / 60000))
        : runMinutes(order.quantity_cartons, order.capacity_cph);
    const initialIso = target?.startIso || order.planned_start || "";
    const initTime = timeInputFromIso(initialIso, "08:00");
    const initStartMins = parseMinutesHHMM(initTime) ?? 480;
    setMachineName(target?.machine?.name || order.machine || "");
    setTargetDate(localDateStr(initialIso) || todayStr());
    setStartTime(initTime);
    setEndTime(minutesToHHMM(initStartMins + origDur));
    setDurationMin(origDur);
    setReason("");
    setSaving(false);
  }, [open, order, target]);

  const machine = useMemo(() => {
    const found = machines.find(
      (m) => String(m.name || "").trim().toLowerCase() === String(machineName || "").trim().toLowerCase()
    );
    return found || target?.machine || (machineName ? { id: `tank-${machineName}`, name: machineName, status: "Active" } : null);
  }, [machines, machineName, target]);

  const { startIso, endIso } = useMemo(() => {
    const sIso = fromLocalInput(`${targetDate || todayStr()}T${startTime || "08:00"}`);
    if (!sIso) return { startIso: "", endIso: "" };
    const sMins = parseMinutesHHMM(startTime);
    const eMins = parseMinutesHHMM(endTime);
    let dur = Math.max(15, Number(durationMin) || 60);
    if (sMins !== null && eMins !== null) {
      dur = eMins > sMins ? eMins - sMins : 1440 - sMins + eMins;
      if (dur < 15) dur = 15;
    }
    return { startIso: sIso, endIso: addMinutes(sIso, dur) };
  }, [targetDate, startTime, endTime, durationMin]);

  const conflicts = order && machine && startIso && endIso ? overlapsOnMachine(orders, machine.name, startIso, endIso, order.id) : [];
  const maintenance = isUnderMaintenance(machine);

  const handleStartTimeChange = (nextStart) => {
    setStartTime(nextStart);
    const sMins = parseMinutesHHMM(nextStart);
    if (sMins !== null) {
      setEndTime(minutesToHHMM(sMins + Math.max(15, Number(durationMin) || 60)));
    }
  };

  const handleEndTimeChange = (nextEnd) => {
    setEndTime(nextEnd);
    const sMins = parseMinutesHHMM(startTime);
    const eMins = parseMinutesHHMM(nextEnd);
    if (sMins !== null && eMins !== null) {
      const diff = eMins > sMins ? eMins - sMins : 1440 - sMins + eMins;
      setDurationMin(Math.max(15, diff));
    }
  };

  const save = async () => {
    if (!order || !machine || !startIso || !endIso) return;
    if (!reason.trim()) return toast({ title: "Give a reason for the plan change", variant: "destructive" });
    setSaving(true);
    try {
      const change = {
        changed_at: new Date().toISOString(),
        changed_by: actingUserName(user),
        reason: reason.trim(),
        from_machine: order.machine || "",
        to_machine: machine.name,
        from_start: order.planned_start || "",
        to_start: startIso,
        from_end: order.planned_end || "",
        to_end: endIso,
      };
      const patch = {
        machine: machine.name,
        machine_id: machine.id && !String(machine.id).startsWith("tank-") ? machine.id : "",
        capacity_cph: num(machine.capacity_cph) || num(order.capacity_cph),
        planned_start: startIso,
        planned_end: endIso,
        plan_changes: [...(order.plan_changes || []), change],
      };
      // If moved to a different production date, regenerate batch codes for the new date
      // respecting the shared-suffix rule (and Rasto sequential exceptions).
      if (localDateStr(startIso) && localDateStr(startIso) !== localDateStr(order.planned_start)) {
        const product =
          products.find((p) => p.id === order.product_id) ||
          products.find((p) => p.product_code && p.product_code === order.product_code) ||
          { product_code: order.product_code, product_name: order.product_name };
        patch.batch_codes = buildBatchCodes({
          code: product?.batch_prefix || order.product_code,
          plannedStart: startIso,
          count: order.batches || 1,
          pattern: settings?.batch_pattern,
          product,
          existingOrders: orders,
          ignoreOrderId: order.id,
        });
      }
      await base44.entities.ProductionOrder.update(order.id, patch);
      invalidateOrdersCache();
      await logProductionAudit({
        user,
        action: "Rescheduled",
        recordId: order.id,
        details: `${order.order_number} moved to ${machine.name} at ${eventStamp(new Date(startIso))} — ${reason.trim()}`,
        oldValue: `${order.machine || "—"} · ${order.planned_start ? fmtDateTime(order.planned_start) : "—"}`,
        newValue: `${machine.name} · ${fmtDateTime(startIso)} → ${fmtDateTime(endIso)}`,
      });
      toast({ title: "Plan updated", description: `${order.order_number} moved to ${machine.name}.` });
      onSaved?.();
      onClose();
    } catch (e) {
      toast({ title: "Could not move the order", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !saving && onClose()}>
      <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-[#0F294A]">Reschedule Order</DialogTitle>
          <p className="text-xs text-[#64748B]">{order?.order_number} · {order?.product_name}</p>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
            <p className={labelClass}>Current</p>
            <p className="text-xs text-[#0F294A] font-medium mt-0.5">{order?.machine || "—"}</p>
            <p className="text-xs text-[#64748B]">
              {order?.planned_start ? `${fmtDateTime(order.planned_start)} → ${fmtDateTime(order.planned_end)}` : "—"}
            </p>
          </div>

          <div className="space-y-2.5">
            <p className={labelClass}>New Schedule</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#64748B]">Machine (Tank)</label>
                <Select value={machineName} onValueChange={setMachineName}>
                  <SelectTrigger className={selectClass}><SelectValue placeholder="Select tank" /></SelectTrigger>
                  <SelectContent>
                    {machines.map((m) => (
                      <SelectItem key={m.id || m.name} value={m.name}>{m.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#64748B]">Date</label>
                <Input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#64748B]">Start Time</label>
                <Input
                  type="time"
                  value={startTime}
                  onChange={(e) => handleStartTimeChange(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#64748B]">End Time</label>
                <Input
                  type="time"
                  value={endTime}
                  onChange={(e) => handleEndTimeChange(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {(maintenance || conflicts.length > 0) && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 flex gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-700 space-y-1">
                {maintenance && <p>{machine?.name} is under maintenance.</p>}
                {conflicts.length > 0 && <p>Overlaps {conflicts.map((o) => o.order_number).join(", ")} on this tank.</p>}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className={labelClass}>Reason</label>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} className="bg-[#F6F8FC] border-[#E2E8F0] text-[#0F294A] min-h-[80px] text-sm" placeholder="e.g. Changeover running late, moved to SA03" />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} className={`${subtleButton} w-full sm:w-auto`} disabled={saving}>Cancel</Button>
          <Button onClick={save} disabled={saving} className={`${primaryButton} w-full sm:w-auto`}>
            {saving && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
            {saving ? "Saving..." : "Move order"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}