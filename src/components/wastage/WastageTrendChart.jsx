import React from "react";
import { format } from "date-fns";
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
import { BRAND_TOOLTIP_PROPS, useIsCompactScreen } from "@/lib/chartTheme";

export default function WastageTrendChart({ data = [] }) {
  const isCompact = useIsCompactScreen();
  const chartData = [...data].reverse().map((d) => ({
    label: format(d.day, isCompact ? "dd/MM" : "dd/MM/yyyy"),
    fullDate: format(d.day, "dd/MM/yyyy"),
    total: d.total,
  }));
  const max = Math.max(...chartData.map((d) => d.total), 0);

  return (
    <div className="h-full w-full min-h-[200px] min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} margin={{ top: 10, right: isCompact ? 8 : 10, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#efd5b6" vertical={false} />
          <XAxis
            dataKey="label"
            minTickGap={isCompact ? 20 : 14}
            tick={{ fontSize: isCompact ? 10 : 11, fill: "#aa907a" }}
            tickLine={false}
            axisLine={{ stroke: "#bfbcb4" }}
          />
          <YAxis
            tick={{ fontSize: 10, fill: "#aa907a" }}
            tickLine={false}
            axisLine={false}
            width={isCompact ? 38 : 44}
            tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v)}
          />
          <Tooltip
            {...BRAND_TOOLTIP_PROPS}
            labelFormatter={(_, payload) => payload?.[0]?.payload?.fullDate || ""}
            formatter={(v) => [`${Number(v).toLocaleString()} pcs`, "Waste"]}
          />
          <Bar dataKey="total" maxBarSize={36} radius={[5, 5, 0, 0]}>
            {chartData.map((d, i) => (
              <Cell key={i} fill={d.total === max && max > 0 ? "#ec532f" : "#51426e"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
