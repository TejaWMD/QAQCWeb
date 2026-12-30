import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Trash2, Pencil, Plus, TrendingUp, Package, Clock, Download, Upload } from "lucide-react";
import DailyPackagingImportDialog from "@/components/shiftlog/DailyPackagingImportDialog";
import { downloadCsv } from "@/lib/warehouse";
import MetricCard from "@/components/dashboard/MetricCard";
import LineAchievementChart from "@/components/dashboard/LineAchievementChart";
import OTEfficiencyChart from "@/components/dashboard/OTEfficiencyChart";
import OutputByLineChart from "@/components/oplog/OutputByLineChart";
import OperationLogModal from "@/components/oplog/OperationLogModal";
import BatchBadge from "@/components/BatchBadge";
import { calculateOTMetrics } from "@/lib/otCalculations";
import { loadEmployees } from "@/lib/employeeList";
import { isOvertimeSyncRunning, syncOvertimeFromOperationLogs } from "@/services/shiftLogService";
import { groupByDate, formatDateHeader } from "@/lib/logGrouping";
import { productionLines, matchesProductionLineFilter } from "@/lib/shiftLogConstants";
import { canChangeRecord, isEffectiveAdmin } from "@/lib/permissions";
import { useAuth } from "@/lib/AuthContext";
import { TableScrollBox } from "@/components/ui/TableScrollBox";

export default function OperationLogs() {
  const { user: currentUser } = useAuth();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editLog, setEditLog] = useState(null);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [lineFilter, setLineFilter] = useState("");
  const [batchFilter, setBatchFilter] = useState("");
  const [empRev, setEmpRev] = useState(0);
  const [deletingId, setDeletingId] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const reloadTimerRef = useRef(null);

  useEffect(() => {
    loadEmployees().then(() => setEmpRev((v) => v + 1)).catch(() => {});
  }, []);

  const loadLogs = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const query = {};
      if (dateFrom || dateTo) {
        query.ot_date = {};
        if (dateFrom) query.ot_date.$gte = dateFrom;
        if (dateTo) query.ot_date.$lte = dateTo;
      }
      if (batchFilter) query.record_batch = batchFilter;
      const { items } = await base44.entities.OperationLog.filter(query, { sort: "-ot_date", limit: 1000, throwOnError: true });
      const scoped = lineFilter ? items.filter((r) => matchesProductionLineFilter(r.production_line, lineFilter)) : items;
      setLogs(scoped);
    } catch (err) {
      if (!silent) toast.error(err?.message || "Failed to load operation logs.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [dateFrom, dateTo, lineFilter, batchFilter]);

  useEffect(() => {
    // Non-blocking background sync once per cooldown window; reload only if rows were repaired.
    syncOvertimeFromOperationLogs().then((changed) => {
      if (changed) loadLogs(true);
    });
  }, []);

  const loadLogsRef = useRef(loadLogs);
  loadLogsRef.current = loadLogs;

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  // Live pipeline: debounced refresh on shift/operation log changes, ignoring self-sync echoes.
  useEffect(() => {
    const scheduleReload = () => {
      if (isOvertimeSyncRunning()) return;
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
      reloadTimerRef.current = setTimeout(() => {
        loadLogsRef.current(true);
      }, 450);
    };
    const unsubscribes = [
      base44.entities.OperationLog.subscribe(scheduleReload),
      base44.entities.ShiftLog.subscribe(scheduleReload),
    ];
    return () => {
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
      unsubscribes.forEach((unsubscribe) => { if (typeof unsubscribe === "function") unsubscribe(); });
    };
  }, []);

  const handleSave = async (formData) => {
    try {
      const res = await base44.functions.invoke("recordOperationLog", { operationLog: formData, operationLogId: editLog?.id });
      toast.success(editLog ? "Operation log updated." : "Operation log added.");
      const warnings = res?.data?.syncWarnings || res?.syncWarnings;
      if (warnings?.length) {
        toast.warning(`Overtime sync note: ${warnings.join(" | ")}`);
      }
      setModalOpen(false);
      setEditLog(null);
      loadLogs(true);
    } catch (err) {
      toast.error(err?.message || "Failed to save operation log.");
    }
  };

  const handleClose = () => {
    setModalOpen(false);
    setEditLog(null);
  };

  const handleEdit = (log) => {
    setEditLog(log);
    setModalOpen(true);
  };

  // Removing a row removes the shift log session it came from, across every page.
  const handleDelete = async (id) => {
    if (deletingId) return;
    if (!window.confirm("Delete this operation log and its linked shift, OT, and wastage records?")) return;
    setDeletingId(id);
    try {
      await base44.functions.invoke("deleteShiftLog", { operationLogId: id });
      toast.success("Operation log deleted.");
      loadLogs(true);
    } catch (err) {
      toast.error(err?.message || "Failed to delete operation log.");
    } finally {
      setDeletingId(null);
    }
  };

  const isAdmin = isEffectiveAdmin(currentUser);

  const availableLines = productionLines;

  const { dateGroups, metrics, lineData, metricsById } = useMemo(() => {
    const mMap = new Map();
    const acc = { planned: 0, good: 0, rejected: 0, otHours: 0, otSpend: 0 };
    const lineMap = new Map();
    logs.forEach((l) => {
      const m = calculateOTMetrics(l);
      mMap.set(l.id, m);
      acc.planned += l.planned_ot_qty || 0;
      acc.good += l.actual_good_output || 0;
      acc.rejected += l.rejected_wasted_qty || 0;
      acc.otHours += m.ot_man_hours;
      acc.otSpend += m.expenditure_ot_man_hr;

      const line = l.production_line?.split(" - ")[0] || "—";
      if (!lineMap.has(line)) lineMap.set(line, { line, planned: 0, good: 0, rejected: 0, otHours: 0 });
      const d = lineMap.get(line);
      d.planned += l.planned_ot_qty || 0;
      d.good += l.actual_good_output || 0;
      d.rejected += l.rejected_wasted_qty || 0;
      d.otHours += m.ot_man_hours;
    });
    const ld = Array.from(lineMap.values()).map((d) => {
      const achieve = d.planned > 0 ? Math.round((d.good / d.planned) * 100) : 0;
      return { line: d.line, good: d.good, rejected: d.rejected, target: 90, actual: achieve, otHours: Number(d.otHours.toFixed(1)), achieve };
    });
    return {
      dateGroups: groupByDate(logs, "ot_date"),
      metrics: acc,
      lineData: ld,
      metricsById: mMap,
    };
  }, [logs, empRev]);

  const avgAchieve = metrics.planned > 0 ? (metrics.good / metrics.planned) * 100 : 0;

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" />
      </div>
    );
  }

  const fmtTime = (dt) => dt ? new Date(dt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }) : "—";

  const exportCsv = () => {
    downloadCsv(
      `operation-records-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { label: "Date", value: (l) => String(l.ot_date || "").slice(0, 10) },
        { label: "Record Batch", key: "record_batch" },
        { label: "Production Line", key: "production_line" },
        { label: "Product / SKU", value: (l) => l.product_sku || l.product_name || "" },
        { label: "Batch Number", key: "batch_number" },
        { label: "Staff Count", key: "staff_count" },
        { label: "Staff Name", key: "staff_name" },
        { label: "Start Time", value: (l) => fmtTime(l.ot_start) },
        { label: "End Time", value: (l) => fmtTime(l.ot_end) },
        { label: "OT Hrs", value: (l) => (metricsById.get(l.id)?.ot_duration_hours ?? 0).toFixed(2) },
        { label: "OT Man-Hrs", value: (l) => (metricsById.get(l.id)?.ot_man_hours ?? 0).toFixed(2) },
        { label: "Actual UPM", value: (l) => (metricsById.get(l.id)?.actual_upm ?? 0).toFixed(2) },
        { label: "OT Spend (RM)", value: (l) => (metricsById.get(l.id)?.expenditure_ot_man_hr ?? 0).toFixed(2) },
        { label: "Pcs / Carton", key: "pcs_per_carton" },
        { label: "Planned Cartons", key: "planned_cartons" },
        { label: "Planned Qty", key: "planned_ot_qty" },
        { label: "Good Output", key: "actual_good_output" },
        { label: "Rejected", key: "rejected_wasted_qty" },
        { label: "Yield %", value: (l) => `${(metricsById.get(l.id)?.ot_quality_yield_pct ?? 0).toFixed(1)}%` },
        { label: "Variance", value: (l) => metricsById.get(l.id)?.output_variance ?? 0 },
        { label: "Achieve %", value: (l) => `${(metricsById.get(l.id)?.achievement_pct ?? 0).toFixed(1)}%` },
        { label: "Good/Man-Hr", value: (l) => (metricsById.get(l.id)?.good_output_per_man_hour ?? 0).toFixed(1) },
        { label: "Downtime (min)", key: "downtime_min" },
        { label: "Net Prod (hrs)", value: (l) => (metricsById.get(l.id)?.net_productive_ot_hours ?? 0).toFixed(2) },
      ],
      logs
    );
  };

  const OutputTag = ({ n }) => {
    const v = Number(n) || 0;
    return (
      <span className="inline-flex items-center gap-1.5">
        <span>{v.toLocaleString()}</span>
        <span className="text-[10px] font-semibold text-sky-700">pcs</span>
      </span>
    );
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5 w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h2 className="text-xl sm:text-2xl font-bold text-[#0F294A]">Operation Record</h2>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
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
            disabled={logs.length === 0}
            className="flex-1 sm:flex-none bg-white border-slate-200 text-[#0F294A] hover:bg-slate-50 min-h-[44px] sm:min-h-[40px]"
          >
            <Download className="w-4 h-4 mr-1.5" /> Export CSV
          </Button>
          <Button
            onClick={() => { setEditLog(null); setModalOpen(true); }}
            className="bg-[#0F294A] hover:bg-[#193B68] text-white font-semibold min-h-[44px] sm:min-h-[40px] w-full sm:w-auto"
          >
            <Plus className="w-4 h-4" /> Add Record
          </Button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5">
        <Select value={lineFilter || "all"} onValueChange={(v) => setLineFilter(v === "all" ? "" : v)}>
          <SelectTrigger className="w-full sm:w-52 bg-white">
            <SelectValue placeholder="All Lines" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Lines</SelectItem>
            {availableLines.map((l) => (
              <SelectItem key={l} value={l}>{l}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={batchFilter || "all"} onValueChange={(v) => setBatchFilter(v === "all" ? "" : v)}>
          <SelectTrigger className="w-full sm:w-44 bg-white">
            <SelectValue placeholder="All Batches" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Batches</SelectItem>
            <SelectItem value="current">New Records</SelectItem>
            <SelectItem value="legacy">Legacy Records</SelectItem>
          </SelectContent>
        </Select>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
          <Input
            type="date"
            aria-label="From date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full sm:w-40 bg-white"
          />
          <span className="text-slate-400 text-xs shrink-0 hidden sm:inline">to</span>
          <Input
            type="date"
            aria-label="To date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-full sm:w-40 bg-white"
          />
        </div>
        {(dateFrom || dateTo || lineFilter || batchFilter) && (
          <Button
            variant="ghost"
            onClick={() => { setDateFrom(""); setDateTo(""); setLineFilter(""); setBatchFilter(""); }}
            className="text-slate-500 min-h-[44px] sm:min-h-[40px] w-full sm:w-auto"
          >
            Clear
          </Button>
        )}
      </div>

      {logs.length > 0 && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
            <MetricCard
              label="Avg Achievement"
              value={`${avgAchieve.toFixed(1)}%`}
              subtext={avgAchieve >= 90 ? `↑ +${(avgAchieve - 90).toFixed(1)}% vs 90% target` : `↓ ${(90 - avgAchieve).toFixed(1)}% vs 90% target`}
              icon={TrendingUp}
              subtextColor={avgAchieve >= 90 ? "text-green-600" : "text-red-500"} />
            <MetricCard
              label="Good Output"
              value={metrics.good.toLocaleString()}
              subtext={`Target: ${metrics.planned.toLocaleString()} pcs`}
              icon={Package} />
            <MetricCard
              label="Rejected"
              value={`${metrics.rejected.toLocaleString()} pcs`}
              subtext={`${logs.length} session${logs.length === 1 ? "" : "s"}`}
              icon={Trash2}
              valueColor="text-red-500" />
            <MetricCard
              label="Total OT Spend"
              value={`RM ${metrics.otSpend.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              subtext={`${metrics.otHours.toFixed(1)} man-hrs`}
              icon={Clock} />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4 [&>*]:min-w-0">
            <OutputByLineChart data={lineData} />
            <LineAchievementChart data={lineData} />
            <OTEfficiencyChart data={lineData} />
          </div>
        </>
      )}

      {logs.length === 0 ? (
        <div className="bg-slate-50 rounded-xl border border-slate-200 p-8 sm:p-12 text-center">
          <p className="text-sm text-slate-500">No operation records yet.</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <TableScrollBox maxHeightClass="max-h-[min(65vh,560px)]">
            <table className="w-full text-sm whitespace-nowrap">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr className="text-slate-500 text-left">
                  <th className="px-3 py-3 font-medium sticky top-0 z-20 bg-slate-50">Batch</th>
                  <th className="px-3 py-3 font-medium sticky top-0 z-20 bg-slate-50">Line</th>
                  <th className="px-3 py-3 font-medium sticky left-0 top-0 z-30 bg-slate-50 border-r border-slate-200">Product / SKU</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Staff</th>
                  <th className="px-3 py-3 font-medium sticky top-0 z-20 bg-slate-50">Name</th>
                  <th className="px-3 py-3 font-medium sticky top-0 z-20 bg-slate-50">Start</th>
                  <th className="px-3 py-3 font-medium sticky top-0 z-20 bg-slate-50">End</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">OT Hrs</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">OT Man-Hrs</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Actual UPM</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">OT Spend</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Pcs / Ctn</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Planned Ctn</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Planned Qty</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Good Output</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Rejected</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Yield %</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Variance</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Achieve %</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Good/Man-Hr</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Downtime (min)</th>
                  <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Net Prod (hrs)</th>
                  <th className="px-3 py-3 sticky top-0 z-20 bg-slate-50"></th>
                </tr>
              </thead>
              {dateGroups.map((group) => (
                <tbody key={group.date} className="divide-y divide-slate-100">
                  <tr className="bg-slate-100 border-y-2 border-slate-200">
                    <td colSpan={23} className="px-0 py-0">
                      <div className="flex items-center gap-3 px-4 py-2.5 border-l-4 border-sky-500">
                        <span className="font-bold text-slate-800 text-sm">{formatDateHeader(group.date)}</span>
                        <span className="text-xs text-slate-400">({group.items.length} {group.items.length === 1 ? "entry" : "entries"})</span>
                      </div>
                    </td>
                  </tr>
                  {group.items.map((log) => {
                  const m = metricsById.get(log.id) || calculateOTMetrics(log);
                  return (
                    <tr key={log.id} className="group hover:bg-slate-50">
                      <td className="px-3 py-3"><BatchBadge value={log.record_batch} /></td>
                      <td className="px-3 py-3 text-slate-700">{log.production_line}</td>
                      <td className="px-3 py-3 text-slate-700 max-w-[150px] sm:max-w-xs truncate sticky left-0 z-10 bg-white group-hover:bg-slate-50 border-r border-slate-200" title={log.product_sku || ""}>{log.product_sku}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{log.staff_count || 0}</td>
                      <td className="px-3 py-3 text-slate-600">{log.staff_name || "—"}</td>
                      <td className="px-3 py-3 text-slate-600">{fmtTime(log.ot_start)}</td>
                      <td className="px-3 py-3 text-slate-600">{fmtTime(log.ot_end)}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{m.ot_duration_hours.toFixed(2)}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{m.ot_man_hours.toFixed(1)}</td>
                      <td className="px-3 py-3 text-right text-slate-700 font-semibold">{m.actual_upm.toFixed(2)}</td>
                      <td className="px-3 py-3 text-right text-amber-600">RM {m.expenditure_ot_man_hr.toFixed(2)}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{log.pcs_per_carton ? log.pcs_per_carton.toLocaleString() : "—"}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{log.planned_cartons ? log.planned_cartons.toLocaleString() : "—"}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{log.planned_ot_qty ? log.planned_ot_qty.toLocaleString() : "—"}</td>
                      <td className="px-3 py-3 text-right text-slate-700"><OutputTag n={log.actual_good_output} /></td>
                      <td className="px-3 py-3 text-right text-red-500">{(log.rejected_wasted_qty || 0).toLocaleString()}</td>
                      <td className={`px-3 py-3 text-right font-medium ${m.ot_quality_yield_pct >= 95 ? "text-green-600" : "text-red-500"}`}>{m.ot_quality_yield_pct.toFixed(1)}%</td>
                      <td className={`px-3 py-3 text-right ${m.output_variance >= 0 ? "text-green-600" : "text-red-500"}`}>{m.output_variance.toLocaleString()}</td>
                      <td className={`px-3 py-3 text-right font-medium ${m.achievement_pct >= 90 ? "text-green-600" : "text-red-500"}`}>{m.achievement_pct.toFixed(1)}%</td>
                      <td className="px-3 py-3 text-right text-slate-700">{m.good_output_per_man_hour.toFixed(1)}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{log.downtime_min || 0}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{m.net_productive_ot_hours.toFixed(2)}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {canChangeRecord(currentUser, log) && (
                          <Button variant="ghost" size="icon" aria-label="Edit record" onClick={() => handleEdit(log)} className="h-9 w-9 sm:h-8 sm:w-8 text-slate-400 hover:text-sky-600 mr-1">
                            <Pencil className="w-4 h-4" />
                          </Button>
                        )}
                        {isAdmin && (
                          <Button variant="ghost" size="icon" aria-label="Delete record" disabled={deletingId === log.id} onClick={() => handleDelete(log.id)} className="h-9 w-9 sm:h-8 sm:w-8 text-slate-400 hover:text-red-500">
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                </tbody>
              ))}
            </table>
          </TableScrollBox>
        </div>
      )}

      <OperationLogModal open={modalOpen} onClose={handleClose} onSave={handleSave} editData={editLog} />
      <DailyPackagingImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        defaultEntity="OperationLog"
        onImported={() => loadLogs(true)}
      />
    </div>
  );
}