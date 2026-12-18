import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { actingUserName, canChangeRecord } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Pencil, Plus, Trash2 } from "lucide-react";
import AddRecordDialog from "@/components/factoryops/AddRecordDialog";
import StatusBadge from "@/components/factoryops/StatusBadge";
import { logSystemAction } from "@/lib/historyLog";
import { deleteEntityWithCleanup } from "@/lib/deleteIntegrity";
import { eventStamp, todayStr } from "@/lib/warehouse";

// Only CAPA has verification_date and verified_by; HACCPCheck has verified_by only.
function verificationFieldsPatch(entity, nextStatus, prevStatus, user, nowIso) {
  const supportsVerifiedBy = entity === "CAPA" || entity === "HACCPCheck";
  const supportsVerificationDate = entity === "CAPA";
  if (nextStatus === "Verified") {
    return {
      ...(supportsVerifiedBy ? { verified_by: actingUserName(user) } : {}),
      ...(supportsVerificationDate ? { verification_date: nowIso } : {}),
    };
  }
  if (prevStatus === "Verified") {
    return {
      ...(supportsVerifiedBy ? { verified_by: "" } : {}),
      ...(supportsVerificationDate ? { verification_date: null } : {}),
    };
  }
  return {};
}

// Generic records table for the FactoryOps modules: lists one entity,
// supports adding records, editing records, inline status changes (recording
// status_updated_at date & time), deletion, and AuditLog tracking.
export default function RecordsTable({
  entity,
  title,
  subtitle,
  columns,
  fields = [],
  statuses,
  guard,
  markOverdue,
  onAfterCreate,
  onAfterChange,
  addLabel,
  filterRows,
  canAdd = true,
  canEdit = true,
  canDelete = true,
}) {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [statusFilter, setStatusFilter] = useState(() => {
    const fromUrl = searchParams.get("status");
    return statuses && statuses.includes(fromUrl) ? fromUrl : "all";
  });

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await base44.entities[entity].list({ sort: "-created_date", limit: 1000, throwOnError: true });
      setRecords(Array.isArray(data) ? data : []);
      if (markOverdue) {
        const today = todayStr();
        const ids = (Array.isArray(data) ? data : [])
          .filter((r) => markOverdue(r, today) && !["Overdue", "Completed", "Verified"].includes(r.status))
          .map((r) => r.id);
        if (ids.length > 0) {
          const idSet = new Set(ids);
          for (let i = 0; i < ids.length; i += 150) {
            await base44.entities[entity].updateMany({ id: { $in: ids.slice(i, i + 150) } }, { $set: { status: "Overdue" } });
          }
          setRecords((prev) => prev.map((r) => (idSet.has(r.id) ? { ...r, status: "Overdue" } : r)));
          await logSystemAction({
            module: title,
            action: "Updated",
            entity,
            recordId: ids.join(", "),
            details: `System flagged ${ids.length} ${ids.length === 1 ? "record" : "records"} Overdue — the due date has passed`,
            oldValue: "Open",
            newValue: "Overdue",
            changes: [`Status: Open → Overdue (${ids.length} ${ids.length === 1 ? "record" : "records"})`],
          });
        }
      }
    } catch (err) {
      if (!silent) toast.error(err?.message || `Failed to load ${title || "records"}.`);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => { load(); }, [entity]);

  useEffect(() => {
    let timer = null;
    const debouncedLoad = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => load(true), 300);
    };
    const unsubscribe = base44.entities[entity].subscribe(debouncedLoad);
    return () => {
      if (timer) clearTimeout(timer);
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [entity]);

  const audit = async (action, recordId, details, oldValue = "", newValue = "") => {
    try {
      await base44.entities.AuditLog.create({
        event_time: new Date().toISOString(),
        event_stamp: eventStamp(),
        user_name: actingUserName(user),
        module: title,
        action,
        record_id: recordId || "",
        details,
        old_value: oldValue,
        new_value: newValue,
      });
    } catch {
      // An audit write must never block the operation itself.
    }
  };

  const handleAdd = async (values) => {
    const nowIso = new Date().toISOString();
    const payload = {
      ...values,
      status: values.status || (statuses ? statuses[0] : "Open"),
      ...(entity === "CAPA" ? { status_updated_at: nowIso } : {}),
      ...(entity === "CAPA" && !String(values.owner || "").trim() ? { owner: actingUserName(user) } : {}),
      created_by: values.created_by || user?.email || user?.id || actingUserName(user),
    };
    const created = await base44.entities[entity].create(payload);
    await audit("Created", created?.id, `New record created in ${title}`);
    await onAfterCreate?.(created);
    await load(true);
  };

  const handleEdit = async (values) => {
    if (!editingRecord) return;
    const prevStatus = editingRecord.status || "";
    const nextStatus = values.status || prevStatus;
    if (nextStatus !== prevStatus && guard) {
      const error = guard({ ...editingRecord, ...values }, nextStatus);
      if (error) {
        throw new Error(error);
      }
    }
    const nowIso = new Date().toISOString();
    const statusChanged = nextStatus !== prevStatus;
    const verificationPatch = statusChanged
      ? verificationFieldsPatch(entity, nextStatus, prevStatus, user, nowIso)
      : {};
    const patch = {
      ...values,
      ...(statusChanged && entity === "CAPA" ? { status_updated_at: nowIso } : {}),
      ...verificationPatch,
    };
    const updated = await base44.entities[entity].update(editingRecord.id, patch);
    const mergedRecord = {
      ...editingRecord,
      ...patch,
      ...(updated || {}),
      ...(statusChanged ? { status_updated_at: nowIso, updated_date: nowIso } : {}),
    };
    setRecords((prev) => prev.map((r) => (r.id === editingRecord.id ? mergedRecord : r)));
    await audit(
      "Updated",
      editingRecord.id,
      statusChanged
        ? `Record updated & status changed to "${nextStatus}" at ${eventStamp()}`
        : `Record updated in ${title}`,
      prevStatus,
      nextStatus
    );
    if (statusChanged) {
      await onAfterChange?.(mergedRecord, prevStatus);
    }
    setEditingRecord(null);
    await load(true);
  };

  const changeStatus = async (record, status) => {
    if (busyId === record.id) return;
    if (guard) {
      const error = guard(record, status);
      if (error) {
        toast.error(error);
        return;
      }
    }
    setBusyId(record.id);
    try {
      const prev = record.status || "";
      const nowIso = new Date().toISOString();
      const verificationPatch = verificationFieldsPatch(entity, status, prev, user, nowIso);
      const patch = {
        status,
        ...(entity === "CAPA" ? { status_updated_at: nowIso } : {}),
        ...verificationPatch,
      };
      const updated = await base44.entities[entity].update(record.id, patch);
      const mergedRecord = { ...record, ...patch, ...(updated || {}), status_updated_at: nowIso, updated_date: nowIso };
      setRecords((prevList) =>
        prevList.map((r) => (r.id === record.id ? mergedRecord : r))
      );
      await audit("Updated", record.id, `Status changed to "${status}" at ${eventStamp()}`, prev, status);
      await onAfterChange?.(mergedRecord, prev);
      toast.success(`Status updated to "${status}" (${new Date(nowIso).toLocaleString()}).`);
    } catch (err) {
      toast.error(err?.message || "Failed to update status.");
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (record) => {
    if (busyId === record.id) return;
    if (!window.confirm("Delete this record?")) return;
    setBusyId(record.id);
    try {
      await deleteEntityWithCleanup(entity, record.id);
      await audit("Deleted", record.id, "Record deleted");
      await load(true);
      toast.success("Record deleted successfully.");
    } catch (err) {
      toast.error(err?.message || "Failed to delete record.");
    } finally {
      setBusyId(null);
    }
  };

  const editFields = useMemo(
    () =>
      statuses
        ? [
            ...fields,
            ...(fields.some((f) => f.key === "status")
              ? []
              : [{ key: "status", label: "Status", type: "select", options: statuses }]),
          ]
        : fields,
    [fields, statuses]
  );

  const roleFiltered = filterRows ? records.filter(filterRows) : records;
  const visible = statusFilter === "all" ? roleFiltered : roleFiltered.filter((r) => r.status === statusFilter);

  return (
    <div className="bg-white rounded-xl border border-[#E2E8F0]">
      <div className="p-4 border-b border-[#efd5b6] flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[#51426e] text-base font-bold">{title}</h3>
          {subtitle && <p className="text-xs text-[#aa907a] mt-0.5">{subtitle}</p>}
        </div>
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
          {statuses && (
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-[155px] bg-white border-[#efd5b6] text-[#51426e] text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {statuses.map((s) => (
                  <SelectItem key={s} value={s}>{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {canAdd && (
            <Button onClick={() => setOpen(true)} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-[#0F294A] hover:bg-[#193B68] text-white">
              <Plus className="w-4 h-4 mr-1" /> {addLabel || "Add"}
            </Button>
          )}
        </div>
      </div>
      <div>
        <Table>
          <TableHeader>
            <TableRow className="border-[#E2E8F0] hover:bg-transparent">
              {columns.map((c) => (
                <TableHead key={c.key} className="text-[#64748B]">{c.label}</TableHead>
              ))}
              <TableHead className="text-[#64748B]">Status</TableHead>
              {(canEdit || canDelete) && <TableHead className="text-[#64748B] w-[90px] text-right">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && (
              <TableRow className="border-[#E2E8F0]">
                <TableCell colSpan={columns.length + (canEdit || canDelete ? 2 : 1)} className="text-center text-[#64748B] py-8">
                  <span className="inline-block w-5 h-5 border-2 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
                </TableCell>
              </TableRow>
            )}
            {!loading && visible.length === 0 && (
              <TableRow className="border-[#E2E8F0]">
                <TableCell colSpan={columns.length + (canEdit || canDelete ? 2 : 1)} className="text-center text-[#64748B] py-8">
                  No records yet.
                </TableCell>
              </TableRow>
            )}
            {!loading && visible.map((record) => (
              <TableRow key={record.id} className="border-[#E2E8F0]">
                {columns.map((c) => (
                  <TableCell key={c.key} className="text-sm text-[#334155]">
                    {c.render ? c.render(record) : (record[c.key] ?? "—")}
                  </TableCell>
                ))}
                <TableCell className="whitespace-nowrap">
                  {statuses && canEdit && canChangeRecord(user, record) ? (
                    <Select value={record.status || statuses[0]} disabled={busyId === record.id} onValueChange={(v) => changeStatus(record, v)}>
                      <SelectTrigger className="min-h-[38px] h-9 w-[145px] bg-white border-[#E2E8F0] text-[#0F294A] text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {statuses.map((s) => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <StatusBadge status={record.status} />
                  )}
                </TableCell>
                {(canEdit || canDelete) && (
                  <TableCell className="text-right whitespace-nowrap">
                    {canEdit && canChangeRecord(user, record) && (
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setEditingRecord(record)}
                        className="text-[#475569] hover:text-[#1D4ED8] hover:bg-[#EBF3FF] h-9 w-9 p-0 mr-1"
                        title="Edit record"
                      >
                        <Pencil className="w-4 h-4" />
                      </Button>
                    )}
                    {canDelete && canChangeRecord(user, record) && (
                      <Button
                        size="icon"
                        variant="ghost"
                        disabled={busyId === record.id}
                        onClick={() => remove(record)}
                        className="text-rose-600 hover:text-rose-600 hover:bg-rose-600/10 h-9 w-9 p-0"
                        title="Delete record"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <AddRecordDialog
        open={open}
        onOpenChange={setOpen}
        title={addLabel || `Add ${title}`}
        fields={fields}
        onSubmit={handleAdd}
      />
      <AddRecordDialog
        open={!!editingRecord}
        onOpenChange={(o) => !o && setEditingRecord(null)}
        title={`Edit ${title}`}
        fields={editFields}
        initialData={editingRecord}
        onSubmit={handleEdit}
      />
    </div>
  );
}
