import React from "react";
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { BRAND_TOOLTIP_PROPS, shortLabel, useIsCompactScreen } from "@/lib/chartTheme";

export default function OTEfficiencyChart({ data = [] }) {
  const isCompact = useIsCompactScreen();
  const avgAchieve = data.length
    ? data.reduce((s, d) => s + (Number(d.achieve) || 0), 0) / data.length
    : 0;
  const statusLabel = data.length === 0 ? "No data" : avgAchieve >= 90 ? "Optimal" : avgAchieve >= 75 ? "Watch" : "Below Target";
  const statusColor = data.length === 0 ? "text-[#aa907a]" : avgAchieve >= 90 ? "text-[#8eba4e]" : avgAchieve >= 75 ? "text-[#c48044]" : "text-[#ec532f]";

  return (
    <div className="bg-white rounded-2xl border-2 border-[#efd5b6] p-4 sm:p-5 flex flex-col shadow-sm min-w-0">
      <h3 className="font-bold text-[#51426e] text-sm sm:text-base">OT Man-Hours vs Output</h3>
      <p className="text-xs sm:text-sm text-[#aa907a] mb-3">Labor Efficiency</p>
      <div className="flex-1 min-h-[200px] w-full">
        {data.length === 0 ? (
          <div className="h-[200px] flex items-center justify-center text-[#aa907a] text-sm">No OT data recorded yet</div>
        ) : (
          <ResponsiveContainer width="100%" height={isCompact ? 225 : 205}>
            <ComposedChart data={data} margin={{ top: 10, right: 4, left: 0, bottom: 4 }}>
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
              <YAxis yAxisId="left" width={34} domain={[0, "auto"]} tick={{ fontSize: 10, fill: "#aa907a" }} axisLine={false} tickLine={false} />
              <YAxis
                yAxisId="right"
                orientation="right"
                width={38}
                domain={[0, (max) => Math.max(100, Math.ceil((max || 0) / 10) * 10)]}
                tick={{ fontSize: 10, fill: "#aa907a" }}
                axisLine={false}
                tickLine={false}
                unit="%"
              />
              <Tooltip {...BRAND_TOOLTIP_PROPS} />
              <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
              <Bar yAxisId="left" dataKey="otHours" name="OT Hrs" fill="#fab247" maxBarSize={28} radius={[4, 4, 0, 0]} />
              <Line yAxisId="right" type="monotone" dataKey="achieve" name="Achieve %" stroke="#8eba4e" strokeWidth={2.2} dot={{ r: 3, fill: "#8eba4e" }} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-[#efd5b6] text-xs sm:text-sm">
        <span className="font-semibold text-[#51426e]">Correlation: OT Efficiency Index</span>
        <span className={`${statusColor} font-bold`}>{statusLabel}</span>
      </div>
    </div>
  );
}
