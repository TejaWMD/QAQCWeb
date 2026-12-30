import React, { useState, useEffect, useMemo } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Download, Upload } from "lucide-react";
import DailyPackagingImportDialog from "@/components/shiftlog/DailyPackagingImportDialog";
import { downloadCsv } from "@/lib/warehouse";
import { isOvertimeSyncRunning } from "@/services/shiftLogService";
import { groupByDate, formatDateHeader } from "@/lib/logGrouping";
import { wasteComponents } from "@/lib/shiftLogConstants";
import WastageBreakdownChart from "@/components/wastage/WastageBreakdownChart";
import WastageTrendChart from "@/components/wastage/WastageTrendChart";
import { TableScrollBox } from "@/components/ui/TableScrollBox";

const wasteColumns = wasteComponents.map((c) => ({ key: `${c.key}_waste`, label: c.label }));

// Single source of truth for wastage: if component waste breakdown exists, use its sum
// (never double-count rejected_qty/total_waste on top of components). Only legacy / standalone
// OperationLog rows without component breakdown fall back to total_waste.
const compWaste = (log) => wasteColumns.reduce((s, c) => s + (Number(log[c.key]) || 0), 0);
const opOnlyWaste = (log) => {
  const comp = compWaste(log);
  if (comp > 0) return 0;
  return Number(log.total_waste) || Number(log.rejected_qty) || 0;
};
const rowWaste = (log) => compWaste(log) + opOnlyWaste(log);

export default function WastageLogs() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [importOpen, setImportOpen] = useState(false);

  const loadLogs = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [shiftRes, wastageRes] = await Promise.all([
        base44.entities.ShiftLog.filter({}, { sort: "-shift_date", limit: 1000, throwOnError: true }),
        base44.entities.WastageLog.filter({}, { sort: "-date", limit: 1000, throwOnError: true }),
      ]);
      const shiftItems = shiftRes.items || shiftRes || [];
      const wasteItems = wastageRes.items || wastageRes || [];

      const bySession = new Map();
      const merged = [];

      shiftItems.forEach((l) => {
        const hasComp = wasteColumns.some((c) => (Number(l[c.key]) || 0) > 0);
        const hasRej = (Number(l.rejected_qty) || 0) > 0;
        if (!hasComp && !hasRej) return;
        const row = {
          ...l,
          _fromShift: true,
          total_waste: Number(l.rejected_qty) || 0,
        };
        if (l.session_id) bySession.set(l.session_id, row);
        merged.push(row);
      });

      wasteItems.forEach((w) => {
        if (w.session_id && bySession.has(w.session_id)) {
          const existing = bySession.get(w.session_id);
          if (!existing.total_waste && Number(w.total_waste) > 0) {
            existing.total_waste = Number(w.total_waste);
          }
          return;
        }
        const hasComp = wasteColumns.some((c) => (Number(w[c.key]) || 0) > 0);
        const hasTotal = (Number(w.total_waste) || 0) > 0;
        if (!hasComp && !hasTotal) return;
        merged.push({
          ...w,
          shift_date: w.date || (w.created_date || "").slice(0, 10),
        });
      });

      setLogs(merged);
    } catch (err) {
      if (!silent) toast.error(err?.message || "Failed to load wastage logs.");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => { loadLogs(); }, []);

  // Live pipeline: wastage recorded or corrected elsewhere lands here at once (debounced).
  useEffect(() => {
    let timer = null;
    const reload = () => {
      if (isOvertimeSyncRunning()) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (!isOvertimeSyncRunning()) loadLogs(true);
      }, 300);
    };
    const unsubscribes = [
      base44.entities.WastageLog.subscribe(reload),
      base44.entities.ShiftLog.subscribe(reload),
    ];
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribes.forEach((unsubscribe) => { if (typeof unsubscribe === "function") unsubscribe(); });
    };
  }, []);

  const { totalWaste, componentTotals, topWaste, dailyTrend, dateGroups } = useMemo(() => {
    const nextTotalWaste = logs.reduce((sum, log) => sum + rowWaste(log), 0);
    const nextOpWaste = logs.reduce((s, l) => s + opOnlyWaste(l), 0);
    const nextComponentTotals = [
      ...wasteColumns.map((c) => ({
        name: c.label,
        value: logs.reduce((s, log) => s + (log[c.key] || 0), 0),
      })),
      ...(nextOpWaste > 0 ? [{ name: "Rejected / Wasted (operation)", value: nextOpWaste }] : []),
    ];
    const nextTopWaste = [...nextComponentTotals].filter((c) => c.value > 0).sort((a, b) => b.value - a.value)[0];

    const dayMap = new Map();
    logs.forEach((l) => {
      if (!l.shift_date) return;
      const datePart = String(l.shift_date).slice(0, 10);
      const day = new Date(`${datePart}T00:00:00`);
      if (Number.isNaN(day.getTime())) return;
      day.setHours(0, 0, 0, 0);
      const key = day.toISOString();
      const t = rowWaste(l);
      if (!dayMap.has(key)) dayMap.set(key, { day, total: 0 });
      dayMap.get(key).total += t;
    });
    const nextDailyTrend = Array.from(dayMap.values()).sort((a, b) => b.day - a.day);
    const nextDateGroups = groupByDate(logs, "shift_date");
    return {
      totalWaste: nextTotalWaste,
      componentTotals: nextComponentTotals,
      topWaste: nextTopWaste,
      dailyTrend: nextDailyTrend,
      dateGroups: nextDateGroups,
    };
  }, [logs]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" />
      </div>
    );
  }

  const exportCsv = () => {
    downloadCsv(
      `wastage-records-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { label: "Date", value: (l) => String(l.shift_date || l.date || "").slice(0, 10) },
        { label: "Production Line", key: "production_line" },
        { label: "Product Name", key: "product_name" },
        { label: "Batch Number", key: "batch_number" },
        { label: "Product Type", key: "product_type" },
        ...wasteColumns.map((c) => ({ label: c.label, value: (l) => Number(l[c.key]) || 0 })),
        { label: "Rejected (Op)", value: (l) => opOnlyWaste(l) },
        { label: "Total Waste", value: (l) => rowWaste(l) },
      ],
      logs
    );
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 w-full space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-[#0F294A]">Wastage Record</h2>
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
        </div>
      </div>

      {logs.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 sm:p-10 text-center">
          <p className="text-slate-500 text-sm">No wastage recorded yet.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs text-slate-500 font-medium">Total Wastage</p>
              <p className="text-xl sm:text-2xl font-bold text-red-500 mt-0.5 tabular-nums">{totalWaste.toLocaleString()} Pcs</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4 min-w-0">
              <p className="text-xs text-slate-500 font-medium">Top Waste Source</p>
              <p className="text-xl sm:text-2xl font-bold text-amber-600 mt-0.5 truncate" title={topWaste ? `${topWaste.name} (${topWaste.value.toLocaleString()})` : ""}>
                {topWaste ? `${topWaste.name} (${topWaste.value.toLocaleString()})` : "—"}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs text-slate-500 font-medium">Entries</p>
              <p className="text-xl sm:text-2xl font-bold text-slate-800 mt-0.5 tabular-nums">{logs.length}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 min-w-0">
              <h3 className="text-sm font-semibold text-slate-700 mb-2">Wastage by Component</h3>
              <WastageBreakdownChart data={componentTotals} />
            </div>
            <div className="lg:col-span-3 bg-white rounded-xl border border-slate-200 p-4 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2">
                <h3 className="text-sm font-semibold text-slate-700">Daily Wastage Trend</h3>
                <span className="text-xs text-slate-400">Peak in red</span>
              </div>
              <div className="h-60 sm:h-64 w-full min-w-0"><WastageTrendChart data={dailyTrend} /></div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <TableScrollBox>
              <table className="w-full text-sm whitespace-nowrap">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr className="text-slate-500 text-left">
                    <th className="px-3 py-2.5 font-medium">Line</th>
                    <th className="px-3 py-2.5 font-medium">Product</th>
                    <th className="px-3 py-2.5 font-medium">Batch</th>
                    <th className="px-3 py-2.5 font-medium">Type</th>
                    {wasteColumns.map((c) => (
                      <th key={c.key} className="px-3 py-2.5 font-medium text-right">{c.label}</th>
                    ))}
                    <th className="px-3 py-2.5 font-medium text-right">Rejected (Op)</th>
                    <th className="px-3 py-2.5 font-medium text-right">Total</th>
                  </tr>
                </thead>
                {dateGroups.map((group) => (
                  <tbody key={group.date} className="divide-y divide-slate-100">
                    <tr className="bg-slate-100 border-y-2 border-slate-200">
                      <td colSpan={wasteColumns.length + 6} className="px-0 py-0">
                        <div className="flex items-center gap-2.5 px-4 py-2.5 border-l-4 border-sky-500">
                          <span className="font-bold text-slate-800 text-sm">{formatDateHeader(group.date)}</span>
                          <span className="text-xs text-slate-500">({group.items.length})</span>
                        </div>
                      </td>
                    </tr>
                    {group.items.map((log) => {
                      const rowTotal = rowWaste(log);
                      const opRej = opOnlyWaste(log);
                      return (
                        <tr key={log.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 text-slate-600">{log.production_line?.split(" - ")[0] || "—"}</td>
                          <td className="px-3 py-2.5 text-slate-700 max-w-xs truncate">{log.product_name || "—"}</td>
                          <td className="px-3 py-2.5 text-slate-600">{log.batch_number || "—"}</td>
                          <td className="px-3 py-2.5 text-slate-600">{log.product_type || "—"}</td>
                          {wasteColumns.map((c) => (
                            <td key={c.key} className="px-3 py-2.5 text-right text-slate-700 tabular-nums">{log[c.key] ? Number(log[c.key]).toLocaleString() : "—"}</td>
                          ))}
                          <td className="px-3 py-2.5 text-right text-amber-700 tabular-nums">{opRej > 0 ? opRej.toLocaleString() : "—"}</td>
                          <td className="px-3 py-2.5 text-right font-semibold text-red-500 tabular-nums">{rowTotal > 0 ? rowTotal.toLocaleString() : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                ))}
              </table>
            </TableScrollBox>
          </div>
        </>
      )}

      <DailyPackagingImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        defaultEntity="WastageLog"
        onImported={() => loadLogs(true)}
      />
    </div>
  );
}