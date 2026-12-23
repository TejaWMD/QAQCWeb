import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { actingUserName, canChangeRecord, isManagerRole } from "@/lib/permissions";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import EvidenceUpload from "@/components/factoryops/EvidenceUpload";
import StatusBadge from "@/components/factoryops/StatusBadge";
import { PlayCircle, BadgeCheck, Lock } from "lucide-react";
import { fmtDay } from "@/lib/labels";
import { eventStamp } from "@/lib/warehouse";

// Task cell detail dialog from the Task Matrix: a supervisor can only close a
// task by attaching evidence; a manager (admin) then marks it Verified.
export default function TaskCellDialog({ task, onOpenChange, onUpdated }) {
  const { user } = useAuth();
  const [evidence, setEvidence] = useState({ uri: "", name: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEvidence({ uri: task?.evidence_file_uri || "", name: task?.evidence_file_name || "" });
  }, [task?.id, task?.evidence_file_uri, task?.evidence_file_name]);

  if (!task) return null;

  const isManager = isManagerRole(user);
  const canEdit = canChangeRecord(user, task);
  const hasEvidence = !!evidence.uri;
  const me = (user?.full_name || user?.email || "").trim().toLowerCase();
  const isOwner = !!(task.owner && me && task.owner.trim().toLowerCase() === me);

  const audit = async (status, oldStatus) => {
    try {
      await base44.entities.AuditLog.create({
        event_time: new Date().toISOString(),
        event_stamp: eventStamp(),
        user_name: actingUserName(user),
        module: "Supervisor Task Matrix",
        action: status === "Verified" ? "Verified" : "Updated",
        record_id: task.id,
        details: `Task "${task.title}" marked ${status}`,
        old_value: oldStatus,
        new_value: status,
      });
    } catch {
      // An audit write must never block the operation itself.
    }
  };

  const update = async (status) => {
    if (status === "Verified" && isOwner) {
      toast.error("The verifier cannot be the owner of this item.");
      return;
    }
    setBusy(true);
    try {
      const oldStatus = task.status || "";
      await base44.entities.Task.update(task.id, {
        status,
        evidence_file_uri: evidence.uri || "",
        evidence_file_name: evidence.name || "",
      });
      await audit(status, oldStatus);
      onUpdated();
      onOpenChange(false);
    } catch (err) {
      toast.error(err?.message || "Failed to update task. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!task} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[#0F294A]">{task.title}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div><span className="text-[#64748B]">Supervisor:</span> <span className="text-[#334155]">{task.owner || "Unassigned"}</span></div>
            <div><span className="text-[#64748B]">Module:</span> <span className="text-[#334155]">{task.module || "—"}</span></div>
            <div><span className="text-[#64748B]">Due Date:</span> <span className="text-[#334155]">{task.due_date ? fmtDay(task.due_date) : "—"}</span></div>
            <div><span className="text-[#64748B]">Priority:</span> <span className="text-[#334155]">{task.priority || "—"}</span></div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[#64748B] text-xs">Status:</span>
            <StatusBadge status={task.status} />
          </div>
          {task.notes && <p className="text-xs text-[#64748B] bg-white border border-[#E2E8F0] rounded-md p-2.5">{task.notes}</p>}
          <EvidenceUpload value={evidence} onChange={setEvidence} label="Evidence (required to close)" />
          <p className="text-xs text-[#64748B] flex items-start gap-1.5">
            <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#1D4ED8]" />
            Attach evidence to complete; manager verifies.
          </p>
        </div>
        <DialogFooter className="sm:flex-wrap gap-2.5 pt-2">
          {["Open", "Pending"].includes(task.status) && canEdit && (
            <Button disabled={busy} onClick={() => update("In Progress")} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-[#0F294A] hover:bg-[#193B68] text-white font-semibold">
              <PlayCircle className="w-4 h-4 mr-1" /> Start
            </Button>
          )}
          {canEdit && !["Completed", "Verified"].includes(task.status) && (
            <Button disabled={busy || !hasEvidence} onClick={() => update("Completed")} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-amber-600 hover:bg-amber-700 text-white font-semibold">
              <BadgeCheck className="w-4 h-4 mr-1" /> Complete
            </Button>
          )}
          {isManager && (
            <Button
              disabled={busy || !hasEvidence || task.status !== "Completed"}
              onClick={() => update("Verified")}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
            >
              <BadgeCheck className="w-4 h-4 mr-1" /> Verify
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}