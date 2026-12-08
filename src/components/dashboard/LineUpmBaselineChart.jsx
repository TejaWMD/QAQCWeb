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
    <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col shadow-sm">
      <div className="flex items-center justify-between mb-1">
        <h3 className="font-semibold text-[#51426e]">Line UPM vs Baseline</h3>
        <span className="text-xs text-[#756256]">Units / min</span>
      </div>
      <p className="text-xs text-[#756256] mb-3">Average actual UPM vs theoretical baseline per line</p>
      <div className="flex-1 min-h-[180px]">
        {data.length === 0 ? (
          <div className="h-[180px] flex items-center justify-center text-[#756256] text-sm">
            No UPM data recorded yet
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={data} barGap={4} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#efd5b6" />
              <XAxis dataKey="line" tick={{ fontSize: 11, fill: "#756256" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#756256" }} axisLine={false} tickLine={false} />
              <Tooltip formatter={(v, name) => [`${fmt2(v)} UPM`, name]} />
              <Bar dataKey="baseline" name="Baseline UPM" fill="#bfbcb4" radius={[4, 4, 0, 0]} />
              <Bar dataKey="actual" name="Actual UPM" radius={[4, 4, 0, 0]}>
                {data.map((entry) => (
                  <Cell
                    key={entry.line}
                    fill={entry.baseline > 0 && entry.actual < entry.baseline ? "#ec532f" : "#8eba4e"}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="flex items-center justify-between mt-3 pt-3 border-t border-[#efd5b6] text-xs sm:text-sm">
        <span className="text-[#756256]">
          Met baseline:{" "}
          <span className="font-semibold text-[#4f7320]">
            {metCount}/{withBaseline.length}
          </span>
        </span>
        <span className="text-[#756256] text-xs">Stone = Baseline · Green/Red = Actual</span>
      </div>
    </div>
  );
}
