import React from "react";
import { format } from "date-fns";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { BRAND_TOOLTIP_PROPS, useIsCompactScreen } from "@/lib/chartTheme";

export default function OTSpendTrendChart({ data = [] }) {
  const isCompact = useIsCompactScreen();
  // data is sorted desc (latest first); chart reads oldest -> newest
  const chartData = [...data].reverse().map((d) => ({
    label: format(d.day, isCompact ? "dd/MM" : "dd/MM/yyyy"),
    fullDate: format(d.day, "dd/MM/yyyy"),
    spend: Number(d.spend.toFixed(2)),
  }));

  return (
    <div className="h-full w-full min-h-[200px] min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={{ top: 10, right: isCompact ? 8 : 12, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="otSpendGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#fab247" stopOpacity={0.45} />
              <stop offset="95%" stopColor="#fab247" stopOpacity={0.02} />
            </linearGradient>
          </defs>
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
            width={isCompact ? 48 : 54}
            tickFormatter={(v) => (v >= 1000 ? `RM${(v / 1000).toFixed(1)}k` : `RM${v}`)}
          />
          <Tooltip
            {...BRAND_TOOLTIP_PROPS}
            labelFormatter={(_, payload) => payload?.[0]?.payload?.fullDate || ""}
            formatter={(value) => [`RM ${Number(value).toFixed(2)}`, "OT Spend"]}
          />
          <Area
            type="monotone"
            dataKey="spend"
            stroke="#c48044"
            strokeWidth={2.2}
            fill="url(#otSpendGradient)"
            dot={{ r: isCompact ? 2.5 : 3, fill: "#fab247", strokeWidth: 0 }}
            activeDot={{ r: 5, fill: "#51426e" }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
