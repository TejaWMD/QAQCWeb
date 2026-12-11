import React from "react";
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, Cell } from "recharts";
import { BRAND_SERIES, BRAND_TOOLTIP_PROPS, shortLabel, useIsCompactScreen } from "@/lib/chartTheme";

export default function DowntimeParetoChart({ data = [] }) {
  const isCompact = useIsCompactScreen();
  const total = data.reduce((s, d) => s + (Number(d.minutes) || 0), 0);
  const top = data[0];

  return (
    <div className="bg-white rounded-2xl border-2 border-[#efd5b6] p-4 sm:p-5 flex flex-col shadow-sm min-w-0">
      <h3 className="font-bold text-[#51426e] text-sm sm:text-base">Downtime Reasons Pareto</h3>
      <p className="text-xs sm:text-sm text-[#aa907a] mb-3">Minutes by cause &amp; cumulative %</p>
      <div className="flex-1 min-h-[210px] w-full">
        {data.length === 0 ? (
          <div className="h-[210px] flex items-center justify-center text-[#aa907a] text-sm">No downtime reasons recorded yet</div>
        ) : (
          <ResponsiveContainer width="100%" height={isCompact ? 225 : 210}>
            <ComposedChart data={data} margin={{ top: 10, right: 4, left: 0, bottom: isCompact ? 16 : 6 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#efd5b6" />
              <XAxis
                dataKey="reason"
                interval={0}
                angle={isCompact || data.length > 5 ? -28 : 0}
                textAnchor={isCompact || data.length > 5 ? "end" : "middle"}
                height={isCompact || data.length > 5 ? 46 : 26}
                tickFormatter={(v) => shortLabel(v, isCompact ? 8 : 11)}
                tick={{ fontSize: isCompact ? 10 : 11, fill: "#51426e" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis yAxisId="left" width={34} tick={{ fontSize: 10, fill: "#aa907a" }} axisLine={false} tickLine={false} />
              <YAxis yAxisId="right" orientation="right" width={36} domain={[0, 100]} unit="%" tick={{ fontSize: 10, fill: "#aa907a" }} axisLine={false} tickLine={false} />
              <Tooltip
                {...BRAND_TOOLTIP_PROPS}
                formatter={(v, name) => (name === "Cumulative %" ? [`${v}%`, name] : [`${v} min`, name])}
              />
              <ReferenceLine yAxisId="right" y={80} stroke="#c48044" strokeDasharray="4 4" />
              <Bar yAxisId="left" dataKey="minutes" name="Downtime" maxBarSize={36} radius={[5, 5, 0, 0]}>
                {data.map((_, i) => <Cell key={i} fill={BRAND_SERIES[i % BRAND_SERIES.length]} />)}
              </Bar>
              <Line yAxisId="right" type="monotone" dataKey="cumulative" name="Cumulative %" stroke="#ec532f" strokeWidth={2.2} dot={{ r: 3, fill: "#ec532f" }} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-[#efd5b6] text-xs sm:text-sm">
        <span className="text-[#aa907a]">Total downtime: <span className="font-bold text-[#c48044]">{total} min</span></span>
        {top && <span className="text-[#ec532f] font-semibold truncate max-w-full">Top cause: {top.reason}</span>}
      </div>
    </div>
  );
}
