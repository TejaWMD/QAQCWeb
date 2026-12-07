import React from "react";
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

const fmt2 = (v) => (Number.isFinite(Number(v)) ? Number(v).toFixed(2) : "0.00");

function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  const diff = d.actual - d.theoretical;
  const pct = d.theoretical > 0 ? (d.actual / d.theoretical) * 100 : 0;
  const met = d.actual >= d.theoretical;

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3 py-2.5 text-xs space-y-1 max-w-[280px]">
      <p className="font-semibold text-[#0F294A] leading-snug">{d.product}</p>
      <div className="flex items-center justify-between gap-4 pt-0.5">
        <span className="text-slate-500">Theoretical UPM:</span>
        <span className="font-semibold text-slate-700 font-mono">{fmt2(d.theoretical)}</span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-500">Actual UPM (avg, {d.runs} run{d.runs === 1 ? "" : "s"}):</span>
        <span className={`font-semibold font-mono ${met ? "text-emerald-600" : "text-red-600"}`}>
          {fmt2(d.actual)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-1">
        <span className="text-slate-500">Variance:</span>
        <span className={`font-semibold font-mono ${met ? "text-emerald-600" : "text-red-600"}`}>
          {diff >= 0 ? "+" : ""}{fmt2(diff)} ({pct.toFixed(1)}%)
        </span>
      </div>
    </div>
  );
}

export default function TheoreticalVsActualUpmChart({ data = [] }) {
  const metCount = data.filter((d) => d.actual >= d.theoretical).length;
  const belowCount = data.length - metCount;
  const maxVal = data.reduce((m, d) => Math.max(m, d.theoretical || 0, d.actual || 0), 0);
  const xDomainMax = Math.max(10, Math.ceil((maxVal * 1.18) / 5) * 5);
  const chartHeight = Math.max(240, data.length * 46 + 24);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-1">
        <div>
          <h3 className="text-sm font-bold tracking-wide text-[#0F294A] uppercase">
            Theoretical vs Actual UPM by Product / SKU
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Units per Minute (UPM). Actual is the average of each product&apos;s runs; red bars fall below the threshold, green bars run above theoretical.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-2.5 rounded-sm bg-[#94a3b8] inline-block" />
            Theoretical
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-2.5 rounded-sm bg-[#dc2626] inline-block" />
            Below ({belowCount})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-2.5 rounded-sm bg-[#16a34a] inline-block" />
            Met / Above ({metCount})
          </span>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="h-[200px] flex items-center justify-center text-slate-400 text-sm">
          No logged products with Baseline Capacity Theoretical UPM data in this range.
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <div className="min-w-[540px]" style={{ height: chartHeight }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data}
                layout="vertical"
                barGap={2}
                barCategoryGap="24%"
                margin={{ top: 6, right: 48, left: 8, bottom: 6 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                <XAxis
                  type="number"
                  domain={[0, xDomainMax]}
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={{ stroke: "#e2e8f0" }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="product"
                  width={230}
                  tick={{ fontSize: 10, fill: "#475569" }}
                  axisLine={false}
                  tickLine={false}
                  interval={0}
                />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: "#f1f5f9" }} />
                <Bar
                  dataKey="theoretical"
                  name="Theoretical UPM"
                  fill="#94a3b8"
                  barSize={12}
                  radius={[0, 3, 3, 0]}
                >
                  <LabelList
                    dataKey="theoretical"
                    position="right"
                    formatter={fmt2}
                    style={{ fontSize: 10, fill: "#64748b", fontWeight: 500 }}
                  />
                </Bar>
                <Bar
                  dataKey="actual"
                  name="Actual UPM"
                  barSize={12}
                  radius={[0, 3, 3, 0]}
                >
                  {data.map((entry) => (
                    <Cell
                      key={entry.product}
                      fill={entry.actual >= entry.theoretical ? "#16a34a" : "#dc2626"}
                    />
                  ))}
                  <LabelList
                    dataKey="actual"
                    position="right"
                    formatter={fmt2}
                    style={{ fontSize: 10, fill: "#334155", fontWeight: 600 }}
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
