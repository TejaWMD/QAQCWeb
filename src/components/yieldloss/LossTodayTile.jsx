import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, TrendingDown } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { todayStr } from "@/lib/warehouse";
import { loadOrders } from "@/lib/production";
import { loadProducts } from "@/lib/planning";
import { computeResidualProductLoss, loadOperationLogs, loadShiftEntries } from "@/lib/yieldLoss";

export default function LossTodayTile() {
  const [state, setState] = useState({ loading: true, residualCtns: 0, reworkKg: 0 });

  useEffect(() => {
    let active = true;
    (async () => {
      const today = todayStr();
      const [orders, shiftLogs, operationLogs, products, reworks] = await Promise.all([
        loadOrders().catch(() => []),
        loadShiftEntries().catch(() => []),
        loadOperationLogs().catch(() => []),
        loadProducts().catch(() => []),
        base44.entities.ReworkRecord.list("-rework_date", 200).catch(() => []),
      ]);
      if (!active) return;
      const residualRows = computeResidualProductLoss({ orders, shiftLogs, operationLogs, products });
      const residualCtns = residualRows
        .filter((r) => r.match_status === "Matched" && String(r.date || "").slice(0, 10) === today)
        .reduce((sum, r) => sum + Math.max(0, Number(r.residual_loss_cartons) || 0), 0);
      const reworkKg = (Array.isArray(reworks) ? reworks : [])
        .filter((r) => !r.deleted && String(r.rework_date || "").slice(0, 10) === today)
        .reduce((sum, r) => sum + (Number(r.quantity_kg) || 0), 0);
      setState({
        loading: false,
        residualCtns: Math.round(residualCtns * 100) / 100,
        reworkKg: Math.round(reworkKg * 10) / 10,
      });
    })();
    return () => { active = false; };
  }, []);

  return (
    <Link
      to="/yield-loss"
      className="block rounded-2xl border border-[#1e2740] bg-[#131926] px-4 py-3.5 hover:border-[#00e5ff]/60 transition-all duration-200 hover:-translate-y-0.5 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-[#cbd5e1]">Residual Loss &amp; Rework Today</p>
        <div className="w-7 h-7 rounded-xl bg-[#ff9f43]/15 flex items-center justify-center">
          <TrendingDown className="w-4 h-4 text-[#ff9f43]" />
        </div>
      </div>
      <p className="text-xl font-bold text-white leading-tight mt-1">
        {state.loading ? "…" : `${state.residualCtns.toLocaleString("en-US")} ctn`}
      </p>
      <div className="flex items-center justify-between gap-2 mt-1.5">
        <p className="text-xs text-[#94a3b8]">
          {state.loading ? "" : `${state.residualCtns} ctn residual loss · ${state.reworkKg} kg rework`}
        </p>
        <span className="inline-flex items-center gap-1 text-xs text-[#00e5ff] font-medium shrink-0">
          Rework Items Data <ArrowRight className="w-3.5 h-3.5" />
        </span>
      </div>
    </Link>
  );
}
