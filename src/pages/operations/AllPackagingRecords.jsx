import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableScrollBox } from "@/components/ui/TableScrollBox";
import DailyPackagingImportDialog from "@/components/shiftlog/DailyPackagingImportDialog";
import {
  CheckCircle2,
  AlertCircle,
  Download,
  Upload,
  Search,
  Layers,
  Package,
  Trash2,
  Clock,
  Timer,
} from "lucide-react";
import {
  productionLines,
  matchesProductionLineFilter,
  wasteComponents,
} from "@/lib/shiftLogConstants";
import { calculateOTMetrics, timeOfDay } from "@/lib/otCalculations";
import { DEFAULT_EMPLOYEES, calculateNationalityOt, loadEmployees } from "@/lib/employeeList";
import { isOvertimeSyncRunning } from "@/services/shiftLogService";
import { groupByDate, formatDateHeader } from "@/lib/logGrouping";
import { downloadCsv } from "@/lib/warehouse";

const wasteCols = wasteComponents.map((c) => ({ key: `${c.key}_waste`, usedKey: `${c.key}_used`, label: c.label }));

const fmtHHMM = (val) => {
  if (!val) return "";
  const s = String(val).trim();
  if (/^\d{1,2}:\d{2}/.test(s)) return s.slice(0, 5);
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  return s;
};

const fmtYesNo = (v) => (v ? "Yes" : "No");

// Unified view combining ALL recorded parts of Daily Packaging Data
// (Packaging Activity, Work Segments & Yield, Downtime, Overtime, Packaging Material Wastage & Task Checklist).
export default function AllPackagingRecords() {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [lineFilter, setLineFilter] = useState("all");
  const [shiftFilter, setShiftFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const reloadTimerRef = useRef(null);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [shiftRes, opRes, otRes, wasteRes, employees] = await Promise.all([
        base44.entities.ShiftLog.list({ sort: "-shift_date", limit: 1500, throwOnError: true }),
        base44.entities.OperationLog.list({ sort: "-ot_date", limit: 1500, throwOnError: true }),
        base44.entities.OTLog.list({ sort: "-created_date", limit: 1500, throwOnError: true }),
        base44.entities.WastageLog.list({ sort: "-date", limit: 1500, throwOnError: true }),
        loadEmployees().catch(() => DEFAULT_EMPLOYEES),
      ]);

      const shifts = (Array.isArray(shiftRes) ? shiftRes : shiftRes?.items || []).filter((r) => !r?.deleted);
      const ops = (Array.isArray(opRes) ? opRes : opRes?.items || []).filter((r) => !r?.deleted);
      const ots = (Array.isArray(otRes) ? otRes : otRes?.items || []).filter((r) => !r?.deleted);
      const wastes = (Array.isArray(wasteRes) ? wasteRes : wasteRes?.items || []).filter((r) => !r?.deleted);

      const opBySession = new Map();
      const opById = new Map();
      ops.forEach((o) => {
        if (o.id) opById.set(o.id, o);
        if (o.session_id && !opBySession.has(o.session_id)) opBySession.set(o.session_id, o);
      });

      const otBySession = new Map();
      const otByOpId = new Map();
      ots.forEach((ot) => {
        if (ot.session_id && !otBySession.has(ot.session_id)) otBySession.set(ot.session_id, ot);
        if (ot.operation_log_id && !otByOpId.has(ot.operation_log_id)) otByOpId.set(ot.operation_log_id, ot);
      });

      const wasteBySession = new Map();
      const wasteByOpId = new Map();
      wastes.forEach((w) => {
        if (w.session_id && !wasteBySession.has(w.session_id)) wasteBySession.set(w.session_id, w);
        if (w.operation_log_id && !wasteByOpId.has(w.operation_log_id)) wasteByOpId.set(w.operation_log_id, w);
      });

      const normalizeRow = ({ shift = null, op = null, ot = null, waste = null, source = "Shift Log" }) => {
        const shiftDate = String(
          shift?.shift_date || op?.ot_date || ot?.ot_date || waste?.date || shift?.created_date || op?.created_date || ""
        ).slice(0, 10);
        const startHHMM = fmtHHMM(shift?.start_time || (op?.ot_start ? timeOfDay(op.ot_start) : "") || ot?.start_time || (ot?.ot_start ? timeOfDay(ot.ot_start) : ""));
        const endHHMM = fmtHHMM(shift?.end_time || (op?.ot_end ? timeOfDay(op.ot_end) : "") || ot?.end_time || (ot?.ot_end ? timeOfDay(ot.ot_end) : ""));
        const staffNamesRaw =
          (Array.isArray(shift?.staff_names) && shift.staff_names.length ? shift.staff_names.join(", ") : "") ||
          shift?.staff_name ||
          op?.staff_name ||
          ot?.staff_name ||
          "";
        const staffCount = Number(shift?.staff_count ?? op?.staff_count ?? ot?.staff_count) || 0;
        const hourlyRate = Number(shift?.hourly_ot_rate ?? op?.hourly_ot_rate ?? ot?.hourly_ot_rate) || 12;

        const pcsPerCarton = Number(shift?.pcs_per_carton ?? op?.pcs_per_carton ?? ot?.pcs_per_carton) || 0;
        const plannedCartons = Number(shift?.planned_cartons ?? op?.planned_cartons ?? ot?.planned_cartons) || 0;
        const plannedQty = Number(shift?.planned_qty ?? op?.planned_ot_qty ?? ot?.planned_ot_qty) || (plannedCartons * pcsPerCarton);
        const actualOutput = Number(shift?.actual_output ?? op?.actual_good_output ?? ot?.actual_good_output) || 0;
        const breakDuration = Number(shift?.break_duration) || 0;
        const downtimeMin = Number(shift?.downtime_min ?? op?.downtime_min ?? ot?.downtime_min) || 0;
        const downtimeRemarks = shift?.downtime_remarks || op?.ot_objective || "";

        const compValues = {};
        let compWasteSum = 0;
        wasteCols.forEach((c) => {
          const wVal = Number(shift?.[c.key] ?? waste?.[c.key]) || 0;
          const uVal = Number(shift?.[c.usedKey]) || 0;
          compValues[c.key] = wVal;
          compValues[c.usedKey] = uVal;
          compWasteSum += wVal;
        });

        const totalWaste =
          compWasteSum > 0
            ? compWasteSum
            : Number(shift?.rejected_qty ?? waste?.total_waste ?? op?.rejected_wasted_qty ?? ot?.rejected_wasted_qty) || 0;

        const natOt = calculateNationalityOt({
          start: startHHMM,
          end: endHHMM,
          staffNames: staffNamesRaw,
          staffCount,
          employees,
          hourlyRate,
        });
        const storedOtHrs = Number(shift?.ot_duration_hours ?? ot?.ot_duration_hours) || 0;
        const otHours = startHHMM && endHHMM ? natOt.effectiveOtHoursPerStaff : storedOtHrs;
        const otManHours = startHHMM && endHHMM ? natOt.totalOtManHours : otHours * staffCount;
        const otSpend = startHHMM && endHHMM ? natOt.otSpend : otManHours * hourlyRate;

        const opMetrics = calculateOTMetrics({
          ot_date: shiftDate,
          start_time: startHHMM,
          end_time: endHHMM,
          ot_start: op?.ot_start,
          ot_end: op?.ot_end,
          staff_count: staffCount,
          staff_name: staffNamesRaw,
          hourly_ot_rate: hourlyRate,
          planned_ot_qty: plannedQty,
          actual_good_output: actualOutput,
          rejected_wasted_qty: totalWaste,
          downtime_min: downtimeMin,
        });

        const achievePct = plannedQty > 0 ? (actualOutput / plannedQty) * 100 : 0;
        const status = shift?.status || "complete";

        return {
          id: shift?.id || op?.id || ot?.id || waste?.id || `${shiftDate}-${source}-${unified.length}`,
          session_id: shift?.session_id || op?.session_id || ot?.session_id || waste?.session_id || "",
          source,
          shift_date: shiftDate,
          shift_type: shift?.shift_type || ot?.shift_type || "Morning",
          production_line: shift?.production_line || op?.production_line || ot?.production_line || waste?.production_line || "",
          product_name: shift?.product_name || op?.product_name || op?.product_sku || ot?.product_name || waste?.product_name || "",
          product_type: shift?.product_type || op?.product_type || waste?.product_type || "",
          batch_number: shift?.batch_number || op?.batch_number || ot?.batch_number || waste?.batch_number || "",
          task: shift?.task || op?.task || "",
          status,
          staff_count: staffCount,
          staff_name: staffNamesRaw,
          start_time: startHHMM,
          end_time: endHHMM,
          break_duration: breakDuration,
          pcs_per_carton: pcsPerCarton,
          planned_cartons: plannedCartons,
          planned_qty: plannedQty,
          actual_output: actualOutput,
          achieve_pct: achievePct,
          actual_upm: opMetrics.actual_upm,
          downtime_min: downtimeMin,
          downtime_remarks: downtimeRemarks,
          ot_duration_hours: otHours,
          ot_man_hours: otManHours,
          hourly_ot_rate: hourlyRate,
          ot_spend: otSpend,
          total_waste: totalWaste,
          task_filled_packed: Boolean(shift?.task_filled_packed),
          task_capped: Boolean(shift?.task_capped),
          task_label_applied: Boolean(shift?.task_label_applied),
          task_carton_packed: Boolean(shift?.task_carton_packed),
          ...compValues,
        };
      };

      const seenSessions = new Set();
      const seenOpIds = new Set();
      const seenOtIds = new Set();
      const seenWasteIds = new Set();
      const unified = [];

      shifts.forEach((s) => {
        const sid = s.session_id || "";
        const op = sid ? opBySession.get(sid) || null : null;
        const ot = (sid && otBySession.get(sid)) || (op?.id && otByOpId.get(op.id)) || null;
        const waste = (sid && wasteBySession.get(sid)) || (op?.id && wasteByOpId.get(op.id)) || null;
        if (sid) seenSessions.add(sid);
        if (op?.id) seenOpIds.add(op.id);
        if (ot?.id) seenOtIds.add(ot.id);
        if (waste?.id) seenWasteIds.add(waste.id);
        unified.push(normalizeRow({ shift: s, op, ot, waste, source: "Log Entry" }));
      });

      ops.forEach((op) => {
        if (seenOpIds.has(op.id) || (op.session_id && seenSessions.has(op.session_id))) return;
        const sid = op.session_id || "";
        const ot = (sid && otBySession.get(sid)) || otByOpId.get(op.id) || null;
        const waste = (sid && wasteBySession.get(sid)) || wasteByOpId.get(op.id) || null;
        seenOpIds.add(op.id);
        if (sid) seenSessions.add(sid);
        if (ot?.id) seenOtIds.add(ot.id);
        if (waste?.id) seenWasteIds.add(waste.id);
        unified.push(normalizeRow({ op, ot, waste, source: "Operation" }));
      });

      ots.forEach((ot) => {
        if (
          seenOtIds.has(ot.id) ||
          (ot.session_id && seenSessions.has(ot.session_id)) ||
          (ot.operation_log_id && seenOpIds.has(ot.operation_log_id))
        ) return;
        const sid = ot.session_id || "";
        const waste = sid ? wasteBySession.get(sid) || null : null;
        seenOtIds.add(ot.id);
        if (sid) seenSessions.add(sid);
        if (waste?.id) seenWasteIds.add(waste.id);
        unified.push(normalizeRow({ ot, waste, source: "Overtime" }));
      });

      wastes.forEach((w) => {
        if (
          seenWasteIds.has(w.id) ||
          (w.session_id && seenSessions.has(w.session_id)) ||
          (w.operation_log_id && seenOpIds.has(w.operation_log_id))
        ) return;
        seenWasteIds.add(w.id);
        unified.push(normalizeRow({ waste: w, source: "Wastage" }));
      });

      unified.sort((a, b) => (b.shift_date || "").localeCompare(a.shift_date || ""));
      setRecords(unified);
    } catch (err) {
      if (!silent) toast.error(err?.message || "Failed to load all packaging records.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const loadAllRef = useRef(loadAll);
  loadAllRef.current = loadAll;

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const scheduleReload = () => {
      if (isOvertimeSyncRunning()) return;
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
      reloadTimerRef.current = setTimeout(() => loadAllRef.current(true), 450);
    };
    const unsubs = [
      base44.entities.ShiftLog.subscribe(scheduleReload),
      base44.entities.OperationLog.subscribe(scheduleReload),
      base44.entities.OTLog.subscribe(scheduleReload),
      base44.entities.WastageLog.subscribe(scheduleReload),
    ];
    return () => {
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
      unsubs.forEach((u) => { if (typeof u === "function") u(); });
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (lineFilter !== "all" && !matchesProductionLineFilter(r.production_line, lineFilter)) return false;
      if (shiftFilter !== "all" && String(r.shift_type || "").toLowerCase() !== shiftFilter.toLowerCase()) return false;
      if (statusFilter !== "all" && String(r.status || "").toLowerCase() !== statusFilter.toLowerCase()) return false;
      if (dateFrom && r.shift_date && r.shift_date < dateFrom) return false;
      if (dateTo && r.shift_date && r.shift_date > dateTo) return false;
      if (q) {
        const hay = [
          r.production_line,
          r.product_name,
          r.product_type,
          r.batch_number,
          r.staff_name,
          r.task,
          r.downtime_remarks,
          r.source,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, search, lineFilter, shiftFilter, statusFilter, dateFrom, dateTo]);

  const { dateGroups, summary } = useMemo(() => {
    const acc = {
      planned: 0,
      actual: 0,
      waste: 0,
      downtime: 0,
      otManHours: 0,
      otSpend: 0,
    };
    filtered.forEach((r) => {
      acc.planned += r.planned_qty || 0;
      acc.actual += r.actual_output || 0;
      acc.waste += r.total_waste || 0;
      acc.downtime += r.downtime_min || 0;
      acc.otManHours += r.ot_man_hours || 0;
      acc.otSpend += r.ot_spend || 0;
    });
    return {
      dateGroups: groupByDate(filtered, "shift_date"),
      summary: {
        ...acc,
        achievePct: acc.planned > 0 ? (acc.actual / acc.planned) * 100 : 0,
      },
    };
  }, [filtered]);

  const exportCsv = () => {
    downloadCsv(
      `daily-packaging-all-records-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { label: "Date", key: "shift_date" },
        { label: "Shift", key: "shift_type" },
        { label: "Source", key: "source" },
        { label: "Packaging Line", key: "production_line" },
        { label: "Product Name", key: "product_name" },
        { label: "Product Type", key: "product_type" },
        { label: "Batch Number", key: "batch_number" },
        { label: "Task", key: "task" },
        { label: "Status", key: "status" },
        { label: "Staff Count", key: "staff_count" },
        { label: "Staff Names", key: "staff_name" },
        { label: "Start Time", key: "start_time" },
        { label: "End Time", key: "end_time" },
        { label: "Break (hrs)", key: "break_duration" },
        { label: "Pcs / Carton", key: "pcs_per_carton" },
        { label: "Planned Cartons", key: "planned_cartons" },
        { label: "Planned Qty (pcs)", key: "planned_qty" },
        { label: "Actual Output (pcs)", key: "actual_output" },
        { label: "Achieve %", value: (r) => `${r.achieve_pct.toFixed(1)}%` },
        { label: "Actual UPM", value: (r) => r.actual_upm.toFixed(2) },
        { label: "Downtime (min)", key: "downtime_min" },
        { label: "Downtime Remarks", key: "downtime_remarks" },
        { label: "OT Hrs", value: (r) => Number(r.ot_duration_hours || 0).toFixed(2) },
        { label: "OT Man-Hrs", value: (r) => Number(r.ot_man_hours || 0).toFixed(2) },
        { label: "OT Rate (RM)", key: "hourly_ot_rate" },
        { label: "OT Spend (RM)", value: (r) => Number(r.ot_spend || 0).toFixed(2) },
        ...wasteCols.map((c) => ({ label: `${c.label} Waste`, key: c.key })),
        { label: "Total Waste", key: "total_waste" },
        { label: "Filled & Packed", value: (r) => fmtYesNo(r.task_filled_packed) },
        { label: "Capped", value: (r) => fmtYesNo(r.task_capped) },
        { label: "Label Applied", value: (r) => fmtYesNo(r.task_label_applied) },
        { label: "Carton Packed", value: (r) => fmtYesNo(r.task_carton_packed) },
      ],
      filtered
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5 w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-[#0F294A] flex items-center gap-2">
            <Layers className="w-5 h-5 text-[#0F294A] shrink-0" />
            All Recorded Parts
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Combined view of Packaging Activity, Yield, Downtime, Overtime, Material Wastage &amp; Task Checklist.
          </p>
        </div>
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
            disabled={filtered.length === 0}
            className="flex-1 sm:flex-none bg-white border-slate-200 text-[#0F294A] hover:bg-slate-50 min-h-[44px] sm:min-h-[40px]"
          >
            <Download className="w-4 h-4 mr-1.5" /> Export CSV
          </Button>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4">
          <p className="text-xs text-slate-500 font-medium flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-sky-600" /> Total Records
          </p>
          <p className="text-xl font-bold text-[#0F294A] mt-0.5 tabular-nums">{filtered.length.toLocaleString()}</p>
          <p className="text-[11px] text-slate-400">Achieve: {summary.achievePct.toFixed(1)}%</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4">
          <p className="text-xs text-slate-500 font-medium flex items-center gap-1.5">
            <Package className="w-3.5 h-3.5 text-emerald-600" /> Actual Output
          </p>
          <p className="text-xl font-bold text-emerald-700 mt-0.5 tabular-nums">{summary.actual.toLocaleString()}</p>
          <p className="text-[11px] text-slate-400">Planned: {summary.planned.toLocaleString()} pcs</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4">
          <p className="text-xs text-slate-500 font-medium flex items-center gap-1.5">
            <Trash2 className="w-3.5 h-3.5 text-rose-500" /> Total Wastage
          </p>
          <p className="text-xl font-bold text-rose-600 mt-0.5 tabular-nums">{summary.waste.toLocaleString()} pcs</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4">
          <p className="text-xs text-slate-500 font-medium flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-amber-600" /> Total Downtime
          </p>
          <p className="text-xl font-bold text-amber-700 mt-0.5 tabular-nums">{summary.downtime.toLocaleString()} min</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4 col-span-2 lg:col-span-1">
          <p className="text-xs text-slate-500 font-medium flex items-center gap-1.5">
            <Timer className="w-3.5 h-3.5 text-violet-600" /> Total OT Spend
          </p>
          <p className="text-xl font-bold text-[#0F294A] mt-0.5 tabular-nums">
            RM {summary.otSpend.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="text-[11px] text-slate-400">{summary.otManHours.toFixed(1)} man-hrs</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5">
        <div className="relative w-full sm:flex-1 sm:min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search product, batch #, line, staff..."
            className="pl-9 bg-white"
          />
        </div>
        <Select value={lineFilter} onValueChange={setLineFilter}>
          <SelectTrigger className="w-full sm:w-48 bg-white"><SelectValue placeholder="All Lines" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Lines</SelectItem>
            {productionLines.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={shiftFilter} onValueChange={setShiftFilter}>
          <SelectTrigger className="w-full sm:w-36 bg-white"><SelectValue placeholder="All Shifts" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Shifts</SelectItem>
            <SelectItem value="Morning">Morning</SelectItem>
            <SelectItem value="Night">Night</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-36 bg-white"><SelectValue placeholder="All Statuses" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="complete">Complete</SelectItem>
            <SelectItem value="incomplete">Incomplete</SelectItem>
          </SelectContent>
        </Select>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
          <Input type="date" aria-label="From date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="w-full sm:w-36 bg-white" />
          <span className="text-slate-400 text-xs hidden sm:inline">to</span>
          <Input type="date" aria-label="To date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="w-full sm:w-36 bg-white" />
        </div>
        {(search || lineFilter !== "all" || shiftFilter !== "all" || statusFilter !== "all" || dateFrom || dateTo) && (
          <Button
            variant="ghost"
            onClick={() => {
              setSearch("");
              setLineFilter("all");
              setShiftFilter("all");
              setStatusFilter("all");
              setDateFrom("");
              setDateTo("");
            }}
            className="text-slate-500 min-h-[44px] sm:min-h-[40px] w-full sm:w-auto"
          >
            Clear
          </Button>
        )}
      </div>

      {/* Unified All-Parts Table */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 sm:p-12 text-center">
          <p className="text-sm text-slate-500">
            {records.length === 0 ? "No packaging records recorded yet." : "No records match the current filters."}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <TableScrollBox maxHeightClass="max-h-[min(68vh,620px)]">
            <table className="w-full text-sm whitespace-nowrap">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr className="text-slate-500 text-left text-xs">
                  <th className="px-3 py-3 font-semibold sticky left-0 top-0 z-30 bg-slate-50 border-r border-slate-200">Product</th>
                  <th className="px-3 py-3 font-semibold sticky top-0 z-20 bg-slate-50">Shift</th>
                  <th className="px-3 py-3 font-semibold sticky top-0 z-20 bg-slate-50">Line</th>
                  <th className="px-3 py-3 font-semibold sticky top-0 z-20 bg-slate-50">Batch #</th>
                  <th className="px-3 py-3 font-semibold sticky top-0 z-20 bg-slate-50">Type</th>
                  <th className="px-3 py-3 font-semibold sticky top-0 z-20 bg-slate-50">Status</th>
                  <th className="px-3 py-3 font-semibold text-right sticky top-0 z-20 bg-slate-50">Staff</th>
                  <th className="px-3 py-3 font-semibold sticky top-0 z-20 bg-slate-50">Staff Names</th>
                  <th className="px-3 py-3 font-semibold sticky top-0 z-20 bg-slate-50">Start</th>
                  <th className="px-3 py-3 font-semibold sticky top-0 z-20 bg-slate-50">End</th>
                  <th className="px-3 py-3 font-semibold text-right sticky top-0 z-20 bg-slate-50">Break (h)</th>
                  <th className="px-3 py-3 font-semibold text-right sticky top-0 z-20 bg-slate-50">Pcs/Ctn</th>
                  <th className="px-3 py-3 font-semibold text-right sticky top-0 z-20 bg-slate-50">Planned Ctn</th>
                  <th className="px-3 py-3 font-semibold text-right sticky top-0 z-20 bg-slate-50">Planned (pcs)</th>
                  <th className="px-3 py-3 font-semibold text-right sticky top-0 z-20 bg-slate-50">Actual (pcs)</th>
                  <th className="px-3 py-3 font-semibold text-right sticky top-0 z-20 bg-slate-50">Achieve %</th>
                  <th className="px-3 py-3 font-semibold text-right sticky top-0 z-20 bg-slate-50">UPM</th>
                  <th className="px-3 py-3 font-semibold text-right sticky top-0 z-20 bg-slate-50">Downtime (m)</th>
                  <th className="px-3 py-3 font-semibold sticky top-0 z-20 bg-slate-50">Downtime Remarks</th>
                  <th className="px-3 py-3 font-semibold text-right sticky top-0 z-20 bg-slate-50">OT Hrs</th>
                  <th className="px-3 py-3 font-semibold text-right sticky top-0 z-20 bg-slate-50">OT Man-Hrs</th>
                  <th className="px-3 py-3 font-semibold text-right sticky top-0 z-20 bg-slate-50">OT Spend</th>
                  {wasteCols.map((c) => (
                    <th key={c.key} className="px-3 py-3 font-semibold text-right sticky top-0 z-20 bg-slate-50">
                      {c.label}
                    </th>
                  ))}
                  <th className="px-3 py-3 font-semibold text-right sticky top-0 z-20 bg-slate-50">Total Waste</th>
                  <th className="px-3 py-3 font-semibold sticky top-0 z-20 bg-slate-50">Checklist</th>
                </tr>
              </thead>
              {dateGroups.map((group) => (
                <tbody key={group.date} className="divide-y divide-slate-100">
                  <tr className="bg-slate-100 border-y-2 border-slate-200">
                    <td colSpan={wasteCols.length + 24} className="px-0 py-0">
                      <div className="flex items-center gap-3 px-4 py-2.5 border-l-4 border-sky-500">
                        <span className="font-bold text-slate-800 text-sm">{formatDateHeader(group.date)}</span>
                        <span className="text-xs text-slate-500">
                          ({group.items.length} {group.items.length === 1 ? "record" : "records"})
                        </span>
                      </div>
                    </td>
                  </tr>
                  {group.items.map((r) => {
                    const isComplete = r.status === "complete";
                    const checklistTags = [
                      r.task_filled_packed ? "Filled" : null,
                      r.task_capped ? "Capped" : null,
                      r.task_label_applied ? "Labeled" : null,
                      r.task_carton_packed ? "Cartoned" : null,
                    ].filter(Boolean);
                    return (
                      <tr key={r.id} className="group hover:bg-slate-50">
                        <td
                          className="px-3 py-2.5 font-medium text-[#0F294A] max-w-[180px] sm:max-w-[240px] truncate sticky left-0 z-10 bg-white group-hover:bg-slate-50 border-r border-slate-200"
                          title={r.product_name || ""}
                        >
                          {r.product_name || "—"}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">{r.shift_type || "—"}</td>
                        <td className="px-3 py-2.5 text-slate-700">{r.production_line || "—"}</td>
                        <td className="px-3 py-2.5 font-mono text-xs text-[#1D4ED8] font-semibold">{r.batch_number || "—"}</td>
                        <td className="px-3 py-2.5 text-slate-600">{r.product_type || "—"}</td>
                        <td className="px-3 py-2.5">
                          <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full ${isComplete ? "text-green-700 bg-green-50" : "text-amber-700 bg-amber-50"}`}>
                            {isComplete ? <CheckCircle2 className="w-3 h-3" /> : <AlertCircle className="w-3 h-3" />}
                            {isComplete ? "Complete" : "Incomplete"}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-700 tabular-nums">{r.staff_count || 0}</td>
                        <td className="px-3 py-2.5 text-slate-600 max-w-[180px] truncate" title={r.staff_name || ""}>{r.staff_name || "—"}</td>
                        <td className="px-3 py-2.5 text-slate-600 tabular-nums">{r.start_time || "—"}</td>
                        <td className="px-3 py-2.5 text-slate-600 tabular-nums">{r.end_time || "—"}</td>
                        <td className="px-3 py-2.5 text-right text-slate-600 tabular-nums">{r.break_duration || 0}</td>
                        <td className="px-3 py-2.5 text-right text-slate-700 tabular-nums">{r.pcs_per_carton ? r.pcs_per_carton.toLocaleString() : "—"}</td>
                        <td className="px-3 py-2.5 text-right text-slate-700 tabular-nums">{r.planned_cartons ? r.planned_cartons.toLocaleString() : "—"}</td>
                        <td className="px-3 py-2.5 text-right text-slate-700 tabular-nums">{r.planned_qty ? r.planned_qty.toLocaleString() : "—"}</td>
                        <td className="px-3 py-2.5 text-right font-semibold text-[#0F294A] tabular-nums">{r.actual_output.toLocaleString()}</td>
                        <td className={`px-3 py-2.5 text-right font-medium tabular-nums ${r.achieve_pct >= 90 ? "text-green-600" : "text-red-500"}`}>
                          {r.planned_qty > 0 ? `${r.achieve_pct.toFixed(1)}%` : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-slate-700 tabular-nums">{r.actual_upm > 0 ? r.actual_upm.toFixed(2) : "—"}</td>
                        <td className="px-3 py-2.5 text-right text-amber-700 tabular-nums">{r.downtime_min || 0}</td>
                        <td className="px-3 py-2.5 text-slate-500 max-w-[200px] truncate" title={r.downtime_remarks || ""}>{r.downtime_remarks || "—"}</td>
                        <td className="px-3 py-2.5 text-right text-amber-700 tabular-nums">{r.ot_duration_hours > 0 ? r.ot_duration_hours.toFixed(2) : "—"}</td>
                        <td className="px-3 py-2.5 text-right text-slate-700 tabular-nums">{r.ot_man_hours > 0 ? r.ot_man_hours.toFixed(1) : "—"}</td>
                        <td className="px-3 py-2.5 text-right text-amber-700 font-medium tabular-nums">
                          {r.ot_spend > 0 ? `RM ${r.ot_spend.toFixed(2)}` : "—"}
                        </td>
                        {wasteCols.map((c) => (
                          <td key={c.key} className="px-3 py-2.5 text-right text-slate-700 tabular-nums">
                            {r[c.key] ? Number(r[c.key]).toLocaleString() : "—"}
                          </td>
                        ))}
                        <td className="px-3 py-2.5 text-right font-semibold text-rose-600 tabular-nums">
                          {r.total_waste > 0 ? r.total_waste.toLocaleString() : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-600">
                          {checklistTags.length > 0 ? checklistTags.join(", ") : "—"}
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

      <DailyPackagingImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        defaultEntity="ShiftLog"
        onImported={() => loadAll(true)}
      />
    </div>
  );
}
