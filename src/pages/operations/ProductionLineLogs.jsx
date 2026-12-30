import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const Home = lazyWithRetry(() => import("@/pages/operations/Home"));
const AllPackagingRecords = lazyWithRetry(() => import("@/pages/operations/AllPackagingRecords"));
const OperationLogs = lazyWithRetry(() => import("@/pages/operations/OperationLogs"));
const OvertimeRecord = lazyWithRetry(() => import("@/pages/operations/OvertimeRecord"));
const WastageLogs = lazyWithRetry(() => import("@/pages/operations/WastageLogs"));
const BaselineCapacity = lazyWithRetry(() => import("@/pages/operations/BaselineCapacity"));
const ShiftLogDraft = lazyWithRetry(() => import("@/pages/operations/ShiftLogDraft"));
const EmployeeListManager = lazyWithRetry(() => import("@/components/shiftlog/EmployeeListManager"));

const TABS = [
  { value: "overview", label: "Overview", Component: Home },
  { value: "all_records", label: "All Records", Component: AllPackagingRecords },
  { value: "operation_record", label: "Operation Record", Component: OperationLogs },
  { value: "overtime_record", label: "Overtime Record", Component: OvertimeRecord },
  { value: "wastage_records", label: "Wastage Record", Component: WastageLogs },
  { value: "baseline_capacity", label: "Baseline Capacity", Component: BaselineCapacity },
  { value: "log_entry", label: "Log Entry", Component: ShiftLogDraft },
  { value: "employee_list", label: "Employee List", Component: EmployeeListManager },
];

const STORAGE_KEY = "production_line_logs_active_tab";

export default function ProductionLineLogs() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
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
        </div>

        {TABS.map((t) => (
          <TabsContent key={t.value} value={t.value} className="mt-0 focus-visible:outline-none">
            <Suspense fallback={<div className="p-8 text-center text-sm text-[#64748B]">Loading...</div>}>
              <t.Component key={t.value} onSavedTab={onTabChange} />
            </Suspense>
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
