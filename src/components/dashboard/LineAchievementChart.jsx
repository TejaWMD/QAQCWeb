import React from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from "recharts";
import { BRAND_TOOLTIP_PROPS, shortLabel, useIsCompactScreen } from "@/lib/chartTheme";

export default function LineAchievementChart({ data = [] }) {
  const isCompact = useIsCompactScreen();
  const lowest = data.length
    ? data.reduce((min, d) => (d.actual < min.actual ? d : min), data[0])
    : { line: "—" };

  return (
    <div className="bg-white rounded-2xl border-2 border-[#efd5b6] p-4 sm:p-5 flex flex-col shadow-sm min-w-0">
      <h3 className="font-bold text-[#51426e] text-sm sm:text-base">Line Achievement Performance</h3>
      <p className="text-xs sm:text-sm text-[#aa907a] mb-3">Target vs Actual (%)</p>
      <div className="flex-1 min-h-[190px] w-full">
        {data.length === 0 ? (
          <div className="h-[190px] flex items-center justify-center text-[#aa907a] text-sm">No achievement data yet</div>
        ) : (
          <ResponsiveContainer width="100%" height={isCompact ? 205 : 190}>
            <BarChart data={data} barGap={4} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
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
                width={40}
                domain={[0, (max) => Math.max(100, Math.ceil((max || 0) / 10) * 10)]}
                tick={{ fontSize: 10, fill: "#aa907a" }}
                axisLine={false}
                tickLine={false}
                unit="%"
              />
              <Tooltip {...BRAND_TOOLTIP_PROPS} formatter={(v, name) => [`${v}%`, name]} />
              <Bar dataKey="target" name="Target" fill="#bfbcb4" maxBarSize={28} radius={[4, 4, 0, 0]} />
              <Bar dataKey="actual" name="Actual" maxBarSize={28} radius={[4, 4, 0, 0]}>
                {data.map((d, i) => (
                  <Cell key={i} fill={d.actual >= 90 ? "#8eba4e" : "#ec532f"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-[#efd5b6] text-xs sm:text-sm">
        <span className="text-[#8eba4e] font-semibold">Target Threshold: 90%</span>
        <span className="text-[#ec532f] font-semibold">Lowest: {lowest.line}</span>
      </div>
    </div>
  );
}
