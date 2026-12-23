import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { RotateCcw, ShieldAlert } from "lucide-react";
import useProductionData from "@/hooks/useProductionData";
import { isEffectiveAdmin } from "@/lib/permissions";
import { canRestoreOrders, fmtDateTime, fmtQty, invalidateOrdersCache, logProductionAudit } from "@/lib/production";
import { subtleButton, panelClass } from "@/components/planning/styles";

// Deleted orders are kept here so an Admin can restore one.
export default function RecentlyDeletedOrders() {
  const { user } = useAuth();
  const { toast } = useToast();
  const { orders, loading, reload } = useProductionData({ includeDeleted: true });
  const [busyId, setBusyId] = useState("");

  const deleted = orders
    .filter((o) => o.deleted)
    .sort((a, b) => new Date(b.deleted_date || 0).getTime() - new Date(a.deleted_date || 0).getTime());

  const restore = async (order) => {
    setBusyId(order.id);
    try {
      await base44.entities.ProductionOrder.update(order.id, { deleted: false, deleted_by: "", deleted_date: null });
      invalidateOrdersCache();
      await logProductionAudit({ user, action: "Restored", recordId: order.id, details: `${order.order_number} restored from Recently Deleted` });
      toast({ title: "Order restored", description: `${order.order_number} · ${order.product_name}` });
      await reload();
    } catch (e) {
      toast({ title: "Could not restore the order", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusyId("");
    }
  };

  if (!isEffectiveAdmin(user)) {
    return (
      <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6">
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3.5 flex items-center gap-2.5">
          <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
          <p className="text-sm text-[#64748B]">Admin access required to restore deleted orders.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h2 className="text-[#0F294A] text-lg sm:text-xl font-semibold">Recently Deleted Orders</h2>
        <span className="text-xs text-[#64748B] font-medium">{deleted.length} deleted</span>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
        </div>
      ) : (
        <div className={`${panelClass} overflow-hidden`}>
          <Table>
            <TableHeader>
              <TableRow className="border-[#E2E8F0] hover:bg-transparent bg-[#F8FAFC]">
                <TableHead className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">Order</TableHead>
                <TableHead className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold min-w-[160px]">Product</TableHead>
                <TableHead className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold text-right">Cartons</TableHead>
                <TableHead className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">Machine</TableHead>
                <TableHead className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">Planned</TableHead>
                <TableHead className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">Deleted</TableHead>
                <TableHead className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {deleted.length === 0 ? (
                <TableRow className="border-[#E2E8F0]">
                  <TableCell colSpan={7} className="py-8 text-center text-[#64748B]">No deleted orders.</TableCell>
                </TableRow>
              ) : (
                deleted.map((o) => (
                  <TableRow key={o.id} className="border-[#E2E8F0] hover:bg-[#F1F5F9]">
                    <TableCell className="text-[#0F294A] font-semibold whitespace-nowrap">{o.order_number}</TableCell>
                    <TableCell className="text-[#64748B] max-w-[260px] truncate">{o.product_name}</TableCell>
                    <TableCell className="text-right text-[#64748B] whitespace-nowrap">{fmtQty(o.quantity_cartons)}</TableCell>
                    <TableCell className="text-[#64748B] max-w-[180px] truncate whitespace-nowrap">{o.machine || "—"}</TableCell>
                    <TableCell className="text-[#64748B] text-xs whitespace-nowrap">{fmtDateTime(o.planned_start)}</TableCell>
                    <TableCell className="text-[#64748B] text-xs whitespace-nowrap">
                      {o.deleted_by || "—"}
                      {o.deleted_date ? <span className="block">{fmtDateTime(o.deleted_date)}</span> : null}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {canRestoreOrders(user) && (
                        <Button size="sm" variant="outline" onClick={() => restore(o)} disabled={busyId === o.id} className={`${subtleButton} min-h-[38px]`}>
                          <RotateCcw className="w-3.5 h-3.5 mr-1" /> Restore
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}