import React, { useEffect, useState } from "react";
import { Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/AuthContext";
import { DEFAULT_SETTINGS, canEditYieldSettings, loadYieldSettings } from "@/lib/yieldLoss";
import ResidualLossTab from "@/components/yieldloss/ResidualLossTab";
import ReworkTab from "@/components/yieldloss/ReworkTab";
import YieldLossSettingsDialog from "@/components/yieldloss/YieldLossSettingsDialog";
import { subtleButton } from "@/components/planning/styles";

const TABS = [
  { key: "residual", label: "Residual Product Loss" },
  { key: "rework", label: "Rework Items" },
];

// Rework Items Data: Residual Product Loss (product retained in tanks, pipes, and equipment)
// auto-calculated from Production Schedule planned output (cartons) vs Daily Packaging Data
// actual quantity produced (using the same batch number), plus rework items records.
export default function YieldLoss() {
  const { user } = useAuth();
  const [tab, setTab] = useState("residual");
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const load = async () => {
    try {
      setSettings(await loadYieldSettings());
    } catch (e) {
      toast.error(e?.message || "Could not load Rework Items Data settings.");
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[#0F294A] text-lg font-semibold">Rework Items Data</h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Residual Product Loss (product retained in tanks, pipes, and equipment): auto-calculated planned output (cartons) in Production Schedule vs actual quantity produced from Daily Packaging Data (using the same batch number).
          </p>
        </div>
        {canEditYieldSettings(user) && (
          <Button variant="outline" onClick={() => setSettingsOpen(true)} className={subtleButton}>
            <Settings2 className="w-4 h-4 mr-1.5" /> Settings
          </Button>
        )}
      </div>

      <div className="flex flex-wrap gap-1 border-b border-[#E2E8F0]">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === t.key
                ? "border-[#1D4ED8] text-[#1D4ED8]"
                : "border-transparent text-[#64748B] hover:text-[#0F294A]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "residual" && <ResidualLossTab />}
      {tab === "rework" && <ReworkTab settings={settings} />}

      <YieldLossSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings} onSaved={load} />
    </div>
  );
}