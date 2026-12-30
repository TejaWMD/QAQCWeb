import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { ArrowRight, CalendarDays } from "lucide-react";
import { loadMachines } from "@/lib/planning";
import { loadOrders, syncScheduledOrderStatuses } from "@/lib/production";
import { todaysSchedule } from "@/lib/batchTrace";

const TILES = [
  { key: "planned", label: "Planned", tone: "text-[#51426e] border-[#fab247]/60 bg-[#f9ca76]/30" },
  { key: "completed", label: "Completed", tone: "text-[#466b18] border-[#8eba4e]/55 bg-[#8eba4e]/20" },
  { key: "delayed", label: "Delayed", tone: "text-[#c93b1a] border-[#ec532f]/50 bg-[#ec532f]/14" },
];

export default function TodayScheduleSummary() {
  const [orders, setOrders] = useState([]);
  const [machines, setMachines] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let timer = null;
    const load = async (force = false) => {
      try {
        const [orderRows, machineRows] = await Promise.all([loadOrders({ force }), loadMachines()]);
        const { changed, updatedMap } = await syncScheduledOrderStatuses(orderRows);
        const syncedOrders = changed ? orderRows.map((o) => updatedMap.get(o.id) || o) : orderRows;
        if (!active) return;
        setOrders(syncedOrders);
        setMachines(machineRows);
      } catch {
        // Non-blocking dashboard summary card
      } finally {
        if (active) setLoading(false);
      }
    };
    const debouncedLoad = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (active) load(true);
      }, 300);
    };
    load(false);
    const unsubscribe = base44.entities.ProductionOrder.subscribe(debouncedLoad);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, []);

  const summary = useMemo(() => todaysSchedule({ orders, machines }), [orders, machines]);

  return (
    <div className="bg-white rounded-3xl border-2 border-[#efd5b6] p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-2xl bg-[#f9ca76]/45 flex items-center justify-center shrink-0">
            <CalendarDays className="w-5 h-5 text-[#51426e]" />
          </div>
          <div>
            <h3 className="text-[#51426e] text-base font-extrabold leading-tight">Today&apos;s Schedule</h3>
            <span className="text-xs font-semibold text-[#6e5c52]">
              {loading ? "…" : `${summary.total} order${summary.total === 1 ? "" : "s"}`}
            </span>
          </div>
        </div>
        <Link
          to="/production-schedule"
          className="text-sm text-[#51426e] bg-[#f6e7d3] hover:bg-[#f9ca76] px-3.5 py-1.5 rounded-full inline-flex items-center gap-1.5 font-bold transition-colors"
        >
          Schedule <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {TILES.map((tile) => (
          <div key={tile.key} className={`rounded-2xl border-2 px-4 py-3 ${tile.tone}`}>
            <p className="text-xs font-bold opacity-90">{tile.label}</p>
            <p className="text-2xl font-extrabold leading-tight mt-0.5">{summary[tile.key]}</p>
          </div>
        ))}
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        <span className="text-xs text-[#6e5c52] font-bold mr-1">
          Idle ({summary.idle.length}):
        </span>
        {loading ? (
          <span className="text-xs text-[#6e5c52]">—</span>
        ) : summary.idle.length === 0 ? (
          <span className="text-xs px-3 py-1 rounded-full bg-[#8eba4e]/20 text-[#466b18] font-bold">All machines active</span>
        ) : (
          summary.idle.map((name) => (
            <span
              key={name}
              className="text-xs px-3 py-1 rounded-full border border-[#e6d6c3] bg-[#fdf7ef] text-[#51426e] font-semibold"
            >
              {name}
            </span>
          ))
        )}
      </div>
    </div>
  );
}
