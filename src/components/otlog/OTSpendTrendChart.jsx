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

export default function OTSpendTrendChart({ data }) {
  // data is sorted desc (latest first); chart reads oldest -> newest
  const chartData = [...data].reverse().map((d) => ({
    label: format(d.day, "dd/MM/yyyy"),
    spend: Number(d.spend.toFixed(2)),
  }));

  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="otSpendGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#fab247" stopOpacity={0.4} />
              <stop offset="95%" stopColor="#fab247" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#efd5b6" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: "#756256" }}
            tickLine={false}
            axisLine={{ stroke: "#bfbcb4" }}
          />
          <YAxis
            tick={{ fontSize: 11, fill: "#756256" }}
            tickLine={false}
            axisLine={false}
            width={48}
            tickFormatter={(v) => `RM${v}`}
          />
          <Tooltip
            contentStyle={{
              borderRadius: 8,
              border: "1px solid #bfbcb4",
              backgroundColor: "#fffdf9",
              fontSize: 12,
              boxShadow: "0 4px 12px rgba(81,66,110,0.08)",
            }}
            labelStyle={{ color: "#51426e", fontWeight: 600 }}
            formatter={(value) => [`RM ${value}`, "OT Spend"]}
          />
          <Area
            type="monotone"
            dataKey="spend"
            stroke="#c48044"
            strokeWidth={2}
            fill="url(#otSpendGradient)"
            dot={{ r: 3, fill: "#fab247", strokeWidth: 0 }}
            activeDot={{ r: 5, fill: "#51426e" }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}