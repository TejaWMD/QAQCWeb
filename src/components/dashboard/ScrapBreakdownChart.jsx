import React from "react";
import { Link } from "react-router-dom";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { BRAND_TOOLTIP_PROPS } from "@/lib/chartTheme";

const COLORS = {
  Caps: "#ec532f",
  Bottles: "#fab247",
  Labels: "#51426e",
  Cartons: "#c48044",
  Other: "#aa907a",
};

export default function ScrapBreakdownChart({ data = {} }) {
  const otherVal = Number(data?.other) || 0;
  const chartData = [
    { name: "Caps", value: Number(data?.caps) || 0 },
    { name: "Bottles", value: Number(data?.bottles) || 0 },
    { name: "Labels", value: Number(data?.labels) || 0 },
    { name: "Cartons", value: Number(data?.cartons) || 0 },
    ...(otherVal > 0 ? [{ name: "Other", value: otherVal }] : []),
  ];

  const total = chartData.reduce((s, d) => s + d.value, 0);
  const topSource = total > 0 ? chartData.reduce((max, d) => (d.value > max.value ? d : max), chartData[0]) : { name: "None", value: 0 };

  return (
    <div className="bg-white rounded-2xl border-2 border-[#efd5b6] p-4 sm:p-5 flex flex-col shadow-sm min-w-0">
      <h3 className="font-bold text-[#51426e] text-sm sm:text-base">Packaging Scrap Breakdown</h3>
      <p className="text-xs sm:text-sm text-[#aa907a] mb-3">By Component Type</p>
      <div className="flex-1 flex items-center justify-center min-h-[190px] w-full">
        {total === 0 ? (
          <div className="h-[190px] flex items-center justify-center text-[#aa907a] text-sm">No scrap recorded yet</div>
        ) : (
          <ResponsiveContainer width="100%" height={195}>
            <PieChart>
              <Pie
                data={chartData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius="52%"
                outerRadius="82%"
                paddingAngle={2}
              >
                {chartData.map((entry) => (
                  <Cell key={entry.name} fill={COLORS[entry.name]} />
                ))}
              </Pie>
              <Tooltip {...BRAND_TOOLTIP_PROPS} formatter={(v) => [`${Number(v).toLocaleString()} Pcs`, "Scrap"]} />
            </PieChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="flex flex-wrap gap-x-3.5 gap-y-1.5 mt-2 justify-center text-xs">
        {chartData.map((d) => (
          <span key={d.name} className="flex items-center gap-1.5 text-[#51426e]">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: COLORS[d.name] }} />
            <span>{d.name}</span>
            <span className="text-[#aa907a] font-medium">({d.value.toLocaleString()})</span>
          </span>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-[#efd5b6] text-xs sm:text-sm">
        <span className="font-semibold text-[#51426e]">Top Waste Source: {topSource.name}</span>
        <Link to="/wastage-logs" className="text-[#c48044] font-bold hover:underline">Scrap Advisory</Link>
      </div>
    </div>
  );
}
