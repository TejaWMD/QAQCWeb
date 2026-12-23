import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Download, Lock } from "lucide-react";
import { MODULES } from "@/lib/permissions";
import { loadUserOptions } from "@/lib/masterOptions";
import { todayStr } from "@/lib/warehouse";

const ACTION_TONES = {
  Created: "text-[#1D4ED8]",
  Updated: "text-[#334155]",
  Deleted: "text-rose-600",
  Verified: "text-emerald-700",
  Restored: "text-teal-700",
  Imported: "text-indigo-700",
};

const DEFAULT_ACTIONS = ["Created", "Updated", "Deleted", "Verified", "Restored", "Imported"];

function auditDateKey(l) {
  if (l?.event_time) {
    const d = new Date(l.event_time);
    if (!Number.isNaN(d.getTime())) return todayStr(d);
  }
  const s = String(l?.event_stamp || "").trim();
  const dmy = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return "";
}

// Audit Trail Log: read-only, automatically written by every module. Nobody can
// edit or delete entries. Includes date/module/user/action filters and CSV export.
export default function AuditTrailLog() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ from: "", to: "", module: "", user: "", action: "all" });
  const [userOpts, setUserOpts] = useState([]);

  useEffect(() => {
    let active = true;
    let timer = null;
    loadUserOptions().then((opts) => { if (active) setUserOpts(opts); }).catch(() => {});
    const load = async () => {
      try {
        const data = await base44.entities.AuditLog.list({ sort: "-created_date", limit: 1000, throwOnError: true });
        if (active) setLogs(data);
      } catch (err) {
        if (active) toast.error(err?.message || "Failed to load audit trail logs.");
      } finally {
        if (active) setLoading(false);
      }
    };
    const debouncedLoad = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (active) load();
      }, 400);
    };
    load();
    const unsubscribe = base44.entities.AuditLog.subscribe(debouncedLoad);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, []);

  const filtered = useMemo(() => {
    return logs.filter((l) => {
      const stamp = auditDateKey(l);
      if (filters.from && (!stamp || stamp < filters.from)) return false;
      if (filters.to && (!stamp || stamp > filters.to)) return false;
      if (filters.module && !(l.module || "").toLowerCase().includes(filters.module.toLowerCase())) return false;
      if (filters.user && !(l.user_name || "").toLowerCase().includes(filters.user.toLowerCase())) return false;
      if (filters.action !== "all" && l.action !== filters.action) return false;
      return true;
    });
  }, [logs, filters]);

  const exportCsv = () => {
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = ["Timestamp", "User", "Module", "Action", "Record ID", "Details", "Old Value", "New Value"];
    const rows = filtered.map((l) => [l.event_stamp || l.event_time, l.user_name, l.module, l.action, l.record_id, l.details, l.old_value, l.new_value]);
    const csv = "\uFEFF" + [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-trail-${todayStr()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const set = (key, value) => setFilters((f) => ({ ...f, [key]: value }));

  const actionOptions = useMemo(() => {
    const fromLogs = logs.map((l) => l.action).filter(Boolean);
    return ["all", ...new Set([...DEFAULT_ACTIONS, ...fromLogs])];
  }, [logs]);

  const moduleOptions = useMemo(() => {
    const fromLogs = logs.map((l) => l.module).filter(Boolean);
    const fromConfig = MODULES.map((m) => m.label);
    return [...new Set([...fromLogs, ...fromConfig])].sort();
  }, [logs]);

  const userFilterOptions = useMemo(() => {
    const fromLogs = logs.map((l) => l.user_name).filter(Boolean);
    const fromUsers = userOpts.map((u) => u.value);
    return [...new Set([...fromUsers, ...fromLogs])].sort();
  }, [logs, userOpts]);

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-[#0F294A] text-lg sm:text-xl font-semibold">Audit Trail Log</h2>
          <p className="text-[#64748B] text-xs sm:text-sm mt-0.5 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" /> Read-only automatic activity log.
          </p>
        </div>
        <Button onClick={exportCsv} disabled={filtered.length === 0} className="w-full sm:w-auto min-h-[40px] bg-[#0F294A] hover:bg-[#193B68] text-white">
          <Download className="w-4 h-4 mr-1.5" /> Export CSV ({filtered.length})
        </Button>
      </div>

      <div className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 sm:p-4 grid grid-cols-2 sm:grid-cols-2 md:flex md:flex-wrap items-end gap-3">
        <div className="space-y-1 col-span-1 md:w-[150px]">
          <span className="text-[11px] font-medium text-[#64748B]">From</span>
          <Input type="date" value={filters.from} onChange={(e) => set("from", e.target.value)} className="bg-white border-[#E2E8F0] text-[#0F294A] h-10 sm:h-9 w-full" />
        </div>
        <div className="space-y-1 col-span-1 md:w-[150px]">
          <span className="text-[11px] font-medium text-[#64748B]">To</span>
          <Input type="date" value={filters.to} onChange={(e) => set("to", e.target.value)} className="bg-white border-[#E2E8F0] text-[#0F294A] h-10 sm:h-9 w-full" />
        </div>
        <div className="space-y-1 col-span-2 sm:col-span-1 md:w-[190px]">
          <span className="text-[11px] font-medium text-[#64748B]">Module</span>
          <SearchableSelect
            value={filters.module}
            onValueChange={(v) => set("module", v)}
            options={moduleOptions}
            placeholder="All modules"
            searchPlaceholder="Search module..."
            allowCustom
            clearable
          />
        </div>
        <div className="space-y-1 col-span-2 sm:col-span-1 md:w-[190px]">
          <span className="text-[11px] font-medium text-[#64748B]">User</span>
          <SearchableSelect
            value={filters.user}
            onValueChange={(v) => set("user", v)}
            options={userFilterOptions}
            placeholder="All users"
            searchPlaceholder="Search user..."
            allowCustom
            clearable
          />
        </div>
        <div className="space-y-1 col-span-2 sm:col-span-2 md:w-[150px]">
          <span className="text-[11px] font-medium text-[#64748B]">Action</span>
          <Select value={filters.action} onValueChange={(v) => set("action", v)}>
            <SelectTrigger className="bg-white border-[#E2E8F0] text-[#0F294A] h-10 sm:h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {actionOptions.map((a) => (
                <SelectItem key={a} value={a}>{a === "all" ? "All Actions" : a}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-[#E2E8F0] hover:bg-transparent">
              <TableHead className="text-[#64748B] whitespace-nowrap">Timestamp</TableHead>
              <TableHead className="text-[#64748B] whitespace-nowrap">User</TableHead>
              <TableHead className="text-[#64748B] whitespace-nowrap">Module</TableHead>
              <TableHead className="text-[#64748B] whitespace-nowrap">Action</TableHead>
              <TableHead className="text-[#64748B] whitespace-nowrap">Record</TableHead>
              <TableHead className="text-[#64748B] min-w-[200px]">Details</TableHead>
              <TableHead className="text-[#64748B] whitespace-nowrap">Old Value</TableHead>
              <TableHead className="text-[#64748B] whitespace-nowrap">New Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && (
              <TableRow className="border-[#E2E8F0]">
                <TableCell colSpan={8} className="text-center py-8">
                  <span className="inline-block w-5 h-5 border-2 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
                </TableCell>
              </TableRow>
            )}
            {!loading && filtered.length === 0 && (
              <TableRow className="border-[#E2E8F0]">
                <TableCell colSpan={8} className="text-center text-[#64748B] py-8">No matching audit entries.</TableCell>
              </TableRow>
            )}
            {!loading && filtered.map((l) => (
              <TableRow key={l.id} className="border-[#E2E8F0]">
                <TableCell className="text-xs text-[#64748B] whitespace-nowrap">{l.event_stamp || l.event_time}</TableCell>
                <TableCell className="text-sm text-[#0F294A] whitespace-nowrap">{l.user_name || "—"}</TableCell>
                <TableCell className="text-sm text-[#334155] whitespace-nowrap">{l.module || "—"}</TableCell>
                <TableCell className={`text-sm font-medium whitespace-nowrap ${ACTION_TONES[l.action] || "text-[#64748B]"}`}>{l.action}</TableCell>
                <TableCell className="text-xs text-[#64748B] max-w-[120px] truncate">{l.record_id || "—"}</TableCell>
                <TableCell className="text-sm text-[#334155] max-w-[280px]">{l.details || "—"}</TableCell>
                <TableCell className="text-xs text-amber-700 max-w-[120px] truncate">{l.old_value || "—"}</TableCell>
                <TableCell className="text-xs text-emerald-700 max-w-[120px] truncate">{l.new_value || "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}