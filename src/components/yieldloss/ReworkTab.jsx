import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Check, Plus, X } from "lucide-react";
import ReworkDialog from "@/components/yieldloss/ReworkDialog";
import { TableScrollBox } from "@/components/ui/TableScrollBox";
import { panelClass, primaryButton } from "@/components/planning/styles";
import { actingUserName } from "@/lib/permissions";
import { loadProducts } from "@/lib/planning";
import { loadBatchRecords, fmtDay } from "@/lib/labels";
import { canApproveRework, canEnterYieldLoss, fmtKg, loadReworks, logYieldAudit } from "@/lib/yieldLoss";

export default function ReworkTab({ settings }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [data, setData] = useState({ reworks: [], records: [], products: [] });
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState("");

  const load = async () => {
    try {
      const [reworks, records, products] = await Promise.all([
        loadReworks({ throwOnError: true }),
        loadBatchRecords({ throwOnError: true }),
        loadProducts(),
      ]);
      setData({ reworks, records, products });
    } catch (e) {
      toast({ variant: "destructive", title: "Could not load rework records", description: e?.message || "Please try again." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    let timer = null;
    const debouncedLoad = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        load();
      }, 350);
    };
    const unsubscribe = base44.entities.ReworkRecord.subscribe(debouncedLoad);
    return () => {
      if (timer) clearTimeout(timer);
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, []);

  const decide = async (record, decision) => {
    if (busyId) return;
    setBusyId(record.id);
    try {
      await base44.entities.ReworkRecord.update(record.id, {
        qa_clearance: decision,
        qa_approved_by: actingUserName(user),
        qa_approved_date: new Date().toISOString(),
        status: "Closed",
      });
      await logYieldAudit({
        user,
        action: decision === "Cleared" ? "Verified" : "Updated",
        recordId: record.id,
        details: `Rework ${record.rework_lot_id} disposition ${decision.toLowerCase()} by QA (${record.disposition}${record.reused_batch ? ` → ${record.reused_batch}` : ""})`,
        oldValue: record.qa_clearance || "Pending",
        newValue: decision,
      });
      toast({ title: `Rework ${decision.toLowerCase()}`, description: record.rework_lot_id });
      await load();
    } catch (e) {
      toast({ variant: "destructive", title: "Decision failed", description: e?.message || "Could not update rework decision." });
    } finally {
      setBusyId("");
    }
  };

  if (loading) return <div className={`${panelClass} p-8 text-center text-sm text-[#64748B]`}>Loading rework records…</div>;

  const rows = data.reworks;
  const totalKg = rows.reduce((sum, r) => sum + (r.quantity_kg || 0), 0);
  const pendingQa = rows.filter((r) => r.qa_clearance === "Pending").length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#64748B]">
          <span>{rows.length} record{rows.length === 1 ? "" : "s"} · {fmtKg(totalKg)} total</span>
          {pendingQa > 0 && <span className="text-amber-700 font-semibold">{pendingQa} awaiting QA</span>}
          <span>max {settings.max_rework_pct}%</span>
        </div>
        {canEnterYieldLoss(user) && (
          <Button onClick={() => setOpen(true)} className={`${primaryButton} w-full sm:w-auto`}><Plus className="w-4 h-4 mr-1" /> New rework</Button>
        )}
      </div>

      {rows.length === 0 ? (
        <div className={`${panelClass} p-8 text-center`}>
          <p className="text-sm text-[#64748B]">No rework recorded yet.</p>
          <p className="text-xs text-[#64748B] mt-1">Each rework gets a lot ID for batch traceability.</p>
        </div>
      ) : (
        <div className={`${panelClass} overflow-hidden`}>
          <TableScrollBox>
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="text-[#64748B] text-[11px] uppercase tracking-wider border-b border-[#E2E8F0] whitespace-nowrap">
                <th className="px-3 py-2.5 text-left font-semibold">Rework lot</th>
                <th className="px-3 py-2.5 text-left font-semibold">Date</th>
                <th className="px-3 py-2.5 text-left font-semibold">Source batch</th>
                <th className="px-3 py-2.5 text-right font-semibold">Qty kg</th>
                <th className="px-3 py-2.5 text-right font-semibold">Rework %</th>
                <th className="px-3 py-2.5 text-left font-semibold">Reason</th>
                <th className="px-3 py-2.5 text-left font-semibold">Disposition</th>
                <th className="px-3 py-2.5 text-left font-semibold">QA</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-[#E2E8F0]">
                  <td className="px-3 py-2.5 text-[#1D4ED8] font-semibold whitespace-nowrap">{r.rework_lot_id}</td>
                  <td className="px-3 py-2.5 text-[#0F294A] whitespace-nowrap">{fmtDay(r.rework_date)}</td>
                  <td className="px-3 py-2.5 text-[#64748B] whitespace-nowrap">
                    {r.source_batch ? (
                      <Link to={`/traceability?batch=${encodeURIComponent(r.source_batch)}`} className="font-mono text-[#1D4ED8] hover:underline">
                        {r.source_batch}
                      </Link>
                    ) : "—"}
                    <span className="block text-[10px] text-[#64748B]">{r.product_name}</span>
                  </td>
                  <td className="px-3 py-2.5 text-right text-[#334155] whitespace-nowrap">{fmtKg(r.quantity_kg)}</td>
                  <td className={`px-3 py-2.5 text-right font-semibold whitespace-nowrap ${r.exceeds_max ? "text-rose-600" : "text-[#64748B]"}`}>{r.rework_pct ?? 0}%</td>
                  <td className="px-3 py-2.5 text-[#64748B]">{r.reason}</td>
                  <td className="px-3 py-2.5 text-[#64748B]">
                    {r.disposition}
                    {r.reused_batch && (
                      <Link to={`/traceability?batch=${encodeURIComponent(r.reused_batch)}`} className="block text-[10px] text-[#1D4ED8] hover:underline whitespace-nowrap">
                        → {r.reused_batch}{r.reused_qty_kg ? ` (${fmtKg(r.reused_qty_kg)})` : ""}
                      </Link>
                    )}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                      r.qa_clearance === "Cleared"
                        ? "text-emerald-700 border-emerald-300 bg-emerald-50"
                        : r.qa_clearance === "Rejected"
                          ? "text-rose-600 border-rose-300 bg-rose-600/10"
                          : "text-amber-700 border-amber-300 bg-amber-50"
                    }`}>{r.qa_clearance || "Pending"}</span>
                    {(r.allergen_concern || r.halal_concern) && (
                      <span className="flex items-center gap-1 text-[10px] text-amber-700 mt-1">
                        <AlertTriangle className="w-3 h-3" />
                        {[r.allergen_concern ? "allergen" : null, r.halal_concern ? "halal" : null].filter(Boolean).join(" + ")}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    {canApproveRework(user) && r.qa_clearance === "Pending" && (
                      <div className="inline-flex items-center gap-1.5">
                        <Button size="sm" variant="outline" disabled={busyId === r.id} onClick={() => decide(r, "Cleared")} title="Clear rework" className="min-h-[36px] min-w-[36px] border-emerald-300 bg-transparent text-emerald-700 hover:bg-emerald-50">
                          <Check className="w-4 h-4" />
                        </Button>
                        <Button size="sm" variant="outline" disabled={busyId === r.id} onClick={() => decide(r, "Rejected")} title="Reject rework" className="min-h-[36px] min-w-[36px] border-rose-300 bg-transparent text-rose-600 hover:bg-rose-600/10">
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </TableScrollBox>
        </div>
      )}


      <ReworkDialog
        open={open}
        onClose={() => setOpen(false)}
        settings={settings}
        records={data.records}
        products={data.products}
        reworks={data.reworks}
        onSaved={load}
      />
    </div>
  );
}