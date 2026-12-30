import React, { useMemo, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CalendarDays, Clock, Plus, Printer } from "lucide-react";
import ScheduleGrid from "@/components/production/ScheduleGrid";
import GenerateOrderDialog from "@/components/production/GenerateOrderDialog";
import PlanChangeDialog from "@/components/production/PlanChangeDialog";
import OrderDetailDialog from "@/components/production/OrderDetailDialog";
import { SchedulePrintPortal, SchedulePrintPreviewDialog } from "@/components/production/SchedulePrintSheet";
import useProductionData from "@/hooks/useProductionData";
import { todayStr } from "@/lib/warehouse";
import { canPlanOrders, liveOrders, localDateStr, minuteOfDay, ordersOnDate } from "@/lib/production";
import { fmtDay } from "@/lib/labels";
import { inputClass, selectClass, primaryButton, subtleButton, labelClass } from "@/components/planning/styles";

const START_HOURS = Array.from({ length: 24 }, (_, i) => i);
const END_HOURS = Array.from({ length: 24 }, (_, i) => i + 1);
const pad2 = (n) => String(n).padStart(2, "0");

// Day view: one column per machine, configurable time window (default 08:00 to 22:00 / 8AM to 10PM).
export default function ProductionSchedule() {
  const { user } = useAuth();
  const { orders, products, machines, packagingItems, receipts, settings, loading, reload } = useProductionData();
  const [date, setDate] = useState(todayStr());
  const [location, setLocation] = useState("all");
  const [startHour, setStartHour] = useState(8);
  const [endHour, setEndHour] = useState(22);
  const [showEmptyPrintMachines, setShowEmptyPrintMachines] = useState(true);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [move, setMove] = useState(null);
  const [detailId, setDetailId] = useState(null);

  const locations = [...new Set(machines.map((m) => m.location || "Plant 1"))];
  const visibleMachines = machines.filter((m) => location === "all" || (m.location || "Plant 1") === location);
  const dayOrders = ordersOnDate(liveOrders(orders), date);
  const visibleMachineNames = new Set(visibleMachines.map((m) => String(m.name || "").trim().toLowerCase()));
  const visibleDayOrders = dayOrders.filter((o) => visibleMachineNames.has(String(o.machine || "").trim().toLowerCase()));
  const detail = liveOrders(orders).find((o) => o.id === detailId) || null;
  const allowPlan = canPlanOrders(user);

  const outsideRangeOrders = useMemo(() => {
    const minStart = startHour * 60;
    const maxEnd = endHour * 60;
    return visibleDayOrders.filter((o) => {
      const s = minuteOfDay(o.planned_start);
      const sameDay = o.planned_end ? localDateStr(o.planned_end) === localDateStr(o.planned_start) : true;
      const e = o.planned_end ? minuteOfDay(o.planned_end) + (sameDay ? 0 : 1440) : s + 60;
      return s < minStart || e > maxEnd;
    });
  }, [visibleDayOrders, startHour, endHour]);

  const expandToFitAllOrders = () => {
    if (visibleDayOrders.length === 0) return;
    let minH = startHour;
    let maxH = endHour;
    visibleDayOrders.forEach((o) => {
      const s = minuteOfDay(o.planned_start);
      const sameDay = o.planned_end ? localDateStr(o.planned_end) === localDateStr(o.planned_start) : true;
      const e = o.planned_end ? Math.min(1440, minuteOfDay(o.planned_end) + (sameDay ? 0 : 1440)) : Math.min(1440, s + 60);
      minH = Math.min(minH, Math.floor(s / 60));
      maxH = Math.max(maxH, Math.ceil(e / 60));
    });
    setStartHour(Math.max(0, minH));
    setEndHour(Math.min(24, Math.max(minH + 1, maxH)));
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-[#0F294A] text-lg sm:text-xl font-semibold">Production Schedule</h2>
          <p className="text-[#64748B] text-xs sm:text-sm mt-0.5">
            Orders auto-start and auto-complete according to their allocated time. Drag across tanks or time slots to reschedule, or click an order to edit.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <Button
            type="button"
            variant="outline"
            onClick={() => setPrintPreviewOpen(true)}
            className={`${subtleButton} w-full sm:w-auto`}
          >
            <Printer className="w-4 h-4 mr-1.5" /> Print Schedule
          </Button>
          {canPlanOrders(user) && (
            <Button onClick={() => setGenerateOpen(true)} className={`${primaryButton} w-full sm:w-auto`}>
              <Plus className="w-4 h-4 mr-1.5" /> Generate Order
            </Button>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 sm:p-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-3">
        <div className="space-y-1.5 w-full sm:w-auto">
          <label className={labelClass}>Date</label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value || todayStr())} className={`${inputClass} w-full sm:w-auto`} />
        </div>
        <Button variant="outline" onClick={() => setDate(todayStr())} className={`${subtleButton} w-full sm:w-auto`}>
          <CalendarDays className="w-4 h-4 mr-1.5" /> Today
        </Button>
        <div className="space-y-1.5 w-full sm:w-auto">
          <label className={labelClass}>Location</label>
          <Select value={location} onValueChange={setLocation}>
            <SelectTrigger className={`${selectClass} w-full sm:w-44`}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All locations</SelectItem>
              {locations.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5 w-full sm:w-auto">
          <label className={labelClass}>View Hours</label>
          <div className="flex items-center gap-1.5">
            <Select
              value={String(startHour)}
              onValueChange={(v) => {
                const next = Number(v);
                setStartHour(next);
                if (next >= endHour) setEndHour(Math.min(24, next + 1));
              }}
            >
              <SelectTrigger className={`${selectClass} w-[96px]`}><SelectValue /></SelectTrigger>
              <SelectContent>
                {START_HOURS.map((h) => (
                  <SelectItem key={h} value={String(h)}>{pad2(h)}:00</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-[#64748B] font-medium">to</span>
            <Select
              value={String(endHour)}
              onValueChange={(v) => {
                const next = Number(v);
                setEndHour(next);
                if (next <= startHour) setStartHour(Math.max(0, next - 1));
              }}
            >
              <SelectTrigger className={`${selectClass} w-[96px]`}><SelectValue /></SelectTrigger>
              <SelectContent>
                {END_HOURS.map((h) => (
                  <SelectItem key={h} value={String(h)}>{pad2(h)}:00</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {(startHour !== 8 || endHour !== 22) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setStartHour(8);
                  setEndHour(22);
                }}
                className="text-xs text-[#1D4ED8] hover:bg-[#EBF3FF] px-2 h-9"
              >
                8AM–10PM
              </Button>
            )}
          </div>
        </div>
        <div className="w-full sm:w-auto sm:ml-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#64748B] pt-1 sm:pt-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: "#51426e" }} /> Planned
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: "#fab247" }} /> In progress
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: "#8eba4e" }} /> Completed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-3.5 rounded-full" style={{ backgroundColor: "#74a334" }} /> Actual run (side bar)
          </span>
        </div>
      </div>

      {outsideRangeOrders.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            {outsideRangeOrders.length} order(s) fall outside {pad2(startHour)}:00–{pad2(endHour)}:00.
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={expandToFitAllOrders}
            className="h-7 px-2.5 text-xs bg-white border-amber-300 text-amber-800 hover:bg-amber-100"
          >
            Expand view to fit all
          </Button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
        </div>
      ) : (
        <ScheduleGrid
          machines={visibleMachines}
          orders={dayOrders}
          products={products}
          dateStr={date}
          startHour={startHour}
          endHour={endHour}
          canMove={allowPlan}
          onOpen={(order) => setDetailId(order.id)}
          onMoveRequest={(order, target) => { if (allowPlan) setMove({ order, target }); }}
        />
      )}

      <p className="text-xs text-[#64748B]">{visibleDayOrders.length} order(s) scheduled on {fmtDay(date)}</p>

      <SchedulePrintPortal
        machines={visibleMachines}
        orders={visibleDayOrders}
        products={products}
        dateStr={date}
        locationLabel={location}
        startHour={startHour}
        endHour={endHour}
        showEmptyMachines={showEmptyPrintMachines}
      />

      <SchedulePrintPreviewDialog
        open={printPreviewOpen}
        onClose={() => setPrintPreviewOpen(false)}
        machines={visibleMachines}
        orders={visibleDayOrders}
        products={products}
        dateStr={date}
        locationLabel={location}
        startHour={startHour}
        endHour={endHour}
        onChangeStartHour={setStartHour}
        onChangeEndHour={setEndHour}
        showEmptyMachines={showEmptyPrintMachines}
        onToggleShowEmptyMachines={setShowEmptyPrintMachines}
      />

      <GenerateOrderDialog
        open={generateOpen}
        onClose={() => setGenerateOpen(false)}
        onSaved={reload}
        products={products.filter((p) => p.active !== false && !p.hidden)}
        machines={machines}
        orders={orders}
        settings={settings}
        user={user}
      />

      <PlanChangeDialog
        open={!!move}
        order={move?.order || null}
        target={move?.target || null}
        machines={machines}
        orders={liveOrders(orders)}
        products={products}
        settings={settings}
        user={user}
        onClose={() => setMove(null)}
        onSaved={() => { setMove(null); reload(); }}
      />

      {detail && (
        <OrderDetailDialog
          order={detail}
          products={products}
          machines={machines}
          orders={orders}
          settings={settings}
          packagingItems={packagingItems}
          receipts={receipts}
          user={user}
          onClose={() => setDetailId(null)}
          onChanged={reload}
        />
      )}
    </div>
  );
}