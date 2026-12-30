import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Clock, Wrench } from "lucide-react";
import { TableScrollBox } from "@/components/ui/TableScrollBox";
import { productDisplayName } from "@/lib/productMaster";
import { todayStr } from "@/lib/warehouse";
import {
  SLOT_MINUTES, atMinuteOfDay, fmtQty, fmtTime, localDateStr, minuteOfDay,
} from "@/lib/production";

const HOUR_PX = 68;
const PX_PER_MIN = HOUR_PX / 60;

// Clean high-contrast card themes (inline styles avoid global utility overrides)
const CARD_THEMES = {
  Planned: {
    bg: "#f5f2fa",
    border: "#c8bedd",
    accent: "#51426e",
    title: "#3b2d56",
    meta: "#5e4e78",
    pillBg: "#ebe5f5",
    pillText: "#51426e",
  },
  "In Progress": {
    bg: "#fff8e8",
    border: "#f2c166",
    accent: "#fab247",
    title: "#5c3409",
    meta: "#874f12",
    pillBg: "#fde9be",
    pillText: "#87470a",
  },
  Completed: {
    bg: "#f4f9ec",
    border: "#b4d482",
    accent: "#8eba4e",
    title: "#2e4d10",
    meta: "#4a6b1e",
    pillBg: "#e3f0cd",
    pillText: "#3a5f14",
  },
  Cancelled: {
    bg: "#f6f5f2",
    border: "#d5d1c8",
    accent: "#bfbcb4",
    title: "#6e685f",
    meta: "#8a8378",
    pillBg: "#ebe8e2",
    pillText: "#6e685f",
  },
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

const Hours = ({ hours, startHour, endHour }) => (
  <>
    {hours.map((h) => (
      <React.Fragment key={h}>
        <div className="absolute left-0 right-0 border-t border-[#E2E8F0]" style={{ top: (h - startHour) * HOUR_PX }} />
        {h < endHour && (
          <div
            className="absolute left-0 right-0 border-t border-dashed border-[#F1F5F9] pointer-events-none"
            style={{ top: (h - startHour) * HOUR_PX + HOUR_PX / 2 }}
          />
        )}
      </React.Fragment>
    ))}
  </>
);

// Day timeline: one column per machine, configurable startHour–endHour (defaults 08:00–22:00).
// Blocks drag to another time or machine; actual runs display as a clean non-overlapping right-edge rail.
export default function ScheduleGrid({
  machines = [],
  orders = [],
  products = [],
  dateStr,
  startHour = 8,
  endHour = 22,
  canMove = true,
  onOpen,
  onMoveRequest,
}) {
  const draggedRef = useRef(false);
  const [hoverMachine, setHoverMachine] = useState("");
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const safeStart = Math.max(0, Math.min(23, Number.isFinite(Number(startHour)) ? Number(startHour) : 8));
  const safeEnd = Math.max(safeStart + 1, Math.min(24, Number.isFinite(Number(endHour)) ? Number(endHour) : 22));
  const totalHours = safeEnd - safeStart;
  const totalPx = totalHours * HOUR_PX;
  const startMinTotal = safeStart * 60;
  const endMinTotal = safeEnd * 60;
  const hours = Array.from({ length: totalHours + 1 }, (_, i) => safeStart + i);

  const productLookup = useMemo(() => {
    const byId = new Map();
    const byCode = new Map();
    products.forEach((p) => {
      if (p?.id) byId.set(p.id, p);
      const code = String(p?.product_code || "").trim().toUpperCase();
      if (code && !byCode.has(code)) byCode.set(code, p);
    });
    return { byId, byCode };
  }, [products]);

  const resolveTitle = (order) => {
    const prod =
      productLookup.byId.get(order.product_id) ||
      productLookup.byCode.get(String(order.product_code || "").trim().toUpperCase()) ||
      null;
    return (prod ? productDisplayName(prod) : "") || order.product_name || order.product_code || "—";
  };

  const nowDate = new Date(nowTick);
  const isToday = dateStr === todayStr(nowDate);
  const nowMinutes = isToday ? nowDate.getHours() * 60 + nowDate.getMinutes() : null;
  const nowTop =
    nowMinutes != null && nowMinutes >= startMinTotal && nowMinutes <= endMinTotal
      ? (nowMinutes - startMinTotal) * PX_PER_MIN
      : null;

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
    const rawMinutes = startMinTotal + (e.clientY - rect.top) / PX_PER_MIN;
    const snapped = Math.min(
      Math.min(1440, endMinTotal) - SLOT_MINUTES,
      Math.max(startMinTotal, Math.round(rawMinutes / SLOT_MINUTES) * SLOT_MINUTES)
    );
    onMoveRequest?.(order, { machine, startIso: atMinuteOfDay(dateStr, snapped) });
  };

  if (!machines.length) {
    return (
      <div className="rounded-2xl border border-[#E2E8F0] bg-white px-4 py-10 text-center text-sm text-[#64748B]">
        No machines found for this location.
      </div>
    );
  }

  return (
    <div className="rounded-2xl border-2 border-[#efd5b6] bg-white overflow-hidden shadow-sm">
      <TableScrollBox maxHeightClass="max-h-[65vh] sm:max-h-[68vh]">
      <div className="flex w-full min-w-max">
        <div className="w-16 sm:w-24 shrink-0 sticky left-0 z-30 bg-[#fdf8f1] border-r border-[#efd5b6]">
          <div className="h-11 sticky top-0 z-30 bg-[#fdf8f1] border-b border-[#efd5b6] px-1.5 sm:px-2 flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#51426e]">Time</span>
            <span className="hidden sm:inline text-[10px] font-bold uppercase tracking-wider text-[#aa907a]">Tank</span>
          </div>
          <div className="py-3">
            <div className="relative" style={{ height: totalPx }}>
              {hours.map((h) => (
                <React.Fragment key={h}>
                  <div
                    className="absolute left-0 right-0 flex items-center justify-end pr-2 -translate-y-1/2"
                    style={{ top: (h - safeStart) * HOUR_PX }}
                  >
                    <span className="px-1.5 py-0.5 rounded bg-white border border-[#E2E8F0]/80 text-[11px] font-semibold tabular-nums text-[#334155] leading-none shadow-[0_1px_1px_rgba(15,41,74,0.03)]">
                      {String(h).padStart(2, "0")}:00
                    </span>
                    <span className="w-1.5 h-px bg-[#CBD5E1] ml-1 shrink-0" />
                  </div>
                  {h < safeEnd && (
                    <div
                      className="absolute right-0 flex items-center justify-end -translate-y-1/2 pointer-events-none"
                      style={{ top: (h - safeStart) * HOUR_PX + HOUR_PX / 2 }}
                    >
                      <span className="text-[9px] font-medium tabular-nums text-[#94A3B8] mr-1.5">:30</span>
                      <span className="w-1 h-px bg-[#E2E8F0]" />
                    </div>
                  )}
                </React.Fragment>
              ))}
              {nowTop != null && (
                <div
                  className="absolute right-0 flex items-center -translate-y-1/2 pointer-events-none z-20"
                  style={{ top: nowTop }}
                >
                  <span
                    className="px-1 py-0.5 rounded text-[9px] font-bold tabular-nums leading-none"
                    style={{ backgroundColor: "#ec532f", color: "#ffffff" }}
                  >
                    {fmtTime(nowDate.toISOString())}
                  </span>
                  <span className="w-1.5 h-1.5 rounded-full ml-0.5" style={{ backgroundColor: "#ec532f" }} />
                </div>
              )}
            </div>
          </div>
        </div>

        {machines.map((machine, mIdx) => {
          const { placed, lanes } = laneLayout(ordersOf(machine.name));
          const maintenance = machine.status === "Under Maintenance";
          return (
            <div
              key={machine.id}
              className="flex-1 min-w-[210px] sm:min-w-[230px] border-r border-[#E2E8F0] last:border-r-0"
            >
              <div className={`h-11 sticky top-0 z-20 border-b border-[#E2E8F0] px-2.5 flex items-center justify-between gap-1.5 ${maintenance ? "bg-rose-50" : "bg-[#F8FAFC]"}`}>
                <span className="text-xs font-bold text-[#0F294A] truncate" title={machine.name}>{machine.name}</span>
                <div className="flex items-center gap-1 shrink-0">
                  {placed.length > 0 && (
                    <span
                      className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold leading-none"
                      style={{ backgroundColor: "#f6e7d3", color: "#51426e" }}
                    >
                      {placed.length}
                    </span>
                  )}
                  {maintenance && <Wrench className="w-3.5 h-3.5 text-rose-600 shrink-0" />}
                </div>
              </div>
              <div
                className={`py-3 transition-colors ${maintenance ? "bg-rose-600/5" : mIdx % 2 === 1 ? "bg-[#fdfaf5]/60" : "bg-white"} ${hoverMachine === machine.name ? "bg-[#EBF3FF]" : ""}`}
              >
                <div
                  className="relative"
                  style={{ height: totalPx }}
                  onDragOver={(e) => { e.preventDefault(); setHoverMachine(machine.name); }}
                  onDragLeave={() => setHoverMachine("")}
                  onDrop={(e) => onDrop(e, machine)}
                >
                <Hours hours={hours} startHour={safeStart} endHour={safeEnd} />
                {nowTop != null && (
                  <div
                    className="absolute left-0 right-0 pointer-events-none z-20"
                    style={{ top: nowTop, borderTop: "1.5px dashed rgba(236, 83, 47, 0.75)" }}
                  />
                )}
                {placed.map(({ order, startMin, endMin, lane, conflict }) => {
                  if (endMin <= startMinTotal || startMin >= endMinTotal) return null;
                  const visStart = Math.max(startMinTotal, startMin);
                  const visEnd = Math.min(endMinTotal, endMin);
                  const widthPct = 100 / lanes;
                  const top = (visStart - startMinTotal) * PX_PER_MIN;
                  const height = Math.max(36, (visEnd - visStart) * PX_PER_MIN - 4);
                  const canDragOrder = canMove && !["Completed", "Cancelled"].includes(order.status);
                  const actStartDay = order.actual_start ? localDateStr(order.actual_start) : "";
                  const actEndDay = order.actual_end ? localDateStr(order.actual_end) : actStartDay;
                  const showActual = !!order.actual_start && actStartDay <= dateStr && (!order.actual_end || actEndDay >= dateStr);
                  const clampedActStart = actStartDay < dateStr ? 0 : minuteOfDay(order.actual_start);
                  const clampedActEnd = order.actual_end
                    ? (actEndDay > dateStr ? 1440 : minuteOfDay(order.actual_end))
                    : Math.min(1440, clampedActStart + 15);
                  const actInRange = showActual && clampedActEnd > startMinTotal && clampedActStart < endMinTotal;
                  const visActStart = Math.max(startMinTotal, clampedActStart);
                  const visActEnd = Math.min(endMinTotal, clampedActEnd);
                  const actualTop = actInRange ? (visActStart - startMinTotal) * PX_PER_MIN : null;
                  const actualHeight = actInRange ? Math.max(10, (visActEnd - visActStart) * PX_PER_MIN) : 0;
                  const theme = CARD_THEMES[order.status] || CARD_THEMES.Planned;
                  const title = resolveTitle(order);
                  const batches = Number(order.batches) || 1;
                  const codes = Array.isArray(order.batch_codes) ? order.batch_codes : [];
                  const hasActualRail = actualTop != null;
                  const rightReservePx = hasActualRail ? 18 : 6;
                  const label = `${title}${order.product_code ? ` (${order.product_code})` : ""} · ${fmtTime(order.planned_start)}–${fmtTime(order.planned_end)} · ${batches} batch(es) · ${codes.join(", ")} · ${fmtQty(order.quantity_cartons)} ctns${order.actual_start ? ` · Actual ${fmtTime(order.actual_start)}–${order.actual_end ? fmtTime(order.actual_end) : "now"}` : ""}`;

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
                        className="absolute z-10 hover:z-20 overflow-hidden cursor-pointer transition-shadow hover:shadow-md"
                        style={{
                          top: top + 2,
                          height,
                          left: `calc(${lane * widthPct}% + 5px)`,
                          width: `calc(${widthPct}% - ${rightReservePx + 5}px)`,
                          backgroundColor: theme.bg,
                          border: `1px solid ${conflict ? "#ec532f" : theme.border}`,
                          borderLeft: `4px solid ${conflict ? "#ec532f" : theme.accent}`,
                          borderRadius: "10px",
                          padding: height < 56 ? "4px 7px" : "6px 8px",
                          boxShadow: "0 2px 6px rgba(81, 66, 110, 0.08)",
                          color: theme.title,
                          textDecoration: order.status === "Cancelled" ? "line-through" : "none",
                        }}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <p
                            style={{
                              fontSize: "12px",
                              fontWeight: 700,
                              lineHeight: 1.25,
                              color: theme.title,
                              margin: 0,
                              display: "-webkit-box",
                              WebkitLineClamp: height > 95 ? 2 : 1,
                              WebkitBoxOrient: "vertical",
                              overflow: "hidden",
                            }}
                          >
                            {title}
                          </p>
                          {conflict && (
                            <AlertTriangle
                              className="w-3.5 h-3.5 shrink-0 mt-0.5"
                              style={{ color: "#ec532f" }}
                            />
                          )}
                        </div>

                        {height >= 46 && (
                          <div
                            className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5"
                            style={{ fontSize: "11px", lineHeight: 1.25, color: theme.meta, fontVariantNumeric: "tabular-nums" }}
                          >
                            <span className="inline-flex items-center gap-1 font-semibold">
                              <Clock className="w-3 h-3 shrink-0 opacity-80" />
                              {fmtTime(order.planned_start)}–{fmtTime(order.planned_end)}
                            </span>
                            <span className="opacity-70">·</span>
                            <span className="font-medium">
                              {batches} {batches === 1 ? "batch" : "batches"} · {fmtQty(order.quantity_cartons)} ctns
                            </span>
                          </div>
                        )}

                        {height >= 84 && (codes.length > 0 || order.product_code) && (
                          <div className="flex flex-wrap items-center gap-1 mt-1.5">
                            {codes.slice(0, height >= 140 ? 6 : 2).map((code) => (
                              <span
                                key={code}
                                style={{
                                  fontSize: "10px",
                                  fontWeight: 600,
                                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
                                  backgroundColor: theme.pillBg,
                                  color: theme.pillText,
                                  padding: "1px 5px",
                                  borderRadius: "5px",
                                  lineHeight: 1.3,
                                }}
                              >
                                {code}
                              </span>
                            ))}
                            {codes.length > (height >= 140 ? 6 : 2) && (
                              <span style={{ fontSize: "10px", color: theme.meta, fontWeight: 600 }}>
                                +{codes.length - (height >= 140 ? 6 : 2)}
                              </span>
                            )}
                          </div>
                        )}

                        {height >= 115 && order.actual_start && (
                          <div
                            className="mt-1.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5"
                            style={{
                              fontSize: "10px",
                              fontWeight: 600,
                              backgroundColor: "rgba(142, 186, 78, 0.22)",
                              color: "#3a5f14",
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: "#6f9c32" }}
                            />
                            Actual {fmtTime(order.actual_start)}–{order.actual_end ? fmtTime(order.actual_end) : "now"}
                          </div>
                        )}
                      </div>

                      {/* Slim non-overlapping Actual Run rail placed cleanly in the right gutter */}
                      {hasActualRail && (
                        <div
                          title={`Actual run: ${fmtTime(order.actual_start)}–${order.actual_end ? fmtTime(order.actual_end) : "now"}`}
                          onClick={() => { if (!draggedRef.current) onOpen?.(order); }}
                          className="absolute z-10 cursor-pointer flex flex-col items-center"
                          style={{
                            top: actualTop + 2,
                            height: actualHeight,
                            left: `calc(${(lane + 1) * widthPct}% - 13px)`,
                            width: "8px",
                          }}
                        >
                          <div
                            style={{
                              width: "6px",
                              height: "100%",
                              borderRadius: "999px",
                              backgroundColor: "#74a334",
                              border: "1px solid #ffffff",
                              boxShadow: "0 1px 3px rgba(58, 95, 20, 0.35)",
                            }}
                          />
                        </div>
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