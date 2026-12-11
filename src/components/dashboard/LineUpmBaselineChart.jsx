import React from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";
import { BRAND_TOOLTIP_PROPS, shortLabel, useIsCompactScreen } from "@/lib/chartTheme";

const fmt2 = (v) => (Number.isFinite(Number(v)) ? Number(v).toFixed(2) : "0.00");

export default function LineUpmBaselineChart({ data = [] }) {
  const isCompact = useIsCompactScreen();
  const withBaseline = data.filter((d) => d.baseline > 0);
  const metCount = withBaseline.filter((d) => d.actual >= d.baseline).length;

  return (
    <div className="bg-white rounded-2xl border-2 border-[#efd5b6] p-4 sm:p-5 flex flex-col shadow-sm min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
        <h3 className="font-bold text-[#51426e] text-sm sm:text-base">Line UPM vs Baseline</h3>
        <span className="text-xs text-[#aa907a] font-medium">Units / min</span>
      </div>
      <p className="text-xs text-[#aa907a] mb-3">Average actual UPM vs theoretical baseline per line</p>
      <div className="flex-1 min-h-[190px] w-full">
        {data.length === 0 ? (
          <div className="h-[190px] flex items-center justify-center text-[#aa907a] text-sm">
            No UPM data recorded yet
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={isCompact ? 205 : 190}>
            <BarChart data={data} barGap={4} margin={{ top: 10, right: 8, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#efd5b6" />
              <XAxis
                dataKey="line"
                interval={0}
                angle={isCompact && data.length > 4 ? -25 : 0}
                textAnchor={isCompact && data.length > 4 ? "end" : "middle"}
                height={isCompact && data.length > 4 ? 40 : 26}
                tickFormatter={(v) => shortLabel(v, isCompact ? 8 : 12)}
                tick={{ fontSize: isCompact ? 10 : 11, fill: "#51426e" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis width={36} tick={{ fontSize: 10, fill: "#aa907a" }} axisLine={false} tickLine={false} />
              <Tooltip {...BRAND_TOOLTIP_PROPS} formatter={(v, name) => [`${fmt2(v)} UPM`, name]} />
              <Bar dataKey="baseline" name="Baseline UPM" fill="#bfbcb4" maxBarSize={26} radius={[4, 4, 0, 0]} />
              <Bar dataKey="actual" name="Actual UPM" maxBarSize={26} radius={[4, 4, 0, 0]}>
                {data.map((entry) => (
                  <Cell
                    key={entry.line}
                    fill={entry.baseline > 0 && entry.actual < entry.baseline ? "#ec532f" : "#8eba4e"}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-[#efd5b6] text-xs sm:text-sm">
        <span className="text-[#aa907a]">
          Met baseline:{" "}
          <span className="font-bold text-[#8eba4e]">
            {metCount}/{withBaseline.length}
          </span>
        </span>
        <span className="text-[#aa907a] text-xs">Stone = Baseline · Green/Red = Actual</span>
      </div>
    </div>
  );
}
