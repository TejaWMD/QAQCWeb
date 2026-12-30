import React, { useState, useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { productionLines, matchesProductionLineFilter, wasteComponents } from "@/lib/shiftLogConstants";
import { buildTheoreticalUpmMap, lookupTheoreticalUpm, normalizeProductKey } from "@/lib/baselineCapacityData";
import { calculateOTMetrics } from "@/lib/otCalculations";
import { loadEmployees } from "@/lib/employeeList";
import { isOvertimeSyncRunning } from "@/services/shiftLogService";
import { TrendingUp, Package, Trash2, Clock, Gauge, CheckCircle2, AlertCircle, Download, Upload } from "lucide-react";
import DailyPackagingImportDialog from "@/components/shiftlog/DailyPackagingImportDialog";
import { downloadCsv } from "@/lib/warehouse";
import MetricCard from "@/components/dashboard/MetricCard";
import ScrapBreakdownChart from "@/components/dashboard/ScrapBreakdownChart";
import LineEfficiencyChart from "@/components/dashboard/LineEfficiencyChart";
import LineUpmBaselineChart from "@/components/dashboard/LineUpmBaselineChart";
import TheoreticalVsActualUpmChart from "@/components/dashboard/TheoreticalVsActualUpmChart";
import OTEfficiencyChart from "@/components/dashboard/OTEfficiencyChart";
import DowntimeByLineChart from "@/components/dashboard/DowntimeByLineChart";
import DowntimeParetoChart from "@/components/dashboard/DowntimeParetoChart";
import { buildEfficiencyData, buildDowntimeData } from "@/lib/dashboardMetrics";
import { fmtDay } from "@/lib/labels";
import { TableScrollBox } from "@/components/ui/TableScrollBox";

export default function Home() {
  const [logs, setLogs] = useState([]);
  const [baselines, setBaselines] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lineFilter, setLineFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const reloadTimerRef = useRef(null);

  const loadLogs = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [shiftData, opData, wastageData, baselineData] = await Promise.all([
        base44.entities.ShiftLog.list({ sort: "-created_date", limit: 1000, throwOnError: true }),
        base44.entities.OperationLog.list({ sort: "-ot_date", limit: 1000, throwOnError: true }),
        base44.entities.WastageLog.list({ sort: "-date", limit: 1000, throwOnError: true }),
        base44.entities.BaselineCapacity.list({ sort: "product_name", limit: 1000 }).catch((err) => {
          console.warn("[Home] BaselineCapacity load failed:", err?.message || err);
          return [];
        }),
        loadEmployees().catch(() => null),
      ]);
      const shifts = Array.isArray(shiftData) ? shiftData : shiftData?.items || [];
      const ops = Array.isArray(opData) ? opData : opData?.items || [];
      const wastes = Array.isArray(wastageData) ? wastageData : wastageData?.items || [];
      const baselineRows = Array.isArray(baselineData) ? baselineData : baselineData?.items || [];
      setBaselines(baselineRows);

      const wasteBySession = new Map();
      const wasteByOpId = new Map();
      for (const w of wastes) {
        if (w.session_id && !wasteBySession.has(w.session_id)) wasteBySession.set(w.session_id, w);
        if (w.operation_log_id && !wasteByOpId.has(w.operation_log_id)) wasteByOpId.set(w.operation_log_id, w);
      }

      const enrichedShifts = shifts.map((s) => {
        const m = calculateOTMetrics({
          ...s,
          actual_good_output: s.actual_output ?? s.actual_good_output,
          planned_ot_qty: s.planned_qty ?? s.planned_ot_qty,
          rejected_wasted_qty: s.rejected_qty ?? s.rejected_wasted_qty,
        });
        return {
          ...s,
          _actual_upm: m.actual_upm,
        };
      });

      const seenSessions = new Set(shifts.map((s) => s.session_id).filter(Boolean));
      const extraOps = ops
        .filter((o) => !o.session_id || !seenSessions.has(o.session_id))
        .map((o) => {
          const m = calculateOTMetrics(o);
          const linkedWaste = (o.session_id && wasteBySession.get(o.session_id)) || wasteByOpId.get(o.id) || null;
          const compFields = {};
          if (linkedWaste) {
            for (const c of wasteComponents) {
              compFields[`${c.key}_waste`] = Number(linkedWaste[`${c.key}_waste`]) || 0;
            }
          }
          return {
            ...o,
            ...compFields,
            shift_date: String(o.ot_date || "").slice(0, 10),
            product_name: o.product_name || o.product_sku || "",
            planned_qty: Number(o.planned_ot_qty) || 0,
            actual_output: Number(o.actual_good_output) || 0,
            rejected_qty: Number(o.rejected_wasted_qty) || 0,
            ot_duration_hours: m.ot_duration_hours,
            _ot_man_hours: m.ot_man_hours,
            _ot_spend: m.expenditure_ot_man_hr,
            _actual_upm: m.actual_upm,
            status: "complete",
          };
        });
      setLogs([...enrichedShifts, ...extraOps]);
    } catch (err) {
      if (!silent) toast.error(err?.message || "Failed to load operations overview.");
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
      base44.entities.BaselineCapacity.subscribe(reload),
    ];
    return () => {
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
      unsubscribes.forEach((unsubscribe) => { if (typeof unsubscribe === "function") unsubscribe(); });
    };
  }, []);

  const filtered = useMemo(() => logs.filter((l) => {
    if (lineFilter !== "all" && !matchesProductionLineFilter(l.production_line, lineFilter)) return false;
    if (dateFrom && (l.shift_date || "") < dateFrom) return false;
    if (dateTo && (l.shift_date || "") > dateTo) return false;
    return true;
  }), [logs, lineFilter, dateFrom, dateTo]);

  const theoreticalUpmMap = useMemo(() => buildTheoreticalUpmMap(baselines), [baselines]);

  const metrics = useMemo(() => filtered.reduce(
    (acc, l) => {
      acc.planned += l.planned_qty || 0;
      acc.actual += l.actual_output || 0;
      acc.caps += l.cap_waste || 0;
      acc.bottles += l.bottle_waste || 0;
      acc.labels += l.label_waste || 0;
      acc.cartons += l.carton_box_waste || 0;
      const compSum = wasteComponents.reduce((sum, c) => sum + (Number(l[`${c.key}_waste`]) || 0), 0);
      const rejQty = Number(l.rejected_qty) || 0;
      // Avoid double-counting: when component waste exists, it is the single source of truth.
      const rowWasteTotal = compSum > 0 ? compSum : rejQty;
      const namedComp = (l.cap_waste || 0) + (l.bottle_waste || 0) + (l.label_waste || 0) + (l.carton_box_waste || 0);
      acc.allWaste += rowWasteTotal;
      acc.otherWaste += compSum > 0 ? Math.max(0, compSum - namedComp) : rejQty;
      const manHrs = l._ot_man_hours ?? (l.ot_duration_hours || 0) * (l.staff_count || 0);
      const spend = l._ot_spend ?? manHrs * (l.hourly_ot_rate || 12);
      acc.otHours += manHrs;
      acc.otSpend += spend;
      const upm = Number(l._actual_upm) || 0;
      const theo = lookupTheoreticalUpm(l.product_name || l.product_sku, theoreticalUpmMap);
      if (upm > 0) {
        acc.upmSum += upm;
        acc.upmCount += 1;
      }
      if (theo > 0) {
        acc.baselineSum += theo;
        acc.baselineCount += 1;
      }
      return acc;
    },
    {
      planned: 0,
      actual: 0,
      caps: 0,
      bottles: 0,
      labels: 0,
      cartons: 0,
      otherWaste: 0,
      allWaste: 0,
      otHours: 0,
      otSpend: 0,
      upmSum: 0,
      upmCount: 0,
      baselineSum: 0,
      baselineCount: 0,
    }
  ), [filtered, theoreticalUpmMap]);

  const avgAchieve = metrics.planned > 0 ? metrics.actual / metrics.planned * 100 : 0;
  const totalWaste = metrics.allWaste;
  const lossValue = (totalWaste * 0.16).toFixed(2);
  const avgActualUpm = metrics.upmCount > 0 ? metrics.upmSum / metrics.upmCount : 0;
  const avgBaselineUpm = metrics.baselineCount > 0 ? metrics.baselineSum / metrics.baselineCount : 0;
  const upmVsBaselinePct = avgBaselineUpm > 0 ? (avgActualUpm / avgBaselineUpm) * 100 : 0;

  const availableLineChoices = productionLines;
  const { lineData, lineUpmData, skuUpmData } = useMemo(() => {
    const lineKeyOf = (raw) => String(raw || "—").replace("Line ", "L").split(" - ")[0].trim() || "—";
    const lineGroups = new Map();
    const skuUpmGroups = new Map();
    filtered.forEach((l) => {
      const key = lineKeyOf(l.production_line);
      if (!lineGroups.has(key)) {
        lineGroups.set(key, {
          line: key,
          planned: 0,
          actual: 0,
          otHours: 0,
          upmSum: 0,
          upmCount: 0,
          baseSum: 0,
          baseCount: 0,
        });
      }
      const g = lineGroups.get(key);
      g.planned += l.planned_qty || 0;
      g.actual += l.actual_output || 0;
      g.otHours += l._ot_man_hours ?? (l.ot_duration_hours || 0) * (l.staff_count || 0);
      const runUpm = Number(l._actual_upm) || 0;
      const prodLabel = String(l.product_name || l.product_sku || "").trim();
      const theoUpm = lookupTheoreticalUpm(prodLabel, theoreticalUpmMap);
      if (runUpm > 0) {
        g.upmSum += runUpm;
        g.upmCount += 1;
      }
      if (theoUpm > 0) {
        g.baseSum += theoUpm;
        g.baseCount += 1;
      }
      if (prodLabel && theoUpm > 0) {
        const pKey = normalizeProductKey(prodLabel);
        if (!skuUpmGroups.has(pKey)) {
          skuUpmGroups.set(pKey, { product: prodLabel, theoretical: theoUpm, actualSum: 0, runs: 0 });
        }
        const sg = skuUpmGroups.get(pKey);
        sg.actualSum += runUpm;
        sg.runs += 1;
      }
    });
    const nextLineData = Array.from(lineGroups.values()).map((g) => {
      const achieve = g.planned > 0 ? (g.actual / g.planned) * 100 : 0;
      return {
        line: g.line,
        target: 90,
        actual: Math.round(achieve),
        otHours: Number(g.otHours.toFixed(1)),
        achieve: Math.round(achieve),
      };
    });
    const nextLineUpmData = Array.from(lineGroups.values())
      .map((g) => ({
        line: g.line,
        actual: g.upmCount > 0 ? Number((g.upmSum / g.upmCount).toFixed(2)) : 0,
        baseline: g.baseCount > 0 ? Number((g.baseSum / g.baseCount).toFixed(2)) : 0,
      }))
      .filter((d) => d.actual > 0 || d.baseline > 0)
      .sort((a, b) => a.line.localeCompare(b.line));
    const nextSkuUpmData = Array.from(skuUpmGroups.values())
      .map((sg) => ({
        product: sg.product,
        theoretical: Number(sg.theoretical.toFixed(2)),
        actual: sg.runs > 0 ? Number((sg.actualSum / sg.runs).toFixed(2)) : 0,
        runs: sg.runs,
      }))
      .sort((a, b) => {
        const aRatio = a.theoretical > 0 ? a.actual / a.theoretical : 1;
        const bRatio = b.theoretical > 0 ? b.actual / b.theoretical : 1;
        return aRatio - bRatio || b.theoretical - a.theoretical;
      });
    return { lineData: nextLineData, lineUpmData: nextLineUpmData, skuUpmData: nextSkuUpmData };
  }, [filtered, theoreticalUpmMap]);

  const efficiencyData = useMemo(() => buildEfficiencyData(filtered), [filtered]);
  const downtimeData = useMemo(() => buildDowntimeData(filtered), [filtered]);

  const recentLogs = useMemo(
    () => [...filtered].sort((a, b) => new Date(b.shift_date || b.created_date) - new Date(a.shift_date || a.created_date)).slice(0, 20),
    [filtered]
  );

  const exportCsv = () => {
    const sortedAll = [...filtered].sort(
      (a, b) => new Date(b.shift_date || b.created_date) - new Date(a.shift_date || a.created_date)
    );
    downloadCsv(
      `daily-packaging-overview-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { label: "Date", value: (l) => String(l.shift_date || "").slice(0, 10) },
        { label: "Line", key: "production_line" },
        { label: "Product", key: "product_name" },
        { label: "Batch Number", key: "batch_number" },
        { label: "Status", key: "status" },
        { label: "Pcs / Carton", key: "pcs_per_carton" },
        { label: "Planned Cartons", key: "planned_cartons" },
        { label: "Planned Qty (pcs)", key: "planned_qty" },
        { label: "Actual Output (pcs)", key: "actual_output" },
        { label: "Actual UPM", value: (l) => (Number(l._actual_upm) || 0).toFixed(2) },
        {
          label: "Baseline UPM",
          value: (l) => {
            const b = lookupTheoreticalUpm(l.product_name || l.product_sku, theoreticalUpmMap);
            return b ? b.toFixed(2) : "";
          },
        },
        {
          label: "Achieve %",
          value: (l) => (l.planned_qty > 0 ? `${((l.actual_output / l.planned_qty) * 100).toFixed(1)}%` : "0%"),
        },
        { label: "Staff Count", key: "staff_count" },
        { label: "OT Hrs", value: (l) => Number(l.ot_duration_hours || 0).toFixed(2) },
        { label: "Downtime (min)", key: "downtime_min" },
        { label: "Total Waste", key: "rejected_qty" },
      ],
      sortedAll
    );
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" />
      </div>);

  }

  return (
    <div className="min-h-screen bg-[#F6F8FC] w-full">
      <main className="p-4 sm:p-6 space-y-4 sm:space-y-5 w-full">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
          <h2 className="text-xl sm:text-2xl text-[#0F294A] font-bold">Operations &amp; Loss Overview</h2>
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full lg:w-auto">
            {logs.length > 0 && (
              <>
                <div className="w-full sm:w-52">
                  <Select value={lineFilter} onValueChange={setLineFilter}>
                    <SelectTrigger className="rounded-full bg-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Lines</SelectItem>
                      {availableLineChoices.map((l) => (
                        <SelectItem key={l} value={l}>{l}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
                  <Input
                    type="date"
                    aria-label="From date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="w-full sm:w-40 rounded-full bg-white"
                  />
                  <span className="text-slate-500 text-xs shrink-0 hidden sm:inline">to</span>
                  <Input
                    type="date"
                    aria-label="To date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="w-full sm:w-40 rounded-full bg-white"
                  />
                </div>
              </>
            )}
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <Button
                variant="outline"
                onClick={() => setImportOpen(true)}
                className="flex-1 sm:flex-none bg-white border-slate-200 text-[#0F294A] hover:bg-slate-50 min-h-[44px] sm:min-h-[40px]"
              >
                <Upload className="w-4 h-4 mr-1.5" /> Import CSV
              </Button>
              <Button
                variant="outline"
                onClick={exportCsv}
                disabled={filtered.length === 0}
                className="flex-1 sm:flex-none bg-white border-slate-200 text-[#0F294A] hover:bg-slate-50 min-h-[44px] sm:min-h-[40px]"
              >
                <Download className="w-4 h-4 mr-1.5" /> Export CSV
              </Button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 sm:gap-4">
          <MetricCard
            label="Avg Achievement"
            value={`${avgAchieve.toFixed(1)}%`}
            subtext={avgAchieve >= 90 ? `↑ +${(avgAchieve - 90).toFixed(1)}% vs 90% target` : `↓ ${(90 - avgAchieve).toFixed(1)}% vs 90% target`}
            icon={TrendingUp}
            tone="marigold"
            subtextColor={avgAchieve >= 90 ? "text-green-600" : "text-red-500"} />

          <MetricCard
            label="Actual Output"
            value={metrics.actual.toLocaleString()}
            subtext={`Target: ${metrics.planned.toLocaleString()} units`}
            icon={Package}
            tone="plum" />

          <MetricCard
            label="Avg Line UPM"
            value={`${avgActualUpm.toFixed(2)} UPM`}
            subtext={avgBaselineUpm > 0 ? `Baseline: ${avgBaselineUpm.toFixed(2)} (${upmVsBaselinePct.toFixed(1)}%)` : "No baseline"}
            icon={Gauge}
            tone="green"
            subtextColor={avgBaselineUpm > 0 ? (avgActualUpm >= avgBaselineUpm ? "text-green-600" : "text-red-500") : "text-slate-500"} />

          <MetricCard
            label="Wasted Components"
            value={`${totalWaste.toLocaleString()} pcs`}
            subtext={`Est. loss: RM ${lossValue}`}
            icon={Trash2}
            tone="vermilion"
            valueColor="text-red-500" />

          <MetricCard
            label="Total OT Spend"
            value={`RM ${metrics.otSpend.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            subtext={`${metrics.otHours.toFixed(1)} man-hrs`}
            icon={Clock}
            tone="apricot" />
        </div>

        {logs.length === 0 ?
        <div className="bg-slate-50 rounded-xl border border-slate-200 p-8 sm:p-12 text-center">
            <p className="text-sm text-slate-500">No shift logs yet. Add a shift log to see metrics.</p>
          </div> :

        <>
            <div className="min-w-0">
              <TheoreticalVsActualUpmChart data={skuUpmData} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-3 sm:gap-4 [&>*]:min-w-0">
              <ScrapBreakdownChart data={{ caps: metrics.caps, bottles: metrics.bottles, labels: metrics.labels, cartons: metrics.cartons, other: metrics.otherWaste }} />
              <LineEfficiencyChart data={efficiencyData} />
              <LineUpmBaselineChart data={lineUpmData} />
              <OTEfficiencyChart data={lineData} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4 [&>*]:min-w-0">
              <DowntimeByLineChart data={downtimeData.lines} />
              <DowntimeParetoChart data={downtimeData.pareto} />
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
              <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-700">Recent Shift Logs</h3>
                <span className="text-xs text-slate-400">{recentLogs.length} of {filtered.length}</span>
              </div>
              <TableScrollBox>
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
                      <th className="px-4 py-3 font-medium text-right">Actual UPM</th>
                      <th className="px-4 py-3 font-medium text-right">Baseline UPM</th>
                      <th className="px-4 py-3 font-medium text-right">Achieve</th>
                      <th className="px-4 py-3 font-medium text-right">Staff</th>
                      <th className="px-4 py-3 font-medium text-right">OT Hrs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recentLogs.map((l) => {
                    const achieve = l.planned_qty > 0 ? l.actual_output / l.planned_qty * 100 : 0;
                    const isComplete = l.status === "complete";
                    const runUpm = Number(l._actual_upm) || 0;
                    const baseUpm = lookupTheoreticalUpm(l.product_name || l.product_sku, theoreticalUpmMap);
                    return (
                      <tr key={l.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 text-slate-700 font-medium">
                            {l.shift_date ? fmtDay(l.shift_date) : "—"}
                          </td>
                          <td className="px-4 py-3 text-slate-700">{l.production_line?.split(" - ")[0]}</td>
                          <td className="px-4 py-3 text-slate-600 max-w-[180px] sm:max-w-xs truncate" title={l.product_name || ""}>{l.product_name || "—"}</td>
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
                          <td className={`px-4 py-3 text-right font-semibold ${baseUpm ? (runUpm >= baseUpm ? "text-emerald-600" : "text-red-500") : "text-slate-700"}`}>
                            {runUpm > 0 ? runUpm.toFixed(2) : "—"}
                          </td>
                          <td className="px-4 py-3 text-right text-slate-500 font-medium">
                            {baseUpm ? baseUpm.toFixed(2) : "—"}
                          </td>
                          <td className={`px-4 py-3 text-right font-medium ${achieve >= 90 ? "text-green-600" : "text-red-500"}`}>{achieve.toFixed(1)}%</td>
                          <td className="px-4 py-3 text-right text-slate-700">{l.staff_count || 0}</td>
                          <td className="px-4 py-3 text-right text-amber-600 font-medium">{(l.ot_duration_hours || 0).toFixed(1)}</td>
                        </tr>);

                  })}
                  </tbody>
                </table>
              </TableScrollBox>
            </div>
          </>
        }
      </main>
      <DailyPackagingImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        defaultEntity="ShiftLog"
        onImported={() => loadLogs(true)}
      />
    </div>);

}