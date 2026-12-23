import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Download, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { panelClass, inputClass, selectClass, subtleButton, labelClass } from "@/components/planning/styles";
import { TableScrollBox } from "@/components/ui/TableScrollBox";
import { invalidateOrdersCache, loadOrders } from "@/lib/production";
import { loadProducts } from "@/lib/planning";
import { fmtDay } from "@/lib/labels";
import { downloadCsv } from "@/lib/warehouse";
import {
  computeResidualProductLoss,
  fmtKg,
  fmtPct,
  invalidateYieldLossCache,
  loadOperationLogs,
  loadShiftEntries,
} from "@/lib/yieldLoss";

const fmtCtn = (v) =>
  v == null
    ? "—"
    : Number(v).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

const fmtSignedKg = (v) => {
  if (v == null) return "—";
  const n = Number(v);
  return `${n > 0 ? "+" : ""}${fmtKg(n)}`;
};

const STATUS_BADGE = {
  Matched: "text-emerald-700 border-emerald-300 bg-emerald-50",
  "Pending packaging": "text-amber-700 border-amber-300 bg-amber-50",
  Unscheduled: "text-[#64748B] border-[#E2E8F0] bg-[#F8FAFC]",
};

// Auto-calculated Residual Product Loss (product retained in tanks, pipes, and equipment):
// compares Planned Output (cartons) from Production Schedule vs Actual Quantity Produced
// (cartons) from Daily Packaging Data matched by the same Batch Number.
export default function ResidualLossTab() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("Matched");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const load = async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
      invalidateOrdersCache();
      invalidateYieldLossCache();
    } else {
      setLoading(true);
    }
    try {
      const [orders, shiftLogs, operationLogs, products] = await Promise.all([
        loadOrders({ force: isRefresh, throwOnError: true }),
        loadShiftEntries({ force: isRefresh, throwOnError: true }),
        loadOperationLogs({ force: isRefresh, throwOnError: true }),
        loadProducts(),
      ]);
      setRows(computeResidualProductLoss({ orders, shiftLogs, operationLogs, products }));
    } catch (e) {
      toast.error(e?.message || "Could not load residual product loss.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter === "Matched" && r.match_status !== "Matched") return false;
      if (statusFilter === "Scheduled" && r.match_status === "Unscheduled") return false;
      if (statusFilter === "Pending packaging" && r.match_status !== "Pending packaging") return false;
      if (statusFilter === "Unscheduled" && r.match_status !== "Unscheduled") return false;
      if (fromDate && r.date && r.date < fromDate) return false;
      if (toDate && r.date && r.date > toDate) return false;
      if (q) {
        const hay = [
          r.batch_number,
          r.product_code,
          r.display_name,
          r.product_name,
          ...(r.order_numbers || []),
          r.machine,
          ...(r.packaging_lines || []),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, search, statusFilter, fromDate, toDate]);

  const summary = useMemo(() => {
    const matched = filtered.filter((r) => r.match_status === "Matched");
    const plannedCartons = matched.reduce((s, r) => s + r.planned_cartons, 0);
    const actualCartons = matched.reduce((s, r) => s + r.actual_cartons, 0);
    const lossCartons = matched.reduce((s, r) => s + (r.residual_loss_cartons || 0), 0);
    const lossKg = matched.reduce((s, r) => s + (r.residual_loss_kg || 0), 0);
    const lossPct = plannedCartons > 0 ? (lossCartons / plannedCartons) * 100 : 0;
    return {
      matchedCount: matched.length,
      pendingCount: rows.filter((r) => r.match_status === "Pending packaging").length,
      plannedCartons: Math.round(plannedCartons * 100) / 100,
      actualCartons: Math.round(actualCartons * 100) / 100,
      lossCartons: Math.round(lossCartons * 100) / 100,
      lossKg: Math.round(lossKg * 100) / 100,
      lossPct: Math.round(lossPct * 10) / 10,
    };
  }, [filtered, rows]);

  const exportCsv = () => {
    downloadCsv(
      `residual-product-loss-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { label: "Batch Number", key: "batch_number" },
        { label: "Order(s)", key: "orders" },
        { label: "Date", key: "date" },
        { label: "Item Code", key: "product_code" },
        { label: "Product Name", key: "display_name" },
        { label: "Carton Description", key: "product_name" },
        { label: "Tank / Line", key: "line" },
        { label: "Planned Output (Cartons)", key: "planned_cartons" },
        { label: "Actual Produced (Cartons)", key: "actual_cartons" },
        { label: "Actual Produced (Pcs)", key: "actual_pcs" },
        { label: "Residual Loss (Cartons)", key: "residual_loss_cartons" },
        { label: "Residual Loss (kg)", key: "residual_loss_kg" },
        { label: "Residual Loss %", key: "residual_loss_pct" },
        { label: "Status", key: "match_status" },
      ],
      filtered.map((r) => ({
        batch_number: r.batch_number,
        orders: (r.order_numbers || []).join("; "),
        date: r.date,
        product_code: r.product_code,
        display_name: r.display_name,
        product_name: r.product_name,
        line: [r.machine, ...(r.packaging_lines || [])].filter(Boolean).join(" / "),
        planned_cartons: r.planned_cartons || "",
        actual_cartons: r.actual_cartons || "",
        actual_pcs: r.actual_pcs || "",
        residual_loss_cartons: r.residual_loss_cartons ?? "",
        residual_loss_kg: r.residual_loss_kg ?? "",
        residual_loss_pct: r.residual_loss_pct != null ? `${r.residual_loss_pct}%` : "",
        match_status: r.match_status,
      }))
    );
  };

  if (loading) {
    return (
      <div className={`${panelClass} p-8 text-center text-sm text-[#64748B]`}>
        Calculating residual product loss…
      </div>
    );
  }

  return (
    <div className="space-y-4">

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className={`${panelClass} p-3.5 sm:p-4`}>
          <p className={labelClass}>Matched batches</p>
          <p className="text-xl font-bold text-[#0F294A] mt-0.5">{summary.matchedCount}</p>
        </div>
        <div className={`${panelClass} p-3.5 sm:p-4`}>
          <p className={labelClass}>Planned output</p>
          <p className="text-xl font-bold text-[#0F294A] mt-0.5">{fmtCtn(summary.plannedCartons)} ctn</p>
        </div>
        <div className={`${panelClass} p-3.5 sm:p-4`}>
          <p className={labelClass}>Actual produced</p>
          <p className="text-xl font-bold text-emerald-700 mt-0.5">{fmtCtn(summary.actualCartons)} ctn</p>
        </div>
        <div className={`${panelClass} p-3.5 sm:p-4`}>
          <p className={labelClass}>Residual loss (ctns)</p>
          <p className={`text-xl font-bold mt-0.5 ${summary.lossCartons < 0 ? "text-rose-600" : "text-emerald-700"}`}>
            {summary.lossCartons > 0 ? "+" : ""}{fmtCtn(summary.lossCartons)} ctn
          </p>
        </div>
        <div className={`${panelClass} p-3.5 sm:p-4 sm:col-span-2 lg:col-span-1`}>
          <p className={labelClass}>Residual loss %</p>
          <p className={`text-xl font-bold mt-0.5 ${summary.lossPct < -2 ? "text-rose-600" : summary.lossPct < 0 ? "text-amber-700" : "text-emerald-700"}`}>
            {summary.lossPct > 0 ? "+" : ""}{fmtPct(summary.lossPct)}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className={`${panelClass} p-3.5 sm:p-4 grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end gap-3`}>
        <div className="sm:col-span-2 lg:flex-1 lg:min-w-[200px]">
          <label className={labelClass}>Search</label>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Batch #, order #, product, line..."
            className={`${inputClass} mt-1.5 w-full`}
          />
        </div>
        <div className="w-full lg:w-44">
          <label className={labelClass}>Match status</label>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className={`${selectClass} mt-1.5 w-full`}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="Matched">Matched only</SelectItem>
              <SelectItem value="Scheduled">All scheduled</SelectItem>
              <SelectItem value="Pending packaging">Pending packaging</SelectItem>
              <SelectItem value="Unscheduled">Unscheduled</SelectItem>
              <SelectItem value="all">All batches</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="w-full lg:w-auto">
          <label className={labelClass}>From</label>
          <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={`${inputClass} mt-1.5 w-full`} />
        </div>
        <div className="w-full lg:w-auto">
          <label className={labelClass}>To</label>
          <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={`${inputClass} mt-1.5 w-full`} />
        </div>
        <div className="flex flex-col sm:flex-row gap-2 sm:col-span-2 lg:ml-auto">
          <Button variant="outline" onClick={() => load(true)} disabled={refreshing} className={`${subtleButton} w-full sm:w-auto`}>
            <RefreshCw className={`w-4 h-4 mr-1.5 ${refreshing ? "animate-spin" : ""}`} /> Refresh
          </Button>
          <Button variant="outline" onClick={exportCsv} className={`${subtleButton} w-full sm:w-auto`}>
            <Download className="w-4 h-4 mr-1.5" /> Export CSV
          </Button>
        </div>
      </div>

      {/* Table */}
      <div className={`${panelClass} overflow-hidden`}>
        <TableScrollBox>
        <table className="w-full min-w-[920px] text-sm">
          <thead>
            <tr className="text-[#64748B] text-[11px] uppercase tracking-wider border-b border-[#E2E8F0] whitespace-nowrap">
              <th className="px-3 py-2.5 text-left font-semibold">Batch #</th>
              <th className="px-3 py-2.5 text-left font-semibold">Order / Date</th>
              <th className="px-3 py-2.5 text-left font-semibold">Product</th>
              <th className="px-3 py-2.5 text-left font-semibold">Tank / Line</th>
              <th className="px-3 py-2.5 text-right font-semibold">Planned (ctn)</th>
              <th className="px-3 py-2.5 text-right font-semibold">Actual (ctn)</th>
              <th className="px-3 py-2.5 text-right font-semibold">Loss (ctn)</th>
              <th className="px-3 py-2.5 text-right font-semibold">Loss (kg)</th>
              <th className="px-3 py-2.5 text-right font-semibold">Loss %</th>
              <th className="px-3 py-2.5 text-left font-semibold">Status</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-3 py-8 text-center text-[#64748B]">
                  {rows.length === 0
                    ? "No batches found yet. Schedule an order and log packaging with the same batch #."
                    : "No batches match these filters."}
                </td>
              </tr>
            ) : (
              filtered.map((r) => {
                const isLoss = r.residual_loss_cartons != null && r.residual_loss_cartons < 0;
                const isSurplus = r.residual_loss_cartons != null && r.residual_loss_cartons > 0;
                return (
                  <tr key={r.batch_number} className="border-t border-[#E2E8F0] hover:bg-[#F8FAFC]">
                    <td className="px-3 py-2 font-mono font-semibold text-[#1D4ED8] whitespace-nowrap">
                      {r.batch_number}
                    </td>
                    <td className="px-3 py-2 text-xs text-[#64748B] whitespace-nowrap">
                      <div className="text-[#0F294A] font-medium">
                        {r.order_numbers?.length ? r.order_numbers.join(", ") : "—"}
                      </div>
                      <div>{r.date ? fmtDay(r.date) : "—"}</div>
                    </td>
                    <td className="px-3 py-2 max-w-[240px]">
                      <div className="text-[#0F294A] font-medium truncate" title={r.display_name || r.product_name}>
                        {r.display_name || r.product_name || "—"}
                      </div>
                      {r.product_code && (
                        <div className="text-[11px] font-mono text-[#64748B] truncate">{r.product_code}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-[#64748B]">
                      <div>{r.machine || "—"}</div>
                      {r.packaging_lines?.length > 0 && (
                        <div className="text-[10px] text-[#94A3B8]">{r.packaging_lines.join(", ")}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[#0F294A] whitespace-nowrap">
                      {r.planned_cartons > 0 ? fmtCtn(r.planned_cartons) : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[#334155] whitespace-nowrap">
                      {r.log_count > 0 ? (
                        <>
                          <div>{fmtCtn(r.actual_cartons)}</div>
                          <div className="text-[10px] text-[#64748B]">
                            {r.actual_pcs.toLocaleString("en-US")} pcs{r.log_count > 1 ? ` · ${r.log_count} logs` : ""}
                          </div>
                        </>
                      ) : "—"}
                    </td>
                    <td className={`px-3 py-2.5 text-right font-mono font-semibold whitespace-nowrap ${
                      isLoss ? "text-rose-600" : isSurplus ? "text-emerald-700" : "text-[#64748B]"
                    }`}>
                      {r.residual_loss_cartons != null
                        ? `${r.residual_loss_cartons > 0 ? "+" : ""}${fmtCtn(r.residual_loss_cartons)}`
                        : "—"}
                    </td>
                    <td className={`px-3 py-2.5 text-right font-mono text-xs font-medium whitespace-nowrap ${
                      r.residual_loss_kg != null && r.residual_loss_kg < 0
                        ? "text-rose-600"
                        : r.residual_loss_kg != null && r.residual_loss_kg > 0
                          ? "text-emerald-700"
                          : "text-[#64748B]"
                    }`}>
                      {r.residual_loss_kg != null ? fmtSignedKg(r.residual_loss_kg) : "—"}
                    </td>
                    <td className={`px-3 py-2.5 text-right font-semibold whitespace-nowrap ${
                      r.residual_loss_pct != null && r.residual_loss_pct < -2
                        ? "text-rose-600"
                        : r.residual_loss_pct != null && r.residual_loss_pct < 0
                          ? "text-amber-700"
                          : "text-emerald-700"
                    }`}>
                      {r.residual_loss_pct != null ? `${r.residual_loss_pct > 0 ? "+" : ""}${r.residual_loss_pct}%` : "—"}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${STATUS_BADGE[r.match_status] || ""}`}>
                        {r.match_status}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        </TableScrollBox>
      </div>
    </div>
  );
}
