import React from "react";
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";

export default function OTEfficiencyChart({ data = [] }) {
  const avgAchieve = data.length
    ? data.reduce((s, d) => s + (Number(d.achieve) || 0), 0) / data.length
    : 0;
  const statusLabel = data.length === 0 ? "No data" : avgAchieve >= 90 ? "Optimal" : avgAchieve >= 75 ? "Watch" : "Below Target";
  const statusColor = data.length === 0 ? "text-slate-400" : avgAchieve >= 90 ? "text-green-600" : avgAchieve >= 75 ? "text-amber-600" : "text-red-500";
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col shadow-sm">
      <h3 className="font-semibold text-[#0F294A]">OT Man-Hours vs Output</h3>
      <p className="text-sm text-slate-500 mb-3">Labor Efficiency</p>
      <div className="flex-1 min-h-[180px]">
        <ResponsiveContainer width="100%" height={180}>
          <ComposedChart data={data} margin={{ top: 10, right: 0, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#efd5b6" />
            <XAxis dataKey="line" tick={{ fontSize: 11, fill: "#756256" }} axisLine={false} tickLine={false} />
            <YAxis yAxisId="left" domain={[0, "auto"]} tick={{ fontSize: 11, fill: "#756256" }} axisLine={false} tickLine={false} />
            <YAxis yAxisId="right" orientation="right" domain={[0, (max) => Math.max(100, Math.ceil((max || 0) / 10) * 10)]} tick={{ fontSize: 11, fill: "#756256" }} axisLine={false} tickLine={false} unit="%" />
            <Tooltip />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar yAxisId="left" dataKey="otHours" name="OT Hrs" fill="#fab247" radius={[4, 4, 0, 0]} />
            <Line yAxisId="right" type="monotone" dataKey="achieve" name="Achieve %" stroke="#8eba4e" strokeWidth={2} dot={{ r: 3 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-200 text-sm">
        <span className="font-semibold text-slate-700">Correlation: OT Efficiency Index</span>
        <span className={`${statusColor} font-medium`}>{statusLabel}</span>
      </div>
    </div>);

}