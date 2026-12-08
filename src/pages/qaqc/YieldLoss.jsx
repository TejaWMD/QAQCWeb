import React from "react";
import ResidualLossTab from "@/components/yieldloss/ResidualLossTab";

// Residual Product Loss (product retained in tanks, pipes, and equipment):
// auto-calculated from Production Schedule planned output (cartons) vs Daily Packaging Data
// actual quantity produced (using the same batch number).
export default function YieldLoss() {
  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[#0F294A] text-lg font-semibold">Residual Product Loss</h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Product retained in tanks, pipes, and equipment: auto-calculated planned output (cartons) in Production Schedule vs actual quantity produced from Daily Packaging Data (using the same batch number).
          </p>
        </div>
      </div>

      <ResidualLossTab />
    </div>
  );
}
