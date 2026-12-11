import React from "react";

const TONE_STYLES = {
  marigold: {
    ring: "border-[#fab247]/55",
    bubble: "bg-[#f9ca76]/45 border-[#fab247]/50 text-[#87470a]",
  },
  plum: {
    ring: "border-[#51426e]/30",
    bubble: "bg-[#51426e]/14 border-[#51426e]/25 text-[#51426e]",
  },
  green: {
    ring: "border-[#8eba4e]/55",
    bubble: "bg-[#8eba4e]/22 border-[#8eba4e]/45 text-[#3a5f14]",
  },
  vermilion: {
    ring: "border-[#ec532f]/45",
    bubble: "bg-[#ec532f]/16 border-[#ec532f]/40 text-[#b83214]",
  },
  apricot: {
    ring: "border-[#f5b26e]/60",
    bubble: "bg-[#f5b26e]/35 border-[#c48044]/40 text-[#87470a]",
  },
};

export default function MetricCard({
  label,
  value,
  subtext,
  icon: Icon,
  valueColor = "text-[#41335c]",
  subtextColor = "text-[#5f4d43]",
  tone = "marigold",
}) {
  const palette = TONE_STYLES[tone] || TONE_STYLES.marigold;
  return (
    <div className={`bg-white rounded-2xl sm:rounded-3xl border-2 ${palette.ring} p-4 sm:p-5 flex items-start justify-between gap-3 shadow-sm hover:-translate-y-1 hover:shadow-lg transition-all duration-200 min-w-0`}>
      <div className="min-w-0 flex-1">
        <p className="text-xs sm:text-sm font-bold text-[#5f4d43] leading-snug">{label}</p>
        <p className={`text-2xl sm:text-3xl font-extrabold mt-1.5 tracking-tight break-words leading-tight ${valueColor}`}>{value}</p>
        <p className={`text-xs font-semibold mt-1.5 leading-snug ${subtextColor}`}>{subtext}</p>
      </div>
      {Icon && (
        <div className={`w-10 h-10 sm:w-11 sm:h-11 rounded-2xl border flex items-center justify-center shrink-0 shadow-sm ${palette.bubble}`}>
          <Icon className="w-5 h-5" />
        </div>
      )}
    </div>
  );
}
