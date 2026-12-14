import React, { useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CalendarDays, Plus } from "lucide-react";
import ScheduleGrid from "@/components/production/ScheduleGrid";
import GenerateOrderDialog from "@/components/production/GenerateOrderDialog";
import PlanChangeDialog from "@/components/production/PlanChangeDialog";
import OrderDetailDialog from "@/components/production/OrderDetailDialog";
import useProductionData from "@/hooks/useProductionData";
import { todayStr } from "@/lib/warehouse";
import { canPlanOrders, liveOrders, ordersOnDate } from "@/lib/production";
import { fmtDay } from "@/lib/labels";
import { inputClass, selectClass, primaryButton, subtleButton, labelClass } from "@/components/planning/styles";

// Day view: one column per machine, 00:00 to 24:00 down the side.
export default function ProductionSchedule() {
  const { user } = useAuth();
  const { orders, products, machines, packagingItems, receipts, settings, loading, reload } = useProductionData();
  const [date, setDate] = useState(todayStr());
  const [location, setLocation] = useState("all");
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

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-[#0F294A] text-lg sm:text-xl font-semibold">Production Schedule</h2>
          <p className="text-[#64748B] text-xs sm:text-sm mt-0.5">Drag orders across tanks or time slots to reschedule.</p>
        </div>
        {canPlanOrders(user) && (
          <Button onClick={() => setGenerateOpen(true)} className={`${primaryButton} w-full sm:w-auto`}>
            <Plus className="w-4 h-4 mr-1.5" /> Generate Order
          </Button>
        )}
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
        <div className="w-full sm:w-auto sm:ml-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#64748B] pt-1 sm:pt-0">
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#0F294A]/60" /> Planned</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-amber-500/70" /> In progress</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/60" /> Completed</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-1 rounded-sm bg-emerald-500" /> Actual run</span>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
        </div>
      ) : (
        <ScheduleGrid
          machines={visibleMachines}
          orders={dayOrders}
          dateStr={date}
          canMove={allowPlan}
          onOpen={(order) => setDetailId(order.id)}
          onMoveRequest={(order, target) => { if (allowPlan) setMove({ order, target }); }}
        />
      )}

      <p className="text-xs text-[#64748B]">{visibleDayOrders.length} order(s) scheduled on {fmtDay(date)}</p>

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