import React from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { BRAND_TOOLTIP_PROPS, shortLabel, useIsCompactScreen } from "@/lib/chartTheme";

export default function OutputByLineChart({ data = [] }) {
  const isCompact = useIsCompactScreen();
  const topLine = data.length
    ? data.reduce((max, d) => (d.good > max.good ? d : max), data[0])
    : { line: "—" };

  const fmtYAxis = (v) => {
    const n = Number(v) || 0;
    if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k`;
    return String(n);
  };

  return (
    <div className="bg-white rounded-2xl border-2 border-[#efd5b6] p-4 sm:p-5 flex flex-col shadow-sm min-w-0 overflow-hidden">
      <h3 className="font-bold text-[#51426e] text-sm sm:text-base">Output by Line</h3>
      <p className="text-xs text-[#aa907a] mb-3">Good vs Rejected</p>
      <div className="flex-1 min-h-[190px] w-full min-w-0">
        {data.length === 0 ? (
          <div className="h-[190px] flex items-center justify-center text-[#aa907a] text-sm">No data yet</div>
        ) : (
          <ResponsiveContainer width="100%" height={isCompact ? 205 : 190}>
            <BarChart data={data} barGap={4} margin={{ top: 8, right: 6, left: isCompact ? -4 : 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#efd5b6" />
              <XAxis
                dataKey="line"
                interval={0}
                angle={isCompact && data.length > 4 ? -25 : 0}
                textAnchor={isCompact && data.length > 4 ? "end" : "middle"}
                height={isCompact && data.length > 4 ? 40 : 26}
                tickFormatter={(v) => shortLabel(v, isCompact ? 8 : 12)}
                tick={{ fontSize: isCompact ? 10 : 11, fill: "#51426e" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                width={isCompact ? 38 : 44}
                tickFormatter={fmtYAxis}
                tick={{ fontSize: 10, fill: "#aa907a" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip {...BRAND_TOOLTIP_PROPS} formatter={(v, name) => [Number(v).toLocaleString(), name]} />
              <Bar dataKey="good" name="Good Output" fill="#8eba4e" maxBarSize={28} radius={[4, 4, 0, 0]} />
              <Bar dataKey="rejected" name="Rejected" fill="#ec532f" maxBarSize={28} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-[#efd5b6] text-xs sm:text-sm">
        <span className="text-[#aa907a] font-medium">Top Line</span>
        <span className="text-[#8eba4e] font-bold truncate">{topLine.line}</span>
      </div>
    </div>
  );
}
