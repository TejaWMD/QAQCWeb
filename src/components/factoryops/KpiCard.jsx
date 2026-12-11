import React from "react";

const TONES = {
  white: "text-[#51426e]",
  muted: "text-[#6e5c52]",
  green: "text-[#466b18]",
  red: "text-[#ec532f]",
  orange: "text-[#c48044]",
  cyan: "text-[#51426e]",
};

export default function KpiCard({ icon: Icon, title, value, valueSub, stats = [], alert = false, progress = null, onClick = null }) {
  const inner = (
    <>
      <div className="flex items-center gap-3 mb-3">
        {Icon && (
          <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 shadow-sm ${
            alert ? "bg-[#ec532f]/18 text-[#ec532f]" : "bg-[#f9ca76]/45 text-[#51426e]"
          }`}>
            <Icon className="w-5 h-5" />
          </div>
        )}
        <span className="text-sm font-bold text-[#6e5c52] leading-tight">{title}</span>
      </div>
      <div className="text-[#51426e] text-xl sm:text-2xl md:text-3xl font-extrabold leading-tight tracking-tight break-words">{value}</div>
      {valueSub && <div className="text-[#6e5c52] text-sm mt-1">{valueSub}</div>}
      {stats.length > 0 && (
        <div className="mt-3.5 flex flex-wrap gap-2">
          {stats.map((s, i) => (
            <span
              key={i}
              className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-[#fdf7ef] border border-[#e6d6c3] ${TONES[s.tone] || TONES.white}`}
            >
              {s.text}
            </span>
          ))}
        </div>
      )}
      {progress && (
        <div className="mt-3.5">
          <div className="h-2.5 rounded-full bg-[#f6e7d3] overflow-hidden">
            <div
              className="h-full bg-[#8eba4e] rounded-full transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, progress.value))}%` }}
            />
          </div>
          {progress.label && <div className="text-xs text-[#6e5c52] mt-1.5">{progress.label}</div>}
        </div>
      )}
    </>
  );

  const base = `bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-5 border-2 shadow-sm min-w-0 ${
    alert ? "border-[#ec532f]/55 ring-2 ring-[#ec532f]/15" : "border-[#efd5b6]"
  }`;

  if (!onClick) return <div className={base}>{inner}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${base} text-left w-full cursor-pointer transition-all duration-200 hover:-translate-y-1 hover:border-[#fab247] hover:shadow-lg`}
    >
      {inner}
    </button>
  );
}
