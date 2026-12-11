import React, { useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle, CheckCircle2, Plus, Play, Settings } from "lucide-react";
import GenerateOrderDialog from "@/components/production/GenerateOrderDialog";
import ProductionSettingsDialog from "@/components/production/ProductionSettingsDialog";
import OrderDetailDialog from "@/components/production/OrderDetailDialog";
import useProductionData from "@/hooks/useProductionData";
import { fmtDay } from "@/lib/labels";
import {
  ORDER_STATUSES, buildRisks, canEditProductionSettings, canPlanOrders, canRunOrders, fmtDateTime, fmtQty, liveOrders,
  localDateStr, logProductionAudit,
} from "@/lib/production";
import { inputClass, selectClass, primaryButton, subtleButton, panelClass, labelClass } from "@/components/planning/styles";
import { TableScrollBox } from "@/components/ui/TableScrollBox";
import { num } from "@/lib/planning";

const STATUS_STYLES = {
  Planned: "bg-[#EBF3FF] text-[#1D4ED8] border-[#BFD7FF]",
  "In Progress": "bg-amber-50 text-amber-700 border-amber-300",
  Completed: "bg-emerald-50 text-emerald-700 border-emerald-300",
  Cancelled: "bg-[#3a4560]/20 text-[#64748B] border-[#3a4560]",
};

export default function ProductionOrders() {
  const { user } = useAuth();
  const { toast } = useToast();
  const { orders, products, machines, packagingItems, receipts, settings, loading, reload } = useProductionData();
  const [dateFilter, setDateFilter] = useState("");
  const [machineFilter, setMachineFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [generateOpen, setGenerateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [detailId, setDetailId] = useState(null);
  const [busyId, setBusyId] = useState("");

  const active = liveOrders(orders);

  const rows = useMemo(() => active
    .filter((o) => !dateFilter || localDateStr(o.planned_start) === dateFilter)
    .filter((o) => machineFilter === "all" || o.machine === machineFilter)
    .filter((o) => statusFilter === "all" || o.status === statusFilter)
    .sort((a, b) => new Date(b.planned_start).getTime() - new Date(a.planned_start).getTime()), [active, dateFilter, machineFilter, statusFilter]);

  const counting = (status) => active.filter((o) => o.status === status).length;

  // Stock risk per order, computed once for the visible rows.
  const riskById = useMemo(() => {
    const map = {};
    rows.forEach((o) => {
      const product = products.find((p) => p.id === o.product_id) || null;
      const risk = buildRisks({ order: o, product, packagingItems, receipts });
      map[o.id] = { materials: risk.materialsShort.length, packaging: risk.packagingShort.length };
    });
    return map;
  }, [rows, products, packagingItems, receipts]);
  const detail = active.find((o) => o.id === detailId) || null;

  const quickRun = async (order, finish) => {
    setBusyId(order.id);
    try {
      const now = new Date().toISOString();
      await base44.entities.ProductionOrder.update(order.id, finish
        ? {
            status: "Completed",
            actual_start: order.actual_start || now,
            actual_end: now,
            produced_cartons: Number(order.produced_cartons) > 0 ? Number(order.produced_cartons) : Number(order.quantity_cartons) || 0,
          }
        : { status: "In Progress", actual_start: order.actual_start || now });
      await logProductionAudit({
        user,
        action: finish ? "Completed" : "Started",
        recordId: order.id,
        details: `${order.order_number} ${finish ? "finished" : "started"} on ${order.machine}`,
      });
      toast({ title: finish ? "Order finished" : "Order started", description: `${order.order_number} · ${order.product_name}` });
      await reload();
    } catch (e) {
      toast({ title: "Could not update the order", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusyId("");
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[#0F294A] text-lg font-semibold">Production Orders</h2>
          <p className="text-[#64748B] text-sm mt-1">Orders built from Product Master, scheduled onto Machine (Tank) from Master Data.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEditProductionSettings(user) && (
            <Button variant="outline" onClick={() => setSettingsOpen(true)} className={subtleButton}>
              <Settings className="w-4 h-4 mr-1.5" /> Settings
            </Button>
          )}
          {canPlanOrders(user) && (
            <Button onClick={() => setGenerateOpen(true)} className={primaryButton}>
              <Plus className="w-4 h-4 mr-1.5" /> Generate Order
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        {["Planned", "In Progress", "Completed"].map((s) => (
          <span key={s} className={`px-2.5 py-1 rounded-full border ${STATUS_STYLES[s]}`}>{counting(s)} {s.toLowerCase()}</span>
        ))}
      </div>

      <div className={`${panelClass} p-3`}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className={labelClass}>Planned date</label>
            <Input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className={inputClass} />
          </div>
          <div className="space-y-1">
            <label className={labelClass}>Machine (Tank)</label>
            <Select value={machineFilter} onValueChange={setMachineFilter}>
              <SelectTrigger className={selectClass}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All machines / tanks</SelectItem>
                {machines.map((m) => <SelectItem key={m.id} value={m.name}>{m.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <label className={labelClass}>Status</label>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className={selectClass}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {ORDER_STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
        </div>
      ) : (
        <div className={`${panelClass} overflow-hidden`}>
          <TableScrollBox>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[10px] uppercase tracking-widest text-[#64748B] border-b border-[#E2E8F0]">
                <th className="text-left font-semibold px-3 py-2">Order</th>
                <th className="text-left font-semibold px-3 py-2">Product</th>
                <th className="text-right font-semibold px-3 py-2">Cartons</th>
                <th className="text-right font-semibold px-3 py-2">Batches</th>
                <th className="text-left font-semibold px-3 py-2">Batch #</th>
                <th className="text-left font-semibold px-3 py-2">Machine (Tank)</th>
                <th className="text-left font-semibold px-3 py-2">Planned</th>
                <th className="text-left font-semibold px-3 py-2">Status</th>
                <th className="text-left font-semibold px-3 py-2">Stock</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-3 py-8 text-center text-[#64748B]">
                    {active.length === 0 ? "No orders yet. Generate the first one." : "No orders match these filters."}
                  </td>
                </tr>
              ) : (
                rows.map((o) => {
                  const materialShort = riskById[o.id]?.materials || 0;
                  const packagingShort = riskById[o.id]?.packaging || 0;
                  return (
                    <tr key={o.id} className="border-b border-[#E2E8F0] hover:bg-[#F1F5F9] cursor-pointer" onClick={() => setDetailId(o.id)}>
                      <td className="px-3 py-2 text-[#0F294A] font-semibold whitespace-nowrap">
                        <span className="block">{o.order_number}</span>
                        {o.priority && (
                          <span className={`inline-block mt-0.5 text-[10px] font-semibold px-1.5 py-0.2 rounded-full ${
                            o.priority === "Critical" || o.priority === "Urgent"
                              ? "bg-rose-50 text-rose-700"
                              : o.priority === "High"
                                ? "bg-amber-50 text-amber-700"
                                : o.priority === "Medium"
                                  ? "bg-blue-50 text-blue-700"
                                  : "bg-slate-100 text-slate-600"
                          }`}>
                            {o.priority}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 max-w-[220px]">
                        <span className="block text-[#0F294A] font-semibold text-xs truncate">{o.product_code || "—"}</span>
                        <span className="block text-[#64748B] text-[11px] truncate">{o.product_name}</span>
                      </td>
                      <td className="px-3 py-2 text-right text-[#64748B]">
                        {fmtQty(o.quantity_cartons)}
                        {num(o.produced_cartons) > 0 && (
                          <span className="block text-[10px] text-emerald-700">{fmtQty(o.produced_cartons)} produced</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right text-[#64748B]">{o.batches || 1}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {(o.batch_codes || []).length > 0 ? (
                          <div className="flex flex-wrap gap-1 max-w-[180px]">
                            {o.batch_codes.map((code) => (
                              <span
                                key={code}
                                className="text-[11px] px-1.5 py-0.5 rounded bg-[#EBF3FF] text-[#1D4ED8] border border-[#BFD7FF] font-mono font-medium"
                              >
                                {code}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-[#64748B]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-[#64748B] max-w-[200px] truncate">{o.machine || "—"}</td>
                      <td className="px-3 py-2 text-[#64748B] whitespace-nowrap text-xs">
                        {fmtDateTime(o.planned_start)}<br />to {fmtDateTime(o.planned_end)}
                        {o.due_date && (
                          <span className="block text-[10px] text-[#1D4ED8]">Delivery: {fmtDay(o.due_date)}</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${STATUS_STYLES[o.status] || STATUS_STYLES.Planned}`}>{o.status}</span>
                      </td>
                      <td className="px-3 py-2">
                        {(materialShort > 0 || packagingShort > 0) ? (
                          <span className="inline-flex items-center gap-1 text-[10px] text-rose-600">
                            <AlertTriangle className="w-3 h-3" />
                            {[materialShort ? `${materialShort} mat` : "", packagingShort ? `${packagingShort} pkg` : ""].filter(Boolean).join(" · ")}
                          </span>
                        ) : <span className="text-[10px] text-[#64748B]">ok</span>}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {canRunOrders(user) && o.status === "Planned" && (
                          <Button size="sm" variant="ghost" disabled={busyId === o.id} onClick={() => quickRun(o, false)} className="text-[#1D4ED8] hover:bg-[#EBF3FF]">
                            <Play className="w-3.5 h-3.5 mr-1" /> Start
                          </Button>
                        )}
                        {canRunOrders(user) && o.status === "In Progress" && (
                          <Button size="sm" variant="ghost" disabled={busyId === o.id} onClick={() => quickRun(o, true)} className="text-emerald-700 hover:bg-emerald-50">
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Finish
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          </TableScrollBox>
        </div>
      )}

      <p className="text-xs text-[#64748B]">{rows.length} of {active.length} order(s)</p>

      <GenerateOrderDialog
        open={generateOpen}
        onClose={() => setGenerateOpen(false)}
        onSaved={reload}
        products={products.filter((p) => p.active !== false && !p.hidden)}
        machines={machines}
        orders={orders}
        settings={settings}
        user={user}
      />

      <ProductionSettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        user={user}
        onSaved={reload}
      />

      {detail && (
        <OrderDetailDialog
          order={detail}
          products={products}
          orders={orders}
          settings={settings}
          packagingItems={packagingItems}
          receipts={receipts}
          user={user}
          onClose={() => setDetailId(null)}
          onChanged={reload}
        />
      )}
    </div>
  );
}