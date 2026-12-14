import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Recycle } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { fmtDay } from "@/lib/labels";
import { fmtKg } from "@/lib/yieldLoss";
import { panelClass, labelClass } from "@/components/planning/styles";

const same = (a, b) => (a || "").trim().toUpperCase() === (b || "").trim().toUpperCase();

// Rework lots touching this batch: raised from it, or reused into it.
export default function ReworkTraceList({ batchNumber }) {
  const [rows, setRows] = useState([]);

  useEffect(() => {
    const clean = (batchNumber || "").trim();
    if (!clean) {
      setRows([]);
      return;
    }
    let active = true;
    base44.entities.ReworkRecord.filter(
      { $or: [{ source_batch: clean }, { reused_batch: clean }], deleted: { $ne: true } },
      { limit: 100 }
    )
      .then((res) => {
        if (!active) return;
        const list = (res?.items || []).filter(
          (r) => !r.deleted && (same(r.source_batch, clean) || same(r.reused_batch, clean))
        );
        setRows(list);
      })
      .catch(() => {
        if (active) setRows([]);
      });
    return () => { active = false; };
  }, [batchNumber]);

  if (!batchNumber || rows.length === 0) return null;

  return (
    <div className={`${panelClass} p-3.5 sm:p-4`}>
      <p className={`${labelClass} flex items-center gap-1.5 mb-2.5`}>
        <Recycle className="w-3.5 h-3.5" /> Rework lots
      </p>
      <ul className="space-y-2">
        {rows.map((r) => {
          const isSource = same(r.source_batch, batchNumber);
          const other = isSource ? r.reused_batch : r.source_batch;
          return (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs border-b border-[#E2E8F0] last:border-0 pb-2 last:pb-0">
              <span className="text-[#1D4ED8] font-semibold">{r.rework_lot_id}</span>
              <span className="text-[#64748B]">{isSource ? "from this batch" : "reused here"}</span>
              <span className="text-[#0F294A] font-medium">{fmtKg(r.quantity_kg)}</span>
              <span className="text-[#64748B]">{r.reason}</span>
              <span className="text-[#64748B]">{r.disposition}</span>
              {other && (
                <Link to={`/traceability?batch=${encodeURIComponent(other)}`} className="text-[#1D4ED8] hover:underline font-mono">
                  {other}
                </Link>
              )}
              <span className="text-[#64748B]">{fmtDay(r.rework_date)}</span>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                r.qa_clearance === "Cleared"
                  ? "text-emerald-700 border-emerald-300 bg-emerald-50"
                  : r.qa_clearance === "Rejected"
                    ? "text-rose-600 border-rose-300 bg-rose-600/10"
                    : "text-amber-700 border-amber-300 bg-amber-50"
              }`}>
                QA {r.qa_clearance || "Pending"}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}