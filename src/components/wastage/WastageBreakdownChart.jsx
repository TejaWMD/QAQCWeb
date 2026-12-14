import React from "react";
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from "recharts";
import { BRAND_SERIES, BRAND_TOOLTIP_PROPS } from "@/lib/chartTheme";

export default function WastageBreakdownChart({ data = [] }) {
  const sorted = [...data].filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  return (
    <div className="w-full flex flex-col min-w-0">
      <div className="h-[190px] w-full min-w-0">
        {sorted.length === 0 ? (
          <div className="h-full flex items-center justify-center text-sm text-[#aa907a]">No wastage data</div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={sorted} dataKey="value" nameKey="name" innerRadius="54%" outerRadius="82%" paddingAngle={2}>
                {sorted.map((_, i) => (
                  <Cell key={i} fill={BRAND_SERIES[i % BRAND_SERIES.length]} />
                ))}
              </Pie>
              <Tooltip
                {...BRAND_TOOLTIP_PROPS}
                formatter={(v) => [`${Number(v).toLocaleString()} pcs`, "Waste"]}
              />
            </PieChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2 text-xs mt-2.5 max-h-[160px] overflow-y-auto pr-1">
        {sorted.map((d, i) => (
          <div key={d.name} className="flex items-center gap-1.5 min-w-0">
            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: BRAND_SERIES[i % BRAND_SERIES.length] }} />
            <span className="text-[#51426e] truncate">{d.name}</span>
            <span className="ml-auto font-semibold text-[#c48044] shrink-0 tabular-nums">{d.value.toLocaleString()}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
