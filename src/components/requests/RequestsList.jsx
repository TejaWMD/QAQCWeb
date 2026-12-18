import React, { useState } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { canChangeRecord } from "@/lib/permissions";
import { fmtDay } from "@/lib/labels";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { TableScrollBox } from "@/components/ui/TableScrollBox";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import StatusBadge from "@/components/factoryops/StatusBadge";
import { Paperclip, Pencil, Trash2, Lock } from "lucide-react";
import {
  DOWNTIME_TYPE,
  ITEM_TYPE,
  TYPE_STYLES,
  canChangeRequestStatus,
  rowOwnerTeams,
  statusesForType,
} from "@/lib/requestConstants";

const DemoBadge = () => (
  <span className="inline-block text-[10px] font-bold tracking-wider bg-amber-50 text-amber-700 border border-amber-300 rounded px-1.5 py-0.5">DEMO</span>
);

const TypeBadge = ({ type }) => (
  <span className={`inline-block text-[10px] font-semibold tracking-wide border rounded px-1.5 py-0.5 ${TYPE_STYLES[type] || ""}`}>
    {type}
  </span>
);

const Details = ({ row }) => {
  if (row._type === DOWNTIME_TYPE) {
    return (
      <div>
        <p className="text-[#334155]">{row.reason || "—"}</p>
        {row.category && <p className="text-[#64748B] text-xs">{row.category}</p>}
      </div>
    );
  }
  if (row.request_type === ITEM_TYPE) {
    return (
      <div>
        <p className="text-[#334155]">{row.item_name || "—"}</p>
        <p className="text-[#64748B] text-xs">
          {row.quantity || "?"} {row.unit || ""} · needed by {row.needed_by_date || "—"}
        </p>
      </div>
    );
  }
  return (
    <div>
      <p className="text-[#334155]">{row.approval_type || "—"}</p>
      {row.description && <p className="text-[#64748B] text-xs">{row.description}</p>}
    </div>
  );
};

// One merged table for all three request types, each row tagged with its type.
export default function RequestsList({ rows, loading, user, onStatusChange, onEdit, onRemove, readOnly = false }) {
  const [busyId, setBusyId] = useState(null);
  const [openingId, setOpeningId] = useState(null);
  return (
    <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
      <TableScrollBox>
        <Table>
          <TableHeader>
            <TableRow className="border-[#E2E8F0] hover:bg-transparent">
              <TableHead className="text-[#64748B] whitespace-nowrap">Type</TableHead>
              <TableHead className="text-[#64748B] whitespace-nowrap">Date</TableHead>
              <TableHead className="text-[#64748B] min-w-[200px]">Details</TableHead>
              <TableHead className="text-[#64748B] whitespace-nowrap">Owner / Requester</TableHead>
              <TableHead className="text-[#64748B] whitespace-nowrap">Status</TableHead>
              <TableHead className="text-[#64748B] w-[96px]"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && (
              <TableRow className="border-[#E2E8F0]">
                <TableCell colSpan={6} className="text-center text-[#64748B] py-8">
                  <span className="inline-block w-5 h-5 border-2 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
                </TableCell>
              </TableRow>
            )}
            {!loading && rows.length === 0 && (
              <TableRow className="border-[#E2E8F0]">
                <TableCell colSpan={6} className="text-center text-[#64748B] py-8">
                  No requests yet.
                </TableCell>
              </TableRow>
            )}
            {!loading && rows.map((row) => (
              <TableRow key={row.id} className="border-[#E2E8F0]">
                <TableCell className="whitespace-nowrap">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <TypeBadge type={row._type} />
                    {row.is_demo && <DemoBadge />}
                    {(row.evidence_files || []).length > 0 && (
                      <button
                        type="button"
                        disabled={openingId === row.id}
                        onClick={async () => {
                          if (openingId === row.id) return;
                          setOpeningId(row.id);
                          try {
                            for (const f of row.evidence_files || []) {
                              const uri = typeof f === "string" ? f : f?.uri || f?.file_uri;
                              if (!uri) continue;
                              try {
                                const { signed_url } = await base44.integrations.Core.CreateFileSignedUrl({ file_uri: uri });
                                if (signed_url) {
                                  window.open(signed_url, "_blank", "noopener,noreferrer");
                                } else {
                                  toast.error("Could not get download link for evidence file.");
                                }
                              } catch (err) {
                                toast.error(err?.message || "Failed to open attached evidence.");
                              }
                            }
                          } finally {
                            setOpeningId(null);
                          }
                        }}
                        title="Open attached evidence"
                        className="inline-flex items-center gap-0.5 min-h-[28px] sm:min-h-[22px] text-[10px] text-[#1D4ED8] hover:underline border border-[#E2E8F0] bg-[#F8FAFC] rounded px-2 py-0.5 cursor-pointer disabled:opacity-50"
                      >
                        <Paperclip className="w-3 h-3" />{row.evidence_files.length}
                      </button>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-sm text-[#334155] whitespace-nowrap">
                  {fmtDay(row.shift_date || row.created_date)}
                </TableCell>
                <TableCell className="min-w-[200px]"><Details row={row} /></TableCell>
                <TableCell className="whitespace-nowrap">
                  {row._type === DOWNTIME_TYPE ? (
                    <span className="text-sm text-[#334155]">
                      {rowOwnerTeams(row).join(", ") || "—"}
                    </span>
                  ) : (
                    <div>
                      <p className="text-sm text-[#334155]">{rowOwnerTeams(row).join(", ") || "—"}</p>
                      <p className="text-[#64748B] text-xs">by {row.requester_name || "—"}</p>
                    </div>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {!readOnly && canChangeRequestStatus(user, row) ? (
                    <Select
                      value={row.status || statusesForType(row)[0]}
                      disabled={busyId === row.id}
                      onValueChange={async (v) => {
                        if (busyId === row.id) return;
                        setBusyId(row.id);
                        try {
                          await onStatusChange(row, v);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                    >
                      <SelectTrigger className="min-h-[40px] sm:min-h-[34px] w-[155px] bg-white border-[#E2E8F0] text-[#0F294A] text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {statusesForType(row).map((s) => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : readOnly ? (
                    <StatusBadge status={row.status} />
                  ) : (
                    <div
                      className="inline-flex items-center gap-1.5"
                      title={`Only assigned owner (${rowOwnerTeams(row).join(", ") || "Owner"}) can change status`}
                    >
                      <StatusBadge status={row.status} />
                      <Lock className="w-3 h-3 text-[#64748B]" />
                    </div>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {!readOnly && canChangeRecord(user, row) && (
                    <div className="flex items-center justify-end gap-1">
                      {onEdit && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onEdit(row)}
                          title="Edit record"
                          className="text-[#1D4ED8] hover:text-[#1D4ED8] hover:bg-[#EBF3FF] h-10 w-10 sm:h-8 sm:w-8 p-0"
                        >
                          <Pencil className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busyId === row.id}
                        onClick={async () => {
                          if (busyId === row.id) return;
                          setBusyId(row.id);
                          try {
                            await onRemove(row);
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        title="Delete record"
                        className="text-rose-600 hover:text-rose-600 hover:bg-rose-600/10 h-10 w-10 sm:h-8 sm:w-8 p-0"
                      >
                        <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableScrollBox>
    </div>
  );
}