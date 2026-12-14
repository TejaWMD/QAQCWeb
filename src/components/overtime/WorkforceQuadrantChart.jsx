import React from "react";
import {
  ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip,
  ReferenceLine, ReferenceArea, ResponsiveContainer, ZAxis,
} from "recharts";
import { format } from "date-fns";
import { useIsCompactScreen } from "@/lib/chartTheme";

const MANPOWER_SPLIT = 35;
const OT_HIGH = 60;
const OT_LOW = 30;

const zoneOf = (manpower, otHrs) => {
  if (otHrs > OT_HIGH) return "High OT — Burnout & Cost Risk";
  if (otHrs < OT_LOW) return "Low OT — Normal Baseline";
  return "Normal Zone";
};

const colorOf = (manpower, otHrs) => {
  if (otHrs > OT_HIGH) return "#ec532f";
  if (otHrs < OT_LOW) return "#8eba4e";
  return "#fab247";
};

export default function WorkforceQuadrantChart({ data = [] }) {
  const isCompact = useIsCompactScreen();
  const points = (data || [])
    .map((d) => ({
      ...d,
      x: d.manpower || 0,
      y: Number(d.hours.toFixed(1)),
      dateLabel: format(d.day, "dd/MM/yyyy"),
    }))
    .sort((a, b) => b.y - a.y);

  const maxX = Math.max(MANPOWER_SPLIT + 15, ...points.map((p) => p.x)) + 5;
  const maxY = Math.max(OT_HIGH + 20, ...points.map((p) => p.y)) + 10;

  return (
    <div className="h-full w-full min-h-[240px] min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 12, right: isCompact ? 8 : 20, bottom: 28, left: isCompact ? 0 : 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#efd5b6" />
        <XAxis
          type="number"
          dataKey="x"
          name="Manpower"
          domain={[0, maxX]}
          label={{
            value: isCompact ? "Manpower" : "Manpower (staff/day)",
            position: "insideBottom",
            offset: -16,
            fontSize: isCompact ? 10 : 11,
            fill: "#aa907a",
          }}
          tick={{ fontSize: 10, fill: "#aa907a" }}
          axisLine={{ stroke: "#bfbcb4" }}
        />
        <YAxis
          type="number"
          dataKey="y"
          name="OT Hrs"
          width={isCompact ? 36 : 44}
          domain={[0, maxY]}
          label={isCompact ? undefined : { value: "OT Hrs/day", angle: -90, position: "insideLeft", offset: 12, fontSize: 11, fill: "#aa907a" }}
          tick={{ fontSize: 10, fill: "#aa907a" }}
          axisLine={{ stroke: "#bfbcb4" }}
        />
        <ZAxis range={[64, 64]} />

        {/* Quadrant shading using brand palette */}
        <ReferenceArea x1={MANPOWER_SPLIT} x2={maxX} y1={OT_HIGH} y2={maxY} fill="#ec532f" fillOpacity={0.12} stroke="none" />
        <ReferenceArea x1={0} x2={maxX} y1={0} y2={OT_LOW} fill="#8eba4e" fillOpacity={0.14} stroke="none" />

        {/* Split lines */}
        <ReferenceLine x={MANPOWER_SPLIT} stroke="#aa907a" strokeDasharray="6 4" />
        <ReferenceLine y={OT_HIGH} stroke="#ec532f" strokeDasharray="6 4" />
        <ReferenceLine y={OT_LOW} stroke="#8eba4e" strokeDasharray="6 4" />

        <Tooltip
          cursor={{ strokeDasharray: "3 3", stroke: "#c48044" }}
          content={({ active, payload }) => {
            if (!active || !payload || !payload.length) return null;
            const p = payload[0].payload;
            return (
              <div className="bg-white border-2 border-[#efd5b6] rounded-2xl shadow-xl px-3 py-2 text-xs max-w-[230px]">
                <p className="font-bold text-[#51426e] mb-1">{p.dateLabel}</p>
                <p className="text-[#aa907a]">Manpower: <span className="font-semibold text-[#51426e]">{p.manpower}</span></p>
                <p className="text-[#aa907a]">OT Hours: <span className="font-semibold text-[#c48044]">{p.y} hrs</span></p>
                <p className="text-[#aa907a]">Sessions: <span className="font-semibold text-[#51426e]">{p.count}</span></p>
                <p className={`mt-1 font-semibold ${p.y > OT_HIGH ? "text-[#ec532f]" : p.y < OT_LOW ? "text-[#8eba4e]" : "text-[#c48044]"}`}>{zoneOf(p.x, p.y)}</p>
              </div>
            );
          }}
        />

        <Scatter
          name="Daily OT"
          data={points}
          fill="#fab247"
          shape={(props) => {
            const { cx, cy, payload } = props;
            const color = colorOf(payload.x, payload.y);
            return (
              <circle cx={cx} cy={cy} r={isCompact ? 5 : 6} fill={color} fillOpacity={0.9} stroke="#ffffff" strokeWidth={1.5} />
            );
          }}
        />
      </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}
