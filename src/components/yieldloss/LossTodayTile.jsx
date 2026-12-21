import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, TrendingDown } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { todayStr } from "@/lib/warehouse";
import { loadOrders } from "@/lib/production";
import { loadProducts } from "@/lib/planning";
import { computeResidualProductLoss, loadOperationLogs, loadShiftEntries } from "@/lib/yieldLoss";

export default function LossTodayTile() {
  const [state, setState] = useState({ loading: true, error: false, residualCtns: 0, reworkKg: 0 });

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const today = todayStr();
        const settled = await Promise.allSettled([
          loadOrders({ throwOnError: true }),
          loadShiftEntries({ throwOnError: true }),
          loadOperationLogs({ throwOnError: true }),
          loadProducts(),
          base44.entities.ReworkRecord.filter({ rework_date: today }, { limit: 200, throwOnError: true }),
        ]);
        if (!active) return;
        if (settled.every((res) => res.status === "rejected")) {
          setState({ loading: false, error: true, residualCtns: 0, reworkKg: 0 });
          return;
        }
        const val = (idx) => (settled[idx].status === "fulfilled" ? settled[idx].value : []);
        const orders = val(0);
        const shiftLogs = val(1);
        const operationLogs = val(2);
        const products = val(3);
        const reworksRaw = val(4);
        const reworks = Array.isArray(reworksRaw) ? reworksRaw : reworksRaw?.items || [];
        const hasPartialFailure = settled.some((res) => res.status === "rejected");

        const residualRows = computeResidualProductLoss({ orders, shiftLogs, operationLogs, products });
        const residualCtns = residualRows
          .filter((r) => r.match_status === "Matched" && String(r.date || "").slice(0, 10) === today)
          .reduce((sum, r) => sum + (Number(r.residual_loss_cartons) || 0), 0);
        const reworkKg = reworks
          .filter((r) => !r.deleted && String(r.rework_date || "").slice(0, 10) === today)
          .reduce((sum, r) => sum + (Number(r.quantity_kg) || 0), 0);
        setState({
          loading: false,
          error: hasPartialFailure,
          residualCtns: Math.round(residualCtns * 100) / 100,
          reworkKg: Math.round(reworkKg * 10) / 10,
        });
      } catch (err) {
        console.warn("[LossTodayTile] Failed to compute today's loss:", err?.message || err);
        if (active) setState((prev) => ({ ...prev, loading: false, error: true }));
      }
    })();
    return () => { active = false; };
  }, []);

  return (
    <Link
      to="/yield-loss"
      className="block rounded-2xl sm:rounded-3xl border-2 border-[#efd5b6] bg-white px-4 py-3.5 sm:px-5 sm:py-4 hover:border-[#fab247] transition-all duration-200 hover:-translate-y-1 shadow-sm hover:shadow-lg"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-[#6e5c52]">Loss &amp; Rework Today</p>
        <div className="w-9 h-9 rounded-2xl bg-[#f5b26e]/35 flex items-center justify-center shrink-0">
          <TrendingDown className="w-5 h-5 text-[#c48044]" />
        </div>
      </div>
      <p className="text-2xl sm:text-3xl font-extrabold text-[#51426e] leading-tight mt-1">
        {state.loading
          ? "…"
          : state.error && state.residualCtns === 0 && state.reworkKg === 0
            ? "Unavailable"
            : `${state.residualCtns.toLocaleString("en-US")} ctn`}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5">
        <p className="text-xs font-medium text-[#6e5c52]">
          {state.loading
            ? ""
            : state.error
              ? "Some loss metrics failed to load"
              : `${state.residualCtns} ctn loss · ${state.reworkKg} kg rework`}
        </p>
        <span className="inline-flex items-center gap-1.5 text-xs text-[#51426e] bg-[#f6e7d3] px-3 py-1 rounded-full font-bold shrink-0">
          View <ArrowRight className="w-3.5 h-3.5" />
        </span>
      </div>
    </Link>
  );
}
