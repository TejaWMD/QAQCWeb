import React from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine } from "recharts";
import { EFFICIENCY_TARGET } from "@/lib/dashboardMetrics";
import { BRAND_TOOLTIP_PROPS, shortLabel, useIsCompactScreen } from "@/lib/chartTheme";

export default function LineEfficiencyChart({ data = [] }) {
  const isCompact = useIsCompactScreen();
  const lowest = data.length ? data.reduce((min, d) => (d.actual < min.actual ? d : min), data[0]) : null;
  const met = data.filter((d) => d.actual >= EFFICIENCY_TARGET).length;

  return (
    <div className="bg-white rounded-2xl border-2 border-[#efd5b6] p-4 sm:p-5 flex flex-col shadow-sm min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
        <h3 className="font-bold text-[#51426e] text-sm sm:text-base">Line Efficiency Rate</h3>
        <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[#f9ca76]/35 text-[#51426e] border border-[#fab247]/50">
          Target {EFFICIENCY_TARGET}%
        </span>
      </div>
      <p className="text-xs text-[#aa907a] mb-3">Actual vs target (%)</p>
      <div className="flex-1 min-h-[190px] w-full">
        {data.length === 0 ? (
          <div className="h-[190px] flex items-center justify-center text-[#aa907a] text-sm">No output recorded yet</div>
        ) : (
          <ResponsiveContainer width="100%" height={isCompact ? 205 : 190}>
            <BarChart data={data} barGap={4} margin={{ top: 10, right: 8, left: 0, bottom: 4 }}>
              <defs>
                <linearGradient id="effGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#8eba4e" />
                  <stop offset="100%" stopColor="#51426e" />
                </linearGradient>
              </defs>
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
                unit="%"
                tick={{ fontSize: 10, fill: "#aa907a" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip {...BRAND_TOOLTIP_PROPS} formatter={(v, name) => [`${v}%`, name]} />
              <ReferenceLine y={EFFICIENCY_TARGET} stroke="#ec532f" strokeDasharray="4 4" />
              <Bar dataKey="target" name="Target" fill="#bfbcb4" maxBarSize={26} radius={[4, 4, 0, 0]} />
              <Bar dataKey="actual" name="Actual" fill="url(#effGradient)" maxBarSize={26} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-[#efd5b6] text-xs sm:text-sm">
        <span className="text-[#aa907a]">Met target: <span className="font-bold text-[#8eba4e]">{met}/{data.length}</span></span>
        {lowest && <span className="text-[#ec532f] font-semibold">Lowest: {lowest.line} ({lowest.actual}%)</span>}
      </div>
    </div>
  );
}
