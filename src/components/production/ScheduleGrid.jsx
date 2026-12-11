import React, { useRef, useState } from "react";
import { AlertTriangle, Wrench } from "lucide-react";
import { TableScrollBox } from "@/components/ui/TableScrollBox";
import {
  SLOT_MINUTES, atMinuteOfDay, fmtQty, fmtTime, localDateStr, minuteOfDay,
} from "@/lib/production";

const HOUR_PX = 64;
const PX_PER_MIN = HOUR_PX / 60;
const TOTAL_PX = 24 * HOUR_PX;
const HOURS = Array.from({ length: 25 }, (_, i) => i);

const BLOCK_STYLES = {
  Planned: "bg-sky-100 border-sky-300 text-sky-900",
  "In Progress": "bg-amber-100 border-amber-300 text-amber-900",
  Completed: "bg-emerald-100 border-emerald-300 text-emerald-900",
  Cancelled: "bg-slate-100 border-slate-300 text-slate-500 line-through",
};

const endMinuteOf = (order) => {
  if (!order.planned_end) return minuteOfDay(order.planned_start) + 60;
  const sameDay = localDateStr(order.planned_end) === localDateStr(order.planned_start);
  const raw = minuteOfDay(order.planned_end) + (sameDay ? 0 : 1440);
  return Math.min(1440, Math.max(minuteOfDay(order.planned_start) + SLOT_MINUTES, raw));
};

// Lays overlapping orders side by side so nothing is hidden behind another block.
const laneLayout = (list) => {
  const sorted = [...list].sort((a, b) => minuteOfDay(a.planned_start) - minuteOfDay(b.planned_start));
  const laneEnds = [];
  const placed = sorted.map((order) => {
    const startMin = minuteOfDay(order.planned_start);
    const endMin = endMinuteOf(order);
    let lane = laneEnds.findIndex((end) => end <= startMin);
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(0); }
    laneEnds[lane] = endMin;
    const conflict = sorted.some((o) =>
      o.id !== order.id && o.status !== "Cancelled" && order.status !== "Cancelled" &&
      minuteOfDay(o.planned_start) < endMin && endMinuteOf(o) > startMin
    );
    return { order, startMin, endMin, lane, conflict };
  });
  return { placed, lanes: Math.max(1, laneEnds.length) };
};

const Hours = () => (
  <>
    {HOURS.map((h) => (
      <React.Fragment key={h}>
        <div className="absolute left-0 right-0 border-t border-[#E2E8F0]" style={{ top: h * HOUR_PX }} />
        {h < 24 && (
          <div
            className="absolute left-0 right-0 border-t border-dashed border-[#F1F5F9] pointer-events-none"
            style={{ top: h * HOUR_PX + HOUR_PX / 2 }}
          />
        )}
      </React.Fragment>
    ))}
  </>
);

// Day timeline: one column per machine, 00:00–24:00 down the side. Blocks drag
// to another time or machine; the actual run shows as a green strip.
export default function ScheduleGrid({ machines = [], orders = [], dateStr, canMove = true, onOpen, onMoveRequest }) {
  const draggedRef = useRef(false);
  const [hoverMachine, setHoverMachine] = useState("");

  const ordersOf = (machineName) =>
    orders.filter((o) => String(o.machine || "").trim().toLowerCase() === String(machineName || "").trim().toLowerCase());

  const onDrop = (e, machine) => {
    e.preventDefault();
    setHoverMachine("");
    if (!canMove) return;
    const id = e.dataTransfer.getData("text/plain");
    const order = orders.find((o) => o.id === id);
    if (!order || ["Completed", "Cancelled"].includes(order.status)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const rawMinutes = (e.clientY - rect.top) / PX_PER_MIN;
    const snapped = Math.min(1440 - SLOT_MINUTES, Math.max(0, Math.round(rawMinutes / SLOT_MINUTES) * SLOT_MINUTES));
    onMoveRequest?.(order, { machine, startIso: atMinuteOfDay(dateStr, snapped) });
  };

  if (!machines.length) {
    return (
      <div className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-10 text-center text-sm text-[#64748B]">
        No Machine (Tank) entries found for this location. Machine (Tank) columns are populated from Product Master.
      </div>
    );
  }

  return (
    <div className="rounded-2xl border-2 border-[#efd5b6] bg-white overflow-hidden shadow-sm">
      <TableScrollBox maxHeightClass="max-h-[68vh]">
      <div className="flex min-w-max">
        <div className="w-16 sm:w-24 shrink-0 sticky left-0 z-30 bg-[#fdf8f1] border-r border-[#efd5b6]">
          <div className="h-11 sticky top-0 z-30 bg-[#fdf8f1] border-b border-[#efd5b6] px-1.5 sm:px-2 flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#51426e]">Time</span>
            <span className="hidden sm:inline text-[10px] font-bold uppercase tracking-wider text-[#aa907a]">Tank</span>
          </div>
          <div className="py-3">
            <div className="relative" style={{ height: TOTAL_PX }}>
              {HOURS.map((h) => (
                <React.Fragment key={h}>
                  <div
                    className="absolute left-0 right-0 flex items-center justify-end pr-2 -translate-y-1/2"
                    style={{ top: h * HOUR_PX }}
                  >
                    <span className="px-1.5 py-0.5 rounded bg-white border border-[#E2E8F0]/80 text-[11px] font-semibold tabular-nums text-[#334155] leading-none shadow-[0_1px_1px_rgba(15,41,74,0.03)]">
                      {String(h).padStart(2, "0")}:00
                    </span>
                    <span className="w-1.5 h-px bg-[#CBD5E1] ml-1 shrink-0" />
                  </div>
                  {h < 24 && (
                    <div
                      className="absolute right-0 flex items-center justify-end -translate-y-1/2 pointer-events-none"
                      style={{ top: h * HOUR_PX + HOUR_PX / 2 }}
                    >
                      <span className="text-[9px] font-medium tabular-nums text-[#94A3B8] mr-1.5">:30</span>
                      <span className="w-1 h-px bg-[#E2E8F0]" />
                    </div>
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>
        </div>

        {machines.map((machine) => {
          const { placed, lanes } = laneLayout(ordersOf(machine.name));
          const maintenance = machine.status === "Under Maintenance";
          return (
            <div key={machine.id} className="w-[230px] shrink-0 border-r border-[#E2E8F0]">
              <div className={`h-11 sticky top-0 z-20 border-b border-[#E2E8F0] px-2 flex items-center gap-1.5 ${maintenance ? "bg-rose-50" : "bg-[#F8FAFC]"}`}>
                <span className="text-xs font-semibold text-[#0F294A] truncate" title={machine.name}>{machine.name}</span>
                {maintenance && <Wrench className="w-3 h-3 text-rose-600 shrink-0" />}
              </div>
              <div className={`py-3 ${maintenance ? "bg-rose-600/5" : ""} ${hoverMachine === machine.name ? "bg-[#EBF3FF]" : ""}`}>
                <div
                  className="relative"
                  style={{ height: TOTAL_PX }}
                  onDragOver={(e) => { e.preventDefault(); setHoverMachine(machine.name); }}
                  onDragLeave={() => setHoverMachine("")}
                  onDrop={(e) => onDrop(e, machine)}
                >
                <Hours />
                {placed.map(({ order, startMin, endMin, lane, conflict }) => {
                  const widthPct = 100 / lanes;
                  const top = startMin * PX_PER_MIN;
                  const height = Math.max(26, (endMin - startMin) * PX_PER_MIN - 2);
                  const canDragOrder = canMove && !["Completed", "Cancelled"].includes(order.status);
                  const actStartDay = order.actual_start ? localDateStr(order.actual_start) : "";
                  const actEndDay = order.actual_end ? localDateStr(order.actual_end) : actStartDay;
                  const showActual = !!order.actual_start && actStartDay <= dateStr && (!order.actual_end || actEndDay >= dateStr);
                  const clampedActStart = actStartDay < dateStr ? 0 : minuteOfDay(order.actual_start);
                  const clampedActEnd = order.actual_end
                    ? (actEndDay > dateStr ? 1440 : minuteOfDay(order.actual_end))
                    : Math.min(1440, clampedActStart + 15);
                  const actualTop = showActual ? clampedActStart * PX_PER_MIN : null;
                  const actualHeight = showActual ? Math.max(4, (clampedActEnd - clampedActStart) * PX_PER_MIN) : 6;
                  const label = `${order.product_code || ""} · ${order.product_name} · ${fmtTime(order.planned_start)}–${fmtTime(order.planned_end)} · ${order.batches || 1} batch(es) · ${(order.batch_codes || []).join(", ")} · ${fmtQty(order.quantity_cartons)} ctns`;
                  return (
                    <React.Fragment key={order.id}>
                      <div
                        draggable={canDragOrder}
                        title={label}
                        onDragStart={(e) => {
                          if (!canDragOrder) { e.preventDefault(); return; }
                          e.dataTransfer.setData("text/plain", order.id);
                          e.dataTransfer.effectAllowed = "move";
                          draggedRef.current = true;
                        }}
                        onDragEnd={() => { setTimeout(() => { draggedRef.current = false; }, 50); }}
                        onClick={() => { if (!draggedRef.current) onOpen?.(order); }}
                        className={`absolute rounded border px-1.5 py-1 overflow-hidden cursor-pointer hover:brightness-110 ${BLOCK_STYLES[order.status] || BLOCK_STYLES.Planned} ${conflict ? "ring-1 ring-[#E11D48]" : ""}`}
                        style={{ top, height, left: `calc(${lane * widthPct}% + 2px)`, width: `calc(${widthPct}% - 4px)` }}
                      >
                        <p className="text-[10px] leading-tight truncate font-semibold opacity-90">{order.product_code || "—"}</p>
                        <p className="text-[11px] leading-tight truncate">{order.product_name}</p>
                        {height > 52 && <p className="text-[10px] leading-tight opacity-80">{fmtTime(order.planned_start)}–{fmtTime(order.planned_end)}</p>}
                        {height > 52 && <p className="text-[10px] leading-tight opacity-80">{order.batches || 1} batch(es) · {fmtQty(order.quantity_cartons)} ctns</p>}
                        {height > 74 && (order.batch_codes || []).length > 0 && (
                          <p className="text-[10px] leading-tight opacity-70 truncate">{order.batch_codes.join(", ")}</p>
                        )}
                        {conflict && <AlertTriangle className="absolute top-1 right-1 w-3 h-3 text-rose-600" />}
                      </div>
                      {actualTop != null && (
                        <div
                          title={`Actual ${fmtTime(order.actual_start)}${order.actual_end ? `–${fmtTime(order.actual_end)}` : "–now"}`}
                          className="absolute h-1.5 rounded bg-emerald-500 pointer-events-none"
                          style={{ top: actualTop, height: Math.max(4, actualHeight), left: `calc(${lane * widthPct}% + 4px)`, width: `calc(${widthPct}% - 8px)`, opacity: 0.85 }}
                        />
                      )}
                    </React.Fragment>
                  );
                })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      </TableScrollBox>
    </div>
  );
}