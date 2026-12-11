import React from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LabelList } from "recharts";
import { BRAND_TOOLTIP_PROPS, shortLabel, useIsCompactScreen } from "@/lib/chartTheme";

export default function DowntimeByLineChart({ data = [] }) {
  const isCompact = useIsCompactScreen();
  const total = data.reduce((s, d) => s + (Number(d.total) || 0), 0);
  const chartHeight = Math.max(200, data.length * (isCompact ? 34 : 38) + 20);

  return (
    <div className="bg-white rounded-2xl border-2 border-[#efd5b6] p-4 sm:p-5 flex flex-col shadow-sm min-w-0">
      <h3 className="font-bold text-[#51426e] text-sm sm:text-base">Downtime Breakdown by Line</h3>
      <p className="text-xs sm:text-sm text-[#aa907a] mb-3">Planned vs unplanned minutes</p>
      <div className="flex-1 min-h-[200px] w-full overflow-y-auto max-h-[360px]">
        {data.length === 0 ? (
          <div className="h-[200px] flex items-center justify-center text-[#aa907a] text-sm">No downtime recorded yet</div>
        ) : (
          <ResponsiveContainer width="100%" height={chartHeight}>
            <BarChart data={data} layout="vertical" margin={{ top: 4, right: isCompact ? 46 : 56, left: 4, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#efd5b6" />
              <XAxis type="number" tick={{ fontSize: isCompact ? 10 : 12, fill: "#aa907a" }} axisLine={false} tickLine={false} />
              <YAxis
                type="category"
                dataKey="line"
                width={isCompact ? 62 : 76}
                tickFormatter={(v) => shortLabel(v, isCompact ? 9 : 12)}
                tick={{ fontSize: isCompact ? 10 : 12, fill: "#51426e" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip {...BRAND_TOOLTIP_PROPS} formatter={(v, name) => [`${v} min`, name]} />
              <Bar dataKey="unplanned" name="Unplanned" stackId="a" fill="#ec532f" />
              <Bar dataKey="planned" name="Planned" stackId="a" fill="#8eba4e" radius={[0, 4, 4, 0]}>
                <LabelList
                  dataKey="total"
                  position="right"
                  formatter={(v) => `${v}m`}
                  style={{ fontSize: isCompact ? 10 : 11, fill: "#51426e", fontWeight: 600 }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-[#efd5b6] text-xs sm:text-sm">
        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          <span className="flex items-center gap-1.5 text-[#51426e]">
            <span className="w-3 h-3 rounded-sm bg-[#ec532f]" /> Unplanned
          </span>
          <span className="flex items-center gap-1.5 text-[#51426e]">
            <span className="w-3 h-3 rounded-sm bg-[#8eba4e]" /> Planned
          </span>
        </div>
        <span className="text-[#aa907a]">Total: <span className="font-bold text-[#c48044]">{total} min</span></span>
      </div>
    </div>
  );
}
