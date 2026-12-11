import React, { useMemo, useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  LabelList,
} from "recharts";
import { Maximize2, Minimize2 } from "lucide-react";
import { useIsCompactScreen } from "@/lib/chartTheme";

const fmt2 = (v) => (Number.isFinite(Number(v)) ? Number(v).toFixed(2) : "0.00");

function truncateLabel(name, max = 34) {
  const s = String(name || "").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  const diff = d.actual - d.theoretical;
  const pct = d.theoretical > 0 ? (d.actual / d.theoretical) * 100 : 0;
  const met = d.actual >= d.theoretical;

  return (
    <div className="bg-white border-2 border-[#efd5b6] rounded-2xl shadow-xl px-3 py-2 text-xs space-y-1 max-w-[260px]">
      <p className="font-bold text-[#51426e] leading-snug">{d.product}</p>
      <div className="flex items-center justify-between gap-4 pt-0.5">
        <span className="text-[#aa907a]">Theoretical UPM:</span>
        <span className="font-semibold text-[#51426e] font-mono">{fmt2(d.theoretical)}</span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[#aa907a]">Actual UPM ({d.runs} run{d.runs === 1 ? "" : "s"}):</span>
        <span className={`font-semibold font-mono ${met ? "text-[#8eba4e]" : "text-[#ec532f]"}`}>
          {fmt2(d.actual)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 border-t border-[#efd5b6] pt-1">
        <span className="text-[#aa907a]">Variance:</span>
        <span className={`font-semibold font-mono ${met ? "text-[#8eba4e]" : "text-[#ec532f]"}`}>
          {diff >= 0 ? "+" : ""}{fmt2(diff)} ({pct.toFixed(1)}%)
        </span>
      </div>
    </div>
  );
}

export default function TheoreticalVsActualUpmChart({ data = [] }) {
  const isCompact = useIsCompactScreen();
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState(false);

  const metCount = useMemo(() => data.filter((d) => d.actual >= d.theoretical).length, [data]);
  const belowCount = data.length - metCount;

  const visibleData = useMemo(() => {
    if (filter === "below") return data.filter((d) => d.actual < d.theoretical);
    if (filter === "met") return data.filter((d) => d.actual >= d.theoretical);
    return data;
  }, [data, filter]);

  const maxVal = visibleData.reduce((m, d) => Math.max(m, d.theoretical || 0, d.actual || 0), 0);
  const xDomainMax = Math.max(10, Math.ceil((maxVal * 1.18) / 5) * 5);
  const chartHeight = Math.max(180, visibleData.length * (isCompact ? 30 : 28) + 20);

  return (
    <div className="bg-white rounded-2xl border-2 border-[#efd5b6] p-4 sm:p-5 shadow-sm min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-2">
        <div className="min-w-0">
          <h3 className="text-xs sm:text-sm font-bold tracking-wide text-[#51426e] uppercase">
            Theoretical vs Actual UPM by Product / SKU
          </h3>
          <p className="text-[11px] text-[#aa907a] mt-0.5">
            Units/min (UPM) avg per product vs Baseline Capacity threshold.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex flex-wrap items-center rounded-2xl sm:rounded-full bg-[#efd5b6]/50 border border-[#efd5b6] p-0.5 text-[11px] gap-0.5">
            <button
              type="button"
              onClick={() => setFilter("all")}
              className={`px-2.5 py-1 rounded-full transition-colors ${
                filter === "all" ? "bg-[#51426e] text-white font-semibold" : "text-[#51426e] hover:bg-[#efd5b6]"
              }`}
            >
              All ({data.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter("below")}
              className={`px-2.5 py-1 rounded-full transition-colors inline-flex items-center gap-1 ${
                filter === "below" ? "bg-[#ec532f] text-white font-semibold" : "text-[#ec532f] hover:bg-[#ec532f]/10"
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${filter === "below" ? "bg-white" : "bg-[#ec532f]"}`} />
              Below ({belowCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter("met")}
              className={`px-2.5 py-1 rounded-full transition-colors inline-flex items-center gap-1 ${
                filter === "met" ? "bg-[#8eba4e] text-white font-semibold" : "text-[#8eba4e] hover:bg-[#8eba4e]/15"
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${filter === "met" ? "bg-white" : "bg-[#8eba4e]"}`} />
              Met ({metCount})
            </button>
          </div>

          {visibleData.length > 10 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#efd5b6] bg-[#fdf8f1] text-[11px] font-semibold text-[#51426e] hover:bg-[#f9ca76]/45 transition-colors"
              title={expanded ? "Condense chart height" : "Expand all products"}
            >
              {expanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
              {expanded ? "Condense" : "Expand"}
            </button>
          )}
        </div>
      </div>

      {visibleData.length === 0 ? (
        <div className="h-[140px] flex items-center justify-center text-[#aa907a] text-xs text-center px-4">
          {data.length === 0
            ? "No logged products with Baseline Capacity Theoretical UPM data in this range."
            : "No products match this filter."}
        </div>
      ) : (
        <div className={`mt-2 overflow-x-auto ${expanded ? "" : "max-h-[320px] overflow-y-auto pr-1"}`}>
          <div className="w-full min-w-[300px] sm:min-w-[480px]" style={{ height: chartHeight }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={visibleData}
                layout="vertical"
                barGap={2}
                barCategoryGap="18%"
                margin={{ top: 4, right: isCompact ? 38 : 44, left: 4, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#efd5b6" />
                <XAxis
                  type="number"
                  domain={[0, xDomainMax]}
                  tick={{ fontSize: 10, fill: "#aa907a" }}
                  axisLine={{ stroke: "#bfbcb4" }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="product"
                  width={isCompact ? 112 : 200}
                  tickFormatter={(v) => truncateLabel(v, isCompact ? 16 : 30)}
                  tick={{ fontSize: 10, fill: "#51426e" }}
                  axisLine={false}
                  tickLine={false}
                  interval={0}
                />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: "rgba(239, 213, 182, 0.35)" }} />
                <Bar
                  dataKey="theoretical"
                  name="Theoretical UPM"
                  fill="#bfbcb4"
                  barSize={isCompact ? 7 : 8}
                  radius={[0, 3, 3, 0]}
                >
                  <LabelList
                    dataKey="theoretical"
                    position="right"
                    formatter={fmt2}
                    style={{ fontSize: 9, fill: "#aa907a", fontWeight: 500 }}
                  />
                </Bar>
                <Bar
                  dataKey="actual"
                  name="Actual UPM"
                  barSize={isCompact ? 7 : 8}
                  radius={[0, 3, 3, 0]}
                >
                  {visibleData.map((entry) => (
                    <Cell
                      key={entry.product}
                      fill={entry.actual >= entry.theoretical ? "#8eba4e" : "#ec532f"}
                    />
                  ))}
                  <LabelList
                    dataKey="actual"
                    position="right"
                    formatter={fmt2}
                    style={{ fontSize: 9, fill: "#51426e", fontWeight: 600 }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
