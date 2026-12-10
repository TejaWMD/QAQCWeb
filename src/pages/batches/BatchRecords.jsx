import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Download, Eye, Pencil, Printer, Search, Trash2 } from "lucide-react";
import LabelPrintSheet from "@/components/labels/LabelPrintSheet";
import LockedLabelCard from "@/components/labels/LockedLabelCard";
import ReprintDialog from "@/components/labels/ReprintDialog";
import {
  LOCKED_PRINT_TEMPLATE,
  barcodeImageUrl,
  batchQrPayload,
  buildTemplatePageCanvas,
  fmtDay,
  layoutOfRecord,
  loadBatchRecords,
  logLabelAudit,
  qrImageUrl,
  sanitizeCartonBarcode,
} from "@/lib/labels";
import { loadProducts } from "@/lib/planning";
import { cleanBarcode } from "@/lib/productMaster";
import { removeBatchFromOrder, syncBatchOnOrder } from "@/lib/batchTrace";
import { fmtQty } from "@/lib/production";
import { actingUserName } from "@/lib/permissions";
import { downloadCsv, todayStr } from "@/lib/warehouse";
import { inputClass, subtleButton, panelClass } from "@/components/planning/styles";

function statusOfBatch(record) {
  const raw = String(record?.status || "").trim();
  if (raw && raw.toLowerCase() !== "active") {
    return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  }
  const exp = String(record?.expiry_date || "").slice(0, 10);
  if (exp && exp < todayStr()) return "Expired";
  return "Active";
}

export default function BatchRecords({ embedded = false, onChanged } = {}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [records, setRecords] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [term, setTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [reprintTarget, setReprintTarget] = useState(null);
  const [viewTarget, setViewTarget] = useState(null);
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({ quantity_cartons: "", production_date: "", expiry_date: "", status: "Active" });
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState(null);
  const [printDraft, setPrintDraft] = useState(null);

  const reload = useCallback(async () => {
    try {
      const [rows, prods] = await Promise.all([loadBatchRecords(), loadProducts().catch(() => [])]);
      setRecords(rows);
      setProducts(Array.isArray(prods) ? prods : []);
    } catch (e) {
      toast({ title: "Could not load batch records", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  // Always resolve the real Carton Barcode (never fall back to batch_number).
  const cartonBarcodeForRecord = useCallback(
    (record) => {
      if (!record) return "";
      const direct = sanitizeCartonBarcode(record.carton_barcode, record.batch_number);
      if (direct) return direct;
      const prod =
        products.find((p) => p.id && p.id === record.product_id) ||
        products.find(
          (p) =>
            p.product_code &&
            record.product_code &&
            String(p.product_code).trim().toUpperCase() === String(record.product_code).trim().toUpperCase()
        );
      return cleanBarcode(prod?.carton_barcode || prod?.carton_skus?.[0]?.barcode || "");
    },
    [products]
  );

  useEffect(() => {
    reload();
  }, [reload]);

  const rows = useMemo(() => {
    const needle = term.trim().toLowerCase();
    return records.filter((r) => {
      const st = statusOfBatch(r);
      if (statusFilter !== "all" && st.toLowerCase() !== statusFilter.toLowerCase()) return false;
      if (!needle) return true;
      return [r.product_name, r.product_code, r.batch_number, r.machine, r.created_by_name, r.order_number].some((value) =>
        (value || "").toLowerCase().includes(needle)
      );
    });
  }, [records, term, statusFilter]);

  const exportCsv = () => {
    downloadCsv(
      `batch-records-${todayStr()}.csv`,
      [
        { label: "Product Name", value: (r) => r.product_name },
        { label: "Product Code", value: (r) => r.product_code },
        { label: "Batch Number", value: (r) => r.batch_number },
        { label: "Production Date", value: (r) => fmtDay(r.production_date) },
        { label: "Expiry Date", value: (r) => fmtDay(r.expiry_date) },
        { label: "Qty (Cartons)", value: (r) => r.quantity_cartons },
        { label: "Status", value: (r) => statusOfBatch(r) },
      ],
      rows
    );
  };

  const handleDelete = async (record) => {
    if (!window.confirm(`Delete batch record "${record.batch_number}" (${record.product_name})?`)) return;
    try {
      await base44.entities.BatchRecord.update(record.id, { deleted: true });
      await removeBatchFromOrder({ record }).catch(() => {});
      await logLabelAudit({
        user,
        action: "Deleted",
        recordId: record.id,
        details: `Deleted batch ${record.batch_number} (${record.product_name})`,
      });
      setRecords((prev) => prev.filter((r) => r.id !== record.id));
      onChanged?.();
      toast({ title: "Batch deleted", description: `${record.batch_number} removed.` });
    } catch (e) {
      toast({ title: "Could not delete batch", description: e?.message || "Please try again.", variant: "destructive" });
    }
  };

  const openEdit = (record) => {
    setEditTarget(record);
    setEditForm({
      quantity_cartons: record.quantity_cartons ?? "",
      production_date: String(record.production_date || "").slice(0, 10),
      expiry_date: String(record.expiry_date || "").slice(0, 10),
      status: statusOfBatch(record),
    });
  };

  const handleSaveEdit = async () => {
    if (!editTarget) return;
    setBusy(true);
    try {
      const resolvedBarcode = cartonBarcodeForRecord(editTarget);
      const nextQr = batchQrPayload({
        cartonBarcode: resolvedBarcode,
        productName: editTarget.product_name || "",
        cartonDescription: editTarget.carton_description || editTarget.product_name || "",
        productCode: editTarget.product_code || "",
        batchNumber: editTarget.batch_number || "",
        expiryDate: editForm.expiry_date || "",
      });
      const patch = {
        quantity_cartons: Number(editForm.quantity_cartons) || 0,
        production_date: editForm.production_date,
        expiry_date: editForm.expiry_date,
        status: editForm.status,
        qr_payload: nextQr,
      };
      const updated = await base44.entities.BatchRecord.update(editTarget.id, patch);
      await syncBatchOnOrder({ record: editTarget, cartons: patch.quantity_cartons }).catch(() => {});
      await logLabelAudit({
        user,
        action: "Updated",
        recordId: editTarget.id,
        details: `Updated batch ${editTarget.batch_number} (${editTarget.product_name})`,
      });
      setRecords((prev) => prev.map((r) => (r.id === editTarget.id ? { ...r, ...patch, ...(updated || {}) } : r)));
      onChanged?.();
      setEditTarget(null);
      toast({ title: "Batch updated", description: `${editTarget.batch_number} saved.` });
    } catch (e) {
      toast({ title: "Update failed", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const reprint = async (copies) => {
    if (!reprintTarget) return;
    const resolvedBarcode = cartonBarcodeForRecord(reprintTarget);
    if (!resolvedBarcode) {
      toast({
        title: "Carton barcode required",
        description: "Set the Carton Barcode for this product in Product Master before printing labels.",
        variant: "destructive",
      });
      return;
    }
    setBusy(true);
    try {
      const entry = { user_name: actingUserName(user), user_id: user?.id || "", date: new Date().toISOString(), copies };
      const reprints = [...(reprintTarget.reprints || []), entry];
      const nextPrintCount = (Number(reprintTarget.print_count) || 0) + copies;
      const updatePatch = { reprints, print_count: nextPrintCount };
      if (sanitizeCartonBarcode(reprintTarget.carton_barcode, reprintTarget.batch_number) !== resolvedBarcode) {
        updatePatch.carton_barcode = resolvedBarcode;
      }
      await base44.entities.BatchRecord.update(reprintTarget.id, updatePatch);
      await logLabelAudit({
        user,
        action: "Reprinted",
        recordId: reprintTarget.id,
        details: `Batch ${reprintTarget.batch_number} reprinted for ${reprintTarget.product_name} · ${copies} label(s)`,
      });
      setRecords((list) =>
        list.map((r) => (r.id === reprintTarget.id ? { ...r, ...updatePatch } : r))
      );
      const layout = layoutOfRecord(reprintTarget);
      setPrintDraft({
        qrEcc: layout.qr_ecc || reprintTarget.qr_ecc || "M",
        copies,
        data: {
          productName: reprintTarget.product_name,
          cartonDescription: reprintTarget.carton_description || reprintTarget.product_name,
          productCode: reprintTarget.product_code,
          batchNumber: reprintTarget.batch_number,
          productionDate: reprintTarget.production_date,
          expiryDate: reprintTarget.expiry_date,
          cartonBarcode: resolvedBarcode,
          pcsPerCarton: reprintTarget.pcs_per_carton || 24,
        },
      });
      toast({ title: "Reprint logged", description: `${reprintTarget.batch_number} · ${copies} label(s)` });
      setReprintTarget(null);
    } catch (e) {
      toast({ title: "Could not reprint", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!printDraft) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const el = document.getElementById("reprint-label-card");
      if (!el || cancelled) return;
      const images = Array.from(el.querySelectorAll("img"));
      await Promise.race([
        Promise.all(
          images.map((img) =>
            img.complete
              ? Promise.resolve()
              : new Promise((resolve) => {
                  img.onload = resolve;
                  img.onerror = resolve;
                })
          )
        ),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
      if (cancelled) return;
      try {
        const { default: html2canvas } = await import("html2canvas");
        const labelCanvas = await html2canvas(el, {
          scale: 4,
          backgroundColor: "#ffffff",
          useCORS: true,
          allowTaint: false,
        });
        if (cancelled) return;
        const pageCanvas = buildTemplatePageCanvas(labelCanvas, LOCKED_PRINT_TEMPLATE);
        const pageImageUrl = pageCanvas.toDataURL("image/png");
        const { pageW, pageH } = LOCKED_PRINT_TEMPLATE;
        setJob({
          pageImageUrl,
          pageWidthMm: pageW,
          pageHeightMm: pageH,
          copies: printDraft.copies,
        });
      } catch (err) {
        toast({
          title: "Could not prepare print sheet",
          description: err?.message || "Please try again.",
          variant: "destructive",
        });
      } finally {
        if (!cancelled) setPrintDraft(null);
      }
    }, 50);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [printDraft, toast]);

  return (
    <div className={embedded ? "space-y-4" : "min-h-screen bg-[#F6F8FC] p-4 md:p-6 space-y-4"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!embedded ? (
          <h2 className="text-[#0F294A] text-xl font-bold">Batch Records</h2>
        ) : (
          <p className="text-xs text-[#64748B]">{rows.length} / {records.length} batches</p>
        )}
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setJob(null);
              setTimeout(() => window.print(), 50);
            }}
            className={subtleButton}
            disabled={rows.length === 0}
          >
            <Printer className="w-3.5 h-3.5 mr-1.5" /> Print
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv} className={subtleButton} disabled={rows.length === 0}>
            <Download className="w-3.5 h-3.5 mr-1.5" /> Export
          </Button>
        </div>
      </div>

      {/* Search & Status Filter Bar (Matches Picture 9) */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-3" />
          <Input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Search by product or batch number..."
            className={`${inputClass} pl-9 h-10 bg-white`}
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-40 h-10 bg-white border-[#E2E8F0] text-[#0F294A]">
            <SelectValue placeholder="All Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="Active">Active</SelectItem>
            <SelectItem value="Expired">Expired</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
        </div>
      ) : (
        <div className={`${panelClass} overflow-x-auto`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-[#64748B] border-b border-[#E2E8F0] bg-[#F8FAFC]">
                <th className="text-left font-semibold px-4 py-3">Product Name</th>
                <th className="text-left font-semibold px-4 py-3">Batch Number</th>
                <th className="text-left font-semibold px-4 py-3">Production Date</th>
                <th className="text-left font-semibold px-4 py-3">Expiry Date</th>
                <th className="text-center font-semibold px-4 py-3">Qty (Cartons)</th>
                <th className="text-center font-semibold px-4 py-3">Status</th>
                <th className="text-right font-semibold px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#64748B]">
                    {records.length === 0 ? "No batches recorded yet." : "No batch matches this search."}
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const st = statusOfBatch(r);
                  const isActive = st === "Active";
                  return (
                    <tr key={r.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3 font-semibold text-[#0F294A]">
                        {r.product_name}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#334155] whitespace-nowrap">
                        {r.batch_number}
                      </td>
                      <td className="px-4 py-3 text-[#475569] whitespace-nowrap">
                        {fmtDay(r.production_date)}
                      </td>
                      <td className="px-4 py-3 text-[#475569] whitespace-nowrap">
                        {fmtDay(r.expiry_date)}
                      </td>
                      <td className="px-4 py-3 text-center text-[#0F294A] font-medium">
                        {fmtQty(r.quantity_cartons)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            isActive
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-rose-100 text-rose-700"
                          }`}
                        >
                          {st}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setViewTarget(r)}
                            className="p-1.5 rounded text-[#334155] hover:text-[#1D4ED8] hover:bg-[#EBF3FF]"
                            title="View batch label"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(r)}
                            className="p-1.5 rounded text-[#334155] hover:text-[#1D4ED8] hover:bg-[#EBF3FF]"
                            title="Edit batch"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setReprintTarget(r)}
                            className="p-1.5 rounded text-[#334155] hover:text-[#1D4ED8] hover:bg-[#EBF3FF]"
                            title="Print batch label"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(r)}
                            className="p-1.5 rounded text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                            title="Delete batch"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-[#64748B]">
        {rows.length} of {records.length} batch record(s)
      </p>

      {/* View Batch Label Modal */}
      <Dialog open={!!viewTarget} onOpenChange={(o) => !o && setViewTarget(null)}>
        <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[#0F294A]">Batch {viewTarget?.batch_number}</DialogTitle>
          </DialogHeader>
          {viewTarget && (() => {
            const viewCartonBarcode = cartonBarcodeForRecord(viewTarget);
            return (
            <div className="space-y-4">
              <div
                data-logo-badge="true"
                style={{ backgroundColor: "#ffffff", color: "#0f172a" }}
                className="rounded-xl border border-slate-200 p-4 shadow-sm space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-0.5 text-xs min-w-0">
                    <p className="font-bold text-sm">{viewTarget.product_name}</p>
                    <p className="font-medium text-slate-600">{viewTarget.product_code}</p>
                    <p className="font-bold">{viewTarget.batch_number}</p>
                    <p className="text-slate-600">Prod: {fmtDay(viewTarget.production_date)}</p>
                    <p className="text-slate-600">Exp: {fmtDay(viewTarget.expiry_date)}</p>
                    {viewTarget.quantity_cartons > 0 && (
                      <p className="text-slate-600">{fmtQty(viewTarget.quantity_cartons)} cartons</p>
                    )}
                  </div>
                  <img
                    src={qrImageUrl(
                      batchQrPayload({
                        productCode: viewTarget.product_code,
                        productName: viewTarget.product_name,
                        cartonDescription: viewTarget.carton_description || viewTarget.product_name,
                        batchNumber: viewTarget.batch_number,
                        expiryDate: viewTarget.expiry_date,
                        cartonBarcode: viewCartonBarcode,
                      }),
                      viewTarget.qr_ecc || "M"
                    )}
                    alt="QR"
                    className="w-20 h-20 shrink-0"
                  />
                </div>
                <div className="pt-1 text-center">
                  {viewCartonBarcode ? (
                    <>
                      <img
                        src={barcodeImageUrl(viewCartonBarcode)}
                        alt={`Carton Barcode ${viewCartonBarcode}`}
                        className="w-full h-10 object-contain"
                      />
                      <p className="text-[11px] font-mono">{viewCartonBarcode}</p>
                    </>
                  ) : (
                    <p className="text-[11px] text-rose-600 font-medium">
                      Carton barcode not set in Product Master
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
                <Link
                  to={`/traceability?batch=${encodeURIComponent(viewTarget.batch_number)}`}
                  className="text-[#2563EB] hover:underline font-medium"
                >
                  Open full traceability →
                </Link>
                <Button
                  size="sm"
                  onClick={() => {
                    const target = viewTarget;
                    setViewTarget(null);
                    setReprintTarget(target);
                  }}
                  className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold"
                >
                  <Printer className="w-3.5 h-3.5 mr-1.5" /> Print Labels
                </Button>
              </div>
            </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Edit Batch Modal */}
      <Dialog open={!!editTarget} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[#0F294A]">Edit Batch {editTarget?.batch_number}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#64748B]">Qty (Cartons)</label>
              <Input
                type="number"
                min="0"
                value={editForm.quantity_cartons}
                onChange={(e) => setEditForm({ ...editForm, quantity_cartons: e.target.value })}
                className={inputClass}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#64748B]">Production Date</label>
                <Input
                  type="date"
                  value={editForm.production_date}
                  onChange={(e) => setEditForm({ ...editForm, production_date: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#64748B]">Expiry Date</label>
                <Input
                  type="date"
                  value={editForm.expiry_date}
                  onChange={(e) => setEditForm({ ...editForm, expiry_date: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#64748B]">Status</label>
              <Select value={editForm.status} onValueChange={(v) => setEditForm({ ...editForm, status: v })}>
                <SelectTrigger className="bg-white border-[#E2E8F0] text-[#0F294A]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Active">Active</SelectItem>
                  <SelectItem value="Expired">Expired</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => setEditTarget(null)} className="border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9]">
              Cancel
            </Button>
            <Button type="button" onClick={handleSaveEdit} disabled={busy} className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold">
              {busy ? "Saving..." : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReprintDialog
        open={!!reprintTarget}
        record={reprintTarget}
        busy={busy}
        onClose={() => setReprintTarget(null)}
        onConfirm={reprint}
      />

      {printDraft && (
        <div style={{ position: "fixed", left: "-10000px", top: 0 }} aria-hidden="true">
          <LockedLabelCard id="reprint-label-card" data={printDraft.data} qrEcc={printDraft.qrEcc} />
        </div>
      )}

      <LabelPrintSheet job={job} onDone={() => setJob(null)} />
    </div>
  );
}
