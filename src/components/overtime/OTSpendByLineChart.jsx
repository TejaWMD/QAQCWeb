import React from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from "recharts";
import { BRAND_TOOLTIP_PROPS, shortLabel, useIsCompactScreen } from "@/lib/chartTheme";

export default function OTSpendByLineChart({ data = [] }) {
  const isCompact = useIsCompactScreen();
  const maxSpend = Math.max(...data.map((d) => d.spend), 0);

  return (
    <div className="h-full w-full min-h-[200px] min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: isCompact ? 8 : 12, left: 0, bottom: isCompact ? 12 : 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#efd5b6" vertical={false} />
          <XAxis
            dataKey="line"
            interval={0}
            angle={isCompact && data.length > 3 ? -28 : 0}
            textAnchor={isCompact && data.length > 3 ? "end" : "middle"}
            height={isCompact && data.length > 3 ? 44 : 26}
            tickFormatter={(v) => shortLabel(v, isCompact ? 8 : 12)}
            tick={{ fontSize: 10, fill: "#51426e" }}
            tickLine={false}
            axisLine={{ stroke: "#bfbcb4" }}
          />
          <YAxis
            tick={{ fontSize: 10, fill: "#aa907a" }}
            tickLine={false}
            axisLine={false}
            width={isCompact ? 48 : 54}
            tickFormatter={(v) => (v >= 1000 ? `RM${(v / 1000).toFixed(1)}k` : `RM${v}`)}
          />
          <Tooltip
            {...BRAND_TOOLTIP_PROPS}
            formatter={(value) => [`RM ${Number(value).toFixed(2)}`, "OT Spend"]}
          />
          <Bar dataKey="spend" maxBarSize={36} radius={[5, 5, 0, 0]}>
            {data.map((d, i) => (
              <Cell key={i} fill={d.spend === maxSpend && maxSpend > 0 ? "#ec532f" : "#fab247"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
