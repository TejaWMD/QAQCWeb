import React from "react";
import ResidualLossTab from "@/components/yieldloss/ResidualLossTab";

// Residual Product Loss (product retained in tanks, pipes, and equipment):
// auto-calculated from Production Schedule planned output (cartons) vs Daily Packaging Data
// actual quantity produced (using the same batch number).
export default function YieldLoss() {
  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[#0F294A] text-lg sm:text-xl font-semibold">Residual Product Loss</h2>
      </div>

      <ResidualLossTab />
    </div>
  );
}
