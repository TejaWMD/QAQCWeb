import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { TableScrollBox } from "@/components/ui/TableScrollBox";
import { Download, Pencil, Plus, Search, Trash2, Upload, Users } from "lucide-react";
import { base44 } from "@/api/base44Client";
import {
  EMPLOYEE_CONFIG_KEY,
  addEmployee,
  canAddEmployees,
  canManageEmployees,
  loadEmployees,
  normalizeEmployeeNameKey,
  normalizeNationality,
  saveEmployees,
} from "@/lib/employeeList";
import { parseCsv } from "@/lib/csv";
import { downloadCsv } from "@/lib/warehouse";

const NATIONALITY_LABEL = {
  I: "Indonesian (8am–8pm, OT > 8pm)",
  NI: "Non-Indonesian (OT > 5pm)",
};

export default function EmployeeListManager({ embedded = false, onChanged } = {}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const canEdit = canManageEmployees(user);
  const canAdd = canAddEmployees(user);

  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [natFilter, setNatFilter] = useState("all");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: "", nationality: "I", active: true });
  const importFileRef = useRef(null);

  const load = async () => {
    setLoading(true);
    try {
      const list = await loadEmployees({ force: true });
      setEmployees(list);
    } catch (e) {
      toast({
        title: "Could not load employee list",
        description: e?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);

  useEffect(() => {
    load();
    let timer = null;
    const unsub = base44.entities.FormConfig.subscribe((payload) => {
      const changedKey = payload?.new?.key || payload?.old?.key;
      if (!changedKey || changedKey === EMPLOYEE_CONFIG_KEY) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          loadEmployees({ force: true })
            .then((list) => {
              setEmployees(list);
              onChangedRef.current?.(list);
            })
            .catch((err) => {
              console.warn("[EmployeeListManager] Realtime refresh failed:", err?.message || err);
            });
        }, 300);
      }
    }, 0);
    return () => {
      if (timer) clearTimeout(timer);
      unsub?.();
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (natFilter !== "all" && e.nationality !== natFilter) return false;
      if (q && !String(e.name || "").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [employees, search, natFilter]);

  const counts = useMemo(() => {
    const active = employees.filter((e) => e.active !== false);
    return {
      total: active.length,
      indo: active.filter((e) => e.nationality === "I").length,
      nonIndo: active.filter((e) => e.nationality !== "I").length,
    };
  }, [employees]);

  const openAdd = () => {
    if (!canAdd) return;
    setEditing(null);
    setForm({ name: "", nationality: "I", active: true });
    setDialogOpen(true);
  };

  const openEdit = (emp) => {
    if (!canEdit) return;
    setEditing(emp);
    setForm({
      name: emp.name || "",
      nationality: emp.nationality === "I" ? "I" : "NI",
      active: emp.active !== false,
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (editing ? !canEdit : !canAdd) return;
    const trimmed = form.name.trim().replace(/\s+/g, " ");
    if (!trimmed) {
      toast({ title: "Employee name required", variant: "destructive" });
      return;
    }
    const duplicate = employees.find(
      (e) =>
        e.id !== editing?.id &&
        normalizeEmployeeNameKey(e.name) === normalizeEmployeeNameKey(trimmed)
    );
    if (duplicate) {
      toast({
        title: "Duplicate name",
        description: `"${trimmed}" already exists in the employee list.`,
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      let saved;
      if (editing) {
        const next = employees.map((e) =>
          e.id === editing.id
            ? { ...e, name: trimmed, nationality: form.nationality, active: form.active }
            : e
        );
        const detail = `Edited employee "${trimmed}" (${form.nationality === "I" ? "Indonesian" : "Non-Indonesian"})`;
        saved = await saveEmployees(next, user, detail);
      } else {
        saved = await addEmployee({ name: trimmed, nationality: form.nationality }, user);
      }
      setEmployees(saved);
      setDialogOpen(false);
      onChanged?.(saved);
      toast({ title: editing ? "Employee updated" : "Employee added", description: trimmed });
    } catch (e) {
      toast({
        title: "Could not save employee",
        description: e?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (emp) => {
    if (!canEdit) return;
    if (!window.confirm(`Remove "${emp.name}" from the Employee Name List?`)) return;
    setSaving(true);
    try {
      const next = employees.filter((e) => e.id !== emp.id);
      const saved = await saveEmployees(next, user, `Removed employee "${emp.name}"`);
      setEmployees(saved);
      onChanged?.(saved);
      toast({ title: "Employee removed", description: emp.name });
    } catch (e) {
      toast({
        title: "Could not remove employee",
        description: e?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleImportCsv = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = null;
    if (!file || !canAdd) return;
    setSaving(true);
    try {
      const text = await file.text();
      const parsed = parseCsv(text);
      if (!parsed.headers.length || !parsed.rows.length) {
        toast({ title: "Invalid CSV", description: "Needs a header row and at least one employee row.", variant: "destructive" });
        return;
      }
      const normH = (h) => String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const nameIdx = parsed.headers.findIndex((h) => ["employeename", "name", "staffname", "staff"].includes(normH(h)));
      const natIdx = parsed.headers.findIndex((h) => ["nationality", "nat", "type", "otrule"].includes(normH(h)));
      const statusIdx = parsed.headers.findIndex((h) => ["status", "active"].includes(normH(h)));
      if (nameIdx === -1) {
        toast({ title: "Missing Employee Name column", description: 'Include a column named "Employee Name" or "Name".', variant: "destructive" });
        return;
      }

      const existingKeys = new Set(employees.map((emp) => normalizeEmployeeNameKey(emp.name)));
      const toAdd = [];
      let skipped = 0;

      parsed.rows.forEach((row, idx) => {
        const rawName = String(row[nameIdx] || "").trim().replace(/\s+/g, " ");
        if (!rawName) return;
        const key = normalizeEmployeeNameKey(rawName);
        if (existingKeys.has(key)) {
          skipped += 1;
          return;
        }
        existingKeys.add(key);
        const rawNat = natIdx >= 0 ? String(row[natIdx] || "").trim() : "NI";
        const nat = /^(i|idn|indonesian|indonesia)\b/i.test(rawNat)
          ? "I"
          : normalizeNationality(rawNat);
        const rawStatus = statusIdx >= 0 ? String(row[statusIdx] || "").trim().toLowerCase() : "active";
        const active = !["inactive", "no", "false", "0"].includes(rawStatus);
        toAdd.push({
          id: `emp-${Date.now()}-${idx}`,
          name: rawName,
          nationality: nat,
          active,
        });
      });

      if (!toAdd.length) {
        toast({
          title: "No new employees imported",
          description: skipped > 0 ? `${skipped} duplicate employee(s) skipped.` : "No valid employee rows found.",
        });
        return;
      }

      let saved;
      if (canEdit) {
        const merged = [...employees, ...toAdd];
        saved = await saveEmployees(merged, user, `Imported ${toAdd.length} employee(s) from ${file.name}`);
      } else {
        let latest = employees;
        for (const emp of toAdd) {
          latest = await addEmployee({ name: emp.name, nationality: emp.nationality }, user);
        }
        saved = latest;
      }
      setEmployees(saved);
      onChanged?.(saved);
      toast({
        title: `Imported ${toAdd.length} employee(s)`,
        description: skipped > 0 ? `${skipped} duplicate(s) skipped.` : file.name,
      });
    } catch (err) {
      toast({
        title: "Import failed",
        description: err?.message || "Could not import employee CSV.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const exportCsv = () => {
    downloadCsv(
      `wmg-employee-list-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { label: "No", key: "no" },
        { label: "Employee Name", key: "name" },
        { label: "Nationality", key: "nationality" },
        { label: "Working Hours / OT Rule", key: "rule" },
        { label: "Status", key: "status" },
      ],
      filtered.map((e, i) => ({
        no: i + 1,
        name: e.name,
        nationality: e.nationality === "I" ? "I (Indonesian)" : "NI (Non-Indonesian)",
        rule: e.nationality === "I" ? "8am–8pm (OT after 8pm)" : "8am–5pm (OT after 5pm)",
        status: e.active !== false ? "Active" : "Inactive",
      }))
    );
  };

  return (
    <div className={embedded ? "space-y-4" : "min-h-screen bg-[#F6F8FC] p-4 sm:p-6 w-full space-y-4 sm:space-y-5"}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Users className="w-5 h-5 text-[#0F294A] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-[#0F294A]">Employee List</h2>
            <p className="text-xs text-[#64748B]">
              IDN (I): 8am–8pm, OT &gt; 8pm · NI: OT &gt; 5pm
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <input
            ref={importFileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={handleImportCsv}
            disabled={saving}
          />
          {canAdd && (
            <Button
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => importFileRef.current?.click()}
              className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[36px] bg-white border-[#E2E8F0] text-[#0F294A]"
            >
              <Upload className="w-4 h-4 mr-1.5" /> Import CSV
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={exportCsv} className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[36px] bg-white border-[#E2E8F0] text-[#0F294A]">
            <Download className="w-4 h-4 mr-1.5" /> Export CSV
          </Button>
          {canAdd && (
            <Button size="sm" onClick={openAdd} className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[36px] bg-[#0F294A] hover:bg-[#193B68] text-white">
              <Plus className="w-4 h-4 mr-1.5" /> Add Employee
            </Button>
          )}
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 sm:p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">Active</p>
          <p className="text-xl font-bold text-[#0F294A] mt-0.5 tabular-nums">{counts.total}</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 sm:p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#1D4ED8] font-semibold">Indonesian (OT &gt; 8pm)</p>
          <p className="text-xl font-bold text-[#1D4ED8] mt-0.5 tabular-nums">{counts.indo}</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 sm:p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">Non-Indonesian (OT &gt; 5pm)</p>
          <p className="text-xl font-bold text-[#334155] mt-0.5 tabular-nums">{counts.nonIndo}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] p-3 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
        <div className="relative w-full sm:flex-1 sm:min-w-[200px]">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search employee..."
            className="pl-9 min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0]"
          />
        </div>
        <Select value={natFilter} onValueChange={setNatFilter}>
          <SelectTrigger className="w-full sm:w-56 min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Nationalities ({employees.length})</SelectItem>
            <SelectItem value="I">Indonesian (I — OT &gt; 8pm)</SelectItem>
            <SelectItem value="NI">Non-Indonesian (NI — OT &gt; 5pm)</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Employee Table */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
        <TableScrollBox>
          <table className="w-full text-sm whitespace-nowrap">
            <thead>
              <tr className="text-[10px] uppercase tracking-widest text-[#64748B] border-b border-[#E2E8F0] bg-[#F8FAFC]">
                <th className="px-3 py-2.5 text-left font-semibold w-12">No</th>
                <th className="px-3 py-2.5 text-left font-semibold">Employee Name</th>
                <th className="px-3 py-2.5 text-left font-semibold">Nationality</th>
                <th className="px-3 py-2.5 text-left font-semibold">OT Rule</th>
                <th className="px-3 py-2.5 text-left font-semibold">Status</th>
                {canEdit && <th className="px-3 py-2.5 text-right font-semibold w-24">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {loading ? (
                <tr>
                  <td colSpan={canEdit ? 6 : 5} className="px-3 py-8 text-center text-[#64748B]">
                    Loading employees...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 6 : 5} className="px-3 py-8 text-center text-[#64748B]">
                    No matching employees.
                  </td>
                </tr>
              ) : (
                filtered.map((emp, idx) => (
                  <tr key={emp.id} className="hover:bg-[#F8FAFC]">
                    <td className="px-3 py-2.5 text-xs text-[#64748B] tabular-nums">{idx + 1}</td>
                    <td className="px-3 py-2.5 font-medium text-[#0F294A]">{emp.name}</td>
                    <td className="px-3 py-2.5">
                      {emp.nationality === "I" ? (
                        <Badge className="bg-blue-50 text-[#1D4ED8] border border-blue-200 hover:bg-blue-50">
                          I · Indonesian
                        </Badge>
                      ) : (
                        <Badge className="bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-100">
                          NI · Non-Indonesian
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-[#475569]">
                      {NATIONALITY_LABEL[emp.nationality] || NATIONALITY_LABEL.NI}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                          emp.active !== false
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-slate-100 text-slate-500 border-slate-200"
                        }`}
                      >
                        {emp.active !== false ? "Active" : "Inactive"}
                      </span>
                    </td>
                    {canEdit && (
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => openEdit(emp)}
                          disabled={saving}
                          className="h-9 w-9 sm:h-8 sm:w-8 text-[#64748B] hover:text-[#1D4ED8] hover:bg-[#EBF3FF]"
                          title="Edit employee"
                        >
                          <Pencil className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => handleDelete(emp)}
                          disabled={saving}
                          className="h-9 w-9 sm:h-8 sm:w-8 text-[#64748B] hover:text-rose-600 hover:bg-rose-50"
                          title="Remove employee"
                        >
                          <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TableScrollBox>
      </div>

      {/* Add / Edit Employee Dialog */}
      <Dialog open={dialogOpen} onOpenChange={(v) => !v && !saving && setDialogOpen(false)}>
        <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Employee" : "Add Employee"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#64748B]">Employee Name *</label>
              <Input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Aanfuandra"
                className="min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0]"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleSave();
                  }
                }}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#64748B]">Nationality *</label>
              <Select
                value={form.nationality}
                onValueChange={(v) => setForm((f) => ({ ...f, nationality: v }))}
              >
                <SelectTrigger className="min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="I">I — Indonesian (8am–8pm, OT &gt; 8pm)</SelectItem>
                  <SelectItem value="NI">NI — Non-Indonesian (8am–5pm, OT &gt; 5pm)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {editing && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#64748B]">Status</label>
                <Select
                  value={form.active ? "Active" : "Inactive"}
                  onValueChange={(v) => setForm((f) => ({ ...f, active: v === "Active" }))}
                >
                  <SelectTrigger className="min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogOpen(false)}
              disabled={saving}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] border-[#E2E8F0] text-[#0F294A]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-[#0F294A] hover:bg-[#193B68] text-white"
            >
              {saving ? "Saving..." : editing ? "Save Changes" : "Add Employee"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
