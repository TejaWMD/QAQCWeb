import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Upload } from "lucide-react";
import CsvImportPanel from "@/components/import/CsvImportPanel";
import { IMPORT_ENTITY_CONFIGS } from "@/lib/importEntityConfigs";
import { useAuth } from "@/lib/AuthContext";
import { canAccess } from "@/lib/permissions";

const Home = lazyWithRetry(() => import("@/pages/operations/Home"));
const OperationLogs = lazyWithRetry(() => import("@/pages/operations/OperationLogs"));
const OvertimeRecord = lazyWithRetry(() => import("@/pages/operations/OvertimeRecord"));
const WastageLogs = lazyWithRetry(() => import("@/pages/operations/WastageLogs"));
const BaselineCapacity = lazyWithRetry(() => import("@/pages/operations/BaselineCapacity"));
const ShiftLogDraft = lazyWithRetry(() => import("@/pages/operations/ShiftLogDraft"));
const EmployeeListManager = lazyWithRetry(() => import("@/components/shiftlog/EmployeeListManager"));

const TABS = [
  { value: "overview", label: "Overview", Component: Home },
  { value: "operation_record", label: "Operation Record", Component: OperationLogs },
  { value: "overtime_record", label: "Overtime Record", Component: OvertimeRecord },
  { value: "wastage_records", label: "Wastage Record", Component: WastageLogs },
  { value: "baseline_capacity", label: "Baseline Capacity", Component: BaselineCapacity },
  { value: "log_entry", label: "Log Entry", Component: ShiftLogDraft },
  { value: "employee_list", label: "Employee List", Component: EmployeeListManager },
];

const STORAGE_KEY = "production_line_logs_active_tab";

export default function ProductionLineLogs() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const canImportCsv = canAccess(user, "data_import");
  const [tab, setTab] = useState(() => {
    if (requestedTab && TABS.some((t) => t.value === requestedTab)) return requestedTab;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (TABS.some((t) => t.value === saved)) return saved;
    } catch { /* ignore unavailable storage */ }
    return "overview";
  });

  useEffect(() => {
    if (requestedTab && TABS.some((t) => t.value === requestedTab) && requestedTab !== tab) {
      setTab(requestedTab);
    }
  }, [requestedTab, tab]);

  const [importOpen, setImportOpen] = useState(false);
  const [destination, setDestination] = useState(IMPORT_ENTITY_CONFIGS[0]?.entity || "OperationLog");
  const [refreshTick, setRefreshTick] = useState(0);

  const onTabChange = (value) => {
    setTab(value);
    if (searchParams.has("tab")) {
      const next = new URLSearchParams(searchParams);
      next.set("tab", value);
      setSearchParams(next, { replace: true });
    }
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch { /* ignore unavailable storage */ }
  };

  const activeConfig = IMPORT_ENTITY_CONFIGS.find((c) => c.entity === destination) || IMPORT_ENTITY_CONFIGS[0];

  return (
    <div className="min-h-screen bg-[#F6F8FC] w-full">
      <Tabs value={tab} onValueChange={onTabChange} className="w-full">
        <div className="px-4 sm:px-6 pt-4 sm:pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <TabsList className="bg-[#efd5b6]/55 border border-[#efd5b6] h-auto p-1 flex justify-start gap-1 w-full sm:w-auto max-w-full min-w-0 overflow-x-auto no-scrollbar">
            {TABS.map((t) => (
              <TabsTrigger
                key={t.value}
                value={t.value}
                className="flex-none rounded-full min-h-[40px] sm:min-h-[36px] px-3.5 sm:px-4 py-1.5 text-sm whitespace-nowrap text-[#64748B] hover:text-[#0F294A] data-[state=active]:bg-[#0F294A] data-[state=active]:text-white data-[state=active]:font-semibold data-[state=active]:shadow-sm"
              >
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>

          {canImportCsv && (
            <Button
              variant="outline"
              onClick={() => setImportOpen(true)}
              className="bg-white border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9] font-medium min-h-[44px] sm:min-h-[40px] w-full sm:w-auto shrink-0"
            >
              <Upload className="w-4 h-4" /> Import CSV
            </Button>
          )}
        </div>

        {TABS.map((t) => (
          <TabsContent key={t.value} value={t.value} className="mt-0 focus-visible:outline-none">
            <Suspense fallback={<div className="p-8 text-center text-sm text-[#64748B]">Loading...</div>}>
              <t.Component key={`${t.value}-${refreshTick}`} onSavedTab={onTabChange} />
            </Suspense>
          </TabsContent>
        ))}
      </Tabs>

      {canImportCsv && (
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[#0F294A]">Import CSV</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#0F294A]">Destination *</label>
              <Select value={destination} onValueChange={setDestination}>
                <SelectTrigger className="bg-white border-[#E2E8F0] text-[#0F294A]">
                  <SelectValue placeholder="Select destination..." />
                </SelectTrigger>
                <SelectContent>
                  {IMPORT_ENTITY_CONFIGS.map((c) => (
                    <SelectItem key={c.entity} value={c.entity}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {activeConfig && (
              <CsvImportPanel
                key={activeConfig.entity}
                config={activeConfig}
                onImported={() => setRefreshTick((n) => n + 1)}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
      )}
    </div>
  );
}
