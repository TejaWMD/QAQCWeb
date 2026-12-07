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
} from "recharts";

const fmt2 = (v) => (Number.isFinite(Number(v)) ? Number(v).toFixed(2) : "0.00");

export default function LineUpmBaselineChart({ data = [] }) {
  const withBaseline = data.filter((d) => d.baseline > 0);
  const metCount = withBaseline.filter((d) => d.actual >= d.baseline).length;

  return (
    <div className="bg-slate-50 rounded-xl border border-slate-200 p-5 flex flex-col">
      <div className="flex items-center justify-between mb-1">
        <h3 className="font-semibold text-[#0F294A]">Line UPM vs Baseline</h3>
        <span className="text-xs text-slate-500">Units / min</span>
      </div>
      <p className="text-xs text-slate-500 mb-3">Average actual UPM vs theoretical baseline per line</p>
      <div className="flex-1 min-h-[180px]">
        {data.length === 0 ? (
          <div className="h-[180px] flex items-center justify-center text-slate-400 text-sm">
            No UPM data recorded yet
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={data} barGap={4} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="line" tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
              <Tooltip formatter={(v, name) => [`${fmt2(v)} UPM`, name]} />
              <Bar dataKey="baseline" name="Baseline UPM" fill="#94a3b8" radius={[4, 4, 0, 0]} />
              <Bar dataKey="actual" name="Actual UPM" radius={[4, 4, 0, 0]}>
                {data.map((entry) => (
                  <Cell
                    key={entry.line}
                    fill={entry.baseline > 0 && entry.actual < entry.baseline ? "#dc2626" : "#16a34a"}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-200 text-xs sm:text-sm">
        <span className="text-slate-600">
          Met baseline:{" "}
          <span className="font-semibold text-emerald-600">
            {metCount}/{withBaseline.length}
          </span>
        </span>
        <span className="text-slate-500 text-xs">Gray = Baseline · Green/Red = Actual</span>
      </div>
    </div>
  );
}
