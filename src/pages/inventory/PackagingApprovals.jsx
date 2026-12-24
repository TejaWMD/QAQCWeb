import React, { useCallback, useEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CheckCircle2, XCircle, ShieldAlert } from "lucide-react";
import { canApproveStock, decideApproval, fmtQty } from "@/lib/packaging";
import { fmtDateTime } from "@/lib/production";

const STATUS_STYLES = {
  Pending: "bg-amber-50 text-amber-700 border-amber-300",
  Approved: "bg-emerald-50 text-emerald-700 border-emerald-300",
  Rejected: "bg-rose-600/15 text-rose-600 border-rose-300",
};

export default function PackagingApprovals({ embedded = false, onChanged } = {}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [rows, setRows] = useState([]);
  const [comments, setComments] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = useCallback(async (silent = false) => {
    try {
      const page = await base44.entities.PackagingApproval.filter({}, { sort: "-created_date", limit: 200, throwOnError: true });
      if (mountedRef.current) setRows(page.items || []);
    } catch (e) {
      if (mountedRef.current && !silent) {
        toast({ title: "Could not load approvals", description: e?.message || "Please try again.", variant: "destructive" });
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
    let timer = null;
    const debouncedLoad = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        load(true);
      }, 300);
    };
    const unsub = base44.entities.PackagingApproval.subscribe?.(debouncedLoad);
    return () => {
      if (timer) clearTimeout(timer);
      if (typeof unsub === "function") unsub();
    };
  }, [load]);

  const decide = async (approval, decision) => {
    const comment = comments[approval.id] || "";
    if (decision === "Rejected" && !comment.trim()) {
      toast({ title: "Comment required", description: "Add a comment explaining the rejection.", variant: "destructive" });
      return;
    }
    setBusyId(approval.id);
    try {
      await decideApproval({ approval, decision, comment, user });
      toast({ title: `Request ${decision.toLowerCase()}`, description: `${approval.item_code} updated.` });
      await load();
      onChanged?.();
    } catch (e) {
      toast({ title: "Could not save the decision", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusyId("");
    }
  };

  const canDecide = canApproveStock(user);
  const pending = rows.filter((r) => r.status === "Pending");
  const decided = rows.filter((r) => r.status !== "Pending");

  const renderCard = (a, isPending) => (
    <div key={a.id} className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[#0F294A] text-sm font-semibold break-words">{a.item_code} · {a.item_name}</p>
          <p className="text-xs text-[#64748B] mt-0.5">{a.approval_type}</p>
        </div>
        <span className={`shrink-0 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${STATUS_STYLES[a.status] || ""}`}>{a.status}</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wider text-[#64748B]">System</p>
          <p className="text-[#64748B] mt-0.5">{fmtQty(a.system_qty)} {a.unit}</p>
        </div>
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wider text-[#64748B]">{a.approval_type === "Stock Adjustment" ? "Counted" : "Issue qty"}</p>
          <p className="text-[#0F294A] font-medium mt-0.5">{fmtQty(a.requested_qty)} {a.unit}</p>
        </div>
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wider text-[#64748B]">Difference</p>
          <p className={`mt-0.5 ${Number(a.difference) === 0 ? "text-[#64748B]" : "text-amber-700 font-medium"}`}>
            {Number(a.difference) > 0 ? "+" : ""}{fmtQty(a.difference)}
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wider text-[#64748B]">Batch</p>
          <p className="text-[#64748B] mt-0.5 truncate">{a.batch_number || "—"}</p>
        </div>
      </div>

      {a.reason && <p className="text-xs text-[#64748B]">Reason: {a.reason}</p>}
      {a.production_order && <p className="text-xs text-[#64748B]">Order: {a.production_order}{a.production_line ? ` · ${a.production_line}` : ""}</p>}

      <p className="text-xs text-[#64748B]">
        {a.requested_by || "—"} · {fmtDateTime(a.requested_date || a.created_date)}
        {a.decided_by ? ` · ${a.status} by ${a.decided_by}` : ""}
      </p>
      {a.decision_comment && <p className="text-xs text-[#64748B]">Comment: {a.decision_comment}</p>}

      {isPending && canDecide && (
        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <Input
            value={comments[a.id] || ""}
            onChange={(e) => setComments((c) => ({ ...c, [a.id]: e.target.value }))}
            placeholder="Comment (required to reject)"
            className="w-full min-h-[44px] sm:min-h-[40px] bg-[#F6F8FC] border-[#E2E8F0] text-[#0F294A]"
          />
          <div className="grid grid-cols-2 sm:flex gap-2 shrink-0">
            <Button onClick={() => decide(a, "Approved")} disabled={busyId === a.id} className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto bg-emerald-500 hover:bg-[#00e08a] text-[#0F294A] font-semibold">
              <CheckCircle2 className="w-4 h-4 mr-1.5" /> Approve
            </Button>
            <Button onClick={() => decide(a, "Rejected")} disabled={busyId === a.id} variant="outline" className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto border-rose-300 bg-transparent text-rose-600 hover:bg-rose-600/10">
              <XCircle className="w-4 h-4 mr-1.5" /> Reject
            </Button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className={embedded ? "space-y-4 sm:space-y-5" : "min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5"}>
      {!embedded && (
        <h2 className="text-[#0F294A] text-xl sm:text-2xl font-bold tracking-tight">Stock Approvals</h2>
      )}

      {!canDecide && (
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 flex items-center gap-2.5">
          <ShieldAlert className="w-4 h-4 text-[#1D4ED8] shrink-0" />
          <p className="text-xs text-[#64748B]">Supervisor or Admin required to approve or reject.</p>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
        </div>
      ) : (
        <>
          <div className="space-y-3">
            <h3 className="text-xs uppercase tracking-wider text-[#64748B] font-semibold">Pending ({pending.length})</h3>
            {pending.length === 0 ? (
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 text-center text-sm text-[#64748B]">No pending approvals.</div>
            ) : (
              pending.map((a) => renderCard(a, true))
            )}
          </div>

          {decided.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-xs uppercase tracking-wider text-[#64748B] font-semibold">Recent decisions</h3>
              {decided.slice(0, 20).map((a) => renderCard(a, false))}
            </div>
          )}
        </>
      )}
    </div>
  );
}