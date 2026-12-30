import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, Plus, Pencil, Trash2, Download, Upload } from "lucide-react";
import DailyPackagingImportDialog from "@/components/shiftlog/DailyPackagingImportDialog";
import { downloadCsv } from "@/lib/warehouse";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import BaselineCapacityModal from "@/components/baseline/BaselineCapacityModal";
import { BASELINE_CAPACITY_SEED } from "@/lib/baselineCapacityData";
import { pcsPerCarton } from "@/lib/packingConfig";
import { canAccess, canChangeRecord, isEffectiveAdmin } from "@/lib/permissions";
import { useAuth } from "@/lib/AuthContext";
import { logHistory } from "@/lib/historyLog";
import { TableScrollBox } from "@/components/ui/TableScrollBox";

function ComplexityBadge({ value }) {
  if (!value) return <span className="text-slate-400">—</span>;
  const map = {
    Low: "text-green-700 bg-green-50",
    Medium: "text-amber-700 bg-amber-50",
    High: "text-red-700 bg-red-50"
  };
  return (
    <span className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${map[value] || "text-slate-600 bg-slate-100"}`}>
      {value}
    </span>);

}

export default function BaselineCapacity() {
  const { user: currentUser } = useAuth();
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [lineFilter, setLineFilter] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editRec, setEditRec] = useState(null);
  const [seeding, setSeeding] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [importOpen, setImportOpen] = useState(false);

  const handleLoadDefaults = async () => {
    if (seeding) return;
    setSeeding(true);
    try {
      const payload = BASELINE_CAPACITY_SEED.map((r) => ({
        packing_line_code: r.packing_line_code,
        product_name: r.product_name,
        unit_per_minute: r.unit_per_minute ?? null,
        theoretical_uph: r.unit_per_minute ? Math.round(r.unit_per_minute * 60) : null,
      }));
      await base44.entities.BaselineCapacity.bulkCreate(payload);
      toast.success(`Loaded ${payload.length} baseline capacity records.`);
      await load();
    } catch (err) {
      toast.error(err?.message || "Failed to load default baseline capacity records.");
    } finally {
      setSeeding(false);
    }
  };

  const load = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const { items } = await base44.entities.BaselineCapacity.filter({}, { sort: "product_name", limit: 500, throwOnError: true });
      setRecords(items);
    } catch (err) {
      if (!silent) toast.error(err?.message || "Failed to load baseline capacity.");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    load();
    let timer = null;
    const debouncedLoad = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        load({ silent: true });
      }, 350);
    };
    const unsubscribe = base44.entities.BaselineCapacity.subscribe(debouncedLoad);
    return () => {
      if (timer) clearTimeout(timer);
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, []);

  const handleSave = async (formData) => {
    try {
      if (editRec) {
        await base44.entities.BaselineCapacity.update(editRec.id, formData);
        logHistory({ user: currentUser, module: "Baseline Capacity", action: "Updated", entity: "BaselineCapacity", recordId: editRec.id, details: `${formData.packing_line_code || "Line"} — ${formData.product_name || "Product"}` }).catch(() => {});
        toast.success("Baseline capacity updated.");
      } else {
        const created = await base44.entities.BaselineCapacity.create(formData);
        logHistory({ user: currentUser, module: "Baseline Capacity", action: "Created", entity: "BaselineCapacity", recordId: created?.id || "", details: `${formData.packing_line_code || "Line"} — ${formData.product_name || "Product"}` }).catch(() => {});
        toast.success("Baseline capacity added.");
      }
      setModalOpen(false);
      setEditRec(null);
      load({ silent: true });
    } catch (err) {
      toast.error(err?.message || "Failed to save baseline capacity.");
      throw err;
    }
  };

  const handleDelete = async (id) => {
    if (deletingId) return;
    if (!window.confirm("Delete this baseline capacity record?")) return;
    setDeletingId(id);
    try {
      const target = records.find((r) => r.id === id);
      await base44.entities.BaselineCapacity.delete(id);
      logHistory({ user: currentUser, module: "Baseline Capacity", action: "Deleted", entity: "BaselineCapacity", recordId: id, details: `${target?.packing_line_code || "Line"} — ${target?.product_name || "Product"}` }).catch(() => {});
      toast.success("Baseline capacity deleted.");
      load({ silent: true });
    } catch (err) {
      toast.error(err?.message || "Failed to delete baseline capacity.");
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" />
      </div>);

  }

  const isAdmin = isEffectiveAdmin(currentUser);
  const canEnter = canAccess(currentUser, "baseline_capacity") || canAccess(currentUser, "production_line_logs");
  const q = search.trim().toLowerCase();
  const lineOptions = Array.from(new Set(records.map((r) => r.packing_line_code).filter(Boolean))).sort();
  const filtered = records.filter((r) => {
    const lineOk = lineFilter === "all" || r.packing_line_code === lineFilter;
    const qOk = !q || (r.product_name || "").toLowerCase().includes(q) || (r.packing_line_code || "").toLowerCase().includes(q);
    return lineOk && qOk;
  });
  const lines = lineOptions.length;
  const upmRows = records.filter((r) => Number(r.unit_per_minute) > 0);
  const avgUPM = upmRows.length
    ? (upmRows.reduce((s, r) => s + Number(r.unit_per_minute), 0) / upmRows.length).toFixed(1)
    : "—";
  const avgUPH = records.length ?
  Math.round(records.reduce((s, r) => s + (r.theoretical_uph || (r.unit_per_minute ? r.unit_per_minute * 60 : 0)), 0) / records.length) :
  0;

  const groups = Object.entries(
    filtered.reduce((acc, r) => {
      const key = r.packing_line_code || "Unassigned";
      (acc[key] = acc[key] || []).push(r);
      return acc;
    }, {})
  ).sort((a, b) => a[0].localeCompare(b[0]));

  const or = (v) => v === null || v === undefined || v === "" ? "—" : v;

  const exportCsv = () => {
    downloadCsv(
      `baseline-capacity-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { label: "Packing Line", key: "packing_line_code" },
        { label: "Product Name", key: "product_name" },
        { label: "Thermal State", key: "thermal_state" },
        { label: "Line Setup", key: "line_setup" },
        { label: "Packaging Config Type", key: "packaging_config_type" },
        { label: "Pcs / Carton", value: (r) => pcsPerCarton(r.product_name) || "" },
        { label: "Next Step", key: "next_step" },
        { label: "Setup (min)", key: "machine_setup_time_min" },
        { label: "Downtime (min)", key: "acceptable_downtime_min" },
        { label: "Manpower", key: "manpower_req" },
        { label: "UPC", key: "unit_per_cycle" },
        { label: "UPM", key: "unit_per_minute" },
        { label: "Theoretical UPH", key: "theoretical_uph" },
        { label: "Adjusted UPH", key: "adjusted_uph" },
        { label: "Changeover Complexity", key: "changeover_complexity" },
        { label: "Remarks Viscosity", key: "remarks_viscosity" },
        { label: "Remarks Thermal", key: "remarks_thermal" },
        { label: "Remarks Packaging", key: "remarks_packaging" },
      ],
      filtered
    );
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5 w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h2 className="text-xl sm:text-2xl font-bold text-[#0F294A]">Baseline Capacity</h2>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <Button
            variant="outline"
            onClick={() => setImportOpen(true)}
            className="flex-1 sm:flex-none bg-white border-slate-200 text-[#0F294A] hover:bg-slate-50 min-h-[44px] sm:min-h-[40px]"
          >
            <Upload className="w-4 h-4 mr-1.5" /> Import CSV
          </Button>
          <Button
            variant="outline"
            onClick={exportCsv}
            disabled={filtered.length === 0}
            className="flex-1 sm:flex-none bg-white border-slate-200 text-[#0F294A] hover:bg-slate-50 min-h-[44px] sm:min-h-[40px]"
          >
            <Download className="w-4 h-4 mr-1.5" /> Export CSV
          </Button>
          {canEnter && records.length === 0 && (
            <Button
              variant="outline"
              onClick={handleLoadDefaults}
              disabled={seeding}
              className="bg-white border-slate-200 text-[#0F294A] min-h-[44px] sm:min-h-[40px] w-full sm:w-auto"
            >
              {seeding ? "Loading..." : "Load Defaults"}
            </Button>
          )}
          {canEnter && (
            <Button
              onClick={() => { setEditRec(null); setModalOpen(true); }}
              className="bg-[#0F294A] hover:bg-[#193B68] text-white min-h-[44px] sm:min-h-[40px] w-full sm:w-auto"
            >
              <Plus className="w-4 h-4" /> Add Record
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-xl border border-slate-200 px-4 py-3">
          <p className="text-xs text-slate-500">Products</p>
          <p className="text-xl font-bold text-slate-800">{records.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 px-4 py-3">
          <p className="text-xs text-slate-500">Packing Lines</p>
          <p className="text-xl font-bold text-slate-800">{lines}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 px-4 py-3">
          <p className="text-xs text-slate-500">Avg Theo UPM</p>
          <p className="text-xl font-bold text-sky-600">{avgUPM}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 px-4 py-3">
          <p className="text-xs text-slate-500">Avg Theo UPH</p>
          <p className="text-xl font-bold text-sky-600">{avgUPH}</p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3 sm:px-4 sm:py-3 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative w-full sm:flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search product or line..."
            className="pl-9" />
        </div>
        <div className="w-full sm:w-48">
          <Select value={lineFilter} onValueChange={setLineFilter}>
            <SelectTrigger><SelectValue placeholder="All lines" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All lines</SelectItem>
              {lineOptions.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <span className="text-xs text-slate-500 sm:ml-auto">{filtered.length} records · {groups.length} line{groups.length !== 1 ? "s" : ""}</span>
      </div>

      <div className="space-y-4">
        {groups.map(([line, items]) =>
        <div key={line} className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-bold text-slate-800 truncate">{line}</span>
                <span className="text-xs text-slate-500 shrink-0">{items.length} product{items.length !== 1 ? "s" : ""}</span>
              </div>
              <span className="text-xs text-slate-500 shrink-0">Avg Theo UPH: <span className="font-semibold text-sky-600">{Math.round(items.reduce((s, r) => s + (r.theoretical_uph || 0), 0) / items.length)}</span></span>
            </div>
            <TableScrollBox maxHeightClass="max-h-[440px]">
              <table className="w-full text-sm whitespace-nowrap">
                <thead className="border-b border-slate-200">
                  <tr className="text-slate-500 text-left">
                    <th className="px-3 py-3 font-medium sticky left-0 top-0 z-30 bg-slate-50 border-r border-slate-200">Product</th>
                    <th className="px-3 py-3 font-medium sticky top-0 z-20 bg-slate-50">Thermal</th>
                    <th className="px-3 py-3 font-medium sticky top-0 z-20 bg-slate-50">Line Setup</th>
                    <th className="px-3 py-3 font-medium sticky top-0 z-20 bg-slate-50">Config Type</th>
                    <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Pcs / Ctn</th>
                    <th className="px-3 py-3 font-medium sticky top-0 z-20 bg-slate-50">Next Step</th>
                    <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Setup (min)</th>
                    <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Downtime (min)</th>
                    <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Manpower</th>
                    <th className="px-3 py-3 font-medium sticky top-0 z-20 bg-slate-50">UPC</th>
                    <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">UPM</th>
                    <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Theo UPH</th>
                    <th className="px-3 py-3 font-medium text-right sticky top-0 z-20 bg-slate-50">Adj UPH</th>
                    <th className="px-3 py-3 font-medium sticky top-0 z-20 bg-slate-50">Complexity</th>
                    <th className="px-3 py-3 font-medium sticky top-0 z-20 bg-slate-50">Remarks</th>
                    <th className="px-3 py-3 sticky top-0 z-20 bg-slate-50"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((r) =>
                <tr key={r.id} className="group hover:bg-slate-50">
                      <td className="px-3 py-3 text-slate-700 max-w-[150px] sm:max-w-xs truncate sticky left-0 z-10 bg-white group-hover:bg-slate-50 border-r border-slate-200" title={r.product_name}>{r.product_name}</td>
                      <td className="px-3 py-3 text-slate-600">{r.thermal_state || "—"}</td>
                      <td className="px-3 py-3 text-slate-600">{r.line_setup || "—"}</td>
                      <td className="px-3 py-3 text-slate-600">{r.packaging_config_type || "—"}</td>
                      <td className="px-3 py-3 text-right font-semibold text-sky-600">{pcsPerCarton(r.product_name) || "—"}</td>
                      <td className="px-3 py-3 text-slate-600">{r.next_step || "—"}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{or(r.machine_setup_time_min)}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{or(r.acceptable_downtime_min)}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{or(r.manpower_req)}</td>
                      <td className="px-3 py-3 text-slate-600">{r.unit_per_cycle || "—"}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{or(r.unit_per_minute)}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{or(r.theoretical_uph)}</td>
                      <td className="px-3 py-3 text-right text-slate-700">{or(r.adjusted_uph)}</td>
                      <td className="px-3 py-3"><ComplexityBadge value={r.changeover_complexity} /></td>
                      <td className="px-3 py-3 text-slate-500 max-w-[200px] truncate" title={[r.remarks_viscosity, r.remarks_thermal, r.remarks_packaging].filter(Boolean).join(" | ")}>
                        {[r.remarks_viscosity, r.remarks_thermal, r.remarks_packaging].filter(Boolean).join(" | ") || "—"}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {canChangeRecord(currentUser, r) &&
                    <Button variant="ghost" size="icon" aria-label="Edit record" onClick={() => {setEditRec(r);setModalOpen(true);}} className="h-9 w-9 sm:h-8 sm:w-8 text-slate-400 hover:text-sky-600 mr-1">
                            <Pencil className="w-4 h-4" />
                          </Button>
                    }
                        {isAdmin &&
                    <Button variant="ghost" size="icon" aria-label="Delete record" disabled={deletingId === r.id} onClick={() => handleDelete(r.id)} className="h-9 w-9 sm:h-8 sm:w-8 text-slate-400 hover:text-red-500">
                            <Trash2 className="w-4 h-4" />
                          </Button>
                    }
                      </td>
                    </tr>
                )}
                </tbody>
              </table>
            </TableScrollBox>
          </div>
        )}
        {groups.length === 0 &&
        <div className="bg-white rounded-xl border border-slate-200 px-4 py-10 text-center text-slate-400">No records found.</div>
        }
      </div>

      <BaselineCapacityModal
        open={modalOpen}
        onClose={() => {setModalOpen(false);setEditRec(null);}}
        onSave={handleSave}
        editData={editRec} />
      <DailyPackagingImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        defaultEntity="BaselineCapacity"
        onImported={() => load({ silent: true })}
      />
    </div>);

}