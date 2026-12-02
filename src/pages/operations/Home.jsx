import React, { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { productionLines, lineCode, wasteComponents } from "@/lib/shiftLogConstants";
import { calculateOTMetrics } from "@/lib/otCalculations";
import { isOvertimeSyncRunning } from "@/services/shiftLogService";
import { TrendingUp, Package, Trash2, Clock, CheckCircle2, AlertCircle } from "lucide-react";
import MetricCard from "@/components/dashboard/MetricCard";
import ScrapBreakdownChart from "@/components/dashboard/ScrapBreakdownChart";
import LineEfficiencyChart from "@/components/dashboard/LineEfficiencyChart";
import OTEfficiencyChart from "@/components/dashboard/OTEfficiencyChart";
import DowntimeByLineChart from "@/components/dashboard/DowntimeByLineChart";
import DowntimeParetoChart from "@/components/dashboard/DowntimeParetoChart";
import { buildEfficiencyData, buildDowntimeData } from "@/lib/dashboardMetrics";
import PackagingAtRisk from "@/components/packaging/PackagingAtRisk";
import { fmtDay } from "@/lib/labels";

export default function Home() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lineFilter, setLineFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const reloadTimerRef = useRef(null);

  const loadLogs = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [shiftData, opData] = await Promise.all([
        base44.entities.ShiftLog.list("-created_date", 150),
        base44.entities.OperationLog.list("-ot_date", 150),
      ]);
      const shifts = Array.isArray(shiftData) ? shiftData : shiftData?.items || [];
      const ops = Array.isArray(opData) ? opData : opData?.items || [];
      const seenSessions = new Set(shifts.map((s) => s.session_id).filter(Boolean));
      const extraOps = ops
        .filter((o) => !o.session_id || !seenSessions.has(o.session_id))
        .map((o) => {
          const m = calculateOTMetrics(o);
          return {
            ...o,
            shift_date: String(o.ot_date || "").slice(0, 10),
            planned_qty: Number(o.planned_ot_qty) || 0,
            actual_output: Number(o.actual_good_output) || 0,
            rejected_qty: Number(o.rejected_wasted_qty) || 0,
            ot_duration_hours: m.ot_duration_hours,
            status: "complete",
          };
        });
      setLogs([...shifts, ...extraOps]);
    } catch (err) {
      toast.error(err?.message || "Failed to load operations overview.");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {loadLogs();}, []);

  // Live pipeline: debounced refresh on linked records, ignoring self-sync echoes.
  useEffect(() => {
    const reload = () => {
      if (isOvertimeSyncRunning()) return;
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
      reloadTimerRef.current = setTimeout(() => loadLogs(true), 500);
    };
    const unsubscribes = [
      base44.entities.ShiftLog.subscribe(reload),
      base44.entities.OperationLog.subscribe(reload),
      base44.entities.OTLog.subscribe(reload),
      base44.entities.WastageLog.subscribe(reload),
    ];
    return () => {
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
      unsubscribes.forEach((unsubscribe) => { if (typeof unsubscribe === "function") unsubscribe(); });
    };
  }, []);

  const selectedCode = lineFilter === "all" ? "" : lineCode(lineFilter).toUpperCase();
  const filtered = logs.filter((l) => {
    if (selectedCode && !(l.production_line || "").toUpperCase().startsWith(selectedCode)) return false;
    if (dateFrom && (l.shift_date || "") < dateFrom) return false;
    if (dateTo && (l.shift_date || "") > dateTo) return false;
    return true;
  });

  const metrics = filtered.reduce(
    (acc, l) => {
      acc.planned += l.planned_qty || 0;
      acc.actual += l.actual_output || 0;
      acc.caps += l.cap_waste || 0;
      acc.bottles += l.bottle_waste || 0;
      acc.labels += l.label_waste || 0;
      acc.cartons += l.carton_box_waste || 0;
      acc.allWaste += wasteComponents.reduce((sum, c) => sum + (Number(l[`${c.key}_waste`]) || 0), 0);
      acc.otHours += (l.ot_duration_hours || 0) * (l.staff_count || 0);
      acc.otSpend += (l.ot_duration_hours || 0) * (l.staff_count || 0) * (l.hourly_ot_rate || 0);
      return acc;
    },
    { planned: 0, actual: 0, caps: 0, bottles: 0, labels: 0, cartons: 0, allWaste: 0, otHours: 0, otSpend: 0 }
  );

  const avgAchieve = metrics.planned > 0 ? metrics.actual / metrics.planned * 100 : 0;
  const totalWaste = metrics.allWaste;
  const lossValue = (totalWaste * 0.16).toFixed(2);

  const lines = [...new Set(logs.map((l) => l.production_line).filter(Boolean))];
  const chartLines = [...new Set(filtered.map((l) => l.production_line).filter(Boolean))];
  const lineData = chartLines.map((line) => {
    const lineLogs = filtered.filter((l) => l.production_line === line);
    const planned = lineLogs.reduce((s, l) => s + (l.planned_qty || 0), 0);
    const actual = lineLogs.reduce((s, l) => s + (l.actual_output || 0), 0);
    const achieve = planned > 0 ? actual / planned * 100 : 0;
    const otHours = lineLogs.reduce((s, l) => s + (l.ot_duration_hours || 0) * (l.staff_count || 0), 0);
    return { line: String(line || "—").replace("Line ", "L").split(" - ")[0], target: 90, actual: Math.round(achieve), otHours: Number(otHours.toFixed(1)), achieve: Math.round(achieve) };
  });

  const efficiencyData = buildEfficiencyData(filtered);
  const downtimeData = buildDowntimeData(filtered);

  const recentLogs = [...filtered].sort((a, b) => new Date(b.shift_date || b.created_date) - new Date(a.shift_date || a.created_date)).slice(0, 20);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" />
      </div>);

  }

  return (
    <div className="min-h-screen bg-[#F6F8FC]">
      <main className="p-4 sm:p-6 w-full">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6">
          <h2 className="text-xl sm:text-2xl text-[#0F294A] font-bold">Operations &amp; Loss Overview</h2>
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            {lines.length > 0 && (
              <>
                <div className="w-full sm:w-52">
                  <Select value={lineFilter} onValueChange={setLineFilter}>
                    <SelectTrigger className="rounded-full bg-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Lines</SelectItem>
                      {productionLines.map((l) => (
                        <SelectItem key={l} value={l}>{l}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="flex-1 sm:w-36 rounded-full bg-white" />
                  <span className="text-slate-500 text-xs shrink-0">to</span>
                  <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="flex-1 sm:w-36 rounded-full bg-white" />
                </div>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <MetricCard
            label="Avg Achievement"
            value={`${avgAchieve.toFixed(1)}%`}
            subtext={avgAchieve >= 90 ? `↑ +${(avgAchieve - 90).toFixed(1)}% vs target (90%)` : `↓ ${(90 - avgAchieve).toFixed(1)}% vs target (90%)`}
            icon={TrendingUp}
            subtextColor={avgAchieve >= 90 ? "text-green-600" : "text-red-500"} />
          
          <MetricCard
            label="Actual Output"
            value={metrics.actual.toLocaleString()}
            subtext={`Target: ${metrics.planned.toLocaleString()} Units`}
            icon={Package} />
          
          <MetricCard
            label="Wasted Components"
            value={`${totalWaste.toLocaleString()} Pcs`}
            subtext={`Est. Loss Value: RM ${lossValue}`}
            icon={Trash2}
            valueColor="text-red-500" />
          
          <MetricCard
            label="Total OT Spend"
            value={`RM ${metrics.otSpend.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            subtext={`OT Man-Hours: ${metrics.otHours.toFixed(1)} hrs`}
            icon={Clock} />
          
        </div>

        <PackagingAtRisk />

        {logs.length === 0 ?
        <div className="bg-slate-50 rounded-xl border border-slate-200 p-12 text-center">
            <p className="text-slate-500">No shift logs yet. Use <span className="font-semibold text-[#0F294A]">Daily Packaging Data</span> in the sidebar to add your first entry.</p>
          </div> :

        <>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
              <ScrapBreakdownChart data={{ caps: metrics.caps, bottles: metrics.bottles, labels: metrics.labels, cartons: metrics.cartons }} />
              <LineEfficiencyChart data={efficiencyData} />
              <OTEfficiencyChart data={lineData} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
              <DowntimeByLineChart data={downtimeData.lines} />
              <DowntimeParetoChart data={downtimeData.pareto} />
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-700">Recent Shift Logs</h3>
                <span className="text-xs text-slate-400">{recentLogs.length} of {filtered.length} entries</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm whitespace-nowrap">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr className="text-slate-500 text-left">
                      <th className="px-4 py-3 font-medium">Date</th>
                      <th className="px-4 py-3 font-medium">Line</th>
                      <th className="px-4 py-3 font-medium">Product</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium text-right">Pcs / Ctn</th>
                      <th className="px-4 py-3 font-medium text-right">Planned Ctn</th>
                      <th className="px-4 py-3 font-medium text-right">Planned (pcs)</th>
                      <th className="px-4 py-3 font-medium text-right">Actual</th>
                      <th className="px-4 py-3 font-medium text-right">Achieve</th>
                      <th className="px-4 py-3 font-medium text-right">Staff</th>
                      <th className="px-4 py-3 font-medium text-right">OT Hrs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recentLogs.map((l) => {
                    const achieve = l.planned_qty > 0 ? l.actual_output / l.planned_qty * 100 : 0;
                    const isComplete = l.status === "complete";
                    return (
                      <tr key={l.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 text-slate-700 font-medium">
                            {l.shift_date ? fmtDay(l.shift_date) : "—"}
                          </td>
                          <td className="px-4 py-3 text-slate-700">{l.production_line?.split(" - ")[0]}</td>
                          <td className="px-4 py-3 text-slate-600 max-w-xs truncate">{l.product_name || "—"}</td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full ${isComplete ? "text-green-700 bg-green-50" : "text-amber-700 bg-amber-50"}`}>
                              {isComplete ? <CheckCircle2 className="w-3 h-3" /> : <AlertCircle className="w-3 h-3" />}
                              {isComplete ? "Complete" : "Incomplete"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right text-slate-700">{l.pcs_per_carton ? l.pcs_per_carton.toLocaleString() : "—"}</td>
                          <td className="px-4 py-3 text-right text-slate-700">{l.planned_cartons ? l.planned_cartons.toLocaleString() : "—"}</td>
                          <td className="px-4 py-3 text-right text-slate-700">{(l.planned_qty || 0).toLocaleString()}</td>
                          <td className="px-4 py-3 text-right text-slate-700">{(l.actual_output || 0).toLocaleString()}</td>
                          <td className={`px-4 py-3 text-right font-medium ${achieve >= 90 ? "text-green-600" : "text-red-500"}`}>{achieve.toFixed(1)}%</td>
                          <td className="px-4 py-3 text-right text-slate-700">{l.staff_count || 0}</td>
                          <td className="px-4 py-3 text-right text-amber-600 font-medium">{(l.ot_duration_hours || 0).toFixed(1)}</td>
                        </tr>);

                  })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        }
      </main>

    </div>);

}