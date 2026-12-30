import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { toast } from "sonner";
import { format } from "date-fns";
import { base44 } from "@/api/base44Client";
import { Timer, DollarSign, Users, Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import DailyPackagingImportDialog from "@/components/shiftlog/DailyPackagingImportDialog";
import { downloadCsv } from "@/lib/warehouse";
import { timeOfDay } from "@/lib/otCalculations";
import {
  DEFAULT_EMPLOYEES,
  calculateNationalityOt,
  loadEmployees,
  otWindowStartForCutoff,
} from "@/lib/employeeList";
import { isOvertimeSyncRunning, otWindowStart, syncOvertimeFromOperationLogs } from "@/services/shiftLogService";
import OTSpendTrendChart from "@/components/otlog/OTSpendTrendChart";
import OTSpendByLineChart from "@/components/overtime/OTSpendByLineChart";
import WorkforceQuadrantChart from "@/components/overtime/WorkforceQuadrantChart";
import BatchBadge from "@/components/BatchBadge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TableScrollBox } from "@/components/ui/TableScrollBox";

export default function OvertimeRecord() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [batchFilter, setBatchFilter] = useState("");
  const [selectedDateKey, setSelectedDateKey] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const reloadTimerRef = useRef(null);

  const loadLogs = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const query = batchFilter ? { record_batch: batchFilter } : {};
      const [otRes, opRes, employees] = await Promise.all([
        base44.entities.OTLog.filter(query, { sort: "-created_date", limit: 2000, throwOnError: true }),
        base44.entities.OperationLog.filter(query, { sort: "-created_date", limit: 1000, throwOnError: true }),
        loadEmployees().catch(() => DEFAULT_EMPLOYEES),
      ]);
      const rawOtRows = otRes.items || otRes || [];
      const opRows = opRes.items || opRes || [];
      // Deduplicate OTLog rows sharing the same session_id or operation_log_id so legacy duplicates never inflate KPIs
      const seenSessions = new Set();
      const seenOpIds = new Set();
      const otRows = [];
      for (const l of rawOtRows) {
        if (l.session_id && seenSessions.has(l.session_id)) continue;
        if (l.operation_log_id && seenOpIds.has(l.operation_log_id)) continue;
        if (l.session_id) seenSessions.add(l.session_id);
        if (l.operation_log_id) seenOpIds.add(l.operation_log_id);
        otRows.push(l);
      }

      const combined = [
        ...otRows,
        ...opRows.filter((op) => !seenOpIds.has(op.id) && (!op.session_id || !seenSessions.has(op.session_id))),
      ];

      const mapped = combined.map((l) => {
        const rawStart = l.start_time ? timeOfDay(l.start_time) : timeOfDay(l.ot_start) || "";
        const end = l.end_time ? timeOfDay(l.end_time) : timeOfDay(l.ot_end) || "";
        const hourlyRate = Number(l.hourly_ot_rate) || 12;
        const natOt = calculateNationalityOt({
          start: rawStart,
          end,
          staffNames: l.staff_names || l.staff_name,
          staffCount: Number(l.staff_count) || 0,
          employees,
          hourlyRate,
        });
        const winStart = otWindowStartForCutoff(rawStart, natOt.cutoffMinutes) || otWindowStart(rawStart) || rawStart;
        const storedOt = Number(l.ot_duration_hours || 0);
        const calcOt = natOt.effectiveOtHoursPerStaff;
        const effectiveOt = rawStart && end ? calcOt : storedOt;
        const effectiveStaff = natOt.effectiveStaffCount || Number(l.staff_count) || 0;
        const totalManHours = rawStart && end ? natOt.totalOtManHours : effectiveOt * effectiveStaff;
        const totalSpend = rawStart && end ? natOt.otSpend : totalManHours * hourlyRate;
        return {
          ...l,
          shift_date: l.ot_date,
          start_time: winStart,
          end_time: end,
          break_duration: 0,
          staff_count: effectiveStaff,
          hourly_ot_rate: hourlyRate,
          ot_duration_hours: effectiveOt,
          _manHours: totalManHours,
          _spend: totalSpend,
          _indoCount: natOt.indoCount,
          _nonIndoCount: natOt.nonIndoCount,
        };
      });
      setLogs(mapped.filter((l) => l.ot_duration_hours > 0));
    } catch (err) {
      if (!silent) toast.error(err?.message || "Failed to load overtime records.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [batchFilter]);

  useEffect(() => {
    syncOvertimeFromOperationLogs().then((changed) => {
      if (changed) loadLogs(true);
    });
  }, []);

  const loadLogsRef = useRef(loadLogs);
  loadLogsRef.current = loadLogs;

  useEffect(() => { loadLogs(); }, [loadLogs]);

  useEffect(() => {
    const scheduleReload = () => {
      if (isOvertimeSyncRunning()) return;
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
      reloadTimerRef.current = setTimeout(() => {
        loadLogsRef.current(true);
      }, 450);
    };
    const unsubscribes = [
      base44.entities.OTLog.subscribe(scheduleReload),
      base44.entities.OperationLog.subscribe(scheduleReload),
      base44.entities.ShiftLog.subscribe(scheduleReload),
    ];
    return () => {
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
      unsubscribes.forEach((unsubscribe) => { if (typeof unsubscribe === "function") unsubscribe(); });
    };
  }, []);

  const { totalOTHours, totalOTSpend, totalSessions, dailySummary, maxDaySpend, lineSummary } = useMemo(() => {
    let otHrsSum = 0;
    let otSpendSum = 0;
    const dayMap = new Map();
    const lineMap = new Map();

    logs.forEach((l) => {
      const otHrs = l.ot_duration_hours || 0;
      const manHrs = l._manHours ?? otHrs * (l.staff_count || 0);
      const spend = l._spend ?? manHrs * (l.hourly_ot_rate || 12);
      otHrsSum += manHrs;
      otSpendSum += spend;

      if (l.shift_date) {
        const datePart = String(l.shift_date).slice(0, 10);
        const day = new Date(`${datePart}T00:00:00`);
        if (!Number.isNaN(day.getTime())) {
          day.setHours(0, 0, 0, 0);
          const key = datePart;
          if (!dayMap.has(key)) dayMap.set(key, { key, day, hours: 0, spend: 0, count: 0, manpower: 0, manHours: 0, items: [] });
          const d = dayMap.get(key);
          d.hours += otHrs;
          d.manHours += manHrs;
          d.manpower += l.staff_count || 0;
          d.spend += spend;
          d.count += 1;
          d.items.push(l);
        }
      }

      const line = l.production_line?.split(" - ")[0] || "—";
      if (!lineMap.has(line)) lineMap.set(line, { line, spend: 0, hours: 0 });
      const ld = lineMap.get(line);
      ld.spend += spend;
      ld.hours += manHrs;
    });

    const dSummary = Array.from(dayMap.values()).sort((a, b) => b.day - a.day);
    return {
      totalOTHours: otHrsSum,
      totalOTSpend: otSpendSum,
      totalSessions: logs.length,
      dailySummary: dSummary,
      maxDaySpend: Math.max(...dSummary.map((d) => d.spend), 0),
      lineSummary: Array.from(lineMap.values()).sort((a, b) => b.spend - a.spend),
    };
  }, [logs]);

  const selectedDay = useMemo(
    () => (selectedDateKey ? dailySummary.find((d) => d.key === selectedDateKey) || null : null),
    [selectedDateKey, dailySummary]
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" />
      </div>
    );
  }

  const fmtTime = (t) => {
    if (!t) return "—";
    const s = String(t).trim();
    const hmMatch = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    const d = hmMatch
      ? new Date(2000, 0, 1, Number(hmMatch[1]), Number(hmMatch[2]), Number(hmMatch[3] || 0))
      : new Date(s);
    if (Number.isNaN(d.getTime())) return s;
    return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
  };

  const exportCsv = () => {
    downloadCsv(
      `overtime-records-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { label: "Date", value: (l) => String(l.shift_date || l.ot_date || "").slice(0, 10) },
        { label: "Record Batch", key: "record_batch" },
        { label: "Production Line", key: "production_line" },
        { label: "Product Name", value: (l) => l.product_name || l.product_sku || "" },
        { label: "Batch Number", key: "batch_number" },
        { label: "Staff Count", key: "staff_count" },
        {
          label: "Staff Names",
          value: (l) => (Array.isArray(l.staff_names) && l.staff_names.length ? l.staff_names.join(", ") : l.staff_name || ""),
        },
        { label: "Start Time", value: (l) => l.start_time || "" },
        { label: "End Time", value: (l) => l.end_time || "" },
        { label: "OT Hrs", value: (l) => Number(l.ot_duration_hours || 0).toFixed(2) },
        { label: "OT Man-Hrs", value: (l) => Number(l._manHours ?? (l.ot_duration_hours || 0) * (l.staff_count || 0)).toFixed(2) },
        { label: "OT Rate (RM)", key: "hourly_ot_rate" },
        {
          label: "OT Spend (RM)",
          value: (l) => Number(l._spend ?? (l._manHours ?? (l.ot_duration_hours || 0) * (l.staff_count || 0)) * (l.hourly_ot_rate || 12)).toFixed(2),
        },
      ],
      logs
    );
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 w-full space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h2 className="text-xl font-bold text-[#0F294A]">Overtime Record</h2>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <Select value={batchFilter || "all"} onValueChange={(v) => setBatchFilter(v === "all" ? "" : v)}>
            <SelectTrigger className="w-full sm:w-44 min-h-[44px] sm:min-h-[40px] bg-white">
              <SelectValue placeholder="All Batches" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Batches</SelectItem>
              <SelectItem value="current">New Records</SelectItem>
              <SelectItem value="legacy">Legacy Records</SelectItem>
            </SelectContent>
          </Select>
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
        </div>
      </div>

      {logs.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 sm:p-10 text-center">
          <p className="text-slate-500 text-sm">No overtime records.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-sky-50 flex items-center justify-center shrink-0">
                  <Timer className="w-5 h-5 text-sky-600" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-slate-500 font-medium uppercase tracking-wide">OT Man-Hours</p>
                  <p className="text-xl sm:text-2xl font-bold text-slate-800 tabular-nums">{totalOTHours.toFixed(1)} hrs</p>
                </div>
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-amber-50 flex items-center justify-center shrink-0">
                  <DollarSign className="w-5 h-5 text-amber-600" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-slate-500 font-medium uppercase tracking-wide">OT Spend</p>
                  <p className="text-xl sm:text-2xl font-bold text-slate-800 tabular-nums">RM {totalOTSpend.toFixed(2)}</p>
                </div>
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-violet-50 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5 text-violet-600" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-slate-500 font-medium uppercase tracking-wide">OT Sessions</p>
                  <p className="text-xl sm:text-2xl font-bold text-slate-800 tabular-nums">{totalSessions}</p>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden min-w-0">
              <div className="px-4 py-3 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-700">Daily OT Summary</h3>
              </div>
              <TableScrollBox maxHeightClass="max-h-72">
                <table className="w-full text-sm whitespace-nowrap">
                  <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                    <tr className="text-slate-500 text-left">
                      <th className="px-3 sm:px-4 py-2.5 font-medium">Date</th>
                      <th className="px-3 sm:px-4 py-2.5 font-medium text-right">Sess.</th>
                      <th className="px-3 sm:px-4 py-2.5 font-medium text-right">Staff</th>
                      <th className="px-3 sm:px-4 py-2.5 font-medium text-right">OT Hrs</th>
                      <th className="px-3 sm:px-4 py-2.5 font-medium text-right">Man-Hrs</th>
                      <th className="px-3 sm:px-4 py-2.5 font-medium text-right">Spend</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dailySummary.map((d) => {
                      const isMax = d.spend === maxDaySpend && maxDaySpend > 0;
                      return (
                        <tr
                          key={d.key}
                          onClick={() => setSelectedDateKey(d.key)}
                          className={`cursor-pointer transition-colors ${isMax ? "bg-red-50 hover:bg-red-100/70" : "hover:bg-sky-50/70"}`}
                        >
                          <td className="px-3 sm:px-4 py-2.5 text-[#1D4ED8] font-medium underline-offset-2 hover:underline">
                            {format(d.day, "dd/MM/yyyy")}
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 text-right text-slate-700 tabular-nums">{d.count}</td>
                          <td className="px-3 sm:px-4 py-2.5 text-right text-slate-700 tabular-nums">{d.manpower}</td>
                          <td className="px-3 sm:px-4 py-2.5 text-right text-amber-700 font-medium tabular-nums">{d.hours.toFixed(1)}</td>
                          <td className="px-3 sm:px-4 py-2.5 text-right text-sky-700 font-medium tabular-nums">{d.manHours.toFixed(1)}</td>
                          <td className={`px-3 sm:px-4 py-2.5 text-right font-medium tabular-nums ${isMax ? "text-red-600" : "text-amber-600"}`}>
                            RM {d.spend.toFixed(0)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableScrollBox>
            </div>
            <div className="lg:col-span-3 bg-white rounded-xl border border-slate-200 p-4 min-w-0">
              <h3 className="text-sm font-semibold text-slate-700 mb-2">OT Spend Trend</h3>
              <div className="h-60 sm:h-64 w-full min-w-0">
                <OTSpendTrendChart data={dailySummary} />
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 min-w-0">
            <h3 className="text-sm font-semibold text-slate-700 mb-2">OT Spend by Line</h3>
            <div className="h-60 sm:h-64 w-full min-w-0">
              <OTSpendByLineChart data={lineSummary} />
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 min-w-0">
            <h3 className="text-sm font-semibold text-slate-700 mb-2">Workforce Efficiency Quadrant</h3>
            <div className="h-72 sm:h-80 lg:h-96 w-full min-w-0">
              <WorkforceQuadrantChart data={dailySummary} />
            </div>
          </div>
        </>
      )}

      {/* Daily OT Records Popup */}
      <Dialog open={!!selectedDay} onOpenChange={(open) => !open && setSelectedDateKey(null)}>
        <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] sm:max-w-5xl max-h-[85dvh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="text-[#0F294A] flex flex-wrap items-center gap-2 sm:gap-3">
              <span>{selectedDay ? format(selectedDay.day, "dd/MM/yyyy") : ""}</span>
              {selectedDay && (
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs font-medium">
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                    {selectedDay.count} {selectedDay.count === 1 ? "session" : "sessions"}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-700 tabular-nums">
                    {selectedDay.manHours.toFixed(1)} man-hrs
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 tabular-nums">
                    RM {selectedDay.spend.toFixed(2)}
                  </span>
                </div>
              )}
            </DialogTitle>
          </DialogHeader>
          {selectedDay && (
            <div className="flex-1 min-h-0 min-w-0 border border-slate-200 rounded-lg overflow-hidden">
              <TableScrollBox maxHeightClass="max-h-[60dvh]">
                <table className="w-full text-sm whitespace-nowrap">
                  <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                    <tr className="text-slate-500 text-left">
                      <th className="px-3 py-2.5 font-medium">Batch</th>
                      <th className="px-3 py-2.5 font-medium">Line</th>
                      <th className="px-3 py-2.5 font-medium">Product</th>
                      <th className="px-3 py-2.5 font-medium text-right">Staff</th>
                      <th className="px-3 py-2.5 font-medium">Names</th>
                      <th className="px-3 py-2.5 font-medium">Start</th>
                      <th className="px-3 py-2.5 font-medium">End</th>
                      <th className="px-3 py-2.5 font-medium text-right">OT Hrs</th>
                      <th className="px-3 py-2.5 font-medium text-right">Man-Hrs</th>
                      <th className="px-3 py-2.5 font-medium text-right">Spend</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedDay.items.map((l) => {
                      const otHrs = l.ot_duration_hours || 0;
                      const otManHrs = l._manHours ?? otHrs * (l.staff_count || 0);
                      const otSpend = l._spend ?? otManHrs * (l.hourly_ot_rate || 12);
                      const names = Array.isArray(l.staff_names) && l.staff_names.length ? l.staff_names.join(", ") : l.staff_name || "—";
                      return (
                        <tr key={l.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5"><BatchBadge value={l.record_batch} /></td>
                          <td className="px-3 py-2.5 text-slate-700">{l.production_line?.split(" - ")[0] || "—"}</td>
                          <td className="px-3 py-2.5 text-slate-700 max-w-[200px] truncate">{l.product_name || "—"}</td>
                          <td className="px-3 py-2.5 text-right text-slate-700 tabular-nums">{l.staff_count || 0}</td>
                          <td className="px-3 py-2.5 text-slate-600 max-w-[180px] truncate" title={names}>{names}</td>
                          <td className="px-3 py-2.5 text-slate-600">{fmtTime(l.start_time)}</td>
                          <td className="px-3 py-2.5 text-slate-600">{fmtTime(l.end_time)}</td>
                          <td className="px-3 py-2.5 text-right text-amber-600 font-medium tabular-nums">{otHrs.toFixed(2)}</td>
                          <td className="px-3 py-2.5 text-right text-slate-700 tabular-nums">{otManHrs.toFixed(1)}</td>
                          <td className="px-3 py-2.5 text-right text-amber-600 font-medium tabular-nums">RM {otSpend.toFixed(2)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableScrollBox>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <DailyPackagingImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        defaultEntity="OTLog"
        onImported={() => loadLogs(true)}
      />
    </div>
  );
}
