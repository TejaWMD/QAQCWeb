import React, { useMemo } from "react";
import { createPortal } from "react-dom";
import { Clock, Printer } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { productDisplayName } from "@/lib/productMaster";
import {
  SLOT_MINUTES,
  fmtQty,
  fmtTime,
  localDateStr,
  minuteOfDay,
} from "@/lib/production";
import { primaryButton, subtleButton } from "@/components/planning/styles";

const PRINT_CARD_TONES = {
  Planned: { bg: "#dce7f7", border: "#9eb8e0", text: "#1a3353", sub: "#334e70" },
  "In Progress": { bg: "#fef3c7", border: "#f59e0b", text: "#78350f", sub: "#92400e" },
  Completed: { bg: "#dcfce7", border: "#6ee7b7", text: "#14532d", sub: "#166534" },
  Cancelled: { bg: "#f1f5f9", border: "#cbd5e1", text: "#64748b", sub: "#94a3b8" },
};

const pad2 = (n) => String(n).padStart(2, "0");

export const formatScheduleHeaderDate = (dateStr) => {
  if (!dateStr) return "";
  const [y, m, d] = String(dateStr).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return String(dateStr);
  const dt = new Date(y, m - 1, d);
  if (Number.isNaN(dt.getTime())) return String(dateStr);
  return dt.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const endMinuteOf = (order) => {
  if (!order.planned_end) return minuteOfDay(order.planned_start) + 60;
  const sameDay = localDateStr(order.planned_end) === localDateStr(order.planned_start);
  const raw = minuteOfDay(order.planned_end) + (sameDay ? 0 : 1440);
  return Math.min(1440, Math.max(minuteOfDay(order.planned_start) + SLOT_MINUTES, raw));
};

const laneLayout = (list) => {
  const sorted = [...list].sort((a, b) => minuteOfDay(a.planned_start) - minuteOfDay(b.planned_start));
  const laneEnds = [];
  const placed = sorted.map((order) => {
    const startMin = minuteOfDay(order.planned_start);
    const endMin = endMinuteOf(order);
    let lane = laneEnds.findIndex((end) => end <= startMin);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(0);
    }
    laneEnds[lane] = endMin;
    return { order, startMin, endMin, lane };
  });
  return { placed, lanes: Math.max(1, laneEnds.length) };
};

const PRINT_STYLE_CSS = `
@page {
  size: A4 landscape;
  margin: 7mm;
}

#schedule-print-portal {
  display: none;
}

.wmg-print-sheet {
  background: #ffffff !important;
  color: #1e293b !important;
  font-family: 'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif !important;
  box-sizing: border-box !important;
  -webkit-print-color-adjust: exact !important;
  print-color-adjust: exact !important;
}

.wmg-print-sheet * {
  box-sizing: border-box !important;
  -webkit-print-color-adjust: exact !important;
  print-color-adjust: exact !important;
}

@media print {
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    width: 100% !important;
    height: auto !important;
    background: #ffffff !important;
    background-image: none !important;
    overflow: visible !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }

  body > *:not(#schedule-print-portal) {
    display: none !important;
  }

  #schedule-print-portal {
    display: block !important;
    position: static !important;
    width: 100% !important;
    height: 192mm !important;
    margin: 0 !important;
    padding: 0 !important;
    overflow: hidden !important;
    background: #ffffff !important;
    page-break-after: avoid !important;
    break-after: avoid !important;
  }
}
`;

/**
 * Pure landscape A4 schedule canvas used both in Print Preview and the actual print portal.
 * Defaults to 08:00–22:00 (8AM to 10PM) so the entire shift fits cleanly on one page.
 */
export function SchedulePrintCanvas({
  machines = [],
  orders = [],
  products = [],
  dateStr = "",
  locationLabel = "",
  startHour = 8,
  endHour = 22,
  showEmptyMachines = true,
  heightStyle = "100%",
}) {
  const safeStart = Math.max(0, Math.min(23, Number.isFinite(Number(startHour)) ? Number(startHour) : 8));
  const safeEnd = Math.max(safeStart + 1, Math.min(24, Number.isFinite(Number(endHour)) ? Number(endHour) : 22));
  const totalHours = safeEnd - safeStart;
  const startMinTotal = safeStart * 60;
  const endMinTotal = safeEnd * 60;
  const totalMins = totalHours * 60;

  const hours = useMemo(
    () => Array.from({ length: totalHours + 1 }, (_, i) => safeStart + i),
    [safeStart, totalHours]
  );

  const productById = useMemo(() => {
    const map = new Map();
    products.forEach((p) => {
      if (p?.id) map.set(p.id, p);
    });
    return map;
  }, [products]);

  const productByCode = useMemo(() => {
    const map = new Map();
    products.forEach((p) => {
      const code = String(p?.product_code || "").trim().toUpperCase();
      if (code && !map.has(code)) map.set(code, p);
    });
    return map;
  }, [products]);

  const resolveOrderName = (order) => {
    const prod =
      productById.get(order.product_id) ||
      productByCode.get(String(order.product_code || "").trim().toUpperCase()) ||
      null;
    return (prod ? productDisplayName(prod) : "") || order.product_name || order.product_code || "—";
  };

  const activeMachines = useMemo(() => {
    if (showEmptyMachines) return machines;
    const withOrders = new Set(
      orders.map((o) => String(o.machine || "").trim().toLowerCase()).filter(Boolean)
    );
    const filtered = machines.filter((m) => withOrders.has(String(m.name || "").trim().toLowerCase()));
    return filtered.length > 0 ? filtered : machines;
  }, [machines, orders, showEmptyMachines]);

  const ordersOf = (machineName) => {
    const key = String(machineName || "").trim().toLowerCase();
    return orders.filter((o) => String(o.machine || "").trim().toLowerCase() === key);
  };

  const colCount = Math.max(1, activeMachines.length);
  const compactCards = colCount >= 9 || totalHours >= 18;

  return (
    <div
      className="wmg-print-sheet"
      style={{
        width: "100%",
        height: heightStyle,
        display: "flex",
        flexDirection: "column",
        padding: "2px 4px 4px 4px",
        background: "#ffffff",
      }}
    >
      {/* Sheet Header */}
      <div
        style={{
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "space-between",
          paddingBottom: "6px",
          marginBottom: "4px",
          borderBottom: "1px solid #e2e8f0",
          flexShrink: 0,
        }}
      >
        <div>
          <div
            style={{
              fontSize: "14px",
              fontWeight: 800,
              letterSpacing: "0.03em",
              color: "#1e293b",
              lineHeight: 1.15,
              textTransform: "uppercase",
            }}
          >
            PRODUCTION SCHEDULE
          </div>
          <div
            style={{
              fontSize: "10.5px",
              fontWeight: 500,
              color: "#475569",
              marginTop: "2px",
              lineHeight: 1.2,
            }}
          >
            {formatScheduleHeaderDate(dateStr)}
            {locationLabel && locationLabel !== "all" ? ` · ${locationLabel}` : ""}
          </div>
        </div>
        <div
          style={{
            fontSize: "9.5px",
            fontWeight: 600,
            color: "#64748b",
            textAlign: "right",
            lineHeight: 1.25,
          }}
        >
          <div>
            {pad2(safeStart)}:00 – {pad2(safeEnd)}:00
          </div>
          <div style={{ fontWeight: 500 }}>
            {orders.length} order{orders.length === 1 ? "" : "s"}
          </div>
        </div>
      </div>

      {/* Main Grid */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          border: "1px solid #cbd5e1",
          borderRadius: "4px",
          overflow: "hidden",
          background: "#ffffff",
        }}
      >
        {/* Machine Column Header Row */}
        <div
          style={{
            display: "flex",
            flexShrink: 0,
            borderBottom: "1px solid #cbd5e1",
            background: "#f8fafc",
            minHeight: "28px",
          }}
        >
          <div
            style={{
              width: "44px",
              flexShrink: 0,
              borderRight: "1px solid #cbd5e1",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#64748b",
            }}
          >
            <Clock style={{ width: "12px", height: "12px" }} />
          </div>
          <div
            style={{
              flex: 1,
              display: "grid",
              gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))`,
            }}
          >
            {activeMachines.length === 0 ? (
              <div
                style={{
                  padding: "6px",
                  textAlign: "center",
                  fontSize: "9px",
                  fontWeight: 700,
                  color: "#64748b",
                }}
              >
                NO MACHINES
              </div>
            ) : (
              activeMachines.map((machine, idx) => (
                <div
                  key={machine.id || machine.name}
                  style={{
                    padding: "4px 4px",
                    textAlign: "center",
                    fontSize: colCount >= 10 ? "7.5px" : "8.5px",
                    fontWeight: 700,
                    color: "#334155",
                    textTransform: "uppercase",
                    lineHeight: 1.15,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    wordBreak: "break-word",
                    borderRight: idx < activeMachines.length - 1 ? "1px solid #e2e8f0" : "none",
                  }}
                >
                  {machine.name}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Timeline Body */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            position: "relative",
          }}
        >
          {/* Left Time Axis */}
          <div
            style={{
              width: "44px",
              flexShrink: 0,
              position: "relative",
              borderRight: "1px solid #cbd5e1",
              background: "#fafafa",
            }}
          >
            {hours.map((h) => {
              const pct = ((h - safeStart) / totalHours) * 100;
              const translate =
                h === safeStart
                  ? "translateY(2px)"
                  : h === safeEnd
                  ? "translateY(-100%)"
                  : "translateY(-50%)";
              return (
                <div
                  key={h}
                  style={{
                    position: "absolute",
                    left: 0,
                    right: "4px",
                    top: `${pct}%`,
                    transform: translate,
                    textAlign: "right",
                    fontSize: totalHours >= 18 ? "7px" : "8px",
                    fontWeight: 600,
                    color: "#475569",
                    fontVariantNumeric: "tabular-nums",
                    lineHeight: 1,
                  }}
                >
                  {pad2(h)}:00
                </div>
              );
            })}
          </div>

          {/* Columns Area */}
          <div
            style={{
              flex: 1,
              position: "relative",
              display: "grid",
              gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))`,
              background: "#ffffff",
            }}
          >
            {/* Horizontal hour & half-hour guide lines */}
            <div
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                zIndex: 1,
              }}
            >
              {hours.map((h) => {
                const pct = ((h - safeStart) / totalHours) * 100;
                const halfPct = ((h - safeStart + 0.5) / totalHours) * 100;
                return (
                  <React.Fragment key={h}>
                    {h > safeStart && h < safeEnd && (
                      <div
                        style={{
                          position: "absolute",
                          left: 0,
                          right: 0,
                          top: `${pct}%`,
                          borderTop: "1px solid #e2e8f0",
                        }}
                      />
                    )}
                    {h < safeEnd && (
                      <div
                        style={{
                          position: "absolute",
                          left: 0,
                          right: 0,
                          top: `${halfPct}%`,
                          borderTop: "1px dashed #f1f5f9",
                        }}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {/* Machine Columns with Order Blocks */}
            {activeMachines.map((machine, idx) => {
              const { placed, lanes } = laneLayout(ordersOf(machine.name));
              return (
                <div
                  key={machine.id || machine.name}
                  style={{
                    position: "relative",
                    borderRight: idx < activeMachines.length - 1 ? "1px solid #e2e8f0" : "none",
                    zIndex: 2,
                    overflow: "hidden",
                  }}
                >
                  {placed.map(({ order, startMin, endMin, lane }) => {
                    if (endMin <= startMinTotal || startMin >= endMinTotal) return null;
                    const visStart = Math.max(startMinTotal, startMin);
                    const visEnd = Math.min(endMinTotal, endMin);
                    const topPct = ((visStart - startMinTotal) / totalMins) * 100;
                    const heightPct = Math.max(4, ((visEnd - visStart) / totalMins) * 100);
                    const widthPct = 100 / lanes;
                    const tone = PRINT_CARD_TONES[order.status] || PRINT_CARD_TONES.Planned;
                    const batches = Number(order.batches) || 1;
                    const codes = Array.isArray(order.batch_codes) ? order.batch_codes : [];
                    const displayTitle = resolveOrderName(order);

                    return (
                      <div
                        key={order.id}
                        style={{
                          position: "absolute",
                          top: `calc(${topPct}% + 1px)`,
                          height: `calc(${heightPct}% - 2px)`,
                          left: `calc(${lane * widthPct}% + 2px)`,
                          width: `calc(${widthPct}% - 4px)`,
                          backgroundColor: tone.bg,
                          border: `1px solid ${tone.border}`,
                          borderRadius: "3px",
                          padding: compactCards ? "2px 3px" : "3px 5px",
                          overflow: "hidden",
                          color: tone.text,
                          textDecoration: order.status === "Cancelled" ? "line-through" : "none",
                          display: "flex",
                          flexDirection: "column",
                          gap: "1px",
                        }}
                      >
                        <div
                          style={{
                            fontSize: compactCards ? "7px" : "8px",
                            fontWeight: 800,
                            lineHeight: 1.15,
                            textTransform: "uppercase",
                            color: tone.text,
                            wordBreak: "break-word",
                          }}
                        >
                          {displayTitle}
                        </div>
                        <div
                          style={{
                            fontSize: compactCards ? "6.5px" : "7.2px",
                            fontWeight: 600,
                            lineHeight: 1.15,
                            color: tone.sub,
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          {fmtTime(order.planned_start)} - {fmtTime(order.planned_end)} ({batches}{" "}
                          {batches === 1 ? "batch" : "batches"})
                        </div>
                        {codes.length > 0 && (
                          <div
                            style={{
                              fontSize: compactCards ? "6.2px" : "7px",
                              lineHeight: 1.15,
                              fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
                              color: tone.sub,
                            }}
                          >
                            {codes.map((c) => (
                              <div key={c} style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                {c}
                              </div>
                            ))}
                          </div>
                        )}
                        <div
                          style={{
                            fontSize: compactCards ? "6.5px" : "7.2px",
                            fontWeight: 600,
                            lineHeight: 1.15,
                            color: tone.sub,
                            marginTop: "1px",
                          }}
                        >
                          • {fmtQty(order.quantity_cartons)} Carton
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Portal mounted onto document.body while ProductionSchedule is open so BOTH
 * the "Print" button and browser Ctrl+P print a single clean A4 landscape page.
 */
export function SchedulePrintPortal(props) {
  if (typeof document === "undefined") return null;
  return (
    <>
      <style>{PRINT_STYLE_CSS}</style>
      {createPortal(
        <div id="schedule-print-portal">
          <SchedulePrintCanvas {...props} heightStyle="192mm" />
        </div>,
        document.body
      )}
    </>
  );
}

const START_HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => i);
const END_HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => i + 1);

/**
 * Interactive Print Preview Dialog allowing the user to verify the 8AM–10PM
 * landscape layout (or tweak start/end hours) before printing.
 */
export function SchedulePrintPreviewDialog({
  open,
  onClose,
  machines = [],
  orders = [],
  products = [],
  dateStr = "",
  locationLabel = "",
  startHour = 8,
  endHour = 22,
  onChangeStartHour,
  onChangeEndHour,
  showEmptyMachines = true,
  onToggleShowEmptyMachines,
}) {
  const handlePrint = () => {
    window.print();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose?.()}>
      <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] max-w-6xl w-[96vw] max-h-[94dvh] flex flex-col p-4 sm:p-5">
        <DialogHeader className="shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <div>
              <DialogTitle className="text-[#0F294A] text-base sm:text-lg font-bold">
                Print Preview — Production Schedule
              </DialogTitle>
              <p className="text-xs text-[#64748B] mt-0.5">
                A4 Landscape · Fits {pad2(startHour)}:00 to {pad2(endHour)}:00 on one page
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-[#64748B] font-medium">From</span>
                <Select
                  value={String(startHour)}
                  onValueChange={(v) => {
                    const next = Number(v);
                    onChangeStartHour?.(next);
                    if (next >= endHour) onChangeEndHour?.(Math.min(24, next + 1));
                  }}
                >
                  <SelectTrigger className="h-8 w-[84px] text-xs bg-white border-[#E2E8F0]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {START_HOUR_OPTIONS.map((h) => (
                      <SelectItem key={h} value={String(h)}>
                        {pad2(h)}:00
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="text-[#64748B] font-medium">To</span>
                <Select
                  value={String(endHour)}
                  onValueChange={(v) => {
                    const next = Number(v);
                    onChangeEndHour?.(next);
                    if (next <= startHour) onChangeStartHour?.(Math.max(0, next - 1));
                  }}
                >
                  <SelectTrigger className="h-8 w-[84px] text-xs bg-white border-[#E2E8F0]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {END_HOUR_OPTIONS.map((h) => (
                      <SelectItem key={h} value={String(h)}>
                        {pad2(h)}:00
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  onChangeStartHour?.(8);
                  onChangeEndHour?.(22);
                }}
                className="h-8 px-2.5 text-xs border-[#E2E8F0] bg-white text-[#0F294A]"
              >
                8AM – 10PM
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  onChangeStartHour?.(0);
                  onChangeEndHour?.(24);
                }}
                className="h-8 px-2.5 text-xs border-[#E2E8F0] bg-white text-[#0F294A]"
              >
                Full Day
              </Button>
              <label className="inline-flex items-center gap-1.5 text-xs text-[#64748B] cursor-pointer select-none ml-1">
                <input
                  type="checkbox"
                  checked={showEmptyMachines}
                  onChange={(e) => onToggleShowEmptyMachines?.(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Show empty tanks
              </label>
            </div>
          </div>
        </DialogHeader>

        {/* Preview Stage (A4 Landscape Aspect Ratio ~ 297:210) */}
        <div className="flex-1 min-h-0 overflow-auto rounded-xl bg-slate-200/70 p-3 sm:p-4 flex justify-center">
          <div
            className="bg-white shadow-md border border-slate-300 w-full"
            style={{
              maxWidth: "1020px",
              aspectRatio: "297 / 210",
              minHeight: "520px",
              padding: "12px",
            }}
          >
            <SchedulePrintCanvas
              machines={machines}
              orders={orders}
              products={products}
              dateStr={dateStr}
              locationLabel={locationLabel}
              startHour={startHour}
              endHour={endHour}
              showEmptyMachines={showEmptyMachines}
              heightStyle="100%"
            />
          </div>
        </div>

        <DialogFooter className="shrink-0 pt-2">
          <Button type="button" variant="outline" onClick={onClose} className={`${subtleButton} w-full sm:w-auto`}>
            Close
          </Button>
          <Button type="button" onClick={handlePrint} className={`${primaryButton} w-full sm:w-auto`}>
            <Printer className="w-4 h-4 mr-1.5" /> Print Schedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
