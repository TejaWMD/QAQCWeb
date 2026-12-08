import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Download, Pencil, Plus, Search, Trash2, Users } from "lucide-react";
import {
  canManageEmployees,
  loadEmployees,
  saveEmployees,
} from "@/lib/employeeList";
import { downloadCsv } from "@/lib/warehouse";

const NATIONALITY_LABEL = {
  I: "Indonesian (8am–8pm, OT > 8pm)",
  NI: "Non-Indonesian (OT > 5pm)",
};

export default function EmployeeListManager({ embedded = false, onChanged } = {}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const canEdit = canManageEmployees(user);

  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [natFilter, setNatFilter] = useState("all");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: "", nationality: "I", active: true });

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

  useEffect(() => {
    load();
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
    setEditing(null);
    setForm({ name: "", nationality: "I", active: true });
    setDialogOpen(true);
  };

  const openEdit = (emp) => {
    setEditing(emp);
    setForm({
      name: emp.name || "",
      nationality: emp.nationality === "I" ? "I" : "NI",
      active: emp.active !== false,
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    const trimmed = form.name.trim();
    if (!trimmed) {
      toast({ title: "Employee name required", variant: "destructive" });
      return;
    }
    const duplicate = employees.find(
      (e) =>
        e.id !== editing?.id &&
        String(e.name || "").trim().toLowerCase() === trimmed.toLowerCase()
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
      let next;
      let detail;
      if (editing) {
        next = employees.map((e) =>
          e.id === editing.id
            ? { ...e, name: trimmed, nationality: form.nationality, active: form.active }
            : e
        );
        detail = `Edited employee "${trimmed}" (${form.nationality === "I" ? "Indonesian" : "Non-Indonesian"})`;
      } else {
        const added = {
          id: `emp-${Date.now()}`,
          name: trimmed,
          nationality: form.nationality,
          active: true,
        };
        next = [...employees, added];
        detail = `Added employee "${trimmed}" (${form.nationality === "I" ? "Indonesian" : "Non-Indonesian"})`;
      }
      const saved = await saveEmployees(next, user, detail);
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
    <div className={embedded ? "space-y-4" : "min-h-screen bg-[#F6F8FC] p-4 sm:p-6 w-full space-y-4"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Users className="w-5 h-5 text-[#0F294A]" />
          <div>
            <h2 className="text-lg font-bold text-[#0F294A]">List of Employee Name</h2>
            <p className="text-xs text-[#64748B]">
              Indonesian (I): 8:00 AM – 8:00 PM (OT calculated from 8:00 PM) · Non-Indonesian (NI): OT calculated from 5:00 PM
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={exportCsv} className="bg-white border-[#E2E8F0] text-[#0F294A]">
            <Download className="w-4 h-4 mr-1.5" /> Export CSV
          </Button>
          {canEdit && (
            <Button size="sm" onClick={openAdd} className="bg-[#0F294A] hover:bg-[#193B68] text-white">
              <Plus className="w-4 h-4 mr-1.5" /> Add Employee
            </Button>
          )}
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3">
          <p className="text-[10px] uppercase tracking-widest text-[#64748B] font-semibold">Total Active</p>
          <p className="text-xl font-bold text-[#0F294A] mt-0.5">{counts.total}</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3">
          <p className="text-[10px] uppercase tracking-widest text-[#1D4ED8] font-semibold">Indonesian (I · OT &gt; 8pm)</p>
          <p className="text-xl font-bold text-[#1D4ED8] mt-0.5">{counts.indo}</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3">
          <p className="text-[10px] uppercase tracking-widest text-[#64748B] font-semibold">Non-Indonesian (NI · OT &gt; 5pm)</p>
          <p className="text-xl font-bold text-[#334155] mt-0.5">{counts.nonIndo}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search employee name..."
            className="pl-9 bg-white border-[#E2E8F0]"
          />
        </div>
        <Select value={natFilter} onValueChange={setNatFilter}>
          <SelectTrigger className="w-56 bg-white border-[#E2E8F0] text-[#0F294A]">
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
      <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[10px] uppercase tracking-widest text-[#64748B] border-b border-[#E2E8F0] bg-[#F8FAFC]">
              <th className="px-3 py-2.5 text-left font-semibold w-12">No</th>
              <th className="px-3 py-2.5 text-left font-semibold">Employee Name</th>
              <th className="px-3 py-2.5 text-left font-semibold">Nationality</th>
              <th className="px-3 py-2.5 text-left font-semibold">Working Hours / OT Rule</th>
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
                  No employees match your filter.
                </td>
              </tr>
            ) : (
              filtered.map((emp, idx) => (
                <tr key={emp.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-3 py-2 text-xs text-[#64748B]">{idx + 1}</td>
                  <td className="px-3 py-2 font-medium text-[#0F294A]">{emp.name}</td>
                  <td className="px-3 py-2">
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
                  <td className="px-3 py-2 text-xs text-[#475569]">
                    {NATIONALITY_LABEL[emp.nationality] || NATIONALITY_LABEL.NI}
                  </td>
                  <td className="px-3 py-2">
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
                        className="h-7 w-7 text-[#64748B] hover:text-[#1D4ED8] hover:bg-[#EBF3FF]"
                        title="Edit employee"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => handleDelete(emp)}
                        disabled={saving}
                        className="h-7 w-7 text-[#64748B] hover:text-rose-600 hover:bg-rose-50"
                        title="Remove employee"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!canEdit && (
        <p className="text-xs text-[#64748B]">
          Only Packaging Supervisors, Production Managers, and Admins can add or edit employee names.
        </p>
      )}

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
                className="bg-white border-[#E2E8F0]"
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
                <SelectTrigger className="bg-white border-[#E2E8F0] text-[#0F294A]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="I">I — Indonesian (8am–8pm, OT after 8:00 PM)</SelectItem>
                  <SelectItem value="NI">NI — Non-Indonesian (8am–5pm, OT after 5:00 PM)</SelectItem>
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
                  <SelectTrigger className="bg-white border-[#E2E8F0] text-[#0F294A]">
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
              className="border-[#E2E8F0] text-[#0F294A]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="bg-[#0F294A] hover:bg-[#193B68] text-white"
            >
              {saving ? "Saving..." : editing ? "Save Changes" : "Add Employee"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
